// Measures main-thread load per AX tab in headless Chrome, with live data off and on.
// usage: node tools/ax_load.mjs [tab ...]   env: BASE (default http://localhost:5299/), SECS (default 5), W, H
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CH = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = process.env.BASE || "http://localhost:5299/";
const SECS = Number(process.env.SECS || 5);
const W = Number(process.env.W || 1440), H = Number(process.env.H || 900);
const TABS = process.argv.slice(2).length ? process.argv.slice(2) : ["train", "perf", "interp", "re", "sim", "demo1", "demo2", "demo3", "demo4"];
const port = 9700 + Math.floor(Math.random() * 200);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ax-load-"));
const chrome = spawn(CH, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, `--window-size=${W},${H}`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const quit = (code) => {
  chrome.kill();
  setTimeout(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    process.exit(code);
  }, 300);
};
process.on("SIGINT", () => quit(130));

let ws;
for (let i = 0; i < 100 && !ws; i++) {
  try {
    const pg = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page");
    ws = pg?.webSocketDebuggerUrl;
  } catch {}
  if (!ws) await sleep(100);
}
const sock = new WebSocket(ws);
await new Promise((r) => (sock.onopen = r));
let id = 0;
const pend = new Map();
sock.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) pend.get(m.id)(m), pend.delete(m.id);
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); sock.send(JSON.stringify({ id: i, method, params })); });
const go = async (hash, wait) => {
  await send("Page.navigate", { url: "about:blank" });
  await sleep(100);
  await send("Page.navigate", { url: BASE + hash });
  await sleep(wait);
};
const metrics = async () => Object.fromEntries((await send("Performance.getMetrics")).result.metrics.map((m) => [m.name, m.value]));

await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
await send("Performance.enable");
for (const live of [false, true]) {
  await go("#" + TABS[0], 1500);
  await send("Runtime.evaluate", { expression: `(()=>{const s=JSON.parse(localStorage.getItem('ax.settings.v1') ?? '{}');s.palette='p1';s.live=${live};localStorage.setItem('ax.settings.v1',JSON.stringify(s))})()` });
  for (const tab of TABS) {
    await go("#" + tab, 4000);
    const a = await metrics();
    await sleep(SECS * 1000);
    const b = await metrics();
    const pct = (k) => (((b[k] - a[k]) / SECS) * 100).toFixed(1).padStart(5);
    console.log(`live ${live ? "on " : "off"}  ${tab.padEnd(7)} task ${pct("TaskDuration")}%  script ${pct("ScriptDuration")}%  layouts ${b.LayoutCount - a.LayoutCount}  styles ${b.RecalcStyleCount - a.RecalcStyleCount}`);
  }
}
quit(0);
