/* The diagnostics page (debug/index.html): the Live Debug view on its own, apart from the program. */
(function (g) {
  const HA = g.HA;
  /* the page comes in like a page of the program (body.nav-enter: the cards rise in one after another) */
  const start = () => { document.body.classList.add("nav-enter"); setTimeout(() => document.body.classList.remove("nav-enter"), 900); HA.devui.view().catch((e) => HA.ui.toast(String(e.message || e), 6000)); };
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", start) : start();
})(globalThis);
