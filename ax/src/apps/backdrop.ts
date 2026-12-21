import { AxView3D, Light, canGlow, hub, reducedMotion, store, theme } from "../ax";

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
