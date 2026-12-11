import { hub, alarms, onData, make, pad, bootTree, type VxTrend, type VxAlarmList, type VxKv, type Sev } from "../../vx";
import { makeObs, step, sample, series, LEVELS, CYCLE, type Obs } from "./model";
import { SsTerrain, SsTraces, SsTimeline } from "./views";

if (!customElements.get("ss-terrain")) {
  customElements.define("ss-terrain", SsTerrain);
  customElements.define("ss-traces", SsTraces);
  customElements.define("ss-timeline", SsTimeline);
}

const hms = (t: number) => {
  const s = Math.floor(t + 50400);
  return `${pad(Math.floor(s / 3600) % 24, 2)}:${pad(Math.floor(s / 60) % 60, 2)}:${pad(s % 60, 2)}`;
};

const LEVEL_TONE = ["ink2", "ink3", "ink", "alert"];

interface Rule {
  id: string;
  ref: (o: Obs) => string;
  label: string;
  text: (o: Obs) => string;
  sev: Sev;
  on: (o: Obs) => boolean;
}

const latestBig = (o: Obs) => [...o.quakes].reverse().find((q) => q.declared != null && q.mag >= 3 && o.t - q.t0 < 90);

const RULES: Rule[] = [
  { id: "M3", ref: (o) => `ev:${latestBig(o)?.id}`, label: "NETWORK", text: (o) => `ML ${latestBig(o)?.mag.toFixed(1)} EVENT DECLARED`, sev: 2, on: (o) => !!latestBig(o) },
  { id: "RSAM", ref: () => "rsam", label: "RSAM", text: () => "TREMOR AMPLITUDE HIGH", sev: 2, on: (o) => o.unrest > 0.6 },
  { id: "TELEM", ref: () => "sta:MYR", label: "MYR", text: () => "STATION TELEMETRY LOST", sev: 1, on: (o) => o.stas[11].offline },
  { id: "LEVEL", ref: () => "level", label: "ALERT", text: (o) => `ALERT LEVEL ${LEVELS[o.level]}`, sev: 3, on: (o) => o.level >= 3 },
];

let warmed: Obs | null = null;

/**
 * Runs a fresh observatory five minutes ahead, plus `?skip`, so the screen opens with history. The warm-up yields to
 * the browser every few hundred steps, since it takes about a tenth of a second in one piece.
 */
export async function warmSeismic() {
  const o = makeObs();
  const skip = Number(new URLSearchParams(location.search).get("skip")) || 0;
  for (let i = 0; i < (300 + skip) * 10; i++) {
    step(o, 0.1);
    if (i % 10 === 9) sample(o);
    if (i % 300 === 299) await new Promise((r) => setTimeout(r));
  }
  o.events = [];
  warmed = o;
}

