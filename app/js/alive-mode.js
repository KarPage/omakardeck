// OmaKarDeck Linux: CALM (default) / ALIVE master mode (Dec 26, 2026). V or the header switch flips it; ?alive=1 / ?alive=0 override without saving.
// Every flash is a real change: a price, rate, temperature, sensor reading or clock minute that actually moved. Nothing is simulated.
// CALM runs no timer, socket or observer. ALIVE runs one 1 s heartbeat, one Kraken FX socket and a fixed overlay; all stop in CALM and while hidden.
import { bus } from './util.js';
import { load } from './config.js';
import { wxGet } from './wx.js';
import { fmtRate } from './fx.js';
import { cityFor } from './widgets/world.js';

const KEY = 'omakardeck.alive.v1', root = document.documentElement;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x) e.textContent = x; return e; };
const calmMotion = matchMedia('(prefers-reduced-motion: reduce)');
const tok = (n, f) => getComputedStyle(root).getPropertyValue(n).trim() || f, tokc = (n, f) => tok(n, f).split(/[\s,]+/).join(',');
const fits = () => root.dataset.pro === '1' && root.dataset.layout === 'standard';
let on = false, beat = 0;

// ---------- header switch ----------
const sw = mk('button', 'alv-sw'); sw.type = 'button';
for (const [k, v] of [['role', 'switch'], ['aria-checked', 'false'], ['aria-label', 'Alive mode'], ['aria-keyshortcuts', 'V'], ['title', 'CALM / ALIVE (V)']]) sw.setAttribute(k, v);
const well = mk('span', 'alv-well');
for (const [c, t] of [['c', 'Calm'], ['a', 'Alive']]) { const k = mk('span', 'alv-k ' + c); k.append(mk('b', '', t)); well.append(k); }
sw.append(well, mk('span', 'kc sm', 'V'));
sw.addEventListener('click', () => set(!on, true));
const header = $('.hd');
const seat = () => { const m = $('.hd > .menu-btn'); if (m && m.previousElementSibling !== sw) m.before(sw); else if (!m && header && !sw.isConnected) header.append(sw); };
seat(); if (header) new MutationObserver(seat).observe(header, { childList: true });
addEventListener('keydown', e => {
  if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== 'v' || !fits() || root.dataset.edit) return;
  if (e.target.matches?.('input,textarea,select') || $('dialog[open]') || $('.oy-page:not([hidden])')) return;
  set(!on, true);
});

// ---------- overlay ----------
const fx = mk('div', 'alv-fx'); fx.hidden = true; fx.setAttribute('aria-hidden', 'true');
const wave = mk('div', 'alv-wave'), veil = mk('div', 'alv-veil'); fx.append(veil, wave); document.body.append(fx);
const pinned = new Map();                       // deck element -> its standing overlay (panel frame, seconds rail, day gauge)
let washes = new Map();                         // deck element -> { el, last, anim }
const put = (o, r) => { const s = r.x + ',' + r.y + ',' + r.width + ',' + r.height; if (o._s === s) return; o._s = s; o.style.transform = 'translate(' + r.x + 'px,' + r.y + 'px)'; o.style.width = r.width + 'px'; o.style.height = r.height + 'px'; };

// one 60-pip seconds rail, twice: in the seam between the two world clock rows, and under the main LCD. Drawn in the overlay, so no card moves.
const NIL = { width: 0, height: 0 }, half = v => Math.round(v * 2) / 2;
function railRect(e) {
  if (e.matches('.lcd')) { if ($('.lsq-detail.open')) return NIL; const r = e.getBoundingClientRect(); return { x: r.x, y: half(r.bottom + 4), width: r.width, height: 4 }; }
  return seams.get(e)?.r || NIL;
}
// every horizontal seam between clock rows gets an equal share of the minute: 1 seam = 0..59, 2 seams = 0..29 and 30..59, and so on
let seams = new Map();
function rowSeams() {
  const rows = [], out = new Map(); let L = Infinity, R = 0;
  for (const e of $$('.w-world .wtile')) { const b = e.getBoundingClientRect(); if (!b.width) continue; L = Math.min(L, b.left); R = Math.max(R, b.right);
    const q = rows.find(x => Math.abs(x.top - b.top) < 4); if (q) q.bottom = Math.max(q.bottom, b.bottom); else rows.push({ e, top: b.top, bottom: b.bottom }); }
  rows.sort((p, q) => p.top - q.top); const n = rows.length - 1;
  for (let j = 0; j < n; j++) { const y = rows[j].bottom, gap = rows[j + 1].top - y, h = Math.min(4, Math.max(2, half(gap - 3))); if (gap < 3) continue;
    out.set(rows[j + 1].e, { from: Math.round(j * 60 / n), to: Math.round((j + 1) * 60 / n), r: { x: L, y: half(y + (gap - h) / 2), width: R - L, height: h } }); }
  return out;
}
// two framed LED tracks between the headline and the main display: today (72 lamps, 20 min each) and the year (73 lamps, 5 days each)
function dayRect(e) {
  const d = $('.w-clock .dow'), l = $('.w-clock .lcd'); if (!d || !l || $('.w-clock .body.city-mode')) return NIL;   // a selected city keeps its own plain line
  const r = e.getBoundingClientRect(), b = d.getBoundingClientRect(), y = half(b.top + b.height * .87 + 1), h = half(l.getBoundingClientRect().top - 2 - y); return h < 17 ? NIL : { x: r.x, y, width: r.width, height: h };
}
const lamp = (n, c) => { const t = mk('u', c); t.append(...Array.from({ length: n }, () => mk('i'))); return t; };
function fill(o, c) { if (c !== 'alv-day') return; for (const [k, n] of [['d', 72], ['y', 73]]) { const row = mk('span', 'row ' + k); row.append(mk('b', 'l'), lamp(n, 't'), mk('b', 'v')); o.append(row); } }
function track(row, l, name, p) {
  const [a, t, v] = row.children, s = (Math.floor(p * 1e4) / 100).toFixed(2) + '%', n = Math.min(t.childElementCount - 1, Math.floor(p * t.childElementCount));
  if (a.textContent !== l) a.textContent = l;
  if (v.textContent !== name + ' ' + s) { v.replaceChildren(name + ' ', mk('em', '', s)); flare(v.lastChild, '#ffffff', 600); }
  if (t._n !== n) { t._n = n; [...t.children].forEach((e, i) => { e.className = i < n ? 'on' : i === n ? 'on tip' : ''; }); }
}
let sec = -1;
function paintSecs(d) {
  const s = d.getSeconds(), roll = s === 0 && sec > 50 && !calmMotion.matches; sec = s;
  const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()), z = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1), day = (d - a) / (z - a);
  for (const [e, o] of pinned) {
    if (o.className === 'alv-day') { const up = o.style.display !== 'none', [wk, d1, d2] = $$('b,span', e).map(x => x.textContent.trim()), m = d1?.match(/(\d+) \/ (\d+)/); if (root.dataset.alvDay !== String(+up)) root.dataset.alvDay = +up;
      if (up && m) { track(o.firstChild, d2, 'TODAY', day); track(o.lastChild, wk + ' ' + d1, 'YEAR', (m[1] - 1 + day) / m[2]); } }
    if (o.className !== 'alv-secs') continue;
    const m = seams.get(e), from = m?.from ?? 0, n = (m?.to ?? 60) - from; if (o.childElementCount !== n) o.replaceChildren(...Array.from({ length: n }, () => mk('i')));
    [...o.children].forEach((p, k) => { const i = from + k; const c = i < s ? 'on' : i === s ? 'on hd' : ''; if (p.className !== c) p.className = c;
      if (roll) p.animate([{ background: tok('--alv-hot', '#eafff8'), boxShadow: '0 0 9px 1px rgba(' + tokc('--alv-rgb', '93,255,210') + ',.95)' }, { background: tok('--alv-lit2', '#7dffd9'), boxShadow: '0 0 7px rgba(' + tokc('--alv-rgb', '93,255,210') + ',.7)', offset: .45 }, {}], { duration: 760, delay: k * 2, easing: 'ease-out' }); });
  }
}

