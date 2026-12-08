"""Disassemble re/target with the system objdump and write what a reverse-engineering tool shows.

Functions, instructions with raw bytes and source lines, basic blocks and control-flow edges, the call graph,
cross-references to strings and data, section bytes for the hex view, and the source file from the debug info.

Writes ../ax/public/data/re.json.
"""

import json
import re
import subprocess
from pathlib import Path

HERE = Path(__file__).parent
BIN = HERE / "target"
OUT = HERE.parent.parent / "ax" / "public" / "data" / "re.json"


def sh(*a):
    return subprocess.run(a, check=True, capture_output=True, text=True).stdout


def main():
    lines = {}
    cur = None
    for ln in sh("objdump", "-d", "--line-numbers", str(BIN)).splitlines():
        m = re.match(r"; .*target\.c:(\d+)", ln)
        if m:
            cur = int(m.group(1))
            continue
        m = re.match(r"\s*([0-9a-f]+):", ln)
        if m and cur:
            lines[int(m.group(1), 16)] = cur

    funcs, fn = [], None
    for ln in sh("objdump", "--macho", "-d", str(BIN)).splitlines():
        if re.match(r"^_\w+:$", ln):
            fn = {"name": ln[:-1], "insns": []}
            funcs.append(fn)
            continue
        m = re.match(r"^([0-9a-f]+):\t([0-9a-f]{2}(?: [0-9a-f]{2}){3})\s*\t(\S+)\t?([^;]*)(?:; (.*))?$", ln)
        if m and fn:
            addr = int(m.group(1), 16)
            fn["insns"].append({"a": addr, "b": m.group(2).strip(), "m": m.group(3), "o": m.group(4).strip(),
                                "c": (m.group(5) or "").strip(), "l": lines.get(addr)})

    syms = {}
    for ln in sh("nm", "-n", str(BIN)).splitlines():
        p = ln.split()
        if len(p) == 3:
            syms[int(p[0], 16)] = p[2]
    by_name = {f["name"]: f for f in funcs}
    funcs = [f for f in funcs if f["insns"]]
    by_name = {f["name"]: f for f in funcs}

    xrefs = []
    for f in funcs:
        ins = f["insns"]
        f["start"], f["end"] = ins[0]["a"], ins[-1]["a"] + 4
        leaders = {f["start"]}
        for i, x in enumerate(ins):
            tgt = branch_target(x)
            if x["m"] in ("b", "ret", "br") or x["m"].startswith(("b.", "cb", "tb")):
                if i + 1 < len(ins):
                    leaders.add(ins[i + 1]["a"])
                if tgt is not None and f["start"] <= tgt < f["end"]:
                    leaders.add(tgt)
        order = sorted(leaders)
        blocks = []
        for bi, s in enumerate(order):
            e = order[bi + 1] if bi + 1 < len(order) else f["end"]
            blocks.append({"id": bi, "start": s, "end": e, "n": sum(1 for x in ins if s <= x["a"] < e), "succ": []})
        bid = {b["start"]: b["id"] for b in blocks}
        for b in blocks:
            last = next(x for x in reversed(ins) if b["start"] <= x["a"] < b["end"])
            tgt = branch_target(last)
            m = last["m"]
            nxt = b["end"] if b["end"] < f["end"] else None
            if m == "ret":
                pass
            elif m == "b":
                if tgt in bid:
                    b["succ"].append([bid[tgt], "jump"])
            elif m.startswith(("b.", "cb", "tb")):
                if tgt in bid:
                    b["succ"].append([bid[tgt], "taken"])
                if nxt in bid:
                    b["succ"].append([bid[nxt], "fall"])
            elif nxt in bid:
                b["succ"].append([bid[nxt], "fall"])
        f["blocks"] = blocks

        for i, x in enumerate(ins):
            if x["m"] == "bl":
                callee = x["o"] if x["o"].startswith("_") else x["c"].replace("symbol stub for: ", "")
                xrefs.append({"from": x["a"], "fn": f["name"], "to": callee, "kind": "call"})
                x["ref"] = callee
            if "literal pool for:" in x["c"]:
                s = x["c"].split("literal pool for: ", 1)[1].strip('"')
                xrefs.append({"from": x["a"], "fn": f["name"], "to": s, "kind": "string"})
                x["ref"] = s
            if x["m"] == "add" and i and ins[i - 1]["m"] == "adrp":
                m2 = re.search(r"#0x([0-9a-f]+)", x["o"])
                if m2:
                    a = 0x100000000 + int(m2.group(1), 16)
                    if a in syms and syms[a] not in by_name:
                        xrefs.append({"from": x["a"], "fn": f["name"], "to": syms[a], "kind": "data"})
                        x["ref"] = syms[a]
            if x["m"] in ("b",) or x["m"].startswith(("b.", "cb", "tb")):
                t = branch_target(x)
                if t is not None:
                    x["t"] = t

    sections = []
    for ln in sh("objdump", "-h", str(BIN)).splitlines():
        m = re.match(r"\s*\d+ (\S+)\s+([0-9a-f]+) ([0-9a-f]+) (\S+)", ln)
        if m:
            sections.append({"name": m.group(1), "size": int(m.group(2), 16), "addr": int(m.group(3), 16), "type": m.group(4)})
    seg = {"__text": "__TEXT", "__stubs": "__TEXT", "__cstring": "__TEXT", "__unwind_info": "__TEXT", "__got": "__DATA_CONST"}
    hexes = {}
    for s in sections:
        segname = seg.get(s["name"]) or ("__TEXT" if s["addr"] < 0x100004000 else "__DATA_CONST")
        s["segment"] = segname
        out = sh("otool", "-X", "-s", segname, s["name"], str(BIN))
        data = []
        for ln in out.splitlines():
            p = ln.split()
            if len(p) > 1 and re.fullmatch(r"[0-9a-f]{8,16}", p[0]):
                for w in p[1:]:
                    if len(w) == 8:
                        data += [w[6:8], w[4:6], w[2:4], w[0:2]]
                    else:
                        data.append(w)
        hexes[f"{segname},{s['name']}@{s['addr']:x}"] = "".join(data)

    strings = []
    for ln in sh("strings", "-a", "-t", "x", str(BIN)).splitlines():
        p = ln.strip().split(" ", 1)
        cs = next(s for s in sections if s["name"] == "__cstring")
        a = 0x100000000 + int(p[0], 16) if len(p) == 2 else 0
        if cs["addr"] <= a < cs["addr"] + cs["size"]:
            strings.append({"addr": a, "s": p[1], "refs": [x["from"] for x in xrefs if x["to"] == p[1]]})

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        "file": "target", "format": "Mach-O 64-bit arm64", "size": BIN.stat().st_size,
        "compiler": sh("clang", "--version").splitlines()[0], "flags": "-O2 -g -arch arm64",
        "entry": by_name["_main"]["start"],
        "functions": [{k: v for k, v in f.items()} for f in funcs],
        "symbols": [{"addr": a, "name": n} for a, n in sorted(syms.items())],
        "imports": sorted({x["to"] for x in xrefs if x["kind"] == "call" and x["to"] not in by_name}),
        "xrefs": xrefs, "sections": sections, "hex": hexes, "strings": strings,
        "source": (HERE / "target.c").read_text(),
    }, separators=(",", ":")))
    print("wrote", OUT, OUT.stat().st_size, "funcs", len(funcs), "insns", sum(len(f["insns"]) for f in funcs))


def branch_target(x):
    if x["m"] in ("bl",) or not (x["m"] == "b" or x["m"].startswith(("b.", "cb", "tb"))):
        return None
    m = re.search(r"0x([0-9a-f]+)\s*$", x["o"])
    return int(m.group(1), 16) if m else None


if __name__ == "__main__":
    main()
