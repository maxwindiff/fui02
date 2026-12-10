# Report: 04 Interp

Branch `night/04-interp`. All of the work is in `ax/src/apps/interp.ts` and the interp block of `ax/src/apps/apps.css`. Nothing in the toolkit changed, so `ax/README.md` and `ax/COMPONENTS.md` needed no update.

## What was built

### Head morph

When someone picks a head in I3, I6, I7 or I8, the I5 pattern changes into the new one over 450 ms. Each cell moves from the weight it shows to the new weight.

- A pick during a morph takes a snapshot of the cells as drawn on that frame and starts the new morph from there, so nothing snaps back.
- The old head name fades out over 80 ms, and the new one fades in over the next 120 ms.
- The header values IND, PREV, DLA and ABL count to their new numbers in at most 300 ms.
- The cell value labels keep the old head's numbers while the cells travel, then cross-fade to the new ones over 140 ms. Labels now appear at the default size for cells over 13 px with a weight above 0.3, and a weight near 1 prints as `1.0`.
- The token names draw into a `layer()`, so a morph redraws only the cells. While a query row is highlighted during a morph, the names draw directly, because their highlight follows the interpolated weights.

### Prompt re-acquisition

A prompt switch plays as one sequence, and it ends on the same frame the tab drew before:

1. The prompt's segment chip flashes. Tokens type into I1 from the left, at most 24 ms apart. The lens column heads and the I5 rows appear with their tokens.
2. From 60 ms the lens columns ink in from the left. Each column fills from L0 down to L11, 22 ms per layer, with a white hairline on its leading edge.
3. The answer-rank trace draws down the layers 40 ms behind the ink of the last column, with a white head on its tip.
4. When the trace reaches the layer where the answer becomes top-1, green brackets close on that cell from 10 px outside it to 4 px, hold, then fade.

The sequence ends by about 1.1 s at the snap dialect. The stepped dialect shortens it, and the glide dialect keeps the snap length so that it stays under 1.2 s. A click or a key ends it on the final frame.

### Lens cursor

I2 has a layer cursor. It shows as an inverted chip on the layer label and a rule under that layer. Someone can drag it in the label gutter, which shows a resize pointer and a wash on hover, or step it with the arrow keys, Home and End while the lens has focus.

- The layers down to the cursor show their top-1 token.
- The layers after it draw at half their dimmed strength, without tokens. The rank rail draws dim past the cursor and drops its numbers there.
- The rule glides between layers over 120 ms plus 30 ms per layer, up to 320 ms. Token text and rank numbers switch at the rule's edge and never pass through half strength.
- At L11, the default, the grid draws as it did before, apart from the chip and a 30% rule.

### Hover card

Hovering a token runs a chain of three steps:

1. The chip brightens at once.
2. A leader traces out of it after 80 ms.
3. A card fades in at 200 ms. It shows the token's top five lens entries at the cursor layer.

Hovering a lens cell shows the card for that cell's layer. Hovering the residual strip shows it for the cursor layer, and the card follows the cursor while it moves. The card stays inside the I2 panel and flips to the left when it would cross into I3.

Moving to another token while the card shows moves the card and the leader without replaying the chain. Leaving takes both down after 90 ms, so a sweep along the chips plays the chain once. While the pointer rests, nothing moves.

### Attention leaders

Clicking a row in I5 pins it as the query, and clicking it again or pressing Escape unpins it. Leaders run from the query to the four tokens it attends to most:

1. Each leader leaves the query's diagonal cell up the query's column, in its own lane.
2. It turns at the key's row and runs left into the key's diagonal cell. The whole path stays in the empty upper triangle.
3. Width and strength follow the weight. The leader to the first token spans the matrix, so it is capped at 50%.
4. Each leader draws out once, strongest first and 40 ms apart, then corner brackets close inside its key cell.

During a head morph the leaders follow the interpolated weights, and a leader whose weight goes away fades out with it.

### Residual strip and MLP mode

- Under the lens grid, a strip shows the residual norm at each position, from the embeddings down to L11, on a log scale. The first position carries a norm many times the others, so it stays out of the scale and draws hatched. Rows past the cursor dim with the grid, and the strip inks in with the lens columns during a prompt switch.
- A LENS / MLP segment in the I2 head switches the grid to MLP mode. Each layer row then shows the six most active MLP neurons at the last position, as numbers over segmented bars on a scale shared by all layers. The most active neuron of each layer draws in white and the others in s2. The bars grow in over 320 ms, 35 ms apart by layer. In this mode the token heads give way to a caption, and the rank rail draws dim without numbers.

### Rules

- All durations scale with the dialect through one helper, and the stepped dialect quantizes progress into five steps.
- With reduced motion, a head pick, a prompt switch and a pin land at once. Capture frames from the click onward are identical.
- With `updates` off, a prompt switch lands at once. Head morphs, the cursor, the card and the leaders still run, because they answer a click, key or hover.
- With live data off, all of the above still runs, since none of it is ambient. Idle frames match pixel for pixel, and nothing redraws at rest.
- P2 keeps its print fills, including the hatch on the strip, and P4 keeps the leaders, brackets and card legible.

