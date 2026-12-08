import { VxElement, el, store, ticker, reducedMotion } from "./core";

export class VxScreen extends VxElement {
  private stop: (() => void) | null = null;
  private grain!: HTMLElement;

  protected init() {
    store.apply();
    const bg = el("div", "vx-screen__bg");
    bg.append(el("div", "vx-screen__field"), el("div", "vx-screen__grid"));
    bg.setAttribute("aria-hidden", "true");
    const crt = el("div", "vx-crt");
    crt.setAttribute("aria-hidden", "true");
    this.grain = el("div", "vx-crt__grain");
    crt.append(this.grain, el("div", "vx-crt__vignette"));
    this.prepend(bg);
    this.append(crt);
  }

  // a CSS animation would keep Chrome compositing the full-screen grain layer on every vsync, even between steps
  protected connected() {
    let acc = 0;
    this.stop = ticker.add((dt) => {
      acc += dt;
      if (acc < 0.12 || !store.s.ambient || store.s.grain < 0.005 || reducedMotion.matches) return;
      acc = 0;
      this.grain.style.transform = `translate(${Math.round(Math.random() * 60 - 30)}px, ${Math.round(Math.random() * 60 - 30)}px)`;
    });
  }

  protected disconnected() {
    this.stop?.();
  }
}
