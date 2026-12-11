import {
  fmt,
  pad,
  seeded,
  store,
  theme,
  toneColor,
  walk,
  hub,
  within,
  ARCHS,
  type Arch,
  type AxBars,
  type AxHeat,
  type AxLine,
  type AxNetwork,
  type AxSearch,
  type AxSegment,
  type AxStrip,
  type AxTable,
  type AxTerrain,
  type Column,
  type Row,
} from "../ax";
import "./demo.css";
import SECTIONS from "./sections.html?raw";

/*
 * Demo tabs. Each tab shows a section of `sections.html` with generated data, as a tour of the toolkit's
 * elements:
 *   1. components: a specimen sheet of every DOM element, from panels and readouts to controls and type
 *   2. data: a filterable table beside line, scatter, distribution, timeline, heat and strip plots
 *   3. spatial: terrain with a scan profile, a globe, a schematic and a field map
 *   4. model: a transformer diagram with its config, attention pattern and parameter budget
 */

export const DEMOS = ["components", "data", "spatial", "model"];

const tpl = document.createElement("template");
tpl.innerHTML = SECTIONS;

type Q = <T extends Element = HTMLElement>(s: string) => T;

/** Returns a mount function that puts the demo section `name` on the stage and wires its data. */
export function mountDemo(name: string) {
  return (stage: HTMLElement) => {
    const src = tpl.content.querySelector(`[data-sec="${name}"]`)!;
    const sec = document.importNode(src, true) as HTMLElement;
    stage.append(sec);
    const $: Q = (s) => sec.querySelector(s)!;
    return WIRE[name]?.($, sec);
  };
}

function legends(root: ParentNode, $: Q) {
  const th = theme();
  const fill = (box: HTMLElement, line: AxLine) => {
    box.innerHTML = "";
    line.labels.slice(0, line.series.length).forEach((label, i) => {
      const s = document.createElement("span");
      s.style.color = toneColor(line.tones[i], th);
      s.innerHTML = `<i></i>${label}`;
      box.append(s);
    });
  };
  for (const box of root.querySelectorAll<HTMLElement>("[data-legend]")) fill(box, $<AxLine>(`#${box.dataset.legend}`));
}

/** Keeps the legends in `root` in step with palette changes until the returned function runs. */
function liveLegends(root: ParentNode, $: Q) {
  const run = () => legends(root, $);
  run();
  store.addEventListener("change", run);
  return () => store.removeEventListener("change", run);
}

/* datasets ------------------------------------------------------------ */

const REGIONS = ["NORTH-1", "NORTH-2", "EAST-1", "WEST-3", "SOUTH-2", "CORE"];
const NAMES = ["Bulldog", "Badger", "Firebrand", "Sentry", "Lantern", "Corsair", "Halyard", "Kestrel", "Meridian", "Osprey", "Tallow", "Vesper", "Warden", "Zephyr", "Cinder", "Arbor"];
const PREFIX = ["CF", "CT", "RX", "DV", "HX", "MK"];

function makeRows(n: number, seed: number): Row[] {
  const r = seeded(seed);
  return Array.from({ length: n }, (_, i) => {
    const load = Math.min(0.98, 0.15 + r() * 0.8);
    const s = r();
    const status = load > 0.9 ? "alert:H" + pad(50 + ((r() * 40) | 0), 2) : s < 0.12 ? "warn:W" + pad((r() * 30) | 0, 2) : s < 0.2 ? "idle:IDLE" : "ok:OK";
    return {
      id: pad(Math.floor(r() * 999999), 6),
      name: `${PREFIX[(r() * PREFIX.length) | 0]}-${pad(((r() * 400) | 0) + 1, 3)} ${NAMES[(r() * NAMES.length) | 0]}`,
      region: REGIONS[(r() * REGIONS.length) | 0],
      rows: Math.floor(2000 + r() * 980000),
      lat: 4 + r() * 90,
      delta: (r() - 0.5) * 12,
      load,
      trend: walk(24, seed + i * 3, 0.5, 0.2),
      status,
    };
  });
}

