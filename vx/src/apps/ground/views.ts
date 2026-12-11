import { VxCanvas, hub, rgba, toneColor, pad, type Theme } from "../../vx";
import { D2R, MASK, SPEEDUP, SATS, look, type Station, type Pass } from "./model";

/** The terrain horizon around the station, as elevation in radians by azimuth. */
const terrain = (az: number) => MASK + (1.2 + 1.4 * Math.sin(az * 3 + 0.8) + 0.9 * Math.sin(az * 7 + 2.1) + 0.6 * Math.sin(az * 13)) * D2R;

/**
 * The sky from the antenna: zenith at the centre and the horizon at the rim. It shows the terrain mask, the keyhole
 * the antenna cannot track through, the current pass and the next one, and where the antenna points.
 */
export class GsSky extends VxCanvas {
  st: Station | null = null;

  protected draw(k: number, _dt: number, th: Theme) {
    const st = this.st;
    if (!st) return;
    const { g, b, w, h } = this;
    const cx = w / 2, cy = h / 2 + 4, Rr = Math.min(w, h) / 2 - 18;
    const xy = (az: number, el: number): [number, number] => {
      const r = ((Math.PI / 2 - el) / (Math.PI / 2)) * Rr;
      return [cx + Math.sin(az) * r, cy - Math.cos(az) * r];
    };
    this.layer(g, "grid", `${w}:${h}`, (lg) => {
      lg.lineWidth = 1;
      for (const el of [0, 30, 60]) {
        lg.strokeStyle = rgba(th.ink, el ? 0.2 : 0.55);
        lg.beginPath();
        lg.arc(cx, cy, ((90 - el) / 90) * Rr, 0, Math.PI * 2);
        lg.stroke();
        if (el) this.text(lg, `${el}°`, cx + 3, cy - ((90 - el) / 90) * Rr - 5, th.ink, 7.5, "left", 0.45);
      }
      lg.strokeStyle = rgba(th.ink, 0.5);
      lg.beginPath();
      for (let a = 0; a < 360; a += 5) {
        const t = a * D2R, l = a % 30 === 0 ? 6 : 3;
        lg.moveTo(cx + Math.sin(t) * Rr, cy - Math.cos(t) * Rr);
        lg.lineTo(cx + Math.sin(t) * (Rr + l), cy - Math.cos(t) * (Rr + l));
      }
      lg.moveTo(cx - Rr, cy), lg.lineTo(cx + Rr, cy), lg.moveTo(cx, cy - Rr), lg.lineTo(cx, cy + Rr);
      lg.stroke();
      ["N", "E", "S", "W"].forEach((s, i) => {
        const t = (i * Math.PI) / 2;
        this.text(lg, s, cx + Math.sin(t) * (Rr + 12), cy - Math.cos(t) * (Rr + 12), th.ink, 10, "center", 0.9, "Barlow Condensed", 700);
      });
      const mask = new Path2D();
      for (let a = 0; a <= 360; a += 3) {
        const [x, y] = xy(a * D2R, terrain(a * D2R));
        a ? mask.lineTo(x, y) : mask.moveTo(x, y);
      }
      const band = new Path2D(mask);
      band.arc(cx, cy, Rr, Math.PI * 1.5, -Math.PI * 0.5, true);
      lg.fillStyle = this.hatch(th.ink, "diag", 4);
      lg.globalAlpha = 0.35;
      lg.fill(band, "evenodd");
      lg.globalAlpha = 1;
      this.stroke(lg, mask, th.ink, 1, 0.7);
      const key = new Path2D();
      key.arc(cx, cy, (5 / 90) * Rr, 0, Math.PI * 2);
      lg.fillStyle = this.hatch(th.alert, "diag", 3);
      lg.fill(key);
      this.stroke(lg, key, th.alert, 1, 0.8);
      this.text(lg, "KEYHOLE", cx + (5 / 90) * Rr + 4, cy + 9, th.alert, 7, "left", 0.7);
    });
    const reveal = Math.min(1, k * 1.4);
    const track = (p: Pass, from: number, to: number) => {
      const path = new Path2D();
      let o = false;
      for (let t = from; t <= to; t += 10) {
        const l = look(p.sat, t);
        if (l.el < 0) continue;
        const [x, y] = xy(l.az, l.el);
        o ? path.lineTo(x, y) : path.moveTo(x, y);
        o = true;
      }
      return path;
    };
    const next = st.plan.find((p) => p.taken && p.aos > st.t && p !== st.pass);
    if (next) {
      g.setLineDash([2, 5]);
      this.stroke(g, track(next, next.aos, next.aos + (next.los - next.aos) * reveal), toneColor(next.sat.tone, th), 1, 0.45);
      g.setLineDash([]);
      const [x, y] = xy(look(next.sat, next.aos).az, MASK);
      this.text(g, `NEXT ${next.sat.id}`, x, y + (y > cy ? 10 : -10), toneColor(next.sat.tone, th), 8, "center", 0.6);
    }
    const p = st.pass;
    if (p) {
      const tone = toneColor(p.sat.tone, th);
      g.setLineDash([3, 4]);
      this.stroke(g, track(p, p.aos, p.los), tone, 1, 0.55);
      g.setLineDash([]);
      this.stroke(g, track(p, p.aos, Math.min(st.t, p.los)), tone, 1.6, 0.95, "trace");
      const tca = look(p.sat, p.tca);
      const [tx, ty] = xy(tca.az, tca.el);
      this.text(g, `TCA ${pad(p.maxEl / D2R, 2, 0)}°`, tx + 7, ty, tone, 8, "left", 0.8);
      g.fillStyle = tone;
      g.fillRect(tx - 2.5, ty - 2.5, 5, 5);
      for (const [t, s] of [[p.aos, "AOS"], [p.los, "LOS"]] as [number, string][]) {
        const l = look(p.sat, t);
        const [x, y] = xy(l.az, Math.max(0, l.el));
        g.strokeStyle = tone;
        g.beginPath();
        g.arc(x, y, 3.5, 0, Math.PI * 2);
        g.stroke();
        this.text(g, `${s} ${pad(l.az / D2R, 3, 0)}`, x + (x > cx ? 6 : -6), y + (y > cy ? 8 : -8), tone, 7.5, x > cx ? "left" : "right", 0.85);
      }
      if (st.target && st.target.el > 0) {
        const [x, y] = xy(st.target.az, st.target.el);
        const d = new Path2D();
        d.moveTo(x, y - 5), d.lineTo(x + 5, y), d.lineTo(x, y + 5), d.lineTo(x - 5, y), d.closePath();
        g.fillStyle = tone;
        g.fill(d);
      }
    }
    const [ax, ay] = xy(st.az, st.el);
    const ret = new Path2D();
    ret.arc(ax, ay, 9, 0, Math.PI * 2);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) ret.moveTo(ax + dx * 6, ay + dy * 6), ret.lineTo(ax + dx * 15, ay + dy * 15);
    const errHot = st.err > 0.4 * D2R && !!p;
    this.stroke(b, ret, errHot ? th.alert : th.ink2, 1.4, 1);
    if (p && st.target) {
      const [x, y] = xy(st.target.az, st.target.el);
      g.strokeStyle = errHot ? th.alert : th.ink2;
      g.setLineDash([1, 2]);
      g.beginPath();
      g.moveTo(ax, ay);
      g.lineTo(x, y);
      g.stroke();
      g.setLineDash([]);
    }
    this.text(g, `AZ ${pad(st.az / D2R, 3, 1)}`, 6, 10, th.ink2, 9, "left", 1, "IBM Plex Mono", 600);
    this.text(g, `EL ${pad(st.el / D2R, 2, 1)}`, 6, 22, th.ink2, 9, "left", 1, "IBM Plex Mono", 600);
    this.text(g, `ERR ${pad(st.err / D2R, 1, 2)}°`, w - 6, 10, errHot ? th.alert : th.ink, 9, "right", 1, "IBM Plex Mono", 600);
    this.text(g, p ? "TRACKING" : "PARKED", w - 6, 22, p ? th.ink2 : th.ink3, 8, "right", 0.8);
  }
}

