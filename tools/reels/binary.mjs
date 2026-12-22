/** Binary: two functions from the list, two blocks of the graph, then the bytecode interpreter. */
import { alert } from "./lib.mjs";

const fn = (name) => {
  const b = document.querySelector(`#re-fns [data-id="fn:${name}"]`).getBoundingClientRect();
  return [b.left + b.width * 0.35, b.top + b.height / 2];
};

/** A row in block `i` of the graph, counted down the graph. */
const block = (i) => {
  const e = document.querySelector("re-cfg"), b = e.querySelector("canvas").getBoundingClientRect(), { x, y, k } = e.pan;
  const n = [...e.nodes].sort((p, q) => p.y - q.y)[i];
  return [b.left + x + n.x * k, b.top + y + (n.y + n.h * 0.6) * k];
};

export default {
  url: "http://localhost:5299/#re",
  ready: "re-cfg canvas",
  async setup(s) {
    await s.until(() => document.querySelectorAll(".ax-issues__row").length > 5);
    await s.wait(3);
    const [x, y] = await s.js(fn, "_main");
    await s.jump(x + 60, y - 14);
  },
  async play(s) {
    const pick = async (to, glide, hold) => {
      await s.move(to, glide);
      await s.click();
      await s.wait(hold);
    };
    await s.shot(async () => {
      await pick(await s.js(fn, "_check_key"), 0.2, 0.45);
      await pick(await s.js(fn, "_run_vm"), 0.15, 0.4);
    });
    const [x, y] = await s.js(block, 0);
    await s.jump(x + 50, y - 20);
    await s.shot(async () => {
      await pick(() => s.js(block, 1), 0.15, 0.35);
      await pick(() => s.js(block, 3), 0.15, 0.35);
      await pick(() => s.js(alert, "Bytecode interpreter"), 0.3, 1);
    });
  },
};