const COLS_TB: Column[] = [
  { key: "id", label: "Id", type: "id" },
  { key: "name", label: "Series", type: "text" },
  { key: "rows", label: "Rows", type: "num", bar: true, jitter: 0.002 },
  { key: "lat", label: "Latency", type: "num", decimals: 1, unit: "ms", bar: true, jitter: 0.05 },
  { key: "delta", label: "Δ%", type: "delta" },
  { key: "load", label: "Load", type: "seg", alert: 0.9, jitter: 0.05 },
  { key: "trend", label: "Trend 24h", type: "spark" },
  { key: "status", label: "Code", type: "status" },
];

function wireFilter(table: AxTable, search: AxSearch, status?: AxSegment) {
  const apply = () => {
    const q = search.value.trim().toLowerCase();
    const st = status?.value ?? "all";
    table.filter(
      !q && st === "all"
        ? null
        : (r) => (st === "all" || String(r.status).startsWith(st)) && (!q || `${r.id} ${r.name} ${r.region}`.toLowerCase().includes(q)),
    );
    search.count(table.visible, table.rows.length);
  };
  search.addEventListener("input", apply);
  status?.addEventListener("change", apply);
  apply();
}

/*
 * Links a registry row to the views that show its region and trend, through the hub: its region's row in the P5 heat
 * map, its region's track in P6, and its trend as a ghost trace in P1. Hovering or selecting a row runs the hub's
 * ripple across those views.
 */
function linkRegistry($: Q, tb: AxTable) {
  const heat = $<AxHeat>(".d-heat ax-heat");
  const strip = $<AxStrip>(".d-strip ax-strip");
  const line = $<AxLine>("#pl-line");
  const ID = (r: Row) => `ser:${r.id}`;
  const byId = new Map(tb.rows.map((r) => [ID(r), r]));
  const region = (id: string) => REGIONS.indexOf(String(byId.get(id)?.region));
  const sel = (r: Row | null) => hub.select(r ? [ID(r)] : []);
  tb.addEventListener("select", (e) => sel((e as CustomEvent<Row | null>).detail), { signal: hub.signal });
  tb.addEventListener("pointerover", (e) => {
    const r = tb.rowAt(e.target as Element);
    hub.setHover(r ? ID(r) : null);
  }, { signal: hub.signal });
  tb.addEventListener("pointerleave", () => hub.setHover(null), { signal: hub.signal });
  hub.anchor((id) => {
    const r = byId.get(id);
    const tr = r && tb.rowEl(r);
    if (!tr) return null;
    const rc = tr.getBoundingClientRect();
    const p = { x: rc.left + rc.width / 2, y: rc.top + rc.height / 2, w: rc.width, h: rc.height, kind: "row" as const };
    return within(tb, p) ? p : null;
  });
  // the lock holds the row's label, since the view outlines the row's cells itself
  const label = (v: Element, p: { x: number; y: number; h: number }) => {
    const l = v.getBoundingClientRect().left + 2;
    return { x: (l + p.x - 3) / 2, y: p.y, w: p.x - 3 - l, h: p.h, kind: "row" as const };
  };
  hub.anchor((id) => (region(id) >= 0 ? label(heat, heat.rowPoint(region(id))) : null));
  hub.anchor((id) => (region(id) >= 0 ? label(strip, strip.trackPoint(region(id))) : null));
  hub.anchor((id) => {
    const t = byId.get(id)?.trend as number[] | undefined;
    // the lock sits on the trace's next to last sample, clear of the end-value tags beyond the plot's right edge
    const n = t?.length ?? 0;
    const p = n > 2 && line.toClient((n - 2) / (n - 1), t![n - 2]);
    return p ? { ...p, kind: "point" as const } : null;
  });
  const paint = () => {
    const lit = [...byId.keys()].filter((id) => hub.isLit(id));
    const rows = [...new Set(lit.map(region))].filter((i) => i >= 0);
    heat.lit = rows;
    strip.lit = rows;
    const g = byId.get(hub.hover && byId.has(hub.hover) ? hub.hover : lit[0]);
    line.ghost = g ? { values: g.trend as number[], label: `TREND ${String(g.name).split(" ")[0]}` } : null;
    tb.redecorate();
  };
  tb.decorate = (r, tr) => tr.classList.toggle("is-lit", hub.isLit(ID(r)));
  hub.addEventListener("change", paint, { signal: hub.signal });
}

