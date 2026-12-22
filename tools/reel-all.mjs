#!/usr/bin/env node
/**
 * reel-all.mjs — records the AX views and joins them into `reels/reel.mp4`.
 *
 * With view names, only those views are recorded again, and the join takes the last cut of the others from
 * `reels/cuts/`. The dev server is started for the run when none answers.
 *
 *   node tools/reel-all.mjs [train perf interp binary sim]
 */
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ORDER = ["train", "perf", "interp", "binary", "sim"], AT_ONCE = 3, URL_ = "http://localhost:5299/";
const root = path.resolve(import.meta.dirname, ".."), cuts = path.join(root, "reels/cuts"), out = path.join(root, "reels/reel.mp4");
const cut = (v) => path.join(cuts, `${v}.mp4`);
const asked = process.argv.slice(2), odd = asked.filter((v) => !ORDER.includes(v));
if (odd.length) {
  console.error(`Unknown view: ${odd.join(", ")}. Views: ${ORDER.join(", ")}`);
  process.exit(1);
}
fs.mkdirSync(cuts, { recursive: true });
const todo = ORDER.filter((v) => !asked.length || asked.includes(v) || !fs.existsSync(cut(v)));

const up = () => fetch(URL_).then((r) => r.ok, () => false);
let server = null;
if (!(await up())) {
  server = spawn("npx", ["vite", "--port", "5299", "--strictPort"], { cwd: path.join(root, "ax"), stdio: "ignore", detached: true });
  let gone = false;
  server.on("exit", () => (gone = true));
  while (!gone && !(await up())) await new Promise((r) => setTimeout(r, 500));
  if (gone) {
    console.error("The dev server did not start. Try `npm run dev -- --port 5299` in ax/.");
    process.exit(1);
  }
}

const record = (v) => new Promise((ok, no) => {
  // a take that fails leaves the last good cut in place
  const tmp = path.join(cuts, `${v}.new.mp4`);
  const p = spawn("node", [path.join(root, "tools/reel.mjs"), path.join(root, `tools/reels/${v}.mjs`), "--scale", "2", "--size", "2560", "--out", tmp], { stdio: ["ignore", "ignore", "inherit"] });
  p.on("close", (c) => {
    if (c) return no(new Error(`${v} failed`));
    fs.renameSync(tmp, cut(v));
    console.log(`${v} recorded`);
    ok();
  });
});

try {
  const queue = [...todo];
  const runs = await Promise.allSettled(Array.from({ length: AT_ONCE }, async () => {
    while (queue.length) await record(queue.shift());
  }));
  const bad = runs.find((r) => r.status === "rejected");
  if (bad) throw bad.reason;
  const list = path.join(cuts, "list.txt");
  fs.writeFileSync(list, ORDER.map((v) => `file '${cut(v)}'\n`).join(""));
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", "-movflags", "+faststart", out]);
  fs.rmSync(list);
  const s = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out]));
  console.log(`${out}  ${s.toFixed(1)}s`);
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  if (server) process.kill(-server.pid);
}
