import type { AxSegment, AxSlider, AxToggle } from "./controls";
import { PALETTES, store as pageStore, type Settings, type Store } from "./core";
import { unfold } from "./layout";

const BODY = `
<ax-panel variant="rail">
  <div class="dev__body">
    <ax-rule>Palette</ax-rule>
    <ax-segment class="dev__pal" data-key="palette" tip="Color preset: void, panel, band, hairline, text, accent, four series inks and three status inks." tip-code="--ax-*"></ax-segment>
    <ax-rule data-fold>Density</ax-rule>
    <ax-segment label="Row density" data-key="density" options="dense=Dense,compact=Compact,cozy=Cozy" tip="Height of table rows, key/value rows and log lines: 15, 18 or 22 px at scale 1." tip-code="--ax-row"></ax-segment>
    <ax-toggle label="Zebra rows" data-key="zebra" tip="Alternate row tint in tables. Off leaves only the header rule, as in the references." tip-code=".ax-zebra"></ax-toggle>
    <ax-rule data-fold>Surface</ax-rule>
    <ax-slider label="Glow" data-key="glow" min="0" max="1" step="0.01" tip="Soft halo on plotted lines and status pips. Text never glows." tip-code="--ax-glow"></ax-slider>
    <ax-slider label="Panel glass" data-key="glass" min="0" max="1" step="0.01" tip="Opacity of panel fills over the background." tip-code="--ax-glass"></ax-slider>
    <ax-slider label="Rules" data-key="rules" min="0" max="1" step="0.01" tip="Strength of hairlines, panel edges and plot gridlines." tip-code="--ax-rules"></ax-slider>
    <ax-rule data-fold>Frame · Fill</ax-rule>
    <ax-segment label="Fill" data-key="fill" options="full=Full white,graded=Graded" tip="Meter, matrix and bar fills at full tone, or graded down so only peaks reach white." tip-code=".ax-seg__cell"></ax-segment>
    <ax-slider label="Fill dim" data-key="filldim" min="0.25" max="1" step="0.01" tip="Strength of graded fills. Lower keeps more of the screen below full white." tip-code="--ax-filldim"></ax-slider>
    <ax-segment label="Panel depth" data-key="depth" options="flat=Flat,lifted=Lifted" tip="Tonal depth: lifted panels get a top specular edge and plot wells recess one step darker. No background grid, no extra glow." tip-code="--ax-lift"></ax-segment>
    <ax-slider label="Elevation" data-key="lift" min="0" max="1" step="0.01" tip="Size of the depth effect: specular edge strength and how far plot wells recess." tip-code="--ax-lift"></ax-slider>
    <ax-segment label="Hatch fill" data-key="hatch" options="off=Off,first=First series,all=All series" tip="Diagonal hatch under line series, inside the plot area only." tip-code="ax-line[hatch]"></ax-segment>
    <ax-rule>Motion</ax-rule>
    <ax-segment label="Dialect" data-key="dialect" options="snap=Snap,stepped=Stepped,glide=Glide" tip="Easing and pace for all motion. Snap settles fast, stepped moves in quantized steps, glide decelerates slowly." tip-code="--ax-mease"></ax-segment>
    <ax-segment label="Updates" data-key="updates" options="tail=Tail,roll=Roll,off=Off" tip="Changed digits in readouts. Tail: a tint and underline that decay over four data ticks. Roll: digits drop in. Segment bars light new cells in sequence either way." tip-code=".ax-d"></ax-segment>
    <ax-toggle label="Live heads" data-key="heads" tip="Pen point on the newest sample of each live line." tip-code="ax-line[live]"></ax-toggle>
    <ax-toggle label="Tab entry" data-key="arrive" tip="Panels assemble row by row when a tab opens: frames trace, bands wipe open, titles decode, plots reveal. Any click or key ends it. Skipped with live data off." tip-code=".ax-assemble"></ax-toggle>
    <ax-toggle label="Heartbeat" data-key="beat" tip="Every 8 s a dash leaves each panel's code chip and runs along the foot of its header band, stepping on the data clock. The chip inverts as it leaves. Red on panels with alerts. Live data only." tip-code=".ax-panel__beat"></ax-toggle>
    <ax-toggle label="Tab transition" data-key="swap" tip="Switching tabs fades the old stage out while the new one assembles over it, or crossfades the two when tab entry is off, instead of a cut." tip-code="swap()"></ax-toggle>
    <ax-segment label="Alert" data-key="alert" options="off=Still,blink=Blink,pulse=Pulse" tip="Motion on alert cells, rows, tags and pips. Blink: a short dip every 1.3 s. Pulse: opacity breathes between full and 40% over 1.6 s." tip-code=".is-blink"></ax-segment>
    <ax-rule>Data</ax-rule>
    <ax-toggle label="Live data" data-key="live" tip="Feeds and replays push new samples. Off freezes them." tip-code=".ax-still"></ax-toggle>
    <ax-slider label="Data speed" data-key="speed" min="0.1" max="3" step="0.05" unit="x" tip="Multiplier on feed rates and the playheads." tip-code="--ax-speed"></ax-slider>
    <ax-segment label="Frame rate" data-key="rate" options="30=30,60=60,max=Max" tip="Cap on how often the ticker runs. Plots redraw only when their data changes, so this matters mostly for hover and live feeds." tip-code="rate"></ax-segment>
    <div class="dev__extra"></div>
    <div class="dev__acts"></div>
  </div>
</ax-panel>`;

