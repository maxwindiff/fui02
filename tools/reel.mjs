#!/usr/bin/env node
/**
 * reel.mjs — records a scripted demo of a page to an MP4.
 *
 * The page runs on a stepped clock: `performance.now()`, `Date`, timers, animation frames and CSS animations all
 * advance by one video frame at a time, and each frame is captured before the next one starts. A slow capture then
 * still plays back at a full 60 fps. The script in `reels/` moves a drawn pointer, which sends real mouse events, and
 * only the frames inside its `shot()` calls are recorded. Each shot has its own framing, and the shots cut together.
 *
 *   node tools/reel.mjs tools/reels/train.mjs --out train.mp4 [--fps 60] [--width 1440] [--height 810] [--scale 3] [--size 1920]
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i < 0 ? d : process.argv[i + 1];
};
const script = process.argv[2];
if (!script || script.startsWith("--")) {
  console.error("Usage: reel.mjs <script.mjs> [--out reel.mp4] [--url URL] [--fps 60] [--width 1440] [--height 810] [--scale 3] [--size 1920] [--stills dir]");
  process.exit(1);
}
const reel = (await import(pathToFileURL(path.resolve(script)).href)).default;
const FPS = Number(arg("fps", 60)), W = Number(arg("width", 1440)), H = Number(arg("height", 810)), DPR = Number(arg("scale", 3)), SIZE = Number(arg("size", 1920));
const OUT = path.resolve(arg("out", "reel.mp4")), URL_ = arg("url", reel.url), STILLS = arg("stills", null);
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const clock = `(() => {
  const real = { raf: window.requestAnimationFrame.bind(window), date: Date };
  let t = 0, id = 1;
  const base = Date.now(), frames = new Map(), timers = new Map(), anims = new Map();
  performance.now = () => t;
  window.Date = class extends real.date {
    constructor(...a) { a.length ? super(...a) : super(base + t); }
    static now() { return base + t; }
  };
  window.requestAnimationFrame = (f) => (frames.set(id, f), id++);
  window.cancelAnimationFrame = (i) => frames.delete(i);
  const timer = (every) => (f, ms = 0, ...a) => (timers.set(id, { at: t + Math.max(1, ms), ms: Math.max(1, ms), f, a, every }), id++);
  window.setTimeout = timer(false);
  window.setInterval = timer(true);
  window.clearTimeout = window.clearInterval = (i) => timers.delete(i);
  window.__tick = (dt) => {
    t += dt;
    for (const [i, x] of [...timers].sort((a, b) => a[1].at - b[1].at)) {
      if (x.at > t || !timers.has(i)) continue;
      x.every ? (x.at += x.ms) : timers.delete(i);
      if (typeof x.f === "function") x.f(...x.a);
    }
    const due = [...frames.values()];
    frames.clear();
    for (const f of due) f(t);
    const live = new Set(document.getAnimations());
    for (const a of anims.keys()) if (!live.has(a)) anims.delete(a);
    for (const a of live) {
      const at = anims.has(a) ? anims.get(a) + dt : 0;
      anims.set(a, at);
      if (at >= a.effect.getComputedTiming().endTime) { try { a.finish(); } catch {} continue; }
      a.pause();
      a.currentTime = at;
    }
  };
  window.__painted = () => new Promise((r) => real.raf(() => real.raf(r)));
})();`;

const pointer = `(() => {
  const p = document.createElement("div");
  p.id = "__pointer";
  p.style.cssText = "position:fixed;left:0;top:0;width:18px;height:24px;z-index:2147483647;pointer-events:none;filter:drop-shadow(0 1px 2px rgb(0 0 0/.7))";
  p.innerHTML = '<svg width="18" height="24" viewBox="0 0 18 24"><path d="M1.5 1.2v17.2l4.2-3.9 2.7 6.3 3-1.3-2.7-6.1h5.8z" fill="#fff" stroke="#000" stroke-width="1.1" stroke-linejoin="round"/></svg>';
  document.documentElement.append(p);
})();`;

class Cdp {
  id = 0;
  waiting = new Map();
  async connect(url) {
    this.ws = new WebSocket(url);
    await new Promise((ok, no) => (this.ws.addEventListener("open", ok, { once: true }), this.ws.addEventListener("error", no, { once: true })));
    this.ws.addEventListener("message", (e) => {
      const m = JSON.parse(e.data), w = this.waiting.get(m.id);
      if (m.method === "Runtime.exceptionThrown") console.error("page error:", m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      if (!w) return;
      this.waiting.delete(m.id);
      m.error ? w[1](new Error(m.error.message)) : w[0](m.result);
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((ok, no) => (this.waiting.set(id, [ok, no]), this.ws.send(JSON.stringify({ id, method, params }))));
  }
}

const port = await new Promise((ok) => {
  const s = net.createServer().listen(0, "127.0.0.1", () => {
    const p = s.address().port;
    s.close(() => ok(p));
  });
});
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "reel_"));
const chrome = spawn(CHROME, ["--headless=new", "--use-angle=metal", "--run-all-compositor-stages-before-draw", "--disable-checker-imaging", "--force-gpu-mem-available-mb=4096", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", `--force-device-scale-factor=${DPR}`, `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`, "about:blank"], { stdio: "ignore" });
const parts = fs.mkdtempSync(path.join(os.tmpdir(), "reel_parts_"));
let ff = null;
try {
  let ws = null;
  for (let i = 0; i < 100 && !ws; i++) {
    await sleep(100);
    ws = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).then((l) => l.find((t) => t.type === "page")?.webSocketDebuggerUrl).catch(() => null);
  }
  const cdp = new Cdp();
  await cdp.connect(ws);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  // The scale comes from the launch flag. Under an emulated scale, each capture sends the page a mouse move at the
  // unscaled position, which ends any hover.
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 0, mobile: false });
  await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: clock });

  const js = async (f, ...a) => {
    const r = await cdp.send("Runtime.evaluate", { expression: `(${f})(...${JSON.stringify(a)})`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };

  const dt = 1000 / FPS;
  let x = W * 0.62, y = H * 0.42, held = false, on = false, n = 0;
  const mouse = (type, extra = {}) => cdp.send("Input.dispatchMouseEvent", { type, x, y, ...(held ? { button: "left", buttons: 1 } : {}), ...extra });
  const frame = async () => {
    await js(`(x, y, dt) => { document.getElementById("__pointer").style.transform = "translate(" + (x - 1.5) + "px," + (y - 1.2) + "px)"; __tick(dt); }`, x, y, dt);
    if (!on) return;
    // a capture taken before the frame has rastered can miss whole panels
    await js(`() => __painted()`);
    const { data } = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 96 });
    const buf = Buffer.from(data, "base64");
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
    if (STILLS && n % FPS === 0) fs.writeFileSync(path.join(STILLS, `${String(n / FPS).padStart(3, "0")}.jpg`), buf);
    if (++n % (FPS * 2) === 0) console.log(`${n / FPS}s`);
  };
  const ease = (u) => u * u * u * (u * (u * 6 - 15) + 10);

  const encode = (args) => {
    const p = spawn("ffmpeg", ["-y", "-loglevel", "error", ...args], { stdio: ["pipe", "inherit", "inherit"] });
    p.done = new Promise((ok, no) => p.on("close", (c) => (c ? no(new Error("ffmpeg failed")) : ok())));
    return p;
  };
  const files = [];

  /** What a reel script drives. Times are seconds of video. */
  const stage = {
    W, H, js,
    get time() { return n / FPS; },
    async wait(s) { for (let i = 0; i < Math.round(s * FPS); i++) await frame(); },
    /** Records the frames that `play` runs, framed on the page box at (`x`, `y`) that is `w` wide, in the video's shape. */
    async shot(play, { x: cx = 0, y: cy = 0, w = W } = {}) {
      const file = path.join(parts, `${files.length}.mp4`), px = (v) => Math.round((v * DPR) / 2) * 2;
      files.push(file);
      ff = encode(["-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-", "-vf", `crop=${px(w)}:${px((w * H) / W)}:${px(cx)}:${px(cy)},scale=${SIZE}:-2:flags=lanczos:in_color_matrix=bt601:in_range=pc:out_color_matrix=bt709:out_range=tv,format=yuv420p`, "-c:v", "libx264", "-preset", "medium", "-crf", "15", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", file]);
      on = true;
      await play();
      on = false;
      ff.stdin.end();
      await ff.done;
    },
    /** Runs frames until `test`, a page function, returns true, and gives up after `max` seconds. */
    async until(test, max = 20) {
      for (let i = 0; i < max * FPS; i++) {
        if (await js(test)) return true;
        await frame();
      }
      return false;
    },
    /** Glides the pointer to `to`, a point or a function that returns one and is asked again on every frame. */
    async move(to, s, { bow = 0.06 } = {}) {
      const x0 = x, y0 = y, k = Math.round(s * FPS);
      for (let i = 1; i <= k; i++) {
        const [x1, y1] = typeof to === "function" ? await to() : to, u = ease(i / k), b = Math.sin(Math.PI * u) * bow;
        x = x0 + (x1 - x0) * u - (y1 - y0) * b;
        y = y0 + (y1 - y0) * u + (x1 - x0) * b;
        await mouse("mouseMoved");
        await frame();
      }
    },
    /** Moves the pointer along `path(u)` for `u` from 0 to 1. */
    async along(path, s, soften = ease) {
      const k = Math.round(s * FPS);
      for (let i = 1; i <= k; i++) {
        [x, y] = path(soften(i / k));
        await mouse("mouseMoved");
        await frame();
      }
    },
    /** Turns the wheel by `dy` in all over `s` seconds, following `soften`. With `ctrl` it is a pinch. */
    async wheel(dy, s, soften = ease, ctrl = true) {
      const k = Math.max(1, Math.round(s * FPS));
      for (let i = 1; i <= k; i++) {
        await mouse("mouseWheel", { deltaX: 0, deltaY: dy * (soften(i / k) - soften((i - 1) / k)), modifiers: ctrl ? 2 : 0 });
        await frame();
      }
    },
    /** Holds the button down, so that moves drag until `release`. */
    async press() {
      held = true;
      await mouse("mousePressed", { clickCount: 1 });
    },
    async release() {
      held = false;
      await mouse("mouseReleased", { button: "left", clickCount: 1 });
    },
    async click() {
      await stage.press();
      await stage.release();
    },
    /** Puts the pointer somewhere at once, for setting a scene before the recording starts. */
    async jump(px, py) {
      (x = px), (y = py);
      await mouse("mouseMoved");
    },
  };

  await cdp.send("Page.navigate", { url: URL_ });
  for (let i = 0; i < 400; i++) {
    await sleep(25);
    const ok = await js(`(dt, ready) => { if (!window.__tick) return false; __tick(dt); return document.readyState === "complete" && !!document.querySelector(ready); }`, dt, reel.ready).catch(() => false);
    if (ok && i > 120) break;
  }
  await js(`() => { ${pointer} }`);
  await reel.setup?.(stage);
  if (STILLS) fs.mkdirSync(STILLS, { recursive: true });
  await reel.play(stage);
  const list = path.join(parts, "list.txt");
  fs.writeFileSync(list, files.map((f) => `file '${f}'\n`).join(""));
  await encode(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", "-movflags", "+faststart", OUT]).done;
  console.log(`${OUT}  ${(n / FPS).toFixed(1)}s  ${SIZE}x${Math.round((SIZE * H) / W)}  ${(fs.statSync(OUT).size / 1e6).toFixed(1)} MB`);
} finally {
  const gone = new Promise((r) => chrome.on("exit", r));
  chrome.kill();
  await Promise.race([gone, sleep(3000)]);
  fs.rmSync(parts, { recursive: true, force: true });
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
