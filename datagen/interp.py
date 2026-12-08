"""Run GPT-2 small on a few prompts and record the measurements an interpretability tool shows.

Per prompt: tokens, attention patterns for every head, the logit lens (top tokens from the residual stream after
each layer), each head's direct logit attribution to the predicted token, residual norms, the most active MLP
neurons per layer, and the change in the answer's logit difference when each head is mean-ablated.
Per head, over a batch of repeated random tokens: the induction score and the previous-token score.

Writes ../ax/public/data/interp.json.
"""

import json
from pathlib import Path

import torch
from transformers import GPT2LMHeadModel, GPT2TokenizerFast

OUT = Path(__file__).parent.parent / "ax" / "public" / "data" / "interp.json"

PROMPTS = [
    {"id": "ioi", "text": "When Mary and John went to the store, John gave a drink to", "answer": " Mary", "foil": " John"},
    {"id": "fact", "text": "The Eiffel Tower is located in the city of", "answer": " Paris", "foil": " London"},
    {"id": "induct", "text": "The cat sat on the mat. Mr. Dursley of number four, Privet Drive. The cat sat on the mat. Mr. Dursley of number four, Privet", "answer": " Drive", "foil": " Road"},
    {"id": "code", "text": "def add(a, b):\n    return a + b\n\ndef mul(a, b):\n    return a", "answer": " *", "foil": " +"},
    {"id": "count", "text": "Monday, Tuesday, Wednesday, Thursday,", "answer": " Friday", "foil": " Monday"},
]


def r(x, k=3):
    return [round(float(v), k) for v in x]


