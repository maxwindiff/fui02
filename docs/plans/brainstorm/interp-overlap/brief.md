# Interp layouts with overlapping components

Please sketch several screen layouts as SVG files in this folder, one layout per file (`01-*.svg`, `02-*.svg` and so on), at 1440×900. Add an `index.md` with one short paragraph per layout that says what a researcher reads from it and where the overlaps are.

## The domain

A researcher is doing mechanistic interpretability on a small language model, something like GPT-2 small with 12 layers of 12 attention heads. They type or pick a prompt, look at the model's next-token prediction, and try to work out which internal components produce it. Typical questions:

- Which heads move information from earlier tokens to the current one, and from which tokens?
- At which layer does the right answer first become the top prediction?
- How much does each head or MLP push the logit of the answer up or down?
- If a head is ablated or patched, how much does the prediction change?
- Are there induction heads, previous-token heads or name movers, and do they form a circuit?

You can invent any data, views and interactions that would help with these questions. The current Interp tab in `ax/src/apps/interp.ts` is one possible answer and you don't need to keep any of it.

## The idea to explore

Components overlap and eat into each other instead of sitting in a grid of separate boxes. A round instrument might sit astride the border between two panels, with the frames it crosses notched around it. A panel might bite a corner out of its neighbor, or a view might grow out of another one. `references/layouts/` has two images with this quality: an amber radial HUD with concentric arcs and dials that cross each other, and a map with an opaque disc cut into the panel beside it. `docs/plans/brainstorm/gauges-overlap.md` has earlier notes on the same idea.

Look for overlaps that carry meaning, such as a component sitting where two views share a quantity, or one view cutting into another because it is computed from it. Vary the layouts widely: different focal instruments, different amounts of overlap, and both calm and dense compositions.

## Style

The AX toolkit draws white primary ink with a few muted accents on a near-black void, with hairline strokes and small monospace labels. Use that as a starting point if it helps. Labels should name data and units only, without text that explains how to use the screen. Use plausible placeholder data so that each layout reads as a working screen.
