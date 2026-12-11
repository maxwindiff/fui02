import { hub, alarms, onData, el, make, pad, bootTree, type VxTrend, type VxAnnunciator, type VxAlarmList, type VxArc, type VxKv, type VxSlider, type VxButton, type VxSegment, type VxLog, type Pen } from "../../vx";
import { makePlant, step, sample, series, warm, log, startPump, stopPump, resetStack, LOOP, type Plant, type Pump } from "./model";
import { POINTS } from "./points";
import { PlantMimic, EQUIPMENT } from "./mimic";
import { PlLadder, type Rung } from "./ladder";

if (!customElements.get("pl-mimic")) {
  customElements.define("pl-mimic", PlantMimic);
  customElements.define("pl-ladder", PlLadder);
}

const clock = (t: number) => {
  const s = Math.floor(t);
  return `${pad(Math.floor(s / 3600) % 24, 2)}:${pad(Math.floor(s / 60) % 60, 2)}:${pad(s % 60, 2)}`;
};

interface Face {
  state: (p: Plant) => [string, string];
  /** Gauges as label, full-scale value, decimals and reading. */
  arcs: [string, number, number, (p: Plant) => number][];
  kv: [string, (p: Plant) => string, string?][];
  ladder?: { coil: string; rungs: [string, (p: Plant) => boolean][] };
  pens: (p: Plant) => Pen[];
  controls?: (box: HTMLElement, p: Plant) => void;
}

const pumpOf = (p: Plant, id: string): Pump => ({ "P-212A": p.lyeA, "P-212B": p.lyeB, "P-301A": p.cwA, "P-301B": p.cwB })[id]!;

