# Notes for agents

## Rendering performance

These lessons come from the perf passes on Train, Sim, the VX seismic terrain and the data demo. The toolkit's own mechanisms (`layer()`, `ticker`, `onData()`, `tween()`) are described in `ax/README.md`.

### Measuring

- Before changing anything, time each view. In a real Chrome tab, wrap every canvas's `draw` with `performance.now()` and collect calls and mean and max ms per tag name. Then sweep synthetic `pointermove` events across each panel, one event per animation frame. A slow view usually stands out at once: the Train spectra took 5 ms a draw while its neighbours took under 1.5 ms.
- Profile in headless Chrome over CDP (`Profiler.start`, `Performance.getMetrics`, `Input.dispatchMouseEvent`) to find the hot functions. Headless rasterizes in software and hides compositing, so take the timings that matter from a real window at a device pixel ratio of 2.
- To reach a live module from the console under Vite, import it by the exact URL the page loaded, including its `?t=` suffix, which `performance.getEntriesByType("resource")` lists. A plain `import("/src/ax/hub.ts")` loads a second copy with its own state.
- Measure with playback both on and off. Paused with no pointer, the only canvases redrawing should be the ones that animate on their own, such as a turning tower.
- Put before and after numbers in the commit message, in ms per draw or as main-thread load.

### Canvas draw calls

- On a GPU-backed canvas, the number of fills and strokes, and the state changes between them, cost more than the geometry. A loop that sets `globalAlpha` or `strokeStyle` and then fills a single rect per mark is the usual culprit.
- Quantize per-mark opacity or ink to a dozen or so levels, add each mark to the `Path2D` for its level, and fill each path once. Precompute static per-column values such as the shimmer level once per size.
- Inside `blend()`, marks in a single path do not add up where they overlap, because the path rasterizes as one coverage. To keep the brightness that coinciding marks build up, count the marks that land on the same spot and draw the spot once at the summed alpha, `min(1, a * count)`. Train's tower does this for history ticks older than eight samples.
- Stroke a set of contours or a glow once for the whole set, not once per element.

- For bloom on a 2D canvas, call `AxCanvas.glow()` once per draw, around all the marks that should bloom. Leave `imageSmoothingQuality` at its default when downsampling: with three calls per frame at "high", Train fell from 60 to 21 fps.

### Lit scenes (WebGL)

- All scenes share the context in `light.ts`, so a new scene adds programs and buffers, not a context. Put static geometry in a still buffer once and move it with uniforms.
- Clamp every `pow()` base to 0 or more. A negative base gives NaN, and the bloom passes spread it into black rectangles.
- Draw data as light: thin strands, points and moving pulses over a mostly black frame. Solid blocks, slabs and buildings that stand for data look like objects and lose the FUI quality. The Sim scene is the exception, since its machines are the subject.
- When thousands of strands overlap, give most of them almost no light and a few of them most of it, for example with a random weight raised to a high power. Equal strands merge into a milky solid.
- Keep dense marks dim before adding bloom. Thousands of additive edges reach white on their own.

### Caching

- Put anything that depends only on the data sample, the size and the theme into `layer(name, key, paint)`. While marks inside the layer are still easing, add a counter to the key so that the layer repaints every frame, and drop the counter once the fade has settled. Train's floor, the hero terrain and the seismic terrain all work this way. The terrain went from 17 ms to 2 ms for an unchanged frame.
- Build static `Path2D`s, such as a lattice of 4,096 cell backgrounds, once per size.
- Keep a small map of recent results for derived data that a hover recomputes per step, so that sweeping the pointer back and forth does not redo it. Train's spectra keep the per-step counts for the last 64 samples.
- Update running structures incrementally instead of rebuilding them each frame: running sums for column averages, a sorted prefix with insertion for a running median.
- For medians, sort a `Float32Array` with its native numeric sort rather than an array with a comparator.

### Hover and shared state

- A hub change should redraw only the views that show what changed. Each Train view compares a key built from the lit ids it draws, the hovered step, the findings revision and the open finding (`hubChanged()` in `train.ts`), and it invalidates itself only when that key changes. Without the filter, hovering a head cell redraws the loss plot, the floor and the spectra.
- Keep hit tests cheap. They run on every `pointermove`, before any draw.

### DOM and CSS

- Loop animations run from `ticker` or `ambientLoop()`, never as CSS animations, because Chrome composites a running CSS animation on every vsync.
- Feeds update on the shared 10 Hz `onData()` clock. Frames that only advance a transition run at 30 Hz.
- Flash effects that run once per update step through a data attribute on the data clock instead of restarting a CSS animation, which forces a reflow each time.
- Table bars draw as a flat pseudo-element rather than a gradient background. Number cells carry no change tint, since the digit tail already marks the change.
- Full-screen overlays carry no `mix-blend-mode` and at most one mask on a group. See `fui-motion-design` and Step 1b of `fui-visual-critic`.
