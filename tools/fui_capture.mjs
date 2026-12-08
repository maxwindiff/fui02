#!/usr/bin/env node
/**
 * fui_capture.mjs — Zero-dependency headless Chrome CDP visual capture tool.
 *
 * Captures a live FUI HTML page or URL into:
 *   - settled.png           Full-resolution frame after boot settles
 *   - boot-sheet.png        Timestamped contact sheet of initial boot/mount choreography
 *   - idle-sheet.png        Timestamped contact sheet across idle time (checks ambient life)
 *   - interaction-sheet.png (optional, if --interact <selector> is passed)
 *   - report.md             Console errors, uncaught exceptions, viewport overflow diagnostics
 */

import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "google-chrome",
  "chromium",
].filter(Boolean);

function findChrome() {
  for (const c of CHROME_CANDIDATES) {
    if (c.startsWith("/") && fs.existsSync(c)) return c;
  }
  return CHROME_CANDIDATES[CHROME_CANDIDATES.length - 1];
}

function parseArgs(argv) {
  const opts = {
    url: null,
    out: ".fui-capture",
    width: 1440,
    height: 900,
    bootMs: [80, 260, 520, 880, 1300, 1900],
    settleMs: 2200,
    idleFrames: 6,
    idleStepMs: 500,
    interact: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--url") opts.url = argv[++i];
    else if (a === "--out") opts.out = argv[++i];
    else if (a === "--width") opts.width = Number(argv[++i]);
    else if (a === "--height") opts.height = Number(argv[++i]);
    else if (a === "--settle-ms") opts.settleMs = Number(argv[++i]);
    else if (a === "--idle-frames") opts.idleFrames = Number(argv[++i]);
    else if (a === "--idle-step-ms") opts.idleStepMs = Number(argv[++i]);
    else if (a === "--interact") opts.interact = argv[++i];
    else if (a === "--boot-ms") {
      opts.bootMs = argv[++i].split(",").map((x) => Number(x.trim()));
    } else if (!a.startsWith("--") && !opts.url) {
      opts.url = a;
    }
  }
  if (!opts.url) {
    console.error("Usage: fui_capture.mjs <url-or-html-file> [--out dir] [--width 1440] [--height 900] [--interact selector]");
    process.exit(1);
  }
  if (!/^https?:\/\//i.test(opts.url) && !/^file:\/\//i.test(opts.url)) {
    const abs = path.resolve(opts.url);
    if (!fs.existsSync(abs)) {
      console.error(`File not found: ${abs}`);
      process.exit(1);
    }
    opts.url = pathToFileURL(abs).href;
  }
  return opts;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForDevTools(port, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch {
      // retry
    }
    await sleep(100);
  }
  throw new Error("Timed out waiting for headless Chrome DevTools endpoint.");
}

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data.toString());
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }

  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
}

async function screenshotPng(cdp, outFile) {
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(outFile, Buffer.from(data, "base64"));
}

function findFontArgs() {
  const candidates = [
    "/System/Library/Fonts/Menlo.ttc",
    "/System/Library/Fonts/Monaco.ttf",
    "/System/Library/Fonts/Helvetica.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
  ];
  for (const f of candidates) {
    if (fs.existsSync(f)) return ["-font", f];
  }
  return [];
}

