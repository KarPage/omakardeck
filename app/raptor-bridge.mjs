#!/usr/bin/env node
// OmaKarDeck <-> OmaRaptor bridge. Optional, off unless installed with --raptor-bridge.
// Listens on 127.0.0.1 only and talks to OmaRaptor's existing mpv IPC socket
// ($XDG_RUNTIME_DIR/omaraptor-$UID.sock, or omaraptor-$UID-<pid>.sock for extra players).
// OmaRaptor itself is never modified. Only the commands in CMDS can reach mpv.
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';

const PORT = +(process.env.OMAKARDECK_BRIDGE_PORT || 5179);
const HOST = '127.0.0.1';
const RUN = process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid()}`;
const UID = process.getuid();
const TOKEN_FILE = process.env.OMAKARDECK_BRIDGE_TOKEN_FILE || join(process.env.XDG_CONFIG_HOME || join(process.env.HOME, '.config'), 'omakardeck', 'bridge.token');
const ORIGINS = new Set((process.env.OMAKARDECK_ORIGINS || 'http://127.0.0.1:5178,http://localhost:5178').split(',').map(s => s.trim()).filter(Boolean));
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

let TOKEN;
try {
  const st = statSync(TOKEN_FILE);
  if (st.mode & 0o077) { console.error('bridge: token file must be 0600'); process.exit(1); }
  TOKEN = Buffer.from(readFileSync(TOKEN_FILE, 'utf8').trim());
  if (TOKEN.length < 32) throw new Error('short');
} catch (e) { console.error('bridge: no usable token at', TOKEN_FILE); process.exit(1); }

// ---------- mpv IPC ----------
function sockets() {
  const out = [];
  const main = join(RUN, `omaraptor-${UID}.sock`);
  try { if (statSync(main).isSocket()) out.push(main); } catch {}
  try { for (const f of readdirSync(RUN)) if (new RegExp(`^omaraptor-${UID}-\\d+\\.sock$`).test(f)) out.push(join(RUN, f)); } catch {}
  return out;
}
let rid = 0;
function ipc(sock, cmds, timeout = 800) {
  return new Promise((resolve) => {
    const want = new Map(); const res = [];
    const c = connect(sock); let buf = '';
    const done = () => { clearTimeout(t); c.destroy(); resolve(res); };
    const t = setTimeout(done, timeout);
    c.on('error', done);
    c.on('connect', () => { for (let i = 0; i < cmds.length; i++) { const id = ++rid; want.set(id, i); c.write(JSON.stringify({ command: cmds[i], request_id: id }) + '\n'); } });
    c.on('data', d => {
      buf += d; if (buf.length > 1e6) return done();
      let n; while ((n = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, n); buf = buf.slice(n + 1);
        try { const m = JSON.parse(line); if (want.has(m.request_id)) { res[want.get(m.request_id)] = m; want.delete(m.request_id); if (!want.size) done(); } } catch {}
      }
    });
  });
}
async function pick() {
  for (const s of sockets()) { const [r] = await ipc(s, [['get_property', 'pid']], 400); if (r?.error === 'success') return s; }
  return null;
}
const PROPS = ['media-title', 'time-pos', 'duration', 'pause', 'volume', 'mute', 'path', 'af-metadata/ytfeq', 'idle-active'];
async function status() {
  const s = await pick();
  if (!s) return { player: false };
  const r = await ipc(s, PROPS.map(p => ['get_property', p]));
  const v = i => (r[i]?.error === 'success' ? r[i].data : null);
  const num = x => (typeof x === 'number' && isFinite(x) ? x : null);
  let host = null; try { host = new URL(v(6)).host; } catch {}
  const md = v(7), db = x => { const n = parseFloat(x); return isFinite(n) ? Math.max(-90, Math.min(0, n)) : null; };
  const levels = md && db(md['lavfi.astats.1.Peak_level']) != null ? { l: db(md['lavfi.astats.1.Peak_level']), r: db(md['lavfi.astats.2.Peak_level'] ?? md['lavfi.astats.1.Peak_level']), rms: db(md['lavfi.astats.Overall.RMS_level']) } : null;
  const idle = !!v(8);
  if (idle) return { player: true, idle: true, title: '', position: null, duration: null, paused: true, volume: num(v(4)), muted: !!v(5), host: null, levels: null };
  return { player: true, idle: false, title: String(v(0) ?? '').slice(0, 300), position: num(v(1)), duration: num(v(2)), paused: !!v(3), volume: num(v(4)), muted: !!v(5), host, levels };
}
const httpUrl = u => { try { const x = new URL(u); return (x.protocol === 'https:' || x.protocol === 'http:') && u.length <= 2048 && !/[\s\u0000-\u001f]/.test(u) ? x.href : null; } catch { return null; } };
const fin = (v, a, b) => (typeof v === 'number' && isFinite(v) ? Math.min(b, Math.max(a, v)) : null);
// The whole allowlist. Each entry builds fixed mpv commands; nothing from the request is passed through raw.
const CMDS = {
  toggle: () => [['cycle', 'pause']],
  play: () => [['set_property', 'pause', false]],
  pause: () => [['set_property', 'pause', true]],
  next: () => [['playlist-next', 'weak']],
  prev: () => [['playlist-prev', 'weak']],
  seek: b => { const s = fin(b.value, 0, 86400); return s == null ? null : [['seek', s, 'absolute']]; },
  volume: b => { const s = fin(b.value, 0, 100); return s == null ? null : [['set_property', 'volume', Math.round(s)]]; },
  load: b => { const u = httpUrl(b.url); return u ? [['loadfile', u, 'replace']] : null; },
};

// ---------- HTTP ----------
const hits = new Map();
function limited(ip) { const now = Date.now(); const h = (hits.get(ip) || []).filter(t => now - t < 1000); h.push(now); hits.set(ip, h); return h.length > 25; }
function authed(req) {
  const m = /^Bearer ([\w-]+)$/.exec(req.headers.authorization || '');
  if (!m) return false;
  const b = Buffer.from(m[1]);
  return b.length === TOKEN.length && timingSafeEqual(b, TOKEN);
}
createServer(async (req, res) => {
  const origin = req.headers.origin;
  const send = (code, obj) => {
    res.statusCode = code;
    res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store'); res.setHeader('x-content-type-options', 'nosniff');
    if (origin && ORIGINS.has(origin)) { res.setHeader('access-control-allow-origin', origin); res.setHeader('vary', 'Origin'); }
    res.end(obj ? JSON.stringify(obj) : undefined);
  };
  if (!HOSTS.has(req.headers.host || '')) return send(421, { error: 'host' });          // DNS-rebinding defence
  if (origin && !ORIGINS.has(origin)) return send(403, { error: 'origin' });               // CSRF: foreign pages
  if (limited(req.socket.remoteAddress)) return send(429, { error: 'slow down' });
  const path = (req.url || '').split('?')[0];
  if (req.method === 'OPTIONS') {
    if (!origin) return send(403, { error: 'origin' });
    res.setHeader('access-control-allow-methods', 'GET, POST');
    res.setHeader('access-control-allow-headers', 'authorization, content-type');
    res.setHeader('access-control-max-age', '600');
    if (req.headers['access-control-request-private-network'] === 'true') res.setHeader('access-control-allow-private-network', 'true');
    return send(204);
  }
  if (!authed(req)) return send(401, { error: 'token' });
  try {
    if (req.method === 'GET' && path === '/v1/status') return send(200, await status());
    if (req.method === 'POST' && path === '/v1/cmd') {
      if (!/^application\/json\b/.test(req.headers['content-type'] || '')) return send(415, { error: 'json only' });
      let raw = '';
      for await (const ch of req) { raw += ch; if (raw.length > 4096) return send(413, { error: 'too large' }); }
      let b; try { b = JSON.parse(raw); } catch { return send(400, { error: 'bad json' }); }
      const make = Object.hasOwn(CMDS, b?.cmd) ? CMDS[b.cmd] : null;
      if (!make) return send(400, { error: 'command not allowed' });
      const cmds = make(b); if (!cmds) return send(400, { error: 'bad value' });
      const s = await pick(); if (!s) return send(409, { error: 'OmaRaptor is not running' });
      const [r] = await ipc(s, cmds);
      if (b.cmd === 'next' && r?.error !== 'success') await ipc(s, [['script-message', 'omaraptor-autoplay', 'next']]);
      return send(200, { ok: true });
    }
    return send(404, { error: 'not found' });
  } catch { return send(500, { error: 'bridge error' }); }
}).listen(PORT, HOST, () => console.log(`raptor-bridge on http://${HOST}:${PORT} (origins: ${[...ORIGINS].join(', ')})`));