// ---------- top bar: handmade glass tubes over the header, drawn in the overlay at the exact place of the printed words ----------
// Every glyph is a set of single tube strokes (x, y from 0 to 1). Unlit glass, shadow and stand-offs are one layer, the light is another.
const GLYPH = {
  O: ['M.36 0C.08 0 0 .07 0 .22L0 .78C0 .93 .08 1 .36 1', 'M.64 0C.92 0 1 .07 1 .22L1 .78C1 .93 .92 1 .64 1'], M: ['M0 1L0 0L.5 .6L1 0L1 1'], A: ['M0 1L.4 0L.6 0L1 1', 'M.32 .66L.68 .66'],
  K: ['M0 0L0 1', 'M1 0L.34 .48L1 1'], R: ['M0 1L0 0L.6 0C.92 0 1 .08 1 .26C1 .45 .92 .53 .6 .53L.36 .53', 'M.58 .62L1 1'], D: ['M0 0L0 1', 'M.36 0L.5 0C.9 0 1 .1 1 .28L1 .72C1 .9 .9 1 .5 1L.36 1'],
  E: ['M1 0L0 0L0 1L1 1', 'M.36 .5L.86 .5'], C: ['M1 .24C1 .07 .86 0 .5 0C.12 0 0 .08 0 .26L0 .74C0 .92 .12 1 .5 1C.86 1 1 .93 1 .76'],
  N: ['M0 1L0 0L1 1L1 0'], W: ['M0 0L.22 1L.5 .35L.78 1L1 0'], S: ['M1 .16C.95 .04 .8 0 .5 0C.12 0 0 .08 0 .25C0 .42 .14 .46 .5 .5C.86 .54 1 .6 1 .76C1 .92 .88 1 .5 1C.2 1 .05 .96 0 .84'], F: ['M1 0L0 0L0 1', 'M.36 .5L.86 .5'],
};
const TUBE = { white: ['#8fe9d0', '#d9fff3', '#ffffff', '#7dffe0'], green: ['#14cf86', '#2bffac', '#e2fff1', '#12f59a'], amber: ['#c9780e', '#ffb52e', '#fff6da', '#ff9d1c'], mint: ['#1b9d7a', '#5dffd2', '#f0fffa', '#3fffc8'] };
const fit = (d, x, y, w, h) => { let n = 0; return d.replace(/-?\d*\.?\d+/g, v => (n++ % 2 ? y + v * h : x + v * w).toFixed(2)); };
const chars = el => { const out = [], tw = document.createTreeWalker(el, 4), g = document.createRange(); for (let t; (t = tw.nextNode());) for (let i = 0; i < t.length; i++) { if (!t.data[i].trim()) continue; g.setStart(t, i); g.setEnd(t, i + 1); out.push({ ch: t.data[i].toUpperCase(), r: g.getBoundingClientRect(), em: !!t.parentElement.closest('em') }); } return out; };
function tube(base, light, ds, hue, sw) {
  const [edge, body, core, halo] = TUBE[hue], b = sv('g', { class: 'glass' }, base), l = sv('g', { class: 'gas' }, light), ln = (p, d, stroke, w, o, extra = {}) => sv('path', { d, stroke, 'stroke-width': w.toFixed(2), opacity: o, ...extra }, p);
  for (const d of ds) {
    ln(b, d, '#000', sw * 1.15, .9, { class: 'cast', transform: 'translate(' + (sw * .75).toFixed(2) + ' ' + (sw * 1.15).toFixed(2) + ')' });
    ln(b, d, '#33564b', sw, 1, { class: 'gw' }); ln(b, d, '#0c1a16', sw * .55, .9, { class: 'gi' }); ln(b, d, '#bfe6d8', sw * .14, .7, { class: 'gh', transform: 'translate(' + (-sw * .22).toFixed(2) + ' ' + (-sw * .22).toFixed(2) + ')' });
    ln(l, d, halo, sw * 2.6, .5, { class: 'far h-' + hue }); ln(l, d, halo, sw * 1.5, .7, { class: 'near h-' + hue }); ln(l, d, edge, sw, 1, { class: 'te h-' + hue }); ln(l, d, body, sw * .76, 1, { class: 'tb h-' + hue }); ln(l, d, core, sw * .4, 1, { class: 'tc h-' + hue });
  }
  return l;
}
let gas = [], buzz = 0;
function topRects() { return ['.brand', '.w-news', '.w-news .nl', '.w-news .hz', '.w-news .stamp', '.alv-sw', '.menu-btn'].map(s => $('.hd ' + s)?.getBoundingClientRect()); }
function buildTop(o, e) {
  const R = topRects(), H = e.getBoundingClientRect(); if (!R[0]?.width || !R[1]?.width) return false;
  const key = [H, ...R].map(r => r ? [r.x - H.x, r.y - H.y, r.width, r.height].map(half) : '').join('|'); if (o._k === key) return true; o._k = key;
  const S = c => sv('svg', { class: c, viewBox: '0 0 ' + H.width + ' ' + H.height }), base = S('glassware'), sign = S('sign'), news = S('news'), trim = S('trim'), pool = mk('i', 'pool'), warm = mk('i', 'pool am'), room = mk('u', 'room');
  room.append(mk('i', 'dark'), mk('i', 'flash'), mk('i', 'beam')); o.replaceChildren(mk('i', 'edge t'), mk('i', 'edge b'), pool, warm, base, trim, sign, news, room);
  const X = v => v - H.x, Y = v => v - H.y, [br, nw, nl, hz, st, sw, mb] = R, bh = br.height, em = parseFloat(getComputedStyle($('.hd .brand')).fontSize), ls = em * .12; gas = [];
  // back rails the letters are clipped to
  const cs = chars($('.hd .brand')), x0 = X(cs[0].r.left), x1 = X(cs.at(-1).r.right - ls), top = Y(br.top) + bh * .135, cap = bh * .675, t = em * .115;
  for (const f of [.27, .76]) { sv('rect', { x: x0 - 2, y: top + cap * f + 1.6, width: x1 - x0 + 4, height: em * .06, class: 'rail-s' }, base); sv('rect', { x: x0 - 2, y: top + cap * f, width: x1 - x0 + 4, height: em * .055, class: 'rail' }, base); }
  for (const c of cs) { const w = c.r.width - ls - t - em * .05, x = X(c.r.left) + t / 2 + em * .025; const ds = (GLYPH[c.ch] || []).map(d => fit(d, x, top + t / 2, w, cap - t)); gas.push(tube(base, sign, ds, c.em ? 'green' : 'white', t)); }
  Object.assign(pool.style, { left: x0 - em * 1.2 + 'px', width: x1 - x0 + em * 2.4 + 'px' });
  if (nl && st) {
    const ns = chars($('.hd .stamp')), fs = parseFloat(getComputedStyle($('.hd .stamp')).fontSize), t2 = fs * .15, ch = fs * 1.04, y = Y(nl.top + nl.height / 2) - ch / 2;
    for (const c of ns) { const w = fs * .56; gas.push(tube(base, news, GLYPH[c.ch].map(d => fit(d, X(c.r.left), y + t2 / 2, w, ch - t2)), 'amber', t2)); }
    const l = X(ns[0].r.left) - fs * .85, r = X(ns.at(-1).r.left) + fs * 1.42, a = Y(nl.top) + nl.height * .15, b = Y(nl.bottom) - nl.height * .15, q = fs * .45, f = fs * .15;
    tube(base, news, ['M' + (l + q) + ' ' + a + 'L' + (r - q) + ' ' + a + 'Q' + r + ' ' + a + ' ' + r + ' ' + (a + q) + 'L' + r + ' ' + (b - q) + 'Q' + r + ' ' + b + ' ' + (r - q) + ' ' + b + 'L' + (l + q) + ' ' + b + 'Q' + l + ' ' + b + ' ' + l + ' ' + (b - q) + 'L' + l + ' ' + (a + q) + 'Q' + l + ' ' + a + ' ' + (l + q) + ' ' + a], 'amber', f);
    // the hazard strip sits in a bent amber tube; the same tube closes the right end in mint, then rings both controls
    const g = fs * .38, L = X(nw.left) - g, T = Y(nw.top) - g, B = Y(nw.bottom) + g, k = X(hz ? hz.right : nw.left + 6) + 2, E = X(nw.right) + g;
    tube(base, news, ['M' + k + ' ' + T + 'L' + (L + q) + ' ' + T + 'Q' + L + ' ' + T + ' ' + L + ' ' + (T + q) + 'L' + L + ' ' + (B - q) + 'Q' + L + ' ' + B + ' ' + (L + q) + ' ' + B + 'L' + k + ' ' + B], 'amber', fs * .2);
    Object.assign(warm.style, { left: L - fs * 1.4 + 'px', width: r - L + fs * 2.8 + 'px' });
    tube(base, trim, ['M' + (E - 9) + ' ' + T + 'L' + (E - q) + ' ' + T + 'Q' + E + ' ' + T + ' ' + E + ' ' + (T + q) + 'L' + E + ' ' + (B - q) + 'Q' + E + ' ' + B + ' ' + (E - q) + ' ' + B + 'L' + (E - 9) + ' ' + B], 'mint', fs * .16);
    const defs = sv('defs', {}, trim), lg = sv('linearGradient', { id: 'alv-run', gradientUnits: 'userSpaceOnUse', x1: k, x2: E, y1: 0, y2: 0 }, defs); sv('stop', { offset: 0, 'stop-color': '#ffb52e', class: 'sa' }, lg); sv('stop', { offset: .3, 'stop-color': '#ffb52e', 'stop-opacity': .55, class: 'sa' }, lg); sv('stop', { offset: .7, 'stop-color': '#5dffd2', 'stop-opacity': .55, class: 'sm' }, lg); sv('stop', { offset: 1, 'stop-color': '#5dffd2', class: 'sm' }, lg);
    for (const yy of [T, B]) sv('rect', { x: k + 3, y: yy - .5, width: E - k - 15, height: 1, fill: 'url(#alv-run)' }, trim);
    for (const c of [sw, mb]) if (c?.width) { const p = fs * .3, a0 = X(c.left) - p, b0 = X(c.right) + p, c0 = Y(c.top) - p, d0 = Y(c.bottom) + p; tube(base, trim, ['M' + (a0 + q) + ' ' + c0 + 'L' + (b0 - q) + ' ' + c0 + 'Q' + b0 + ' ' + c0 + ' ' + b0 + ' ' + (c0 + q) + 'L' + b0 + ' ' + (d0 - q) + 'Q' + b0 + ' ' + d0 + ' ' + (b0 - q) + ' ' + d0 + 'L' + (a0 + q) + ' ' + d0 + 'Q' + a0 + ' ' + d0 + ' ' + a0 + ' ' + (d0 - q) + 'L' + a0 + ' ' + (c0 + q) + 'Q' + a0 + ' ' + c0 + ' ' + (a0 + q) + ' ' + c0], 'mint', fs * .13); }
  }
  return true;
}
// strike, dim, strike, dim, lights on; each letter catches on its own
function ignite() {
  const o = pinned.get($('.hd')); if (!o || calmMotion.matches) return; const T = 1500, k = l => l.map(([ms, v]) => ({ opacity: v, offset: ms / T })), run = (s, l) => $$(s, o).forEach(e => e.animate(k(l), { duration: T, easing: 'linear', fill: 'backwards' }));
  run('.dark', [[0, .5], [70, .72], [95, .1], [150, .66], [330, .78], [385, .06], [450, .62], [640, .74], [690, 0], [T, 0]]);
  run('.flash', [[0, 0], [70, 0], [95, .5], [150, 0], [330, 0], [385, .34], [450, 0], [640, 0], [690, .85], [860, .3], [T, 0]]);
  run('.edge,.pool,.trim', [[0, 0], [70, 0], [95, .8], [150, .06], [330, .04], [385, .7], [450, .1], [640, .06], [690, 1], [T, 1]]);
  $('.beam', o).animate([{ transform: 'translateX(-30%)', opacity: 1 }, { transform: 'translateX(430%)', opacity: 1, offset: .92 }, { transform: 'translateX(470%)', opacity: 0 }], { duration: 760, delay: 640, easing: 'cubic-bezier(.3,.1,.4,1)' });
  gas.forEach((g, i) => { const j = i * 17 + Math.random() * 90, lock = 690 + (i % 10) * 24 + Math.random() * 210; g.animate(k([[0, 0], [60 + j * .5, 0], [85 + j * .5, .9], [140 + j * .5, .08], [350 + j * .4, .05], [380 + j * .4, .75], [440 + j * .4, .1], [lock - 25, .12], [lock, 1], [lock + 45, .55], [lock + 95, 1], [T, 1]]), { duration: T, fill: 'backwards' }); });
}
function buzzTop(now) {
  if (calmMotion.matches || !gas.length) return; if (!buzz) { buzz = now + 9000 + Math.random() * 8000; return; } if (now < buzz) return; buzz = now + 12000 + Math.random() * 13000;
  gas[Math.random() * gas.length | 0].animate([{ opacity: 1 }, { opacity: .45, offset: .1 }, { opacity: .95, offset: .24 }, { opacity: .3, offset: .36 }, { opacity: .85, offset: .5 }, { opacity: .65, offset: .62 }, { opacity: 1 }], { duration: 340 });
}

