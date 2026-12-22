/** Train: the fleet's faults, read from the alerts and then along the rack floor. */

import { alert, box, whip } from "./lib.mjs";

const red = () => !!document.querySelector('.ax-issues__row[data-sev="alert"]');

export default {
  url: "http://localhost:5299/#train",
  ready: "tr-racks canvas",
  async setup(s) {
    await s.wait(1.5);
    const [l, t, w, h] = await s.js(box, ".transport__scrub");
    await s.jump(l + w * 0.24, t + h / 2);
    await s.click();
    // the pointer waits on the panel's header, so it reaches the red alert without lighting the others on the way
    await s.jump(s.W * 0.93, s.H * 0.176);
    await s.until(red);
    await s.wait(1);
  },
  async play(s) {
    const node = await s.js(alert, "Node 205"), stage = await s.js(alert, "Pipeline stage 9");
    const [l, t, w, h] = await s.js(box, "tr-racks canvas"), y = t + h * 0.36;
    await s.shot(async () => {
      await s.move(node, 0.35, { bow: 0 });
      await s.wait(0.5);
      await s.move(stage, 0.2);
      await s.wait(0.65);
    });
    await s.jump(l + 40, y);
    await s.wait(0.15);
    await s.shot(async () => {
      await s.along((u) => [l + 40 + (w - 100) * u, y + Math.sin(u * Math.PI * 2) * h * 0.04], 1.65, whip);
      await s.wait(0.15);
    });
  },
};
