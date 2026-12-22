/** Interp: the loom weaves itself, turns under a drag, then follows the pointer from head to head until one is picked. */
import { box, whip } from "./lib.mjs";

/** The middle of head `h` of layer `l` in the grid of all heads. */
const head = (l, h) => {
  const e = document.querySelector("ip-thumbs"), { left, top, c } = e.geom(), b = e.querySelector("canvas").getBoundingClientRect();
  return [b.left + left + (h + 0.55) * c, b.top + top + (l + 0.55) * c];
};

export default {
  url: "http://localhost:5299/#interp",
  ready: "ip-loom canvas",
  async setup(s) {
    await s.until(() => document.querySelectorAll(".ax-issues__row").length > 3);
    await s.wait(2);
    const [l, t, w, h] = await s.js(box, "#ip-win");
    // above the threads, so that none opens its card
    await s.jump(l + w * 0.36, t + h * 0.1);
    // a cleared key makes the loom grow again from its first layer
    await s.js(() => void (document.querySelector("ip-loom").key = ""));
    await s.wait(0.5);
  },
  async play(s) {
    const [l, t, w, h] = await s.js(box, "#ip-win");
    await s.shot(async () => {
      await s.wait(0.55);
      await s.press();
      await s.along((u) => [l + w * (0.36 + 0.28 * u), t + h * (0.1 + 0.05 * Math.sin(u * Math.PI))], 1.05, whip);
      await s.release();
      await s.wait(0.1);
    });
    await s.jump(...(await s.js(head, 0, 1)));
    await s.wait(0.2);
    await s.shot(async () => {
      for (const [a, b] of [[4, 11], [5, 5], [10, 7]]) {
        await s.move(await s.js(head, a, b), 0.17);
        await s.wait(0.25);
      }
      await s.click();
      await s.wait(0.45);
    });
  },
};