function place() {
  const want = new Map();
  for (const p of $$('.grid > .p, .tape')) want.set(p, 'alv-fr');
  if (!root.dataset.edit) { for (const [e] of seams = rowSeams()) want.set(e, 'alv-secs'); const l = $('.w-clock .lcd'), m = $('.w-clock .dmeta'); if (l) want.set(l, 'alv-secs'); if (m) want.set(m, 'alv-day'); if (header) want.set(header, 'alv-top'); }
  for (const [e, o] of pinned) if (!e.isConnected || !want.has(e)) { o.remove(); pinned.delete(e); }
  for (const [e, w] of washes) if (!e.isConnected) { w.el.remove(); washes.delete(e); }
  for (const [e, c] of want) {
    const r = c === 'alv-secs' ? railRect(e) : c === 'alv-day' ? dayRect(e) : e.getBoundingClientRect(); let o = pinned.get(e);
    if (!r.width || !r.height) { if (o) o.style.display = 'none'; continue; }
    if (!o) { o = mk('i', c); fill(o, c); pinned.set(e, o); fx.append(o); if (c === 'alv-fr') o.style.opacity = '.42'; if (c === 'alv-fr' && e.matches('.tape')) o.dataset.cornerLights = '1'; }
    o.style.display = '';
    if (c === 'alv-top') { const ok = buildTop(o, e); root.dataset.alvTop = +ok; if (!ok) o.style.display = 'none'; }
    put(o, r);
  }
}

