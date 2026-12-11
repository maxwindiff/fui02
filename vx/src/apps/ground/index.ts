import { hub, alarms, onData, make, pad, bootTree, type VxTrend, type VxAlarmList, type VxKv, type Sev } from "../../vx";
import { makeStation, step, sample, series, SATS, D2R, SPEEDUP, type Station } from "./model";
import { GsGlobe } from "./globe";
import { GsSky, GsLink, GsSched } from "./views";

if (!customElements.get("gs-globe")) {
  customElements.define("gs-globe", GsGlobe);
  customElements.define("gs-sky", GsSky);
  customElements.define("gs-link", GsLink);
  customElements.define("gs-sched", GsSched);
}

const hms = (t: number) => {
  const s = Math.floor(((t % 86400) + 86400) % 86400);
  return `${pad(Math.floor(s / 3600), 2)}:${pad(Math.floor(s / 60) % 60, 2)}:${pad(s % 60, 2)}`;
};

interface Rule {
  id: string;
  ref: (st: Station) => string;
  label: (st: Station) => string;
  text: string;
  sev: Sev;
  on: (st: Station, was: boolean) => boolean;
}

const RULES: Rule[] = [
  { id: "TRACK-ERR", ref: () => "ant:1", label: () => "ANT-1", text: "ANT-1 POINTING ERROR > 0.4°", sev: 2, on: (st, was) => !!st.pass && st.target!.el > 0.1 && st.err > (was ? 0.3 : 0.4) * D2R },
  { id: "RFI", ref: () => "rx:1", label: () => "RX-1", text: "INTERFERENCE 2215.19 MHZ", sev: 1, on: (st) => st.interference > 0.3 },
  { id: "FRAME", ref: (st) => `sat:${st.pass?.sat.id}`, label: (st) => st.pass?.sat.id ?? "--", text: "FRAME SYNC LOST IN PASS", sev: 2, on: (st) => !!st.pass && st.target!.el > 0.1 && !st.locks.frame },
  { id: "CONFLICT", ref: () => "plan", label: () => "PLAN", text: "PASS DROPPED IN NEXT HOUR", sev: 1, on: (st) => st.plan.some((p) => !p.taken && p.aos > st.t && p.aos < st.t + 3600) },
  { id: "NAK", ref: (st) => `sat:${st.pass?.sat.id}`, label: (st) => st.pass?.sat.id ?? "--", text: "COMMAND NOT ACKNOWLEDGED", sev: 1, on: (st) => st.cmds.some((c) => c.state === "NAK") },
];