## Left out

- **Tab-entry assembly.** The sequence plays on a prompt switch only. Playing it when the tab opens belongs to plan 07.
- **A cross-panel ripple on head picks.** Plan 02 adds it through the hub, as the plan says. Until it lands, the I3 selection stroke still switches in one frame while I5 morphs.
- **Motion in I3, I6, I7 and I8 on a prompt switch.** The plan's sequence names I1, I2 and the rank trace. I5's rows come in with their tokens because they share the token clock, and the other grids switch at once.
- **A play button for the lens cursor.** The plan asks for dragging and keys. An automatic sweep would be autoplay, which the live-data rule would then have to stop.
- **Curved attention arcs.** The first version drew curves along the diagonal. With the first token taking most of the weight in most heads, the curves stacked into one bright band, so they became elbow leaders, as in `links.ts`.
- **A card for MLP neurons.** The data has only a neuron index and an activation, so a card would repeat the row.
- **Pinning on long prompts was not captured.** The lane spacing scales with the cell size for INDUCT and CODE, but the capture sheets show pinning on IOI only.

## Load

`BASE=http://localhost:5304/ node tools/ax_load.mjs interp`:

| | before | after |
|---|---|---|
| live off | task 1.1%, script 0.2%, layouts 0, styles 0 | task 1.2%, script 0.2%, layouts 0, styles 0 |
| live on | task 0.9%, script 0.2%, layouts 0, styles 0 | task 1.1%, script 0.2%, layouts 0, styles 0 |

The machine was busy with a parallel run, and readings drifted by about 0.5 points between runs. To compare like with like, I restored the base commit's `interp.ts` and `apps.css` and measured it back to back with this branch. The base measured task 1.4% with live data off and 1.3% with it on. This branch measured 1.2% and 1.1%.

## Capture sheets

These are in the session scratchpad, under `/private/tmp/claude-501/-Users-kichi-dev-fui02/3f15745c-70ab-43dc-9bde-84776bbea958/scratchpad/night/04/`:

- `r3/prompt/prompt-sheet.png`: the switch from IOI to INDUCT, with the ink wave, the rank trace and the answer brackets.
- `r4/head/head-sheet.png`: picks of L5H1, then L1H4 and 140 ms later L9H9, with the morph retargeting mid-way.
- `r3/pin/pin-sheet.png`: pinning the last I5 row, then a head pick morphing the leaders with the cells.

`r3/hover/hover-sheet.png`, `r3/cursor/cursor-sheet.png` and `r3/mlp/mlp-sheet.png` show the card chain, the cursor and MLP mode.

## Review rounds with pi

pi (Muse Ember 1.1) reviewed three rounds of capture sheets against the Hollywood references and the fixed decisions.

**Round 1** found the mechanics sound but most of the motion hard to see. Its points, ranked:

- The arcs stacked into one thick white band, the loudest mark on the screen.
- The ease-out curve finished each tween in its first third, so the morph and the MLP growth looked like snaps.
- Value labels never appeared at the default size.
- A white flash on each inking cell hid its token. The rank trace ran ahead of the ink, and the sequence began from an empty frame.
- The answer brackets were too small and sat on the cell edge.
- The card covered the rank rail and part of I3, and its wipe cut glyphs.
- MLP bars were too faint, and the token heads still labelled the MLP rows.
- The residual strip read as a flat gradient.
- Token text ghosted while the cursor glided.
- The head name and highlights switched ahead of the cells.

In response, I replaced the arcs with lane leaders, softened the easing and lengthened the morph, and opened the labels to smaller cells. I removed the flash, tied the trace to the ink, added the chip flash and enlarged the brackets. The card got panel bounds and a fade in place of the wipe. The MLP bars, the residual rows and the cursor all changed, and the head name now cross-fades. I declined five requests:

- Hiding the rank rail in MLP mode, because the rail is layer-aligned data that the neuron rows are read against. It now draws dim instead.
- Turning off re-acquisition with live data off, because the README lets motion that answers a click run.
- A shorter header count under glide, because the count is already capped at 300 ms.
- A change to stop the sequence eating a key, because the key still reaches the cursor.
- A change to stop the card rebuilding on every move, because the card is keyed on the cell.

pi withdrew all five in round 2.

**Round 2** called three points above minor:

- The leaders closed into a frame around the matrix.
- The off-scale column drew black, because `hatchPattern()` got an rgba string where it needs a hex ink.
- The brackets scaled the whole box, so their corners sat a row away.

I gave each leader its own lane and capped the leader to the first token, and I fixed the hatch. The brackets now grow by their outset. I also took its smaller points: label ink contrast, the head name fade, the answer cell past the cursor, a longer card leader, open-box glyphs for space tokens, and quieter MLP numbers.

**Round 3** found nothing above minor and recommended merging. I took three of its small points: lane spacing that scales with the cell size, the head name fade going through the shared easing, and the space glyph in the card title. Its remaining points were the leader shape when only one key qualifies, which it called a matter of taste, and the card covering part of the NEXT line, which it called inherent to a card anchored at the chip.
