import type { AxSegment, AxSlider, AxToggle } from "./controls";
import { FONTS, MONOS, PALETTES, store, type Settings } from "./core";

const BODY = `
<ax-panel code="DEV" title="Tuning" variant="rail">
  <div class="dev__body">
    <ax-rule>Palette</ax-rule>
    <ax-segment class="dev__pal" data-key="palette" tip="Color preset: void, panel, band, hairline, text, accent, four series inks and three status inks." tip-code="--ax-*"></ax-segment>
    <div class="dev__inks"></div>
    <ax-rule>Type · Density</ax-rule>
    <ax-segment class="dev__font" label="UI font" data-key="font" tip="Typeface for labels, headings, tabs and titles." tip-code="--ax-f"></ax-segment>
    <ax-segment class="dev__mono" label="Mono font" data-key="mono" tip="Typeface for numbers, readouts, code and plot labels." tip-code="--ax-m"></ax-segment>
    <ax-slider label="Text scale" data-key="scale" min="0.85" max="1.6" step="0.01" unit="x" tip="Multiplier on every type tier, row height and plot label." tip-code="--ax-scale"></ax-slider>
    <ax-segment label="Row density" data-key="density" options="dense=Dense,compact=Compact,cozy=Cozy" tip="Height of table rows, key/value rows and log lines: 15, 18 or 22 px at scale 1." tip-code="--ax-row"></ax-segment>
    <ax-toggle label="Zebra rows" data-key="zebra" tip="Alternate row tint in tables. Off leaves only the header rule, as in the references." tip-code=".ax-zebra"></ax-toggle>
    <ax-rule>Surface</ax-rule>
    <ax-slider label="Glow" data-key="glow" min="0" max="1" step="0.01" tip="Soft halo on plotted lines and status pips. Text never glows." tip-code="--ax-glow"></ax-slider>
    <ax-slider label="Panel glass" data-key="glass" min="0" max="1" step="0.01" tip="Opacity of panel fills over the background." tip-code="--ax-glass"></ax-slider>
    <ax-slider label="Rules" data-key="rules" min="0" max="1" step="0.01" tip="Strength of hairlines, panel edges and plot gridlines." tip-code="--ax-rules"></ax-slider>
    <ax-slider label="Grid" data-key="grid" min="0" max="1" step="0.01" tip="Opacity of the background coordinate grid." tip-code="--ax-grid"></ax-slider>
    <ax-rule>Data · Motion</ax-rule>
    <ax-toggle label="Live data" data-key="live" tip="Feeds and replays push new samples. Off freezes them." tip-code=".ax-still"></ax-toggle>
    <ax-slider label="Data speed" data-key="speed" min="0.1" max="3" step="0.05" unit="x" tip="Multiplier on feed rates and the playheads." tip-code="--ax-speed"></ax-slider>
    <ax-segment label="Frame rate" data-key="rate" options="30=30,60=60,max=Max" tip="Cap on how often the ticker runs. Plots redraw only when their data changes, so this matters mostly for hover and live feeds." tip-code="rate"></ax-segment>
    <div class="dev__extra"></div>
    <div class="dev__acts"></div>
  </div>
</ax-panel>`;

/**
 * Fills `host` with the tuning panel: palette, text scale, density, surface and motion settings, each bound to the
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
  $<AxSegment>(".dev__font").setAttribute("options", Object.entries(FONTS).map(([k, f]) => `${k}=${f.label}`).join(","));
  $<AxSegment>(".dev__mono").setAttribute("options", Object.entries(MONOS).map(([k, f]) => `${k}=${f.label}`).join(","));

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
    const p = PALETTES[store.s.palette];
    const inks = $(".dev__inks");
    inks.innerHTML = "";
    for (const k of ["void", "panel", "band", "line", "text", "accent", "s1", "s2", "s3", "s4", "ok", "warn", "alert"] as const) {
      const row = document.createElement("div");
      row.className = "dev__ink";
      row.innerHTML = `<i style="background:${p[k]}"></i><span>${k.toUpperCase()}</span><b>${p[k].toUpperCase()}</b>`;
      inks.append(row);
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
