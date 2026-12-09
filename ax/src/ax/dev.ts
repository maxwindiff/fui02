import type { AxSegment, AxSlider, AxToggle } from "./controls";
import { PALETTES, store, type Settings } from "./core";

const BODY = `
<ax-panel variant="rail">
  <div class="dev__body">
    <ax-rule>Palette</ax-rule>
    <ax-segment class="dev__pal" data-key="palette" tip="Color preset: void, panel, band, hairline, text, accent, four series inks and three status inks." tip-code="--ax-*"></ax-segment>
    <ax-rule>Density</ax-rule>
    <ax-segment label="Row density" data-key="density" options="dense=Dense,compact=Compact,cozy=Cozy" tip="Height of table rows, key/value rows and log lines: 15, 18 or 22 px at scale 1." tip-code="--ax-row"></ax-segment>
    <ax-toggle label="Zebra rows" data-key="zebra" tip="Alternate row tint in tables. Off leaves only the header rule, as in the references." tip-code=".ax-zebra"></ax-toggle>
    <ax-rule>Surface</ax-rule>
    <ax-slider label="Glow" data-key="glow" min="0" max="1" step="0.01" tip="Soft halo on plotted lines and status pips. Text never glows." tip-code="--ax-glow"></ax-slider>
    <ax-slider label="Panel glass" data-key="glass" min="0" max="1" step="0.01" tip="Opacity of panel fills over the background." tip-code="--ax-glass"></ax-slider>
    <ax-slider label="Rules" data-key="rules" min="0" max="1" step="0.01" tip="Strength of hairlines, panel edges and plot gridlines." tip-code="--ax-rules"></ax-slider>
    <ax-rule>Frame · Fill</ax-rule>
    <ax-segment label="Active control" data-key="active" options="solid=Solid,edge=Edge wash,none=None" tip="How primary buttons, toggle and segment selections read as on. None keeps the wash highlight, without the edge bar." tip-code="ax-button[primary]"></ax-segment>
    <ax-segment label="Fill" data-key="fill" options="full=Full white,graded=Graded" tip="Meter, matrix and bar fills at full tone, or graded down so only peaks reach white." tip-code=".ax-seg__cell"></ax-segment>
    <ax-slider label="Fill dim" data-key="filldim" min="0.25" max="1" step="0.01" tip="Strength of graded fills. Lower keeps more of the screen below full white." tip-code="--ax-filldim"></ax-slider>
    <ax-segment label="Panel depth" data-key="depth" options="flat=Flat,lifted=Lifted" tip="Tonal depth: lifted panels get a top specular edge and plot wells recess one step darker. No background grid, no extra glow." tip-code="--ax-lift"></ax-segment>
    <ax-slider label="Elevation" data-key="lift" min="0" max="1" step="0.01" tip="Size of the depth effect: specular edge strength and how far plot wells recess." tip-code="--ax-lift"></ax-slider>
    <ax-segment label="Hatch fill" data-key="hatch" options="off=Off,first=First series,all=All series" tip="Diagonal hatch under line series, inside the plot area only." tip-code="ax-line[hatch]"></ax-segment>
    <ax-rule>Motion</ax-rule>
    <ax-segment label="Boot" data-key="boot" options="ignite=Ignite,wipe=Wipe,off=Off" tip="Mount sequence. Ignite: faint outlines first, then a front from the top left traces each frame, lights its contents and sweeps its plots in. Wipe: panels wipe open in document order." tip-code=".is-boot"></ax-segment>
    <ax-segment label="Dialect" data-key="dialect" options="snap=Snap,stepped=Stepped,glide=Glide" tip="Easing and pace for all motion. Snap settles fast, stepped moves in quantized steps, glide decelerates slowly." tip-code="--ax-mease"></ax-segment>
    <ax-segment label="Updates" data-key="updates" options="tail=Tail,roll=Roll,off=Off" tip="Changed digits in readouts. Tail: a tint and underline that decay over four data ticks. Roll: digits drop in. Segment bars light new cells in sequence either way." tip-code=".ax-d"></ax-segment>
    <ax-toggle label="Live heads" data-key="heads" tip="Pen point on the newest sample of each live line." tip-code="ax-line[live]"></ax-toggle>
    <ax-segment label="Link target" data-key="links" options="lock=Lock-on,pulse=Pulse" tip="Evidence links for an open finding. Lock-on: the leader traces out and a reticle closes on the target, then holds still. Pulse: rings repeat on a loop." tip-code="ax-links"></ax-segment>
    <ax-segment label="View change" data-key="swap" options="collapse=Collapse,cut=Cut" tip="Switching views. Collapse folds the old view to a line before the new one boots." tip-code=".is-leaving"></ax-segment>
    <ax-toggle label="Alert blink" data-key="blink" tip="Alert cells, rows and pips dip briefly once every 1.3 s." tip-code=".is-blink"></ax-toggle>
    <ax-rule>Data</ax-rule>
    <ax-toggle label="Live data" data-key="live" tip="Feeds and replays push new samples. Off freezes them." tip-code=".ax-still"></ax-toggle>
    <ax-slider label="Data speed" data-key="speed" min="0.1" max="3" step="0.05" unit="x" tip="Multiplier on feed rates and the playheads." tip-code="--ax-speed"></ax-slider>
    <ax-segment label="Frame rate" data-key="rate" options="30=30,60=60,max=Max" tip="Cap on how often the ticker runs. Plots redraw only when their data changes, so this matters mostly for hover and live feeds." tip-code="rate"></ax-segment>
    <div class="dev__extra"></div>
    <div class="dev__acts"></div>
  </div>
</ax-panel>`;

/**
 * Fills `host` with the tuning panel: palette, density, surface, frame/fill and motion settings, each bound to the
 * settings store, plus Reset and Copy CSS buttons. With `onBoot`, a Replay boot button calls it. `onSync` runs
 * after the controls catch up with a settings change, for pages that restyle things the store does not reach.
 * `extra` is markup for more controls, placed before the buttons; its `data-key` elements bind like the rest.
 */
export function mountDevPanel(host: HTMLElement, opts: { onBoot?: () => void; onSync?: () => void; extra?: string } = {}) {
  host.innerHTML = BODY;
  if (opts.extra) host.querySelector(".dev__extra")!.outerHTML = opts.extra;
  else host.querySelector(".dev__extra")!.remove();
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
  if (opts.onBoot) button("Replay boot", null, "Replays the mount sequence for the current view.", () => opts.onBoot!());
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
