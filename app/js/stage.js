// OmaKarDeck single center tile stage (installed Dec 23, 2026, local Linux only).
// The deck runs in a 1553x1291 frame (its beside-X size), scaled uniformly to fit this window and centered,
// so every panel keeps the position and proportions it has beside X. Returns to the plain deck when the
// window is back at the beside-X shape.
// PREVIEW CHANGE (Dec 23, 2026): also returns to the plain deck when the window is wider than the beside-X shape.
(function () {
  var BW = 1553, BH = 1291, A = BW / BH, TOL = 0.03;
  var f = document.getElementById('deck');
  var qs = new URLSearchParams(location.search);
  qs.set('nostage', '1');
  f.src = '/?' + qs.toString() + location.hash;
  function fit() {
    var W = innerWidth, H = innerHeight;
    if (!W || !H) return;
    if (Math.min(W, H) > 520 && (W / H) / A >= 1 - TOL) {
      var q = new URLSearchParams(location.search); q.delete('nostage');
      var s = q.toString();
      location.replace('/' + (s ? '?' + s : '') + location.hash);
      return;
    }
    var sc = Math.min(W / BW, H / BH);
    f.style.transform = 'scale(' + sc + ')';
    f.style.left = ((W - BW * sc) / 2) + 'px';
    f.style.top = ((H - BH * sc) / 2) + 'px';
  }
  addEventListener('resize', fit);
  fit();
})();
