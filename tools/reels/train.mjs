/** Train: the fleet's faults, read from the alerts and then along the rack floor. */

/** The middle of the alert whose title starts with `title`, or null while it is not listed. */
const alert = (title) => {
  const row = [...document.querySelectorAll(".ax-issues__row")].find((r) => r.textContent.trim().startsWith(title));
  const b = row?.querySelector(".ax-issues__line")?.getBoundingClientRect();
  return b ? [b.left + b.width * 0.3, b.top + b.height / 2] : null;
};
const red = () => !!document.querySelector('.ax-issues__row[data-sev="alert"]');
const box = (sel) => {
  const b = document.querySelector(sel).getBoundingClientRect();
  return [b.left, b.top, b.width, b.height];
};

export default {
  url: "http://localhost:5299/#train",
  ready: "tr-racks canvas",
  async setup(s) {
    await s.wait(1.5);
    const [l, t, w, h] = await s.js(box, ".transport__scrub");
    await s.jump(l + w * 0.24, t + h / 2);
    await s.click();
    // the log under the alerts reacts to nothing, so the pointer waits there for the red alert
    await s.jump(s.W * 0.83, s.H * 0.33);
    await s.until(red);
    await s.wait(1);
  },
  async play(s) {
    const node = await s.js(alert, "Node 205"), stage = await s.js(alert, "Pipeline stage 9");
    const [l, t, w, h] = await s.js(box, "tr-racks canvas"), y = t + h * 0.36;
    const alerts = { x: s.W - 640, y: 112, w: 640 }, floor = { x: 0, y: s.H - 647, w: 1150 }, tight = { x: 0, y: s.H - 381, w: 640 };
    await s.shot(async () => {
      await s.move(node, 0.4);
      await s.wait(0.3);
    }, alerts);
    await s.shot(() => s.wait(0.55));
    await s.shot(async () => {
      await s.wait(0.1);
      await s.move(stage, 0.2);
      await s.wait(0.15);
    }, alerts);
    await s.shot(() => s.wait(0.6), floor);
    await s.jump(l + 40, y);
    await s.wait(0.15);
    // the sweep is under way at the first cut, carries through the second, and slows only at the far side
    await s.shot(() => s.along((u) => [l + 40 + 400 * u, y + Math.sin(u * Math.PI) * h * 0.04], 0.8, (u) => u), tight);
    await s.shot(async () => {
      await s.along((u) => [l + 440 + (w - 500) * u, y - Math.sin(u * Math.PI) * h * 0.04], 1.1, (u) => 1 - (1 - u) ** 1.6);
      await s.wait(0.15);
    }, floor);
  },
};
