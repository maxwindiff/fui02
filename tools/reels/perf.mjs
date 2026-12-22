/** Perf: the late rank from the insights, then a dive from all four steps down to a few ops. */
import { alert, box, whip } from "./lib.mjs";

export default {
  url: "http://localhost:5299/#perf",
  ready: "pf-trace canvas",
  async setup(s) {
    await s.until(() => !!document.querySelector('.ax-issues__row[data-sev="alert"]'));
    const [l, t, w] = await s.js(box, "#pf-side");
    await s.jump(l + w * 0.72, t + 10);
    await s.wait(1.5);
  },
  async play(s) {
    const gate = await s.js(alert, "Rank 3 gates"), [l, , w] = await s.js(box, "pf-trace canvas");
    await s.shot(async () => {
      await s.move(gate, 0.3, { bow: 0 });
      await s.wait(0.8);
    });
    // out to all four steps, with the pointer on an op lane of rank 2, in the backward pass of the second step
    const y = 339;
    await s.jump(l + w * 0.5, y);
    await s.wheel(1200, 0.1);
    await s.jump(l + 81 + (w - 81) * 0.505, y);
    await s.wait(0.3);
    await s.shot(async () => {
      await s.wait(0.1);
      await s.wheel(-900, 1.8, whip);
      await s.wait(0.5);
    });
  },
};
