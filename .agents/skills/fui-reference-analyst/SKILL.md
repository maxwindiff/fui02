---
name: fui-reference-analyst
description: Extract FUI design, layout, typography, material, and motion briefs from reference images, GIFs, video clips, or folders into reusable Markdown files in library/. Use when studying visual references in references/, analyzing movie/UI clips, or remixing multiple inspirations into a novel design brief.
---

# FUI Reference Analyst

Keep all visual understanding in the model—use `tools/fui_sheet.py` only to turn videos/GIFs and large image folders into compact contact sheets. Cache every extracted brief as Markdown in `library/` so downstream sessions read lightweight text instead of re-inspecting images.

## Execution Strategy (Cost & Context Efficiency)

1. **Check `library/` first.** If a brief already exists (e.g., `library/themes/vector-crt.md`), read it instead of re-analyzing images.
2. **Delegate visual inspection to a subagent.**
   - **Under Claude Code:** Spawn a `sonnet` subagent (`model: "sonnet"`) to inspect the contact sheets, selectively zoom into 2–3 hero images, and write the final Markdown brief to `library/...`. This keeps heavy image tokens out of your main session context while maintaining strong visual fidelity. (Use `haiku` only for quick rough passes.)
   - **External / via `pi`:** Offload with a 1-line `pi` command using `openrouter/~google/gemini-hydrogen-latest` (swap to `gemini-neon-latest` only if a dark/complex clip needs a second opinion):
   ```bash
   pi -p --no-session --no-tools --no-extensions --no-skills --no-prompt-templates --no-context-files \
     --model openrouter/~google/gemini-hydrogen-latest --thinking low \
     @.fui-sheets/overview.png @path/to/hero.jpg \
     "<paste rubric below>" > library/themes/my-theme.md
   ```

## Step 1 — Prepare Contact Sheets (Only for Folders or Clips)

For 1–3 static images (`.jpg`, `.png`, `.webp`), read them directly—no script needed.

For a **folder** or **video/GIF**, generate contact sheets first with `tools/fui_sheet.py`:

```bash
# Entire reference folder -> overview.png + motion_*.png + indexed file list
python3 tools/fui_sheet.py folder references/themes/dark -o .fui-sheets/dark

# Single movie clip or GIF -> timestamped contact sheet PNG
python3 tools/fui_sheet.py motion references/themes/dark/IMG_4942.MOV -o .fui-sheets/IMG_4942.png --frames 9
```

**Smart two-pass inspection (for folders):**
1. Inspect `.fui-sheets/<name>/overview.png` and any `motion_*.png` first.
2. Pick the **2–3 most informative or distinctive tiles** by `[index]` and read their full-resolution source paths from the manifest to inspect micro-typography, stroke weights, and textures.
3. Clean up `.fui-sheets/` once the Markdown brief is saved to `library/`.

## Step 2 — Write the Markdown Brief

Save to `library/themes/<name>.md`, `library/elements/<name>.md`, `library/layouts/<name>.md`, or `library/motion/<name>.md`.

### Full Reference / Theme Rubric

```markdown
# FUI Reference Analysis: <name>

## 1. Essence & Visual Archetype
- Mood, aesthetic dialect, and what makes it unmistakably non-web.

## 2. Spatial Layout & Composition
- Macro topology (focal instrument vs peripheral telemetry rails, radial/concentric, isometric, asymmetric split).
- Framing grammar (open corner brackets, cut chamfers, hairline rails, crosshairs — how it avoids boxed cards).
- Density contrast (micro-dense instrumentation vs quiet negative space).

## 3. Typography & Information Hierarchy
- Distinct typographic tiers observed (Tier 1 hero readouts -> Tier 5 micro-annotations/ticks) with relative sizes, casing, tracking, tabular numerals, and index/code syntax (`04 // SYS`, leader-line callouts, inverted badges).

## 4. Color, Luminance & Material System
- Color budget with approximate hex codes by role (canvas/void, translucent surfaces, hairlines, primary emissive/ink, secondary signals, critical accents).
- Surface textures & fills (diagonal hatches, dot matrices, scanlines, frosted glass, specular reflections, noise/grain, glowing caps — specifically how panels and charts avoid flat solid fills).
- Background depth stack (Z0 deep field through Z3 HUD overlay).

## 5. Micro-Chrome & Recurring Motifs
- Reusable geometric details (reticles, ticks, rulers, corner notches, elbowed leader lines, pip matrices, coordinate stamps).

## 6. Motion & Ambient Life (Observed or Implied)
- Boot/assembly choreography, state transitions, and continuous ambient life (pulses, sweeps, live telemetry ticks, waveform jitter, rotation).

## 7. Actionable Recipe for Novel Generation
- 5 concrete "Do this, not conventional web X" rules distilled from this reference.
```

### Motion-Only Rubric (for Video / GIF Contact Sheets)
Read frames left-to-right, top-to-bottom using burned-in timestamps:
1. **Motion Dialect & Tempo** (tactical snap, CRT phosphor sweep, fluid holographic glide, stepped mechanical telemetry).
2. **Boot / Reveal Timeline** (ordered frame-by-frame sequence with approximate ms offsets and staggers).
3. **State Transitions & Micro-Interactions** (reticle lock-on, hierarchical branching, chained reactions).
4. **Ambient / Idle Life** (pulses, sweeps, rotation, live telemetry cycling, flicker).
5. **CSS / SVG / JS Implementation Hints** (easing curves, `stroke-dashoffset`, `clip-path` wipes, text scramble, Canvas/WebGL layers).

### Remixing Multiple Briefs into a Novel Design
Never copy one reference wholesale. When starting a new UI, read 2–4 Markdown briefs from `library/` and synthesize a new brief in `library/briefs/<project>.md` by intentionally combining **orthogonal axes** (for example: spatial topology from `dark`, light matte surface palette from `light`, focal instrument from `terrain`, and ambient pulse rhythm from `vector-crt`).
