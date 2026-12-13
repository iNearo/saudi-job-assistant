/* The diagnostics page (debug/index.html): the Live Debug view on its own, apart from the program. */
(function (g) {
  const HA = g.HA;
  const start = () => HA.devui.view().catch((e) => HA.ui.toast(String(e.message || e), 6000));
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", start) : start();
})(globalThis);