// one wash per card, reused forever; a card never re-fires inside its own decay, so a busy tape cannot strobe
function wash(card, c = 'up', { s = '', ms = 850, gap = 900, peak = 1, delay = 0, grow = 0 } = {}) {
  if (!on || !card?.isConnected || document.hidden) return;
  const now = performance.now(); let w = washes.get(card);
  if (w && now - w.last < (s === 'surge' && w.s !== s ? 300 : gap)) return;   // a big move may break in on a normal flash
  const r = card.getBoundingClientRect(); if (!r.width || r.bottom < 0 || r.top > innerHeight) return;
  if (!w) { const el = mk('i', 'alv-w'), u = mk('u'); u.append(mk('i')); el.append(u); w = { el, sheen: u.firstChild }; washes.set(card, w); fx.append(el); }
  w.last = now + delay; w.s = s; w.el.dataset.c = c; w.el.dataset.s = s; put(w.el, r);
  w.a?.cancel(); w.b?.cancel();
  if (calmMotion.matches) peak *= .45;
  w.a = w.el.animate([{ opacity: 0 }, { opacity: peak, offset: .07 }, { opacity: peak * .72, offset: .32 }, { opacity: 0 }], { duration: ms, delay, easing: 'linear' });
  if (grow && !calmMotion.matches) { const t = w.el.style.transform; w.b = w.el.animate([{ transform: t }, { transform: t + ' scale(' + (1 + grow / r.width) + ',' + (1 + grow / r.height) + ')' }], { duration: ms, delay, easing: 'cubic-bezier(.2,.7,.2,1)' }); }
  if (s === 'surge' && !calmMotion.matches) w.b = w.sheen.animate([{ transform: 'translateX(-160%) skewX(-24deg)' }, { transform: 'translateX(330%) skewX(-24deg)' }], { duration: ms * .8, delay, easing: 'cubic-bezier(.3,.1,.3,1)' });
}
const flare = (el, col = '#fff', ms = 700) => el?.animate([{ color: col, textShadow: '0 0 12px ' + col }, { color: col, textShadow: '0 0 7px ' + col, offset: .3 }, {}], { duration: ms, easing: 'ease-out' });

// ---------- 02 world clocks, three nested layers ----------
// 1 the sub-box that moved (time, currency, temperature) · 2 its city card, softer and 50 ms later · 3 the whole panel, on a minute or a real FX jump.
// Fills are z-index -1 pseudo-elements inside each box, so they stay behind the text; only the card and panel rims use the overlay.
const HUE = { up: '62,255,150', dn: '255,92,72', cy: '88,214,255', am: '255,176,58', mint: '93,255,210' };
const boxAt = new WeakMap();
function box(el, c, { ms = 820, delay = 0, peak = 1, gap = 850, sheen = false } = {}) {
  if (!on || !el?.isConnected || document.hidden) return;
  const now = performance.now(); if (now - (boxAt.get(el) ?? -1e9) < gap) return; boxAt.set(el, now + delay);
  if (calmMotion.matches) peak *= .45;
  const o = { duration: ms, delay, pseudoElement: '::after' }; el.style.setProperty('--bw', c === 'mint' ? tokc('--alv-rgb', HUE[c]) : HUE[c]);
  el.animate([{ opacity: 0 }, { opacity: peak, offset: .07 }, { opacity: peak * .75, offset: .36 }, { opacity: 0 }], o);
  if (sheen && !calmMotion.matches) el.animate([{ backgroundPosition: '125% 0,0 0' }, { backgroundPosition: '0% 0,0 0' }], { ...o, duration: ms * .8, easing: 'cubic-bezier(.3,.1,.3,1)' });
}
function card(t, c, { delay = 0, peak = .6, ms = 950 } = {}) { box(t, c, { ms, delay: delay + 50, peak, gap: 700 }); wash(t, c === 'mint' ? 'up' : c, { s: 'rim', ms, delay: delay + 50, peak, gap: 700 }); }
function panel(c, { delay = 0, gap = 8000 } = {}) { const p = $('.w-world'); if (!p) return; box(p, c, { ms: 1500, delay, gap }); wash(p, c, { s: 'unit', ms: 1500, delay, gap }); }

// ---------- change detection: compare what is on screen, flash only what moved ----------
const num = s => { const n = parseFloat(String(s).replace(/,/g, '').replace('−', '-').replace(/[^\d.-]/g, '')); return Number.isFinite(n) ? n : null; };
let seen = new WeakMap();
function moved(el, val = el?.textContent) { if (!el) return null; const o = seen.get(el); seen.set(el, val); if (o === undefined || o === val) return null; const a = num(o), b = num(val); return { d: a != null && b != null ? Math.sign(b - a) || 1 : 1, a, b }; }