/**
 * The receiver: the downlink spectrum around 2215 MHz with the carrier shifted by Doppler, and the QPSK
 * constellation, whose clusters spread as the signal to noise falls and spin while the carrier is unlocked.
 */
export class GsLink extends VxCanvas {
  st: Station | null = null;
  private spin = 0;

  protected persistScale() {
    return 1.25;
  }

  protected draw(k: number, dt: number, th: Theme) {
    const st = this.st;
    if (!st) return;
    const { g, b, w, h } = this;
    const sw = Math.round(w * 0.6), x0 = 4, x1 = sw - 6, y0 = 12, y1 = h - 14;
    g.strokeStyle = rgba(th.ink, 0.15);
    g.lineWidth = 1;
    g.beginPath();
    for (let i = 0; i <= 8; i++) {
      const x = Math.round(x0 + (i / 8) * (x1 - x0)) + 0.5;
      g.moveTo(x, y0), g.lineTo(x, y1);
    }
    for (let j = 0; j <= 4; j++) {
      const y = Math.round(y0 + (j / 4) * (y1 - y0)) + 0.5;
      g.moveTo(x0, y), g.lineTo(x1, y);
    }
    g.stroke();
    this.text(g, "2214.6", x0, y1 + 8, th.ink, 7.5, "left", 0.5);
    this.text(g, "2215.0 MHZ", (x0 + x1) / 2, y1 + 8, th.ink, 7.5, "center", 0.5);
    this.text(g, "2215.4", x1, y1 + 8, th.ink, 7.5, "right", 0.5);
    const N = Math.floor((x1 - x0) / 1.5);
    const on = st.snr > 0;
    const sig = new Path2D();
    const reveal = Math.min(1, k * 1.3);
    for (let i = 0; i <= N * reveal; i++) {
      const f = (i / N - 0.5) * 800;
      const df = (f - st.doppler / 1000) / 110;
      let v = 0.08 + Math.random() * 0.05;
      if (on) v += (Math.max(0, st.snr) / 18) * 0.8 * Math.exp(-(df ** 6));
      v += st.interference * 0.7 * Math.exp(-(((f - 190) / 8) ** 2));
      const x = x0 + (i / N) * (x1 - x0), y = y1 - v * (y1 - y0);
      i ? sig.lineTo(x, y) : sig.moveTo(x, y);
    }
    const area = new Path2D(sig);
    area.lineTo(x0 + (x1 - x0) * reveal, y1);
    area.lineTo(x0, y1);
    area.closePath();
    this.fillArea(g, area, th.ink2, y0, y1);
    const floor = Math.round(y1 - 0.105 * (y1 - y0)) + 0.5;
    g.strokeStyle = rgba(th.ink3, 0.6);
    g.setLineDash([2, 3]);
    g.beginPath();
    g.moveTo(x0, floor), g.lineTo(x1, floor);
    g.stroke();
    g.setLineDash([]);
    this.text(g, "NF", x0 + 2, floor - 5, th.ink3, 7, "left", 0.7);
    this.stroke(b, sig, th.ink2, 1.1, 0.9, "trace");
    if (on) {
      const fx = x0 + (0.5 + st.doppler / 1000 / 800) * (x1 - x0);
      g.strokeStyle = th.ink3;
      g.globalAlpha = 0.7;
      g.setLineDash([2, 3]);
      g.beginPath();
      g.moveTo(Math.round(fx) + 0.5, y0);
      g.lineTo(Math.round(fx) + 0.5, y1);
      g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 1;
      this.text(g, `Δf ${st.doppler >= 0 ? "+" : ""}${pad(st.doppler / 1000, 2, 1)} KHZ`, Math.min(fx + 4, x1 - 70), y0 + 2, th.ink3, 8, "left", 0.9);
    }
    if (st.interference > 0.05) this.text(g, "RFI", x0 + (0.5 + 190 / 800) * (x1 - x0), y0 + 14, th.alert, 8, "center", 1, "IBM Plex Mono", 600);

    // constellation
    const cx = sw + (w - sw) / 2, cy = h / 2, R = Math.min(w - sw, h) / 2 - 10;
    const frame = new Path2D();
    frame.moveTo(cx - R, cy), frame.lineTo(cx + R, cy), frame.moveTo(cx, cy - R), frame.lineTo(cx, cy + R);
    frame.rect(cx - R, cy - R, 2 * R, 2 * R);
    g.strokeStyle = rgba(th.ink, 0.25);
    g.stroke(frame);
    const sigma = on ? Math.min(0.5, 0.6 / Math.pow(10, st.snr / 20)) : 0.7;
    this.spin += dt * (st.locks.carrier ? 0 : 2.4);
    const pts = new Path2D();
    for (let i = 0; i < 40; i++) {
      const sym = i & 3;
      const a = Math.PI / 4 + (sym * Math.PI) / 2 + this.spin;
      const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 1.15;
      const r = on ? 0.62 : 0.3 + Math.random() * 0.3;
      const x = cx + (Math.cos(a) * r + gauss() * sigma) * R, y = cy + (Math.sin(a) * r + gauss() * sigma) * R;
      pts.rect(x - 0.8, y - 0.8, 1.6, 1.6);
    }
    b.globalCompositeOperation = "lighter";
    b.fillStyle = th.ink2;
    b.globalAlpha = 0.85;
    b.fill(pts);
    b.globalAlpha = 1;
    b.globalCompositeOperation = "source-over";
    this.text(g, "QPSK", cx - R, cy - R - 6, th.ink, 7.5, "left", 0.6);
    this.text(g, `${pad(Math.max(0, st.snr), 2, 1)} DB`, cx + R, cy - R - 6, st.locks.frame ? th.ink2 : th.alert, 8, "right", 1, "IBM Plex Mono", 600);
  }
}