export function mountGround(stage: HTMLElement, ctx: HTMLElement, foot: HTMLElement) {
  const st = makeStation(36000);
  // warm up for 400 samples, then on until the next pass is about 20 s of wall time away
  const skip = Number(new URLSearchParams(location.search).get("skip")) || 0;
  for (let i = 0; i < 4000; i++) {
    for (let j = 0; j < 5; j++) step(st, 0.1);
    sample(st);
    const next = st.plan.find((p) => p.taken && p.aos > st.t);
    if (i >= 400 && next && next.aos - st.t < 400) break;
  }
  for (let i = 0; i < skip * 10; i++) {
    step(st, 0.1);
    if (i % 5 === 4) sample(st);
  }
  st.events = [];
  stage.innerHTML = `
    <div class="gs">
      <div class="gs-left">
        <vx-plate class="gs-target" label="Target" code="S1" corners="tl br"></vx-plate>
        <vx-plate class="gs-cmds" label="Command queue" code="S2" corners="tl br"><div class="gs-cmdlist"></div></vx-plate>
        <vx-plate class="gs-al" label="Alarms" code="S3" corners="tl br"><vx-alarm-list></vx-alarm-list></vx-plate>
      </div>
      <div class="gs-center">
        <div class="pl-mimic-head"><span class="pl-mimic-code">G1</span><span class="pl-mimic-title">Kestrel Ridge // S-band network</span><vx-hazard class="pl-mimic-hz" dim></vx-hazard><span class="gs-coord">67.90N 021.10E 412M</span></div>
        <gs-globe class="gs-globe"></gs-globe>
      </div>
      <div class="gs-right">
        <vx-plate class="gs-skyp" label="Antenna // ANT-1 13M" code="A1" corners="tl br"><gs-sky></gs-sky></vx-plate>
        <vx-plate class="gs-linkp" label="Receiver // RX-1" code="R1" corners="tl br">
          <gs-link></gs-link>
          <div class="gs-locks"><span data-l="carrier">CARRIER</span><span data-l="bit">BIT SYNC</span><span data-l="frame">FRAME</span><span data-l="dec">DECODE</span></div>
        </vx-plate>
        <vx-plate class="gs-trendp" label="Link trend" code="T1" corners="tl br" fill="none"><vx-trend></vx-trend></vx-plate>
      </div>
      <vx-plate class="gs-schedp" label="Pass plan" code="P1" corners="tl br" fill="none"><gs-sched></gs-sched></vx-plate>
    </div>`;
  ctx.innerHTML = `
    <div class="ap-kpi"><b data-k="track">--</b><span>Tracking</span></div>
    <div class="ap-kpi"><b data-k="ebno">--</b><i>DB</i><span>Eb/N0</span></div>
    <div class="ap-kpi"><b data-k="vol">--</b><i>GB</i><span>Downlinked</span></div>
    <div class="ap-kpi"><b data-k="done">--</b><span>Passes</span></div>
    <div class="ap-kpi ap-kpi--al"><b data-k="al">--</b><span>Unack</span></div>`;
  foot.innerHTML = `
    <span class="ap-foot__k">STATION</span><span class="ap-foot__v" data-f="t"></span>
    <span class="ap-foot__k">TIME ×${SPEEDUP}</span>
    <span class="ap-foot__k">LAST</span><span class="ap-foot__v ap-foot__ev" data-f="ev">--</span>`;
  const $ = <T extends Element>(s: string, r: ParentNode = stage) => r.querySelector(s) as T;
  const globe = $<GsGlobe>("gs-globe"), sky = $<GsSky>("gs-sky"), link = $<GsLink>("gs-link"), sched = $<GsSched>("gs-sched");
  globe.st = sky.st = link.st = sched.st = st;
  const trend = $<VxTrend>("vx-trend");
  trend.span = 400;
  trend.step = 0.5 * SPEEDUP;
  trend.pens = [
    { label: "SNR", unit: "DB", lo: -4, hi: 18, data: series(st, "snr"), limits: [5.5], digits: 1, tone: "ink2" },
    { label: "EL", unit: "°", lo: 0, hi: 90, data: series(st, "el"), tone: "ink3" },
    { label: "DOPPLER", unit: "KHZ", lo: -60, hi: 60, data: series(st, "doppler"), digits: 1, tone: "ink4" },
  ];
  const list = $<VxAlarmList>("vx-alarm-list");
  list.clock = hms;
  const kpi = (k: string) => ctx.querySelector(`[data-k="${k}"]`) as HTMLElement;
  const ft = (k: string) => foot.querySelector(`[data-f="${k}"]`) as HTMLElement;

  const target = $<HTMLElement>(".gs-target");
  const tStamp = make("vx-stamp", { size: "s", variant: "solid", hazard: "right" });
  const tKv = ["ORBIT", "PERIOD", "RANGE", "RANGE RATE", "MAX EL", "AOS / LOS", "DOWNLINK"].map((k) => make("vx-kv", { k }) as VxKv);
  const tBody = make("div", { class: "gs-target__body" });
  const prog = make("div", { class: "gs-prog" });
  prog.append(make("i"), make("b"), make("span", { class: "gs-prog__a" }, "AOS"), make("span", { class: "gs-prog__t" }, "TCA"), make("span", { class: "gs-prog__l" }, "LOS"));
  tBody.append(tStamp, prog, ...tKv);
  target.append(tBody);
  let focus = SATS[0].id;

  function paintTarget() {
    const s = SATS.find((x) => x.id === focus) ?? SATS[0];
    const live = st.pass?.sat === s;
    const next = st.plan.find((p) => p.sat === s && p.los > st.t);
    tStamp.setAttribute("word", s.id);
    tStamp.setAttribute("sub", live ? (st.locks.frame ? "IN PASS // LOCKED" : "IN PASS // ACQUIRING") : next ? `NEXT PASS T-${pad(Math.round((next.aos - st.t) / 60), 3)} MIN` : "NO PASS PLANNED");
    tStamp.setAttribute("tone", live ? (st.locks.frame ? "ink2" : "ink3") : s.tone);
    const l = st.target && live ? st.target : null;
    const vals = [
      `${s.alt} KM ${(s.inc / D2R).toFixed(1)}°`,
      `${pad(s.period / 60, 2, 1)} MIN`,
      l ? `${pad(l.rng, 4, 0)} KM` : "--",
      l ? `${st.rangeRate >= 0 ? "+" : ""}${pad(st.rangeRate, 1, 2)} KM/S` : "--",
      next ? `${pad(next.maxEl / D2R, 2, 0)}°` : "--",
      next ? `${hms(next.aos)} / ${hms(next.los)}` : "--",
      `${s.rate} MBPS`,
    ];
    tKv.forEach((n, i) => (n.value = vals[i]));
    const pp = live ? st.pass! : next;
    if (pp) {
      const k = Math.min(1, Math.max(0, (st.t - pp.aos) / (pp.los - pp.aos)));
      prog.style.setProperty("--k", k.toFixed(3));
      prog.style.setProperty("--tca", ((pp.tca - pp.aos) / (pp.los - pp.aos)).toFixed(3));
    }
    prog.classList.toggle("is-live", live);
  }

  const cmdList = $<HTMLElement>(".gs-cmdlist");
  let cmdKey = "";
  function paintCmds() {
    const key = st.cmds.map((c) => `${c.id}${c.state}`).join(",");
    if (key === cmdKey) return;
    cmdKey = key;
    cmdList.innerHTML = "";
    if (!st.cmds.length) cmdList.append(make("div", { class: "gs-cmd gs-cmd--empty" }, "NO PASS // QUEUE IDLE"));
    for (const c of st.cmds) {
      const row = make("div", { class: "gs-cmd", "data-state": c.state });
      row.append(make("span", {}, `#${c.id}`), make("span", {}, c.text), make("b", {}, c.state));
      cmdList.append(row);
    }
  }

  const locks = stage.querySelectorAll<HTMLElement>(".gs-locks span");
  const was = new Map<string, boolean>();
  let acc = 0, seen = 0;
  hub.select(`sat:${SATS[0].id}`);
  hub.addEventListener("change", () => {
    if (hub.selected?.startsWith("sat:")) focus = hub.selected.slice(4);
    paintTarget();
  }, { signal: hub.signal });

  const stop = onData((dt) => {
    step(st, dt);
    acc += dt;
    if (acc >= 0.5) {
      acc -= 0.5;
      sample(st);
      trend.push();
    }
    sched.invalidate();
    for (const r of RULES) {
      const prev = was.get(r.id) ?? false;
      const on = r.on(st, prev);
      if (on !== prev) {
        if (on) alarms.raise({ id: r.id, ref: r.ref(st), label: r.label(st), text: r.text, sev: r.sev, t: st.t });
        else alarms.clear(r.id);
        was.set(r.id, on);
      }
    }
    while (seen < st.events.length) ft("ev").textContent = st.events[seen++].text.replace(/\s+/g, " ");
    if (st.events.length > 200) (st.events.splice(0, 100), (seen -= 100));
    const l = { carrier: st.locks.carrier, bit: st.locks.bit, frame: st.locks.frame, dec: st.locks.frame && st.snr > 7 };
    locks.forEach((n) => n.classList.toggle("is-on", (l as any)[n.dataset.l!]));
    kpi("track").textContent = st.pass ? st.pass.sat.id : "PARKED";
    kpi("ebno").textContent = pad(Math.max(0, st.snr - 1.5), 2, 1);
    kpi("vol").textContent = pad(st.volume, 3, 1);
    kpi("done").textContent = pad(st.done, 2);
    const un = alarms.unacked;
    kpi("al").textContent = pad(un, 2);
    kpi("al").parentElement!.classList.toggle("is-hot", un > 0);
    ft("t").textContent = `${hms(st.t)} UTC`;
    paintTarget();
    paintCmds();
  });
  paintTarget();
  paintCmds();
  requestAnimationFrame(() => bootTree(target, 0, 20, 400));
  return () => stop();
}
