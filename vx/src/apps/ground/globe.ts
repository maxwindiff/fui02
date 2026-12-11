import { VxCanvas, hub, rgba, toneColor, type Theme } from "../../vx";
import { LAND_DOTS } from "./earth";
import { SATS, STATION, R, D2R, MASK, ecef, type Station, type V } from "./model";

const WE = (2 * Math.PI) / 86164;

/**
 * An orthographic globe with a dot-matrix land mass, day and night, the satellites' ground tracks, the station's
 * horizon circle and the live link. The view drifts slowly around the station, and a drag turns it.
 */
export class GsGlobe extends VxCanvas {
  st: Station | null = null;
  private lat0 = 48 * D2R;
  private lon0 = STATION.lon;
  private drift = 0;
  private drag: { x: number; y: number; lon: number; lat: number } | null = null;
  private spots = new Map<string, [number, number]>();
  private hot: string | null = null;

  protected setup() {
    this.addEventListener("pointerdown", (e) => {
      this.drag = { x: e.clientX, y: e.clientY, lon: this.lon0, lat: this.lat0 };
      this.setPointerCapture(e.pointerId);
    });
    this.addEventListener("pointermove", (e) => {
      if (this.drag) {
        const k = 1 / (Math.min(this.w, this.h) * 0.42);
        this.lon0 = this.drag.lon - (e.clientX - this.drag.x) * k;
        this.lat0 = Math.min(1.4, Math.max(-1.4, this.drag.lat + (e.clientY - this.drag.y) * k));
        this.drift = 0;
        return;
      }
      const h = this.hover;
      let best: string | null = null, d = 14;
      if (h) for (const [id, [x, y]] of this.spots) {
        const dd = Math.hypot(x - h.x, y - h.y);
        if (dd < d) (d = dd), (best = id);
      }
      if (best !== this.hot) hub.setHover((this.hot = best) ? `sat:${best}` : null);
    });
    this.addEventListener("pointerup", (e) => {
      const moved = this.drag && Math.hypot(e.clientX - this.drag.x, e.clientY - this.drag.y) > 3;
      this.drag = null;
      if (!moved) hub.select(this.hot ? `sat:${this.hot}` : null);
    });
    this.style.cursor = "crosshair";
  }

  protected connected() {
    super.connected();
    this.cleanup(hub.anchor((id) => {
      if (!id.startsWith("sat:")) return null;
      const s = this.spots.get(id.slice(4));
      if (!s) return null;
      const r = this.getBoundingClientRect();
      return { x: r.left + s[0], y: r.top + s[1], r: 6 };
    }));
  }

