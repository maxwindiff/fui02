/** Sim: the site at work, then the hard ground and the late truck from the issues. */
import { alert } from "./lib.mjs";

export default {
  url: "http://localhost:5299/#sim",
  ready: "sm-scene canvas",
  async setup(s) {
    await s.until(() => document.querySelectorAll(".ax-issues__row").length > 5);
    await s.wait(3);
    const [x, y] = await s.js(alert, "Hard ground adds");
    await s.jump(x + 150, y - 40);
  },
  async play(s) {
    await s.shot(async () => {
      await s.wait(0.75);
      await s.move(() => s.js(alert, "Hard ground adds"), 0.25);
      await s.click();
      await s.wait(1.2);
      await s.move(() => s.js(alert, "Excavator idle"), 0.2);
      await s.click();
      // the row moves up as the one above it closes
      await s.wait(0.25);
      await s.move(() => s.js(alert, "Excavator idle"), 0.3);
      await s.wait(0.8);
    });
  },
};
