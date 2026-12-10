# 06 Orbit layout

Every AX app is a fixed grid of boxed panels, which is the most dashboard-like thing about it. The Ender's Game holo-tablet (`references/themes/dark/enders_holo-tablet_mockup_01_jayse_hansen.jpg`, `references/motion/enders-game-hud-text.gif`) shows the other way: unboxed clusters of readouts float around the work and attach to it with hairline leaders. This plan adds that as a second layout mode, with a switch back to the grid.

Run it after plans 03 and 04 are merged, since it rearranges those two apps.

Sources: `brainstorm/interp.md` §7, `brainstorm/re.md` §11.

## Build

1. **Toolkit** in `layout.ts`, `frame.ts` and `ax.css`.
   - Add an orbit stage. It places panels absolutely, at slots given as fractions of the stage.
   - Panels in orbit use the `rail` or `bare` frame and have no fill.
   - A `GRID | ORBIT` segment in the app header switches modes through `morph()`, and the choice persists per app.
   - Below about 1150px of stage width, orbit falls back to the grid.
   - Panels can be dragged to new slots, and the slots persist the way `ax-split` sizes do.
2. **Persistent leaders.** In orbit mode, `AxLinks` keeps faint leaders, at about 12% white, between the views that show the current selection. Opening a finding raises them to full strength.
3. **Interp orbit** (interp §7):
   - the pattern view (I5) in the middle at about a third of the stage, with corner ticks only;
   - the prompt strip across the top;
   - the logit lens on the left;
   - the head thumbnails at mid-left;
   - findings on the right;
   - the three score grids in a bottom strip.

   Panels keep equal visual weight. The middle position isn't a hero.
4. **RE orbit** (re §11, tier A first):
   - The CFG loses its box.
   - Three clusters float around it: callees, exit codes and finding tags. Leaders run from each cluster to its block, and the clusters reposition as the CFG pans.
   - The listing and source become side columns.
   - The function, string and import lists become a bottom rail.

## Done when

- Interp and RE switch between grid and orbit with a morph, and both modes work fully with mouse and keyboard.
- In orbit, the screen reads as clusters around the work in a thumbnail, and 8 to 11px text stays as readable as in the grid.
