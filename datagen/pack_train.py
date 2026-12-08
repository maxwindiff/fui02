"""Pack the training run in out/train into the two files the apps load.

train.json is columnar: one array per field per rank, the model statistics per sampled step, and the eval and
checkpoint events. trace.json holds the profiled steps from every rank: slices with their nesting depth, names
and argument records interned into tables, and the forward-to-backward flow pairs. Slices shorter than a
microsecond are dropped; they are view and stride bookkeeping and make up most of the events.
"""

import json
from pathlib import Path

SRC = Path(__file__).parent / "out" / "train"
DST = Path(__file__).parent.parent / "ax" / "public" / "data"


def rnd(x, k=5):
    return round(x, k)


def train():
    meta = json.loads((SRC / "meta.json").read_text())
    ranks = []
    for r in range(meta["world"]):
        rows = [json.loads(l) for l in (SRC / f"rank{r}.jsonl").read_text().splitlines()]
        col = {k: [rnd(x[k], 5) for x in rows] for k in ("t0", "t1", "data", "fwd", "bwd", "opt", "loss", "gloss", "gnorm", "lr")}
        col["rss"] = [round(x["rss"], 1) for x in rows]
        col["ar"] = [[rnd(v, 5) for v in x["ar"]] for x in rows]
        ranks.append(col)
    stats = [json.loads(l) for l in (SRC / "model.jsonl").read_text().splitlines()]
    groups = list(stats[0]["groups"].keys())
    model = {
        "steps": [s["step"] for s in stats],
        "groups": groups,
        "g": [[rnd(s["groups"][k]["g"], 5) for k in groups] for s in stats],
        "u": [[rnd(s["groups"][k]["u"], 6) for k in groups] for s in stats],
        "w": [[rnd(s["groups"][k]["w"], 3) for k in groups] for s in stats],
        "act": [[rnd(v, 3) for v in s["act"]] for s in stats],
        "ent": [[[rnd(v, 3) for v in layer] for layer in s["ent"]] for s in stats],
    }
    events = [json.loads(l) for l in (SRC / "events.jsonl").read_text().splitlines()]
    out = {"meta": meta, "ranks": ranks, "model": model, "events": events}
    (DST / "train.json").write_text(json.dumps(out, separators=(",", ":")))
    print("train.json", (DST / "train.json").stat().st_size)


def trace():
    names, name_ix = [], {}
    args, arg_ix = [], {}

    def intern(tab, ix, v):
        k = json.dumps(v, sort_keys=True) if not isinstance(v, str) else v
        if k not in ix:
            ix[k] = len(tab)
            tab.append(v)
        return ix[k]

    ranks = []
    t_min = None
    raw = []
    meta = json.loads((SRC / "meta.json").read_text())
    for r in range(meta["world"]):
        d = json.loads((SRC / f"trace_rank{r}.json").read_text())
        ev = d["traceEvents"]
        xs = [e for e in ev if e.get("ph") == "X" and e.get("cat") in ("cpu_op", "user_annotation") and e.get("dur", 0) >= 1]
        t0 = min(e["ts"] for e in xs)
        t_min = t0 if t_min is None else min(t_min, t0)
        raw.append((r, d, ev, xs))

    for r, d, ev, xs in raw:
        tids = sorted({e["tid"] for e in xs}, key=lambda t: -sum(1 for e in xs if e["tid"] == t))
        threads = []
        for ti, tid in enumerate(tids):
            es = sorted((e for e in xs if e["tid"] == tid), key=lambda e: (e["ts"], -e["dur"]))
            stack, rows = [], []
            for e in es:
                end = e["ts"] + e["dur"]
                while stack and stack[-1] <= e["ts"] + 1e-3:
                    stack.pop()
                depth = len(stack)
                stack.append(end)
                a = e.get("args", {})
                keep = {k: a[k] for k in ("Input Dims", "Input type", "Concrete Inputs") if k in a and a[k] not in ([], [""], None)}
                rows.append([round(e["ts"] - t_min, 1), round(e["dur"], 1), depth, intern(names, name_ix, e["name"]),
                             intern(args, arg_ix, keep) if keep else -1, 1 if e.get("cat") == "user_annotation" else 0])
            threads.append({"tid": tid, "name": "main" if ti == 0 else f"gloo {ti}", "slices": rows})
        flows = {}
        for e in ev:
            if e.get("ph") in ("s", "f") and e.get("cat") == "fwdbwd":
                flows.setdefault(e["id"], {})[e["ph"]] = [round(e["ts"] - t_min, 1), tids.index(e["tid"]) if e["tid"] in tids else 0]
        pairs = [[v["s"][0], v["s"][1], v["f"][0], v["f"][1]] for v in flows.values() if "s" in v and "f" in v]
        ranks.append({"rank": r, "pid": raw[r][3][0]["pid"], "threads": threads, "flows": pairs})
        print("rank", r, "slices", sum(len(t["slices"]) for t in threads), "flows", len(pairs))

    out = {"meta": {"unit": "us", "steps": meta["profile"], "host": raw[0][1].get("host_name", ""), "torch": meta["torch"]},
           "names": names, "args": args, "ranks": ranks}
    (DST / "trace.json").write_text(json.dumps(out, separators=(",", ":")))
    print("trace.json", (DST / "trace.json").stat().st_size)


if __name__ == "__main__":
    DST.mkdir(parents=True, exist_ok=True)
    train()
    trace()
