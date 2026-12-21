# Brief: AX // analyst toolkit

Sources: `docs/themes/dark.md` (tile [3] most of all), plus `references/layouts/95D44904-...jpeg` (the channel-response board), which is the closest reference to an analysis screen.

AX is a dark FUI toolkit for data analysis applications. Its text runs small (8 to 11px) and its pages are dense with tables, plots and numbers. A second goal is to test whether the `fui-*` skills generalize beyond the vector-CRT theme they first produced.

The sections up to Components are the brief as it stood before AX was built. The last section records where AX has moved away from it since, and why.

## What the analysis context changes

- **Readability:** small text has to stay readable for minutes, not seconds. Small type therefore carries no glow, no text-shadow and no chromatic fringing. Glow is kept for plotted lines and status pips, and even there it is optional.
- **Square elements:** the spatial skill's limit on 4-sided boxes is relaxed. Table frames, heatmap cells, square pips, cell grids and boxed KPI cells are normal in data UIs and fit the references ([1] has whole walls of square cells). To keep boxes from reading as SaaS cards:
  - edges are hairlines with corner ticks, not shadows or radii
  - header bands carry inverted text
  - a panel's fill is barely lighter than the void
- **Static plots:** plots stay still unless their data changes. Data arrives at a few hertz and plots redraw only on a new sample, a hover or a resize. Ambient life comes from that data, so no decorative loops are needed.

## Remix

- **Topology:** the overview page follows tile [3] and the channel-response board:
  - a top header strip with index codes and a clock
  - a focal plot taking about 55% of the frame: multi-series lines over a heat strip, with a brushable overview track
  - a narrow telemetry rail on the right with KPIs, a status matrix and an event log
  - a bottom strip of entity cards with a table beside them
  The gallery pages lay components out on a 12-column grid with section rules.
- **Framing:** a panel takes one of these forms:
  - `band`: a solid header band with an index code, a two-tone title and right-aligned meta
  - `rail`: a top hairline with a short accent segment, open sides
  - `bare`: corner ticks only
  The active or selected element gets a colored edge on one side.
- **Type:**
  - Chakra Petch for titles, labels and tabs: uppercase, tracked +0.08 to +0.14em as size drops
  - JetBrains Mono for every number, ID and timecode, hero values included, because Chakra Petch's digits stay proportional even with `tnum`
  - Five tiers at 10px root: T1 hero 28 to 40px, T2 title 11 to 12px semibold, T3 row values 10 to 10.5px, T4 keys 8.5 to 9px at 70%, T5 ticks 8px at 45%
  - Units sit 70% opaque beside the number with no space
- **Color:** palettes p1 to p5 like VX. Each has:
  - a void, a panel lift, a band and a hairline
  - a text ink
  - an accent
  - four series inks for multi-series plots
  - ok, warn and alert for status
  Text uses four opacity steps (100, 70, 45, 22). Each screen has one warm series and red only for critical values.
  - p1 is the reference look: cyan, pale lime and white on navy, with an orange warm series.
- **Plots:**
  - lines 1 to 1.25px with no markers, and an optional soft glow
  - gridlines at 15 to 25% on the major axis only, with every fifth line brighter
  - tick labels 3 to 4 characters, 6px from the axis
  - area fill off by default; the option is a diagonal hatch at about 12%
  - segmented bars (2 to 3px segments, 1px gaps) for 0 to 100% values
- **Tables:**
  - names left, numbers right, status code in a fixed column with a pip
  - no zebra stripes by default, but available as an option for dense numeric grids
  - header labels at 45%
  - a hairline under the header only
  - the selected row gets an accent edge and brighter text, not a fill
  - a changed value flashes its delta color once
- **Motion:** the precision-tactical dialect:
  - boot follows rails → bands → stepped text decode → plots drawing left to right
  - after boot, motion comes only from live data ticks (numbers step, a log row arrives, a series shifts) and from hover
  - no infinite CSS animations
- **Dev panel:** palette, text scale, row density, glow, panel glass, rule strength, grid, zebra, frame rate, data speed and live data.

## Components

- frame: panel, rule, tabs, corners
- type: stat (hero value), kv, tag, pip, code, clock
- meters: seg (segmented bar), bullet, matrix (status cells)
- table: sortable data grid with column types id, text, num, delta, seg, spark and status
- plots (canvas): line, bars, heat, scatter (brushable), strip (track rows with playhead), spark, field (dot-matrix region map with chip labels)
- controls: button, toggle, segment, slider, range, search
- log: event stream
- dense: number tiles, ring gauges, numeral dumps, multi-track timeline
- 3D: terrain point cloud, globe, exploded schematic, transformer architecture

## Current state (ba70b8b, 2026-12-09)

AX grew from a gallery into a toolkit with five workbench apps (Train, Perf, Interp, RE and Sim) and a four-tab component gallery. It builds as a library, and `ax/README.md` and `ax/COMPONENTS.md` document it. Along the way, the author tried parts of the brief on real screens and dropped or changed several of them.

