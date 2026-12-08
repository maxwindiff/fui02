# VX // vector-crt toolkit

VX is a set of framework-free custom elements for building vector-CRT interfaces: phosphor strokes, chamfered plates, hazard bars, kanji stamps and isometric wireframe instruments. The gallery in `index.html` shows every element and includes a dev panel, built from the same elements, for tuning the tube.

The design brief is in `BRIEF.md`.

## Running

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # static output in dist/
```

To deploy on Vercel, import the repo. `vercel.json` already selects the Vite preset and `dist/`. The gallery is live at https://fui02.vercel.app.

## Using the elements

```ts
import { defineAll, store } from "./src/vx";
defineAll();
store.set("palette", "p2");
```

```html
<vx-screen style="width:100vw;height:100vh">
  <vx-plate label="Thermal Array" code="04" meta="CH 01-16">
    <vx-kv k="Azimuth" v="041.27" u="°" jitter="0.05"></vx-kv>
  </vx-plate>
  <vx-wire mode="station" name="Asteria :: Station"></vx-wire>
</vx-screen>
```

`<vx-screen>` lays down the void, grid and CRT overlay layers. Elements outside a screen still render, but without scanlines or vignette.

Most elements accept `tone="ink | ink2 | ink3 | ink4 | alert"`. Each palette is a void color plus those five inks: a primary, a secondary, two accents and an alert hue. The palettes are numbered `p1` to `p5`.

| Group | Elements |
|---|---|
| frame | `vx-plate` (`variant=double`, `fill=hatch/dots/none`, `corners`, `cut`), `vx-bracket`, `vx-hazard` (`size=l`, `orient=v`, `crawl`), `vx-tag`, `vx-ruler`, `vx-callout` |
| type | `vx-stamp` (`kanji`, `romaji`, `variant=solid`, `hazard`), `vx-readout` (`live=down/up/jitter/clock`), `vx-kv` (`jitter`), `vx-badge`, `vx-pip` (`state=on/blink/bus`), `vx-log` |
| controls | `vx-button` (`variant=solid/hazard`, `active`, `sub`, `jp`), `vx-toggle`, `vx-slider`, `vx-segment` |
| meters | `vx-arc`, `vx-bar`, `vx-pips` |
| signals | `vx-scope` (`mode=wave/lissajous/pulse`), `vx-spectrum`, `vx-ribbon` |
| instruments | `vx-wire` (`mode=station/terrain/globe`), `vx-radar`, `vx-hexnet` |

Controls dispatch ordinary `input` and `change` events and expose `.value` or `.checked`.

## Tube settings

`store` keeps the settings, saves them to `localStorage` and writes them to `:root` as CSS custom properties (`--vx-glow`, `--vx-grain`, `--vx-ab` and so on). Canvas instruments read the same values on every frame. The dev panel's Copy CSS button exports the current values as a `:root` block.

Canvas instruments draw on two layers:

- a static layer, cleared every frame
- a beam layer, faded by the persistence setting so that moving traces leave phosphor trails

A shared ticker drives every redraw. It runs at the frame rate setting (60 fps by default, 30, or the display rate), so a 120 Hz screen redraws half as often. Looping ambient motion goes through `ambientLoop()` on the same ticker, not through CSS animations: the grain jitter, hazard crawl, callout ring pulse and arc spin. That's because Chrome processes a running CSS animation on every vsync, even when the animation is stepped, which keeps the GPU compositing at the display rate. The remaining CSS loops are the `steps(1)` blinkers, which measured as negligible.

## Boot

`bootTree(root)` replays the mount sequence for everything under `root`:

1. Plate strokes trace in.
2. Text decodes.
3. Canvases reveal their geometry.

The gallery calls it on load, when the section changes and from the Reboot button.