function hitTile(t) {
  const price = $('.price', t), m = moved(price); if (!m) return;
  const pct = +($('.chg', t)?.textContent.match(/([\d.]+)%/)?.[1] ?? 0);
  const crypto = /crypto/i.test($('.mtag', t)?.textContent || ''), jump = m.a ? Math.abs(m.b / m.a - 1) * 100 : 0;
  const big = pct >= (crypto ? 1.5 : 1) || jump >= .15;
  wash(t, m.d > 0 ? 'up' : 'dn', big ? { s: 'surge', ms: 1150, gap: 1250 } : {});
}
const scanTiles = () => { for (const t of $$('.w-markets .tile')) hitTile(t); };
function scanChart() {
  const b = $('.w-chart .st-last b'), m = moved(b); if (!m) return;
  const c = m.d > 0 ? 'up' : 'dn'; wash(b.closest('.stat'), c);
  const tag = $('.w-chart .ptag'); if (tag) wash(tag, c, { s: 'ring', ms: 900, grow: 18 });
}
let tickQ = 0;
bus.on('tick', () => { if (!on || tickQ || document.hidden) return; tickQ = setTimeout(() => { tickQ = 0; scanTiles(); scanChart(); }, 90); });

// ---------- six system squares: standing life in every state, driven by the readings the squares already hold (window.__sqx.cur) ----------
const NSV = 'http://www.w3.org/2000/svg';
const sv = (t, at, p) => { const e = document.createElementNS(NSV, t); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); p?.append(e); return e; };
const layer = (g, box) => { const s = sv('svg', { viewBox: box, class: 'alv-sq' }, g); return s; };
const at = (cx, cy, r, deg) => { const t = (deg - 90) * Math.PI / 180; return [(cx + r * Math.cos(t)).toFixed(2), (cy + r * Math.sin(t)).toFixed(2)]; };
const avg = l => l?.length ? l.reduce((x, y) => x + y, 0) / l.length : 0;
const gaugeKey = (k, c, n) => k === 'temp' ? '' + c.package : k === 'fan' ? '' + Math.round((c.fanCpu || 0) / 25) : k === 'load' ? avg(c.perCore).toFixed(1) : k === 'batt' ? Math.round(c.batt / 10) + ' ' + (c.ac ? 1 : 0) : k === 'mem' ? n.textContent : '' + Math.round(Math.log2(1 + (c.rdMBs || 0) + (c.wrMBs || 0)));   // disk: a doubling of real throughput
function dress(k, q, g, cur) {
  let s = $('.alv-sq', g);
  if (k === 'temp') {
    const ang = t => -90 + (Math.max(30, Math.min(100, t)) - 30) / 70 * 180, t = cur.package ?? 30;
    if (!s) { s = layer(g, '0 0 76 39'); for (let d = 30; d <= 100; d += 5) { const [x, y] = at(38, 35, 33.1, ang(d)); sv('circle', { cx: x, cy: y, r: d % 10 ? .85 : 1.15, class: 'zd ' + (d < 70 ? 'z0' : d < 85 ? 'z1' : d < 95 ? 'z2' : 'z3') }, s); } sv('line', { class: 'tip' }, s); }
    $$('.zd', s).forEach((e, i) => e.classList.toggle('on', 30 + i * 5 <= t)); const p = $('.tip', s), [x1, y1] = at(38, 35, 13, ang(t)), [x2, y2] = at(38, 35, 23.4, ang(t)); for (const [n, v] of Object.entries({ x1, y1, x2, y2 })) p.setAttribute(n, v);
  } else if (k === 'fan' && !s) {
    s = layer(g, '0 0 64 64'); const u = sv('g', { class: 'air' }, s);
    for (let i = 0; i < 3; i++) for (const [r, o, len] of [[21.5, 0, 46], [15.5, 38, 34]]) { const [x, y] = at(32, 32, r, i * 120 + o), [X, Y] = at(32, 32, r, i * 120 + o + len); sv('path', { d: 'M' + x + ' ' + y + 'A' + r + ' ' + r + ' 0 0 1 ' + X + ' ' + Y }, u); }
    sv('circle', { cx: 32, cy: 32, r: 3.4, class: 'hub' }, s);
  } else if (k === 'load' && !$('canvas', g)) g.append(mk('canvas', 'alv-eq'));
  else if (k === 'batt') {
    if (!s) { s = layer(g, '0 0 100 30'); sv('rect', { x: 93, y: 10, width: 5, height: 10, class: 'nub' }, s); sv('path', { d: 'M50.5 4.5L41 16.6h5.4L43.6 25.5L53.4 13.2h-5.5z', class: 'bolt' }, s); }
    const p = /^charging/i.test(cur.battStatus || '') ? 'chg' : cur.ac ? 'ac' : 'bat'; if (q.dataset.pwr !== p) q.dataset.pwr = p;
    const lit = $$('.bat-cell.on', g); $$('.bat-cell', g).forEach((e, i) => { e.style.setProperty('--i', i); e.classList.toggle('alv-last', i === lit.length - 1); });
  } else if (k === 'mem') $$('.seg', g).forEach((e, i) => { if (!e.style.getPropertyValue('--i')) e.style.setProperty('--i', i); });
}
const sweep = (g, c, d) => { const l = $$('.seg.on', g), col = 'rgb(' + (c === 'mint' ? tokc('--alv-rgb', HUE[c]) : HUE[c]) + ')'; l.forEach((e, i) => e.animate([{ stroke: '#f6fffb' }, { stroke: col, offset: .18 }, { stroke: col, offset: .6 }, {}], { duration: 1300, delay: calmMotion.matches ? 0 : (d > 0 ? i : l.length - 1 - i) * 26, fill: 'backwards', easing: 'ease-out' })); };

