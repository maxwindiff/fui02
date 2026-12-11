import type { Sev } from "../../vx";
import type { Plant } from "./model";

export interface PointDef {
  id: string;
  label: string;
  text: string;
  ref: string;
  sev: Sev;
  /** Whether the condition holds; `was` is whether it held on the last check, for hysteresis. */
  on: (p: Plant, was: boolean) => boolean;
}

const st = (p: Plant, id: string) => p.stacks.find((s) => s.id === id)!;
const hys = (v: number, hi: number, band: number, was: boolean) => (was ? v > hi - band : v > hi);

export const POINTS: PointDef[] = [
  { id: "GRID-FREQ", label: "Grid freq", text: "GRID FREQUENCY DEV", ref: "eq:TR-200", sev: 2, on: (p) => Math.abs(p.grid - 50) > 0.2 },
  { id: "RC-RIPPLE", label: "Rect ripple", text: "RECTIFIER RIPPLE HI", ref: "eq:RC-200", sev: 1, on: () => false },
  { id: "EL-TRIP", label: "Stack trip", text: "STACK TRIPPED ON INTERLOCK", ref: "eq:EL-203", sev: 3, on: (p) => p.stacks.some((s) => s.tripped) },
  ...["EL-201", "EL-202", "EL-203", "EL-204"].map((id): PointDef => ({
    id: `${id}-T`, label: `${id.slice(3)} temp`, text: `${id} STACK TEMP HI`, ref: `eq:${id}`, sev: 1,
    on: (p, was) => hys(st(p, id).T, 84, 1.5, was),
  })),
  { id: "EL-203-DV", label: "Cell ΔV", text: "EL-203 CELL VOLTAGE SPREAD", ref: "eq:EL-203", sev: 1, on: (p, was) => hys(st(p, "EL-203").dv, 24, 3, was) },
  { id: "HTO-HI", label: "H2 in O2 H", text: "H2 IN O2 HIGH", ref: "eq:EL-203", sev: 2, on: (p, was) => p.stacks.some((s) => hys(s.hto, 1.6, 0.2, was)) },
  { id: "HTO-HH", label: "H2 in O2 HH", text: "H2 IN O2 HIGH-HIGH", ref: "eq:EL-203", sev: 3, on: (p, was) => p.stacks.some((s) => hys(s.hto, 2.0, 0.3, was)) },
  { id: "LYE-FLOW", label: "Lye flow", text: "LYE CIRCULATION LOW", ref: "eq:P-212A", sev: 2, on: (p, was) => (was ? p.lyeFlow < 115 : p.lyeFlow < 105) },
  { id: "SEP-LVL", label: "Sep level", text: "SEPARATOR LEVEL DEV", ref: "eq:V-210", sev: 1, on: (p) => Math.abs(p.sepLvl - 52) > 9 },
  { id: "P-301A-TRIP", label: "CWP A", text: "P-301A MOTOR TRIP", ref: "eq:P-301A", sev: 2, on: (p) => p.cwA.tripped },
  { id: "P-301B-TRIP", label: "CWP B", text: "P-301B MOTOR TRIP", ref: "eq:P-301B", sev: 2, on: (p) => p.cwB.tripped },
  { id: "CW-FLOW", label: "CW flow", text: "COOLING WATER FLOW LOW", ref: "eq:E-213", sev: 2, on: (p, was) => (was ? p.cwFlow < 700 : p.cwFlow < 600) },
  { id: "CW-TEMP", label: "CW return", text: "CW RETURN TEMP HI", ref: "eq:CT-301", sev: 1, on: (p, was) => hys(p.cwOut, 41, 1, was) },
  { id: "LYE-TEMP", label: "Lye temp", text: "LYE SUPPLY TEMP HI", ref: "eq:E-213", sev: 1, on: (p, was) => hys(p.lyeT, 66, 1, was) },
  { id: "DRY-DP", label: "Dryer ΔP", text: "DRYER DIFF PRESSURE HI", ref: "eq:D-220", sev: 1, on: (p, was) => hys(p.dryDp, 0.39, 0.01, was) },
  { id: "K-TDIS", label: "Comp T", text: "K-230 DISCHARGE TEMP HI", ref: "eq:K-230", sev: 2, on: (p, was) => hys(p.comp.Tdis, 150, 2, was) },
  { id: "K-SURGE", label: "Surge", text: "K-230 SURGE MARGIN LOW", ref: "eq:K-230", sev: 2, on: () => false },
  { id: "TKA-PH", label: "TK-A press", text: "TK-240A PRESSURE HI", ref: "eq:TK-240A", sev: 1, on: (p, was) => hys(p.tanks[0].P, 330, 4, was) },
  { id: "TKB-PH", label: "TK-B press", text: "TK-240B PRESSURE HI", ref: "eq:TK-240B", sev: 1, on: (p, was) => hys(p.tanks[1].P, 330, 4, was) },
  { id: "EXP-LO", label: "Export", text: "EXPORT SUPPLY PRESSURE LOW", ref: "eq:TK-240B", sev: 2, on: (p) => Math.max(p.tanks[0].P, p.tanks[1].P) < 60 },
  { id: "GAS-DET", label: "Gas detect", text: "H2 GAS DETECTOR 20% LEL", ref: "eq:EL-203", sev: 3, on: () => false },
];
