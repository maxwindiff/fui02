# Brief: VX // vector-crt toolkit

Sources: `library/themes/vector-crt.md`, with a second look at `references/themes/vector-crt/` tiles 1, 3, 7, 14, 19 and the MAGI defense-screen GIF.

## What the existing theme brief undersells

- About half the references don't sit on pure black. They sit on a warm plum or umber void (`#221a20` to `#2a1f27`) and look like a photographed tube rather than a flat screen.
- The dominant drawing mode is **isometric neon wireframe**: chamfered base plates, extruded rings, flag-pin callouts on poles, and skewed nameplates of the form `Scan :: Tron`.
- Strokes come in pairs. The scenes use a hot inner line (red or orange) with a cooler outer line (teal or violet), or the same hue at two weights.
- Panel interiors are mostly empty. The texture budget goes into hazard hatching, segment matrices and the mesh itself.

## Remix

- **Topology:** focal instrument with peripheral rails (the NERV board, tile 1) for the console view, and an isometric stage for the instruments.
- **Framing:** chamfered plates drawn as SVG strokes, so the beam can trace them on mount. Open corner brackets for secondary zones. Hazard bars act as dividers.
- **Type:** condensed heavy sans for T1/T2 and kanji stamps; IBM Plex Mono for T3 to T5. Kanji show up only as stamps paired with a romaji subtitle.
- **Color:** palettes are swappable presets. Each one has a void, a primary ink for most structural strokes, a secondary ink, two accent inks and an alert hue. The accents go to secondary channels, mid-range meter segments, flags and markers, so that no screen reads as two-tone.
  - `NERV`: lime + orange on black
  - `SCAN::TRON`: red-orange + teal on plum
  - `P1`: green monochrome
  - `P3`: amber monochrome
  - `SYNTH`: magenta + cyan on indigo
- **CRT layer:** bloom, vignette, slight barrel darkening at the corners, chromatic misregistration and grain. Every one of these effects gets a control in the dev panel.
- **Motion:** the mechanical / vector-CRT dialect.
  - On mount, stroke tracing runs first, followed by a phosphor double-flash and stepped decodes.
  - When idle, the screen shows MAGI-style ring luminance ripples, slow wireframe rotation, and telemetry ticking at 100 to 250 ms.

## Components

- frame: plate, bracket, hazard, ruler, tag
- type: stamp, readout, kv, badge
- controls: button, toggle, slider, segment
- meters: pips, bar, arc
- signals: scope, spectrum, ribbon
- instruments: radar, wire (sphere / terrain), hexnet
- callout, log
