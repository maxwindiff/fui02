"""Train a small byte-level GPT with data parallelism over gloo and log everything a run monitor shows.

Each rank is a CPU process. Gradients are all-reduced by hand in fixed-size buckets so that the time of every
phase (data, forward, backward, each bucket's all-reduce, optimizer) can be measured per rank. Two incidents are
injected so the monitor has something to find:

- rank 3 reads its batches through a simulated slow storage path for a window of steps (a sleep per batch);
- one step on rank 1 trains on a corrupted batch of random bytes, which spikes the loss and the gradient norm.

Outputs go to out/train/: per-rank step logs, rank 0's model statistics, eval and checkpoint events, and
Chrome traces of a window of steps from every rank.
"""

import argparse
import json
import math
import os
import resource
import time
from pathlib import Path

import torch
import torch.distributed as dist
import torch.multiprocessing as mp
import torch.nn as nn
import torch.nn.functional as F

OUT = Path(__file__).parent / "out" / "train"


class Block(nn.Module):
    def __init__(self, d, h):
        super().__init__()
        self.h = h
        self.ln1 = nn.LayerNorm(d)
        self.qkv = nn.Linear(d, 3 * d)
        self.proj = nn.Linear(d, d)
        self.ln2 = nn.LayerNorm(d)
        self.fc = nn.Linear(d, 4 * d)
        self.out = nn.Linear(4 * d, d)
        self.last_attn = None

    def forward(self, x, keep_attn=False):
        B, T, D = x.shape
        q, k, v = self.qkv(self.ln1(x)).split(D, dim=2)
        q, k, v = (t.view(B, T, self.h, D // self.h).transpose(1, 2) for t in (q, k, v))
        if keep_attn:
            att = (q @ k.transpose(-2, -1)) / math.sqrt(D // self.h)
            att = att.masked_fill(torch.ones(T, T, dtype=torch.bool).triu(1), float("-inf")).softmax(-1)
            self.last_attn = att.detach()
            y = att @ v
        else:
            y = F.scaled_dot_product_attention(q, k, v, is_causal=True)
        x = x + self.proj(y.transpose(1, 2).reshape(B, T, D))
        return x + self.out(F.gelu(self.fc(self.ln2(x))))


class GPT(nn.Module):
    def __init__(self, n_layer, d, h, ctx):
        super().__init__()
        self.wte = nn.Embedding(256, d)
        self.wpe = nn.Embedding(ctx, d)
        self.blocks = nn.ModuleList(Block(d, h) for _ in range(n_layer))
        self.ln_f = nn.LayerNorm(d)
        self.head = nn.Linear(d, 256, bias=False)
        self.head.weight = self.wte.weight
        for m in self.modules():
            if isinstance(m, (nn.Linear, nn.Embedding)):
                nn.init.normal_(m.weight, std=0.02)
            if isinstance(m, nn.Linear) and m.bias is not None:
                nn.init.zeros_(m.bias)

    def forward(self, idx, keep_attn=False):
        x = self.wte(idx) + self.wpe(torch.arange(idx.shape[1]))
        acts = []
        for b in self.blocks:
            x = b(x, keep_attn)
            acts.append(x.detach())
        return self.head(self.ln_f(x)), acts


def corpus():
    import sysconfig

    root = Path(sysconfig.get_paths()["stdlib"])
    files = sorted(p for p in root.rglob("*.py") if "test" not in p.parts and "site-packages" not in p.parts)
    data = b"".join(p.read_bytes() for p in files)
    return torch.frombuffer(bytearray(data), dtype=torch.uint8).long(), len(files)


def group_of(name):
    if name.startswith("blocks."):
        i, rest = name.split(".")[1], name.split(".", 2)[2]
        part = "attn" if rest.startswith(("qkv", "proj", "ln1")) else "mlp"
        return f"L{int(i):02d}.{part}"
    return name.split(".")[0]


def run(rank, world, a):
    os.environ.update(MASTER_ADDR="127.0.0.1", MASTER_PORT=str(a.port))
    dist.init_process_group("gloo", rank=rank, world_size=world)
    torch.set_num_threads(a.threads)
    torch.manual_seed(0)
    data, nfiles = corpus()
    n = len(data)
    split = int(n * 0.95)
    model = GPT(a.layers, a.dim, a.heads, a.ctx)
    params = [p for p in model.parameters()]
    names = {id(p): nm for nm, p in model.named_parameters()}
    nparams = sum(p.numel() for p in params)
    decay = [p for p in params if p.dim() >= 2]
    rest = [p for p in params if p.dim() < 2]
    opt = torch.optim.AdamW([{"params": decay, "weight_decay": 0.1}, {"params": rest, "weight_decay": 0.0}], lr=a.lr, betas=(0.9, 0.95))

    buckets, cur, size = [], [], 0
    for p in reversed(params):
        cur.append(p)
        size += p.numel()
        if size * 4 >= a.bucket_mb * 2**20:
            buckets.append(cur)
            cur, size = [], 0
    if cur:
        buckets.append(cur)

    g = torch.Generator().manual_seed(1000 + rank)
    probe = data[split : split + a.ctx].view(1, -1)
    log = open(OUT / f"rank{rank}.jsonl", "w")
    stats = open(OUT / "model.jsonl", "w") if rank == 0 else None
    events = open(OUT / "events.jsonl", "w") if rank == 0 else None

    if rank == 0:
        (OUT / "meta.json").write_text(json.dumps(dict(
            world=world, layers=a.layers, dim=a.dim, heads=a.heads, ctx=a.ctx, batch=a.batch, steps=a.steps,
            lr=a.lr, warmup=a.warmup, threads=a.threads, params=nparams, corpus_bytes=n, corpus_files=nfiles,
            buckets=[sum(p.numel() for p in b) for b in buckets], torch=torch.__version__,
            slow_rank=3, slow_window=[a.slow_from, a.slow_to], bad_step=a.bad_step, bad_rank=1,
            profile=[a.prof_from, a.prof_from + a.prof_steps], started=time.time(),
        )))

    def lr_at(s):
        if s < a.warmup:
            return a.lr * (s + 1) / a.warmup
        k = (s - a.warmup) / max(1, a.steps - a.warmup)
        return a.lr * (0.1 + 0.9 * 0.5 * (1 + math.cos(math.pi * k)))

    prof = None
    t_start = time.perf_counter()
    for step in range(a.steps):
        if step == a.prof_from:
            prof = torch.profiler.profile(activities=[torch.profiler.ProfilerActivity.CPU], record_shapes=True)
            prof.__enter__()
        for grp in opt.param_groups:
            grp["lr"] = lr_at(step)
        rec = {"step": step, "t0": time.perf_counter() - t_start}

        t = time.perf_counter()
        with torch.profiler.record_function("data"):
            ix = torch.randint(0, split - a.ctx - 1, (a.batch,), generator=g)
            x = torch.stack([data[i : i + a.ctx] for i in ix])
            y = torch.stack([data[i + 1 : i + a.ctx + 1] for i in ix])
            if rank == 3 and a.slow_from <= step < a.slow_to:
                time.sleep(a.slow_ms / 1000 * (0.6 + 0.8 * torch.rand(1, generator=g).item()))
            if rank == 1 and step == a.bad_step:
                x = torch.randint(0, 256, x.shape, generator=g)
                y = torch.randint(0, 256, y.shape, generator=g)
        rec["data"] = time.perf_counter() - t

        t = time.perf_counter()
        with torch.profiler.record_function("forward"):
            logits, acts = model(x)
            loss = F.cross_entropy(logits.view(-1, 256), y.view(-1))
        rec["fwd"] = time.perf_counter() - t

        t = time.perf_counter()
        opt.zero_grad(set_to_none=True)
        with torch.profiler.record_function("backward"):
            loss.backward()
        rec["bwd"] = time.perf_counter() - t

        ar = []
        for bi, b in enumerate(buckets):
            t = time.perf_counter()
            with torch.profiler.record_function(f"allreduce:bucket{bi}"):
                flat = torch.cat([p.grad.view(-1) for p in b])
                dist.all_reduce(flat)
                flat /= world
                o = 0
                for p in b:
                    p.grad.copy_(flat[o : o + p.numel()].view_as(p))
                    o += p.numel()
            ar.append(time.perf_counter() - t)
        rec["ar"] = ar

        t = time.perf_counter()
        with torch.profiler.record_function("optimizer"):
            gnorm = torch.nn.utils.clip_grad_norm_(params, 1.0).item()
            if rank == 0 and step % a.stat_every == 0:
                before = {id(p): p.detach().clone() for p in params}
            opt.step()
        rec["opt"] = time.perf_counter() - t

        lt = torch.tensor([loss.item()])
        dist.all_reduce(lt)
        rec.update(loss=loss.item(), gloss=lt.item() / world, gnorm=gnorm, lr=lr_at(step), tok=a.batch * a.ctx,
                   rss=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 2**20)
        rec["t1"] = time.perf_counter() - t_start
        log.write(json.dumps(rec) + "\n")

        if prof and step == a.prof_from + a.prof_steps - 1:
            prof.__exit__(None, None, None)
            prof.export_chrome_trace(str(OUT / f"trace_rank{rank}.json"))
            prof = None

        if rank == 0 and step % a.stat_every == 0:
            grp = {}
            for p in params:
                k = group_of(names[id(p)])
                d = grp.setdefault(k, [0.0, 0.0, 0.0])
                d[0] += float(p.grad.pow(2).sum())
                d[1] += float((p.detach() - before[id(p)]).pow(2).sum())
                d[2] += float(p.detach().pow(2).sum())
            with torch.no_grad():
                _, pacts = model(probe, keep_attn=True)
                ent = []
                for b in model.blocks:
                    at = b.last_attn[0]
                    ent.append((-(at.clamp_min(1e-9).log() * at).sum(-1)).mean(-1).tolist())
            stats.write(json.dumps({
                "step": step,
                "groups": {k: {"g": math.sqrt(v[0]), "u": math.sqrt(v[1]), "w": math.sqrt(v[2])} for k, v in grp.items()},
                "act": [float(t.pow(2).mean().sqrt()) for t in pacts],
                "ent": ent,
            }) + "\n")
            stats.flush()

        if step % a.eval_every == 0 or step == a.steps - 1:
            dist.barrier()
            if rank == 0:
                t = time.perf_counter()
                with torch.no_grad():
                    vg = torch.Generator().manual_seed(7)
                    vix = torch.randint(split, n - a.ctx - 1, (64,), generator=vg)
                    vx = torch.stack([data[i : i + a.ctx] for i in vix])
                    vy = torch.stack([data[i + 1 : i + a.ctx + 1] for i in vix])
                    vl = F.cross_entropy(model(vx)[0].view(-1, 256), vy.view(-1)).item()
                    sample = generate(model, data[split : split + 48].view(1, -1), 96, a.ctx)
                events.write(json.dumps({"step": step, "kind": "eval", "val": vl, "dur": time.perf_counter() - t,
                                         "sample": sample}) + "\n")
                events.flush()
            dist.barrier()

        if step and step % a.ckpt_every == 0:
            dist.barrier()
            if rank == 0:
                t = time.perf_counter()
                path = OUT / "ckpt.pt"
                torch.save({"model": model.state_dict(), "opt": opt.state_dict(), "step": step}, path)
                events.write(json.dumps({"step": step, "kind": "ckpt", "dur": time.perf_counter() - t,
                                         "bytes": path.stat().st_size}) + "\n")
                events.flush()
            dist.barrier()
        if rank == 0 and step % 50 == 0:
            print(f"step {step} loss {rec['gloss']:.3f} gnorm {gnorm:.2f} {rec['t1']:.0f}s", flush=True)

    log.close()
    dist.destroy_process_group()


@torch.no_grad()
def generate(model, idx, n, ctx):
    g = torch.Generator().manual_seed(3)
    for _ in range(n):
        logits, _ = model(idx[:, -ctx:])
        p = (logits[0, -1] / 0.8).softmax(-1)
        idx = torch.cat([idx, torch.multinomial(p, 1, generator=g).view(1, 1)], 1)
    return bytes(idx[0].tolist()).decode("utf-8", "replace")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--world", type=int, default=4)
    ap.add_argument("--threads", type=int, default=2)
    ap.add_argument("--layers", type=int, default=6)
    ap.add_argument("--dim", type=int, default=192)
    ap.add_argument("--heads", type=int, default=6)
    ap.add_argument("--ctx", type=int, default=128)
    ap.add_argument("--batch", type=int, default=16)
    ap.add_argument("--steps", type=int, default=2000)
    ap.add_argument("--lr", type=float, default=2e-3)
    ap.add_argument("--warmup", type=int, default=100)
    ap.add_argument("--bucket-mb", type=float, default=1.0)
    ap.add_argument("--stat-every", type=int, default=10)
    ap.add_argument("--eval-every", type=int, default=100)
    ap.add_argument("--ckpt-every", type=int, default=500)
    ap.add_argument("--slow-from", type=int, default=900)
    ap.add_argument("--slow-to", type=int, default=1150)
    ap.add_argument("--slow-ms", type=float, default=60)
    ap.add_argument("--bad-step", type=int, default=1400)
    ap.add_argument("--prof-from", type=int, default=950)
    ap.add_argument("--prof-steps", type=int, default=4)
    ap.add_argument("--port", type=int, default=29517)
    a = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    mp.spawn(run, args=(a.world, a), nprocs=a.world)
