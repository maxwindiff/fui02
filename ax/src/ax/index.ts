import "./ax.css";
import "./linked.css";
import { AxScreen, AxPanel, AxRule, AxTabs } from "./frame";
import { AxStat, AxKv, AxTag, AxPip, AxCode, AxClock } from "./type";
import { AxSeg, AxBullet, AxMatrix } from "./meters";
import { AxTable } from "./table";
import { AxLine, AxTrack, AxBars, AxHeat, AxScatter, AxStrip, AxField } from "./plots";
import { AxButton, AxToggle, AxSegment, AxSlider, AxRange, AxSearch } from "./controls";
import { AxLog } from "./log";
import { AxTiles, AxRing, AxRings, AxDump, AxTimeline } from "./dense";
import { AxTerrain, AxGlobe, AxSchematic, AxNetwork } from "./space";
import { installTips } from "./tip";
import { AxIssues } from "./issues";
import { AxLinks } from "./links";
import { AxSplit } from "./split";

export * from "./core";
export * from "./frame";
export * from "./type";
export * from "./meters";
export * from "./table";
export * from "./plots";
export * from "./controls";
export * from "./log";
export * from "./dense";
export * from "./space";
export { setNum, tail, decode, countTo, settle, syncAlert, watchAlerts } from "./motion";
export { morph, unfold, assemble, endAssembly, swap, Zoom, Orbit, Collage, offerLayouts, layoutsIn, type Slot, type Place, type Layouts } from "./layout";
export { installTips };
export * from "./hub";
export * from "./card";
export * from "./issues";
export * from "./links";
export * from "./split";
export * from "./scale";
export { mountDevPanel } from "./dev";

const TAGS: [string, CustomElementConstructor][] = [
  ["ax-screen", AxScreen],
  ["ax-panel", AxPanel],
  ["ax-rule", AxRule],
  ["ax-tabs", AxTabs],
  ["ax-stat", AxStat],
  ["ax-kv", AxKv],
  ["ax-tag", AxTag],
  ["ax-pip", AxPip],
  ["ax-code", AxCode],
  ["ax-clock", AxClock],
  ["ax-seg", AxSeg],
  ["ax-bullet", AxBullet],
  ["ax-matrix", AxMatrix],
  ["ax-table", AxTable],
  ["ax-line", AxLine],
  ["ax-track", AxTrack],
  ["ax-bars", AxBars],
  ["ax-heat", AxHeat],
  ["ax-scatter", AxScatter],
  ["ax-strip", AxStrip],
  ["ax-field", AxField],
  ["ax-button", AxButton],
  ["ax-toggle", AxToggle],
  ["ax-segment", AxSegment],
  ["ax-slider", AxSlider],
  ["ax-range", AxRange],
  ["ax-search", AxSearch],
  ["ax-log", AxLog],
  ["ax-tiles", AxTiles],
  ["ax-ring", AxRing],
  ["ax-rings", AxRings],
  ["ax-dump", AxDump],
  ["ax-timeline", AxTimeline],
  ["ax-terrain", AxTerrain],
  ["ax-globe", AxGlobe],
  ["ax-schematic", AxSchematic],
  ["ax-network", AxNetwork],
  ["ax-issues", AxIssues],
  ["ax-links", AxLinks],
  ["ax-split", AxSplit],
];

/** Registers every AX element under its `ax-*` tag and installs tooltips. */
export function defineAll() {
  define(...TAGS.map(([name]) => name));
}

/** Registers the named elements only, for a page that uses a few of them. Tooltips are installed either way. */
export function define(...names: string[]) {
  for (const [name, ctor] of TAGS) if (names.includes(name) && !customElements.get(name)) customElements.define(name, ctor);
  installTips();
}

export { TAGS };

declare global {
  interface HTMLElementTagNameMap {
    "ax-screen": AxScreen;
    "ax-panel": AxPanel;
    "ax-rule": AxRule;
    "ax-tabs": AxTabs;
    "ax-stat": AxStat;
    "ax-kv": AxKv;
    "ax-tag": AxTag;
    "ax-pip": AxPip;
    "ax-code": AxCode;
    "ax-clock": AxClock;
    "ax-seg": AxSeg;
    "ax-bullet": AxBullet;
    "ax-matrix": AxMatrix;
    "ax-table": AxTable;
    "ax-line": AxLine;
    "ax-track": AxTrack;
    "ax-bars": AxBars;
    "ax-heat": AxHeat;
    "ax-scatter": AxScatter;
    "ax-strip": AxStrip;
    "ax-field": AxField;
    "ax-button": AxButton;
    "ax-toggle": AxToggle;
    "ax-segment": AxSegment;
    "ax-slider": AxSlider;
    "ax-range": AxRange;
    "ax-search": AxSearch;
    "ax-log": AxLog;
    "ax-tiles": AxTiles;
    "ax-ring": AxRing;
    "ax-rings": AxRings;
    "ax-dump": AxDump;
    "ax-timeline": AxTimeline;
    "ax-terrain": AxTerrain;
    "ax-globe": AxGlobe;
    "ax-schematic": AxSchematic;
    "ax-network": AxNetwork;
    "ax-issues": AxIssues;
    "ax-links": AxLinks;
    "ax-split": AxSplit;
  }
}
