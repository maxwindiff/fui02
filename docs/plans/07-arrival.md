# 07 Arrival and idle heartbeat

All five brainstorms independently asked for something the brief removed in 0139112, a boot sequence. They proposed a short assembly when a tab opens, and four of them also proposed a low-level ambient motion at rest. The author decided to try both again, so this plan builds all three options below. Each gets its own setting in the dev panel, so it can be judged on screen and turned off without a code change.

Sources: `brainstorm/general.md` P2, P3, P7, `brainstorm/data.md` §11, §12, `brainstorm/interp.md` §8, §12, `brainstorm/re.md` §8.

## A: tab-entry assembly

The assembly plays on switching to a tab, and never on later data. It lasts at most about 800 ms:

| Time | What appears |
|---|---|
| 0 to 150 ms | rails and header bands draw from their code corner, staggered by panel in reading order |
| 120 to 420 ms | panel titles decode |
| 200 to 800 ms | plots reveal |

The plots reveal according to their kind:
- lines trace left to right with the pen head on the edge;
- heat columns cascade;
- bars rise;
- the first table rows slide in.

Any input ends the assembly at its final state. Reduced motion skips it. With live data off it also skips, since live-off means the still document. It is built in `layout.ts` as `assemble(stage)`: CSS keyframes with a `--i` stagger, plus an `assembleUntil` time that `AxCanvas` uses to clip its reveal.

## B: idle heartbeat

A short bright dash travels along each panel's top hairline. It steps on the 10 Hz data clock, each panel at its own phase. When the dash passes the code chip, the chip inverts for one tick. Alert panels use a red dash. It runs only with live data on and without reduced motion. It costs one transform write per panel per tick (data §12, general P7).

## C: tab transitions

Switching apps morphs shared chrome and crossfades the stage in about 300 ms instead of cutting (general P3).

## Costs to watch

- The assembly makes every tab switch take about 0.8 s longer before the screen is still. A fast tab switcher may find that annoying.
- The heartbeat is the first motion in AX that runs forever. It costs little CPU, but it keeps the compositor from going fully idle, which the performance work just made possible.
