---
name: fui-visual-critic
description: Render a live futuristic UI in headless Chrome (capturing settled, boot-sequence, idle-life, and interaction contact sheets) and run a strict visual critique against anti-web FUI standards. Use after building or revising any FUI screen or component showcase to verify layout, hierarchy, textures, depth, and motion.
---

# FUI Visual Critic

Never judge an FUI purely by reading HTML/CSS code. Always capture real rendered frames—boot, settled, idle, and interaction—and critique them visually before shipping.

## Step 1 — Capture Rendered Frames

Run `tools/fui_capture.mjs` on the local HTML file or dev-server URL:

```bash
# Standard capture (1440x900)
node tools/fui_capture.mjs path/to/index.html --out .fui-capture

# Also test hover + click micro-interactions on a CSS selector
node tools/fui_capture.mjs http://localhost:5173 --out .fui-capture --interact "[data-fui-target]"
```

This outputs:
- `.fui-capture/settled.png` — full-resolution settled viewport
- `.fui-capture/boot-sheet.png` — timestamped boot/mount choreography contact sheet
- `.fui-capture/idle-sheet.png` — timestamped idle sequence over ~2.5s (to verify ambient life)
- `.fui-capture/interaction-sheet.png` — before / hover / click sequence (when `--interact` is passed)
- `.fui-capture/report.md` — console/runtime errors, SVG/Canvas count, and viewport overflow check

## Step 1b: Measure Frame Times in a Real Browser

Headless captures show what a frame looks like, but they hide compositing and raster costs, so a screen that captures cleanly can still stutter on a real display. For every interaction that moves or redraws much of the screen (opening a finding, switching a mode, a layout morph), measure frame times in a real Chrome window at a device pixel ratio of 2, for example through Claude in Chrome's JavaScript tool:

```js
const meas = async (act, ms = 1100) => {
  let last = performance.now(), run = true;
  const gaps = [];
  const f = (t) => { gaps.push(t - last); last = t; if (run) requestAnimationFrame(f); };
  requestAnimationFrame(f);
  act();
  await new Promise((z) => setTimeout(z, ms));
  run = false;
  return gaps.filter((g) => g > 25).reduce((a, b) => a + b, 0); // ms spent in dropped frames
};
```

Elements opened through a gesture often animate only after a real pointer press, so dispatch `pointerdown` and `pointerup` before `click()`. Repeat each measurement and alternate the variants, since the machine's load makes single runs noisy. To find the cost, hide one layer at a time (`display: none` on an overlay, or a CSS override that drops a blend mode or mask) and compare. A `long-animation-frame` entry with no scripts in it points at paint or compositing, not JavaScript.

## Step 2 — Run Visual Critique

Choose whichever fits your current harness:
- **Under Claude Code (recommended):** Spawn a fresh `sonnet` subagent (`model: "sonnet"`) so it critiques with unbiased eyes and isolates image tokens from the main build context. Have it read `.fui-capture/report.md`, `.fui-capture/settled.png`, `.fui-capture/boot-sheet.png`, `.fui-capture/idle-sheet.png` (plus optional `interaction-sheet.png` and target `library/briefs/...md`) and return the rubric below.
- **External / via `pi` (`hydrogen`):** Offload to `openrouter/~google/gemini-hydrogen-latest` with a 1-line bash call:
```bash
pi -p --no-session --no-tools --no-extensions --no-skills --no-prompt-templates --no-context-files \
  --model openrouter/~google/gemini-hydrogen-latest --thinking medium \
  @.fui-capture/settled.png @.fui-capture/boot-sheet.png @.fui-capture/idle-sheet.png \
  "Critique this rendered FUI using the FUI Visual Critic rubric: score Anti-Web /10, audit layout & 5-tier typography, surface textures & 4-plane depth, boot & idle motion sheets, and list the Top 5 concrete CSS/SVG/JS fixes."
```

## Critique Rubric (Be Ruthless, Specific, and Visual)

Point to exact regions and elements actually visible in the screenshots:

```markdown
# FUI Visual Critique

## Verdict
- **Anti-Web Score:** X/10 (Would removing glow/dark-mode reveal a normal web dashboard?)
- **Overall Status:** `PASS` | `NEEDS REVISION` | `FAIL`
- **One-line diagnosis:** ...

## 1. Spatial Layout & Visual Hierarchy
- Instrument vs. conventional webpage/dashboard?
- Framing grammar audit (too many plain 4-sided boxed cards?), focal centerpiece strength, density contrast.
- Typography audit: count distinct visual tiers visible (goal: 5+). Flag weak hierarchy, prose copy, or missing micro-telemetry (indices, coordinates, leader lines, tabular readouts).

## 2. Surfaces, Textures & Spatial Depth
- Panel & chart fill audit: flag any flat solid fills that should use translucent gradients, SVG `<pattern>` hatches/dots/segments, or bright value caps.
- Background depth audit: are multiple Z-planes clearly visible (deep field, atmosphere/grid/noise, instruments, HUD overlay), or is the background flat/dead?
- Stroke weights, glow discipline, and optical polish.

## 3. Motion Choreography & Ambient Life
- `boot-sheet.png`: is there staged, layered assembly (backdrop -> hairlines -> masks -> text -> data), or does everything pop in at once?
- `idle-sheet.png`: is there visible, disciplined ambient life (pulses, sweeps, live telemetry ticks, waveform/wireframe motion), or are idle frames virtually identical/dead?
- `interaction-sheet.png` (if present): are there chained visual feedback reactions?

## 4. Top 5 Concrete Fixes (Ordered by Visual Impact)
5 specific visual targets + exact CSS/SVG/JS techniques to fix them.
```

## Hard Failure Gates (Auto-Revision Triggers)

Revise and re-capture if **any** of the following occur:
1. **Anti-Web Score < 8/10** or status is not `PASS`.
2. Any major bar/area chart or panel uses a **flat solid fill** without texture, pattern, segmentation, or translucent layering.
3. Background lacks multi-plane Z-depth.
4. Fewer than **5 distinct typographic tiers** or non-tabular jittery counters.
5. `boot-sheet.png` pops in all at once, or `idle-sheet.png` is visually dead/static across 2.5s.
6. Any console/runtime error or unintentional scroll overflow in `report.md`.
7. An interaction drops more than about 100 ms of frames in Step 1b, or idle frames take longer than 25 ms.
8. Any text in the UI explains how to use the UI (see `fui-typography-design`).

## Iteration Loop

1. Capture (`node tools/fui_capture.mjs ...`).
2. Critique via fresh subagent (or `pi` `hydrogen`).
3. Apply the Top 5 fixes using the relevant skill (`fui-spatial-design`, `fui-typography-design`, `fui-material-design` + `tools/fui_patterns.py`, `fui-motion-design`).
4. Re-capture and re-critique until **PASS** (`Anti-Web Score ≥ 8/10`), then remove `.fui-capture/` when finished.
