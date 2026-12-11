import "./vx.css";
import { VxScreen } from "./screen";
import { VxPlate, VxBracket, VxHazard, VxTag, VxRuler, VxCallout } from "./frame";
import { VxStamp, VxReadout, VxKv, VxBadge, VxPip, VxLog } from "./type";
import { VxButton, VxToggle, VxSlider, VxSegment } from "./controls";
import { VxBar, VxArc, VxPips } from "./meters";
import { VxScope, VxSpectrum, VxRibbon } from "./signals";
import { VxWire, VxRadar, VxHexnet } from "./instruments";
import { installTips } from "./tip";
import { VxLinks } from "./links";
import { VxTrend } from "./trend";
import { VxAnnunciator, VxAlarmList } from "./alarms";

export * from "./core";
export * from "./hub";
export type { Pen, Mark } from "./trend";
export type { Point } from "./alarms";
export { VxTrend, VxAnnunciator, VxAlarmList, VxLinks };
export { installTips };
export { VxSlider, VxToggle, VxSegment, VxButton, VxReadout, VxKv, VxWire, VxRadar, VxArc, VxBar, VxLog, VxPlate, VxStamp };

const REGISTRY: Record<string, CustomElementConstructor> = {
  "vx-screen": VxScreen,
  "vx-plate": VxPlate,
  "vx-bracket": VxBracket,
  "vx-hazard": VxHazard,
  "vx-tag": VxTag,
  "vx-ruler": VxRuler,
  "vx-callout": VxCallout,
  "vx-stamp": VxStamp,
  "vx-readout": VxReadout,
  "vx-kv": VxKv,
  "vx-badge": VxBadge,
  "vx-pip": VxPip,
  "vx-log": VxLog,
  "vx-button": VxButton,
  "vx-toggle": VxToggle,
  "vx-slider": VxSlider,
  "vx-segment": VxSegment,
  "vx-bar": VxBar,
  "vx-arc": VxArc,
  "vx-pips": VxPips,
  "vx-scope": VxScope,
  "vx-spectrum": VxSpectrum,
  "vx-ribbon": VxRibbon,
  "vx-wire": VxWire,
  "vx-radar": VxRadar,
  "vx-hexnet": VxHexnet,
  "vx-links": VxLinks,
  "vx-trend": VxTrend,
  "vx-annunciator": VxAnnunciator,
  "vx-alarm-list": VxAlarmList,
};

export function defineAll() {
  for (const [tag, ctor] of Object.entries(REGISTRY)) {
    if (!customElements.get(tag)) customElements.define(tag, ctor);
  }
  installTips();
}
