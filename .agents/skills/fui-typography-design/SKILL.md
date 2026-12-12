---
name: fui-typography-design
description: Design multi-tier futuristic UI typography, high-contrast information hierarchy, tabular telemetry syntax, index codes, micro-annotations, and spatial callouts. Use whenever authoring FUI text layouts, labels, readouts, headers, tables, or diagram annotations.
---

# FUI Typography Design

Normal webpages rely on 2–3 text levels (`h2`, body `p`, muted caption) and conversational sentences. FUI typography behaves like **instrument engraving and live telemetry**: crisp, terse, scannable in 200ms, and layered across **5+ distinct visual tiers**.

## 1. Enforce a 5-Tier Typographic Hierarchy

Every screen should visibly express at least 5 distinct tiers (varying scale, weight, tracking, casing, opacity, and framing—not just `14px` vs `12px`):

| Tier | Role | Styling Profile | Example |
|---|---|---|---|
| **T1 — Primary Signal** | Dominant focal number, mode, or critical callout | `36px–64px`, condensed/geometric sans or bold mono, tight tracking (`-0.02em`), high contrast (`95–100%`), `tabular-nums`, optional unit superscript | `042.87` `kPa` · `ORBITAL LOCK` |
| **T2 — Zone Plaque** | Section/instrument identifier | `11px–13px`, uppercase, wide tracking (`0.14em–0.22em`), often paired with an index code or inverted solid badge | `[04] // THERMAL ARRAY` |
| **T3 — Telemetry Readout** | Live numeric values & structured states | `13px–18px`, monospace, `font-variant-numeric: tabular-nums`, right-aligned values, crisp contrast (`80–90%`) | `19.440` · `NOMINAL` · `+0.042°` |
| **T4 — Structural Key / Metadata** | Field keys, mode tabs, axis labels | `9.5px–11px`, uppercase, medium tracking (`0.08em–0.14em`), subdued opacity (`45–60%`), active state jumps to `100%` | `AZIMUTH` · `PWR` · `DELTA-V` |
| **T5 — Micro-Annotation** | Coordinate stamps, tick scales, checksums, frame counters, leader-line tags | `7.5px–9px`, monospace, low contrast (`30–45%`), ultra-compact, used along edges, axes, and corners | `X:412.8 / Y:088.1 · UTC 14:22:09.42` |

## 2. Replace Prose with Telemetry Micro-Syntax

Never write paragraphs of explanatory web copy inside an FUI panel. Labels name data, units and states only. No text explains how the UI works or what to do with it ("Click a head to inspect it", "Items appear here as a tree", "Drag to pan"). If a control or view needs such text to be understood, redesign the control or view instead. Convert prose into scannable instrument syntax:
- **Index prefixes & delimiters:** `01 // CORE`, `SYS::THERMAL`, `NODE [B-07]`, `SEC 04 | ACTIVE`.
- **Explicit units separated stylistically:** Render values bold/bright (`248.4`) and units smaller/dimmer (`m/s`, `dBm`, `GHz`, `°K`) right beside or superscripted.
- **Inverted highlight badges:** Use solid accent fill with knocked-out background-colored text (e.g., `#06090f` text on `#7fe3ff` fill) sparingly for **active mode** or **critical fault** tags—never as generic pill badges everywhere.
- **Zero-padded tabular numerals:** Always pad live metrics (`004.12`, `07:09:42.08`) and set `font-variant-numeric: tabular-nums` so ticking numbers never cause horizontal layout jitter.
- **Status pip + code pairs:** Pair tiny geometric indicators (square pip, hollow diamond, hazard slash, 3-bar signal meter) with terse 3–6 character codes (`SCM`, `OVR`, `LOCK`, `SYNC`, `WARN`).

## 3. Spatial Text Composition Tricks

- **Key-Value Hairline Rails:** Left-aligned dim uppercase key, right-aligned bright tabular value, linked by a subtle dotted leader or `0.5px` bottom hairline—never loose stacked `label` over `value` cards everywhere.
- **Asymmetric Split Headers:** Pair a bold left zone code (`03`) + title (`SPECTRAL FLUX`) with right-aligned micro-metadata (`CH 01–16 // 60HZ`) and a short thick accent bar under only the first 24px of the header rule.
- **Leader-Line Callouts:** Anchor short 2-line annotations directly to chart peaks, terrain ridges, or wireframe nodes using elbowed SVG lines (`45°` jog → horizontal shelf underlined beneath the callout title).
- **Edge & Axis Engraving:** Place subtle vertical (`writing-mode: vertical-rl`) axis labels, scale ruler ticks (`00 25 50 75 100`), and corner build/coordinate stamps along viewport borders to ground the interface in real instrument space.
- **Dual-Script or Technical Code Accents (Theme-Dependent):** When matching vector-crt / anime / orbital themes, small secondary technical codes, Greek symbols (`Δ`, `Σ`, `Φ`, `λ`), or Katakana/Kanji technical stamps add authentic graphic texture if kept disciplined and semantically meaningful.

## 4. Font Pairing Rules

- **Dark / Tactical / Orbital:** Condensed geometric sans (`Rajdhani`, `Chakra Petch`, `Space Grotesk`, `Eurostile`-like, or system geometric fallback) for T1/T2 + crisp technical monospace (`JetBrains Mono`, `IBM Plex Mono`, `Share Tech Mono`, `SF Mono`) for T3–T5.
- **Light / Clinical / Medical:** Clean Swiss/Neo-grotesque (`Inter`, `IBM Plex Sans`, `Helvetica Neue`) with razor-sharp hairlines + light-weight monospace (`IBM Plex Mono`) for T3–T5.
- **Retro / Vector CRT:** Narrow monospace or crisp pixel/terminal sans (`IBM Plex Mono`, `Space Mono`, `VT323` sparingly for accents) with crisp stroke/phosphor glow discipline.
- Always load fonts cleanly (or provide well-matched local system fallback stacks) so headless rendering never falls back to Times New Roman.

## 5. Typography Anti-Patterns to Reject

- Generic centered title + subtitle + 3 equal KPI cards (`14px` label over `28px` number).
- Varying only font size without varying tracking, casing, opacity, tabular alignment, or framing chrome.
- Non-tabular proportional fonts on updating counters (causes ugly jitter).
- Long multi-sentence paragraphs or marketing copy inside instrument panels.
- Hints, empty-state instructions or captions that tell the viewer how to operate the screen.