/**
 * The pass plan: one row per satellite on a time axis from half an hour ago to two and a half hours ahead, each pass
 * a bar as wide as its visibility and as bright as its highest elevation. Passes the antenna loses to an overlapping
 * pass are drawn hollow.
 */
export class GsSched extends VxCanvas {
  st: Station | null = null;
  protected still = true;
  private bars: { p: Pass; x0: number; x1: number; y: number }[] = [];
  private hot: string | null = null;

  protected setup() {
    this.addEventListener("pointermove", () => {
      const h = this.hover;
      const hit = h && this.bars.find((b) => h.x >= b.x0 - 3 && h.x <= b.x1 + 3 && Math.abs(h.y - b.y) < 8);
      const id = hit ? `sat:${hit.p.sat.id}` : null;
      if (id !== this.hot) hub.setHover((this.hot = id));
    });
    this.addEventListener("pointerleave", () => this.hot && hub.setHover((this.hot = null)));
    this.addEventListener("click", () => hub.select(this.hot));
  }

  protected connected() {
    super.connected();
    this.cleanup(hub.anchor((id) => {
      if (!id.startsWith("sat:") || !this.st) return null;
      const b = this.bars.find((q) => q.p.sat.id === id.slice(4) && q.p.los > this.st!.t);
      if (!b) return null;
      const r = this.getBoundingClientRect();
      return { x: r.left + b.x0, y: r.top + b.y, r: 5 };
    }));
  }

