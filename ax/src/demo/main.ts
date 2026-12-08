import {
  defineAll,
  store,
  bootTree,
  ticker,
  onData,
  pad,
  fmt,
  seeded,
  walk,
  theme,
  toneColor,
  PALETTES,
  type Settings,
  type Column,
  type Row,
  type AxTable,
  type AxTabs,
  type AxSearch,
  type AxSegment,
  type AxSlider,
  type AxToggle,
  type AxLine,
  type AxTerrain,
  type AxNetwork,
  type AxHeat,
  type AxBars,
  type Arch,
  ARCHS,
} from "../ax";
import "./demo.css";

store.apply();
defineAll();

const $ = <T extends Element = HTMLElement>(s: string, root: ParentNode = document) => root.querySelector(s) as T;
const $$ = <T extends Element = HTMLElement>(s: string, root: ParentNode = document) => Array.from(root.querySelectorAll(s)) as T[];

const app = $("#app");
const tabs = $<AxTabs>("#tabs");
const sections = $$("section.sec");

function show(name: string, boot = true) {
  if (!tabs.options.includes(name)) name = tabs.options[0];
  tabs.value = name;
  let target: HTMLElement | null = null;
  for (const s of sections) {
    s.hidden = s.dataset.sec !== name;
    if (!s.hidden) target = s;
  }
  history.replaceState?.(null, "", `#${name}`);
  if (boot && target) requestAnimationFrame(() => bootTree(target!, 0, 24, 700));
}
tabs.addEventListener("change", () => show(tabs.value));

const devBtn = $("#dev-btn");
function setDev(open: boolean) {
  app.classList.toggle("dev-open", open);
  devBtn.toggleAttribute("active", open);
  localStorage.setItem("ax.dev", open ? "1" : "0");
  if (open) bootTree($("#dev"), 0, 16, 400);
}
devBtn.addEventListener("click", () => setDev(!app.classList.contains("dev-open")));

window.addEventListener("keydown", (e) => {
  const t = e.target as HTMLElement;
  if (t.closest("input, ax-slider, ax-range, ax-segment")) return;
  if (e.key === "`") setDev(!app.classList.contains("dev-open"));
  if (e.key === "/") {
    const s = $<AxSearch>(".sec:not([hidden]) ax-search");
    if (s) {
      e.preventDefault();
      s.focusInput();
    }
  }
  const n = Number(e.key);
  if (Number.isInteger(n) && n < tabs.options.length && !e.metaKey && !e.ctrlKey) show(tabs.options[n]);
});

/* dev panel ----------------------------------------------------------- */

$<AxSegment>(".dev__pal").setAttribute("options", Object.entries(PALETTES).map(([k, p]) => `${k}=${p.label}`).join(","));

function syncControls() {
  for (const c of $$<HTMLElement>("#dev [data-key]")) {
    const v = store.get(c.dataset.key as keyof Settings);
    if (c.tagName === "AX-SLIDER") (c as AxSlider).value = v as number;
    else if (c.tagName === "AX-TOGGLE") (c as AxToggle).checked = v as boolean;
    else (c as AxSegment).value = String(v);
  }
  const p = PALETTES[store.s.palette];
  const inks = $("#dev-inks");
  inks.innerHTML = "";
  for (const k of ["void", "panel", "band", "line", "text", "accent", "s1", "s2", "s3", "s4", "ok", "warn", "alert"] as const) {
    const row = document.createElement("div");
    row.className = "dev__ink";
    row.innerHTML = `<i style="background:${p[k]}"></i><span>${k.toUpperCase()}</span><b>${p[k].toUpperCase()}</b>`;
    inks.append(row);
  }
  legends();
}

for (const c of $$<HTMLElement>("#dev [data-key]")) {
  const key = c.dataset.key as keyof Settings;
  c.addEventListener(c.tagName === "AX-SLIDER" ? "input" : "change", () => {
    if (c.tagName === "AX-SLIDER") store.set(key, (c as AxSlider).value as never);
    else if (c.tagName === "AX-TOGGLE") store.set(key, (c as AxToggle).checked as never);
    else store.set(key, (c as AxSegment).value as never);
  });
}

$("#act-boot").addEventListener("click", () => {
  const active = sections.find((s) => !s.hidden);
  if (active) bootTree(active, 0, 24, 700);
});
$("#act-reset").addEventListener("click", () => store.reset());
$("#act-copy").addEventListener("click", async () => {
  const css = `:root {\n${Object.entries(store.cssVars()).map(([k, v]) => `  ${k}: ${v};`).join("\n")}\n}\n`;
  const btn = $("#act-copy");
  try {
    await navigator.clipboard.writeText(css);
    btn.textContent = "Copied";
  } catch {
    btn.textContent = "Blocked";
  }
  setTimeout(() => (btn.textContent = "Copy CSS"), 1200);
});