/* wiring -------------------------------------------------------------- */

const WIRE: Record<string, ($: Q, root: HTMLElement) => (() => void) | void> = {
  data: ($, root) => {
    const tb = $<AxTable>("#tb");
    tb.columns = COLS_TB;
    tb.groupBy = { key: "region", noun: "series", stat: { label: "Med lat", key: "lat", of: "median" } };
    tb.rows = makeRows(160, 17);
    tb.sortBy("load", false);
    wireFilter(tb, $<AxSearch>("#tb-search"), $<AxSegment>("#tb-status"));
    tb.select(tb.rows[0]);
    linkRegistry($, tb);
    return liveLegends(root, $);
  },
  components: ($) => {
    const ctlSearch = $<AxSearch>("#ctl-search");
    ctlSearch.count(1244, 1244);
    ctlSearch.addEventListener("input", () => ctlSearch.count(ctlSearch.value ? Math.max(0, 1244 - ctlSearch.value.length * 397) : 1244, 1244));
  },
  spatial: ($) => {
    const terrain = $<AxTerrain>("#terrain");
    const scanLine = $<AxLine>("#scan-line");
    terrain.addEventListener("scan", (e) => {
      const { profile } = (e as CustomEvent).detail;
      scanLine.data = { series: [profile] };
    });
    requestAnimationFrame(() => {
      const bars = $<AxBars>("#elev-bars");
      bars.data = terrain.histogram(18);
    });
  },
  model: ($) => {
    const net = $<AxNetwork>("#net");
    const archSeg = $<AxSegment>("#arch-seg");

    function paramRows(a: Arch): Row[] {
      const d = a.dModel, L = a.layers, kv = (d / a.heads) * a.kvHeads;
      const gpt = a.norm === "LayerNorm";
      const parts: [string, string, number][] = [
        ["Token embedding", `${fmt(a.vocab)}\u00D7${d}`, a.vocab * d],
        ["Positions", gpt ? `${a.ctx}\u00D7${d}` : "RoPE", gpt ? a.ctx * d : 0],
        ["Attention", `${L}\u00D7 QKVO`, L * (gpt ? 4 * d * d + 4 * d : 2 * d * d + 2 * d * kv)],
        ["MLP", `${L}\u00D7 ${gpt ? "2" : "3"}\u00D7${d}\u00D7${a.dFF}`, L * (gpt ? 2 * d * a.dFF + a.dFF + d : 3 * d * a.dFF)],
        ["Norms", `${2 * L + 1}\u00D7 ${gpt ? "2" : "1"}\u00D7${d}`, (2 * L + 1) * d * (gpt ? 2 : 1)],
        ["LM head", gpt ? "Tied to WTE" : `${d}\u00D7${fmt(a.vocab)}`, gpt ? 0 : a.vocab * d],
      ];
      const total = parts.reduce((s, p) => s + p[2], 0);
      return parts.map(([name, shape, n]) => ({ name, shape, params: n / 1e6, share: n / total }));
    }

    const paramTbl = $<AxTable>("#param-tbl");
    paramTbl.columns = [
      { key: "name", label: "Component", type: "text" },
      { key: "shape", label: "Shape", type: "id" },
      { key: "params", label: "Params", type: "num", decimals: 2, unit: "M" },
      { key: "share", label: "Share", type: "seg" },
    ];

    function causal(layer: number, head: number) {
      const r = seeded(layer * 97 + head * 13 + 1);
      const kind = head % 3;
      return Array.from({ length: 16 }, (_, q) => {
        const w = Array.from({ length: 16 }, (_, k) => {
          if (k > q) return 0;
          const base = kind === 0 ? (k === q ? 3 : 0) : kind === 1 ? (k === q - 1 ? 3 : 0) : k === 0 ? 2.5 : 0;
          return Math.exp(base + r() * 1.2);
        });
        const s = w.reduce((a, b) => a + b, 0);
        // square root lifts the small causal weights into view; the diagonal and sink heads stay brightest
        return w.map((v) => Math.sqrt(v / s) * 0.86);
      });
    }

    function setLayer(i: number) {
      const a = net.arch;
      const head = i % a.heads;
      $("#layer-rule span").textContent = `Layer ${pad(i, 2)}`;
      const norm = 1.1 + (i / a.layers) * 6.5 + seeded(i + 3)() * 0.8;
      const st = $("#layer-stat");
      st.setAttribute("value", norm.toFixed(2));
      st.setAttribute("foot", `d=${a.dModel} // ${a.act}`);
      const attn = 2 * a.dModel * a.dModel + 2 * a.dModel * ((a.dModel / a.heads) * a.kvHeads);
      const mlp = (a.norm === "LayerNorm" ? 2 : 3) * a.dModel * a.dFF;
      $("#layer-seg-a").setAttribute("value", String(attn / (attn + mlp)));
      $("#layer-seg-m").setAttribute("value", String(mlp / (attn + mlp)));
      const heat = $<AxHeat>("#attn");
      heat.data = { cells: causal(i, head), rows: Array.from({ length: 16 }, (_, k) => `T${pad(k, 2)}`) };
    }

    function setArch(key: string) {
      const a = ARCHS[key];
      net.setAttribute("arch", key);
      const kv = $("#arch-kv");
      kv.innerHTML = "";
      for (const [k, v] of [
        ["Model", a.name],
        ["Params", a.params],
        ["Layers", String(a.layers)],
        ["Heads", `${a.heads} Q / ${a.kvHeads} KV`],
        ["d_model", fmt(a.dModel)],
        ["Head dim", String(a.dModel / a.heads)],
        ["d_ff", fmt(a.dFF)],
        ["Vocab", fmt(a.vocab)],
        ["Context", fmt(a.ctx)],
        ["Norm", a.norm],
        ["Activation", a.act],
        ["Positions", a.pos],
      ]) {
        const e = document.createElement("ax-kv");
        e.setAttribute("k", k);
        e.setAttribute("v", v);
        kv.append(e);
      }
      paramTbl.rows = paramRows(a);
      const tiles = document.createElement("ax-tiles");
      tiles.id = "param-tiles";
      tiles.setAttribute("items", `${a.layers}:LAYERS,${a.heads}:Q HEADS,${a.kvHeads}:KV HEADS,${a.dModel / a.heads}:HEAD DIM`);
      tiles.setAttribute("warn", "0");
      $("#param-tiles").replaceWith(tiles);
      const kvBytes = 2 * a.layers * (a.dModel / a.heads) * a.kvHeads * 2;
      const total = paramRows(a).reduce((s, r) => s + (r.params as number), 0);
      const emb = (a.vocab * a.dModel * (a.norm === "LayerNorm" ? 1 : 2)) / 1e6 + (a.norm === "LayerNorm" ? (a.ctx * a.dModel) / 1e6 : 0);
      $("#mem-w").setAttribute("v", total * 2 > 1000 ? (total * 2 / 1000).toFixed(1) : fmt(total * 2));
      $("#mem-w").setAttribute("u", total * 2 > 1000 ? "GB" : "MB");
      $("#mem-kv").setAttribute("v", (kvBytes / 1024).toFixed(1));
      $("#mem-ne").setAttribute("v", fmt(total - emb, 1));
      const bars = $<AxBars>("#act-bars");
      const r = seeded(a.layers);
      bars.setAttribute("every", a.layers > 16 ? "4" : "1");
      bars.data = Array.from({ length: a.layers }, (_, i) => 0.25 + (i / a.layers) * 0.6 + r() * 0.12);
      const old = $("#head-matrix");
      const m = document.createElement("ax-matrix");
      m.id = "head-matrix";
      m.setAttribute("cols", String(Math.min(a.heads, 16)));
      m.setAttribute("rows", String(Math.ceil(a.heads / 16)));
      m.setAttribute("seed", String(a.heads));
      m.setAttribute("sample", "");
      m.setAttribute("live", "");
      old.replaceWith(m);
      setLayer(Math.min(net.selected, a.layers - 1));
    }

    archSeg.addEventListener("change", () => setArch(archSeg.value));
    net.addEventListener("layer", (e) => setLayer((e as CustomEvent).detail));
    setArch("gpt2");
  },
};
