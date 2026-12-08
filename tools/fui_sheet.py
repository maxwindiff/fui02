#!/usr/bin/env python3
"""
fui_sheet.py — Pure media plumbing for FUI reference inspection.

Turns videos/GIFs into timestamped contact sheets and image folders into labeled
overview + motion contact sheets so any VLM or subagent can inspect them cheaply.
Zero prompts, zero LLM calls.
"""

from __future__ import annotations

import argparse
import math
import os
import subprocess
import sys
import tempfile
from pathlib import Path

STATIC_EXTS = {".jpg", ".jpeg", ".png", ".webp"}
MOTION_EXTS = {".gif", ".mov", ".mp4", ".webm", ".mkv"}

FONT_CANDIDATES = [
    "/System/Library/Fonts/Menlo.ttc",
    "/System/Library/Fonts/Monaco.ttf",
    "/System/Library/Fonts/Helvetica.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf",
]


def find_font_args() -> list[str]:
    for f in FONT_CANDIDATES:
        if os.path.exists(f):
            return ["-font", f]
    return []


def run_cmd(cmd: list[str]) -> subprocess.CompletedProcess[str]:
    proc = subprocess.run(cmd, text=True, capture_output=True)
    if proc.returncode != 0:
        raise RuntimeError(f"Command failed: {' '.join(cmd[:6])}...\n{proc.stderr.strip()}")
    return proc


def probe_duration(clip: Path) -> float:
    proc = run_cmd(
        [
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=duration:format=duration",
            "-of",
            "default=noprint_wrappers=1",
            str(clip),
        ]
    )
    for line in proc.stdout.splitlines():
        if line.startswith("duration="):
            val = line.split("=", 1)[1].strip()
            if val not in ("", "N/A"):
                try:
                    return float(val)
                except ValueError:
                    pass
    return 0.0


def build_motion_sheet(
    clip: Path,
    out_png: Path,
    num_frames: int = 9,
    start: float | None = None,
    end: float | None = None,
    tile_width: int = 480,
) -> Path:
    duration = probe_duration(clip)
    t_start = start if start is not None else 0.0
    t_end = end if end is not None else duration
    out_png.parent.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="fui_frames_") as tmp:
        tmp_dir = Path(tmp)
        frames: list[tuple[Path, str]] = []

        if t_end > t_start and num_frames > 1:
            step = (t_end - t_start) / num_frames
            for idx in range(num_frames):
                ts = t_start + idx * step
                fp = tmp_dir / f"f_{idx:03d}.png"
                run_cmd(
                    [
                        "ffmpeg",
                        "-y",
                        "-loglevel",
                        "error",
                        "-ss",
                        f"{ts:.3f}",
                        "-i",
                        str(clip),
                        "-frames:v",
                        "1",
                        "-vf",
                        f"scale='min({tile_width},iw)':-2",
                        str(fp),
                    ]
                )
                if fp.exists():
                    frames.append((fp, f"#{idx + 1}  t={ts:.2f}s"))
        else:
            run_cmd(
                [
                    "ffmpeg",
                    "-y",
                    "-loglevel",
                    "error",
                    "-i",
                    str(clip),
                    "-vf",
                    f"scale='min({tile_width},iw)':-2",
                    str(tmp_dir / "raw_%04d.png"),
                ]
            )
            extracted = sorted(tmp_dir.glob("raw_*.png"))
            if not extracted:
                raise RuntimeError(f"No frames extracted from {clip}")
            if len(extracted) > num_frames:
                idxs = [round(i * (len(extracted) - 1) / (num_frames - 1)) for i in range(num_frames)]
                extracted = [extracted[i] for i in idxs]
            frames = [(p, f"frame {i + 1}/{len(extracted)}") for i, p in enumerate(extracted)]

        cols = math.ceil(math.sqrt(len(frames)))
        rows = math.ceil(len(frames) / cols)
        cmd = [
            "magick",
            "montage",
            *find_font_args(),
            "-background",
            "#0b0d12",
            "-fill",
            "#d8e4f0",
            "-pointsize",
            "16",
            "-tile",
            f"{cols}x{rows}",
            "-geometry",
            f"{tile_width}x+6+6",
        ]
        for fp, label in frames:
            cmd.extend(["-label", label, str(fp)])
        cmd.append(str(out_png))
        run_cmd(cmd)

    return out_png