### Changed after trying the brief's version

- **No focal plot.** The overview topology with a focal plot over 55% of the frame gave way to workbench screens, where panels carry equal weight. The author ruled out a hero panel, since AX is meant as a usable framework and not a film prop.
- **White is the primary ink.** P1 is now graphite, with white text, white and grey-blue series, cyan as the third series and orange as the warm one. The other palettes:
  - P2 is a print palette in blue ink on paper, with halftone fills.
  - P3 is warm stone with a pale yellow accent.
  - P4 is a light warm paper.
  - P5 is navy and cyan, closest to the brief's p1.
- **No background grid, little glow.** A stronger background grid and more glow both made small text harder to read. The grid setting is gone. Glow defaults to 0.35, applies only to plotted lines, lit cells and pips, and switches off on light palettes.
- **Type.** Barlow Semi Condensed at a 1.1x scale replaced Chakra Petch as the default UI font. Chakra Petch, IBM Plex Sans and Inter remain choices in the dev panel. JetBrains Mono stays the default for numbers.
- **No boot sequence.** AX had ignite and wipe boots, a title scramble and a plot reveal. Commit 0139112 removed them, so pages appear at once. Motion comes from live data, hover and the lock-on of linked views.
- **Tables** default to zebra stripes at half the original tint.
- **Changed values** flash in their delta color, then fade in steps on the 10 Hz data clock.

### Added beyond the brief

- Linked views: the `hub`, `ax-issues` and `ax-links` connect a finding to its evidence in every view, with leader lines between them.
- A shared scale module, keyboard control for the interactive views, and accessible names on canvases.
- A 3D excavator scene in Sim, with dev-panel switches for each scene layer.

### Not yet done

- The `rail` and `bare` panel forms exist, but the apps use the `band` form almost everywhere.
- Critiques of these screens, scored against both this brief and the Hollywood references, are in `docs/critiques/`. `synthesis-2ec5fd6.md` lists the author's constraints, and `ember-1.1-ba70b8b.md` is the latest critique.

### Dec 10–12 (418a5fb, 2026-12-12): arrival, additive overlap, terrain, fold, collage

- **A bounded boot returned.** Dec 9 removed boot sequences; Dec 10 (plan 07) re-added Arrival: ~700ms assembly (frame trace from the code corner, header wipe, title decode at 60ms with glyphs that never form another word, canvas reveal at 80ms), closable by any gesture, replaced by crossfade/cut settings, and skipped under live-off/reduced motion. The no-boot rule survives as: nothing longer, nothing looping.
- **Overlap became information.** `AxCanvas.blend()` composites marks additively (`lighter` on dark, `multiply` on light/print): summed attention, converging CFG edges, folded Sim passes, leader crossings brighten or darken by density. Concentric ring gauges (`ax-rings`), a radial head wheel and polar discs joined the toolkit; dials move only when their data moves and stop dead when paused.
- **Train's panels became a terrain.** The run terrain (floor + walls as chart planes, Front/Iso/Top presets, heatmap morph tied to camera altitude at 70°/80°) replaced the loss/rank/update panels; Sim's site replay filled its panel with the joints plots floating over it as a HUD, callouts standing beside their parts. Interp's 3D model volume (tokens × layers × heads) was tried and reverted the same day (Dec 11) — logged as a rejected direction in the skills.
- **Interp became a collage (`Collage`, Dec 12).** Parts overlap and bite: `data-bite` notches panels below (clip-path 6px wider), contents step back so notches fall on empty frame, discs scale by the smaller axis. The single MIX layout: switchable hero (arcs/bloom/rings/lens), rigid prompt + findings, frameless tagged floats, a disc on a hero seam, and a per-finding scene reached by `morph()` — with the leader overlay hidden during the flight and its ripple replayed after. Leaders dropped their blend mode (full-screen compositing cost) and share one masked group.
- **Sim details that generalize:** folded passes beside tracking (every pass on one cycle, additive); the fold view's erasing edge trails the replay cursor (tuned 1.2×→1.5×→2× on Dec 11); the joints HUD's backdrop blur dropped, then restored with a per-frame nudge so Chrome resamples it; wider ragged lidar scan; joint-angle labels only in the scene.
- **Status line** reports the focused view's `stateName()`/`state()` every frame (Dec 11).
- These deviations are now folded back into the `fui-*` skills (Dec 12): material (token palette, haze-only background, permitted flat fills, print compositing), motion (two clocks, finite triggered motion, ripple timing, still-document idle), spatial (orbit/collage/mix grammars, step-back rule, diegetic planes, HUD-over-scene), typography (AX tiers, tabular-digit constraint, decode safety), critic (settings-aware gates, overlap audit), reference-analyst (per-day snapshots, rejected directions).