// 30 fps while ALIVE is on screen: the load wave (height follows the live CPU %, shape leans on the real per-core split) and the disk lights (pulse rate follows real I/O per second)
let raf = 0, lastF = 0, env = 0, ioDue = 0; const lean = new Float32Array(16).fill(1), peak = new Float32Array(16);
function drawLoad(cv, cur, t, dt) {
  const W = cv.clientWidth, H = cv.clientHeight, dpr = devicePixelRatio || 1; if (!W) return; const pw = Math.round(W * dpr), ph = Math.round(H * dpr); if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
  const x = cv.getContext('2d'), k = Math.min(pw / 100, ph / 34), load = avg(cur.perCore), ease = Math.min(1, dt * 2.4), col = getComputedStyle(cv).color;
  env += (Math.pow(load / 100, .6) - env) * ease; x.setTransform(k, 0, 0, k, (pw - 100 * k) / 2, (ph - 34 * k) / 2); x.clearRect(-10, -10, 130, 60);
  x.shadowColor = col; x.shadowBlur = 3.2 * k; x.fillStyle = col; const hs = [];
  for (let i = 0; i < 16; i++) {
    const want = Math.max(.72, Math.min(1.35, (cur.perCore?.[i] ?? load) / Math.max(load, 1))); lean[i] += (want - lean[i]) * ease;
    const wv = .62 + .24 * Math.sin(t * 2.1 - i * .55) + .14 * Math.sin(t * 3.7 + i * .93) + .08 * Math.sin(t * 6.1 - i * 1.7), h = Math.max(1, Math.min(30, 32 * env * wv * lean[i])); hs.push(h);
    peak[i] = Math.max(h + 1, peak[i] - dt * 5.5); x.globalAlpha = .92; x.fillRect(1 + i * 6.15, 33 - h, 5, h);
  }
  x.shadowBlur = 2.2 * k; x.globalAlpha = 1; x.fillStyle = tok('--alv-peak', '#d9fff2'); for (let i = 0; i < 16; i++) x.fillRect(1 + i * 6.15, 33 - Math.min(31, peak[i]) - 1.1, 5, 1.1);
}
function drawDisk(g, cur, now) {
  const io = cur.iops || 0; if (io < .5) return; if (now < ioDue) return; ioDue = now + (1000 / Math.min(14, 2 + io * .45)) * (.45 + Math.random() * 1.1);
  const rd = cur.rdMBs || 0, wr = cur.wrMBs || 0, read = Math.random() < (rd + wr > 0 ? rd / (rd + wr) : .5), col = read ? '#8fd8ff' : '#f0fff9', pop = (e, dim) => e?.animate([{ fill: col, filter: 'drop-shadow(0 0 2.5px ' + col + ')' }, { fill: col, opacity: dim, offset: .3 }, { opacity: 1 }], { duration: 170 + Math.random() * 260, easing: 'ease-out' });
  const on = $$('.rk.on', g), n = Math.random() * on.length | 0; pop(on[n], .7); if (rd + wr > 4) pop(on[(n + 1) % on.length], .8); const act = $$('.rk-io', g); pop(act[Math.random() * act.length | 0], .6);
}
function frame(now) {
  raf = requestAnimationFrame(frame); if (now - lastF < 31) return; const dt = Math.min(.1, (now - lastF) / 1000); lastF = now;
  const cur = window.__sqx?.cur; if (!cur || fx.hidden || $('.lsq-detail.open')) return;
  const cv = $('.lsq-row .alv-eq'); if (cv) drawLoad(cv, cur, now / 1000, dt); const g = $('.lsq-row .sqm-disk .sqm-g'); if (g) drawDisk(g, cur, now);
}
const WARM = { pre: 'am', attn: 'am', warn: 'dn' };
function scanGauges() {
  const cur = window.__sqx?.cur, open = $('.lsq-detail.open');
  for (const q of $$('.lsq-row .sqm')) {
    const k = q.className.split('sqm-')[1]?.split(' ')[0], g = $('.sqm-g', q), v = $('.sqm-val', q), n = $('.sqm-num', q); if (!cur || !g || !n) continue;
    dress(k, q, g, cur); const m = moved(n), gm = moved(g, gaugeKey(k, cur, n)); if (open) continue;
    const warn = WARM[q.dataset.st], hue = d => k === 'mem' ? (d < 0 ? 'cy' : m && m.b - m.a >= 60 ? 'dn' : 'am') : warn || (k === 'temp' ? (d > 0 ? 'am' : 'cy') : d > 0 ? 'up' : 'cy');
    // two zones: the drawing answers first, the digits a beat later, and only the one whose own reading moved
    if (gm) { const c = hue(gm.d); box(g, c, { ms: 900, peak: k === 'load' ? .5 : .85 }); if (k === 'mem') sweep(g, c, gm.d); }
    if (m) { const c = hue(m.d); box(v, c, { ms: 820, delay: gm ? 170 : 0 }); flare(n, c === 'am' ? '#ffe2a8' : c === 'dn' ? '#ffd0c4' : '#eafff8'); wash(q.parentElement, c, { s: 'rim', ms: 900, peak: .42, delay: 60 }); }
  }
  // heat wisps: drawn beside the fan shroud and beside / just above the temperature arc; CSS shows them only in WATCH and above
  for (const [k, d] of [['fan', ['M8 38q-4-5 0-10t0-10 0-10', 'M17 40q4-5 0-10t0-10 0-10', 'M26 38q-4-5 0-10t0-10 0-9', 'M74 38q4-5 0-10t0-10 0-9', 'M83 40q-4-5 0-10t0-10 0-10', 'M92 38q4-5 0-10t0-10 0-10']],
    ['temp', ['M3 41q-3-5 0-10t0-10 0-10', 'M10 36q3-5 0-10t0-10 0-9', 'M25 7q-3-3 0-5t0-5', 'M75 7q3-3 0-5t0-5', 'M91 36q-3-5 0-10t0-10 0-9', 'M97 41q3-5 0-10t0-10 0-10']]]) {
    const g = $('.lsq-row .sqm-' + k + ' .sqm-g'); if (!g || $('.alv-heat', g)) continue;
    const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'); s.setAttribute('class', 'alv-heat'); s.setAttribute('viewBox', '0 0 100 43'); s.setAttribute('preserveAspectRatio', 'none');
    for (const p of d) { const e = document.createElementNS(NS, 'path'); e.setAttribute('d', p); s.append(e); }
    g.append(s);
  }
}

// ---------- tape: washes live inside each box (z-index -1), so they scroll with it, stay behind the digits and obey the badge clip ----------
const TINT = { up: '62,255,150', dn: '255,92,72', am: '255,184,72', cy: '88,214,255' };
let tapeSeen = new Map();                         // symbol + field -> last text; survives a tape rebuild
const boxWash = (el, c, peak = 1, ms = 1050) => { el.style.setProperty('--aw', TINT[c]); el.animate([{ opacity: 0 }, { opacity: peak, offset: .08 }, { opacity: peak * .7, offset: .4 }, { opacity: 0 }], { duration: ms, pseudoElement: '::after' }); };
const lit = new WeakMap();                        // quote -> the observer watching it
let io = null;
function scanTape() {
  const tr = $('.tape .tp-track'); if (!tr) return;
  if (!io || io.root !== tr) { io?.disconnect(); io = new IntersectionObserver(es => { if (on && !document.hidden && !calmMotion.matches) for (const e of es) if (e.isIntersecting) boxWash(e.target, 'cy', .55, 1500); }, { root: tr, rootMargin: '0px -49.5% 0px -49.5%' }); }
  const pass = new Map();                         // both loop halves show the same symbol: decide once, light both
  const diff = (key, val) => {
    if (pass.has(key)) return pass.get(key);
    const o = tapeSeen.get(key); tapeSeen.set(key, val); let c = null;
    if (o !== undefined && o !== val) { const one = s => /^[^\d]*[\d.,]+[^\d]*$/.test(s), p = num(o), n = num(val); c = one(o) && one(val) && p != null && n != null && p !== n ? (n > p ? 'up' : 'dn') : null; c ||= /\d/.test(val) ? 'cy' : 'am'; }
    pass.set(key, c); return c;
  };
  for (const q of $$('.tp-q[data-k]', tr)) {
    if (lit.get(q) !== io) { lit.set(q, io); io.observe(q); }
    const k = q.dataset.k + '|' + $('.tp-l', q)?.textContent + '|', price = $('.tp-p', q); if (!price) continue;
    let c = diff(k + 'p', price.textContent); const cells = q.nextElementSibling;
    if (cells?.classList.contains('tp-cells')) for (const e of cells.children) { const d = diff(k + $('.tp-cl', e)?.textContent, $('.tp-cv', e)?.textContent ?? ''); if (d) { boxWash(e, d); c ||= d; } }
    if (c) boxWash(q, c);
  }
  // session rails: one light runner per rail; countdown digits pulse at the moment they change
  for (const f of $$('.tape .tp-fs')) if (!$('.alv-rail', f)) { const u = mk('u', 'alv-rail'); u.append(mk('i')); f.append(u); }
  for (const e of $$('.tape :is(.tp-pc,.tf-cd)')) { cdSeen.has(e) || cdSeen.set(e, e.textContent); cdMo.observe(e, { childList: true, characterData: true, subtree: true }); }
}
const cdSeen = new WeakMap();
const cdMo = new MutationObserver(ms => { for (const e of new Set(ms.map(m => (m.target.nodeType === 1 ? m.target : m.target.parentElement)?.closest('.tp-pc,.tf-cd')))) { if (!e || cdSeen.get(e) === e.textContent) continue; cdSeen.set(e, e.textContent); if (on) e.animate([{ color: '#fff', textShadow: '0 0 5px rgba(255,255,255,.75)' }, {}], { duration: 520, easing: 'ease-out' }); } });