export function mountSeismic(stage: HTMLElement, ctx: HTMLElement, foot: HTMLElement) {
  const o = warmed!;
  warmed = null;
  stage.innerHTML = `
    <div class="ss">
      <vx-plate class="ss-tracep" label="Waveforms // HHZ 50 SPS" code="W1" corners="tl br" fill="none"><ss-traces></ss-traces></vx-plate>
      <div class="ss-center">
        <div class="pl-mimic-head"><span class="pl-mimic-code">V1</span><span class="pl-mimic-title">Haldor volcano // network HV</span><vx-hazard class="pl-mimic-hz" dim></vx-hazard><span class="pl-legend"><i data-m="h2">P WAVE</i><i data-m="al">S WAVE</i><i data-m="power">HYPOCENTRE</i></span></div>
        <ss-terrain class="ss-terrain"></ss-terrain>
        <vx-plate class="ss-timep" label="Catalogue // 10 min" code="C1" corners="tl br" fill="none"><ss-timeline></ss-timeline></vx-plate>
      </div>
      <div class="ss-right">
        <vx-plate class="ss-alert" label="Alert level" code="L1" corners="tl br">
          <vx-stamp class="ss-level" size="l" variant="solid" hazard="right"></vx-stamp>
          <div class="ss-ladder"><i data-l="0">GREEN</i><i data-l="1">YELLOW</i><i data-l="2">ORANGE</i><i data-l="3">RED</i></div>
        </vx-plate>
        <vx-plate class="ss-vote" label="Network trigger" code="N1" corners="tl br">
          <div class="ss-vote__head"><b class="ss-vote__n">00</b><span>/ 12 STATIONS</span><i>DECLARE AT 05</i></div>
          <div class="ss-track">${"<i></i>".repeat(12)}</div>
          <div class="ss-cells"></div>
        </vx-plate>
        <vx-plate class="ss-event" label="Last event" code="E1" corners="tl br"></vx-plate>
        <vx-plate class="ss-rsamp" label="RSAM // tremor" code="T1" corners="tl br" fill="none"><vx-trend></vx-trend></vx-plate>
        <vx-plate class="ss-al" label="Alarms" code="A1" corners="tl br"><vx-alarm-list></vx-alarm-list></vx-plate>
      </div>
    </div>`;
  ctx.innerHTML = `
    <div class="ap-kpi"><b data-k="level">--</b><span>Alert</span></div>
    <div class="ap-kpi"><b data-k="rate">--</b><i>/HR</i><span>Event rate</span></div>
    <div class="ap-kpi"><b data-k="max">--</b><i>ML</i><span>Max 10 min</span></div>
    <div class="ap-kpi"><b data-k="sta">--</b><i>/12</i><span>Stations</span></div>
    <div class="ap-kpi ap-kpi--al"><b data-k="al">--</b><span>Unack</span></div>`;
  foot.innerHTML = `
    <span class="ap-foot__k">LOCAL</span><span class="ap-foot__v" data-f="t"></span>
    <span class="ap-foot__k">UNREST CYCLE</span><div class="ap-foot__bar"><i data-f="bar"></i></div>
    <span class="ap-foot__k">LAST</span><span class="ap-foot__v ap-foot__ev" data-f="ev">--</span>`;
  const $ = <T extends Element>(s: string, r: ParentNode = stage) => r.querySelector(s) as T;
  const terrain = $<SsTerrain>("ss-terrain"), traces = $<SsTraces>("ss-traces"), timeline = $<SsTimeline>("ss-timeline");
  terrain.obs = traces.obs = timeline.obs = o;
  const trend = $<VxTrend>("vx-trend");
  trend.span = 300;
  trend.pens = [
    { label: "RSAM", unit: "", lo: 0, hi: 60, data: series(o, "rsam"), digits: 1, tone: "ink3" },
    { label: "UNREST", unit: "%", lo: 0, hi: 100, data: series(o, "unrest"), tone: "ink4", limits: [60] },
  ];
  $<VxAlarmList>("vx-alarm-list").clock = hms;
  const level = $<HTMLElement>(".ss-level");
  const cells = $<HTMLElement>(".ss-cells");
  const cellEls = o.stas.map((s) => {
    const c = make("span", { class: "ss-cell" }, s.code);
    c.addEventListener("pointerenter", () => hub.setHover(`sta:${s.code}`));
    c.addEventListener("pointerleave", () => hub.setHover(null));
    c.addEventListener("click", () => hub.select(`sta:${s.code}`));
    cells.append(c);
    return c;
  });
  const cleanAnchor = hub.anchor((id) => {
    const i = o.stas.findIndex((s) => `sta:${s.code}` === id);
    if (i < 0) return null;
    const r = cellEls[i].getBoundingClientRect();
    return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2, r: 6 } : null;
  });
  const evPlate = $<HTMLElement>(".ss-event");
  const evStamp = make("vx-stamp", { size: "s", hazard: "none" });
  const evKv = ["ORIGIN", "DEPTH", "EPICENTRE", "PHASES", "RMS"].map((k) => make("vx-kv", { k }) as VxKv);
  const evBody = make("div", { class: "gs-target__body" });
  evBody.append(evStamp, ...evKv);
  evPlate.append(evBody);
  const kpi = (k: string) => ctx.querySelector(`[data-k="${k}"]`) as HTMLElement;
  const ft = (k: string) => foot.querySelector(`[data-f="${k}"]`) as HTMLElement;

  let shownEv = -1;
  function paintEvent() {
    const sel = hub.selected?.startsWith("ev:") ? Number(hub.selected.slice(3)) : null;
    const q = (sel != null ? o.quakes.find((x) => x.id === sel) : null) ?? [...o.quakes].reverse().find((x) => x.declared != null);
    if (!q || q.id === shownEv) return;
    shownEv = q.id;
    evPlate.setAttribute("label", sel != null ? `Event ${q.id}` : "Last event");
    evStamp.setAttribute("word", `ML ${q.mag.toFixed(1)}`);
    evStamp.setAttribute("sub", `EVENT ${q.id} // ${q.mag >= 3 ? "FELT" : "LOCATED"}`);
    evStamp.setAttribute("tone", q.mag >= 3 ? "alert" : "ink3");
    const vals = [hms(q.t0), `${q.depth.toFixed(2)} KM`, `${q.x >= 0 ? "E" : "W"}${Math.abs(q.x).toFixed(2)} ${q.z >= 0 ? "S" : "N"}${Math.abs(q.z).toFixed(2)} KM`, `${q.votes} P / ${q.votes} S`, `${(0.04 + 0.3 / (q.votes + 1)).toFixed(2)} S`];
    evKv.forEach((n, i) => (n.value = vals[i]));
    bootTree(evPlate, 0, 20, 300);
  }

  const was = new Map<string, boolean>();
  let acc = 0, seen = 0;
  hub.addEventListener("change", paintEvent, { signal: hub.signal });
  const stop = onData((dt) => {
    step(o, dt);
    acc += dt;
    if (acc >= 1) {
      acc -= 1;
      sample(o);
      trend.push();
    }
    timeline.invalidate();
    traces.invalidate();
    for (const r of RULES) {
      const prev = was.get(r.id) ?? false;
      const on = r.on(o);
      if (on !== prev) {
        if (on) alarms.raise({ id: r.id, ref: r.ref(o), label: r.label, text: r.text(o), sev: r.sev, t: o.t });
        else alarms.clear(r.id);
        was.set(r.id, on);
      }
    }
    while (seen < o.events.length) ft("ev").textContent = o.events[seen++].text.replace(/\s+/g, " ");
    if (o.events.length > 200) (o.events.splice(0, 100), (seen -= 100));
    const trig = o.stas.filter((s) => s.trig).length;
    $(".ss-vote__n").textContent = pad(trig, 2);
    stage.querySelectorAll<HTMLElement>(".ss-track i").forEach((n, i) => n.classList.toggle("is-on", i < trig));
    $(".ss-vote").classList.toggle("is-hot", trig >= 5);
    o.stas.forEach((s, i) => {
      cellEls[i].classList.toggle("is-trig", s.trig);
      cellEls[i].classList.toggle("is-off", s.offline);
      cellEls[i].classList.toggle("is-lit", hub.isLit(`sta:${s.code}`));
    });
    if (level.getAttribute("word") !== LEVELS[o.level]) {
      level.setAttribute("word", LEVELS[o.level]);
      level.setAttribute("sub", ["NORMAL", "ADVISORY", "WATCH", "WARNING"][o.level]);
      level.setAttribute("tone", LEVEL_TONE[o.level]);
      stage.querySelectorAll<HTMLElement>(".ss-ladder i").forEach((n) => n.classList.toggle("is-on", Number(n.dataset.l) <= o.level));
    }
    paintEvent();
    const recent = o.quakes.filter((q) => q.declared != null && o.t - q.t0 < 600);
    kpi("level").textContent = LEVELS[o.level];
    kpi("level").style.color = `var(--vx-${LEVEL_TONE[o.level] === "ink" ? "ink" : LEVEL_TONE[o.level].replace("ink", "ink-")})`;
    kpi("rate").textContent = pad(recent.length * 6, 3);
    kpi("max").textContent = recent.length ? Math.max(...recent.map((q) => q.mag)).toFixed(1) : "--";
    kpi("sta").textContent = pad(o.stas.filter((s) => !s.offline).length, 2);
    const un = alarms.unacked;
    kpi("al").textContent = pad(un, 2);
    kpi("al").parentElement!.classList.toggle("is-hot", un > 0);
    ft("t").textContent = hms(o.t);
    ft("bar").style.width = `${(((o.t % CYCLE) / CYCLE) * 100).toFixed(1)}%`;
  });
  return () => {
    stop();
    cleanAnchor();
  };
}
