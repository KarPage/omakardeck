// PREVIEW ONLY: OmaKarDeck local system squares row (not installed). Local Linux deck only, never the web deck.
// Row of four 6.1rem squares to the left of the installed 1A memory dial in the top-right of 01 CLOCK:
//   TEMP (CPU package, heat column) · FAN (CPU fan RPM, turning blades) · DISK (root disk used, segment column) · LOAD (CPU busy %, scope trace)
// Reads /api/sysstat (preview server; Linux readings logged read-only) every 2 s, keeps fixed rings of the last 150 samples (5 min).
// Tap a square to open its expanded view; tap it again, tap outside, or press Esc to close.
// ?lsqsim=states forces TEMP pre, FAN attention, DISK warning, LOAD normal for the states sheet. ?lsqopen=temp|fan|disk|load opens one view.
(() => {
  const EVERY_MS = 2000;
  const RING = 150;
  const Q = new URLSearchParams(location.search);
  const SIM = Q.get('lsqsim');
  const NS = 'http://www.w3.org/2000/svg';
  const svgEl = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---------- readings ----------
  function ring() { const a = new Float64Array(RING); let n = 0, i = 0; return {
    push(v) { a[i] = v; i = (i + 1) % RING; if (n < RING) n++; },
    list() { const o = []; for (let k = 0; k < n; k++) o.push(a[(i - n + k + RING) % RING]); return o; } }; }
  const hist = { temp: ring(), fan: ring(), disk: ring(), load: ring(), batt: ring(), mem: ring() };
  const cur = { temp: null, fan: null, fanVideo: null, disk: null, diskUsedGB: null, diskSizeGB: null, diskFreeGB: null, load: null, load1: null, cores: null, nvme: null, batt: null, battStatus: null, battW: null, battAc: null, battCycles: null, battHealth: null, mem: null, memState: null };
  let prevCpu = null;

  // thresholds: [pre, attention, warning]
  const TH = { temp: [70, 85, 95], fan: [3600, 4100, 4500], disk: [75, 85, 93], load: [60, 80, 92] };
  // battery: low charge raises the state (only while on battery); thresholds are 'at or below'.
  const BATT_TH = [30, 20, 10];
  const FAN_MAX = 4800; // sensors: max = 4800 RPM
  function stateOf(k, v) { if (v == null) return 'na';
    if (k === 'batt') { if (cur.battAc) return 'normal'; const [p, a, w] = BATT_TH; return v <= w ? 'warn' : v <= a ? 'attn' : v <= p ? 'pre' : 'normal'; }
    if (k === 'mem') return cur.memState || 'normal'; const [p, a, w] = TH[k]; return v >= w ? 'warn' : v >= a ? 'attn' : v >= p ? 'pre' : 'normal'; }
  const ST_LABEL = { normal: 'NORMAL', pre: 'WATCH', attn: 'ATTENTION', warn: 'WARNING', na: 'NO DATA' };

  // ---------- graphics (original drawings in the Greeble instrument spirit: hairline graticules, micro-ticks) ----------
  // TEMP: vertical heat column with a calibrated scale, 30..100 C, threshold ticks at 70 / 85 / 95.
  function heatColumn() {
    const s = svgEl('svg', { viewBox: '0 0 40 64', class: 'lsq-g lsq-g-temp', 'aria-hidden': 'true' });
    const top = 3, bot = 61, x = 15, w = 9;
    const yOf = c => bot - (clamp(c, 30, 100) - 30) / 70 * (bot - top);
    s.append(svgEl('rect', { x, y: top, width: w, height: bot - top, class: 'lsq-tube' }));
    for (let c = 30; c <= 100; c += 5) { const y = yOf(c), maj = c % 10 === 0; s.append(svgEl('line', { x1: maj ? 6 : 9, y1: y, x2: 13, y2: y, class: 'lsq-tick' + (maj ? ' maj' : '') })); if (maj) { const t = svgEl('text', { x: 4.5, y: y + 1.8, class: 'lsq-sc', 'text-anchor': 'end' }); t.textContent = c; s.append(t); } }
    for (const [c, cls] of [[70, 'pre'], [85, 'attn'], [95, 'warn']]) { const y = yOf(c); s.append(svgEl('line', { x1: x + w + 2, y1: y, x2: x + w + 7, y2: y, class: 'lsq-th ' + cls })); }
    const fill = svgEl('rect', { x: x + 1.6, y: bot - 1, width: w - 3.2, height: 0, class: 'lsq-heat' }); s.append(fill);
    // slow rising heat wisps beside the column, dim
    const wisps = svgEl('g', { class: 'lsq-wisps' });
    for (let i = 0; i < 3; i++) wisps.append(svgEl('rect', { x: x + w + 3.5, y: bot - 6 - i * 14, width: 1.2, height: 4, class: 'lsq-wisp w' + i }));
    s.append(wisps);
    s.append(svgEl('rect', { x: x - 3, y: bot - 1, width: w + 6, height: 2.2, class: 'lsq-base' }));
    const mark = svgEl('line', { x1: x - 1, x2: x + w + 1, class: 'lsq-lvl' }); s.append(mark);
    s.update = c => { const y = c == null ? bot : yOf(c); fill.setAttribute('y', y.toFixed(2)); fill.setAttribute('height', Math.max(0, bot - y).toFixed(2)); mark.setAttribute('y1', y.toFixed(2)); mark.setAttribute('y2', y.toFixed(2)); };
    return s;
  }
  // FAN: five blades turning at a speed set by RPM, with a tick ring showing RPM against 4800 max.
  function fanGlyph() {
    const s = svgEl('svg', { viewBox: '0 0 64 64', class: 'lsq-g lsq-g-fan', 'aria-hidden': 'true' });
    s.append(svgEl('circle', { cx: 32, cy: 32, r: 30, class: 'lsq-ring-out' }));
    for (let i = 0; i < 32; i++) { const a = i / 32 * Math.PI * 2, maj = i % 4 === 0; const r0 = maj ? 26 : 27.5; s.append(svgEl('line', { x1: 32 + r0 * Math.sin(a), y1: 32 - r0 * Math.cos(a), x2: 32 + 29 * Math.sin(a), y2: 32 - 29 * Math.cos(a), class: 'lsq-tick' + (maj ? ' maj' : '') })); }
    s.append(svgEl('circle', { cx: 32, cy: 32, r: 24, class: 'lsq-ring-in' }));
    const arc = svgEl('circle', { cx: 32, cy: 32, r: 27.8, class: 'lsq-fan-arc', pathLength: 100, transform: 'rotate(-90 32 32)' }); s.append(arc);
    const rotor = svgEl('g', { class: 'lsq-rotor' });
    for (let i = 0; i < 5; i++) rotor.append(svgEl('path', { d: 'M32 29 C 27 24, 27 14, 33 10 C 38 13, 38.5 22, 35.5 28 Z', class: 'lsq-blade', transform: 'rotate(' + (i * 72) + ' 32 32)' }));
    rotor.append(svgEl('circle', { cx: 32, cy: 32, r: 4.2, class: 'lsq-hub' }));
    rotor.append(svgEl('circle', { cx: 32, cy: 32, r: 1.4, class: 'lsq-hubdot' }));
    s.append(rotor);
    let angle = 0, rpm = 0, last = performance.now(), stopped = true;
    function frame(now) {
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      // 0 RPM: still. 4800 RPM: one turn every 2.4 s (calm, far slower than the real fan).
      const dps = rpm <= 0 ? 0 : 25 + 125 * clamp(rpm / FAN_MAX, 0, 1);
      angle = (angle + dps * dt) % 360;
      rotor.setAttribute('transform', 'rotate(' + angle.toFixed(2) + ' 32 32)');
      if (rpm > 0 && !document.hidden) requestAnimationFrame(frame); else stopped = true;
    }
    s.update = r => { rpm = r || 0; arc.setAttribute('stroke-dasharray', (clamp(rpm / FAN_MAX, 0, 1) * 100).toFixed(2) + ' 100'); s.classList.toggle('still', rpm <= 0); if (stopped && rpm > 0) { stopped = false; last = performance.now(); requestAnimationFrame(frame); } };
    document.addEventListener('visibilitychange', () => { if (!document.hidden && stopped && rpm > 0) { stopped = false; last = performance.now(); requestAnimationFrame(frame); } });
    return s;
  }
  // DISK: segment column adapted from the earlier 1B design: 12 wide segments stacked like drive platters, 0..100 % used, ticks at 75 / 85 / 93.
  function platterColumn() {
    const d = el('div', 'lsq-plat'); d.setAttribute('aria-hidden', 'true');
    const n = 12, cells = [];
    for (let i = n - 1; i >= 0; i--) { const c = el('i'); d.append(c); cells[i] = c; }
    const scale = el('div', 'lsq-plat-scale');
    for (const [p, cls] of [[75, 'pre'], [85, 'attn'], [93, 'warn']]) { const t = el('b', 'lsq-th ' + cls); t.style.bottom = p + '%'; scale.append(t); }
    d.append(scale);
    d.update = p => { const lit = p == null ? 0 : Math.round(clamp(p, 0, 100) / 100 * n); cells.forEach((c, i) => { c.classList.toggle('on', i < lit); c.classList.toggle('top', i === lit - 1); }); };
    return d;
  }
  // LOAD: small oscilloscope trace over a hairline graticule; the trace is the recent CPU busy history, slowly redrawn.
  function scope() {
    const s = svgEl('svg', { viewBox: '0 0 80 40', class: 'lsq-g lsq-g-load', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    for (let i = 1; i < 8; i++) s.append(svgEl('line', { x1: i * 10, x2: i * 10, y1: 0, y2: 40, class: 'lsq-grat' }));
    for (let j = 1; j < 4; j++) s.append(svgEl('line', { x1: 0, x2: 80, y1: j * 10, y2: j * 10, class: 'lsq-grat' }));
    s.append(svgEl('line', { x1: 40, x2: 40, y1: 0, y2: 40, class: 'lsq-grat mid' }));
    s.append(svgEl('line', { x1: 0, x2: 80, y1: 20, y2: 20, class: 'lsq-grat mid' }));
    const area = svgEl('polygon', { class: 'lsq-trace-area' }); s.append(area);
    const line = svgEl('polyline', { class: 'lsq-trace' }); s.append(line);
    const dot = svgEl('rect', { width: 2.2, height: 2.2, class: 'lsq-trace-dot' }); s.append(dot);
    s.update = arr => {
      const N = 40, a = arr.slice(-N); if (!a.length) return;
      const pts = a.map((v, i) => { const x = a.length < 2 ? 79 : 79 - (a.length - 1 - i) * (78 / (N - 1)); const y = 38 - 36 * clamp(v, 0, 100) / 100; return [x, y]; });
      line.setAttribute('points', pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' '));
      area.setAttribute('points', pts[0][0].toFixed(1) + ',40 ' + pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ') + ' ' + pts[pts.length - 1][0].toFixed(1) + ',40');
      const lp = pts[pts.length - 1]; dot.setAttribute('x', (lp[0] - 1.1).toFixed(1)); dot.setAttribute('y', (lp[1] - 1.1).toFixed(1));
    };
    return s;
  }
  // BATT (v3, sixth square): laptop battery. Horizontal cell with a terminal nub on the right, 10 charge segments,
  // ticks at 30 / 20 / 10 %. On AC a small plug glyph sits above the cell. Segments ease; the top segment breathes slowly only while charging.
  function batteryCell() {
    const s = svgEl('svg', { viewBox: '0 0 64 40', class: 'lsq-g lsq-g-batt', 'aria-hidden': 'true' });
    s.append(svgEl('rect', { x: 1.5, y: 8, width: 56, height: 25, class: 'lsq-batt-shell' }));
    s.append(svgEl('rect', { x: 58.5, y: 15, width: 4, height: 11, class: 'lsq-batt-nub' }));
    const segs = [];
    for (let i = 0; i < 10; i++) { const r = svgEl('rect', { x: 4 + i * 5.2, y: 11, width: 4.2, height: 19, class: 'lsq-batt-seg' }); s.append(r); segs.push(r); }
    for (const [p, cls] of [[30, 'pre'], [20, 'attn'], [10, 'warn']]) { const x = 4 + p / 10 * 5.2 - 0.5; s.append(svgEl('line', { x1: x, x2: x, y1: 33.5, y2: 37.5, class: 'lsq-th ' + cls })); }
    for (let p = 0; p <= 100; p += 10) { const x = 4 + p / 10 * 5.2 - 0.5; s.append(svgEl('line', { x1: x, x2: x, y1: 4, y2: p % 50 === 0 ? 7 : 6, class: 'lsq-tick' })); }
    const plug = svgEl('g', { class: 'lsq-batt-plug' });
    plug.append(svgEl('path', { d: 'M27 1.5 L27 5 M31 1.5 L31 5 M25.5 5 L32.5 5 L32.5 6.6 Q29 8.4 25.5 6.6 Z', class: 'lsq-batt-plugp' }));
    s.append(plug);
    s.update = v => {
      const lit = v == null ? 0 : Math.round(clamp(v, 0, 100) / 10);
      const charging = cur.battStatus === 'Charging';
      segs.forEach((r, i) => { r.classList.toggle('on', i < lit); r.classList.toggle('top', charging && i === lit - 1); });
      s.classList.toggle('ac', !!cur.battAc);
    };
    return s;
  }
  const GRAPHIC = { temp: heatColumn, fan: fanGlyph, disk: platterColumn, load: scope, batt: batteryCell };
  const NAME = { temp: 'TEMP', fan: 'FAN', disk: 'DISK', load: 'LOAD', batt: 'BATT', mem: 'MEM' };
  const LONG = { temp: 'CPU TEMP · PACKAGE', fan: 'CPU FAN · SPEED', disk: 'DISK · ROOT USED', load: 'CPU LOAD · BUSY', batt: 'BATTERY · CHARGE', mem: 'DECK MEMORY · RENDERER' };
  const KEYS = ['temp', 'fan', 'disk', 'load', 'batt'];
  const ROW = ['temp', 'fan', 'disk', 'load', 'batt', 'mem'];

  function valueText(k) {
    const v = cur[k]; if (v == null) return ['--', ''];
    if (k === 'temp') return [String(Math.round(v)), '°C'];
    if (k === 'fan') return [String(Math.round(v)), 'RPM'];
    if (k === 'disk') return [String(Math.round(v)), '%'];
    if (k === 'batt') return [String(Math.round(v)), '%'];
    if (k === 'mem') return [String(Math.round(v)), v >= 1024 ? 'GB' : 'MB'];
    return [String(Math.round(v)), '%'];
  }

  // ---------- small squares ----------
  const squares = {};
  let row = null;
  function makeSquare(k) {
    const b = el('div', 'lsq lsq-sq lsq-' + k); b.dataset.st = 'normal'; b.dataset.k = k;
    b.setAttribute('role', 'button'); b.setAttribute('tabindex', '0'); b.setAttribute('aria-label', LONG[k] + ', open details');
    const hd = el('div', 'lsq-hd'); hd.append(el('span', 'lsq-k', NAME[k]), el('i', 'lsq-lamp')); b.append(hd);
    const g = GRAPHIC[k](); b.append(g); b._g = g;
    const v = el('div', 'lsq-v'); v.append(el('b', 'lsq-num', '--'), el('span', 'lsq-unit', '')); b.append(v);
    b.append(el('div', 'lsq-state', 'NORMAL'));
    b.addEventListener('click', e => { e.stopPropagation(); toggle(k); });
    b.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(k); } });
    squares[k] = b;
    return b;
  }

  function renderSquare(k) {
    const b = squares[k]; if (!b) return;
    const st = SIM === 'states' ? { temp: 'pre', fan: 'attn', disk: 'warn', load: 'normal' }[k] : stateOf(k, cur[k]);
    b.dataset.st = st;
    const [num, unit] = valueText(k);
    b.querySelector('.lsq-num').textContent = num; b.querySelector('.lsq-unit').textContent = unit;
    b.querySelector('.lsq-state').textContent = k === 'fan' && cur.fan === 0 && st === 'normal' ? 'IDLE' : k === 'batt' && cur.battAc && st === 'normal' ? (cur.battStatus === 'Charging' ? 'CHARGING' : 'ON AC') : ST_LABEL[st];
    if (k === 'load') b._g.update(hist.load.list()); else b._g.update(cur[k]);
    b.title = LONG[k] + ' ' + num + ' ' + unit;
  }

  // ---------- placement and fit (v3) ----------
  // Clock contents move up to the top of the clock body; the six squares sit in one row under the clock,
  // spread evenly from side to side. The panel frame is never changed.
  let mem = null;
  function place() {
    const body = document.querySelector('.w-clock .body'); if (!body) return false;
    mem = body.querySelector('.mm-sq-dial'); if (!mem) return false;
    if (!row) {
      row = el('div', 'lsq-row'); row.dataset.v = '3';
      for (const k of KEYS) row.append(makeSquare(k));
      // MEM keeps its own dial element and code; it is moved into the row as the sixth square and made tappable.
      mem.classList.add('lsq-memslot');
      mem.setAttribute('role', 'button'); mem.setAttribute('tabindex', '0'); mem.setAttribute('aria-label', LONG.mem + ', open details');
      mem.addEventListener('click', e => { e.stopPropagation(); toggle('mem'); });
      mem.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle('mem'); } });
      row.append(mem);
    }
    if (row.parentElement !== body) body.append(row);
    if (mem.parentElement !== row) row.append(mem);
    body.classList.add('lsq-v3');
    fit();
    return true;
  }
  function fit() {
    const body = document.querySelector('.w-clock .body'); if (!row || !body || !mem) return;
    if (mem.parentElement !== row) row.append(mem);
    const card = body.querySelector('.clk-card');
    if (card) card.style.removeProperty('--lsq-shift');
    const br = body.getBoundingClientRect();
    const cs = getComputedStyle(body);
    const padL = parseFloat(cs.paddingLeft) || 0, padR = parseFloat(cs.paddingRight) || 0;
    const left = padL, right = br.width - padR;
    const span = right - left;
    // square size: limited by the width for six squares with even gaps, and by the free height under the clock contents
    let bottom = br.top;
    if (card) for (const e of card.querySelectorAll('.dateline, .bigclock, .cstrip')) { const r = e.getBoundingClientRect(); if (r.height > 0) bottom = Math.max(bottom, r.bottom); }
    const gapTop = Math.max(6, br.height * 0.025);
    const padB = Math.max(6, br.height * 0.025);
    const availH = br.bottom - padB - (bottom + gapTop);
    const sizeByW = span / (6 + 5 * 0.2);
    let size = Math.min(sizeByW, availH, br.height * 0.34);
    size = Math.max(size, 28);
    const gap = (span - 6 * size) / 5;
    row.style.left = left + 'px'; row.style.right = 'auto';
    row.style.width = span + 'px';
    row.style.height = size + 'px';
    // v3: sit the row centered in the free band under the clock contents, so the space above and below it is even
    const freeTop = bottom - br.top + gapTop, freeBot = br.height - padB;
    const topInBand = freeTop + Math.max(0, (freeBot - freeTop - size) / 2);
    row.style.top = topInBand.toFixed(1) + 'px'; row.style.bottom = 'auto';
    row.style.gap = gap + 'px';
    row.style.justifyContent = 'space-between';
    for (const s of row.children) { s.style.width = size + 'px'; s.style.height = size + 'px'; s.style.fontSize = (size / 6.1) + 'px'; }
    row.dataset.size = size.toFixed(1);
    if (detail && detail.classList.contains('open')) fitDetail();
  }

  // ---------- detail: the 02 WORLD CLOCKS tile flips into the gauge detail (v3) ----------
  let detail = null, openKey = null;
  const worldPanel = () => document.querySelector('.w-world');
  function makeDetail() {
    const w = worldPanel();
    detail = el('div', 'lsq-detail'); detail.setAttribute('role', 'dialog'); detail.setAttribute('aria-label', 'System gauge detail');
    const hd = el('div', 'lsq-d-hd');
    const x = el('button', 'lsq-d-x'); x.type = 'button'; x.setAttribute('aria-label', 'Close details');
    x.append(el('span', 'lsq-d-xk', 'CLOSE'), el('span', 'lsq-d-xx', '✕'));
    hd.append(el('span', 'lsq-d-ix', '02'), el('span', 'lsq-d-t', ''), el('span', 'lsq-d-st', ''), el('span', 'lsq-d-sp'), x);
    detail.append(hd);
    const main = el('div', 'lsq-d-main');
    const gw = el('div', 'lsq-d-g'); main.append(gw);
    const rd = el('div', 'lsq-d-read'); rd.append(el('div', 'lsq-d-k', 'NOW'), el('div', 'lsq-d-numw'), el('div', 'lsq-d-sub', ''));
    rd.querySelector('.lsq-d-numw').append(el('b', 'lsq-d-num', '--'), el('span', 'lsq-d-unit', ''));
    const stats = el('div', 'lsq-d-stats'); rd.append(stats); main.append(rd);
    const hw = el('div', 'lsq-d-hist'); hw.append(el('div', 'lsq-d-hk', 'LAST 5 MIN')); const hs = svgEl('svg', { viewBox: '0 0 300 110', preserveAspectRatio: 'none', class: 'lsq-d-hs' }); hw.append(hs); const ax = el('div', 'lsq-d-ax'); hw.append(ax); main.append(hw);
    detail.append(main);
    detail.append(el('div', 'lsq-d-th', ''));
    detail._gw = gw; detail._hs = hs; detail._ax = ax; detail._stats = stats;
    x.addEventListener('click', e => { e.stopPropagation(); close(); });
    detail.addEventListener('click', e => e.stopPropagation());
    w.append(detail);
    w.classList.add('lsq-fliphost');
  }
  function fitDetail() {
    if (!detail) return;
    const w = worldPanel(); const wr = w.getBoundingClientRect();
    detail.style.fontSize = clamp(wr.height / 27, 11, 20) + 'px';
  }
  function statCells(k) {
    const a = hist[k].list().filter(v => v != null && isFinite(v));
    const out = [];
    const f = v => k === 'fan' ? String(Math.round(v)) : k === 'mem' ? (v >= 1024 ? (v / 1024).toFixed(2) + ' GB' : Math.round(v) + ' MB') : (Math.round(v * 10) / 10).toString();
    if (a.length) {
      out.push(['MIN', f(Math.min(...a))], ['AVG', f(a.reduce((s, v) => s + v, 0) / a.length)], ['MAX', f(Math.max(...a))]);
    }
    if (k === 'temp' && cur.nvme != null) out.push(['NVME', Math.round(cur.nvme) + ' °C']);
    if (k === 'fan') { out.push(['MAX RPM', String(FAN_MAX)]); if (cur.fanVideo != null) out.push(['VIDEO FAN', cur.fanVideo + ' RPM']); }
    if (k === 'disk' && cur.diskUsedGB != null) { out.push(['USED', cur.diskUsedGB.toFixed(0) + ' GB'], ['FREE', cur.diskFreeGB.toFixed(0) + ' GB'], ['SIZE', cur.diskSizeGB.toFixed(0) + ' GB']); }
    if (k === 'load') { if (cur.cores) out.push(['THREADS', String(cur.cores)]); if (cur.load1 != null) out.push(['LOAD AVG', cur.load1.toFixed(2)]); }
    if (k === 'batt') {
      out.push(['POWER', cur.battAc ? 'AC' : 'BATTERY']);
      if (cur.battStatus) out.push(['STATUS', cur.battStatus.toUpperCase()]);
      if (cur.battW != null) out.push([cur.battStatus === 'Charging' ? 'CHARGE RATE' : 'DRAW', cur.battW.toFixed(1) + ' W']);
      if (cur.battHealth != null) out.push(['HEALTH', Math.round(cur.battHealth) + ' %']);
      if (cur.battCycles != null) out.push(['CYCLES', String(cur.battCycles)]);
    }
    if (k === 'mem') { const lim = 4096; if (cur.mem != null) out.push(['OF 4 GB', Math.round(cur.mem / lim * 100) + ' %']); }
    return out;
  }
  function historyChart(k) {
    const s = detail._hs; s.replaceChildren();
    const arr = hist[k].list();
    const ranges = { temp: [30, 100], fan: [0, FAN_MAX], disk: [0, 100], load: [0, 100], batt: [0, 100], mem: [0, 1024] };
    let [lo, hi] = ranges[k];
    if (k === 'mem' && arr.length) hi = Math.max(1024, Math.ceil(Math.max(...arr) / 512) * 512);
    const X = i => 6 + (RING - arr.length + i) / (RING - 1) * 288;
    const Y = v => 104 - 98 * clamp((v - lo) / (hi - lo), 0, 1);
    for (let i = 0; i <= 6; i++) s.append(svgEl('line', { x1: 6 + i * 48, x2: 6 + i * 48, y1: 3, y2: 107, class: 'lsq-grat' }));
    for (let j = 0; j <= 4; j++) s.append(svgEl('line', { x1: 3, x2: 297, y1: 6 + j * 24.5, y2: 6 + j * 24.5, class: 'lsq-grat' }));
    const ths = k === 'batt' ? BATT_TH.map((v, i) => [v, ['pre', 'attn', 'warn'][i]]) : k === 'mem' ? [] : TH[k].map((v, i) => [v, ['pre', 'attn', 'warn'][i]]);
    for (const [v, cls] of ths) { const y = Y(v); s.append(svgEl('line', { x1: 3, x2: 297, y1: y, y2: y, class: 'lsq-thline ' + cls })); }
    if (arr.length) {
      if (k === 'disk') {
        for (let i = 0; i < arr.length; i++) { const x0 = X(i), x1 = i + 1 < arr.length ? X(i + 1) : x0 + 288 / (RING - 1); s.append(svgEl('rect', { x: x0, y: Y(arr[i]), width: Math.max(0.6, x1 - x0 - 0.3), height: 104 - Y(arr[i]), class: 'lsq-hbar' })); }
      } else {
        const pts = arr.map((v, i) => X(i).toFixed(1) + ',' + Y(v).toFixed(1)).join(' ');
        s.append(svgEl('polygon', { points: X(0).toFixed(1) + ',104 ' + pts + ' ' + X(arr.length - 1).toFixed(1) + ',104', class: 'lsq-trace-area' }));
        s.append(svgEl('polyline', { points: pts, class: 'lsq-trace' }));
      }
      const lx = X(arr.length - 1), ly = Y(arr[arr.length - 1]);
      s.append(svgEl('rect', { x: lx - 1.8, y: ly - 1.8, width: 3.6, height: 3.6, class: 'lsq-trace-dot' }));
    }
    const unit = { temp: '°C', fan: 'RPM', disk: '%', load: '%', batt: '%', mem: 'MB' }[k];
    detail._ax.textContent = '';
    detail._ax.append(el('span', '', '−5 MIN'), el('span', '', Math.round(lo) + '–' + Math.round(hi) + ' ' + unit), el('span', '', 'NOW'));
  }
  function squareOf(k) { return k === 'mem' ? mem : squares[k]; }
  function renderDetail() {
    if (!detail || !openKey) return;
    const k = openKey;
    const sq = squareOf(k);
    const st = sq ? (sq.dataset.st || 'normal') : 'normal';
    detail.dataset.st = st; detail.dataset.k = k;
    detail.querySelector('.lsq-d-t').textContent = LONG[k];
    const stEl = sq && sq.querySelector('.lsq-state, .mm-state');
    detail.querySelector('.lsq-d-st').textContent = stEl ? stEl.textContent : ST_LABEL[st] || '';
    let num, unit;
    if (k === 'mem') { const n = mem.querySelector('.mm-num'), u = mem.querySelector('.mm-unit'); num = n ? n.textContent : '--'; unit = u ? u.textContent : ''; }
    else [num, unit] = valueText(k);
    detail.querySelector('.lsq-d-num').textContent = num; detail.querySelector('.lsq-d-unit').textContent = unit;
    let sub = '';
    if (k === 'temp') sub = 'CPU PACKAGE SENSOR';
    if (k === 'fan') sub = cur.fan === 0 ? 'FAN STOPPED (IDLE)' : 'CPU FAN';
    if (k === 'disk') sub = 'ROOT FILESYSTEM';
    if (k === 'load') sub = 'CPU BUSY ACROSS ALL THREADS';
    if (k === 'batt') sub = cur.battAc ? 'ON AC POWER' : 'ON BATTERY';
    if (k === 'mem') sub = 'DECK RENDERER MEMORY';
    detail.querySelector('.lsq-d-sub').textContent = sub;
    detail._stats.replaceChildren();
    for (const [a, b] of statCells(k)) { const c = el('div', 'lsq-d-stat'); c.append(el('span', 'lsq-d-sk', a), el('b', 'lsq-d-sv', b)); detail._stats.append(c); }
    const u = { temp: '°C', fan: '', disk: '%', load: '%', batt: '%', mem: '' }[k];
    detail.querySelector('.lsq-d-th').textContent = k === 'batt' ? 'ON BATTERY · WATCH ≤ ' + BATT_TH[0] + '% · ATTENTION ≤ ' + BATT_TH[1] + '% · WARNING ≤ ' + BATT_TH[2] + '%'
      : k === 'mem' ? 'SAME STATES AS THE MEMORY DIAL'
      : 'WATCH ' + TH[k][0] + u + ' · ATTENTION ' + TH[k][1] + u + ' · WARNING ' + TH[k][2] + u;
    historyChart(k);
  }
  function updateDetailGraphic() {
    if (!detail || !openKey || !detail._g) return;
    const k = openKey;
    if (k === 'mem') return;
    if (k === 'load') detail._g.update(hist.load.list()); else detail._g.update(cur[k]);
  }
  function memGraphic() {
    // large copy of the memory dial: clone the dial SVG so it looks the same, then mirror updates
    const src = mem.querySelector('.mm-dial');
    const wrap = el('div', 'lsq-d-mem');
    if (src) { const c = src.cloneNode(true); c.removeAttribute('id'); wrap.append(c); }
    wrap.update = () => { const s2 = mem.querySelector('.mm-dial'); if (s2 && wrap.firstChild) { const c = s2.cloneNode(true); wrap.replaceChildren(c); } };
    return wrap;
  }
  function open(k) {
    if (!detail) makeDetail();
    openKey = k;
    detail._gw.replaceChildren();
    const g = k === 'mem' ? memGraphic() : GRAPHIC[k](); g.classList.add('big'); detail._gw.append(g); detail._g = g;
    updateDetailGraphic();
    for (const kk of ROW) { const q = squareOf(kk); if (q) q.classList.toggle('sel', kk === k); }
    fitDetail();
    renderDetail();
    detail.classList.add('open');
    worldPanel().classList.add('lsq-flipped');
  }
  function close() {
    if (!detail) return;
    openKey = null; detail.classList.remove('open');
    worldPanel().classList.remove('lsq-flipped');
    for (const kk of ROW) { const q = squareOf(kk); if (q) q.classList.remove('sel'); }
  }
  function toggle(k) { if (openKey === k) close(); else open(k); }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && openKey) close(); });

  // ---------- sampling ----------
  function applySim() {
    if (SIM === 'states') { cur.temp = 76; cur.fan = 4250; cur.fanVideo = 4180; cur.disk = 95; cur.load = 34; cur.batt = 18; cur.battAc = false; cur.battStatus = 'Discharging'; }
    if (SIM === 'battlow') { cur.batt = 8; cur.battAc = false; cur.battStatus = 'Discharging'; }
  }
  async function sample() {
    let j = null;
    try { const r = await fetch('/api/sysstat', { cache: 'no-store' }); if (r.ok) j = await r.json(); } catch {}
    if (j && j.cpuTemp != null) {
      cur.temp = j.cpuTemp / 1000; cur.nvme = j.nvmeTemp / 1000;
      cur.fan = j.fanCpu; cur.fanVideo = j.fanVideo;
      const usedPct = j.diskUsed / (j.diskUsed + j.diskAvail) * 100;
      cur.disk = usedPct; cur.diskUsedGB = j.diskUsed / 1e9; cur.diskSizeGB = j.diskSize / 1e9; cur.diskFreeGB = j.diskAvail / 1e9;
      if (prevCpu) { const dt = j.cpuTotal - prevCpu.t, di = j.cpuIdle - prevCpu.i; if (dt > 0) cur.load = clamp(100 * (1 - di / dt), 0, 100); }
      prevCpu = { t: j.cpuTotal, i: j.cpuIdle };
      cur.load1 = j.load1; cur.cores = j.cores;
      if (Array.isArray(j.hist)) { for (const k of KEYS) { if (!hist[k].list().length) for (const v of j.hist.map(h => h[k]).filter(v => v != null)) hist[k].push(v); } }
    if (cur.load == null && Array.isArray(j.hist)) { const ls = j.hist.map(h => h.load).filter(v => v != null); if (ls.length) cur.load = ls[ls.length - 1]; }
    }
    if (j && j.batt) {
      cur.batt = j.batt.capacity; cur.battStatus = j.batt.status; cur.battAc = !!j.batt.ac;
      cur.battW = (j.batt.current != null && j.batt.voltage != null) ? j.batt.current * j.batt.voltage / 1e12 : null;
      cur.battCycles = j.batt.cycles; cur.battHealth = j.batt.health;
      if (Array.isArray(j.battHist) && !hist.batt.list().length) for (const v of j.battHist) if (v != null) hist.batt.push(v);
    }
    if (mem) {
      const t = mem.querySelector('.mm-num'), u = mem.querySelector('.mm-unit');
      const n = t ? parseFloat(t.textContent) : NaN;
      if (isFinite(n)) { cur.mem = u && u.textContent.trim() === 'GB' ? n * 1024 : n; cur.memState = mem.dataset.st || 'normal';
        // the dial keeps no history of its own: seed the last 5 min flat with the first reading, then record live
        if (!hist.mem.list().length) for (let q = 0; q < RING - 1; q++) hist.mem.push(cur.mem);
        hist.mem.push(cur.mem); }
    }
    applySim();
    for (const k of KEYS) if (cur[k] != null) hist[k].push(cur[k]);
    for (const k of KEYS) renderSquare(k);
    if (openKey) { if (openKey === 'mem' && detail._g) detail._g.update(); else updateDetailGraphic(); renderDetail(); }
    fit();
  }

  let tries = 0;
  const rt = setInterval(() => {
    if (place()) { clearInterval(rt); sample().then(() => { const o = Q.get('lsqopen'); if (o && ROW.includes(o)) open(o); }); setInterval(() => { if (!document.hidden) sample(); }, EVERY_MS); }
    else if (++tries > 40) clearInterval(rt);
  }, 250);
  new ResizeObserver(() => fit()).observe(document.documentElement);
  window.addEventListener('resize', fit);
  setInterval(fit, 1000);
})();
