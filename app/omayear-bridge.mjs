#!/usr/bin/env node
// OmaKarDeck <-> Oma Year planner data bridge. Optional, off unless installed with --omayear-bridge.
// READ-ONLY v1: GET /v1/planner returns the planner's saved plans (title, dates, tag, colour, type) read from
// Chromium's localStorage database. Nothing is ever written: the LevelDB folder is COPIED to a private temp
// folder, the copy is read, and the copy is deleted. Oma Year itself is never modified or launched.
// Listens on 127.0.0.1 only; every request needs its own 256-bit bearer token; Host and Origin are checked.
import { createServer } from 'node:http';
import { readFileSync, statSync, mkdtempSync, cpSync, rmSync, readdirSync } from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { latest } from './leveldb-ro.mjs';

const PORT = +(process.env.OMAKARDECK_OMAYEAR_PORT || 5180);
const HOST = '127.0.0.1';
const CONF = process.env.XDG_CONFIG_HOME || join(process.env.HOME, '.config');
const TOKEN_FILE = process.env.OMAKARDECK_OMAYEAR_TOKEN_FILE || join(CONF, 'omakardeck', 'omayear.token');
const LDB_DIR = process.env.OMAKARDECK_OMAYEAR_LDB || join(CONF, 'chromium', 'Default', 'Local Storage', 'leveldb');
const ORIGINS = new Set((process.env.OMAKARDECK_ORIGINS || 'http://127.0.0.1:5178,http://localhost:5178').split(',').map(s => s.trim()).filter(Boolean));
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const KEY = Buffer.from('_file://\x00\x01year-planner/v1', 'latin1');   // Oma Year runs from file:// in Chromium

let TOKEN;
try {
  const st = statSync(TOKEN_FILE);
  if (st.mode & 0o077) { console.error('omayear-bridge: token file must be 0600'); process.exit(1); }
  TOKEN = Buffer.from(readFileSync(TOKEN_FILE, 'utf8').trim());
  if (TOKEN.length < 32) throw new Error('short');
} catch { console.error('omayear-bridge: no usable token at', TOKEN_FILE); process.exit(1); }

// Chromium localStorage value: first byte 0 = UTF-16LE, 1 = Latin-1.
function decode(v) { return v[0] === 0 ? v.subarray(1).toString('utf16le') : v.subarray(1).toString('latin1'); }
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const HEX = /^#[0-9a-fA-F]{6}$/;
const str = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, n) : '');
function sanitizePlans(raw) {
  let d; try { d = JSON.parse(raw); } catch { return null; }
  if (!d || !Array.isArray(d.plans)) return null;
  const plans = [];
  for (const p of d.plans.slice(0, 500)) {
    if (!p || typeof p !== 'object') continue;
    const start = str(p.start, 10), end = str(p.end, 10) || start, title = str(p.title, 120).trim();
    if (!ISO.test(start) || !ISO.test(end) || !title) continue;
    plans.push({
      id: str(p.id, 64), title, start, end: end < start ? start : end,
      tag: str(p.tag, 32), color: HEX.test(p.color || '') ? p.color : '#74a869',
      type: ['Trip', 'Event', 'Reminder'].includes(p.type) ? p.type : (end > start ? 'Trip' : 'Event'),
    });
  }
  return plans;
}

let cache = null;   // { sig, at, body }
function signature() {
  try { return readdirSync(LDB_DIR).filter(f => /\.(ldb|sst|log)$/.test(f)).map(f => { const s = statSync(join(LDB_DIR, f)); return `${f}:${s.size}:${s.mtimeMs}`; }).sort().join('|'); } catch { return null; }
}
function readPlanner() {
  const sig = signature();
  if (sig == null) return { status: 404, body: { error: 'Oma Year data not found', plans: [] } };
  if (cache && cache.sig === sig && Date.now() - cache.at < 60000) return cache.res;
  const tmp = mkdtempSync(join(process.env.XDG_RUNTIME_DIR || tmpdir(), 'okd-oy-'));
  let res;
  try {
    for (const f of readdirSync(LDB_DIR)) if (/\.(ldb|sst|log)$/.test(f)) cpSync(join(LDB_DIR, f), join(tmp, f));
    const r = latest(tmp, KEY);
    if (!r || r.deleted || !r.value) res = { status: 200, body: { source: 'oma-year', found: false, plans: [] } };
    else {
      const plans = sanitizePlans(decode(r.value));
      res = plans ? { status: 200, body: { source: 'oma-year', found: true, readOnly: true, plans } } : { status: 502, body: { error: 'planner data unreadable', plans: [] } };
    }
  } catch { res = { status: 500, body: { error: 'read failed', plans: [] } }; }
  finally { rmSync(tmp, { recursive: true, force: true }); }
  cache = { sig, at: Date.now(), res };
  return res;
}

const hits = new Map();
function limited(ip) { const now = Date.now(); const h = (hits.get(ip) || []).filter(t => now - t < 1000); h.push(now); hits.set(ip, h); return h.length > 10; }
function authed(req) {
  const m = /^Bearer ([\w-]+)$/.exec(req.headers.authorization || '');
  if (!m) return false;
  const b = Buffer.from(m[1]);
  return b.length === TOKEN.length && timingSafeEqual(b, TOKEN);
}
createServer((req, res) => {
  const origin = req.headers.origin;
  const send = (code, obj) => {
    res.statusCode = code;
    res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store'); res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    if (origin && ORIGINS.has(origin)) { res.setHeader('access-control-allow-origin', origin); res.setHeader('vary', 'Origin'); }
    res.end(obj ? JSON.stringify(obj) : undefined);
  };
  if (!HOSTS.has(req.headers.host || '')) return send(421, { error: 'host' });
  if (origin && !ORIGINS.has(origin)) return send(403, { error: 'origin' });
  if (limited(req.socket.remoteAddress)) return send(429, { error: 'slow down' });
  if (req.method === 'OPTIONS') {
    if (!origin) return send(403, { error: 'origin' });
    res.setHeader('access-control-allow-methods', 'GET');
    res.setHeader('access-control-allow-headers', 'authorization');
    res.setHeader('access-control-max-age', '600');
    if (req.headers['access-control-request-private-network'] === 'true') res.setHeader('access-control-allow-private-network', 'true');
    return send(204);
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, { error: 'read-only' });   // v1 has no writes
  if (!authed(req)) return send(401, { error: 'token' });
  const path = (req.url || '').split('?')[0];
  if (path === '/v1/status') return send(200, { bridge: 'omayear', readOnly: true, data: signature() != null });
  if (path === '/v1/planner') { const r = readPlanner(); return send(r.status, r.body); }
  return send(404, { error: 'not found' });
}).listen(PORT, HOST, () => console.log(`omayear-bridge (read-only) on http://${HOST}:${PORT} (origins: ${[...ORIGINS].join(', ')})`));
