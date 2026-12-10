# 04 Interp

Interp's most frequent gesture, picking a head, replaces one attention pattern with another in a single frame. Switching prompts redraws five panels at once. This plan makes both read as events with a course of their own, and it gives hover a readout.

Sources: `brainstorm/interp.md` §1, §3 to §6 and §10.

## Build

All of this goes in `apps/interp.ts`, plus CSS in `apps/apps.css`.

1. **Head morph** (§1). `PatternView` keeps the previous and next matrices and interpolates each cell over about 400 ms.
   - The header values count to their new numbers.
   - Cell value labels cross-fade only after the cells settle.
   - A new pick retargets from the current interpolated matrix.
   - Token labels go in a `layer()` so the morph redraws only the cells.
2. **Prompt re-acquisition** (§3). Switching prompts plays as one sequence:
   1. tokens type into I1 left to right;
   2. logit-lens columns ink in layer by layer;
   3. the answer-rank trace draws;
   4. the answer cell locks at the layer where it becomes top-1.

   The whole sequence lasts at most about 1.2 s, and any click ends it at the final state.
3. **Lens emergence** (§4). A layer cursor on the logit lens can be dragged or stepped with the arrow keys. The cells below it show their top-1 token and the cells above it stay dim, so a viewer can watch the answer form through the residual stream.
4. **Hover card and attention arcs** (§5, §6).
   - Hovering a token runs a three-step chain:
     1. the token brightens;
     2. a leader draws;
     3. a small card shows that token's top-5 from the lens.
   - Pinning a query token in the pattern view draws arcs from the query to the tokens it attends to, with width set by weight. The arcs draw once.
5. **Data already shipped** (§10). The prompt data has residual norms and MLP lens values that no panel draws. Add a residual-stream strip, and use the MLP values as a second lens mode toggled from the I2 header.

## Overlap

Plan 02 adds a cross-panel ripple through `hub`, and Interp gets it through its existing anchors. Don't build a separate ripple in `interp.ts`.

## Done when

- Clicking through heads in I3 shows each pattern changing into the next.
- Switching prompts plays the sequence above and ends on the same frame as today.
- Hovering a token shows the card, and nothing moves once the pointer stops.
