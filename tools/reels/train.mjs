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

const REST = (s) => [s.W * 0.84, s.H * 0.375];

export default {
  url: "http://localhost:5299/#train",
  ready: "tr-racks canvas",
  async setup(s) {
    await s.wait(1.5);
    const [l, t, w, h] = await s.js(box, ".transport__scrub");
    await s.jump(l + w * 0.195, t + h / 2);
    await s.click();
    // the log under the alerts reacts to nothing, so the pointer rests there
    await s.jump(...REST(s));
    await s.wait(1.5);
  },
  async play(s) {
    await s.wait(1.2);
    const at = (title) => {
      let last = null;
      return async () => (last = (await s.js(alert, title)) ?? last ?? [s.W * 0.8, s.H * 0.25]);
    };
    await s.until(red);
    await s.move(at("Node 205"), 1.1);
    await s.wait(2.4);
    await s.move(at("Pipeline stage 9"), 0.7, { bow: 0.12 });
    await s.wait(2.4);
    const [l, t, w, h] = await s.js(box, "tr-racks canvas"), y = t + h * 0.4;
    await s.move([l + 34, y], 1.3);
    await s.wait(0.3);
    await s.along((u) => [l + 34 + (w - 50) * u, y + Math.sin(u * Math.PI * 2) * h * 0.05], 5.5, (u) => u * u * (3 - 2 * u));
    await s.wait(0.6);
    await s.move(REST(s), 1.2);
    await s.wait(1.2);
  },
};
