# Process reference: a game skills screen from Illustrator to Unreal Engine 5

Source: https://www.youtube.com/watch?v=g1LdySM1m3A by Dani Marti (local copy `references/process/Dani Marti - From Concept to UE5： My UI Design Process (Timelapse + Comme [g1LdySM1m3A].mp4`). It runs 14:31 at 1280x720. The first 4 minutes are live commentary and the rest is a timelapse of roughly 8 hours across two days, with the author's voice-over. The tools are Adobe Illustrator and Unreal Engine 5 (UMG Widget Blueprints). The design is a dark skills screen with hexagon skill nodes for an action game. Narration from the `.vtt` supplied the reasoning, and everything else comes from the frames.

## Build order

1. **Static design.** The author had finished the whole screen as a flat Illustrator document (`Inventory_Modules.ai`): top tabs with controller glyphs (L1, R1), sub-tabs, four skill columns of white hexagons with level badges (L1, L5) and roman-numeral nodes I to V, a detail card with corner ornaments, and footer prompts. Teal marked unlocked nodes and red marked locked or selected ones. One node carried a red glow.

   ![The finished static design in Illustrator](concept-to-ue5-ui/01-design-static.jpg)

2. **The target in game.** Before the timelapse the author ran the current build to show the result. The layout and the look matched the design. Buttons, icons and text were placeholders, because the functions that fill them were not written yet.

   ![The skills screen running in the editor preview](concept-to-ue5-ui/02-in-game.jpg)

3. **Cut the pieces.** A second Illustrator file (`Skill_Pieces.ai`) held every sprite on a gray board: hexagon with border, small hexagon, two lock-style slashes, a lock, a long rounded bar and a red-outlined hexagon. The author reasoned like a web designer slicing a Photoshop comp into HTML and CSS.
   - Similar pieces stayed separate when they would be used differently, such as two hexagons with different padding. Editing one then cannot change the other.
   - Nearly every sprite was white. Only the hexagon border stayed colored in the file, and the author showed it red so it would be visible.
   - Each piece was exported as a transparent PNG through Save for Web into the project's `Content/.../Sprites/Skills` folder (PNG-24).

   ![The sprite sheet on gray, with white hexagons and bars](concept-to-ue5-ui/03-pieces-sheet.jpg)

4. **Reuse an existing widget.** In the timelapse the author duplicated the quest widget and stripped its functions, since many were tied to graphic elements. Buttons were added to the sub-menu and their logic went into the Blueprint graph.
5. **Lay out the first node.** In the `WBP_1_Skills_Container` hierarchy the author used a tree of Overlay, Vertical Box and Horizontal Box widgets. A material with a mask drove the icon. The author flipped back and forth between UE and Illustrator, read colors and sizes from Illustrator and matched them.
   - Spacing came from Padding. Negative padding overlapped the connector lines onto the hexagons.
   - Where padding was not enough, the author used Overlay boxes and the render Transform to nudge elements.
   - Size Boxes and Scale Boxes were avoided, because the author understood that they layout in two passes.
   - The author checked the screen in game at intervals.

   ![The container widget with its widget tree and the first column laid out](concept-to-ue5-ui/04-container-hierarchy.jpg)

6. **Tint in the engine.** Because the sprites were white, the author set color and opacity on the Image widget in UE, with the color picker open on the brush tint (for example the red L1 badge). The author said that the colors will later be set from code to show locked, available and selected states.

   ![A white hexagon selected, with the color picker on its tint](concept-to-ue5-ui/05-white-sprite-tint.jpg)

7. **Copy the first node.** Once one hexagon and its connector line looked right, the author copied and pasted it down the column and across the columns. At this point the widget used only images, text boxes and horizontal and vertical boxes, with no user widgets.
8. **Extract a user widget.** After the two main pieces looked right, the author created `WBP_Skill_Attribute` for one skill column and placed it in the container. The widgets for the other columns were instances of it. The same step produced a separate info container for the detail card.
   - The attribute widget exposed variables, such as the background of a button, so code can change them later.
   - The author kept sprites and widgets in parallel folders (`Sprites/Skills`, `UI/Skills`).
9. **Finish the detail card and tabs.** The author laid out the card with a text block, a divider line, the SP and cost badges, and a value line (`+0.5m`). The tab labels, footer prompts and the lock icon followed. Blueprint graph nodes for the buttons appeared in the last frames. The video ends there, and no final working screen was shown.

   ![Red L1 badge tinted with a hex value in the color picker](concept-to-ue5-ui/06-color-picker.jpg)

## Lessons for VX and AX

- **Slice the comp into white, reusable pieces before building.** The author listed every sprite first and kept it neutral. The same approach suits AX: define glyph, node, bar and badge as SVG symbols drawn with `currentColor`, then tint them with CSS variables per state. This leaves a single source for each shape.
- **Keep look-alike pieces separate when their roles differ.** The author duplicated two almost identical hexagons so that an edit for one role would not change the other. In AX, a shared symbol used in two roles could be split into two symbols as soon as one role needs a tweak.
- **Build the first node, then copy it.** One hexagon with its connector was matched to the design, then repeated. AX layouts for trees and grids could follow this order and screenshot one node at full size before generating the rest.
- **Extract a component late.** The author built the screen from plain boxes and images, and made the user widget only when the structure was proven. In AX the equivalent is to write a layout inline first and only later turn it into a function or custom element.
- **Overlap with negative offsets and overlays.** The connector lines sat on the hexagons through negative padding, and an Overlay plus a transform handled leftovers. CSS grid with negative margins or stacked SVG layers gives the same control in AX.
- **Leave state colors to code.** The sprites are white and the colors come from variables. That keeps locked, available and selected states a data question, similar to how the AX toolkit drives color from a palette.
- **Avoid layout types that cost two passes.** The author avoided Size Box and Scale Box for performance and packed several images into one material. The matching AX rule is to keep the layout flat, use few nested containers, and use one filtered or masked element in place of many stacked images.
- **Compare against the static design in the same tool chain.** The author kept the Illustrator comp beside the engine and read hex values and sizes from it. In AX, a reference screenshot beside the live page in the visual critic gives the same loop.
