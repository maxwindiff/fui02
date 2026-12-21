import { AxView3D, Light, canGlow, hub, lin, reducedMotion, store, theme, type Batch, type Theme } from "../ax";

/**
 * A lit 3D scene that lies under a whole page. One panel of the page, its window, stays clear, and the camera centers
 * on it. The other panels float over the rest of the scene as smoked glass.
 */
export abstract class Backdrop extends AxView3D {
  /** What the page covers around the window, as left, top, right and bottom insets in CSS px. */
  protected clear = [0, 0, 0, 0];
  /** Where the scene's origin sits in the window, as shares of its width and height. */
  protected seat = [0.5, 0.5];
  /** The scene units that span the window's width and height. The tighter of the two sets the scale. */
  protected span = [2, 1.4];
  protected swayBy = 0.06;
  private dust: { L: Light; b: Batch } | null = null;

  protected setup3d() {
    this.setAttribute("still", "");
    this.setupScene();
  }

  protected abstract setupScene(): void;

  setClear(l: number, t: number, r: number, b: number) {
    if ([l, t, r, b].every((v, i) => v === this.clear[i])) return;
    this.clear = [l, t, r, b];
    this.invalidate();
  }

  protected origin(): [number, number] {
    const [l, t, r, b] = this.clear;
    return [l + (this.w - l - r) * this.seat[0], t + (this.h - t - b) * this.seat[1]];
  }

  protected cam() {
    const [l, t, r, b] = this.clear, px = Math.min((this.w - l - r) / this.span[0], (this.h - t - b) / this.span[1]);
    this.camera(px / 0.42 / Math.min(this.w, this.h * 1.25));
  }

  protected pr(x: number, y: number, z: number, cx = this.origin()[0], cyy = this.origin()[1]) {
    super.pr(x, y, z, cx, cyy);
  }

  /** Whether a screen point lies in the window. */
  protected inWindow(x: number, y: number) {
    const [l, t, r, b] = this.clear;
    return x > l && x < this.w - r && y > t && y < this.h - b;
  }

  protected light() {
    return canGlow(this.theme()) ? Light.get() : null;
  }

  /** Runs `draw` with the camera at its place in a slow sway, which keeps near and far parts sliding past each other. */
  protected swaying(draw: () => void) {
    const by = this.dragging || reducedMotion.matches ? 0 : Math.sin(this.t * 0.13) * this.swayBy;
    this.yaw += by;
    this.cam();
    draw();
    this.yaw -= by;
  }

  /** Motes through the whole volume, sharp near the origin's depth and soft away from it. */
  protected motes(L: Light, th: Theme, k = 1) {
    if (this.dust?.L !== L) {
      const v: number[] = [];
      for (let i = 0; i < 2600; i++) v.push((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 4.4, (Math.random() - 0.5) * 5, Math.random());
      const b = L.batch([4]);
      L.fill(b, v, true);
      this.dust = { L, b };
    }
    const P = L.program("motes", /* glsl */ `
      layout(location=0) in vec4 aP; out float a;
      void main() {
        vec3 p = aP.xyz + vec3(sin(uTime * 0.05 + aP.w * 40.0), sin(uTime * 0.04 + aP.w * 90.0), cos(uTime * 0.045 + aP.w * 60.0)) * 0.12;
        vec4 c = clipOf(viewOf(p)); if (c.w < 0.5) { gl_Position = vec4(2.0); return; }
        float coc = abs(1.0 - uProj.y / c.w) * 9.0; a = (0.05 + 0.5 * pow(aP.w, 8.0)) / (1.0 + coc * coc * 0.45);
        gl_Position = c; gl_PointSize = (1.3 + coc) * uView.z;
      }`, /* glsl */ `
      in float a; out vec4 o; uniform vec3 uTint;
      void main() { float r = length(gl_PointCoord - 0.5) * 2.0; o = vec4(uTint * a * (1.0 - smoothstep(0.7, 1.0, r)), 0.0); }`);
    const gl = L.use(P), c = lin(th.s3, k);
    gl.uniform3f(P.u("uTint"), ...c);
    L.blend("add");
    L.depth("less");
    L.drawPoints(this.dust.b);
  }
}

/**
 * Seats `scene` under the page and keeps its camera on the body of `win`. Where the palette or the browser cannot
 * carry the lit scene, `onOff` hears `false` and the page shows what it has in the scene's place.
 */
export function seatBackdrop(stage: HTMLElement, scene: Backdrop, win: HTMLElement, onOff?: (lit: boolean) => void) {
  scene.classList.add("ax-back");
  let was: boolean | null = null;
  const place = () => {
    const lit = canGlow(theme(stage)) && !!Light.get();
    if (lit !== was) {
      was = lit;
      scene.hidden = !lit;
      win.classList.toggle("is-window", lit);
      onOff?.(lit);
    }
    const a = scene.getBoundingClientRect(), b = win.querySelector(".ax-panel__body")!.getBoundingClientRect();
    if (lit && a.width && b.width) scene.setClear(b.left - a.left, b.top - a.top, a.right - b.right, a.bottom - b.bottom);
  };
  const ro = new ResizeObserver(place);
  for (const n of [scene, win]) ro.observe(n);
  store.addEventListener("change", place, { signal: hub.signal });
  place();
}