def main():
    tok = GPT2TokenizerFast.from_pretrained("gpt2")
    model = GPT2LMHeadModel.from_pretrained("gpt2", attn_implementation="eager").eval()
    cfg = model.config
    L, H, D = cfg.n_layer, cfg.n_head, cfg.n_embd
    dh = D // H
    WU = model.lm_head.weight  # vocab x D
    ln_f = model.transformer.ln_f

    head_in = {}

    def grab(i):
        def hook(mod, args):
            head_in[i] = args[0].detach()
        return hook

    hooks = [model.transformer.h[i].attn.c_proj.register_forward_pre_hook(grab(i)) for i in range(L)]
    mlp_act = {}

    def grab_mlp(i):
        def hook(mod, args, out):
            mlp_act[i] = out.detach()
        return hook

    hooks += [model.transformer.h[i].mlp.act.register_forward_hook(grab_mlp(i)) for i in range(L)]
    pre_ln = {}
    hooks.append(ln_f.register_forward_pre_hook(lambda mod, args: pre_ln.__setitem__("x", args[0].detach())))

    def head_outputs(i):
        z = head_in[i][0].view(-1, H, dh)  # T x H x dh
        W = model.transformer.h[i].attn.c_proj.weight.view(H, dh, D)  # Conv1D weight is in x out
        return torch.einsum("thd,hde->hte", z, W)  # H x T x D

    prompts = []
    with torch.no_grad():
        mean_z = None
        for p in PROMPTS:
            ids = tok(p["text"], return_tensors="pt").input_ids
            out = model(ids, output_attentions=True, output_hidden_states=True)
            T = ids.shape[1]
            resid_final = pre_ln["x"]
            a_id = tok(p["answer"]).input_ids[0]
            f_id = tok(p["foil"]).input_ids[0]
            logits = out.logits[0]
            probs = logits.softmax(-1)
            nxt = ids[0, 1:]
            tok_prob = probs[:-1].gather(1, nxt[:, None])[:, 0]

            # hidden_states[-1] already has ln_f applied, the earlier ones do not
            normed = [ln_f(h[0]) for h in out.hidden_states[1:-1]] + [out.hidden_states[-1][0]]
            lens = []
            for hn in normed:
                lp = model.lm_head(hn).softmax(-1)
                top = lp.topk(5, dim=-1)
                lens.append([[[tok.decode([int(i)]), round(float(v), 4)] for i, v in zip(top.indices[t], top.values[t])] for t in range(T)])
            answer_rank = [int((model.lm_head(hn[-1]) > model.lm_head(hn[-1])[a_id]).sum()) for hn in normed]

            final = resid_final[0, -1]
            sigma = (final.var(unbiased=False) + ln_f.eps).sqrt()
            dirn = WU[a_id] - WU[f_id]
            dla = []
            for i in range(L):
                ho = head_outputs(i)[:, -1]  # H x D
                c = (ho - ho.mean(-1, keepdim=True)) / sigma * ln_f.weight
                dla.append(r(c @ dirn, 3))
            mlp_top = []
            for i in range(L):
                v = mlp_act[i][0, -1]
                top = v.topk(6)
                mlp_top.append([[int(j), round(float(x), 3)] for j, x in zip(top.indices, top.values)])

            base_diff = float(logits[-1, a_id] - logits[-1, f_id])
            prompts.append(dict(
                id=p["id"], text=p["text"], answer=p["answer"], foil=p["foil"],
                tokens=[tok.decode([int(i)]) for i in ids[0]],
                attn=[[[r(row, 3) for row in out.attentions[l][0, h]] for h in range(H)] for l in range(L)],
                lens=lens, answer_rank=answer_rank,
                top=[[tok.decode([int(i)]), round(float(v), 4)] for i, v in zip(probs[-1].topk(10).indices, probs[-1].topk(10).values)],
                tok_prob=r(tok_prob, 4),
                resid=[r(h[0].norm(dim=-1), 1) for h in out.hidden_states[:-1]] + [r(resid_final[0].norm(dim=-1), 1)],
                dla=dla, mlp=mlp_top, logit_diff=round(base_diff, 3),
            ))

        rnd = torch.randint(1000, 20000, (16, 40), generator=torch.Generator().manual_seed(0))
        rep = torch.cat([rnd, rnd], 1)
        out = model(rep, output_attentions=True)
        ind, prev = [], []
        for l in range(L):
            a = out.attentions[l]  # B H 80 80
            ind.append(r(a[:, :, 40:, :].diagonal(offset=1, dim1=-2, dim2=-1).mean((0, 2)), 3))
            prev.append(r(a.diagonal(offset=-1, dim1=-2, dim2=-1).mean((0, 2)), 3))

        acc = [torch.zeros(H, dh) for _ in range(L)]
        cnt = 0
        for p in PROMPTS:
            ids = tok(p["text"], return_tensors="pt").input_ids
            model(ids)
            for i in range(L):
                acc[i] += head_in[i][0].view(-1, H, dh).sum(0)
            cnt += ids.shape[1]
        mean_z = [m / cnt for m in acc]

        for h in hooks:
            h.remove()

        for pi, p in enumerate(PROMPTS):
            ids = tok(p["text"], return_tensors="pt").input_ids
            a_id = tok(p["answer"]).input_ids[0]
            f_id = tok(p["foil"]).input_ids[0]
            base = prompts[pi]["logit_diff"]
            grid = []
            for l in range(L):
                row = []
                for h in range(H):
                    def ablate(mod, args, l=l, h=h):
                        z = args[0].clone().view(args[0].shape[0], args[0].shape[1], H, dh)
                        z[:, :, h] = mean_z[l][h]
                        return (z.view_as(args[0]),)
                    hk = model.transformer.h[l].attn.c_proj.register_forward_pre_hook(ablate)
                    lg = model(ids).logits[0, -1]
                    hk.remove()
                    row.append(round(float(lg[a_id] - lg[f_id]) - base, 3))
                grid.append(row)
            prompts[pi]["ablate"] = grid
            print("ablated", p["id"], flush=True)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(dict(
        model="gpt2", layers=L, heads=H, d_model=D, d_head=dh, d_mlp=4 * D, vocab=cfg.vocab_size, ctx=cfg.n_positions,
        params=sum(p.numel() for p in model.parameters()), induction=ind, prev_token=prev, prompts=prompts,
    ), separators=(",", ":")))
    print("wrote", OUT, OUT.stat().st_size)


if __name__ == "__main__":
    main()
