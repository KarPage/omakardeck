// OmaKarDeck memory indicator, option 1A (installed Dec 23, 2026): small square dial in the top-right of 01 CLOCK.
// Reads the deck renderer's memory from the local server (/api/deckmem, read-only, localhost),
// every 20 s, keeps a fixed ring of the last 30 samples (~10 min), and shows value + state.
(() => {
  const LIMIT_MB = 4096;          // 4 GiB, same threshold as the memwatch watchdog
  const EVERY_MS = 20000;
  const RING = 30;                // fixed buffer, never grows
  const CLIMB_MB = 300;           // rise over the buffered window that counts as climbing
  const hist = new Float64Array(RING); let hn = 0, hi = 0;
  const push = v => { hist[hi] = v; hi = (hi + 1) % RING; if (hn < RING) hn++; };
  const oldest = () => hist[(hi - hn + RING) % RING];
  const samples = () => { const a = []; for (let k = 0; k < hn; k++) a.push(hist[(hi - hn + k + RING) % RING]); return a; };


  const fmt = mb => mb >= 1024 ? (mb / 1024).toFixed(2) : Math.round(mb) + ' MB';
  const fmtShort = mb => mb >= 1024 ? (mb / 1024).toFixed(1) : String(Math.round(mb));

  function stateOf(mb) {
    if (mb >= LIMIT_MB) return 'over';
    if (hn >= 6 && mb - oldest() >= CLIMB_MB && mb >= 1536) return 'climbing';
    return 'normal';
  }
  const STATE_LABEL = { normal: 'NORMAL', climbing: 'CLIMBING', over: 'OVER 4 GB' };

  // ---------- graphics ----------
  const NS = 'http://www.w3.org/2000/svg';
  const svgEl = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
  const polar = (cx, cy, r, deg) => { const a = (deg - 90) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
  function arcPath(cx, cy, r, a0, a1) {
    const [x0, y0] = polar(cx, cy, r, a0), [x1, y1] = polar(cx, cy, r, a1);
    const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
    return 'M' + x0.toFixed(2) + ' ' + y0.toFixed(2) + ' A' + r + ' ' + r + ' 0 ' + large + ' 1 ' + x1.toFixed(2) + ' ' + y1.toFixed(2);
  }
  // Gauge scale: 0 to 8 GB, so the 4 GB mark sits at the top of the dial.
  const SCALE_MB = 8192;
  const A0 = -135, A1 = 135;

  // Dial: tick ring, value arc, 4 GB marker, needle. Static, redrawn only when a sample arrives.
  function dial(size, withNeedle = false) {
    const s = svgEl('svg', { class: 'mm-dial', viewBox: '0 0 100 100', 'aria-hidden': 'true' });
    s.append(svgEl('circle', { cx: 50, cy: 50, r: 47, class: 'mm-ring-out' }));
    s.append(svgEl('circle', { cx: 50, cy: 50, r: 27.5, class: 'mm-ring-in' }));
    for (let i = 0; i <= 16; i++) {
      const a = A0 + (A1 - A0) * i / 16, major = i % 4 === 0;
      const [x0, y0] = polar(50, 50, major ? 39 : 41, a), [x1, y1] = polar(50, 50, 45, a);
      s.append(svgEl('line', { x1: x0.toFixed(2), y1: y0.toFixed(2), x2: x1.toFixed(2), y2: y1.toFixed(2), class: 'mm-tick' + (major ? ' maj' : '') }));
    }
    s.append(svgEl('path', { d: arcPath(50, 50, 33.5, A0, A1), class: 'mm-track' }));
    const val = svgEl('path', { d: arcPath(50, 50, 33.5, A0, A0 + 0.01), class: 'mm-val' }); s.append(val);
    const la = A0 + (A1 - A0) * LIMIT_MB / SCALE_MB;
    const [lx0, ly0] = polar(50, 50, 29.5, la), [lx1, ly1] = polar(50, 50, 46.5, la);
    s.append(svgEl('line', { x1: lx0.toFixed(2), y1: ly0.toFixed(2), x2: lx1.toFixed(2), y2: ly1.toFixed(2), class: 'mm-lim' }));
    const needle = svgEl('line', { x1: 50, y1: 50, x2: 50, y2: 22, class: 'mm-needle' });
    if (withNeedle) { s.append(needle); s.append(svgEl('circle', { cx: 50, cy: 50, r: 2.6, class: 'mm-hub' })); }
    s.style.width = size; s.style.height = size;
    s.update = mb => {
      const f = Math.max(0.002, Math.min(1, mb / SCALE_MB)), a = A0 + (A1 - A0) * f;
      val.setAttribute('d', arcPath(50, 50, 33.5, A0, a));
      needle.setAttribute('transform', 'rotate(' + a.toFixed(2) + ' 50 50)');
    };
    return s;
  }

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // ---------- boxes ----------
  const boxes = [];
  function smallSquare() {
    const b = el('div', 'mm mm-sq mm-sq-dial'); b.dataset.st = 'normal';
    b.setAttribute('role', 'status'); b.setAttribute('aria-label', 'Deck memory');
    const hd = el('div', 'mm-hd'); hd.append(el('span', 'mm-k', 'MEM'), el('i', 'mm-lamp'));
    b.append(hd);
    let g;
    g = dial('100%'); b.append(g); const v = el('div', 'mm-sqv'); v.append(el('b', 'mm-num', '--'), el('span', 'mm-unit', '')); b.append(v); b._v = v;
    b.append(el('div', 'mm-state', 'NORMAL'));
    b._g = g;
    return b;
  }
  function render(box, mb, st, arr) {
    box.dataset.st = st;
    const num = box.querySelector('.mm-num');
    if (box.classList.contains('mm-sq')) { num.textContent = fmtShort(mb); box.querySelector('.mm-unit').textContent = mb >= 1024 ? 'GB' : 'MB'; }
    const pct = box.querySelector('.mm-pct'); if (pct) pct.textContent = Math.round(mb / LIMIT_MB * 100) + '% OF 4 GB';
    const stEl = box.querySelector('.mm-state, .mm-tstate'); if (stEl) stEl.textContent = STATE_LABEL[st];
    if (box._g && box._g.update) box._g.update(mb);
    box.title = 'Deck memory ' + fmt(mb) + (mb >= 1024 ? ' GB' : '') + ' · ' + STATE_LABEL[st];
  }
  // ---------- placement: 1A only ----------
  function place() {
    if (document.querySelector('.w-clock .body > .mm-sq-dial')) return;
    const body = document.querySelector('.w-clock .body'); if (!body) return;
    const b = smallSquare(); body.append(b); boxes.push(b);
  }

  async function sample() {
    let mb = null;
    try { const r = await fetch('/api/deckmem', { cache: 'no-store' }); if (r.ok) { const j = await r.json(); if (j && j.ok) mb = j.rendererMB; } } catch {}
    if (mb == null) { for (const b of boxes) { b.dataset.st = 'na'; const n = b.querySelector('.mm-num'); if (n) n.textContent = '--'; const u = b.querySelector('.mm-unit'); if (u) u.textContent = ''; const s = b.querySelector('.mm-state'); if (s) s.textContent = 'NO DATA'; } return; }
    push(mb);
    const st = stateOf(mb);
    const arr = samples();
    for (const b of boxes) render(b, mb, st, arr);
  }

  function start() {
    place(); if (!boxes.length) return;
    if (boxes[0]._started) return; boxes[0]._started = true;
    sample();
    setInterval(() => { if (!document.hidden) sample(); }, EVERY_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) sample(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(start, 0)); else setTimeout(start, 0);
  // panels mount asynchronously; retry placement briefly if the target was not there yet
  let tries = 0; const rt = setInterval(() => { if (boxes.length || ++tries > 20) return clearInterval(rt); start(); }, 250);
})();