def build_overview_sheet(images: list[Path], out_png: Path, tile_width: int = 380) -> Path:
    out_png.parent.mkdir(parents=True, exist_ok=True)
    cols = min(4, max(2, math.ceil(math.sqrt(len(images)))))
    rows = math.ceil(len(images) / cols)
    cmd = [
        "magick",
        "montage",
        *find_font_args(),
        "-background",
        "#0b0d12",
        "-fill",
        "#d8e4f0",
        "-pointsize",
        "14",
        "-tile",
        f"{cols}x{rows}",
        "-geometry",
        f"{tile_width}x{tile_width}>+6+6",
    ]
    for idx, img in enumerate(images, start=1):
        short = img.name if len(img.name) <= 26 else img.name[:23] + "..."
        cmd.extend(["-label", f"[{idx}] {short}", str(img)])
    cmd.append(str(out_png))
    run_cmd(cmd)
    return out_png


def main() -> None:
    parser = argparse.ArgumentParser(description="Build labeled contact sheets from clips or image folders.")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_m = sub.add_parser("motion", help="Slice a GIF/video into one timestamped contact sheet PNG.")
    p_m.add_argument("clip", help="Path to GIF, MOV, MP4, or WebM.")
    p_m.add_argument("-o", "--out", required=True, help="Output PNG path.")
    p_m.add_argument("--frames", type=int, default=9, help="Number of frames (default: 9).")
    p_m.add_argument("--start", type=float, help="Optional start timestamp in seconds.")
    p_m.add_argument("--end", type=float, help="Optional end timestamp in seconds.")
    p_m.add_argument("--tile-width", type=int, default=480, help="Frame tile width in px (default: 480).")

    p_f = sub.add_parser("folder", help="Build overview + motion contact sheets for a reference folder.")
    p_f.add_argument("dir", help="Reference folder path.")
    p_f.add_argument("-o", "--out-dir", required=True, help="Output directory for generated sheet PNGs.")
    p_f.add_argument("--frames", type=int, default=9, help="Frames per motion clip sheet (default: 9).")
    p_f.add_argument("--tile-width", type=int, default=380, help="Overview tile width in px (default: 380).")

    args = parser.parse_args()
    try:
        if args.cmd == "motion":
            clip = Path(args.clip).resolve()
            out = Path(args.out).resolve()
            build_motion_sheet(clip, out, args.frames, args.start, args.end, args.tile_width)
            print(f"motion_sheet: {out}")
            return

        folder = Path(args.dir).resolve()
        out_dir = Path(args.out_dir).resolve()
        out_dir.mkdir(parents=True, exist_ok=True)
        files = sorted(p for p in folder.iterdir() if p.is_file() and not p.name.startswith("."))
        statics = [p for p in files if p.suffix.lower() in STATIC_EXTS]
        clips = [p for p in files if p.suffix.lower() in MOTION_EXTS]

        print(f"# Sheets for `{folder.name}` ({len(statics)} static, {len(clips)} motion)")
        if statics:
            ov = build_overview_sheet(statics, out_dir / "overview.png", tile_width=args.tile_width)
            print(f"- overview: `{ov}`")
            print("- static_index:")
            for i, p in enumerate(statics, start=1):
                print(f"  - [{i}] `{p}`")
        for clip in clips:
            ms = build_motion_sheet(clip, out_dir / f"motion_{clip.stem}.png", num_frames=args.frames)
            print(f"- motion ({clip.name}): `{ms}`")
    except Exception as exc:
        print(f"error: {exc}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