function makeContactSheet(frames, outPng, tileWidth = 480) {
  const cols = Math.min(3, frames.length);
  const rows = Math.ceil(frames.length / cols);
  const args = [
    "montage",
    ...findFontArgs(),
    "-background",
    "#0b0d12",
    "-fill",
    "#d8e4f0",
    "-pointsize",
    "16",
    "-tile",
    `${cols}x${rows}`,
    "-geometry",
    `${tileWidth}x+6+6`,
  ];
  for (const { file, label } of frames) {
    args.push("-label", label, file);
  }
  args.push(outPng);
  execFileSync("magick", args, { stdio: "pipe" });
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const outDir = path.resolve(opts.out);
  fs.mkdirSync(outDir, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fui_cap_"));
  const userDataDir = path.join(tmpDir, "chrome-profile");

  const port = await getFreePort();
  const chromePath = findChrome();
  const chrome = spawn(
    chromePath,
    [
      "--headless=new",
      "--disable-gpu-sandbox",
      "--no-first-run",
      "--no-default-browser-check",
      "--hide-scrollbars",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      `--window-size=${opts.width},${opts.height}`,
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  let cdp;
  try {
    const wsUrl = await waitForDevTools(port);
    cdp = new CDPClient(wsUrl);
    await cdp.connect();

    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Log.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: opts.width,
      height: opts.height,
      deviceScaleFactor: 1,
      mobile: false,
    });

    // Navigate and capture boot frames at target timestamps
    const t0 = Date.now();
    await cdp.send("Page.navigate", { url: opts.url });

    const bootFrames = [];
    for (let i = 0; i < opts.bootMs.length; i++) {
      const target = opts.bootMs[i];
      const wait = target - (Date.now() - t0);
      if (wait > 0) await sleep(wait);
      const elapsed = Date.now() - t0;
      const fpath = path.join(tmpDir, `boot_${i}.png`);
      await screenshotPng(cdp, fpath);
      bootFrames.push({ file: fpath, label: `boot t=${elapsed}ms` });
    }

    // Settled full-res screenshot
    const remainSettle = opts.settleMs - (Date.now() - t0);
    if (remainSettle > 0) await sleep(remainSettle);
    const settledPath = path.join(outDir, "settled.png");
    await screenshotPng(cdp, settledPath);

    // Idle sequence (checks ambient life: pulsing, sweeps, counters, jitter)
    const idleFrames = [];
    const idleStart = Date.now();
    for (let i = 0; i < opts.idleFrames; i++) {
      if (i > 0) await sleep(opts.idleStepMs);
      const rel = ((Date.now() - idleStart) / 1000).toFixed(2);
      const fpath = path.join(tmpDir, `idle_${i}.png`);
      await screenshotPng(cdp, fpath);
      idleFrames.push({ file: fpath, label: `idle +${rel}s` });
    }

    // Optional interaction capture (hover + click)
    let interactionSheet = null;
    if (opts.interact) {
      const boxEval = await cdp.send("Runtime.evaluate", {
        expression: `(() => {
          const el = document.querySelector(${JSON.stringify(opts.interact)});
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        })()`,
        returnByValue: true,
      });
      const pt = boxEval?.result?.value;
      if (pt) {
        const interFrames = [];
        const f0 = path.join(tmpDir, "int_0.png");
        await screenshotPng(cdp, f0);
        interFrames.push({ file: f0, label: "before" });

        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: pt.x, y: pt.y });
        await sleep(220);
        const f1 = path.join(tmpDir, "int_1.png");
        await screenshotPng(cdp, f1);
        interFrames.push({ file: f1, label: "hover +220ms" });

        await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: pt.x, y: pt.y, button: "left", clickCount: 1 });
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: pt.x, y: pt.y, button: "left", clickCount: 1 });
        await sleep(180);
        const f2 = path.join(tmpDir, "int_2.png");
        await screenshotPng(cdp, f2);
        interFrames.push({ file: f2, label: "click +180ms" });

        await sleep(350);
        const f3 = path.join(tmpDir, "int_3.png");
        await screenshotPng(cdp, f3);
        interFrames.push({ file: f3, label: "click +530ms" });

        interactionSheet = path.join(outDir, "interaction-sheet.png");
        makeContactSheet(interFrames, interactionSheet);
      }
    }

    // Simple DOM sanity diagnostics (no visual heuristics—pure runtime facts)
    const diagEval = await cdp.send("Runtime.evaluate", {
      expression: `(() => ({
        title: document.title,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        svgCount: document.querySelectorAll('svg').length,
        canvasCount: document.querySelectorAll('canvas').length,
      }))()`,
      returnByValue: true,
    });
    const diag = diagEval?.result?.value || {};

    const bootSheet = path.join(outDir, "boot-sheet.png");
    const idleSheet = path.join(outDir, "idle-sheet.png");
    makeContactSheet(bootFrames, bootSheet);
    makeContactSheet(idleFrames, idleSheet);

    const errors = cdp.events
      .filter((e) => e.method === "Runtime.exceptionThrown" || (e.method === "Runtime.consoleAPICalled" && e.params?.type === "error"))
      .map((e) => {
        if (e.method === "Runtime.exceptionThrown") {
          return e.params?.exceptionDetails?.exception?.description || e.params?.exceptionDetails?.text || "Uncaught exception";
        }
        return (e.params?.args || []).map((a) => a.value ?? a.description).join(" ");
      });

    const reportLines = [
      `# FUI Capture Report`,
      `- **URL:** \`${opts.url}\``,
      `- **Viewport:** ${opts.width}×${opts.height}`,
      `- **Document scroll size:** ${diag.scrollWidth}×${diag.scrollHeight} (overflow: ${diag.scrollWidth > diag.innerWidth || diag.scrollHeight > diag.innerHeight ? "YES" : "none"})`,
      `- **Graphics nodes:** ${diag.svgCount} SVG, ${diag.canvasCount} Canvas`,
      `- **Console / runtime errors:** ${errors.length}`,
      ...(errors.length ? errors.map((e) => `  - \`${e}\``) : []),
      `- **Artifacts:**`,
      `  - \`${settledPath}\``,
      `  - \`${bootSheet}\``,
      `  - \`${idleSheet}\``,
      ...(interactionSheet ? [`  - \`${interactionSheet}\``] : []),
    ];
    const reportPath = path.join(outDir, "report.md");
    fs.writeFileSync(reportPath, reportLines.join("\n") + "\n", "utf-8");
    console.log(reportLines.join("\n"));
  } finally {
    cdp?.close();
    chrome.kill("SIGKILL");
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("capture error:", err.message || err);
  process.exit(1);
});