/* legends ------------------------------------------------------------- */

function legends() {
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
  fill($("#ov-legend"), $<AxLine>("#ov-line"));
  for (const box of $$("[data-legend]")) fill(box, $<AxLine>(`#${box.dataset.legend}`));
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

const COLS_OV: Column[] = [
  { key: "id", label: "Id", type: "id" },
  { key: "name", label: "Entity", type: "text" },
  { key: "lat", label: "Lat", type: "num", decimals: 1, unit: "ms", jitter: 0.06 },
  { key: "delta", label: "Δ%", type: "delta" },
  { key: "load", label: "Load", type: "seg", warn: 0.7, alert: 0.9, jitter: 0.06 },
  { key: "status", label: "Code", type: "status" },
];

const COLS_TB: Column[] = [
  { key: "id", label: "Id", type: "id" },
  { key: "name", label: "Series", type: "text" },
  { key: "region", label: "Region", type: "text" },
  { key: "rows", label: "Rows", type: "num", jitter: 0.002 },
  { key: "lat", label: "Latency", type: "num", decimals: 1, unit: "ms", jitter: 0.05 },
  { key: "delta", label: "Δ%", type: "delta" },
  { key: "load", label: "Load", type: "seg", warn: 0.7, alert: 0.9, jitter: 0.05 },
  { key: "trend", label: "Trend 24h", type: "spark" },
  { key: "status", label: "Code", type: "status" },
];

const ovTbl = $<AxTable>("#ov-tbl");
ovTbl.columns = COLS_OV;
ovTbl.rows = makeRows(40, 3);
ovTbl.sortBy("lat", false);

const tb = $<AxTable>("#tb");
tb.columns = COLS_TB;
tb.rows = makeRows(160, 17);
tb.sortBy("load", false);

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
wireFilter(ovTbl, $<AxSearch>("#ov-search"));

const frTbl = $<AxTable>("#fr-tbl");
frTbl.columns = [COLS_TB[0], COLS_TB[1], COLS_TB[4], COLS_TB[5], COLS_TB[6], COLS_TB[8]];
frTbl.rows = makeRows(24, 41);
const tyTbl = $<AxTable>("#ty-tbl");
tyTbl.columns = [COLS_TB[0], COLS_TB[1], COLS_TB[2], COLS_TB[3], COLS_TB[4], COLS_TB[5], COLS_TB[8]];
tyTbl.rows = makeRows(48, 57);
const frSeg = $<AxSegment>("#fr-seg");
frSeg.addEventListener("change", () => frTbl.filter(frSeg.value === "all" ? null : (r) => String(r.status).startsWith(frSeg.value)));
wireFilter(tb, $<AxSearch>("#tb-search"), $<AxSegment>("#tb-status"));

const selStat = $("#tb-sel-stat");
const selKv = $("#tb-sel-kv");
const selLine = $<AxLine>("#tb-sel-line");
tb.addEventListener("select", (e) => {
  const r = (e as CustomEvent).detail as Row | null;
  if (!r) return;
  selStat.setAttribute("value", String(r.lat));
  selStat.setAttribute("label", `Latency // ${r.id}`);
  const [st, code] = String(r.status).split(":");
  selKv.innerHTML = "";
  for (const [k, v, u, tone] of [
    ["Series", String(r.name), "", ""],
    ["Region", String(r.region), "", ""],
    ["Rows", fmt(r.rows as number), "", ""],
    ["Δ 24h", `${(r.delta as number) >= 0 ? "+" : "−"}${Math.abs(r.delta as number).toFixed(1)}`, "%", (r.delta as number) >= 0 ? "ok" : "alert"],
    ["Code", code, "", st === "ok" ? "ok" : st === "idle" ? "" : st],
  ]) {
    const kv = document.createElement("ax-kv");
    kv.setAttribute("k", k);
    kv.setAttribute("v", v);
    if (u) kv.setAttribute("u", u);
    if (tone) kv.setAttribute("tone", tone);
    selKv.append(kv);
  }
  const seed = Number(r.id);
  selLine.series = [walk(64, seed, 0.5, 0.2, 0.12), walk(64, seed + 5, 0.62, 0.12, 0.08)];
  selLine.invalidate();
  const b = document.createElement("ax-bullet");
  b.id = "tb-sel-bullet";
  b.setAttribute("k", "vs target");
  b.setAttribute("value", String(r.load));
  b.setAttribute("target", "0.75");
  b.setAttribute("strict", "");
  $("#tb-sel-bullet").replaceWith(b);
});
tb.select(tb.rows[0]);
ovTbl.select(ovTbl.rows[2]);

$("#sc").addEventListener("brush", (e) => {
  const { n, total } = (e as CustomEvent).detail;
  $("#sc-count").textContent = n === total ? `${fmt(total)} pts // 3 clusters` : `SEL ${fmt(n)} / ${fmt(total)}`;
});

const ctlSearch = $<AxSearch>("#ctl-search");
ctlSearch.count(1244, 1244);
ctlSearch.addEventListener("input", () => ctlSearch.count(ctlSearch.value ? Math.max(0, 1244 - ctlSearch.value.length * 397) : 1244, 1244));

/* spatial ------------------------------------------------------------- */

const terrain = $<AxTerrain>("#terrain");
const scanLine = $<AxLine>("#scan-line");
terrain.addEventListener("scan", (e) => {
  const { col, x, profile } = (e as CustomEvent).detail;
  scanLine.series = [profile];
  scanLine.invalidate();
  $("#scan-meta").textContent = `X ${x.toFixed(2)} // COL ${pad(col, 3)}`;
});
requestAnimationFrame(() => {
  const bars = $<AxBars>("#elev-bars");
  bars.values = terrain.histogram(18);
  bars.invalidate();
});

/* model --------------------------------------------------------------- */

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
  $("#param-meta").textContent = `Total ${(total / 1e6).toFixed(1)}M`;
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
  $("#net-meta").textContent = `L${pad(i, 2)} // ${a.layers} layers`;
  const norm = 1.1 + (i / a.layers) * 6.5 + seeded(i + 3)() * 0.8;
  const st = $("#layer-stat");
  st.setAttribute("value", norm.toFixed(2));
  st.setAttribute("foot", `d=${a.dModel} // ${a.act}`);
  const attn = 2 * a.dModel * a.dModel + 2 * a.dModel * ((a.dModel / a.heads) * a.kvHeads);
  const mlp = (a.norm === "LayerNorm" ? 2 : 3) * a.dModel * a.dFF;
  $("#layer-seg-a").setAttribute("value", String(attn / (attn + mlp)));
  $("#layer-seg-m").setAttribute("value", String(mlp / (attn + mlp)));
  const heat = $<AxHeat>("#attn");
  heat.cells = causal(i, head);
  heat.rowLabels = Array.from({ length: 16 }, (_, k) => `T${pad(k, 2)}`);
  heat.invalidate();
  $("#attn-meta").textContent = `L${pad(i, 2)} H${pad(head, 2)} // causal 16`;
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
  bars.values = Array.from({ length: a.layers }, (_, i) => 0.25 + (i / a.layers) * 0.6 + r() * 0.12);
  bars.setAttribute("every", a.layers > 16 ? "4" : "1");
  bars.invalidate();
  const old = $("#head-matrix");
  const m = document.createElement("ax-matrix");
  m.id = "head-matrix";
  m.setAttribute("cols", String(Math.min(a.heads, 16)));
  m.setAttribute("rows", String(Math.ceil(a.heads / 16)));
  m.setAttribute("seed", String(a.heads));
  m.setAttribute("live", "");
  old.replaceWith(m);
  setLayer(Math.min(net.selected, a.layers - 1));
}

