import { VxElement, el, store } from "./core";

export class VxScreen extends VxElement {
  protected init() {
    store.apply();
    const bg = el("div", "vx-screen__bg");
    bg.append(el("div", "vx-screen__field"), el("div", "vx-screen__grid"));
    bg.setAttribute("aria-hidden", "true");
    const crt = el("div", "vx-crt");
    crt.setAttribute("aria-hidden", "true");
    for (const c of ["scan", "roll", "grain", "flicker", "vignette"]) crt.append(el("div", `vx-crt__${c}`));
    this.prepend(bg);
    this.append(crt);
  }
}
