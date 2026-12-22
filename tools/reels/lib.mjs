/** Progress of a sweep that creeps off, gathers speed most of the way across, then brakes hard. */
export const whip = (() => {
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

/** The page box of the first element that matches `sel`, as left, top, width and height. */
export const box = (sel) => {
  const b = document.querySelector(sel).getBoundingClientRect();
  return [b.left, b.top, b.width, b.height];
};

/** The middle of the alert or insight whose title starts with `title`, or null while it is not listed. */
export const alert = (title) => {
  const row = [...document.querySelectorAll(".ax-issues__row")].find((r) => r.textContent.trim().startsWith(title));
  const b = row?.querySelector(".ax-issues__line")?.getBoundingClientRect();
  return b ? [b.left + b.width * 0.3, b.top + b.height / 2] : null;
};