function face(id: string): Face {
  const si = ["EL-201", "EL-202", "EL-203", "EL-204"].indexOf(id);
  if (si >= 0) {
    const S = (p: Plant) => p.stacks[si];
    return {
      state: (p) => (S(p).tripped ? ["TRIPPED", "alert"] : S(p).P > 0.1 ? ["RUNNING", "ink2"] : ["STANDBY", "ink3"]),
      arcs: [
        ["POWER MW", 6, 2, (p) => S(p).P],
        ["STACK °C", 100, 1, (p) => S(p).T],
      ],
      kv: [
        ["CURRENT", (p) => pad(S(p).I, 2, 2), "KA"],
        ["VOLTAGE", (p) => pad(S(p).V, 3, 0), "V"],
        ["H2 RATE", (p) => pad(S(p).h2, 3, 1), "KG/H"],
        ["H2 IN O2", (p) => pad(S(p).hto, 1, 2), "%"],
        ["CELL ΔV", (p) => pad(S(p).dv, 2, 1), "MV"],
        ["SPEC ENERGY", (p) => pad(S(p).P > 0.1 ? (S(p).P * 1000) / S(p).h2 : 0, 2, 1), "KWH/KG"],
      ],
      ladder: {
        coil: "RUN",
        rungs: [
          ["LYE FLOW", (p) => p.lyeFlow > 105],
          ["STACK TEMP", (p) => S(p).T < 90],
          ["H2 IN O2", (p) => !S(p).tripped && S(p).hto < 2.2],
          ["RECT READY", () => true],
          ["ESD CLEAR", () => true],
        ],
      },
      pens: (p) => [
        { label: "H2 IN O2", unit: "%", lo: 0, hi: 3, data: series(p, `${id}.hto`), limits: [1.6, 2.2], digits: 2, tone: "alert" },
        { label: "POWER", unit: "MW", lo: 0, hi: 7, data: series(p, `${id}.P`), digits: 2, tone: "ink3" },
        { label: "TEMP", unit: "°C", lo: 40, hi: 100, data: series(p, `${id}.T`), digits: 1, tone: "ink2" },
        { label: "CELL ΔV", unit: "MV", lo: 0, hi: 60, data: series(p, `${id}.dv`), digits: 1, tone: "ink4" },
      ],
      controls: (box, p) => {
        const sl = make("vx-slider") as VxSlider;
        sl.setAttribute("label", "Plant setpoint");
        sl.setAttribute("unit", "MW");
        sl.setAttribute("min", "4");
        sl.setAttribute("max", "20");
        sl.setAttribute("step", "0.5");
        sl.setAttribute("decimals", "1");
        const row = el("div", "pl-ctl__row");
        const arm = make("vx-button", {}, "Arm") as VxButton;
        arm.setAttribute("sub", "STEP 1");
        const go = make("vx-button", {}, "Commit") as VxButton;
        go.setAttribute("sub", "STEP 2");
        go.setAttribute("disabled", "");
        const reset = make("vx-button", {}, "Reset trip") as VxButton;
        reset.setAttribute("variant", "hazard");
        reset.setAttribute("sub", "ILK");
        row.append(arm, go, reset);
        box.append(sl, row);
        queueMicrotask(() => (sl.value = p.sp));
        let armed = 0;
        arm.addEventListener("click", () => {
          armed = performance.now();
          go.removeAttribute("disabled");
          arm.toggleAttribute("active", true);
          setTimeout(() => {
            if (performance.now() - armed >= 5900) (go.setAttribute("disabled", ""), arm.removeAttribute("active"));
          }, 6000);
        });
        go.addEventListener("click", () => {
          if (!armed) return;
          armed = 0;
          p.sp = sl.value;
          log(p, `SETPT   PLANT ${pad(p.sp, 2, 1)} MW`, "NOM");
          go.setAttribute("disabled", "");
          arm.removeAttribute("active");
        });
        const sync = () => reset.toggleAttribute("disabled", !(S(p).tripped && S(p).hto <= 1.0));
        sync();
        (box as any).__sync = sync;
        reset.addEventListener("click", () => resetStack(p, S(p)));
      },
    };
  }
  if (id.startsWith("P-")) {
    const M = (p: Plant) => pumpOf(p, id);
    const cw = id.startsWith("P-301");
    return {
      state: (p) => (M(p).tripped ? ["TRIPPED", "alert"] : M(p).run ? ["RUNNING", "ink2"] : ["STANDBY", "ink3"]),
      arcs: [
        ["FLOW M3/H", cw ? 1000 : 160, 0, (p) => (M(p).run ? (cw ? p.cwFlow : p.lyeFlow) : 0)],
        ["SPEED %", 100, 0, (p) => (M(p).run ? Math.min(100, (M(p).spin / 3) * 100) : 0)],
      ],
      kv: [
        ["MODE", (p) => (M(p).auto ? "AUTO" : "MAN")],
        ["MOTOR", (p) => (M(p).tripped ? "OVERLOAD" : M(p).run ? "ON" : "OFF")],
        ["CURRENT", (p) => pad(M(p).run ? (cw ? 182 : 64) * Math.min(1, M(p).spin / 3) : 0, 3, 0), "A"],
        ["DISCHARGE", (p) => pad(M(p).run ? (cw ? 3.4 : 2.1) : 0, 1, 2), "BAR"],
        [cw ? "CW SUPPLY" : "LYE SUPPLY", (p) => pad(cw ? p.cwIn : p.lyeT, 2, 1), "°C"],
      ],
      ladder: {
        coil: "MOTOR",
        rungs: [
          ["NOT TRIPPED", (p) => !M(p).tripped],
          ["SUCTION OK", () => true],
          ["MCC READY", (p) => !M(p).tripped],
          ["RUN CMD", (p) => M(p).run],
        ],
      },
      pens: (p) => (cw
        ? [
            { label: "CW FLOW", unit: "M3/H", lo: 0, hi: 1000, data: series(p, "cwFlow"), limits: [600], tone: "ink2" },
            { label: "CW RETURN", unit: "°C", lo: 20, hi: 60, data: series(p, "cwOut"), digits: 1, tone: "ink3" },
            { label: "LYE", unit: "°C", lo: 40, hi: 90, data: series(p, "lyeT"), digits: 1, tone: "ink4" },
          ]
        : [
            { label: "LYE", unit: "°C", lo: 40, hi: 90, data: series(p, "lyeT"), digits: 1, tone: "ink4" },
            { label: "SEP LVL", unit: "%", lo: 0, hi: 100, data: series(p, "sepLvl"), tone: "ink2" },
          ]),
      controls: (box, p) => {
        const row = el("div", "pl-ctl__row");
        const on = make("vx-button", {}, "Start") as VxButton;
        on.setAttribute("sub", "RUN");
        const off = make("vx-button", {}, "Stop") as VxButton;
        off.setAttribute("sub", "HALT");
        off.setAttribute("tone", "alert");
        const mode = make("vx-segment") as VxSegment;
        mode.setAttribute("options", "auto=AUTO,man=MAN");
        mode.value = M(p).auto ? "auto" : "man";
        mode.addEventListener("change", () => {
          M(p).auto = mode.value === "auto";
          log(p, `MODE    ${id} ${mode.value.toUpperCase()}`, "NOM");
        });
        on.addEventListener("click", () => startPump(p, M(p)));
        off.addEventListener("click", () => stopPump(p, M(p)));
        const sync = () => {
          on.toggleAttribute("disabled", M(p).run || M(p).tripped);
          off.toggleAttribute("disabled", !M(p).run);
        };
        sync();
        (box as any).__sync = sync;
        row.append(on, off);
        box.append(mode, row);
      },
    };
  }
  if (id === "K-230") {
    return {
      state: (p) => (p.comp.run ? ["RUNNING", "ink2"] : ["STOPPED", "ink3"]),
      arcs: [
        ["LOAD %", 100, 0, (p) => p.comp.load * 100],
        ["DISCH °C", 180, 0, (p) => p.comp.Tdis],
      ],
      kv: [
        ["SUCTION", (p) => pad(p.comp.Pin, 2, 1), "BAR"],
        ["DISCHARGE", (p) => pad(p.comp.Pout, 3, 0), "BAR"],
        ["RATIO", (p) => pad(p.comp.Pout / p.comp.Pin, 1, 1)],
        ["FILLING", (p) => p.tanks[p.comp.target].id],
        ["SWING", (p) => (p.comp.auto ? "AUTO @ 330" : "MANUAL")],
      ],
      ladder: {
        coil: "COMP",
        rungs: [
          ["SUCTION P", (p) => p.comp.Pin > 25],
          ["DISCH TEMP", (p) => p.comp.Tdis < 160],
          ["LUBE OIL", () => true],
          ["H2 PURITY", (p) => p.stacks.every((s) => s.hto < 2.0 || s.tripped)],
        ],
      },
      pens: (p) => [
        { label: "DISCH T", unit: "°C", lo: 60, hi: 180, data: series(p, "comp.Tdis"), limits: [150], tone: "ink3" },
        { label: "LOAD", unit: "", lo: 0, hi: 1.2, data: series(p, "comp.load"), digits: 2, tone: "ink2" },
        { label: "TK-240A", unit: "BAR", lo: 0, hi: 360, data: series(p, "TK-240A"), tone: "ink4" },
        { label: "TK-240B", unit: "BAR", lo: 0, hi: 360, data: series(p, "TK-240B"), tone: "ink" },
      ],
      controls: (box, p) => {
        const seg = make("vx-segment") as VxSegment;
        seg.setAttribute("options", "0=FILL A,1=FILL B");
        seg.value = String(p.comp.target);
        seg.addEventListener("change", () => {
          p.comp.target = Number(seg.value) as 0 | 1;
          log(p, `SWING   K-230 -> ${p.tanks[p.comp.target].id}`, "NOM");
        });
        (box as any).__sync = () => {
          if (seg.value !== String(p.comp.target)) seg.value = String(p.comp.target);
        };
        box.append(seg);
      },
    };
  }
  if (id.startsWith("TK-")) {
    const i = id.endsWith("A") ? 0 : 1;
    return {
      state: (p) => (p.comp.target === i ? ["FILLING", "ink2"] : ["SUPPLYING", "ink3"]),
      arcs: [
        ["PRESS BAR", 350, 0, (p) => p.tanks[i].P],
        ["DEMAND KG/H", 600, 0, (p) => p.demand],
      ],
      kv: [
        ["INVENTORY", (p) => pad(p.tanks[i].P / 0.0009, 6, 0, true), "KG"],
        ["DESIGN", () => "350", "BAR"],
        ["EXPORT", (p) => pad(p.export, 3, 0), "KG/H"],
        ["DEMAND", (p) => pad(p.demand, 3, 0), "KG/H"],
      ],
      ladder: { coil: "INLET", rungs: [["BELOW 330", (p) => p.tanks[i].P < 330], ["SELECTED", (p) => p.comp.target === i], ["PSV OK", () => true]] },
      pens: (p) => [
        { label: id, unit: "BAR", lo: 0, hi: 360, data: series(p, id), limits: [330], tone: "ink2" },
        { label: "DEMAND", unit: "KG/H", lo: 0, hi: 600, data: series(p, "demand"), tone: "ink3" },
      ],
    };
  }
  return {
    state: () => ["ONLINE", "ink2"],
    arcs: [
      ["LOAD MW", 24, 1, (p) => p.power],
      ["H2 KG/H", 480, 0, (p) => p.h2],
    ],
    kv: [
      ["SPEC ENERGY", (p) => pad(p.sec, 2, 1), "KWH/KG"],
      ["LYE FLOW", (p) => pad(p.lyeFlow, 3, 0), "M3/H"],
      ["LYE TEMP", (p) => pad(p.lyeT, 2, 1), "°C"],
      ["CW FLOW", (p) => pad(p.cwFlow, 3, 0), "M3/H"],
      ["CW IN/OUT", (p) => `${pad(p.cwIn, 2, 1)}/${pad(p.cwOut, 2, 1)}`, "°C"],
      ["SEP LEVEL", (p) => pad(p.sepLvl, 2, 1), "%"],
      ["GRID", (p) => pad(p.grid, 2, 3), "HZ"],
    ],
    pens: (p) => [
      { label: "LOAD", unit: "MW", lo: 0, hi: 24, data: series(p, "power"), digits: 1, tone: "ink3" },
      { label: "H2", unit: "KG/H", lo: 0, hi: 480, data: series(p, "h2"), tone: "ink2" },
      { label: "LYE", unit: "°C", lo: 40, hi: 90, data: series(p, "lyeT"), digits: 1, tone: "ink4" },
    ],
  };
}