  protected draw(k: number, dt: number, th: Theme) {
    const st = this.st;
    if (!st) return;
    const { g, b, w, h } = this;
    if (!this.drag) this.drift += dt;
    const lon0 = this.lon0 + Math.sin(this.drift * 0.05) * 0.35;
    const lat0 = this.lat0;
    const Rp = Math.min(w, h) * 0.43 * Math.min(1, 0.6 + k * 0.6);
    const cx = w / 2, cy = h / 2 + 6;
    const c: V = [Math.cos(lat0) * Math.cos(lon0), Math.cos(lat0) * Math.sin(lon0), Math.sin(lat0)];
    const e: V = [-Math.sin(lon0), Math.cos(lon0), 0];
    const n: V = [-Math.sin(lat0) * Math.cos(lon0), -Math.sin(lat0) * Math.sin(lon0), Math.cos(lat0)];
    const P = (v: V, r = 1): [number, number, number] => {
      const x = v[0] * e[0] + v[1] * e[1] + v[2] * e[2], y = v[0] * n[0] + v[1] * n[1] + v[2] * n[2], z = v[0] * c[0] + v[1] * c[1] + v[2] * c[2];
      return [cx + x * Rp * r, cy - y * Rp * r, z];
    };
    const unit = (lat: number, lon: number): V => [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];

    // atmosphere and disc
    const halo = g.createRadialGradient(cx, cy, Rp * 0.96, cx, cy, Rp * 1.14);
    halo.addColorStop(0, rgba(th.ink2, 0.22 * th.glow));
    halo.addColorStop(1, rgba(th.ink2, 0));
    g.fillStyle = halo;
    g.fillRect(cx - Rp * 1.2, cy - Rp * 1.2, Rp * 2.4, Rp * 2.4);
    g.fillStyle = rgba(th.void, 0.9);
    g.beginPath();
    g.arc(cx, cy, Rp, 0, Math.PI * 2);
    g.fill();
    const limb = new Path2D();
    limb.arc(cx, cy, Rp, 0, Math.PI * 2);
    this.stroke(g, limb, th.ink2, 1.2, 0.8);

    // graticule
    const grat = new Path2D();
    const seg = (pts: V[]) => {
      let on = false;
      for (const v of pts) {
        const [x, y, z] = P(v);
        if (z > 0) on ? grat.lineTo(x, y) : grat.moveTo(x, y);
        on = z > 0;
      }
    };
    for (let la = -75; la <= 75; la += 15) seg(Array.from({ length: 73 }, (_, i) => unit(la * D2R, i * 5 * D2R)));
    for (let lo = 0; lo < 360; lo += 15) seg(Array.from({ length: 37 }, (_, i) => unit((-90 + i * 5) * D2R, lo * D2R)));
    g.strokeStyle = rgba(th.ink, 0.13);
    g.lineWidth = 1;
    g.stroke(grat);

    // land as dots, lit by the sun
    const sunLon = -WE * st.t + 1.3;
    const sun: V = [Math.cos(sunLon) * Math.cos(0.3), Math.sin(sunLon) * Math.cos(0.3), Math.sin(0.3)];
    const day = new Path2D(), night = new Path2D(), far = new Path2D();
    const sz = Math.max(1.2, Rp / 130);
    for (const v of LAND_DOTS) {
      const [x, y, z] = P(v);
      // the far hemisphere shows through faintly, for depth
      if (z <= 0.02) {
        if (z < -0.1) far.rect(x - 0.5, y - 0.5, 1, 1);
        continue;
      }
      (v[0] * sun[0] + v[1] * sun[1] + v[2] * sun[2] > 0 ? day : night).rect(x - sz / 2, y - sz / 2, sz, sz);
    }
    g.fillStyle = rgba(th.ink4, 0.22);
    g.fill(far);
    g.fillStyle = rgba(th.ink, 0.95);
    g.fill(day);
    g.fillStyle = rgba(th.ink4, 0.5);
    g.fill(night);
    // terminator
    const t1: V = [-sun[1], sun[0], 0];
    const tl = Math.hypot(t1[0], t1[1]);
    const t2: V = [sun[1] * t1[2] - sun[2] * t1[1], sun[2] * t1[0] - sun[0] * t1[2], sun[0] * t1[1] - sun[1] * t1[0]];
    const term = Array.from({ length: 91 }, (_, i): V => {
      const a = (i / 90) * Math.PI * 2;
      return [(t1[0] / tl) * Math.cos(a) + (t2[0] / tl) * Math.sin(a), (t1[1] / tl) * Math.cos(a) + (t2[1] / tl) * Math.sin(a), (t1[2] / tl) * Math.cos(a) + (t2[2] / tl) * Math.sin(a)];
    });
    const tp = new Path2D();
    let on = false;
    for (const v of term) {
      const [x, y, z] = P(v);
      if (z > 0) on ? tp.lineTo(x, y) : tp.moveTo(x, y);
      on = z > 0;
    }
    g.setLineDash([2, 4]);
    g.strokeStyle = rgba(th.ink3, 0.45);
    g.stroke(tp);
    g.setLineDash([]);

    // the station and its horizon for a 550 km orbit
    const sv = unit(STATION.lat, STATION.lon);
    const [sx, sy, sz2] = P(sv);
    const lam = Math.acos((R / (R + 550)) * Math.cos(MASK)) - MASK;
    const circ = (centre: V, ang: number) => {
      const a: V = Math.abs(centre[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
      let u: V = [centre[1] * a[2] - centre[2] * a[1], centre[2] * a[0] - centre[0] * a[2], centre[0] * a[1] - centre[1] * a[0]];
      const ul = Math.hypot(...u);
      u = [u[0] / ul, u[1] / ul, u[2] / ul];
      const vv: V = [centre[1] * u[2] - centre[2] * u[1], centre[2] * u[0] - centre[0] * u[2], centre[0] * u[1] - centre[1] * u[0]];
      const p = new Path2D();
      let o = false;
      for (let i = 0; i <= 72; i++) {
        const q = (i / 72) * Math.PI * 2;
        const pt: V = [0, 1, 2].map((j) => centre[j] * Math.cos(ang) + (u[j] * Math.cos(q) + vv[j] * Math.sin(q)) * Math.sin(ang)) as V;
        const [x, y, z] = P(pt);
        if (z > 0) o ? p.lineTo(x, y) : p.moveTo(x, y);
        o = z > 0;
      }
      return p;
    };
    if (sz2 > 0) {
      g.fillStyle = this.hatch(th.ink3, "diag", 6);
      g.globalAlpha = 0.18;
      g.fill(circ(sv, lam));
      g.globalAlpha = 1;
      this.stroke(g, circ(sv, lam), th.ink3, 1, 0.7);
    }

    // ground tracks, satellites and the link
    this.spots.clear();
    const lit = hub.lit?.startsWith("sat:") ? hub.lit.slice(4) : null;
    const reveal = Math.min(1, k * 1.3);
    for (const s of SATS) {
      const tone = toneColor(s.tone, th);
      const hl = lit === s.id || st.pass?.sat === s;
      const pts: { i: number; q: [number, number, number] }[] = [];
      for (let i = -40; i <= 80; i++) {
        const p = ecef(s, st.t + (i / 80) * s.period);
        const l = Math.hypot(...p);
        pts.push({ i, q: P([p[0] / l, p[1] / l, p[2] / l]) });
      }
      const trace = (from: number, to: number) => {
        const path = new Path2D();
        let o = false;
        for (const { i, q } of pts) {
          if (i < from || i > to) continue;
          if (q[2] > 0) o ? path.lineTo(q[0], q[1]) : path.moveTo(q[0], q[1]);
          o = q[2] > 0;
        }
        return path;
      };
      const past = trace(-40, 0), next = trace(0, 80 * reveal);
      this.stroke(g, past, tone, hl ? 1.3 : 1, hl ? 0.85 : 0.35, "trace");
      g.setLineDash([3, 4]);
      this.stroke(g, next, tone, 1, hl ? 0.7 : 0.25);
      g.setLineDash([]);
      const p = ecef(s, st.t);
      const l = Math.hypot(...p);
      const u: V = [p[0] / l, p[1] / l, p[2] / l];
      const [x, y, z] = P(u, l / R);
      const behind = z < 0 && Math.hypot(x - cx, y - cy) < Rp;
      if (behind) continue;
      this.spots.set(s.id, [x, y]);
      const [nx, ny, nz] = P(u);
      if (nz > 0) {
        g.strokeStyle = rgba(tone, 0.5);
        g.beginPath();
        g.moveTo(nx, ny);
        g.lineTo(x, y);
        g.stroke();
      }
      if (hl) this.stroke(g, circ(u, Math.acos((R / l) * Math.cos(MASK)) - MASK), tone, 1, 0.55);
      const d = new Path2D();
      d.moveTo(x, y - 5), d.lineTo(x + 5, y), d.lineTo(x, y + 5), d.lineTo(x - 5, y), d.closePath();
      g.fillStyle = hl ? tone : th.void;
      g.fill(d);
      this.stroke(b, d, tone, 1.3, 1);
      this.text(g, s.id, x + 9, y - 7, tone, 9, "left", hl ? 1 : 0.75, "Barlow Condensed", 700);
      if (hl) this.text(g, `${Math.round(s.alt)} KM  ${(s.inc / D2R).toFixed(1)}°`, x + 9, y + 4, tone, 7.5, "left", 0.7);
    }
    if (sz2 > 0) {
      const m = new Path2D();
      m.moveTo(sx, sy - 7), m.lineTo(sx + 6, sy + 4), m.lineTo(sx - 6, sy + 4), m.closePath();
      this.stroke(g, m, th.ink3, 1.5, 1);
      this.text(g, STATION.name, sx + 10, sy + 12, th.ink3, 9, "left", 0.95, "Barlow Condensed", 700);
      const pass = st.pass;
      const at = pass && this.spots.get(pass.sat.id);
      if (at && st.locks.carrier) {
        const beam = new Path2D();
        beam.moveTo(sx, sy);
        beam.lineTo(at[0], at[1]);
        b.setLineDash([4, 5]);
        b.lineDashOffset = -this.t * 40;
        this.stroke(b, beam, th.ink2, 1.4, 0.9);
        b.setLineDash([]);
        b.lineDashOffset = 0;
      }
    }
    // a slow ring sweeping out from the station, as a ping
    const ph = (this.t * 0.25) % 1;
    if (sz2 > 0) this.stroke(b, circ(sv, lam * ph), th.ink3, 1, (1 - ph) * 0.6);
  }
}