  protected draw(k: number, _dt: number, th: Theme) {
    const st = this.st;
    if (!st) return;
    const { g, w, h } = this;
    const sats = SATS;
    const lx = 74, x0 = lx + 6, x1 = w - 8, top = 16, rh = Math.min(22, (h - top - 14) / Math.max(1, sats.length + 1));
    const t0 = st.t - 1800, span = 3 * 3600;
    const X = (t: number) => x0 + ((t - t0) / span) * (x1 - x0);
    const ticks: number[] = [];
    for (let m = Math.ceil(t0 / 900) * 900; m < t0 + span; m += 900) ticks.push(m);
    g.strokeStyle = rgba(th.ink, 0.12);
    g.lineWidth = 1;
    g.beginPath();
    for (const m of ticks) {
      const x = Math.round(X(m)) + 0.5;
      g.moveTo(x, top - 4), g.lineTo(x, h - 12);
    }
    g.stroke();
    for (const m of ticks) this.text(g, `${pad(Math.floor((m % 86400) / 3600), 2)}:${pad(Math.floor((m % 3600) / 60), 2)}`, X(m), h - 5, th.ink, 7.5, "center", 0.45);
    const lit = hub.lit?.startsWith("sat:") ? hub.lit.slice(4) : null;
    this.bars = [];
    const reveal = Math.min(1, k * 1.2);
    const antY = top + 4;
    this.text(g, "ANT-1 13M", 4, antY, th.ink2, 8.5, "left", 0.9, "IBM Plex Mono", 600);
    sats.forEach((s, i) => {
      const y = top + (i + 1) * rh + 6;
      const tone = toneColor(s.tone, th);
      this.text(g, s.id, 4, y, tone, 9, "left", lit === s.id ? 1 : 0.75, "Barlow Condensed", 700);
      g.fillStyle = rgba(tone, 0.15);
      g.fillRect(x0, Math.round(y), x1 - x0, 1);
    });
    for (const p of st.plan) {
      const a = Math.max(x0, X(p.aos)), b = Math.min(x1, X(p.los) + 2);
      if (b < x0 || a > x0 + (x1 - x0) * reveal) continue;
      const i = sats.indexOf(p.sat);
      const y = top + (i + 1) * rh + 6;
      const tone = toneColor(p.sat.tone, th);
      const hl = lit === p.sat.id;
      const past = p.los < st.t;
      // each pass is drawn as its elevation profile, from the row's baseline up to its highest point
      const base = y + rh * 0.4, tall = rh * 1.3;
      const prof = new Path2D();
      prof.moveTo(X(p.aos), base);
      for (let j = 0; j <= 12; j++) {
        const t = p.aos + ((p.los - p.aos) * j) / 12;
        prof.lineTo(X(t), base - (Math.max(0, look(p.sat, t).el) / (Math.PI / 2)) * tall);
      }
      prof.lineTo(X(p.los), base);
      g.save();
      g.beginPath();
      g.rect(x0, 0, x1 - x0, h);
      g.clip();
      if (p.taken) {
        g.fillStyle = rgba(tone, past ? 0.15 : hl ? 0.6 : 0.35);
        g.fill(prof);
        this.stroke(g, prof, tone, 1, past ? 0.35 : 1);
        g.fillStyle = rgba(th.ink2, past ? 0.15 : 0.5);
        g.fillRect(a, antY - 3, Math.max(2, b - a), 6);
      } else {
        g.setLineDash([2, 2]);
        g.strokeStyle = rgba(th.alert, 0.8);
        g.stroke(prof);
        g.setLineDash([]);
        g.fillStyle = this.hatch(th.alert, "diag", 4);
        g.globalAlpha = 0.35;
        g.fill(prof);
        g.globalAlpha = 1;
      }
      g.restore();
      if (!past && b - a > 4) this.text(g, `${Math.round(p.maxEl / D2R)}°`, (a + b) / 2, base - (p.maxEl / (Math.PI / 2)) * tall - 6, p.taken ? tone : th.alert, 7.5, "center", 0.8);
      this.bars.push({ p, x0: a, x1: b, y });
    }
    const nx = Math.round(X(st.t)) + 0.5;
    g.strokeStyle = th.ink3;
    g.beginPath();
    g.moveTo(nx, top - 8), g.lineTo(nx, h - 12);
    g.stroke();
    this.text(g, "NOW", nx + 4, top - 6, th.ink3, 8, "left", 1, "IBM Plex Mono", 600);
    const next = st.plan.find((p) => p.taken && p.aos > st.t);
    if (next) {
      const s = Math.round((next.aos - st.t) / SPEEDUP);
      this.text(g, `NEXT AOS ${next.sat.id} T-${pad(Math.floor(s / 60), 2)}:${pad(s % 60, 2)}`, x1, top - 6, th.ink2, 8, "right", 0.9, "IBM Plex Mono", 600);
    }
  }
}
