// Static, thin seven-segment readout for the chart. Each character has a fixed slot.
import { h } from './util.js';

const SEG = {
  a: 'M2.8 1.5H9.2', b: 'M10.2 2.5V7.7', c: 'M10.2 9.3V14.5',
  d: 'M2.8 15.5H9.2', e: 'M1.8 9.3V14.5', f: 'M1.8 2.5V7.7', g: 'M2.8 8.5H9.2'
};
const MAP = { '0':'abcdef', '1':'bc', '2':'abdeg', '3':'abcdg', '4':'bcfg', '5':'acdfg', '6':'acdefg', '7':'abc', '8':'abcdefg', '9':'abcdfg' };
const EXTRA = {
  '.': [4.2, 'M2 15.5h.01'],
  ',': [4.2, 'M2.4 14.8L1.5 16.6'],
  ':': [4.2, 'M2.1 5.5h.01M2.1 11.5h.01'],
  '/': [7.2, 'M1.3 15.5L5.9 1.5'],
  '-': [7.2, 'M1.3 8.5H5.9'],
  '+': [8.2, 'M1.3 8.5H6.9M4.1 5.7V11.3'],
  '%': [11, 'M1.8 15.3L9.2 1.7M2.1 2.2H3.9V5H2.1ZM7.1 12H8.9V14.8H7.1Z'],
  'K': [10, 'M1.8 1.5V15.5M8.5 1.5L2 8.5L8.5 15.5'],
  'M': [12, 'M1.5 15.5V1.5L6 8.5L10.5 1.5V15.5'],
  'B': [10, 'M1.8 1.5V15.5H8.5V8.5H1.8M1.8 1.5H8.5V8.5'],
  ' ': [4.2, ''],
  '—': [7.2, 'M1.3 8.5H5.9']
};
const GLYPH = {};
for (const [k, v] of Object.entries(MAP)) GLYPH[k] = [12, [...v].map(s => SEG[s]).join('')];
Object.assign(GLYPH, EXTRA);

function compact(v) {
  if (!Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  const f = (n, s) => {
    const t = n.toFixed(n < 100 ? 1 : 0);
    return t + s;
  };
  if (a >= 999.95e6) return f(v / 1e9, 'B');
  if (a >= 999.5e3) return f(v / 1e6, 'M');
  if (a >= 999.95) return f(v / 1e3, 'K');
  if (a >= 100) return v.toFixed(0);
  return v.toFixed(a >= 10 ? 1 : 2);
}

export function createReadout(fmtPrice, fmtT) {
  const fields = {};
  const inner = h('div', { class: 'cro-in' });
  const el = h('div', { class: 'cro', role: 'group', 'aria-label': 'Candle readout' }, inner);
  const defs = [['t','', 'cro-time'], ['o','O',''], ['h','H','cro-h'], ['l','L','cro-l'], ['c','C',''], ['v','VOL',''], ['p','CHG','']];
  defs.forEach(([k, lab, cls], i) => {
    if (i) inner.append(h('span', { class: 'cro-sep', 'aria-hidden': 'true' }, '·'));
    const value = h('span', { class: 'cro-v', 'aria-hidden': 'true' });
    const sr = h('span', { class: 'cro-sr' });
    const unit = h('span', { class: 'cro-u' });
    const f = h('span', { class: 'cro-f ' + cls, 'data-f': k }, lab ? h('span', { class: 'cro-k' }, lab) : null, value, sr, unit);
    inner.append(f);
    fields[k] = { f, value, sr, unit, slots: [], text: null };
  });

  function put(k, text) {
    const q = fields[k];
    if (q.text === text) return false;
    q.text = text;
    q.sr.textContent = text;
    const chars = [...text];
    while (q.slots.length < chars.length) {
      const path = h('svg:path', { d: '', fill: 'none', stroke: 'currentColor', 'stroke-width': '1', 'stroke-linecap': 'butt', 'stroke-linejoin': 'miter' });
      const svg = h('svg:svg', { class: 'cro-g', focusable: 'false', 'aria-hidden': 'true' }, path);
      q.value.append(svg);
      q.slots.push({ svg, path, ch: null });
    }
    while (q.slots.length > chars.length) q.slots.pop().svg.remove();
    chars.forEach((ch, i) => {
      const s = q.slots[i];
      if (s.ch === ch) return;
      const g = GLYPH[ch] || GLYPH['—'];
      s.ch = ch;
      s.svg.setAttribute('viewBox', '0 0 ' + g[0] + ' 17');
      s.svg.style.width = (g[0] / 12 * .64) + 'em';
      s.path.setAttribute('d', g[1]);
      s.path.setAttribute('stroke-linecap', ch === '.' || ch === ':' ? 'round' : 'butt');
    });
    return true;
  }

  const widthOf = text => [...text].reduce((s, ch) => s + (GLYPH[ch] || GLYPH['—'])[0] / 12 * .64, 0);
  function values(c, range, weekly) {
    const time = weekly || range === '1Y' || range === '5Y' || range === 'ALL' ? fmtT(c.t, 'full') : fmtT(c.t, 'tip');
    const ch = c.o ? (c.c - c.o) / c.o * 100 : 0;
    const sign = ch < 0 && Math.abs(ch) >= .005 ? '-' : '+';
    return { t: time, o: fmtPrice(c.o), h: fmtPrice(c.h), l: fmtPrice(c.l), c: fmtPrice(c.c), v: compact(c.v), p: sign + Math.abs(ch).toFixed(2) + '%' };
  }
  let lastShape = '', cacheKey = '', widths = {};
  function update(c, range, sym, weekly, series) {
    if (!c) { el.hidden = true; return false; }
    el.hidden = false;
    const vals = values(c, range, weekly);
    const u = sym || 'BTC';
    const key = [range, u, weekly, series.length, series[0]?.t, series.at(-1)?.t].join('|');
    let changed = false;
    if (key !== cacheKey) {
      cacheKey = key; widths = {};
      for (const row of series) {
        const v = values(row, range, weekly);
        for (const k of Object.keys(v)) widths[k] = Math.max(widths[k] || 0, widthOf(v[k]));
      }
      for (const k of Object.keys(widths)) fields[k].value.style.minWidth = '';
      changed = true;
    }
    for (const k of Object.keys(vals)) {
      if (put(k, vals[k])) changed = true;
      const w = widthOf(vals[k]);
      if (w > (widths[k] || 0) + .001) widths[k] = w;
      const desired = (widths[k] || 0).toFixed(4) + 'em';
      if (fields[k].value.style.minWidth !== desired) { fields[k].value.style.minWidth = desired; changed = true; }
    }
    if (fields.v.unit.textContent !== u) { fields.v.unit.textContent = u; changed = true; }
    el.dataset.t = String(c.t);
    const shape = Object.keys(widths).map(k => widths[k].toFixed(4)).join('|') + u;
    if (shape !== lastShape) { lastShape = shape; return true; }
    return false;
  }
  return { el, inner, update };
}
