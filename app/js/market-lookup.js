import { futQuotes, FUTURES } from './futures.js';
import { XSTOCKS } from './xstocks.js';
import { rank } from './search.js';

const proxy = cfg => (cfg.newsProxy || '/api/rss').replace(/[^/]*$/, 'markets');
async function json(url) {
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 9000);
  try {
    const r = await fetch(url, { signal: ctl.signal, referrerPolicy: 'no-referrer' });
    if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
    return await r.json();
  } finally { clearTimeout(tm); }
}
let krakenCatalog = null;
export function loadKrakenCatalog(items) {
  if (!krakenCatalog) krakenCatalog = json('https://api.kraken.com/0/public/AssetPairs').then(j => {
    if (j.error?.length) throw new Error(j.error[0]);
    const names = Object.fromEntries(items.filter(i => i.data.src === 'kraken' && !i.data.stock).map(i => [i.data.sym, i.data.name || i.label]));
    const out = [];
    for (const p of Object.values(j.result || {})) {
      if (!p.wsname || (p.status && p.status !== 'online')) continue;
      let [sym, q] = p.wsname.split('/');
      sym = ({ XBT: 'BTC', XDG: 'DOGE' })[sym] || sym;
      if (!sym || !q || sym.length > 8 || !/^[A-Z0-9.]+$/.test(sym) || !/^[A-Z]{3,5}$/.test(q)) continue;
      const pair = sym + '/' + q, name = names[sym] || sym;
      out.push({ label: q === 'USD' ? sym : pair, sub: name === sym ? pair + ' · Kraken' : name + ' · ' + pair, keys: [sym, pair, name], rank: q === 'USD' ? 0 : .8,
        data: { src: 'kraken', sym, name, pair, stock: false } });
    }
    return out;
  }).catch(e => { krakenCatalog = null; throw e; });
  return krakenCatalog;
}

const searches = new Map();
export async function searchYahoo(q, cfg) {
  const key = q.trim().toLowerCase();
  if (searches.has(key)) return searches.get(key);
  const p = json(proxy(cfg) + '?search=' + encodeURIComponent(key)).then(j => (j.results || []).map(d => ({
    label: d.src === 'yahoo' ? d.pair : d.sym,
    sub: d.name + ' · ' + (d.src === 'yahoo' ? 'Futures' : 'Yahoo'),
    keys: [d.sym, d.pair, d.name], rank: .3, data: d
  })));
  searches.set(key, p);
  p.catch(() => searches.delete(key));
  if (searches.size > 100) searches.delete(searches.keys().next().value);
  return p;
}

export function searchSuggestions(items, kraken, yahoo, q, cfg) {
  const direct = [];
  const seen = new Set();
  const all = [];
  for (const it of [...items, ...kraken]) {
    if (it.data.src === 'finnhub' || seen.has(it.data.pair)) continue;
    seen.add(it.data.pair); all.push(it);
  }
  if (!q.trim()) {
    return all.filter(i => !cfg.symbols.some(s => s.sym === i.data.sym)).slice(0, 6);
  }
  direct.push(...rank(all, q, 6));
  const result = [];
  const used = new Set();
  // Keep both crypto and stock/futures matches visible.
  const merged = [];
  for (let i = 0; i < Math.max(direct.length, yahoo.length); i++) {
    if (direct[i]) merged.push(direct[i]);
    if (yahoo[i]) merged.push(yahoo[i]);
  }
  const nq = q.trim().toUpperCase();
  const exact = it => it.label.toUpperCase() === nq || it.data.pair.toUpperCase() === nq ? 0 : 1;
  merged.sort((a, b) => exact(a) - exact(b));
  for (const it of merged) {
    if (used.has(it.data.pair)) continue;
    used.add(it.data.pair); result.push(it);
    if (result.length >= 7) break;
  }
  return result;
}

export async function validateMarket(d, cfg) {
  try {
    if (!d || d.sym.length > 8) return { status: 'not-found' };
    if (d.src === 'yahoo' || d.src === 'ystock' || d.src === 'finnhub') {
      const sym = d.src === 'finnhub' ? d.sym : d.pair;
      const x = await futQuotes(cfg, [sym]), q = x[sym]?.q;
      if (q && Number.isFinite(q.p) && q.p > 0) return { status: 'ok', data: d.src === 'finnhub' ? { ...d, src: 'ystock', pair: sym } : d, yq: q };
      return { status: 'not-found' };
    }
    const u = new URL('https://api.kraken.com/0/public/Ticker');
    u.searchParams.set('pair', d.pair);
    if (d.stock) u.searchParams.set('asset_class', 'tokenized_asset');
    const j = await json(u);
    if (j.error?.length) {
      if (j.error.every(e => /Unknown asset pair|Invalid arguments/i.test(e))) return { status: 'not-found' };
      return { status: 'unavailable' };
    }
    const v = Object.values(j.result || {})[0], last = Number(v?.c?.[0]);
    if (!(last > 0)) return { status: 'not-found' };
    const open = Number(v.o), chg = open > 0 ? last - open : 0;
    return { status: 'ok', data: d, quote: { last, chg, pct: open > 0 ? chg / open * 100 : 0, high: Number(v.h?.[1] ?? v.h?.[0]), low: Number(v.l?.[1] ?? v.l?.[0]), vol: Number(v.v?.[1] ?? 0), at: Date.now() } };
  } catch { return { status: 'unavailable' }; }
}

export async function lookupMarket(raw, cfg, items) {
  const input = String(raw || '').trim().toUpperCase();
  if (!input) return { status: 'not-found' };
  const candidates = items.filter(i => i.label === input || i.data.pair.toUpperCase() === input).map(i => i.data);
  if (/^[A-Z0-9]{1,6}=F$/.test(input)) {
    const sym = input.slice(0, -2), f = FUTURES.find(x => x[0] === sym);
    candidates.push({ src: 'yahoo', sym, name: f ? f[1] : sym + ' futures', pair: input, stock: false });
  } else if (/^[A-Z0-9.]{1,8}\/[A-Z]{3,5}$/.test(input)) {
    const [base, q] = input.split('/');
    if (base.endsWith('X') && XSTOCKS.includes(base.slice(0, -1))) candidates.push({ src: 'kraken', sym: base.slice(0, -1), name: base.slice(0, -1) + ' xStock', pair: base.slice(0, -1) + 'x/' + q, stock: true });
    else candidates.push({ src: 'kraken', sym: base, name: base, pair: input, stock: false });
  } else if (/^[A-Z0-9.]{1,8}$/.test(input)) {
    if (/^[A-Z]/.test(input)) candidates.push({ src: 'ystock', sym: input, name: input, pair: input, stock: true });
    candidates.push({ src: 'kraken', sym: input, name: input, pair: input + '/USD', stock: false });
  }
  let unavailable = false;
  const seen = new Set();
  for (const d of candidates) {
    if (seen.has(d.pair)) continue;
    seen.add(d.pair);
    const r = await validateMarket(d, cfg);
    if (r.status === 'ok') return r;
    if (r.status === 'unavailable') unavailable = true;
  }
  return { status: unavailable ? 'unavailable' : 'not-found' };
}
