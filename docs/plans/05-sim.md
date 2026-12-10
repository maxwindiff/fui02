# 05 Sim

In Sim the machine moves, but nothing that explains it does. Findings are text rows. Opening one jumps the playhead. The scene's evidence marks keep a constant brightness whether or not anyone is looking at them. This plan gives each finding a diagram and turns opening a finding into a short guided replay.

Sources: `brainstorm/sim.md` §1, §2, §4 to §8.

## Build

1. **Finding diagrams** (§1, §2).
   - `Finding` in `hub.ts` gets an optional `art` key.
   - `AxIssues` in `issues.ts` takes a map of painters keyed by `art`. Each painter has the form `(g, w, h, progress, f)`.
   - Collapsed rows draw a 26×14 glyph, which plays once on hover.
   - Expanded rows draw a diagram of about 150×54 that draws itself when the row opens. While replay runs, the pass nearest the playhead is drawn bold.
   - Sim registers one painter per rule in `sim.ts`, next to `simJobs()`:

     | Rule | Diagram |
     |---|---|
     | rock | stall ticks on the dig face |
     | spot | the swing wedge from the median angle to the actual one |
     | wait | the exchange gap with the truck sliding in |
     | payload | fill ticks against the rated line |
     | spill | the heaped bucket with falling dots |
     | rate | a cycle-time tick strip |
2. **Lock-on replay** (§4). Opening a finding runs four steps:
   1. the camera eases toward the evidence over about 600 ms;
   2. the bracket closes as the camera settles;
   3. the playhead flies to just before the pass;
   4. that pass replays once at 1×, then holds on its last frame.

   A drag on the scene stops the camera flight, a scrub stops the replay, and leaving the tab stops both. With reduced motion, the view cuts straight to the final camera and frame.
3. **Playhead flight** (§6). Every seek moves the playhead with two fading ghost copies of its old position, in the timeline and the joint traces, instead of jumping.
4. **Evidence ink** (§5). While a finding is open, the joint traces and timeline re-ink its time window. The traces draw over it from left to right, and the gap between command and actual is hatched.
5. **Scene events** (§7, §8). Pressure relief flashes the stick hydraulics, a spill drops dots from the bucket, and a dump streams into the truck. When the `spot` finding is open, the swing ring draws the wide angle as an arc.

## Overlap

Plan 02 also edits `issues.ts`. Keep the painter hook to its own small block.

## Done when

- Every Sim finding shows a glyph, and a diagram when opened.
- Opening "spotted wide" flies the camera, closes the bracket and replays the pass.
- The playhead never jumps.
- At rest after a replay, the scene costs no more than it does with replay paused today.
