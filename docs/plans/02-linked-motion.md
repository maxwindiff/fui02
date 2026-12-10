# 02 Linked motion

Linked views are AX's most original feature, and in the references they are the signature move: a selection locks on, and the rest of the wall answers in sequence. Today in AX the answer is instant and all at once. This plan gives it a timeline in the toolkit, so that every app inherits it through the anchors it already registers.

Sources: `brainstorm/general.md` P4 and P9, `brainstorm/interp.md` §2, §5 and §9, `brainstorm/data.md` §10.

## Build

1. **Selection ripple** in `hub.ts`, `links.ts` and `linked.css`.
   - `hub` stamps the time of each select and focus. Each anchor gets a delay from its distance to the source.
   - Each view's lock bracket closes at its own delay (the existing `links-lock` keyframes). The leader line traces toward it, and a short pulse travels the leader once when it arrives.
   - Panels that hold no evidence dim to about 70% for the length of the ripple, then come back.
   - `AxCanvas` subclasses read a shared phase helper, which gives them the time since their own anchor was reached. They use it to draw a one-shot expanding outline on the selected mark.
2. **Evidence tour** in `issues.ts`. When a finding opens, its leaders draw one after another, about 120 ms apart, instead of all at once. The order follows the evidence list (interp §9).
3. **Hover chain** in `tip.ts` and `ax.css` (general P9, interp §5):
   1. a mark under the pointer brightens at once;
   2. after 80 ms a short leader extends toward the tooltip;
   3. the tooltip's values decode in.

   Leaving the mark reverses all three steps within 150 ms.
4. **Data tab wiring** in `demo.ts` (data §10). Register anchors so that a table row links to its region's heat row (P5), its trend (a ghost trace in P1, through a new optional `ghost` series on `AxLine`) and its track in P6. Hovering or selecting a row then runs the ripple across the tab.

## Overlap

Plan 01 also edits `demo.ts` and `ax.css`, and plan 05 adds a hook to `issues.ts`. Keep these edits in separate functions or blocks so the merge stays mechanical.

## Done when

- On Interp, clicking a head in I3 closes brackets in I6, I7 and I8 one after another, and panels without evidence dim and come back. This needs no change to `interp.ts`.
- On Perf, opening a finding draws its leaders in sequence.
- On the data tab, hovering a table row lights its heat row, trend and track, and moving off clears them.