export function mountPlant(stage: HTMLElement, ctx: HTMLElement, foot: HTMLElement) {
  const p = makePlant();
  warm(p, 300);
  // ?skip=N starts the shift N seconds in, for reviewing later faults
  const skip = Number(new URLSearchParams(location.search).get("skip")) || 0;
  for (let i = 0; i < skip * 10; i++) {
    step(p, 0.1);
    if (i % 10 === 9) sample(p);
  }
  stage.innerHTML = `
    <div class="pl">
      <div class="pl-left">
        <vx-plate label="Annunciator" code="A1" meta="24 PTS" corners="tl br" class="pl-ann"><vx-annunciator style="--cols:4"></vx-annunciator></vx-plate>
        <vx-plate label="Alarm summary" code="A2" corners="tl br" class="pl-alarms">
          <div class="pl-alhead"><span class="pl-alcount"></span><vx-button class="pl-ackall" sub="ALL">Ack</vx-button></div>
          <vx-alarm-list></vx-alarm-list>
        </vx-plate>
        <vx-plate label="Sequence of events" code="A3" corners="tl br" class="pl-soe"><vx-log empty lines="7"></vx-log></vx-plate>
      </div>
      <div class="pl-center">
        <div class="pl-mimic-head">
          <span class="pl-mimic-code">M1</span><span class="pl-mimic-title">Unit 2 // Electrolysis train</span>
          <vx-hazard class="pl-mimic-hz" dim></vx-hazard>
          <span class="pl-legend"><i data-m="power">POWER</i><i data-m="h2">H2</i><i data-m="o2">O2</i><i data-m="lye">LYE</i><i data-m="cw">CW</i></span>
        </div>
        <pl-mimic class="pl-mimic"></pl-mimic>
        <vx-plate label="Trend" code="T1" corners="tl br" class="pl-trend" fill="none"><vx-trend></vx-trend></vx-plate>
      </div>
      <vx-plate class="pl-face" corners="tl br" variant="double"></vx-plate>
    </div>`;
  ctx.innerHTML = `
    <div class="ap-kpi"><b data-k="power">--</b><i>MW</i><span>Load</span></div>
    <div class="ap-kpi"><b data-k="h2">--</b><i>KG/H</i><span>H2 out</span></div>
    <div class="ap-kpi"><b data-k="sec">--</b><i>KWH/KG</i><span>Spec energy</span></div>
    <div class="ap-kpi"><b data-k="store">--</b><i>%</i><span>Storage</span></div>
    <div class="ap-kpi ap-kpi--al"><b data-k="al">--</b><span>Unack</span></div>`;
  foot.innerHTML = `
    <span class="ap-foot__k">SHIFT</span><span class="ap-foot__v" data-f="shift"></span>
    <div class="ap-foot__bar"><i data-f="bar"></i></div>
    <span class="ap-foot__k">UNIT 2</span><span class="ap-foot__v">OPERATOR OP-2</span>
    <span class="ap-foot__k">LAST</span><span class="ap-foot__v ap-foot__ev" data-f="ev">--</span>`;

  const $ = <T extends Element>(s: string, r: ParentNode = stage) => r.querySelector(s) as T;
  const ann = $<VxAnnunciator>("vx-annunciator");
  ann.points = POINTS.map((q) => ({ id: q.id, label: q.label, ref: q.ref }));
  const list = $<VxAlarmList>("vx-alarm-list");
  list.clock = clock;
  $(".pl-ackall").addEventListener("click", () => alarms.ackAll());
  const mimic = $<PlantMimic>("pl-mimic");
  mimic.plant = p;
  const trend = $<VxTrend>("vx-trend");
  trend.span = 300;
  const soe = $<VxLog>("vx-log");
  const facePlate = $<HTMLElement>(".pl-face");
  const kpi = (k: string) => ctx.querySelector(`[data-k="${k}"]`) as HTMLElement;
  const ft = (k: string) => foot.querySelector(`[data-f="${k}"]`) as HTMLElement;

  let cur: { id: string; f: Face; arcs: VxArc[]; kv: VxKv[]; stamp: HTMLElement; ladder: PlLadder | null; ctl: HTMLElement | null } | null = null;
  function showFace(id: string) {
    const f = face(id);
    const eq = EQUIPMENT.find((e) => e.id === id);
    facePlate.setAttribute("label", id);
    facePlate.setAttribute("code", "F");
    facePlate.setAttribute("meta", (eq?.name ?? "Plant").toUpperCase());
    for (const n of [...facePlate.children]) if (!n.matches("svg, .vx-plate__head")) n.remove();
    const body = el("div", "pl-face__body");
    const stamp = make("vx-stamp");
    stamp.setAttribute("size", "s");
    stamp.setAttribute("variant", "solid");
    stamp.setAttribute("hazard", "right");
    const arcs = el("div", "pl-face__arcs");
    const av = f.arcs.map(([label, max, dec], i) => {
      const a = make("vx-arc") as VxArc;
      a.setAttribute("label", label);
      a.setAttribute("scale", String(max));
      a.setAttribute("decimals", String(dec));
      a.setAttribute("tone", i ? "ink2" : "ink");
      a.setAttribute("segments", "28");
      arcs.append(a);
      return a;
    });
    const kvb = el("div", "pl-face__kv");
    const kvs = f.kv.map(([k, , u]) => {
      const n = make("vx-kv") as VxKv;
      n.setAttribute("k", k);
      if (u) n.setAttribute("u", u);
      kvb.append(n);
      return n;
    });
    body.append(stamp, arcs, kvb);
    let ladder: PlLadder | null = null;
    if (f.ladder) {
      const lh = el("div", "pl-face__sub", "Interlock // run permissive");
      ladder = make("pl-ladder") as PlLadder;
      ladder.classList.add("pl-ladder");
      ladder.coil = f.ladder.coil;
      body.append(lh, ladder);
    }
    let ctl: HTMLElement | null = null;
    if (f.controls) {
      ctl = el("div", "pl-ctl");
      body.append(el("div", "pl-face__sub", "Control"), ctl);
      f.controls(ctl, p);
    }
    facePlate.append(body);
    cur = { id, f, arcs: av, kv: kvs, stamp, ladder, ctl };
    trend.pens = f.pens(p);
    trend.closest("vx-plate")!.setAttribute("label", `Trend // ${id}`);
    refresh();
    bootTree(facePlate, 0, 20, 500);
  }

  function refresh() {
    if (!cur) return;
    const [st, tone] = cur.f.state(p);
    if (cur.stamp.getAttribute("word") !== st) {
      cur.stamp.setAttribute("word", st);
      cur.stamp.setAttribute("tone", tone);
      cur.stamp.setAttribute("sub", (EQUIPMENT.find((e) => e.id === cur!.id)?.name ?? "Plant").toUpperCase());
    }
    cur.f.arcs.forEach(([, max, , v], i) => (cur!.arcs[i].value = v(p) / max));
    cur.f.kv.forEach(([, v], i) => (cur!.kv[i].value = v(p)));
    if (cur.ladder && cur.f.ladder) cur.ladder.contacts = cur.f.ladder.rungs.map(([label, ok]): Rung => ({ label, ok: ok(p) }));
    (cur.ctl as any)?.__sync?.();
  }

  let sel = "EL-203";
  showFace(sel);
  hub.select(`eq:${sel}`);
  hub.addEventListener("change", () => {
    mimic.relock();
    const id = hub.selected?.startsWith("eq:") ? hub.selected.slice(3) : "PLANT";
    if (id !== sel) {
      sel = id;
      showFace(id);
    }
  }, { signal: hub.signal });

  const was = new Map<string, boolean>();
  let acc = 0, seen = 0;
  const stop = onData((dt) => {
    step(p, dt);
    acc += dt;
    if (acc >= 1) {
      acc -= 1;
      sample(p);
      trend.marks = p.events.filter((e) => e.state !== "OK" && e.state !== "NOM").map((e) => ({
        back: p.t - e.t,
        label: e.text.split(/\s+/).slice(1, 2).join(" "),
        tone: e.state === "TRIP" ? "alert" : "ink3",
      }));
      trend.push();
    }
    for (const q of POINTS) {
      const on = q.on(p, was.get(q.id) ?? false);
      if (on !== (was.get(q.id) ?? false)) {
        if (on) alarms.raise({ id: q.id, ref: q.ref, label: q.ref.slice(3), text: q.text, sev: q.sev, t: p.t });
        else alarms.clear(q.id);
        was.set(q.id, on);
      }
    }
    while (seen < p.events.length) {
      const e = p.events[seen++];
      soe.entry(clock(e.t), e.text, e.state);
      ft("ev").textContent = e.text.replace(/\s+/g, " ");
    }
    if (p.events.length > 200) (p.events.splice(0, 100), (seen -= 100));
    kpi("power").textContent = pad(p.power, 2, 1);
    kpi("h2").textContent = pad(p.h2, 3, 0);
    kpi("sec").textContent = pad(p.sec, 2, 1);
    kpi("store").textContent = pad(((p.tanks[0].P + p.tanks[1].P) / 700) * 100, 2, 0);
    const un = alarms.unacked;
    kpi("al").textContent = pad(un, 2);
    kpi("al").parentElement!.classList.toggle("is-hot", un > 0);
    $(".pl-alcount").textContent = `${pad(alarms.list.filter((a) => a.active).length, 2)} ACTIVE  ${pad(un, 2)} UNACK`;
    ft("shift").textContent = `T+${pad(Math.floor(p.shift / 60), 2)}:${pad(Math.floor(p.shift % 60), 2)}`;
    ft("bar").style.width = `${((p.shift / LOOP) * 100).toFixed(1)}%`;
    refresh();
  });
  return () => stop();
}
