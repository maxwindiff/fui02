# AX motion plans

These plans aim to close the gap between AX and Hollywood FUI, mostly in motion and richness. They grew out of the brainstorms in `brainstorm/`, one per area. Those are raw output from pi (Muse Ember 1.1). Every plan names the brainstorm sections it builds on, and an agent running a plan should read those sections for the timings and references.

| Plan | Area | Main files | Night |
|---|---|---|---|
| [01-data-morph](01-data-morph.md) | data arrives as motion: plot tweens, table cells, text decode | `core.ts`, `motion.ts`, `plots.ts`, `table.ts`, `ax.css` | 1 |
| [02-linked-motion](02-linked-motion.md) | selection ripple, focus dimming, leader pulses, hover chain | `hub.ts`, `links.ts`, `linked.css`, `issues.ts`, `tip.ts` | 1 |
| [03-re](03-re.md) | CFG ignition and edge flow, selection travel, annotated source | `apps/binary.ts`, `apps/apps.css` | 1 |
| [04-interp](04-interp.md) | head morph, prompt re-acquisition, hover card, attention arcs | `apps/interp.ts` | 1 |
| [05-sim](05-sim.md) | finding diagrams, lock-on replay, evidence ink, scene events | `apps/sim.ts`, `issues.ts` hook | 1 |
| [06-orbit-layout](06-orbit-layout.md) | Ender-style orbit layout for Interp and RE | `layout.ts`, `frame.ts`, `apps/interp.ts`, `apps/binary.ts` | 2 |
| [07-arrival](07-arrival.md) | tab-entry assembly and an idle heartbeat | `layout.ts`, `frame.ts`, `motion.ts`, `ax.css` | needs a decision |

The night 1 plans mostly touch different files, so they can run in parallel. Where they overlap, each plan says so. Plan 06 rearranges the apps that 03 and 04 change, so it should start after those are merged. Plan 07 brings back motion that the brief removed, so it waits for the author's decision.

## Running a plan

Each plan runs in its own git worktree and branch, so parallel runs don't touch each other or `main`:

```sh
git worktree add ../fui02-<plan> -b night/<plan> main
cd ../fui02-<plan>/ax && npm ci && npx vite --port <53xx> --strictPort
```

Give each worktree its own port, such as 5301 to 5307, and pass `BASE=http://localhost:<port>/` to the tools below. Commit on the branch as work lands, and don't push or merge to `main`. The author reviews the branches in the morning.

## Fixed decisions

These come from the author and from `library/briefs/ax-analyst.md`:

- White is the primary ink. New colour goes only where colour already means something: series inks, edge kinds, severity.
- There is no hero or focal panel. Panels keep equal weight.
- There is no background grid, and glow stays where it is. Both were tried and made 8 to 11px text harder to read.
- Motion goes on lines, marks, edges, brackets, pips and chrome. Small text doesn't move or blur while someone might be reading it, except for a decode lasting under 300 ms when a value first arrives.
- Comments are minimal and say what the code does. Prose follows `~/.claude/writing-style.md`.

## Rules for every motion

- **Durations** scale with `DIALECTS[store.s.dialect].dur`, as `CfgView.centerOn` does in `apps/binary.ts`. The `stepped` dialect quantizes progress into steps.
- **Reduced motion** (`reducedMotion` in `core.ts`) lands on the final state at once.
- **The `updates` setting** at `off` turns off data-arrival motion, the same way `tail()` checks it.
- **Live data off** stops anything ambient, which is what `ambientLoop` already does. Motion that answers a click, hover or key still runs.
- **Interrupts:** a new trigger retargets from the current state, never queues behind the old one, and never snaps home first. Use the token idiom from `centerOn` (`my !== this.glide`).
- **Idle cost:** when nothing changes, nothing redraws. A canvas invalidates only while its own animation runs, through the shared ticker. Don't add new `requestAnimationFrame` loops or infinite CSS animations.
- **Offscreen:** use `layer()` on `AxCanvas` to keep the static parts of a view out of per-frame work.

## Checks before each commit

1. Run `npm run build` in `ax/`. It type-checks first.
2. Run `BASE=... node tools/ax_load.mjs <tabs>` before starting and again at the end, and put both tables in the final commit message.
   - With live data off, load must stay about where it was, under 1% on a still tab.
   - With live data on, a tab may gain up to 2 percentage points. More needs a reason in the commit message.
3. Run `node tools/fui_capture.mjs <url> --out <dir>` for each tab the plan changes, with `--interact <selector>` for click and hover motion. Look at the boot, idle and interaction sheets, and check that the motion appears and settles.
4. Check reduced motion with `Emulation.setEmulatedMedia` (`prefers-reduced-motion: reduce`), and check live data off. Both must show the same final state with no motion in between.
5. Check P1 and P4, the dark and light palettes. P2 is the print palette, and its halftone fills must still work.
6. Update `ax/README.md` and `ax/COMPONENTS.md` for any new attribute, property, event or helper.

Write a short report at the end of the branch, in `docs/plans/reports/<plan>.md`. It should cover:
- what was built;
- what was left out, and why;
- the load tables;
- paths to two or three capture sheets that show the motion best.
