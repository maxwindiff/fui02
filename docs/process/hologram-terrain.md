# Process reference: hologram terrain in Houdini

![Contact sheet: 36 frames across the video](hologram-terrain/00-contact-sheet.jpg)

Source: https://www.instagram.com/reel/DhLuo4eMFQr/ by mjmurdoc (local copy `references/process/Video by mjmurdoc [DhLuo4eMFQr].mp4`). It runs 111 s and covers about 30 minutes of work in Houdini Indie at roughly 16x. The scene ends as a 9:16 camera view, and the video shows no final render.

## Build order

All the geometry lives in a single SOP network, `/obj/grid1`. Each layer was built and viewed alone, then joined to the rest with a merge.

1. **Terrain.** The author started from a grid and pushed it along N with Attribute Noise. The noise was Alligator with a Hybrid Terrain fractal, amplitude 0.4, element size 0.79, lacunarity 2.85 and roughness 0.65.
   - A height ramp colored the points from purple to cyan (`GradColor`).
   - Two VOPs took the color further. `GRAD_MAX` normalized it to the max height, and `COLORCORRECT` raised saturation to 1.42 and dropped value to 0.75.
   - The viewport showed the result as a wireframe only.
2. **Frame.** A second grid was copied, transformed and converted to lines, then carved down to partial edge segments. It got its own gradient and serves as a floor plate with broken edges under the terrain.

   ![Terrain wireframe with the frame branch (copy1, convertline1, carve1) under construction](hologram-terrain/01-terrain-frame.jpg)

3. **Contours.** A stack of copied planes was intersected with the terrain through a boolean, which leaves the section curves. The author then ran polywire (radius 0.001) and smooth on them and gave them a warm ramp from yellow to orange. Contours drawn this way always match the terrain.

   ![Contour curves viewed alone at the polywire node](hologram-terrain/02-contours-alone.jpg)

   ![Terrain, frame and contours merged, with the full network beside them](hologram-terrain/03-terrain-contours.jpg)

4. **Pins.** Points were scattered on a plane above the terrain and copied onto them as line-plus-circle markers. A ray SOP then projected the markers down onto the terrain, so each pin stands on the surface.

   ![Pins scattered above the terrain before projection](hologram-terrain/04-pins-scattered.jpg)

5. **Edge combs.** Short lines were displaced by `PT_MOD_NOISE`, copied to points, transformed and mirrored. They form the red ladder stacks at the corners and the cross ticks along the floor edge. A color picker set them to magenta and red.

   ![Edge combs built from noisy lines, copytopoints and a mirror](hologram-terrain/05-edge-combs.jpg)
6. **Iteration.** For most of the session the author nudged the noise offset and watched every layer update. Between steps they also tidied the network into boxes.

   ![A later noise offset, with the pins standing on the reshaped terrain](hologram-terrain/06-pins-projected.jpg)

7. **Animation.** Three keyframes on the noise offset make the terrain morph, and the derived layers follow it. The camera hangs from a null rig (`null2 -> cam1`), and keys on the null's rotation produce a slow orbit framed in portrait.

   ![Portrait camera through the null rig at the object level](hologram-terrain/07-camera-portrait.jpg)

## Lessons for VX and AX

- **Derive every decoration from the data field.** In the video the contours, pins, coloring and floor all come from `mountain1`, which is why the busy picture still reads as one object. The same reasoning applies to AX overlays and readouts. They hold up when they sample the data they annotate, and they turn into noise when they are placed by hand.
- **Mark layers, not categories.** Each layer in the scene has its own tone, so the eye can split the strata at a glance. Whatever palette we pick for an AX hero instrument, the field, the derived lines and the chrome can each get a separate tone.
- **Vary weight by layer.** The wireframe is hairline, while the contours are polywire and read as the heaviest strokes. The pins and ticks are thin, and their short length is what tells them apart.
- **Animate the source.** Motion in the video comes from just two things: keys on a single noise parameter and a camera orbit. No layer carries its own animation. A web version would tween the data and the view, then redraw the derived geometry, instead of giving each element its own CSS keyframes. That approach also fits the perf rules in `fui-motion-design`.
- **Build each layer alone, then merge.** Every layer was checked in isolation before it joined the composite, and the camera came last. Our screenshot harness can work the same way, with one capture per overlay layer before the full composite.
- **Use few, simple primitives.** About 28 nodes and six layers make up the scene. Its richness comes from stacking simple derived layers over one rich field, and almost none of it is ornament.