const FOLDS_KEY = "ax.dev.folds";

/**
 * Groups the controls under each rule into a section that folds when the rule is clicked. Rules marked `data-fold`
 * start folded. Fold state is saved per rule label once the user changes it.
 */
function sections(body: HTMLElement) {
  let saved: Record<string, boolean> = {};
  try {
    saved = JSON.parse(localStorage.getItem(FOLDS_KEY) || "{}");
  } catch {}
  for (const rule of Array.from(body.querySelectorAll<HTMLElement>(":scope > ax-rule"))) {
    const sec = document.createElement("div");
    sec.className = "dev__sec";
    while (rule.nextElementSibling && !rule.nextElementSibling.matches("ax-rule, .dev__acts")) sec.append(rule.nextElementSibling);
    rule.after(sec);
    const label = rule.textContent!.trim();
    let folded = false;
    const set = (f: boolean) => {
      folded = sec.hidden = f;
      rule.setAttribute("aria-expanded", String(!f));
    };
    set(saved[label] ?? rule.hasAttribute("data-fold"));
    const chev = document.createElement("span");
    chev.className = "dev__chev";
    rule.append(chev);
    rule.classList.add("dev__fold");
    rule.setAttribute("role", "button");
    rule.tabIndex = 0;
    const flip = () => {
      set(!folded);
      if (!folded) unfold(sec);
      saved[label] = folded;
      try {
        localStorage.setItem(FOLDS_KEY, JSON.stringify(saved));
      } catch {}
    };
    rule.addEventListener("click", flip);
    rule.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), flip()));
  }
}

/**
 * Fills `host` with the tuning panel: palette, density, surface, frame/fill and motion settings, each bound to the
 * settings store, plus Reset and Copy CSS buttons. `onSync` runs after the controls catch up with a settings
 * change, for pages that restyle things the store does not reach. `extra` is markup for more controls, placed
 * before the buttons; its `data-key` elements bind like the rest.
 */
export function mountDevPanel(host: HTMLElement, opts: { onSync?: () => void; extra?: string; store?: Store } = {}) {
  const store = opts.store ?? pageStore;
  host.innerHTML = BODY;
  if (opts.extra) host.querySelector(".dev__extra")!.outerHTML = opts.extra;
  else host.querySelector(".dev__extra")!.remove();
  sections(host.querySelector(".dev__body")!);
  const $ = <T extends Element = HTMLElement>(s: string) => host.querySelector(s) as T;
  const controls = Array.from(host.querySelectorAll<HTMLElement>("[data-key]"));
  $<AxSegment>(".dev__pal").setAttribute("options", Object.entries(PALETTES).map(([k, p]) => `${k}=${p.label}`).join(","));

  const button = (label: string, tone: string | null, tip: string, fn: (b: HTMLElement) => void) => {
    const b = document.createElement("ax-button");
    b.textContent = label;
    if (tone) b.setAttribute("tone", tone);
    b.setAttribute("tip", tip);
    b.addEventListener("click", () => fn(b));
    $(".dev__acts").append(b);
  };
  button("Reset", "warn", "Restores every setting to its default.", () => store.reset());
  button("Copy CSS", "s2", "Copies the current settings as a :root block of CSS custom properties.", async (b) => {
    const css = `:root {\n${Object.entries(store.cssVars()).map(([k, v]) => `  ${k}: ${v};`).join("\n")}\n}\n`;
    try {
      await navigator.clipboard.writeText(css);
      b.textContent = "Copied";
    } catch {
      b.textContent = "Blocked";
    }
    setTimeout(() => (b.textContent = "Copy CSS"), 1200);
  });

  const sync = () => {
    for (const c of controls) {
      const v = store.get(c.dataset.key as keyof Settings);
      if (c.tagName === "AX-SLIDER") (c as AxSlider).value = v as number;
      else if (c.tagName === "AX-TOGGLE") (c as AxToggle).checked = v as boolean;
      else (c as AxSegment).value = String(v);
    }
    opts.onSync?.();
  };
  for (const c of controls) {
    const key = c.dataset.key as keyof Settings;
    c.addEventListener(c.tagName === "AX-SLIDER" ? "input" : "change", () => {
      if (c.tagName === "AX-SLIDER") store.set(key, (c as AxSlider).value as never);
      else if (c.tagName === "AX-TOGGLE") store.set(key, (c as AxToggle).checked as never);
      else store.set(key, (c as AxSegment).value as never);
    });
  }
  store.addEventListener("change", sync);
  sync();
}
