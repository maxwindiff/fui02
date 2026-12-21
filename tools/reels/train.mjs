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

/** Progress of a sweep that creeps off, gathers speed most of the way across, then brakes hard. */
const whip = (() => {
  const N = 400, at = [0];
  for (let i = 0; i < N; i++) {
    const u = (i + 0.5) / N;
    at.push(at[i] + 0.06 * (1 - u) + u ** 1.8 * (1 - u) ** 0.45);
  }
  return (u) => {
    const k = Math.min(N - 1, Math.floor(u * N));
    return (at[k] + (at[k + 1] - at[k]) * (u * N - k)) / at[N];
  };
})();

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
      await s.move(node, 0.4, { bow: 0 });
      await s.wait(0.6);
      await s.move(stage, 0.2);
      await s.wait(0.75);
    });
    await s.jump(l + 40, y);
    await s.wait(0.15);
    await s.shot(async () => {
      await s.along((u) => [l + 40 + (w - 100) * u, y + Math.sin(u * Math.PI * 2) * h * 0.04], 2.2, whip);
      await s.wait(0.2);
    });
  },
};