archSeg.addEventListener("change", () => setArch(archSeg.value));
net.addEventListener("layer", (e) => setLayer((e as CustomEvent).detail));
setArch("gpt2");

/* chrome -------------------------------------------------------------- */

const fps = $(".fps .ax-code__v");
let fpsAcc = 0;
onData((dt) => {
  fpsAcc += dt;
  if (fpsAcc < 0.5) return;
  fpsAcc = 0;
  fps.textContent = pad(Math.round(ticker.fps), 2);
});

const coord = $("#coord");
let pending: PointerEvent | null = null;
window.addEventListener("pointermove", (e) => {
  if (!pending)
    requestAnimationFrame(() => {
      if (pending) coord.textContent = `X:${pad(pending.clientX, 4)} Y:${pad(pending.clientY, 4)}`;
      pending = null;
    });
  pending = e;
});

store.addEventListener("change", syncControls);
syncControls();
const params = new URLSearchParams(location.search);
const palParam = params.get("palette");
if (palParam && PALETTES[palParam]) store.set("palette", palParam);
const devPref = params.get("dev") ?? localStorage.getItem("ax.dev");
setDev(devPref == null ? false : devPref === "1");
show(location.hash.slice(1) || "overview", false);
document.fonts.ready.then(() => requestAnimationFrame(() => bootTree(app, 0, 14, 900)));
