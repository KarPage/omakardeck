// OmaKarDeck single center tile (installed Dec 23, 2026, local Linux only).
// PREVIEW CHANGE (Dec 23, 2026): windows WIDER than the beside-X shape (full screen, beside a terminal) no longer go to
// the scaled stage; they stay on the plain deck, which fills the window, and css/wide-layout.css rearranges the panels.
// Windows narrower / taller than the beside-X shape (aspect more than 3 % below it) still go to stage.html as before.
(function () {
  var A = 1553 / 1291, TOL = 0.03;
  var qs = new URLSearchParams(location.search);
  if (qs.has('nostage') || window.self !== window.top) return;
  function check() {
    var w = innerWidth, h = innerHeight;
    if (!w || !h || Math.min(w, h) <= 520) return;
    if ((w / h) / A < 1 - TOL) {
      location.replace('/stage.html' + location.search + location.hash);
    }
  }
  addEventListener('resize', check);
  check();
})();
