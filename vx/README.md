# VX // vector-crt toolkit

VX is a set of framework-free custom elements for building vector-CRT interfaces: phosphor strokes, chamfered plates, hazard bars, stamps and isometric wireframe instruments. `index.html` opens three mock operations screens built with them and two demo tabs that show every element, with a dev panel, built from the same elements, for tuning the tube.

The design brief is in `BRIEF.md`.

## Running

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # static output in dist/
```

The deployed page is at https://fui02.vercel.app/vx/. The root README describes how both toolkits get built and deployed together.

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
| type | `vx-stamp` (`word`, `sub`, `variant=solid`, `hazard`), `vx-readout` (`live=down/up/jitter/clock`), `vx-kv` (`jitter`), `vx-badge`, `vx-pip` (`state=on/blink/bus`), `vx-log` |
| controls | `vx-button` (`variant=solid/hazard`, `active`, `sub`), `vx-toggle`, `vx-slider`, `vx-segment` |
| meters | `vx-arc`, `vx-bar`, `vx-pips` |
| signals | `vx-scope` (`mode=wave/lissajous/pulse`), `vx-spectrum`, `vx-ribbon` |
| instruments | `vx-wire` (`mode=station/terrain/globe`), `vx-radar`, `vx-hexnet` |

Controls dispatch ordinary `input` and `change` events and expose `.value` or `.checked`.

## Building an app

The router in `src/apps/main.ts` mounts one tab at a time by hash, and the number keys switch tabs:

- `#plant`: the control room of a 20 MW electrolysis plant, with an isometric plant view, an annunciator, alarm and event lists, a faceplate with an interlock rung and two-step setpoint changes, and a trend
- `#ground`: a satellite ground station, with a dot-matrix globe, the antenna's sky plot, the receiver's spectrum and constellation, a pass plan and a command queue
- `#seismic`: a volcano observatory, with a waveform stack, a 3D cut-away of the volcano with hypocentres and wavefronts, the network trigger vote, alert level and catalogue
- `#components`: every DOM element once, from plates, stamps and readouts to controls and meters
- `#instruments`: every canvas instrument, with the scope driven by a bank of controls

The demo tabs come from `src/demo/sections.html`. Links to the old gallery's sections, such as `#signal`, open the demo tab that holds those elements.

Each app keeps its state in a plain model object and steps it on the shared 10 Hz data clock, `onData()`. On every tick it writes the new values into the elements and calls `invalidate()` or `push()` on the canvases. Adding `?skip=N` to the URL runs the model N seconds ahead before the screen mounts, for reviewing later parts of a scenario.

The toolkit gives an app these pieces:

- `VxCanvas` redraws on every frame by default, for instruments that are always moving. A subclass that sets `still` redraws only after `invalidate()`, while it boots, while a `tween()` runs, and briefly after, so its beam trails can fade. `layer(ctx, name, key, paint)` caches a static part in an offscreen canvas until its key changes. `this.hover` holds the pointer.
- `hub` links views. A view calls `hub.setHover()` and `hub.select()` with record ids such as `eq:K-230` or `sat:KESTREL-1`, redraws on the hub's `change` event, and registers `hub.anchor()` to say where a record sits on screen. `vx-links` then joins every anchor of the lit record with 45 degree leaders. `hub.endViews()` drops the anchors and listeners of the views being replaced.
- `alarms` follows the ISA-18.2 lifecycle: an alarm comes in unacknowledged, an operator acknowledges it, and it leaves the board once it has both cleared and been acknowledged. `vx-annunciator` shows alarm points as backlit windows that flash fast while unacknowledged and slowly after clearing, and `vx-alarm-list` lists them newest first. Both acknowledge on click and link to the alarm's record.
- `vx-trend` plots several pens, each on its own scale, with limit rules, value flags at the right edge, a hover cursor, and event flags set through `marks`.
- `make(tag, attrs, text)` creates any element, custom ones included. `vx-arc` and `vx-bar` take `.value`, and `vx-log` takes lines through `entry()`.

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

The page calls it on load, when the tab changes and from the Reboot button.