// ---------- world clocks: decimal temperatures, live FX, minute flips ----------
const wxSeen = new Map();
// main clock: same reading, one decimal, only when it is the reading on screen
const HERE = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
function localTemp(dec) {
  const v = $$('.w-clock .lcd-temp:not([hidden]) .lt-v > span'), c = v.length === 2 && cityFor({ tz: HERE, label: HERE.split('/').pop().replace(/_/g, ' ') }), w = c && wxGet(c.lat, c.lon);
  if (!w || Math.abs(num(v[0].textContent) - w.temp) > .5) return;
  (dec ? deg(w) : calmDeg(w)).split(' · ').forEach((s, i) => { if (v[i].textContent !== s) { if (dec && /\./.test(v[i].textContent)) flare(v[i], '#eafcff', 900); v[i].textContent = s; } });
}
const deg = c => c.temp.toFixed(1) + '°C · ' + (c.temp * 9 / 5 + 32).toFixed(1) + '°F';
const calmDeg = c => Math.round(c.temp) + '°C · ' + Math.round(c.temp * 9 / 5 + 32) + '°F';
function weather(dec = true) {
  localTemp(dec);
  const zones = load().zones;
  $$('.wtile').forEach((t, i) => {
    const z = zones[i], city = z && cityFor(z), w = city && wxGet(city.lat, city.lon), el = $('.wwx', t); if (!w || !el) return;
    const txt = [...el.childNodes].reverse().find(n => n.nodeType === 3), s = dec ? deg(w) : calmDeg(w); if (txt && txt.data !== s) txt.data = s;
    const k = z.label, o = wxSeen.get(k); wxSeen.set(k, w);
    if (!dec || !o || o === w) return; const d = +w.temp.toFixed(1) - +o.temp.toFixed(1), c = d > 0 ? 'am' : d < 0 ? 'cy' : o.code !== w.code || o.day !== w.day ? 'up' : null;   // a refresh with the same reading stays dark
    if (c) { box(el, c, { delay: i * 70, ms: 950 }); card(t, c, { delay: i * 70, peak: .5 }); }
  });
}
const LIVE = { EUR: ['EUR/USD', 1], GBP: ['GBP/USD', 1], AUD: ['AUD/USD', 1], CAD: ['USD/CAD', 0], JPY: ['USD/JPY', 0], CHF: ['USD/CHF', 0] };
const rate = new Map();                          // currency -> { v, at } from Kraken, mid of best bid and ask
const fxBase = new WeakMap();                    // .wfx -> { cur, p, nodes } as fx.js (Yahoo) painted it
const fine = v => v >= 1000 ? v.toFixed(1) : v >= 100 ? v.toFixed(3) : v >= 10 ? v.toFixed(4) : v.toFixed(5);
let ws = null, wsT = 0, wsN = 0, wsKey = '';
function readBase(line) {
  const r = $('.fx-r', line), m = r?.textContent.match(/^([\d.,]+)\s+([A-Z]{3})$/); if (!m || r.dataset.alv) return fxBase.get(line);
  const b = { cur: m[2], p: num(m[1]), pct: num($('.fx-c', line)?.textContent), nodes: [...line.childNodes].map(n => n.cloneNode(true)), dir: line.dataset.dir, title: line.title };
  fxBase.set(line, b); return b;
}
function paintFx() {
  for (const line of $$('.wtile .wfx')) {
    if (line.hidden) continue; const b = readBase(line), q = b && rate.get(b.cur), r = $('.fx-r', line); if (!b || !r) continue;
    if (!q || Date.now() - q.at > 180000 || Math.abs(q.v / b.p - 1) > .02) { if (r.dataset.alv) restoreFx(line); hitFx(line, 'y', b.p, b.pct); continue; }
    const s = fine(q.v) + ' ' + b.cur; if (r.dataset.alv && r.textContent === s) continue;
    r.textContent = s; r.dataset.alv = '1';
    const c = $('.fx-c', line), pct = b.pct == null ? null : (q.v / (b.p / (1 + b.pct / 100)) - 1) * 100;
    if (c && pct != null) { c.textContent = (pct > 0 ? '+' : pct < 0 ? '−' : '') + Math.abs(pct).toFixed(2) + '%'; line.dataset.dir = pct > .004 ? 'up' : pct < -.004 ? 'dn' : 'flat'; }
    line.title = 'USD/' + b.cur + ' ' + q.v.toFixed(6) + ' · live Kraken bid/ask mid · change vs Yahoo previous close';
    hitFx(line, 'k', num(s), pct);
  }
}
const fxLast = new WeakMap();                    // .wfx -> { src, v }: a move is only counted within one source, never Yahoo against Kraken
function hitFx(line, src, v, pct) {
  const o = fxLast.get(line); fxLast.set(line, { src, v }); if (!o || o.src !== src || o.v === v) return;
  const jump = Math.abs(v / o.v - 1) * 1e4, c = v > o.v ? 'up' : 'dn', big = jump >= 5 || Math.abs(pct ?? 0) >= .75;
  box(line, c, { ms: big ? 1100 : 820, sheen: big }); card(line.closest('.wtile'), c, { peak: big ? .8 : .55 }); if (jump >= 5) panel(c, { delay: 110 });
}
function restoreFx(line) { const b = fxBase.get(line); if (!b || !$('.fx-r[data-alv]', line)) return; line.replaceChildren(...b.nodes.map(n => n.cloneNode(true))); line.dataset.dir = b.dir; line.title = b.title; }
function openFx() {
  if (!on || document.hidden) return;
  const need = [...new Set($$('.wtile .wfx').map(l => readBase(l)?.cur).filter(c => LIVE[c]))].sort(), k = need.join();
  if (k === wsKey && (ws || wsT)) return;
  closeFx(); wsKey = k; if (!need.length) return;
  const s = ws = new WebSocket('wss://ws.kraken.com/v2'), by = Object.fromEntries(need.map(c => [LIVE[c][0], c]));
  s.onopen = () => s.send(JSON.stringify({ method: 'subscribe', params: { channel: 'ticker', event_trigger: 'bbo', symbol: Object.keys(by) } }));
  s.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } if (m.channel !== 'ticker' || !Array.isArray(m.data)) return; wsN = 0;
    for (const d of m.data) { const c = by[d.symbol]; if (!c || !(d.bid > 0) || !(d.ask >= d.bid) || d.ask / d.bid > 1.005) continue; const mid = (d.bid + d.ask) / 2; rate.set(c, { v: LIVE[c][1] ? 1 / mid : mid, at: Date.now() }); } };
  s.onclose = () => { if (ws !== s) return; ws = null; wsT = setTimeout(() => { wsT = 0; wsKey = ''; openFx(); }, Math.min(60000, 2000 * 2 ** wsN++)); };
}
function closeFx() { clearTimeout(wsT); wsT = 0; wsKey = ''; const s = ws; ws = null; if (s) { s.onclose = s.onmessage = null; try { s.close(); } catch {} } }

