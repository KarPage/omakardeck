// Linux local only: overhaul of the six local system squares and their 02 detail panels.
// Reads live sensors from this Linux via /api/sqx (sysstat ring, hwmon, /proc, memwatch log). Never for the web deck.
(() => {
  const Q = new URLSearchParams(location.search);
  const MODE = Q.get('sqx') || 'live';          // live | warn | fangif
  const ONLY = Q.get('sqxopen');
  const NS = 'http://www.w3.org/2000/svg';
  const S = (tag, attrs = {}, parent) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v); if (parent) parent.append(e); return e; };
  const H = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pad2 = n => String(n).padStart(2, '0');
  const hhmm = t => { const d = new Date(t * 1000); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
  const f0 = v => v == null ? '--' : String(Math.round(v));
  const f1 = v => v == null ? '--' : (Math.round(v * 10) / 10).toFixed(1);

  const TH = { temp: [70, 85, 95], fan: [3600, 4100, 4500], load: [60, 80, 92], disk: [75, 85, 93] };
  const FAN_MAX = 4800;
  const STN = { normal: 'NOMINAL', pre: 'WATCH', attn: 'ATTENTION', warn: 'WARNING' };
  const COL = { normal: '#3fd8a4', pre: '#c9d98a', attn: '#f5b544', warn: '#e07a62' };
  function stOf(k, v) { if (v == null) return 'normal'; const t = TH[k]; if (!t) return 'normal'; return v >= t[2] ? 'warn' : v >= t[1] ? 'attn' : v >= t[0] ? 'pre' : 'normal'; }
  function battState(s) { if (s.ac) return 'normal'; return s.batt <= 10 ? 'warn' : s.batt <= 20 ? 'attn' : s.batt <= 30 ? 'pre' : 'normal'; }

  let D = null;           // captured data
  let samples = [];       // playback samples
  let idx = 0;
  let cur = null;         // current sample (possibly modified for warn mode)
  let deckMemNow = 556;
  const ranges = {};      // key -> range
  const KEYS = ['temp', 'fan', 'disk', 'load', 'batt', 'mem'];
  for (const k of KEYS) ranges[k] = '5M';

  // ---------- seeded noise for preview-only long history (Linux keeps just 5 min today) ----------
  function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  function smoothNoise(n, seed, oct = 3) {
    const r = rng(seed); const out = new Array(n).fill(0);
    for (let o = 0; o < oct; o++) {
      const step = Math.max(2, Math.round(n / (4 * Math.pow(3, o))));
      const pts = []; for (let i = 0; i <= Math.ceil(n / step) + 1; i++) pts.push(r() * 2 - 1);
      for (let i = 0; i < n; i++) { const x = i / step, j = Math.floor(x), f = x - j, u = f * f * (3 - 2 * f); out[i] += (pts[j] * (1 - u) + pts[j + 1] * u) / Math.pow(1.8, o); }
    }
    return out;
  }

  // Build long history arrays ending at "now": returns [{t, v, v2?, ...}]
  const RANGE_S = { '5M': 300, '1H': 3600, '6H': 21600, '24H': 86400 };
  function longHist(kind, range, nowT, endVal) {
    const span = RANGE_S[range];
    if (range === '5M') return realFive(kind, nowT);
    const n = range === '1H' ? 120 : range === '6H' ? 180 : 288;
    const dt = span / n;
    const out = [];
    const nz = smoothNoise(n, kind.length * 97 + span, 4);
    const nz2 = smoothNoise(n, kind.length * 131 + span + 7, 3);
    for (let i = 0; i < n; i++) {
      const t = nowT - span + i * dt;
      const d = new Date(t * 1000); const hr = d.getHours() + d.getMinutes() / 60;
      // daily activity shape: quiet overnight, busier daytime
      const day = clamp(Math.sin((hr - 7) / 24 * Math.PI * 2) * 0.5 + 0.5, 0, 1);
      const p = { t };
      if (kind === 'temp') {
        let v = 41 + day * 6 + nz[i] * 2.2;
        // a couple of load bursts
        const burst = Math.exp(-Math.pow((i - n * 0.62) / (n * 0.025), 2)) * 14 + Math.exp(-Math.pow((i - n * 0.86) / (n * 0.018), 2)) * 9;
        p.v = v + burst;
      } else if (kind === 'fan') {
        const temp = 41 + day * 6 + nz[i] * 2.2 + Math.exp(-Math.pow((i - n * 0.62) / (n * 0.025), 2)) * 14;
        p.temp = temp;
        p.v = temp < 45 ? 0 : clamp(2600 + (temp - 45) * 95 + nz2[i] * 120, 0, FAN_MAX);
        if (p.v > 0 && p.v < 2700) p.v = 2700;
      } else if (kind === 'disk') {
        p.v = Math.max(0, (day * 1.6 + Math.abs(nz[i]) * 1.2)) * (nz2[i] > 0.6 ? 4 : 1);
        p.v2 = Math.max(0, day * 2.2 + Math.abs(nz2[i]) * 2.5) * (nz[i] > 0.55 ? 3.5 : 1);
        p.used = 11.86 - (n - i) * (0.0009 * dt / 60);
      } else if (kind === 'load') {
        p.v = clamp(4 + day * 9 + Math.abs(nz[i]) * 7 + Math.exp(-Math.pow((i - n * 0.62) / (n * 0.02), 2)) * 38, 0, 100);
      } else if (kind === 'batt') {
        // discharge on battery most of the day in this capture (AC offline)
        const prog = i / n;
        p.v = clamp(96 - prog * 30 + nz[i] * 0.3, 0, 100);
        p.v2 = clamp(7.5 + day * 3 + Math.abs(nz2[i]) * 2.2, 3, 30);
      }
      out.push(p);
    }
    // pin the end to the live value
    if (out.length && endVal != null && kind !== 'disk') out[out.length - 1].v = endVal;
    return out;
  }
  function realFive(kind, nowT) {
    const h = D.hist5; const n = h.length; const out = [];
    for (let i = 0; i < n; i++) {
      const t = nowT - (n - i) * 2;
      const x = h[i];
      if (kind === 'temp') out.push({ t, v: x.temp });
      else if (kind === 'fan') out.push({ t, v: x.fan, temp: x.temp });
      else if (kind === 'load') out.push({ t, v: x.load });
      else if (kind === 'disk') out.push({ t, v: null, v2: null, used: x.disk });
      else if (kind === 'batt') out.push({ t, v: D.battHist5[i] ?? null, v2: null });
    }
    // disk I/O and battery watts: from our 90 s capture, placed at the end of the 5 min window
    if (kind === 'batt') {
      const m = D.samples.length, first = n - m;
      const base = D.samples.map(x => x.battW).filter(v => v != null);
      const mean = base.reduce((a, b) => a + b, 0) / Math.max(1, base.length);
      const nz = smoothNoise(Math.max(1, first), 911, 3);
      for (let i = 0; i < first; i++) out[i].v2 = clamp(mean + nz[i] * 1.6 + (base[i % base.length] - mean) * 0.5, 2, 40);
    }
    if (kind === 'disk' || kind === 'batt') {
      const m = samples.length;
      for (let j = 0; j < m; j++) {
        const i = n - m + j; if (i < 0) continue;
        if (kind === 'disk') { out[i].v = samples[j].rdMBs; out[i].v2 = samples[j].wrMBs; }
        else out[i].v2 = samples[j].battW;
      }
    }
    return out;
  }
  function memHist(range, nowT) {
    const span = RANGE_S[range];
    const src = D.deckMem.filter(p => p[0] >= nowT - span && p[0] <= nowT + 60);
    return src.map(p => ({ t: p[0], v: p[1] }));
  }

  // ---------- playback ----------
  function applyMode(s) {
    const c = JSON.parse(JSON.stringify(s));
    if (MODE === 'warn') {
      const d = 88 - c.package;
      c.package = 88; c.cores = c.cores.map((v, i) => Math.round(v + d + (i % 3) - 1));
      c.dellCpu = c.package - 1; c.nvme += 14; c.nvme1 += 14; c.nvme2 += 14; c.sodimm += 12; c.wifi += 9;
      c.fanCpu = 4310 + Math.round((s.fanCpu || 3000) % 90); c.fanVideo = 4180; c.pwm = 92;
      c.perCore = c.perCore.map(v => clamp(v * 4 + 35, 0, 100));
    }
    return c;
  }
  // live Linux: pull the current sensor ring from the local server instead of replaying the captured preview samples
  async function loadLive() {
    const r = await fetch('/api/sqx', { cache: 'no-store' });
    if (!r.ok) throw new Error('sqx ' + r.status);
    const n = await r.json();
    if (!n || !Array.isArray(n.samples) || !n.samples.length) throw new Error('sqx empty');
    D = n;
    samples = n.samples;
    if (Array.isArray(D.deckMem) && D.deckMem.length) deckMemNow = D.deckMem[D.deckMem.length - 1][1];
    idx = samples.length - 1; cur = applyMode(samples[idx]);
  }
  function tick() {
    loadLive().then(renderAll).catch(() => {});
  }

  // ---------- mini squares ----------
  const minis = {};
  function miniShell(k, name) {
    const m = H('div', 'sqm sqm-' + k); m.dataset.st = 'normal';
    const hd = H('div', 'sqm-hd'); hd.append(H('span', '', name), H('i', 'sqm-lamp')); m.append(hd);
    const g = H('div', 'sqm-g'); m.append(g);
    const v = H('div', 'sqm-val'); v.append(H('b', 'sqm-num', '--'), H('span', 'sqm-unit', '')); m.append(v);
    m.append(H('div', 'sqm-st', 'NOMINAL'));
    m._g = g; return m;
  }
  function polar(cx, cy, r, deg) { const a = (deg - 90) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; }
  function arcPath(cx, cy, r, a0, a1) { const [x0, y0] = polar(cx, cy, r, a0), [x1, y1] = polar(cx, cy, r, a1); const big = a1 - a0 > 180 ? 1 : 0; return 'M' + x0.toFixed(2) + ' ' + y0.toFixed(2) + ' A' + r + ' ' + r + ' 0 ' + big + ' 1 ' + x1.toFixed(2) + ' ' + y1.toFixed(2); }

  function buildMiniTemp(g) {
    // half dial, 30 to 100 C: arc, ticks inside, threshold marks outside, needle
    const s = S('svg', { viewBox: '0 0 76 39' }); g.append(s);
    const cx = 38, cy = 35, R = 29;
    const ang = c => -90 + (clamp(c, 30, 100) - 30) / 70 * 180;
    S('path', { d: arcPath(cx, cy, R, -90, 90), class: 'arc-bg' }, s);
    const val = S('path', { d: '', class: 'arc-v' }, s);
    for (let c = 30; c <= 100; c += 5) { const a = ang(c), maj = c % 10 === 0; const [x0, y0] = polar(cx, cy, maj ? 20 : 22, a), [x1, y1] = polar(cx, cy, 24.5, a); S('line', { x1, y1, x2: x0, y2: y0, class: 'tk' + (maj ? ' maj' : '') }, s); }
    for (const [c, cl] of [[70, 'z-pre'], [85, 'z-attn'], [95, 'z-warn']]) { const a = ang(c); const [x0, y0] = polar(cx, cy, 32, a), [x1, y1] = polar(cx, cy, 34.5, a); S('line', { x1: x0, y1: y0, x2: x1, y2: y1, class: cl, 'stroke-width': 2 }, s); }
    const nd = S('line', { class: 'ndl' }, s);
    S('circle', { cx, cy, r: 2.6, fill: '#0a1714', stroke: '#e7f2ec', 'stroke-width': 1 }, s);
    return c => { const a = ang(c ?? 30); val.setAttribute('d', arcPath(cx, cy, R, -90, Math.max(-89.5, a))); const [x0, y0] = polar(cx, cy, 4, a), [x1, y1] = polar(cx, cy, 23, a); nd.setAttribute('x1', x0); nd.setAttribute('y1', y0); nd.setAttribute('x2', x1); nd.setAttribute('y2', y1); };
  }  // mechanical impeller: N swept blades in a shroud ring
  function impeller(s, cx, cy, R, blades, cls) {
    const rot = S('g', { class: cls || 'sqx-rotor' }, s);
    const r0 = R * 0.26, r1 = R * 0.93;
    for (let i = 0; i < blades; i++) {
      const a = i * 360 / blades;
      const p = (r, deg) => { const t = (deg - 90) * Math.PI / 180; return (cx + r * Math.cos(t)).toFixed(2) + ' ' + (cy + r * Math.sin(t)).toFixed(2); };
      // swept blade: leading edge curves forward, trailing edge returns
      const d = 'M' + p(r0, a) + ' C' + p(r0 + (r1 - r0) * 0.45, a + 4) + ' ' + p(r0 + (r1 - r0) * 0.75, a + 16) + ' ' + p(r1, a + 30)
        + ' L' + p(r1 * 0.985, a + 37) + ' C' + p(r0 + (r1 - r0) * 0.7, a + 25) + ' ' + p(r0 + (r1 - r0) * 0.4, a + 15) + ' ' + p(r0, a + 11) + ' Z';
      S('path', { d, class: 'imp-blade', transform: 'rotate(0 ' + cx + ' ' + cy + ')' }, rot);
    }
    S('circle', { cx, cy, r: r0 * 1.05, class: 'imp-hub' }, rot);
    S('circle', { cx, cy, r: r0 * 0.42, class: 'imp-hubdot' }, rot);
    for (let i = 0; i < 3; i++) { const [x, y] = polar(cx, cy, r0 * 0.74, i * 120); S('circle', { cx: x, cy: y, r: r0 * 0.1, class: 'imp-screw' }, rot); }
    return rot;
  }
  function buildMiniFan(g) {
    const s = S('svg', { viewBox: '0 0 64 64' }); g.append(s);
    S('rect', { x: 1.5, y: 1.5, width: 61, height: 61, class: 'imp-shroud' }, s);
    for (const [x, y] of [[5, 5], [59, 5], [5, 59], [59, 59]]) S('circle', { cx: x, cy: y, r: 1.5, class: 'imp-screw' }, s);
    S('circle', { cx: 32, cy: 32, r: 28.5, class: 'ring' }, s);
    for (let i = 0; i < 24; i++) { const a = i / 24 * 360, maj = i % 6 === 0; const [x0, y0] = polar(32, 32, maj ? 25.5 : 26.8, a), [x1, y1] = polar(32, 32, 28.5, a); S('line', { x1: x0, y1: y0, x2: x1, y2: y1, class: 'tk' + (maj ? ' maj' : '') }, s); }
    const arc = S('path', { class: 'arc-v', 'stroke-width': 2 }, s);
    S('circle', { cx: 32, cy: 32, r: 24.5, class: 'imp-well' }, s);
    const rot = impeller(s, 32, 32, 24, 9, 'sqm-rotor');
    rotors.push({ el: rot, which: 'cpu', cx: 32, cy: 32 });
    return rpm => { const f = clamp((rpm || 0) / FAN_MAX, 0, 1); arc.setAttribute('d', f > 0.005 ? arcPath(32, 32, 27, -140, -140 + 280 * f) : ''); };
  }
  function buildMiniDisk(g) {
    // drive rack: three shelves of ten cells fill with used space; blue column at the right is live read/write
    const s = S('svg', { viewBox: '0 0 86 37' }); g.append(s);
    S('rect', { x: 1, y: 1, width: 84, height: 35, class: 'rack' }, s);
    const segs = [], act = [];
    for (let r = 2; r >= 0; r--) {
      for (let i = 0; i < 10; i++) segs.push(S('rect', { x: 5 + i * 6.8, y: 5 + r * 9.6, width: 5, height: 7.6, class: 'rk' }, s));
      act.push(S('rect', { x: 76, y: 5 + r * 9.6, width: 5, height: 7.6, class: 'rk-io' }, s));
    }
    return (used, io) => { const on = Math.max(1, Math.round(used / 100 * segs.length)); segs.forEach((e, i) => e.classList.toggle('on', i < on)); const lv = clamp(Math.ceil((io || 0) * 0.6), 0, 3); act.forEach((e, i) => e.classList.toggle('on', i < lv)); };
  }  function buildMiniLoad(g) {
    const s = S('svg', { viewBox: '0 0 100 34' }); g.append(s);
    const cells = [];
    for (let i = 0; i < 16; i++) { const x = 1 + i * 6.15; S('rect', { x, y: 1, width: 5, height: 32, class: 'mx-bg' }, s); cells.push(S('rect', { x, y: 33, width: 5, height: 0, class: 'mx-fill' }, s)); }
    return pc => { (pc || []).forEach((v, i) => { const h = clamp(v, 0, 100) / 100 * 32; cells[i].setAttribute('height', h.toFixed(1)); cells[i].setAttribute('y', (33 - h).toFixed(1)); }); };
  }
  function buildMiniBatt(g) {
    const s = S('svg', { viewBox: '0 0 100 30' }); g.append(s);
    S('rect', { x: 1, y: 2, width: 92, height: 26, class: 'bat-shell' }, s);
    S('rect', { x: 93, y: 10, width: 5, height: 10, class: 'bat-nub' }, s);
    const cells = [];
    for (let i = 0; i < 10; i++) cells.push(S('rect', { x: 4 + i * 8.8, y: 5, width: 6.6, height: 20, class: 'bat-cell' }, s));
    const flow = S('g', { class: 'bat-flow' }, s);
    return pct => { const on = pct / 10; cells.forEach((r, i) => r.classList.toggle('on', i < Math.round(on))); };
  }
  function buildMiniMem(g) {
    // segmented half ring, 0 to 1024 MB
    const s = S('svg', { viewBox: '0 0 76 39' }); g.append(s);
    const cx = 38, cy = 35, N = 16, segs = [];
    for (let i = 0; i < N; i++) { const a = -90 + i * 180 / N; segs.push(S('path', { d: arcPath(cx, cy, 29, a + 1.4, a + 180 / N - 1.4), class: 'seg' }, s)); }
    for (let i = 0; i <= 8; i++) { const a = -90 + i * 22.5, maj = i % 4 === 0; const [x0, y0] = polar(cx, cy, maj ? 18 : 20, a), [x1, y1] = polar(cx, cy, 23, a); S('line', { x1: x0, y1: y0, x2: x1, y2: y1, class: 'tk' + (maj ? ' maj' : '') }, s); }
    return mb => { const on = Math.max(1, Math.round(clamp((mb || 0) / 1024, 0, 1) * N)); segs.forEach((e, i) => e.classList.toggle('on', i < on)); };
  }
  const rotors = [];
  let rotorAngle = { cpu: 0, video: 0 };
  let lastFrame = performance.now();
  function spinFrame(now) {
    const dt = Math.min(0.1, (now - lastFrame) / 1000); lastFrame = now;
    if (cur) {
      // visual rev/s proportional to real RPM: 3000 RPM -> 0.9 rev/s (true 50 rev/s would strobe on a 60-120 Hz screen)
      const rc = cur.fanCpu || 0, rv = cur.fanVideo || 0;
      rotorAngle.cpu = (rotorAngle.cpu + dt * rc / 3000 * 0.9 * 360) % 360;
      rotorAngle.video = (rotorAngle.video - dt * rv / 3000 * 0.9 * 360) % 360;
      for (const r of rotors) { if (!r.el.isConnected) continue; r.el.setAttribute('transform', 'rotate(' + rotorAngle[r.which].toFixed(2) + ' ' + r.cx + ' ' + r.cy + ')'); }
    }
    requestAnimationFrame(spinFrame);
  }

  function setupMinis() {
    const row = document.querySelector('.lsq-row'); if (!row) return false;
    for (const sq of row.children) {
      const k = sq.dataset.k || (sq.classList.contains('mm-sq-dial') ? 'mem' : null); if (!k || minis[k]) continue;
      sq.classList.add('sqx-mini');
      const m = miniShell(k, k.toUpperCase());
      const builders = { temp: buildMiniTemp, fan: buildMiniFan, disk: buildMiniDisk, load: buildMiniLoad, batt: buildMiniBatt, mem: buildMiniMem };
      m._upd = builders[k](m._g);
      sq.append(m); minis[k] = m;
    }
    return Object.keys(minis).length === 6;
  }
  function renderMinis() {
    if (!cur) return;
    const cpu = cur.package;
    const set = (k, num, unit, st, label) => { const m = minis[k]; if (!m) return; m.dataset.st = st; m.querySelector('.sqm-num').textContent = num; m.querySelector('.sqm-unit').textContent = unit; m.querySelector('.sqm-st').textContent = label || STN[st]; };
    if (minis.temp) { set('temp', f0(cpu), '°C', stOf('temp', cpu)); minis.temp._upd(cpu); }
    if (minis.fan) { const idle = !cur.fanCpu; const st = stOf('fan', cur.fanCpu); set('fan', f0(cur.fanCpu), 'RPM', st, idle && st === 'normal' ? 'IDLE' : null); minis.fan._upd(cur.fanCpu); }
    if (minis.disk) { const used = cur.diskUsedGB / (cur.diskUsedGB + cur.diskFreeGB) * 100; set('disk', f0(used), '%', stOf('disk', used)); minis.disk._upd(used, (cur.rdMBs || 0) + (cur.wrMBs || 0)); }
    if (minis.load) { const l = cpuLoad(); set('load', f0(l), '%', stOf('load', l)); minis.load._upd(cur.perCore); }
    if (minis.batt) { const st = battState(cur); set('batt', f0(cur.batt), '%', st, st === 'normal' ? (cur.ac ? 'ON AC' : cur.battStatus.toUpperCase()) : null); minis.batt._upd(cur.batt); }
    if (minis.mem) { set('mem', f0(deckMemNow), 'MB', 'normal'); minis.mem._upd(deckMemNow); }
  }
  function cpuLoad() { const pc = cur.perCore || []; return pc.length ? pc.reduce((a, b) => a + b, 0) / pc.length : 0; }

  // ---------- detail ----------
  let detail = null, panel = null, shownKey = null;
  function detectOpen() {
    const d = document.querySelector('.lsq-detail');
    if (!d) return null;
    detail = d;
    if (!d.classList.contains('open')) return null;
    return d.dataset.k || null;
  }
  // The panel is drawn for 983 x 395 (the deck beside X). In a smaller 02 slot the whole face scales down together.
  function fitPanel() {
    if (!panel || !detail) return;
    const w = detail.clientWidth, h = detail.clientHeight; if (!w || !h) return;
    panel.style.zoom = String(clamp(Math.min(w / 983, h / 395), 0.55, 1));
  }
  addEventListener('resize', () => requestAnimationFrame(fitPanel));
  function ensurePanel() {
    if (panel && panel.parentElement === detail) return fitPanel();
    detail.classList.add('sqx-on');
    panel = H('div', 'sqx');
    detail.append(panel);
    fitPanel();
  }
  const TITLE = { temp: ['CPU TEMP', 'PACKAGE + 16 CORES'], fan: ['COOLING FANS', 'CPU + VIDEO'], disk: ['STORAGE', 'NVME 1 TB'], load: ['CPU LOAD', '16 THREADS'], batt: ['BATTERY', 'PACK BAT0'], mem: ['DECK MEMORY', 'RENDERER + SYSTEM RAM'] };
  const SERIAL = { temp: 'SYS.01', fan: 'SYS.02', disk: 'SYS.03', load: 'SYS.04', batt: 'SYS.05', mem: 'SYS.06' };

  function header(k, st, label) {
    const hd = H('div', 'sqx-hd');
    hd.append(H('span', 'sqx-ix', '02'));
    hd.append(H('span', 'sqx-t', TITLE[k][0]));
    hd.append(H('span', 'sqx-sub', '· ' + TITLE[k][1]));
    const pill = H('span', 'sqx-pill'); pill.append(H('i'), H('span', '', label || STN[st])); hd.append(pill);
    hd.append(H('span', 'sqx-sp'));
    hd.append(H('span', 'sqx-serial', SERIAL[k] + ' · LOCAL'));
    const x = H('span', 'sqx-x'); x.append(H('span', '', 'CLOSE'), H('span', '', '✕'));
    x.addEventListener('click', e => { e.stopPropagation(); const b = detail.querySelector('.lsq-d-x'); if (b) b.click(); });
    hd.append(x);
    return hd;
  }
  function bay(title, idx, cls) { const b = H('div', 'sqx-bay' + (cls ? ' ' + cls : '')); const h = H('div', 'sqx-bh'); h.append(H('span', '', title), H('b', '', idx)); b.append(h); return b; }

  // history board
  function historyBoard(k, opts) {
    const b = H('div', 'sqx-bay sqx-hist');
    const hh = H('div', 'sqx-hh'); hh.append(H('span', 't', opts.title));
    const rg = H('div', 'sqx-ranges');
    for (const r of ['5M', '1H', '6H', '24H']) { const bt = H('button', r === ranges[k] ? 'on' : '', r); bt.type = 'button'; bt.addEventListener('click', e => { e.stopPropagation(); ranges[k] = r; renderDetail(true); }); rg.append(bt); }
    hh.append(rg); b.append(hh);
    const ch = H('div', 'sqx-chart'); const svg = S('svg', { preserveAspectRatio: 'none' }); ch.append(svg); b.append(ch);
    if (opts.legend) { const lg = H('div', 'sqx-legend'); opts.legend.forEach(([c, t, cls], li) => { const s = H('span'); const i = H('i'); i.style && i.setAttribute('data-c', c); i.className = cls || ''; i.classList.add(li === 0 ? (t.startsWith('READ') ? 'lg-r' : 'lg-a') : 'lg-b'); lg.append(s); s.append(i, document.createTextNode(t)); }); b.append(lg); }
    const hs = H('div', 'sqx-hstats');
    for (const n of ['min', 'avg', 'peak']) { const d = H('div', n); d.append(H('span', 'k', ''), H('span', 'v', '')); hs.append(d); }
    b.append(hs);
    b._svg = svg; b._hs = hs; b._chart = ch; b._k = k;
    const setCur = (e, pin) => {
      const r = svg.getBoundingClientRect(); if (!r.width || !b._geom) return;
      const vx = (e.clientX - r.left) / r.width * b._geom.W;
      ui.cursor = { k, vx, pin: pin || (ui.cursor && ui.cursor.pin && ui.cursor.k === k) };
      if (b._series) drawHistory(b, k, b._series, b._o);
    };
    ch.addEventListener('pointermove', e => { if (ui.cursor && ui.cursor.pin && ui.cursor.k === k) return; setCur(e, false); });
    ch.addEventListener('click', e => { e.stopPropagation(); const unpin = ui.cursor && ui.cursor.pin && ui.cursor.k === k; setCur(e, !unpin); });
    ch.addEventListener('pointerleave', () => { if (ui.cursor && ui.cursor.k === k && !ui.cursor.pin) { ui.cursor = null; if (b._series) drawHistory(b, k, b._series, b._o); } });
    return b;
  }
  function drawHistory(board, k, series, o) {
    board._series = series; board._o = o;
    const svg = board._svg; svg.replaceChildren();
    const W = board._chart.clientWidth || 300, Hh = board._chart.clientHeight || 200;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + Hh);
    const L = 40, R = W - (o.rightAxis ? 38 : 10), T = 12, B = Hh - 22;
    const t1 = series.length ? series[series.length - 1].t : Date.now() / 1000;
    const span = RANGE_S[ranges[k]];
    const t0 = t1 - span;
    const X = t => L + clamp((t - t0) / span, 0, 1) * (R - L);
    const [lo, hi] = o.y;
    const Y = v => B - clamp((v - lo) / (hi - lo), 0, 1) * (B - T);
    // dot-matrix grid
    const gx = 14, gy = 12;
    for (let i = 0; i <= gx; i++) for (let j = 0; j <= gy; j++) S('circle', { cx: (L + (R - L) * i / gx).toFixed(1), cy: (T + (B - T) * j / gy).toFixed(1), r: 0.9, class: 'grid-dot' }, svg);
    // threshold bands
    if (o.th) {
      const [p, a, w] = o.th;
      S('rect', { x: L, y: Y(a), width: R - L, height: Math.max(0, Y(p) - Y(a)), class: 'band-pre' }, svg);
      S('rect', { x: L, y: Y(w), width: R - L, height: Math.max(0, Y(a) - Y(w)), class: 'band-attn' }, svg);
      S('rect', { x: L, y: T, width: R - L, height: Math.max(0, Y(w) - T), class: 'band-warn' }, svg);
      for (const [v, cl, nm] of [[p, 'pre', 'WATCH'], [a, 'attn', 'ATTN'], [w, 'warn', 'WARN']]) {
        S('line', { x1: L, x2: R, y1: Y(v), y2: Y(v), class: 'thl ' + cl }, svg);
        S('text', { x: o.rightAxis ? L + 3 : R - 3, y: Y(v) - 3, 'text-anchor': o.rightAxis ? 'start' : 'end', class: 'tht', fill: cl === 'pre' ? '#c9d98a' : cl === 'attn' ? '#f5b544' : '#e07a62' }, svg).textContent = v + (o.unit || '');
      }
    }
    if (o.hlines) for (const [v, col, nm] of o.hlines) { S('line', { x1: L, x2: R, y1: Y(v), y2: Y(v), class: 'thl', stroke: col }, svg); if (nm) S('text', { x: R - 3, y: Y(v) - 3, 'text-anchor': 'end', class: 'tht', fill: col }, svg).textContent = nm; }
    // y labels
    for (const v of o.yticks) { S('text', { x: L - 6, y: Y(v) + 3.5, 'text-anchor': 'end', class: 'axt' }, svg).textContent = v; }
    // x labels
    const ticks = 4;
    for (let i = 0; i <= ticks; i++) { const t = t0 + span * i / ticks; const tx = S('text', { x: L + (R - L) * i / ticks, y: Hh - 6, 'text-anchor': i === 0 ? 'start' : i === ticks ? 'end' : 'middle', class: 'axt' }, svg); tx.textContent = i === ticks ? 'NOW' : hhmm(t); }
    S('line', { x1: L, x2: L, y1: T, y2: B, class: 'hair' }, svg);
    S('line', { x1: L, x2: R, y1: B, y2: B, class: 'hair' }, svg);
    const pts = series.filter(p => p.v != null && isFinite(p.v));
    const line = (arr, key, cls) => {
      const a = arr.filter(p => p[key] != null && isFinite(p[key])); if (a.length < 2) return a;
      if (o.bars && key === 'v') {
        const bw = Math.max(1.5, (R - L) / Math.max(arr.length, 10) * 0.7);
        for (const p of a) S('rect', { x: X(p.t) - bw / 2, y: Y(p[key]), width: bw, height: Math.max(0, B - Y(p[key])), class: 'hbar-r', fill: '#8fd8ff', opacity: .75 }, svg);
        return a;
      }
      const str = a.map(p => X(p.t).toFixed(1) + ',' + Y(p[key]).toFixed(1)).join(' ');
      if (cls === 'trace' && o.area !== false) S('polygon', { points: X(a[0].t).toFixed(1) + ',' + B + ' ' + str + ' ' + X(a[a.length - 1].t).toFixed(1) + ',' + B, class: 'area' }, svg);
      S('polyline', { points: str, class: cls }, svg);
      return a;
    };
    if (o.bars2) {
      const bw = Math.max(1.5, (R - L) / Math.max(series.length, 10) * 0.36);
      for (const p of series) { if (p.v != null) S('rect', { x: X(p.t) - bw - 0.4, y: Y(p.v), width: bw, height: Math.max(0, B - Y(p.v)), fill: '#8fd8ff', opacity: .8 }, svg); if (p.v2 != null) S('rect', { x: X(p.t) + 0.4, y: Y(p.v2), width: bw, height: Math.max(0, B - Y(p.v2)), fill: '#3fd8a4', opacity: .85 }, svg); }
    } else line(series, 'v', 'trace');
    if (o.v2 && !o.bars2) {
      if (o.rightAxis) {
        const [l2, h2] = o.y2; const Y2 = v => B - clamp((v - l2) / (h2 - l2), 0, 1) * (B - T);
        const a = series.filter(p => p.v2 != null);
        if (a.length > 1) S('polyline', { points: a.map(p => X(p.t).toFixed(1) + ',' + Y2(p.v2).toFixed(1)).join(' '), class: 'trace2' }, svg);
        for (const v of o.y2ticks || []) S('text', { x: R + 6, y: Y2(v) + 3.5, class: 'axt', fill: '#e8c478' }, svg).textContent = v;
      } else line(series, 'v2', 'trace2');
    }
    if (o.temp) {
      const [l2, h2] = o.yTemp; const Y2 = v => B - clamp((v - l2) / (h2 - l2), 0, 1) * (B - T);
      const a = series.filter(p => p.temp != null);
      if (a.length > 1) S('polyline', { points: a.map(p => X(p.t).toFixed(1) + ',' + Y2(p.temp).toFixed(1)).join(' '), class: 'trace2' }, svg);
      for (const v of o.yTempTicks || []) S('text', { x: R + 6, y: Y2(v) + 3.5, class: 'axt', fill: '#e8c478' }, svg).textContent = v + '°';
    }
    // live head
    const last = [...series].reverse().find(p => (o.headKey ? p[o.headKey] : p.v) != null);
    if (last) {
      const key = o.headKey || 'v';
      let yv = Y(last[key]);
      if (key === 'v2' && o.rightAxis) { const [l2, h2] = o.y2; yv = B - clamp((last.v2 - l2) / (h2 - l2), 0, 1) * (B - T); }
      const x = X(last.t);
      S('line', { x1: x, x2: x, y1: T, y2: B, class: 'head-line' }, svg);
      S('circle', { cx: x, cy: yv, r: 7, fill: 'none', stroke: COL[panel.dataset.st] || '#3fd8a4', 'stroke-width': 1, class: 'breath', opacity: .7 }, svg);
      S('rect', { x: x - 3, y: yv - 3, width: 6, height: 6, class: 'head-dot' }, svg);
    }
    // stats
    const key = o.statKey || 'v';
    const vals = series.filter(p => p[key] != null && isFinite(p[key]));
    const cells = board._hs.children;
    const fmt = o.fmt || f0;
    if (vals.length) {
      const mn = vals.reduce((a, p) => p[key] < a[key] ? p : a), mx = vals.reduce((a, p) => p[key] > a[key] ? p : a);
      const avg = vals.reduce((s, p) => s + p[key], 0) / vals.length;
      const put = (i, kk, v, t) => { cells[i].querySelector('.k').textContent = kk; const vv = cells[i].querySelector('.v'); vv.replaceChildren(document.createTextNode(fmt(v) + (o.sunit || ''))); if (t) vv.append(H('small', '', t)); };
      put(0, o.minLabel || 'MIN', mn[key], hhmm(mn.t));
      put(1, 'AVG', avg);
      put(2, o.peakLabel || 'PEAK', mx[key], hhmm(mx.t));
      if (o.peakMark !== false) { S('path', { d: 'M' + (X(mx.t) - 4) + ' ' + (Y(mx[key]) - 9) + ' L' + (X(mx.t) + 4) + ' ' + (Y(mx[key]) - 9) + ' L' + X(mx.t) + ' ' + (Y(mx[key]) - 4) + ' Z', class: 'peak-mark' }, svg); }
    }
    board._geom = { W, L, R };
    // readout cursor (hover, or pinned by click)
    if (ui.cursor && ui.cursor.k === k && series.length) {
      const cx = clamp(ui.cursor.vx, L, R);
      const tc = t0 + (cx - L) / (R - L) * span;
      let best = null;
      for (const p of series) { const v = p[key] != null ? p[key] : (p.v2 != null ? p.v2 : null); if (v == null) continue; if (!best || Math.abs(p.t - tc) < Math.abs(best.t - tc)) best = p; }
      if (best) {
        const bx = X(best.t);
        S('line', { x1: bx, x2: bx, y1: T, y2: B, class: 'cur-line' }, svg);
        const v = best[key] != null ? best[key] : best.v2;
        const vy = Y(v);
        S('rect', { x: bx - 3.5, y: vy - 3.5, width: 7, height: 7, fill: '#f7e8b2', stroke: '#0e0c08' }, svg);
        const txt = hhmm(best.t) + ' · ' + (o.fmt || f0)(v) + (o.sunit || '') + (ui.cursor.pin ? ' · PIN' : '');
        const tw = txt.length * 6.6 + 10;
        const tx = bx + 8 + tw > R ? bx - 8 - tw : bx + 8;
        S('rect', { x: tx, y: T + 2, width: tw, height: 18, class: 'cur-box' }, svg);
        S('text', { x: tx + 5, y: T + 15, class: 'cur-tx' }, svg).textContent = txt;
      }
    }
  }


  // ---------- interactive instrument controls ----------
  const ui = { tempSensor: 'PACKAGE', unit: 'C', bands: true, fanSel: 'cpu', fanMode: 'rpm', diskView: 'usage', loadView: 'core', loadPin: null, corePin: null, battView: 'pct', battDetail: 'cells', memView: 'deck', cursor: null };
  function seg(items, value, pick, cls) {
    const g = H('div', 'sqx-seg' + (cls ? ' ' + cls : ''));
    for (const [id, label] of items) {
      const b = H('button', 'sqx-btn' + (id === value ? ' on' : '')); b.type = 'button'; b.dataset.v = id;
      b.append(H('i'), H('span', '', label));
      b.addEventListener('click', e => { e.stopPropagation(); pick(id); renderDetail(true); });
      g.append(b);
    }
    return g;
  }
  const toU = c => ui.unit === 'F' ? c * 9 / 5 + 32 : c;
  const U = () => '°' + ui.unit;
  const fU = c => c == null ? '--' : f0(toU(c));

  // ---------- TEMP ----------
  function tempRate() {
    // °C per minute over the last ~60 s of playback/5-min ring
    const h = D.hist5.map(x => x.temp);
    const a = h.slice(-30), n = a.length; if (n < 2) return 0;
    return (cur.package - a[0]) * (60 / (n * 2));
  }
  const TSENS = {
    'PACKAGE': c => c.package, 'HOT CORE': c => Math.max(...c.cores), 'DELL CPU': c => c.dellCpu, 'WI-FI': c => c.wifi,
    'NVME': c => c.nvme, 'SODIMM': c => c.sodimm, 'AMBIENT': c => c.ambient, 'BATTERY': c => c.battTemp,
  };
  function tempSensorValue(name, smp) {
    if (name && name[0] === 'C' && /^C\d\d$/.test(name)) return smp.cores[+name.slice(1)];
    return (TSENS[name] || TSENS.PACKAGE)(smp);
  }
  function renderTemp(force) {
    const sel = ui.tempSensor;
    const val = tempSensorValue(sel, cur);
    const st = stOf('temp', sel === 'NVME' ? val - 0 : val);
    panel.dataset.st = st;
    if (force || !panel._built) {
      panel.replaceChildren(); panel._built = 'temp';
      panel.append(header('temp', st));
      const body = H('div', 'sqx-body'); panel.append(body);
      const L = bay('THERMAL GAUGE', 'A'); body.append(L);
      const gs = S('svg', { class: 'sqx-svg', viewBox: '0 0 236 300', preserveAspectRatio: 'xMidYMid meet' }); L.append(gs); L._svg = gs;
      const M = H('div', 'sqx-mid'); body.append(M);
      const hero = H('div', 'sqx-hero');
      const hn = H('b', 'sqx-hero-n', '--'); const hu = H('span', 'sqx-hero-u', '°C'); hero.append(hn, hu);
      const hr = H('div', 'sqx-hero-r'); hr.append(H('span', 'sqx-hero-k', 'TREND / MIN')); const dl = H('span', 'sqx-delta', 'STEADY'); hr.append(dl); hero.append(hr);
      M.append(hero);
      const cap = H('div', 'sqx-cap', ''); M.append(cap);
      const ctl = H('div', 'sqx-ctl');
      ctl.append(H('span', 'sqx-ctl-k', 'UNIT'));
      ctl.append(seg([['C', '°C'], ['F', '°F']], ui.unit, v => ui.unit = v));
      ctl.append(H('span', 'sqx-sp'));
      const bb = H('button', 'sqx-btn sqx-solo' + (ui.bands ? ' on' : '')); bb.type = 'button'; bb.append(H('i'), H('span', '', ui.bands ? 'BANDS ON' : 'BANDS OFF'));
      bb.addEventListener('click', e => { e.stopPropagation(); ui.bands = !ui.bands; renderDetail(true); });
      const bseg = H('div', 'sqx-seg'); bseg.append(bb); ctl.append(bseg);
      M.append(ctl);
      const list = H('div', 'sqx-list'); M.append(list);
      M.append(H('div', 'sqx-cap', 'CORE TEMPS · CLICK TO FOCUS'));
      const cores = H('div', 'sqx-cores'); M.append(cores);
      M._hn = hn; M._hu = hu; M._dl = dl; M._list = list; M._cores = cores; M._cap = cap;
      const Rb = historyBoard('temp', { title: 'TEMP HISTORY' }); body.append(Rb);
      panel._L = L; panel._M = M; panel._R = Rb;
    }
    panel.querySelector('.sqx-pill span:last-child').textContent = STN[st];
    const M = panel._M;
    M._hn.textContent = fU(val);
    M._hu.textContent = U();
    M._cap.textContent = (sel === 'PACKAGE' ? 'CPU PACKAGE' : 'SENSOR · ' + sel) + ' · TJMAX 100°C';
    const rate = MODE === 'warn' ? 2.6 : tempRate();
    const rateU = ui.unit === 'F' ? rate * 9 / 5 : rate;
    M._dl.className = 'sqx-delta' + (rate > 0.5 ? ' up' : rate < -0.5 ? ' down' : '');
    M._dl.textContent = Math.abs(rate) < 0.5 ? 'STEADY' : (rate > 0 ? '▲ +' : '▼ −') + Math.abs(rateU).toFixed(1) + '°/MIN';
    panel._L.querySelector('.sqx-bh span').textContent = sel === 'PACKAGE' ? 'THERMAL GAUGE' : 'GAUGE · ' + sel;
    drawTempGauge(panel._L._svg, val, st, rate);
    const hot = Math.max(...cur.cores);
    const rows = [['PACKAGE', cur.package], ['HOT CORE', hot], ['DELL CPU', cur.dellCpu], ['WI-FI', cur.wifi], ['NVME', cur.nvme], ['SODIMM', cur.sodimm], ['AMBIENT', cur.ambient], ['BATTERY', cur.battTemp]];
    M._list.replaceChildren();
    const LW = M._list.clientWidth || 250, RH = 17;
    const lsvg = S('svg', { width: '100%', height: rows.length * RH, viewBox: '0 0 ' + LW + ' ' + rows.length * RH, preserveAspectRatio: 'xMinYMin meet' });
    M._list.append(lsvg);
    rows.forEach(([k, v], i) => {
      const y = i * RH, kx = 92, vx = LW - 40, bx0 = kx + 6, bx1 = vx - 8;
      const isSel = k === sel || (k === 'HOT CORE' && sel === 'C' + pad2(cur.cores.indexOf(hot)) && false);
      if (k === sel) S('rect', { x: -3, y: y + 0.5, width: LW + 6, height: RH - 1, class: 'rowsel' }, lsvg);
      S('text', { x: 0, y: y + 12.5, class: 'lbl', fill: k === sel ? '#eafff6' : '#cfe3d9', 'font-size': 11.5, 'font-weight': k === sel ? 700 : 400 }, lsvg).textContent = k;
      const X = c => bx0 + clamp((c - 25) / 75, 0, 1) * (bx1 - bx0);
      for (let c = 25; c <= 100; c += 2.5) { const x = X(c); S('rect', { x: x.toFixed(1), y: y + 4.5, width: 2.2, height: 8, fill: '#0e221b' }, lsvg); }
      const sst = stOf('temp', v);
      for (let c = 25; c < v; c += 2.5) { const x = X(c); S('rect', { x: x.toFixed(1), y: y + 4.5, width: 2.2, height: 8, fill: COL[sst] }, lsvg); }
      if (ui.bands) for (const [tv, col] of [[70, '#c9d98a'], [85, '#f5b544'], [95, '#e07a62']]) { const x = X(tv); S('line', { x1: x, x2: x, y1: y + 2, y2: y + 15, stroke: col, 'stroke-width': 1, opacity: .85 }, lsvg); }
      S('text', { x: LW, y: y + 13, 'text-anchor': 'end', fill: sst === 'normal' ? '#e7f2ec' : COL[sst], 'font-size': 13, 'font-weight': 600 }, lsvg).textContent = fU(v) + '°';
      const hit = S('rect', { x: -3, y, width: LW + 6, height: RH, class: 'hit' }, lsvg);
      hit.addEventListener('click', e => { e.stopPropagation(); ui.tempSensor = k; renderDetail(true); });
    });
    M._cores.replaceChildren();
    cur.cores.forEach((v, i) => {
      const id = 'C' + pad2(i);
      const c = H('div', 'sqx-core' + (v === hot ? ' hot' : '') + (sel === id ? ' pin' : ''));
      c.append(H('span', 'cn', id), H('span', 'cv', fU(v) + '°'));
      c.title = 'Focus ' + id;
      c.addEventListener('click', e => { e.stopPropagation(); ui.tempSensor = id; renderDetail(true); });
      M._cores.append(c);
    });
    const nowT = Date.now() / 1000;
    let series = longHist('temp', ranges.temp, nowT, cur.package);
    if (MODE === 'warn') series = series.map((p, i) => ({ t: p.t, v: p.v + (88 - 46) * (0.55 + 0.45 * i / series.length) }));
    const off = val - cur.package;
    series = series.map(p => ({ t: p.t, v: ui.unit === 'F' ? toU(p.v + off) : p.v + off }));
    const bands = ui.bands ? (ui.unit === 'F' ? TH.temp.map(toU) : TH.temp) : null;
    const y = ui.unit === 'F' ? [86, 212] : [30, 100];
    const yt = ui.unit === 'F' ? [90, 120, 150, 180, 210] : [30, 50, 70, 90];
    panel._R.querySelector('.sqx-hh .t').textContent = sel + ' HISTORY';
    drawHistory(panel._R, 'temp', series, { y, th: bands, yticks: yt, unit: '°', sunit: '°' });
  }
  function drawTempGauge(s, temp, st, rate) {
    s.replaceChildren();
    const cx = 118, cy = 150, A0 = -135, A1 = 135;
    const ang = c => A0 + (clamp(c, 30, 100) - 30) / 70 * (A1 - A0);
    // outer bezel
    S('circle', { cx, cy, r: 108, fill: '#040c0a', stroke: '#2c4038', 'stroke-width': 1 }, s);
    S('circle', { cx, cy, r: 103, fill: 'none', stroke: '#16302a', 'stroke-width': 1 }, s);
    for (const a of [-135, -45, 45, 135]) { const [x, y] = polar(cx, cy, 105.5, a); S('circle', { cx: x, cy: y, r: 2.2, fill: '#0a1714', stroke: '#5d7a6e', 'stroke-width': .8 }, s); }
    // zone bands
    const zones = [[30, 70, '#3fd8a4'], [70, 85, '#c9d98a'], [85, 95, '#f5b544'], [95, 100, '#e07a62']];
    for (const [a, b, col] of zones) S('path', { d: arcPath(cx, cy, 92, ang(a) + 0.6, ang(b) - 0.6), fill: 'none', stroke: col, 'stroke-width': 7, opacity: !ui.bands ? .25 : temp >= a ? .95 : .28 }, s);
    // segmented inner ring
    const N = 56;
    for (let i = 0; i < N; i++) {
      const c = 30 + (i + 0.5) / N * 70; const a = ang(c);
      const on = c <= temp;
      const col = c >= 95 ? '#e07a62' : c >= 85 ? '#f5b544' : c >= 70 ? '#c9d98a' : '#3fd8a4';
      const [x0, y0] = polar(cx, cy, 72, a), [x1, y1] = polar(cx, cy, 84, a);
      S('line', { x1: x0, y1: y0, x2: x1, y2: y1, stroke: on ? col : '#10261e', 'stroke-width': 4.2 }, s);
    }
    // ticks + labels
    for (let c = 30; c <= 100; c += 5) { const a = ang(c), maj = c % 10 === 0; const [x0, y0] = polar(cx, cy, maj ? 60 : 64, a), [x1, y1] = polar(cx, cy, 68, a); S('line', { x1: x0, y1: y0, x2: x1, y2: y1, class: 'tick' + (maj ? ' maj' : '') }, s);
      if (maj) { const [tx, ty] = polar(cx, cy, 51, a); S('text', { x: tx, y: ty + 3.5, 'text-anchor': 'middle', class: 'lbl-s' }, s).textContent = fU(c); } }
    // threshold labels outside band
    for (const [c, col] of [[70, '#c9d98a'], [85, '#f5b544'], [95, '#e07a62']]) { const a = ang(c); const [x0, y0] = polar(cx, cy, 96, a), [x1, y1] = polar(cx, cy, 101, a); S('line', { x1: x0, y1: y0, x2: x1, y2: y1, stroke: col, 'stroke-width': 2 }, s); }
    // needle
    const a = ang(temp);
    const [nx, ny] = polar(cx, cy, 70, a), [bx, by] = polar(cx, cy, -12, a);
    S('line', { x1: bx, y1: by, x2: nx, y2: ny, class: 'g-needle' }, s);
    S('circle', { cx, cy, r: 7, fill: '#07110f', stroke: '#e7f2ec', 'stroke-width': 1.2 }, s);
    S('circle', { cx, cy, r: 2.5, fill: COL[st] }, s);
    // breathing halo ring
    S('circle', { cx, cy, r: 15, fill: 'none', stroke: COL[st], 'stroke-width': 1, class: 'breath' }, s);
    // digital readout under gauge
    S('text', { x: cx - 6, y: 262, 'text-anchor': 'middle', fill: COL[st], 'font-size': 30, 'font-family': 'DSEG7, monospace' }, s).textContent = fU(temp);
    S('text', { x: cx + 34, y: 262, fill: '#9fbcb0', 'font-size': 13 }, s).textContent = U();
    S('text', { x: cx, y: 284, 'text-anchor': 'middle', class: 'lbl' }, s).textContent = 'SCALE ' + fU(30) + '–' + fU(100) + U() + ' · ' + STN[st];
  }

  // ---------- shared loop ----------
  function renderDetail(force) {
    const k = detectOpen();
    if (!k) { shownKey = null; return; }
    ensurePanel();
    if (shownKey !== k) { force = true; panel._built = null; shownKey = k; }
    panel.dataset.k = k;
    if (!cur) return;
    ({ temp: renderTemp, fan: renderFan, disk: renderDisk, load: renderLoad, batt: renderBatt, mem: renderMem }[k] || renderTemp)(force);
  }
  function renderAll() { renderMinis(); renderDetail(false); }

  // placeholders replaced below
  // ---------- FAN ----------
  function fanState(rpm) { return !rpm ? 'normal' : stOf('fan', rpm); }
  function renderFan(force) {
    const rpm = cur.fanCpu || 0, vrpm = cur.fanVideo || 0;
    const sel = ui.fanSel;
    const shown = sel === 'video' ? vrpm : sel === 'dual' ? Math.max(rpm, vrpm) : rpm;
    const st = fanState(Math.max(rpm, vrpm));
    panel.dataset.st = st;
    if (force || !panel._built) {
      panel.replaceChildren(); panel._built = 'fan';
      panel.append(header('fan', st));
      const body = H('div', 'sqx-body'); panel.append(body);
      const L = bay('CPU FAN IMPELLER', 'A'); body.append(L);
      const gs = S('svg', { class: 'sqx-svg', viewBox: '0 0 250 300', preserveAspectRatio: 'xMidYMid meet' }); L.append(gs); L._svg = gs;
      const M = H('div', 'sqx-mid'); body.append(M);
      const hero = H('div', 'sqx-hero');
      hero.append(H('b', 'sqx-hero-n', '--'), H('span', 'sqx-hero-u', 'RPM'));
      const hr = H('div', 'sqx-hero-r'); hr.append(H('span', 'sqx-hero-k', 'CPU FAN · MAX 4800')); const dl = H('span', 'sqx-delta', ''); hr.append(dl); hero.append(hr);
      M.append(hero);
      const ctl = H('div', 'sqx-ctl');
      ctl.append(seg([['cpu', 'CPU'], ['video', 'VIDEO'], ['dual', 'DUAL']], sel, v => ui.fanSel = v));
      ctl.append(H('span', 'sqx-sp'));
      ctl.append(seg([['rpm', 'RPM'], ['pct', '%']], ui.fanMode, v => ui.fanMode = v));
      M.append(ctl);
      const fans = H('div', 'sqx-fans'); M.append(fans);
      M.append(H('div', 'sqx-cap', 'FAN vs PACKAGE TEMP · LIVE CURVE'));
      const cv = H('div', 'sqx-curve'); const cs = S('svg', {}); cv.append(cs); M.append(cv);
      M._hero = hero; M._dl = dl; M._fans = fans; M._cs = cs; M._cv = cv;
      const Rb = historyBoard('fan', { title: 'FAN + TEMP', legend: [['', 'CPU FAN RPM'], ['', 'PACKAGE °C']] }); body.append(Rb);
      panel._L = L; panel._M = M; panel._R = Rb;
    }
    const idle = !rpm && !vrpm;
    panel.querySelector('.sqx-pill span:last-child').textContent = idle ? 'IDLE · FANS STOPPED' : STN[st];
    const M = panel._M;
    const pct = v => Math.round(v / FAN_MAX * 100);
    const heroN = M._hero.querySelector('.sqx-hero-n'), heroU = M._hero.querySelector('.sqx-hero-u');
    if (ui.fanMode === 'pct') { heroN.textContent = f0(pct(shown)); heroU.textContent = '%'; }
    else { heroN.textContent = f0(shown); heroU.textContent = 'RPM'; }
    M._hero.querySelector('.sqx-hero-r').style && 0; M._hero.querySelector('.sqx-hero-k').textContent = sel === 'video' ? 'VIDEO FAN' : sel === 'dual' ? 'BOTH FANS' : 'CPU FAN';
    M._dl.textContent = ui.fanMode === 'pct' ? f0(shown) + ' RPM' : pct(shown) + '% OF MAX';
    panel._L.querySelector('.sqx-bh span').textContent = sel === 'dual' ? 'DUAL IMPELLERS' : sel === 'video' ? 'VIDEO FAN IMPELLER' : 'CPU FAN IMPELLER';
    if (sel === 'dual') drawDualBay(panel._L._svg, rpm, vrpm, st); else drawImpellerBay(panel._L._svg, shown, vrpm, st, sel);
    M._fans.replaceChildren();
    for (const [id, nm, v] of [['cpu', 'CPU FAN', rpm], ['video', 'VIDEO FAN', vrpm]]) {
      const c = H('div', 'sqx-fcard' + (sel === id || sel === 'dual' ? ' on' : ''));
      const top = H('div', 'sqx-fcard-top'); const kk = H('span', 'k'); kk.append(H('i'), document.createTextNode(nm)); top.append(kk, H('span', 's', v ? 'RUNNING' : 'STOPPED')); c.append(top);
      const vv = H('div', 'sqx-fcard-v');
      if (ui.fanMode === 'pct') vv.append(H('b', '', f0(pct(v))), H('small', '', ' %')); else vv.append(H('b', '', f0(v)), H('small', '', ' RPM'));
      c.append(vv);
      const bs = S('svg', { class: 'sqx-fbar', viewBox: '0 0 200 10', preserveAspectRatio: 'none' });
      for (let i = 0; i < 40; i++) S('rect', { x: i * 5, y: 0, width: 3.4, height: 10, fill: i < Math.round(v / FAN_MAX * 40) ? '#3fd8a4' : '#0e221b' }, bs);
      for (const [tv, col] of [[3600, '#c9d98a'], [4100, '#f5b544'], [4500, '#e07a62']]) { const x = tv / FAN_MAX * 200; S('line', { x1: x, x2: x, y1: -1, y2: 11, stroke: col, 'stroke-width': 1.4 }, bs); }
      c.append(bs);
      c.addEventListener('click', e => { e.stopPropagation(); ui.fanSel = id; renderDetail(true); });
      M._fans.append(c);
    }
    drawFanCurve(M._cs, M._cv, shown);
    const nowT = Date.now() / 1000;
    let series = longHist('fan', ranges.fan, nowT, rpm);
    if (sel === 'video') series = series.map(p => ({ ...p, v: p.v ? Math.max(0, p.v + (vrpm - rpm)) : 0 }));
    if (ui.fanMode === 'pct') series = series.map(p => ({ ...p, v: p.v == null ? null : p.v / FAN_MAX * 100 }));
    const pc = ui.fanMode === 'pct';
    panel._R.querySelector('.sqx-hh .t').textContent = (sel === 'video' ? 'VIDEO' : 'CPU FAN') + (pc ? ' % + TEMP' : ' RPM');
    drawHistory(panel._R, 'fan', series, { y: pc ? [0, 100] : [0, FAN_MAX], th: pc ? TH.fan.map(v => v / FAN_MAX * 100) : TH.fan, yticks: pc ? [0, 25, 50, 75, 100] : [0, 1600, 3200, 4800], temp: true, yTemp: [30, 100], yTempTicks: [], rightAxis: true, sunit: pc ? '%' : '' });
  }
  function drawDualBay(s, rpm, vrpm, st) {
    s.replaceChildren();
    S('rect', { x: 8, y: 8, width: 234, height: 236, fill: '#040c0a', stroke: '#2c4038', 'stroke-width': 1 }, s);
    for (const [x, y] of [[18, 18], [232, 18], [18, 234], [232, 234]]) S('circle', { cx: x, cy: y, r: 3.4, class: 'imp-screw' }, s);
    const items = [['cpu', 'CPU FAN', rpm, 78], ['video', 'VIDEO FAN', vrpm, 172]];
    for (const [which, nm, v, cy] of items) {
      const cx = 78, R = 50;
      const A0 = -140, A1 = 140;
      const ang = r => A0 + clamp(r / FAN_MAX, 0, 1) * (A1 - A0);
      S('path', { d: arcPath(cx, cy, R, A0, A1), fill: 'none', stroke: '#0d211a', 'stroke-width': 4 }, s);
      if (v > 0) S('path', { d: arcPath(cx, cy, R, A0, Math.max(A0 + .5, ang(v))), fill: 'none', stroke: COL[st], 'stroke-width': 4 }, s);
      S('circle', { cx, cy, r: 42, fill: '#020605', stroke: '#2c4038', 'stroke-width': 1 }, s);
      const rot = impeller(s, cx, cy, 39, 13, 'sqx-rotor');
      rotors.push({ el: rot, which, cx, cy });
      rot.setAttribute('transform', 'rotate(' + rotorAngle[which].toFixed(2) + ' ' + cx + ' ' + cy + ')');
      S('text', { x: 142, y: cy - 8, class: 'lbl', fill: '#cfe3d9' }, s).textContent = nm;
      S('text', { x: 142, y: cy + 20, fill: COL[st], 'font-size': 24, 'font-family': 'DSEG7, monospace' }, s).textContent = ui.fanMode === 'pct' ? f0(v / FAN_MAX * 100) : f0(v);
      S('text', { x: 206, y: cy + 20, fill: '#9fbcb0', 'font-size': 11 }, s).textContent = ui.fanMode === 'pct' ? '%' : 'RPM';
      S('text', { x: 142, y: cy + 36, class: 'lbl-s' }, s).textContent = v ? 'RUNNING' : 'STOPPED';
    }
    S('text', { x: 125, y: 288, 'text-anchor': 'middle', class: 'lbl' }, s).textContent = 'EACH IMPELLER SPINS AT ITS REAL RPM';
  }
  function drawImpellerBay(s, rpm, vrpm, st, which) {
    which = which === 'video' ? 'video' : 'cpu';
    s.replaceChildren();
    const cx = 125, cy = 126, R = 100;
    S('rect', { x: 8, y: 8, width: 234, height: 236, fill: '#040c0a', stroke: '#2c4038', 'stroke-width': 1 }, s);
    S('rect', { x: 13, y: 13, width: 224, height: 226, fill: 'none', stroke: '#16302a', 'stroke-width': 1 }, s);
    for (const [x, y] of [[18, 18], [232, 18], [18, 234], [232, 234]]) { S('circle', { cx: x, cy: y, r: 3.4, class: 'imp-screw' }, s); S('line', { x1: x - 2, y1: y, x2: x + 2, y2: y, stroke: '#6d8f81', 'stroke-width': .8 }, s); }
    const A0 = -140, A1 = 140;
    const ang = r => A0 + clamp(r / FAN_MAX, 0, 1) * (A1 - A0);
    S('path', { d: arcPath(cx, cy, R, A0, A1), fill: 'none', stroke: '#0d211a', 'stroke-width': 6 }, s);
    if (rpm > 0) S('path', { d: arcPath(cx, cy, R, A0, Math.max(A0 + .5, ang(rpm))), fill: 'none', stroke: COL[st], 'stroke-width': 6 }, s);
    for (let r = 0; r <= FAN_MAX; r += 400) { const a = ang(r), maj = r % 800 === 0; const [x0, y0] = polar(cx, cy, maj ? 89 : 91.5, a), [x1, y1] = polar(cx, cy, 95, a); S('line', { x1: x0, y1: y0, x2: x1, y2: y1, class: 'tick' + (maj ? ' maj' : '') }, s);
      if (maj) { const [tx, ty] = polar(cx, cy, 81, a); S('text', { x: tx, y: ty + 3, 'text-anchor': 'middle', class: 'lbl-s', 'font-size': 9 }, s).textContent = r ? (r / 1000).toFixed(1) + 'K' : '0'; } }
    for (const [r, col] of [[3600, '#c9d98a'], [4100, '#f5b544'], [4500, '#e07a62']]) { const a = ang(r); const [x0, y0] = polar(cx, cy, 103, a), [x1, y1] = polar(cx, cy, 108, a); S('line', { x1: x0, y1: y0, x2: x1, y2: y1, stroke: col, 'stroke-width': 2 }, s); }
    S('circle', { cx, cy, r: 73, fill: '#020605', stroke: '#2c4038', 'stroke-width': 1.2 }, s);
    S('circle', { cx, cy, r: 69, fill: 'none', stroke: '#16302a', 'stroke-width': 1 }, s);
    const rot = impeller(s, cx, cy, 68, 13, 'sqx-rotor');
    rotors.push({ el: rot, which, cx, cy });
    rot.setAttribute('transform', 'rotate(' + rotorAngle[which].toFixed(2) + ' ' + cx + ' ' + cy + ')');
    S('text', { x: cx, y: 270, 'text-anchor': 'middle', fill: COL[st], 'font-size': 26, 'font-family': 'DSEG7, monospace' }, s).textContent = ui.fanMode === 'pct' ? f0(rpm / FAN_MAX * 100) : f0(rpm);
    S('text', { x: cx + 40, y: 270, fill: '#9fbcb0', 'font-size': 12 }, s).textContent = ui.fanMode === 'pct' ? '%' : 'RPM';
    S('text', { x: cx, y: 288, 'text-anchor': 'middle', class: 'lbl' }, s).textContent = rpm ? 'SPIN ∝ REAL RPM · ' + Math.round(rpm / FAN_MAX * 100) + '%' : 'FAN STOPPED · IDLE';
  }
  function drawFanCurve(svg, box, shown) {
    svg.replaceChildren();
    const W = box.clientWidth || 240, Hh = box.clientHeight || 90;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + Hh);
    const L = 36, R = W - 8, T = 8, B = Hh - 18;
    const X = t => L + clamp((t - 30) / 70, 0, 1) * (R - L);
    const Y = r => B - clamp(r / FAN_MAX, 0, 1) * (B - T);
    for (let i = 0; i <= 10; i++) for (let j = 0; j <= 4; j++) S('circle', { cx: L + (R - L) * i / 10, cy: T + (B - T) * j / 4, r: .8, class: 'grid-dot' }, svg);
    const curve = [[30, 0], [44.9, 0], [45, 2750], [55, 3300], [65, 3800], [75, 4200], [85, 4550], [95, 4800], [100, 4800]];
    S('polyline', { points: curve.map(([t, r]) => X(t).toFixed(1) + ',' + Y(r).toFixed(1)).join(' '), fill: 'none', stroke: '#5d7a6e', 'stroke-width': 1.4, 'stroke-dasharray': '4 3' }, svg);
    for (const v of [0, 2400, 4800]) S('text', { x: L - 5, y: Y(v) + 3.5, 'text-anchor': 'end', class: 'axt' }, svg).textContent = v;
    for (const t of [30, 50, 70, 90]) S('text', { x: X(t), y: Hh - 5, 'text-anchor': 'middle', class: 'axt' }, svg).textContent = t + '°';
    const px = X(cur.package), py = Y(cur.fanCpu || 0);
    S('line', { x1: px, x2: px, y1: T, y2: B, class: 'head-line' }, svg);
    S('circle', { cx: px, cy: py, r: 7, fill: 'none', stroke: '#3fd8a4', class: 'breath' }, svg);
    S('rect', { x: px - 3.5, y: py - 3.5, width: 7, height: 7, fill: '#eafff6', stroke: '#3fd8a4' }, svg);
    S('line', { x1: L, x2: R, y1: B, y2: B, class: 'hair' }, svg);
  }

  // ---------- DISK ----------
  function renderDisk(force) {
    const used = cur.diskUsedGB / (cur.diskUsedGB + cur.diskFreeGB) * 100;
    const st = stOf('disk', used);
    panel.dataset.st = st;
    if (force || !panel._built) {
      panel.replaceChildren(); panel._built = 'disk';
      panel.append(header('disk', st));
      const body = H('div', 'sqx-body'); panel.append(body);
      const L = bay('NVME STORAGE BAY', 'A'); body.append(L);
      const gs = S('svg', { class: 'sqx-svg', viewBox: '0 0 222 300', preserveAspectRatio: 'xMidYMid meet' }); L.append(gs); L._svg = gs;
      const M = H('div', 'sqx-mid'); body.append(M);
      const hero = H('div', 'sqx-hero');
      hero.append(H('b', 'sqx-hero-n', '--'), H('span', 'sqx-hero-u', '%'));
      const hr = H('div', 'sqx-hero-r'); hr.append(H('span', 'sqx-hero-k', 'ROOT FILESYSTEM')); const dl = H('span', 'sqx-delta', ''); hr.append(dl); hero.append(hr);
      M.append(hero);
      const ctl = H('div', 'sqx-ctl'); ctl.append(seg([['usage', 'USAGE'], ['io', 'LIVE I/O']], ui.diskView, v => ui.diskView = v));  M.append(ctl);
      const io = H('div', 'sqx-io'); M.append(io);
      M.append(H('div', 'sqx-cap', 'LIVE I/O ACTIVITY · LAST 90 S'));
      const act = H('div', 'sqx-curve sqx-iohist'); const as = S('svg', {}); act.append(as); M.append(act);
      const kv = H('div', 'sqx-stats'); M.append(kv);
      M._hero = hero; M._dl = dl; M._io = io; M._as = as; M._act = act; M._kv = kv;
      const Rb = historyBoard('disk', { title: 'I/O + USAGE', legend: [['', 'READ MB/S'], ['', 'WRITE MB/S']] }); body.append(Rb); M._lg = Rb.querySelector('.sqx-legend');
      panel._L = L; panel._M = M; panel._R = Rb;
    }
    panel.querySelector('.sqx-pill span:last-child').textContent = STN[st];
    const M = panel._M;
    const ioView = ui.diskView === 'io';
    const rd0 = cur.rdMBs || 0, wr0 = cur.wrMBs || 0;
    if (ioView) {
      const tot = rd0 + wr0;
      M._hero.querySelector('.sqx-hero-n').textContent = tot < 10 ? tot.toFixed(1) : f0(tot);
      M._hero.querySelector('.sqx-hero-u').textContent = 'MB/S';
      M._hero.querySelector('.sqx-hero-k').textContent = 'LIVE THROUGHPUT';
      M._dl.textContent = f0(used) + '% USED';
    } else {
      M._hero.querySelector('.sqx-hero-n').textContent = f0(used);
      M._hero.querySelector('.sqx-hero-u').textContent = '%';
      M._hero.querySelector('.sqx-hero-k').textContent = 'ROOT FILESYSTEM';
      M._dl.textContent = f0(cur.diskFreeGB) + ' GB FREE';
    }
    panel._L.querySelector('.sqx-bh span').textContent = ioView ? 'NVME I/O BAY' : 'NVME STORAGE BAY';
    if (ioView) drawDiskIoBay(panel._L._svg, st); else drawDiskBay(panel._L._svg, used, st);
    const rd = cur.rdMBs || 0, wr = cur.wrMBs || 0;
    M._io.replaceChildren();
    const mx = Math.max(5, rd, wr);
    for (const [nm, v, col] of [['READ', rd, '#8fd8ff'], ['WRITE', wr, '#3fd8a4']]) {
      const c = H('div', 'sqx-iorow' + (ioView ? ' on' : ''));
      c.append(H('span', 'k', nm));
      c.addEventListener('click', e => { e.stopPropagation(); ui.diskView = 'io'; renderDetail(true); });
      const vv = H('span', 'v'); vv.append(H('b', '', v < 10 ? v.toFixed(2) : v.toFixed(1)), H('small', '', ' MB/S')); c.append(vv);
      const bs = S('svg', { class: 'sqx-fbar', viewBox: '0 0 200 12', preserveAspectRatio: 'none' });
      const n = 40, on = Math.round(v / mx * n * (v > 0 ? 1 : 0));
      for (let i = 0; i < n; i++) S('rect', { x: i * 5, y: 0, width: 3.4, height: 12, fill: i < Math.max(on, v > 0.005 ? 1 : 0) ? col : '#0e221b' }, bs);
      c.append(bs);
      M._io.append(c);
    }
    drawIoStrip(M._as, M._act);
    M._kv.replaceChildren();
    const cells = [['IOPS', f0(cur.iops)], ['BUSY', f0(cur.diskBusy) + '%'], ['NVME TEMP', f0(cur.nvme) + '°C']];
    for (const [k, v] of cells) { const d = H('div', 'sqx-stat'); d.append(H('span', 'k', k), H('span', 'v', v)); M._kv.append(d); }
    const nowT = Date.now() / 1000;
    let series = longHist('disk', ranges.disk, nowT, null);
    if (ioView) {
      const top = Math.max(5, ...series.map(p => Math.max(p.v || 0, p.v2 || 0))) * 1.15;
      panel._R.querySelector('.sqx-hh .t').textContent = 'READ / WRITE MB/S';
      drawHistory(panel._R, 'disk', series, { y: [0, top], yticks: [0, Math.round(top / 2), Math.round(top)], bars2: true, sunit: '', fmt: v => v < 10 ? v.toFixed(1) : f0(v), peakLabel: 'PEAK WR', statKey: 'v2' });
    } else {
      series = series.map(p => ({ t: p.t, v: p.used }));
      panel._R.querySelector('.sqx-hh .t').textContent = 'ROOT USAGE %';
      if (M._lg) M._lg.replaceChildren(Object.assign(H('span', '', 'ROOT USED % · THRESHOLDS 75 / 85 / 93')));
      drawHistory(panel._R, 'disk', series, { y: [0, 100], th: TH.disk, yticks: [0, 25, 50, 75, 100], sunit: '%', area: true });
    }
  }
  function drawDiskIoBay(s, st) {
    s.replaceChildren();
    S('rect', { x: 14, y: 10, width: 194, height: 236, fill: '#040c0a', stroke: '#2c4038', 'stroke-width': 1 }, s);
    S('rect', { x: 19, y: 15, width: 184, height: 226, fill: 'none', stroke: '#16302a', 'stroke-width': 1 }, s);
    for (const [x, y] of [[24, 20], [198, 20], [24, 236], [198, 236]]) S('circle', { cx: x, cy: y, r: 3.2, class: 'imp-screw' }, s);
    S('text', { x: 111, y: 36, 'text-anchor': 'middle', class: 'lbl' }, s).textContent = 'NVME I/O · READ / WRITE';
    const top = Math.max(5, ...samples.map(x => Math.max(x.rdMBs || 0, x.wrMBs || 0))) * 1.1;
    const cols = [['READ', cur.rdMBs || 0, '#8fd8ff', 62], ['WRITE', cur.wrMBs || 0, '#3fd8a4', 132]];
    for (const [nm, v, col, x] of cols) {
      const T = 52, B = 214, n = 24;
      S('rect', { x: x - 6, y: T - 6, width: 40, height: B - T + 12, fill: '#020605', stroke: '#1c3a30' }, s);
      const lit = Math.round(clamp(v / top, 0, 1) * n);
      for (let i = 0; i < n; i++) { const sh = (B - T) / n; S('rect', { x, y: B - (i + 1) * sh + 1, width: 28, height: sh - 2, fill: i < lit ? col : '#0e221b', opacity: i < lit ? .9 : 1 }, s); }
      S('text', { x: x + 14, y: 230, 'text-anchor': 'middle', class: 'lbl-s', fill: col }, s).textContent = nm;
    }
    const io = (cur.rdMBs || 0) + (cur.wrMBs || 0);
    S('text', { x: 100, y: 262, 'text-anchor': 'middle', fill: COL[st], 'font-size': 24, 'font-family': 'DSEG7, monospace' }, s).textContent = io < 10 ? io.toFixed(1) : f0(io);
    S('text', { x: 146, y: 262, fill: '#9fbcb0', 'font-size': 12 }, s).textContent = 'MB/S';
    S('text', { x: 111, y: 284, 'text-anchor': 'middle', class: 'lbl' }, s).textContent = 'IOPS ' + f0(cur.iops) + ' · BUSY ' + f0(cur.diskBusy) + '%';
  }
  function drawDiskBay(s, used, st) {
    s.replaceChildren();
    // machined drive bay: chassis with platter stack seen from the side + activity column
    S('rect', { x: 14, y: 10, width: 194, height: 236, fill: '#040c0a', stroke: '#2c4038', 'stroke-width': 1 }, s);
    S('rect', { x: 19, y: 15, width: 184, height: 226, fill: 'none', stroke: '#16302a', 'stroke-width': 1 }, s);
    for (const [x, y] of [[24, 20], [198, 20], [24, 236], [198, 236]]) S('circle', { cx: x, cy: y, r: 3.2, class: 'imp-screw' }, s);
    S('text', { x: 111, y: 36, 'text-anchor': 'middle', class: 'lbl' }, s).textContent = 'SK HYNIX PVC10 · 1 TB';
    // capacity column: 20 segments = 5% each
    const x0 = 40, w = 96, top = 48, bot = 226, n = 20, gap = 2.2;
    const sh = (bot - top - gap * (n - 1)) / n;
    S('rect', { x: x0 - 6, y: top - 6, width: w + 12, height: bot - top + 12, fill: '#020605', stroke: '#1c3a30', 'stroke-width': 1 }, s);
    const on = used / 100 * n;
    for (let i = 0; i < n; i++) {
      const y = bot - sh - i * (sh + gap);
      const pct = (i + 1) * 5;
      const col = pct > 93 ? '#e07a62' : pct > 85 ? '#f5b544' : pct > 75 ? '#c9d98a' : COL[st];
      const fill = i < Math.floor(on) ? col : '#0e221b';
      S('rect', { x: x0, y, width: w, height: sh, fill, opacity: i < Math.floor(on) ? .9 : 1 }, s);
      if (i === Math.floor(on) && on % 1 > 0.05) S('rect', { x: x0, y, width: w * (on % 1), height: sh, fill: col, opacity: .9 }, s);
      S('line', { x1: x0 + w + 8, x2: x0 + w + 13, y1: y + sh / 2, y2: y + sh / 2, class: 'tick' }, s);
    }
    for (const p of [0, 25, 50, 75, 100]) { const y = bot - (bot - top) * p / 100; S('text', { x: x0 + w + 17, y: y + 3.5, class: 'lbl-s' }, s).textContent = p; }
    for (const [p, col] of [[75, '#c9d98a'], [85, '#f5b544'], [93, '#e07a62']]) { const y = bot - (bot - top) * p / 100; S('line', { x1: x0 - 4, x2: x0 + w + 4, y1: y, y2: y, stroke: col, 'stroke-width': 1, 'stroke-dasharray': '3 2' }, s); }
    // activity LED column
    const io = (cur.rdMBs || 0) + (cur.wrMBs || 0);
    S('text', { x: 111, y: 262, 'text-anchor': 'middle', fill: COL[st], 'font-size': 24, 'font-family': 'DSEG7, monospace' }, s).textContent = f0(cur.diskUsedGB);
    S('text', { x: 146, y: 262, fill: '#9fbcb0', 'font-size': 12 }, s).textContent = 'GB USED';
    S('text', { x: 111, y: 284, 'text-anchor': 'middle', class: 'lbl' }, s).textContent = f0(cur.diskFreeGB) + ' GB FREE · ' + (io > 0.05 ? 'ACTIVE' : 'IDLE');
  }
  function drawIoStrip(svg, box) {
    svg.replaceChildren();
    const W = box.clientWidth || 240, Hh = box.clientHeight || 70;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + Hh);
    const L = 30, R = W - 6, T = 6, B = Hh - 16;
    const m = samples.length;
    const top = Math.max(5, ...samples.map(s => Math.max(s.rdMBs || 0, s.wrMBs || 0))) * 1.1;
    for (let i = 0; i <= 12; i++) for (let j = 0; j <= 3; j++) S('circle', { cx: L + (R - L) * i / 12, cy: T + (B - T) * j / 3, r: .8, class: 'grid-dot' }, svg);
    const bw = (R - L) / m * 0.38;
    samples.forEach((s, i) => {
      const x = L + (R - L) * (i + 0.5) / m;
      const hr = (s.rdMBs || 0) / top * (B - T), hw = (s.wrMBs || 0) / top * (B - T);
      S('rect', { x: x - bw - .3, y: B - hr, width: bw, height: Math.max(hr, .6), fill: '#8fd8ff', opacity: .85 }, svg);
      S('rect', { x: x + .3, y: B - hw, width: bw, height: Math.max(hw, .6), fill: '#3fd8a4', opacity: .9 }, svg);
    });
    const ci = idx; const cxp = L + (R - L) * (ci + 0.5) / m;
    S('line', { x1: cxp, x2: cxp, y1: T, y2: B, class: 'head-line' }, svg);
    S('text', { x: L - 5, y: T + 8, 'text-anchor': 'end', class: 'axt' }, svg).textContent = top.toFixed(0);
    S('text', { x: L - 5, y: B + 3, 'text-anchor': 'end', class: 'axt' }, svg).textContent = '0';
    S('text', { x: L, y: Hh - 3, class: 'axt' }, svg).textContent = '−90 S';
    S('text', { x: R, y: Hh - 3, 'text-anchor': 'end', class: 'axt' }, svg).textContent = 'NOW';
    S('line', { x1: L, x2: R, y1: B, y2: B, class: 'hair' }, svg);
  }

  // ---------- LOAD ----------
  function renderLoad(force) {
    const l = cpuLoad();
    const st = stOf('load', l);
    panel.dataset.st = st;
    if (force || !panel._built) {
      panel.replaceChildren(); panel._built = 'load';
      panel.append(header('load', st));
      const body = H('div', 'sqx-body'); panel.append(body);
      const L = bay('16 THREAD ACTIVITY', 'A'); body.append(L);
      const mx = H('div', 'sqx-mx'); L.append(mx); L._mx = mx;
      const M = H('div', 'sqx-mid'); body.append(M);
      const hero = H('div', 'sqx-hero');
      hero.append(H('b', 'sqx-hero-n', '--'), H('span', 'sqx-hero-u', '%'));
      const hr = H('div', 'sqx-hero-r'); hr.append(H('span', 'sqx-hero-k', 'ALL 16 THREADS')); const dl = H('span', 'sqx-delta', ''); hr.append(dl); hero.append(hr);
      M.append(hero);
      const ctl = H('div', 'sqx-ctl'); ctl.append(seg([['core', 'PER-THREAD'], ['agg', 'AGGREGATE']], ui.loadView, v => ui.loadView = v));  M.append(ctl);
      M.append(H('div', 'sqx-cap', 'LOAD AVERAGE · RUNNABLE TASKS'));
      const la = H('div', 'sqx-stats sqx-la'); M.append(la);
      M.append(H('div', 'sqx-cap', 'THREAD CLOCK · MHZ'));
      const fq = H('div', 'sqx-curve sqx-freq'); const fs = S('svg', {}); fq.append(fs); M.append(fq);
      const kv = H('div', 'sqx-stats'); M.append(kv);
      M._hero = hero; M._dl = dl; M._la = la; M._fs = fs; M._fq = fq; M._kv = kv;
      const Rb = historyBoard('load', { title: 'CPU BUSY HISTORY' }); body.append(Rb);
      panel._L = L; panel._M = M; panel._R = Rb;
    }
    panel.querySelector('.sqx-pill span:last-child').textContent = STN[st];
    const mx = panel._L._mx; mx.replaceChildren();
    const pc = cur.perCore || [];
    const busiest = pc.indexOf(Math.max(...pc));
    pc.forEach((v, i) => {
      const c = H('div', 'sqx-mc' + (i === busiest ? ' busy' : '') + (ui.loadPin === i ? ' pin' : ''));
      c.addEventListener('click', e => { e.stopPropagation(); ui.loadPin = ui.loadPin === i ? null : i; renderDetail(true); });
      // CSP blocks inline styles: use SVG fill instead
      const sv = S('svg', { class: 'mc-svg', viewBox: '0 0 10 100', preserveAspectRatio: 'none' });
      const hgt = clamp(v, 0, 100);
      S('rect', { x: 0, y: 100 - hgt, width: 10, height: hgt, fill: '#3fd8a4', opacity: .28 }, sv);
      S('rect', { x: 0, y: 100 - hgt, width: 10, height: 1.2, fill: '#3fd8a4', opacity: .9 }, sv);
      c.append(sv);
      c.append(H('span', 'n', 'T' + pad2(i)), H('span', 'p', f0(v) + '%'));
      if (cur.freq && cur.freq[i] != null) c.append(H('span', 'f', f0(cur.freq[i])));
      mx.append(c);
    });
    const M = panel._M;
    const pin = ui.loadPin;
    if (pin != null && pc[pin] != null) {
      M._hero.querySelector('.sqx-hero-n').textContent = f0(pc[pin]);
      M._hero.querySelector('.sqx-hero-k').textContent = 'THREAD T' + pad2(pin) + ' PINNED';
      M._dl.textContent = (cur.freq && cur.freq[pin] != null ? f0(cur.freq[pin]) + ' MHz' : '') ;
    } else {
      M._hero.querySelector('.sqx-hero-n').textContent = f0(l);
      M._hero.querySelector('.sqx-hero-k').textContent = ui.loadView === 'agg' ? 'AGGREGATE · 16 THREADS' : 'ALL 16 THREADS';
      M._dl.textContent = 'BUSIEST T' + pad2(busiest) + ' · ' + f0(pc[busiest]) + '%';
    }
    panel._L.querySelector('.sqx-bh span').textContent = ui.loadView === 'agg' ? 'AGGREGATE ACTIVITY' : '16 THREAD ACTIVITY';
    mx.classList.toggle('agg', ui.loadView === 'agg');
    M._la.replaceChildren();
    ['1 MIN', '5 MIN', '15 MIN'].forEach((k, i) => { const d = H('div', 'sqx-stat'); d.append(H('span', 'k', k), H('span', 'v', cur.loadavg[i].toFixed(2))); M._la.append(d); });
    drawFreq(M._fs, M._fq);
    M._kv.replaceChildren();
    const fr = cur.freq || [];
    const avgF = fr.length ? fr.reduce((a, b) => a + b, 0) / fr.length : 0;
    for (const [k, v] of [['AVG CLOCK', f0(avgF) + ' MHz'], ['THREADS', '16'], ['LOAD/THREAD', (cur.loadavg[0] / 16).toFixed(2)]]) { const d = H('div', 'sqx-stat'); d.append(H('span', 'k', k), H('span', 'v', v)); M._kv.append(d); }
    const nowT = Date.now() / 1000;
    let ls = longHist('load', ranges.load, nowT, l);
    if (pin != null && pc[pin] != null) {
      const d = pc[pin] - l;
      ls = ls.map((p, i) => ({ t: p.t, v: clamp(p.v + d * (0.6 + 0.4 * Math.sin(i * 1.7 + pin)), 0, 100) }));
      ls[ls.length - 1].v = pc[pin];
      panel._R.querySelector('.sqx-hh .t').textContent = 'THREAD T' + pad2(pin) + ' HISTORY';
    } else panel._R.querySelector('.sqx-hh .t').textContent = 'CPU BUSY HISTORY';
    drawHistory(panel._R, 'load', ls, { y: [0, 100], th: TH.load, yticks: [0, 25, 50, 75, 100], unit: '', sunit: '%' });
  }
  function drawFreq(svg, box) {
    svg.replaceChildren();
    const W = box.clientWidth || 240, Hh = box.clientHeight || 64;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + Hh);
    const fr = cur.freq || [];
    const L = 4, R = W - 4, T = 4, B = Hh - 14;
    const n = fr.length || 16, bw = (R - L) / n;
    fr.forEach((f, i) => {
      const h = clamp(f / 4800, 0, 1) * (B - T);
      const x = L + i * bw;
      const segs = 8, on = Math.round(h / (B - T) * segs);
      for (let j = 0; j < segs; j++) { const sh = (B - T) / segs; S('rect', { x: x + 1.5, y: B - (j + 1) * sh + 1, width: bw - 3, height: sh - 2, fill: j < on ? '#3fd8a4' : '#143328', opacity: j < on ? .85 : 1 }, svg); }
      S('text', { x: x + bw / 2, y: Hh - 3, 'text-anchor': 'middle', class: 'axt', 'font-size': 9.5 }, svg).textContent = i;
    });
  }

  // ---------- BATT ----------
  function renderBatt(force) {
    const st = battState(cur);
    panel.dataset.st = st;
    if (force || !panel._built) {
      panel.replaceChildren(); panel._built = 'batt';
      panel.append(header('batt', st));
      const body = H('div', 'sqx-body'); panel.append(body);
      const L = bay('CHARGE CELL ARRAY', 'A'); body.append(L);
      const gs = S('svg', { class: 'sqx-svg', viewBox: '0 0 222 300', preserveAspectRatio: 'xMidYMid meet' }); L.append(gs); L._svg = gs;
      const M = H('div', 'sqx-mid'); body.append(M);
      const hero = H('div', 'sqx-hero');
      hero.append(H('b', 'sqx-hero-n', '--'), H('span', 'sqx-hero-u', '%'));
      const hr = H('div', 'sqx-hero-r'); hr.append(H('span', 'sqx-hero-k', 'PACK CHARGE')); const dl = H('span', 'sqx-delta', ''); hr.append(dl); hero.append(hr);
      M.append(hero);
      const ctl = H('div', 'sqx-ctl'); ctl.append(seg([['pct', 'CHARGE %'], ['watt', 'POWER W']], ui.battView, v => ui.battView = v)); ctl.append(H('span', 'sqx-sp')); ctl.append(seg([['cells', 'CELLS'], ['health', 'HEALTH']], ui.battDetail, v => ui.battDetail = v)); M.append(ctl);
      const bs = H('div', 'sqx-bstat'); M.append(bs);
      const flow = H('div', 'sqx-flow'); const fls = S('svg', {}); flow.append(fls); M.append(flow);
      const kv = H('div', 'sqx-kv'); M.append(kv);
      M._hero = hero; M._dl = dl; M._bs = bs; M._fls = fls; M._flow = flow; M._kv = kv;
      const Rb = historyBoard('batt', { title: 'CHARGE + DRAW', legend: [['', 'CHARGE %'], ['', 'DRAW W']] }); body.append(Rb);
      panel._L = L; panel._M = M; panel._R = Rb;
    }
    const status = cur.ac ? (cur.battStatus === 'Charging' ? 'CHARGING' : 'ON AC') : cur.battStatus.toUpperCase();
    panel.querySelector('.sqx-pill span:last-child').textContent = st === 'normal' ? status : STN[st];
    const M = panel._M;
    const watt = ui.battView === 'watt';
    if (watt) {
      M._hero.querySelector('.sqx-hero-n').textContent = cur.battW.toFixed(1);
      M._hero.querySelector('.sqx-hero-u').textContent = 'W';
      M._hero.querySelector('.sqx-hero-k').textContent = status === 'CHARGING' ? 'CHARGE POWER' : 'POWER DRAW';
      M._dl.textContent = f0(cur.batt) + '% CHARGE';
    } else {
      M._hero.querySelector('.sqx-hero-n').textContent = f0(cur.batt);
      M._hero.querySelector('.sqx-hero-u').textContent = '%';
      M._hero.querySelector('.sqx-hero-k').textContent = 'PACK CHARGE';
      M._dl.textContent = cur.battW.toFixed(1) + ' W';
    }
    panel._L.querySelector('.sqx-bh span').textContent = ui.battDetail === 'health' ? 'PACK HEALTH' : watt ? 'POWER FLOW' : 'CHARGE CELL ARRAY';
    if (ui.battDetail === 'health') drawBattHealth(panel._L._svg, st);
    else if (watt) drawBattPower(panel._L._svg, st, status);
    else drawBattBay(panel._L._svg, cur.batt, st, status);
    M._bs.replaceChildren();
    M._bs.append(H('span', 's', status), (() => { const w = H('span', 'w', cur.battW.toFixed(1)); w.append(H('small', '', 'W')); return w; })());
    drawFlow(M._fls, M._flow, status);
    const hrs = cur.battA > 0.05 ? (status === 'CHARGING' ? (cur.fullAh - cur.chargeAh) / cur.battA : cur.chargeAh / cur.battA) : null;
    const tr = hrs == null ? '--' : Math.floor(hrs) + ' H ' + pad2(Math.round((hrs % 1) * 60)) + ' M';
    M._kv.replaceChildren();
    const rows = ui.battDetail === 'health'
      ? [['HEALTH', f0(cur.health) + ' %'], ['FULL CAPACITY', cur.fullAh.toFixed(2) + ' AH'], ['CHARGE NOW', cur.chargeAh.toFixed(2) + ' AH'], ['CYCLES', String(cur.cycles)], ['BATTERY TEMP', f1(cur.battTemp) + ' °C']]
      : [[status === 'CHARGING' ? 'TIME TO FULL' : 'TIME LEFT', tr], ['CURRENT', cur.battA.toFixed(2) + ' A'], ['VOLTAGE', cur.battV.toFixed(2) + ' V'], ['HEALTH', f0(cur.health) + ' %'], ['POWER SOURCE', cur.ac ? 'AC ADAPTER' : 'BATTERY']];
    for (const [k, v] of rows) { M._kv.append(H('span', 'k', k), H('span', 'v', v)); }
    const nowT = Date.now() / 1000;
    let bs = longHist('batt', ranges.batt, nowT, cur.batt);
    if (watt) {
      bs = bs.map(p => ({ t: p.t, v: p.v2 }));
      bs[bs.length - 1].v = cur.battW;
      panel._R.querySelector('.sqx-hh .t').textContent = 'POWER DRAW · W';
      drawHistory(panel._R, 'batt', bs, { y: [0, 40], yticks: [0, 10, 20, 30, 40], sunit: ' W', fmt: f1, peakLabel: 'PEAK' });
    } else {
      panel._R.querySelector('.sqx-hh .t').textContent = 'CHARGE % + DRAW';
      drawHistory(panel._R, 'batt', bs, { y: [0, 100], yticks: [0, 25, 50, 75, 100], v2: true, rightAxis: true, y2: [0, 40], y2ticks: [], hlines: [[30, '#c9d98a', ''], [20, '#f5b544', ''], [10, '#e07a62', '']], sunit: '%', peakLabel: 'MAX' });
    }
  }
  function drawBattPower(s, st, status) {
    s.replaceChildren();
    S('rect', { x: 14, y: 10, width: 194, height: 236, fill: '#040c0a', stroke: '#2c4038', 'stroke-width': 1 }, s);
    for (const [x, y] of [[24, 20], [198, 20], [24, 236], [198, 236]]) S('circle', { cx: x, cy: y, r: 3.2, class: 'imp-screw' }, s);
    S('text', { x: 111, y: 36, 'text-anchor': 'middle', class: 'lbl' }, s).textContent = 'POWER FLOW · LAST 90 S';
    // watt meter: vertical segmented column scaled 0..40 W
    const T = 50, B = 214, n = 20, x = 40, w = 60;
    S('rect', { x: x - 6, y: T - 6, width: w + 12, height: B - T + 12, fill: '#020605', stroke: '#1c3a30' }, s);
    const lit = Math.round(clamp(cur.battW / 40, 0, 1) * n);
    for (let i = 0; i < n; i++) { const sh = (B - T) / n; const wv = (i + 1) * 2; const col = wv > 30 ? '#e07a62' : wv > 20 ? '#f5b544' : '#3fd8a4'; S('rect', { x, y: B - (i + 1) * sh + 1.2, width: w, height: sh - 2.4, fill: i < lit ? col : '#0e221b', opacity: i < lit ? .9 : 1 }, s); }
    for (const wv of [0, 10, 20, 30, 40]) { const y = B - (B - T) * wv / 40; S('line', { x1: x + w + 8, x2: x + w + 14, y1: y, y2: y, class: 'tick maj' }, s); S('text', { x: x + w + 18, y: y + 3.5, class: 'lbl-s' }, s).textContent = wv + 'W'; }
    // flow chevrons
    const dir = status === 'CHARGING' ? 1 : -1;
    const g = S('g', { class: dir < 0 ? 'flow-out' : 'flow-in' }, s);
    for (let i = 0; i < 8; i++) { const xx = 30 + i * 22; const d = dir < 0 ? 'M' + (xx + 8) + ' 226 L' + xx + ' 230 L' + (xx + 8) + ' 234' : 'M' + xx + ' 226 L' + (xx + 8) + ' 230 L' + xx + ' 234'; S('path', { d, fill: 'none', stroke: dir < 0 ? '#f5b544' : '#3fd8a4', 'stroke-width': 1.6 }, g); }
    S('text', { x: 104, y: 262, 'text-anchor': 'middle', fill: COL[st], 'font-size': 24, 'font-family': 'DSEG7, monospace' }, s).textContent = cur.battW.toFixed(1);
    S('text', { x: 150, y: 262, fill: '#9fbcb0', 'font-size': 12 }, s).textContent = 'W';
    S('text', { x: 111, y: 284, 'text-anchor': 'middle', class: 'lbl' }, s).textContent = status + ' · ' + cur.battA.toFixed(2) + ' A';
  }
  function drawBattHealth(s, st) {
    s.replaceChildren();
    S('rect', { x: 14, y: 10, width: 194, height: 236, fill: '#040c0a', stroke: '#2c4038', 'stroke-width': 1 }, s);
    for (const [x, y] of [[24, 20], [198, 20], [24, 236], [198, 236]]) S('circle', { cx: x, cy: y, r: 3.2, class: 'imp-screw' }, s);
    S('text', { x: 111, y: 36, 'text-anchor': 'middle', class: 'lbl' }, s).textContent = 'CAPACITY vs DESIGN';
    const cx = 111, cy = 130;
    S('path', { d: arcPath(cx, cy, 78, -120, 120), fill: 'none', stroke: '#0d211a', 'stroke-width': 12 }, s);
    S('path', { d: arcPath(cx, cy, 78, -120, -120 + 240 * clamp(cur.health / 100, 0, 1)), fill: 'none', stroke: '#3fd8a4', 'stroke-width': 12 }, s);
    for (let i = 0; i <= 10; i++) { const a = -120 + i * 24; const [x0, y0] = polar(cx, cy, 86, a), [x1, y1] = polar(cx, cy, i % 5 === 0 ? 94 : 91, a); S('line', { x1: x0, y1: y0, x2: x1, y2: y1, class: 'tick' + (i % 5 === 0 ? ' maj' : '') }, s); }
    S('text', { x: cx, y: cy + 4, 'text-anchor': 'middle', fill: '#3fd8a4', 'font-size': 34, 'font-family': 'DSEG7, monospace' }, s).textContent = f0(cur.health);
    S('text', { x: cx + 36, y: cy + 4, fill: '#9fbcb0', 'font-size': 14 }, s).textContent = '%';
    S('text', { x: cx, y: cy + 26, 'text-anchor': 'middle', class: 'lbl' }, s).textContent = 'HEALTH';
    S('text', { x: cx, y: 236, 'text-anchor': 'middle', class: 'lbl' }, s).textContent = cur.cycles + ' CYCLES · ' + f1(cur.battTemp) + ' °C';
    S('text', { x: 111, y: 270, 'text-anchor': 'middle', fill: '#e7f2ec', 'font-size': 16, 'font-weight': 600 }, s).textContent = cur.fullAh.toFixed(2) + ' AH FULL';
    S('text', { x: 111, y: 288, 'text-anchor': 'middle', class: 'lbl' }, s).textContent = 'DESIGN CAPACITY RETAINED';
  }
  function drawBattBay(s, pct, st, status) {
    s.replaceChildren();
    // machined pack: 10 vertical cells in a framed bay, terminals on top
    S('rect', { x: 14, y: 10, width: 194, height: 236, fill: '#040c0a', stroke: '#2c4038', 'stroke-width': 1 }, s);
    for (const [x, y] of [[24, 20], [198, 20], [24, 236], [198, 236]]) S('circle', { cx: x, cy: y, r: 3.2, class: 'imp-screw' }, s);
    S('text', { x: 111, y: 36, 'text-anchor': 'middle', class: 'lbl' }, s).textContent = 'BAT0 · ' + cur.chargeAh.toFixed(2) + ' / ' + cur.fullAh.toFixed(2) + ' AH';
    const n = 10, x0 = 30, x1 = 192, top = 62, bot = 214;
    const cw = (x1 - x0) / n;
    S('rect', { x: x0 - 6, y: top - 14, width: x1 - x0 + 12, height: bot - top + 22, fill: '#020605', stroke: '#2c4038', 'stroke-width': 1 }, s);
    S('rect', { x: (x0 + x1) / 2 - 14, y: top - 20, width: 28, height: 6, fill: '#2c4038' }, s);
    const on = pct / 100 * n;
    for (let i = 0; i < n; i++) {
      const x = x0 + i * cw + 2, w = cw - 4;
      S('rect', { x, y: top, width: w, height: bot - top, fill: '#071410', stroke: '#1c3a30', 'stroke-width': .8 }, s);
      const frac = clamp(on - i, 0, 1);
      if (frac > 0) {
        const segs = 10, lit = Math.round(frac * segs);
        for (let j = 0; j < lit; j++) { const sh = (bot - top) / segs; S('rect', { x: x + 1.5, y: bot - (j + 1) * sh + 1, width: w - 3, height: sh - 2, fill: COL[st], opacity: .85 }, s); }
      }
      S('rect', { x: x + w / 2 - 3, y: top - 5, width: 6, height: 5, fill: '#2c4038' }, s);
    }
    // power flow arrows under cells
    const dir = status === 'CHARGING' ? 1 : status === 'DISCHARGING' ? -1 : 0;
    const g = S('g', { class: dir < 0 ? 'flow-out' : dir > 0 ? 'flow-in' : '' }, s);
    for (let i = -1; i < 9; i++) { const x = x0 + i * 22; const d = dir < 0 ? 'M' + (x + 8) + ' 226 L' + x + ' 230 L' + (x + 8) + ' 234' : 'M' + x + ' 226 L' + (x + 8) + ' 230 L' + x + ' 234'; if (dir) S('path', { d, fill: 'none', stroke: dir < 0 ? '#f5b544' : '#3fd8a4', 'stroke-width': 1.6 }, g); }
    S('text', { x: 111, y: 262, 'text-anchor': 'middle', fill: COL[st], 'font-size': 24, 'font-family': 'DSEG7, monospace' }, s).textContent = f0(pct);
    S('text', { x: 140, y: 262, fill: '#9fbcb0', 'font-size': 13 }, s).textContent = '%';
    S('text', { x: 111, y: 284, 'text-anchor': 'middle', class: 'lbl' }, s).textContent = status + ' · ' + cur.battW.toFixed(1) + ' W';
  }
  function drawFlow(svg, box, status) {
    svg.replaceChildren();
    const W = box.clientWidth || 240, Hh = box.clientHeight || 40;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + Hh);
    const y = Hh / 2;
    const discharging = status === 'DISCHARGING';
    // boxes: PACK -> SYSTEM or ADAPTER -> PACK
    const bw = 62, bh = Hh - 8;
    const box1 = discharging ? 'PACK' : 'ADAPTER', box2 = discharging ? 'SYSTEM' : 'PACK';
    for (const [x, t] of [[2, box1], [W - bw - 2, box2]]) { S('rect', { x, y: 4, width: bw, height: bh, fill: '#04100c', stroke: '#2c4038' }, svg); S('text', { x: x + bw / 2, y: y + 4, 'text-anchor': 'middle', class: 'lbl', fill: '#cfe3d9' }, svg).textContent = t; }
    const lx0 = bw + 8, lx1 = W - bw - 8;
    S('line', { x1: lx0, x2: lx1, y1: y, y2: y, stroke: '#1c3a30', 'stroke-width': 1 }, svg);
    const g = S('g', { class: discharging ? 'flow-out' : 'flow-in' }, svg);
    const col = discharging ? '#f5b544' : '#3fd8a4';
    for (let x = lx0 - 24; x < lx1 + 24; x += 24) {
      const d = discharging ? 'M' + (x + 14) + ' ' + (y - 5) + ' L' + (x + 6) + ' ' + y + ' L' + (x + 14) + ' ' + (y + 5) : 'M' + (x + 6) + ' ' + (y - 5) + ' L' + (x + 14) + ' ' + y + ' L' + (x + 6) + ' ' + (y + 5);
      S('path', { d, fill: 'none', stroke: col, 'stroke-width': 2 }, g);
    }
    const clip = S('clipPath', { id: 'sqxflowclip' }, svg); S('rect', { x: lx0, y: 0, width: lx1 - lx0, height: Hh }, clip);
    g.setAttribute('clip-path', 'url(#sqxflowclip)');
    S('text', { x: (lx0 + lx1) / 2, y: Hh - 2, 'text-anchor': 'middle', class: 'axt', fill: col }, svg).textContent = cur.battW.toFixed(1) + ' W';
  }

  // ---------- MEM ----------
  function renderMem(force) {
    const st = 'normal';
    panel.dataset.st = st;
    if (force || !panel._built) {
      panel.replaceChildren(); panel._built = 'mem';
      panel.append(header('mem', st));
      const body = H('div', 'sqx-body'); panel.append(body);
      const L = bay('RENDERER DIAL', 'A'); body.append(L);
      const gs = S('svg', { class: 'sqx-svg', viewBox: '0 0 222 300', preserveAspectRatio: 'xMidYMid meet' }); L.append(gs); L._svg = gs;
      const M = H('div', 'sqx-mid'); body.append(M);
      const hero = H('div', 'sqx-hero');
      hero.append(H('b', 'sqx-hero-n', '--'), H('span', 'sqx-hero-u', 'MB'));
      const hr = H('div', 'sqx-hero-r'); hr.append(H('span', 'sqx-hero-k', 'GROWTH / HOUR')); const dl = H('span', 'sqx-delta', ''); hr.append(dl); hero.append(hr);
      M.append(hero);
      const ctl = H('div', 'sqx-ctl'); ctl.append(seg([['deck', 'DECK'], ['sys', 'SYSTEM RAM']], ui.memView, v => ui.memView = v)); M.append(ctl);
      const cap1 = H('div', 'sqx-cap', 'DECK RENDERER MEMORY'); M.append(cap1);
      const cap2 = H('div', 'sqx-cap', 'SYSTEM RAM · 31 GB'); M._cap1 = cap1; M._cap2 = cap2;
      const stack = H('div', 'sqx-stack'); M.append(stack);
      const lg = H('div', 'sqx-lg'); M.append(lg);
      const kv = H('div', 'sqx-stats'); M.append(kv);
      M.append(H('div', 'sqx-cap', 'MEMORY MAP · LIVE'));
      const map = H('div', 'sqx-mmap'); M.append(map);
      M._hero = hero; M._dl = dl; M._stack = stack; M._lg = lg; M._kv = kv; M._map = map;
      const Rb = historyBoard('mem', { title: 'MEM HISTORY' }); body.append(Rb);
      panel._L = L; panel._M = M; panel._R = Rb;
    }
    panel.querySelector('.sqx-pill span:last-child').textContent = 'NOMINAL';
    const M = panel._M;
    const sysView = ui.memView === 'sys';
    const total = cur.memTotalMB, free = cur.memFreeMB, avail = cur.memAvailMB, cached = cur.memCachedMB;
    const used = total - avail;
    if (sysView) {
      M._hero.querySelector('.sqx-hero-n').textContent = (used / 1024).toFixed(1);
      M._hero.querySelector('.sqx-hero-u').textContent = 'GB USED';
      M._hero.querySelector('.sqx-hero-k').textContent = 'OF ' + (total / 1024).toFixed(1) + ' GB';
      M._dl.className = 'sqx-delta';
      M._dl.textContent = f0(used / total * 100) + '% OF RAM';
      M._cap1.textContent = 'SYSTEM RAM · USED / CACHED / FREE';
      M._cap2.textContent = 'SWAP · ' + f0(cur.swapUsedMB) + ' MB USED OF 8 GB';
      panel._L.querySelector('.sqx-bh span').textContent = 'SYSTEM RAM DIAL';
      drawSysDial(panel._L._svg, used, total);
    } else {
    M._hero.querySelector('.sqx-hero-n').textContent = f0(deckMemNow);
    M._hero.querySelector('.sqx-hero-u').textContent = 'MB';
    M._hero.querySelector('.sqx-hero-k').textContent = 'GROWTH / HOUR';
    M._cap1.textContent = 'DECK RENDERER MEMORY';
    M._cap2.textContent = 'SYSTEM RAM · ' + (total / 1024).toFixed(0) + ' GB';
    panel._L.querySelector('.sqx-bh span').textContent = 'RENDERER DIAL';
    const nowT = Date.now() / 1000;
    const past = D.deckMem.filter(p => p[0] <= nowT - 3600 + 90).pop();
    const growth = past ? (deckMemNow - past[1]) : 0;
    M._dl.className = 'sqx-delta' + (growth > 30 ? ' up' : growth < -30 ? ' down' : '');
    M._dl.textContent = (growth > 0 ? '+' : growth < 0 ? '−' : '') + Math.abs(Math.round(growth)) + ' MB';
    drawMemDial(panel._L._svg, deckMemNow);
    }
    M._stack.replaceChildren();
    const sv = S('svg', { width: '100%', height: '100%', viewBox: '0 0 1000 18', preserveAspectRatio: 'none' });
    const uw = used / total * 1000, cw = cached / total * 1000;
    S('rect', { x: 0, y: 0, width: uw, height: 18, fill: '#3fd8a4', opacity: .85 }, sv);
    S('rect', { x: uw, y: 0, width: cw, height: 18, fill: '#2b6a55' }, sv);
    S('rect', { x: uw + cw, y: 0, width: Math.max(0, 1000 - uw - cw), height: 18, fill: '#132a22' }, sv);
    for (let x = 0; x < 1000; x += 12) S('rect', { x, y: 0, width: 2, height: 18, fill: '#030a08', opacity: .55 }, sv);
    M._stack.append(sv);
    M._lg.replaceChildren();
    for (const [c, t] of [['#3fd8a4', 'USED ' + (used / 1024).toFixed(1) + ' GB'], ['#2b6a55', 'CACHE ' + (cached / 1024).toFixed(1) + ' GB'], ['#132a22', 'FREE ' + (free / 1024).toFixed(1) + ' GB']]) { const s = H('span'); const i = H('i'); s.append(i, document.createTextNode(t)); M._lg.append(s); }
    // legend swatches via class instead of inline style
    [...M._lg.querySelectorAll('i')].forEach((i, n) => { i.classList.add('lg' + n); });
    M._kv.replaceChildren();
    for (const [k, v] of (sysView ? [['AVAILABLE', (avail / 1024).toFixed(1) + ' GB'], ['SWAP USED', f0(cur.swapUsedMB) + ' MB'], ['DECK', f0(deckMemNow) + ' MB']] : [['AVAILABLE', (avail / 1024).toFixed(1) + ' GB'], ['SWAP USED', f0(cur.swapUsedMB) + ' MB'], ['OF 4 GB', f0(deckMemNow / 4096 * 100) + '%']])) { const d = H('div', 'sqx-stat'); d.append(H('span', 'k', k), H('span', 'v', v)); M._kv.append(d); }
    // memory map fills the lower middle column: deck renderer history bars + RAM composition rows
    M._map.replaceChildren();
    {
      const box = M._map;
      const W = box.clientWidth || 250, Hh = box.clientHeight || 100;
      const sv = S('svg', { viewBox: '0 0 ' + W + ' ' + Hh });
      box.append(sv);
      const endT = D.deckMem[D.deckMem.length - 1][0];
      const hist = D.deckMem.filter(q => q[0] >= endT - 3600 && q[0] <= endT + 60);
      const rowsH = 3 * 15 + 6;
      const chartB = Hh - rowsH - 12, chartT = 3;
      const nB = 40, step = Math.max(1, Math.floor(hist.length / nB));
      const bars = [];
      for (let i = 0; i < hist.length; i += step) { const seg = hist.slice(i, i + step).map(q => q[1]); bars.push(Math.max(...seg)); }
      bars[bars.length - 1] = deckMemNow;
      const bw = (W - 62) / Math.max(1, bars.length);
      S('text', { x: 0, y: chartT + 9, class: 'axt', 'font-size': 10 }, sv).textContent = 'DECK';
      S('text', { x: 0, y: chartT + 20, class: 'axt', 'font-size': 10 }, sv).textContent = '1 H';
      
      for (let i = 0; i < bars.length; i++) {
        const h = Math.max(0, clamp(bars[i] / 1024, 0.03, 1) * (chartB - chartT));
        const last = i === bars.length - 1;
        S('rect', { x: 34 + i * bw + 0.8, y: chartB - h, width: Math.max(1.5, bw - 1.6), height: h, fill: last ? '#e8c478' : '#3fd8a4', opacity: last ? 1 : .35 + .5 * (i / bars.length) }, sv);
      }
      S('line', { x1: 34, x2: W, y1: chartB + .5, y2: chartB + .5, stroke: '#2c4038' }, sv);
      const rows = [['USED', used, '#3fd8a4'], ['CACHE', cached, '#2b6a55'], ['FREE', free, '#1d4a3b']];
      rows.forEach(([nm, v, col], i) => {
        const y = chartB + 12 + i * 15;
        S('text', { x: 0, y: y + 9, class: 'axt', 'font-size': 10 }, sv).textContent = nm;
        const x0 = 44, x1 = W - 58;
        S('rect', { x: x0, y: y + 1, width: x1 - x0, height: 9, fill: '#0a1a15' }, sv);
        const w = clamp(v / total, 0, 1) * (x1 - x0);
        const segs = Math.floor((x1 - x0) / 5);
        for (let j = 0; j < segs; j++) { const sx = x0 + j * 5; if (sx + 3.4 <= x0 + w) S('rect', { x: sx, y: y + 1, width: 3.4, height: 9, fill: col, opacity: nm === 'USED' ? .95 : .9 }, sv); }
        S('text', { x: W, y: y + 9.5, 'text-anchor': 'end', fill: '#d8e8e0', 'font-size': 11, 'font-weight': 600 }, sv).textContent = (v / 1024).toFixed(1) + ' GB';
      });
    }
    if (sysView) {
      const endT = D.deckMem[D.deckMem.length - 1][0];
      const span = RANGE_S[ranges.mem];
      const n = ranges.mem === '5M' ? 30 : 120;
      const nz = smoothNoise(n, 77 + span, 3);
      const series = [];
      for (let i = 0; i < n; i++) series.push({ t: endT - span + span * i / (n - 1), v: used / 1024 + nz[i] * 0.35 });
      series[n - 1].v = used / 1024;
      panel._R.querySelector('.sqx-hh .t').textContent = 'SYSTEM RAM · GB';
      drawHistory(panel._R, 'mem', series, { y: [0, 32], yticks: [0, 8, 16, 24, 32], sunit: '', fmt: f1 });
    } else {
      panel._R.querySelector('.sqx-hh .t').textContent = 'RENDERER · MB';
      const series = memHist(ranges.mem, D.deckMem[D.deckMem.length - 1][0]);
      drawHistory(panel._R, 'mem', series, { y: [0, 4096], yticks: [0, 1024, 2048, 3072, 4096], hlines: [[3072, '#f5b544', '']], sunit: '', fmt: v => f0(v) });
    }
  }
  function drawSysDial(s, used, total) {
    s.replaceChildren();
    const cx = 111, cy = 140, A0 = -135, A1 = 135;
    const ang = v => A0 + clamp(v / total, 0, 1) * (A1 - A0);
    S('circle', { cx, cy, r: 104, fill: '#040c0a', stroke: '#2c4038', 'stroke-width': 1 }, s);
    S('circle', { cx, cy, r: 99, fill: 'none', stroke: '#16302a', 'stroke-width': 1 }, s);
    const N = 48;
    for (let i = 0; i < N; i++) { const v = (i + .5) / N * total; const a = ang(v); const [x0, y0] = polar(cx, cy, 76, a), [x1, y1] = polar(cx, cy, 90, a); S('line', { x1: x0, y1: y0, x2: x1, y2: y1, stroke: v <= used ? '#3fd8a4' : '#10261e', 'stroke-width': 4.4 }, s); }
    for (let i = 0; i <= 8; i++) { const v = i / 8 * total, a = ang(v), maj = i % 2 === 0; const [x0, y0] = polar(cx, cy, maj ? 64 : 68, a), [x1, y1] = polar(cx, cy, 72, a); S('line', { x1: x0, y1: y0, x2: x1, y2: y1, class: 'tick' + (maj ? ' maj' : '') }, s);
      if (maj) { const [tx, ty] = polar(cx, cy, 55, a); S('text', { x: tx, y: ty + 3.5, 'text-anchor': 'middle', class: 'lbl-s' }, s).textContent = f0(v / 1024) + 'G'; } }
    const a = ang(used);
    const [nx, ny] = polar(cx, cy, 74, a), [bx, by] = polar(cx, cy, 40, a);
    S('line', { x1: bx, y1: by, x2: nx, y2: ny, class: 'g-needle' }, s);
    S('circle', { cx, cy, r: 38, fill: '#020605', stroke: '#1c3a30', 'stroke-width': 1 }, s);
    S('text', { x: cx, y: cy + 6, 'text-anchor': 'middle', fill: '#3fd8a4', 'font-size': 24, 'font-family': 'DSEG7, monospace' }, s).textContent = (used / 1024).toFixed(1);
    S('text', { x: cx, y: cy + 24, 'text-anchor': 'middle', class: 'lbl-s' }, s).textContent = 'GB USED';
    S('text', { x: cx, y: 268, 'text-anchor': 'middle', class: 'lbl' }, s).textContent = 'SYSTEM RAM · ' + (total / 1024).toFixed(1) + ' GB';
    S('text', { x: cx, y: 286, 'text-anchor': 'middle', class: 'lbl-s' }, s).textContent = f0(used / total * 100) + '% USED';
  }
  function drawMemDial(s, mb) {
    s.replaceChildren();
    const cx = 111, cy = 140, A0 = -135, A1 = 135;
    const lim = 4096;
    const ang = v => A0 + clamp(v / lim, 0, 1) * (A1 - A0);
    S('circle', { cx, cy, r: 104, fill: '#040c0a', stroke: '#2c4038', 'stroke-width': 1 }, s);
    S('circle', { cx, cy, r: 99, fill: 'none', stroke: '#16302a', 'stroke-width': 1 }, s);
    for (const a of [-135, -45, 45, 135]) { const [x, y] = polar(cx, cy, 101.5, a); S('circle', { cx: x, cy: y, r: 2.2, fill: '#0a1714', stroke: '#5d7a6e', 'stroke-width': .8 }, s); }
    const N = 48;
    for (let i = 0; i < N; i++) { const v = (i + .5) / N * lim; const a = ang(v); const [x0, y0] = polar(cx, cy, 76, a), [x1, y1] = polar(cx, cy, 90, a); S('line', { x1: x0, y1: y0, x2: x1, y2: y1, stroke: v <= mb ? '#3fd8a4' : '#10261e', 'stroke-width': 4.4 }, s); }
    for (let i = 0; i <= 8; i++) { const v = i * 512, a = ang(v), maj = i % 2 === 0; const [x0, y0] = polar(cx, cy, maj ? 64 : 68, a), [x1, y1] = polar(cx, cy, 72, a); S('line', { x1: x0, y1: y0, x2: x1, y2: y1, class: 'tick' + (maj ? ' maj' : '') }, s);
      if (maj) { const [tx, ty] = polar(cx, cy, 55, a); S('text', { x: tx, y: ty + 3.5, 'text-anchor': 'middle', class: 'lbl-s' }, s).textContent = v / 1024 + 'G'; } }
    const a = ang(mb);
    const [nx, ny] = polar(cx, cy, 74, a), [bx, by] = polar(cx, cy, 40, a);
    S('line', { x1: bx, y1: by, x2: nx, y2: ny, class: 'g-needle' }, s);
    // big readout inside dial
    S('circle', { cx, cy, r: 38, fill: '#020605', stroke: '#1c3a30', 'stroke-width': 1 }, s);
    S('circle', { cx, cy, r: 38, fill: 'none', stroke: '#3fd8a4', 'stroke-width': 1, class: 'breath', opacity: .6 }, s);
    S('text', { x: cx, y: cy + 6, 'text-anchor': 'middle', fill: '#3fd8a4', 'font-size': 26, 'font-family': 'DSEG7, monospace' }, s).textContent = f0(mb);
    S('text', { x: cx, y: cy + 24, 'text-anchor': 'middle', class: 'lbl-s' }, s).textContent = 'MB';
    S('text', { x: cx, y: 268, 'text-anchor': 'middle', class: 'lbl' }, s).textContent = 'DECK RENDERER · LIMIT 4 GB';
    S('text', { x: cx, y: 286, 'text-anchor': 'middle', class: 'lbl-s' }, s).textContent = f0(mb / lim * 100) + '% OF LIMIT';
  }


  async function boot() {
    await loadLive();
    // deck renderer memory: latest memwatch reading, wiggle slightly with real variation
    deckMemNow = D.deckMem[D.deckMem.length - 1][1];
    idx = samples.length - 1; cur = applyMode(samples[idx]);
    if (Q.get('sqxhold')) { /* stills: stay on the latest real sample */ }
    const wait = setInterval(() => {
      if (setupMinis()) {
        clearInterval(wait);
        if (ONLY) { const sq = [...document.querySelectorAll('.lsq-row > *')].find(e => (e.dataset.k || 'mem') === ONLY); if (sq && !document.querySelector('.lsq-detail.open')) sq.click(); }
        renderAll();
        if (!Q.get('sqxhold')) setInterval(tick, 2000);
        requestAnimationFrame(spinFrame);
      }
    }, 200);
  }
  window.__sqx = { setRange(k, r) { ranges[k] = r; renderDetail(true); }, get cur() { return cur; } };
  boot();
})();