// ---------- 1 s heartbeat ----------
let minute = -1;
function pulse() {
  if (!on || document.hidden) return;
  if (!fits()) { fx.hidden = true; return; } fx.hidden = false;
  place(); const d = new Date(); paintSecs(d);
  flare($('.w-clock .lcd .secs .live'), '#ffe3a0', 620);
  buzzTop(performance.now());
  if (minute !== d.getMinutes()) { const first = minute < 0; minute = d.getMinutes(); if (!first) { flare($('.w-clock .dm'), '#f2fffb', 1100); flare($('.w-clock .dow'), tok('--alv-lit2', '#7dffd9'), 900); wash($('.w-clock .lcd'), 'cy', { s: 'soft', ms: 1000 }); $$('.w-world .wtile').forEach((t, i) => { box($('.w-r', t), 'cy', { ms: 1150, delay: i * 45, gap: 0 }); card(t, 'cy', { ms: 1250, delay: i * 45, peak: .62 }); }); panel('mint', { delay: 120, gap: 0 }); } }
  if (!calmMotion.matches) for (const e of $$('.w-world .w-r')) e.animate([{ opacity: 1 }, { opacity: .5 }], { duration: 800, easing: 'ease-out', pseudoElement: '::before' });
  scanTiles(); scanChart(); scanGauges(); scanTape(); weather(); openFx(); paintFx();
}
// a panel rebuild or a 60 s Yahoo repaint is dressed again before the next frame, so digits never jump between formats
const mo = new MutationObserver(() => { if (on && fits()) { weather(); paintFx(); } });
let moOn = null;
const watchWorld = () => { const w = $('.w-world .body'); if (w && moOn !== w) { mo.disconnect(); mo.observe(w, { childList: true, subtree: true }); moOn = w; } };
const again = () => { if (on) requestAnimationFrame(place); };
addEventListener('resize', again); addEventListener('scroll', again, { passive: true });

function start() { if (beat || document.hidden) return; if (!raf && !calmMotion.matches) raf = requestAnimationFrame(frame); const run = () => { watchWorld(); pulse(); beat = setTimeout(run, 1005 - Date.now() % 1000); }; beat = 1; run(); }
function stop() { cancelAnimationFrame(raf); raf = 0; clearTimeout(beat); beat = 0; closeFx(); mo.disconnect(); moOn = null; io?.disconnect(); io = null; cdMo.disconnect(); }
document.addEventListener('visibilitychange', () => { if (!on) return; if (document.hidden) stop(); else { seen = new WeakMap(); tapeSeen = new Map(); minute = -1; start(); } });

// ---------- the switch itself ----------
let offT = 0, offDone = null;
function set(next, user) {
  if (on === next) return; on = next; if (offDone) { clearTimeout(offT); offDone(); }   // flipped back mid power-down: finish it first
  sw.setAttribute('aria-checked', String(on));
  if (user) try { localStorage.setItem(KEY, on ? 'alive' : 'calm'); } catch {}
  const quiet = calmMotion.matches || !user, H = innerHeight;
  if (on) {
    root.dataset.alive = '1'; fx.hidden = false; seen = new WeakMap(); tapeSeen = new Map(); minute = -1; wxSeen.clear(); buzz = 0; start();
    if (!quiet) {
      ignite(); const D = 430;   // the bar strikes first, then the light runs down the board
      wave.animate([{ opacity: 1, transform: 'translateY(-30vh)' }, { opacity: 1, offset: .9 }, { opacity: 0, transform: 'translateY(100vh)' }], { duration: 650, delay: D, easing: 'cubic-bezier(.35,.05,.6,1)' });
      for (const [e, o] of pinned) if (o.className === 'alv-fr') { const r = e.getBoundingClientRect(); o.animate([{ opacity: 0 }, { opacity: 1, offset: .16 }, { opacity: 1, offset: .4 }, { opacity: .42 }], { duration: 900, delay: D + Math.max(0, r.top / H) * 520, fill: 'backwards', easing: 'ease-out' });
        wash(e, 'up', { s: 'soft', ms: 900, delay: D + Math.max(0, r.top / H) * 520, gap: 0, peak: .9 }); }
    }
  } else {
    stop(); delete root.dataset.alive;
    $$('.wtile .wfx').forEach(restoreFx); weather(false);
    for (const w of washes.values()) { w.a?.cancel(); w.b?.cancel(); }
    const done = offDone = () => { offDone = null; fx.hidden = true; for (const o of pinned.values()) o.remove(); pinned.clear(); for (const w of washes.values()) w.el.remove(); washes = new Map(); };
    if (quiet) return done();
    for (const e of $$('.hd .brand,.hd .stamp')) e.animate([{ opacity: 0 }, { opacity: 0, offset: .45 }, { opacity: 1 }], { duration: 480 });
    veil.animate([{ opacity: .42 }, { opacity: 0 }], { duration: 480, easing: 'ease-out' });
    for (const o of pinned.values()) o.animate([{ opacity: .6 }, { opacity: 0 }], { duration: 420, fill: 'forwards', easing: 'ease-out' });
    offT = setTimeout(done, 500);
  }
}
// Every launch starts in CALM. V or the header switch enables ALIVE for this session.
const q = new URLSearchParams(location.search).get('alive');
try { localStorage.removeItem(KEY); } catch {}
set(q != null && q !== '0', false);
