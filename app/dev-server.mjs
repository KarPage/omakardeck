// OmaKarDeck local dev server: static files + /api/rss. Loopback only.
// Run: node dev-server.mjs   ->  http://127.0.0.1:5178
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import rss from './api/rss.js';
import markets from './api/markets.js';
import { systemApps, useExistingSensors } from './tools/system-apps.mjs';
import { HEADERS } from './tools/headers.mjs';
import { readdirSync, readFileSync as rf } from 'node:fs';

// Read-only deck memory endpoint for the 1A memory indicator (added Dec 23, 2026). Same method as ~/.local/bin/omakardeck-memwatch:
// the biggest non-extension renderer in the deck browser profile, VmRSS from /proc/<pid>/status.
const MEMPROFILE = process.env.OKD_MEM_PROFILE || join(process.env.HOME || homedir(), '.local/share/omakardeck/browser-profile');
function deckMemory() {
  let best = null, total = 0, n = 0, pids = [];
  try { pids = readdirSync('/proc').filter(x => /^\d+$/.test(x)); } catch {}
  for (const pid of pids) {
    let cmd; try { cmd = rf('/proc/' + pid + '/cmdline', 'utf8').replace(/\0/g, ' '); } catch { continue; }
    if (!cmd.includes('--user-data-dir=' + MEMPROFILE)) continue;
    let rss = 0; try { rss = +((rf('/proc/' + pid + '/status', 'utf8').match(/^VmRSS:\s+(\d+)/m) || [])[1] || 0); } catch { continue; }
    total += rss; n++;
    if (cmd.includes('--type=renderer') && !cmd.includes('--extension-process') && (!best || rss > best.rss)) best = { pid: +pid, rss };
  }
  return { ok: !!best, pid: best ? best.pid : null, rendererMB: best ? Math.round(best.rss / 1024) : null, deckTotalMB: Math.round(total / 1024), procs: n, at: Date.now() };
}


// Read-only live system sensors for the local system squares row (TEMP, FAN, DISK, LOAD, BATT), installed Dec 23, 2026. Local Linux only.
// Same JSON shape as the approved preview's /api/sysstat. Samples every 2 s and keeps the last 150 samples (5 min) as history.
import { statfsSync } from 'node:fs';
import { cpus as osCpus, homedir } from 'node:os';
function sysRd(p) { try { return rf(p, 'utf8').trim(); } catch { return null; } }
function sysNum(p) { const v = sysRd(p); if (v == null || v === '') return null; const n = +v; return Number.isFinite(n) ? n : null; }
let HWMON = null;
function hwmon(name, labelPrefix, label) {
  if (!HWMON) { HWMON = {}; try { for (const d of readdirSync('/sys/class/hwmon')) { const n = sysRd('/sys/class/hwmon/' + d + '/name'); if (n && !HWMON[n]) HWMON[n] = '/sys/class/hwmon/' + d; } } catch {} }
  const dir = HWMON[name]; if (!dir) return null;
  try { for (const f of readdirSync(dir)) { const m = f.match(new RegExp('^(' + labelPrefix + '\\d+)_label$')); if (m && sysRd(dir + '/' + f) === label) return sysNum(dir + '/' + m[1] + '_input'); } } catch {}
  return null;
}
function cpuTimes() {
  const p = (sysRd('/proc/stat') || '').split('\n')[0].trim().split(/\s+/).slice(1, 9).map(Number);
  const idle = (p[3] || 0) + (p[4] || 0); // idle + iowait
  return { idle, total: p.reduce((a, b) => a + (b || 0), 0) };
}
const SYS_RING = 150, sysHist = [], sysBattHist = [];
let sysPrev = null, sysLast = null;
function sysSample() {
  const c = cpuTimes();
  let d = { diskSize: null, diskUsed: null, diskAvail: null };
  try { const f = statfsSync('/'); d = { diskSize: f.blocks * f.bsize, diskUsed: (f.blocks - f.bfree) * f.bsize, diskAvail: f.bavail * f.bsize }; } catch {}
  const la = (sysRd('/proc/loadavg') || '').split(/\s+/);
  const s = {
    t: Math.floor(Date.now() / 1000),
    cpuTemp: hwmon('coretemp', 'temp', 'Package id 0'),
    fanCpu: hwmon('dell_ddv', 'fan', 'CPU Fan') ?? sysNum('/sys/class/hwmon/' + ((HWMON || {}).dell_smm || 'none').split('/').pop() + '/fan2_input'),
    fanVideo: hwmon('dell_ddv', 'fan', 'Video Fan'),
    nvmeTemp: hwmon('nvme', 'temp', 'Composite'),
    ...d,
    cpuIdle: c.idle, cpuTotal: c.total,
    load1: la[0] != null && la[0] !== '' ? +la[0] : null,
    cores: osCpus().length,
  };
  let load = null;
  if (sysPrev) { const dt = s.cpuTotal - sysPrev.total, di = s.cpuIdle - sysPrev.idle; if (dt > 0) load = Math.max(0, Math.min(100, 100 * (1 - di / dt))); }
  sysPrev = c;
  const B = '/sys/class/power_supply/BAT0';
  let batt = null;
  const cap = sysNum(B + '/capacity');
  if (cap != null) {
    const full = sysNum(B + '/charge_full'), design = sysNum(B + '/charge_full_design');
    batt = { capacity: cap, status: sysRd(B + '/status'), current: sysNum(B + '/current_now'), voltage: sysNum(B + '/voltage_now'),
      ac: sysNum('/sys/class/power_supply/AC/online') === 1, cycles: sysNum(B + '/cycle_count'),
      health: full != null && design ? Math.round(full / design * 1000) / 10 : null, at: s.t };
  }
  // history excludes the current sample, as in the preview (the client adds the current reading itself)
  sysLast = { ...s, ok: s.cpuTemp != null, hist: sysHist.slice(), batt, battHist: sysBattHist.slice() };
  sysHist.push({ temp: s.cpuTemp != null ? s.cpuTemp / 1000 : null, fan: s.fanCpu, disk: d.diskUsed != null && (d.diskUsed + d.diskAvail) ? d.diskUsed / (d.diskUsed + d.diskAvail) * 100 : null, load });
  if (sysHist.length > SYS_RING) sysHist.shift();
  if (batt) { sysBattHist.push(batt.capacity); if (sysBattHist.length > SYS_RING) sysBattHist.shift(); }
}
sysSample();
setInterval(sysSample, 2000).unref();

// Rich read-only sensor feed for the overhauled local system squares (sqx), installed Dec 25, 2026. Local Linux only.
// Same JSON shape as the preview's captured sqx-data.json, but every value is read live from this Linux.
const SQX_CORE_ORDER = ['Core 0','Core 4','Core 8','Core 12','Core 16','Core 17','Core 18','Core 19','Core 20','Core 21','Core 22','Core 23','Core 32','Core 33','Core 34','Core 35'];
const SQX_RING = 150, sqxSamples = [];
let sqxPrevCores = null, sqxPrevDisk = null;
const k1 = v => v == null ? null : Math.round(v / 100) / 10;
function coreTimes() {
  const out = [];
  for (const line of (sysRd('/proc/stat') || '').split('\n')) {
    const m = line.match(/^cpu(\d+)\s+(.*)$/); if (!m) continue;
    const p = m[2].trim().split(/\s+/).slice(0, 8).map(Number);
    out[+m[1]] = { idle: (p[3] || 0) + (p[4] || 0), total: p.reduce((a, b) => a + (b || 0), 0) };
  }
  return out;
}
function diskCounters() {
  for (const line of (sysRd('/proc/diskstats') || '').split('\n')) {
    const p = line.trim().split(/\s+/);
    if (p[2] === 'nvme0n1') return { rd_ios: +p[3], rd_sec: +p[5], wr_ios: +p[7], wr_sec: +p[9], io_ms: +p[12] };
  }
  return null;
}
function meminfo() {
  const o = {};
  for (const line of (sysRd('/proc/meminfo') || '').split('\n')) { const m = line.match(/^(\w+):\s+(\d+)/); if (m) o[m[1]] = +m[2] / 1024; }
  return o;
}
function sqxSample() {
  const now = Date.now() / 1000;
  const ct = coreTimes();
  let perCore = null;
  if (sqxPrevCores) perCore = ct.map((c, j) => { const p = sqxPrevCores[j]; if (!c || !p) return 0; const dt = c.total - p.total, di = c.idle - p.idle; return dt > 0 ? Math.round(Math.max(0, Math.min(100, 100 * (1 - di / dt))) * 10) / 10 : 0; });
  sqxPrevCores = ct;
  const dc = diskCounters();
  let rd = null, wr = null, busy = null, iops = null;
  if (dc && sqxPrevDisk) {
    const secs = now - sqxPrevDisk.t;
    if (secs > 0) {
      rd = Math.max(0, (dc.rd_sec - sqxPrevDisk.rd_sec) * 512 / secs / 1e6);
      wr = Math.max(0, (dc.wr_sec - sqxPrevDisk.wr_sec) * 512 / secs / 1e6);
      busy = Math.max(0, Math.min(100, (dc.io_ms - sqxPrevDisk.io_ms) / secs / 10));
      iops = Math.max(0, ((dc.rd_ios - sqxPrevDisk.rd_ios) + (dc.wr_ios - sqxPrevDisk.wr_ios)) / secs);
    }
  }
  if (dc) sqxPrevDisk = { ...dc, t: now };
  const mi = meminfo();
  const B = '/sys/class/power_supply/BAT0';
  const curA = sysNum(B + '/current_now'), volt = sysNum(B + '/voltage_now');
  const full = sysNum(B + '/charge_full'), design = sysNum(B + '/charge_full_design'), chg = sysNum(B + '/charge_now');
  let d = { diskSize: null, diskUsed: null, diskAvail: null };
  try { const f = statfsSync('/'); d = { diskSize: f.blocks * f.bsize, diskUsed: (f.blocks - f.bfree) * f.bsize, diskAvail: f.bavail * f.bsize }; } catch {}
  const la = (sysRd('/proc/loadavg') || '').split(/\s+/).slice(0, 3).map(Number);
  const freq = [];
  for (let i = 0; i < SQX_CORE_ORDER.length; i++) { const v = sysNum('/sys/devices/system/cpu/cpu' + i + '/cpufreq/scaling_cur_freq'); freq.push(v == null ? null : Math.round(v / 1000)); }
  const a = curA == null ? null : curA / 1e6, v = volt == null ? null : volt / 1e6;
  const smp = {
    t: now,
    package: k1(hwmon('coretemp', 'temp', 'Package id 0')),
    cores: SQX_CORE_ORDER.map(c => k1(hwmon('coretemp', 'temp', c))),
    nvme: k1(hwmon('nvme', 'temp', 'Composite')), nvme1: k1(hwmon('nvme', 'temp', 'Sensor 1')), nvme2: k1(hwmon('nvme', 'temp', 'Sensor 2')),
    dellCpu: k1(hwmon('dell_ddv', 'temp', 'CPU')), sodimm: k1(hwmon('dell_ddv', 'temp', 'SODIMM')), ambient: k1(hwmon('dell_ddv', 'temp', 'Ambient')),
    wifi: k1(hwmon('iwlwifi_1', 'temp', 'temp') ?? sysNum('/sys/class/hwmon/hwmon9/temp1_input')),
    battTemp: (() => { const t = sysNum(B + '/temp'); return t == null ? k1(hwmon('BAT0', 'temp', 'temp')) : t / 10; })(),
    fanCpu: hwmon('dell_ddv', 'fan', 'CPU Fan'), fanVideo: hwmon('dell_ddv', 'fan', 'Video Fan'),
    perCore: perCore || (sqxSamples.length ? sqxSamples[sqxSamples.length - 1].perCore : SQX_CORE_ORDER.map(() => 0)),
    loadavg: la.length === 3 && la.every(Number.isFinite) ? la : [0, 0, 0],
    rdMBs: rd ?? (sqxSamples.length ? sqxSamples[sqxSamples.length - 1].rdMBs : 0),
    wrMBs: wr ?? (sqxSamples.length ? sqxSamples[sqxSamples.length - 1].wrMBs : 0),
    diskBusy: busy ?? (sqxSamples.length ? sqxSamples[sqxSamples.length - 1].diskBusy : 0),
    iops: iops ?? (sqxSamples.length ? sqxSamples[sqxSamples.length - 1].iops : 0),
    diskUsedGB: d.diskUsed / 1e9, diskSizeGB: d.diskSize / 1e9, diskFreeGB: d.diskAvail / 1e9,
    memTotalMB: mi.MemTotal ?? null, memFreeMB: mi.MemFree ?? null, memAvailMB: mi.MemAvailable ?? null,
    memCachedMB: (mi.Cached || 0) + (mi.Buffers || 0), swapUsedMB: mi.SwapTotal != null && mi.SwapFree != null ? mi.SwapTotal - mi.SwapFree : null,
    batt: sysNum(B + '/capacity'), battStatus: sysRd(B + '/status'), battA: a, battV: v, battW: a != null && v != null ? a * v : null,
    chargeAh: chg == null ? null : chg / 1e6, fullAh: full == null ? null : full / 1e6,
    cycles: sysNum(B + '/cycle_count'), health: full != null && design ? Math.round(full / design * 1000) / 10 : null,
    ac: sysNum('/sys/class/power_supply/AC/online') === 1,
    freq,
  };
  sqxSamples.push(smp);
  if (sqxSamples.length > SQX_RING) sqxSamples.shift();
}
function deckMemLog() {
  const out = [];
  const txt = sysRd((process.env.HOME || homedir()) + '/.local/state/omakardeck-memwatch/memwatch.log') || '';
  for (const line of txt.split('\n')) {
    const m = line.match(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) \S+ .*renderer_rss=(\d+)MB/);
    if (!m) continue;
    const rss = +m[3]; if (!(rss > 0)) continue;
    const t = new Date(m[1] + 'T' + m[2]).getTime() / 1000;
    if (Number.isFinite(t)) out.push([t, rss]);
  }
  return out;
}
function sqxPayload() {
  const dm = deckMemory();
  const deckMem = deckMemLog();
  if (dm && dm.rendererMB) deckMem.push([Date.now() / 1000, dm.rendererMB]);
  return {
    samples: sqxSamples.slice(),
    hist5: sysHist.slice(),
    battHist5: sysBattHist.slice(),
    deckMem,
    capturedAt: sqxSamples.length ? sqxSamples[sqxSamples.length - 1].t : Date.now() / 1000,
    coreNames: SQX_CORE_ORDER,
    live: true,
  };
}
sqxSample();
setInterval(sqxSample, 2000).unref();

useExistingSensors(() => sysLast);
const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PORT = +(process.env.PORT || 5178);
const HOST = '127.0.0.1';
const OY_FILE = process.env.OMAKARDECK_OMAYEAR_TOKEN_FILE || '';
const OY_PORT = +(process.env.OMAKARDECK_OMAYEAR_PORT || 5180);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
const PUBLIC = /^\/(index\.html|stage\.html|manifest\.webmanifest|LICENSE|(css|js|fonts|img|flags)\/[\w./-]+)?$/;

createServer(async (req, res) => {
  const host = (req.headers.host || '').split(':')[0];
  if (host !== '127.0.0.1' && host !== 'localhost') { res.statusCode = 421; return res.end(); }
  for (const [k, v] of Object.entries(HEADERS)) res.setHeader(k, v);
  // index.html uses /deck/... asset URLs so the same file works on apps.karpage.com/deck; serve both layouts here.
  let path;
  try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/deck(?=\/|$)/, '') || '/'; } catch { res.statusCode = 400; return res.end(); }
  if (path === '/api/omayear') {
    // Same idea for the read-only Oma Year data bridge (own token, own port 5180). Only with --omayear-bridge.
    res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store');
    const site = req.headers['sec-fetch-site'];
    if (OY_FILE && (!site || site === 'same-origin')) { try { return res.end(JSON.stringify({ url: `http://127.0.0.1:${OY_PORT}`, token: readFileSync(OY_FILE, 'utf8').trim() })); } catch {} }
    return res.end('{"enabled":false}');
  }
  if (path === '/api/sysstat') {
    res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store');
    const site = req.headers['sec-fetch-site'];
    if (site && site !== 'same-origin') { res.statusCode = 403; return res.end('{}'); }
    if (req.method !== 'GET') { res.statusCode = 405; return res.end('{}'); }
    return res.end(JSON.stringify(sysLast || { ok: false }));
  }
  if (path === '/api/sqx') {
    res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store');
    const site = req.headers['sec-fetch-site'];
    if (site && site !== 'same-origin') { res.statusCode = 403; return res.end('{}'); }
    if (req.method !== 'GET') { res.statusCode = 405; return res.end('{}'); }
    return res.end(JSON.stringify(sqxPayload()));
  }
  if (path === '/api/sysapps') {
    res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store');
    const site = req.headers['sec-fetch-site'];
    const origin = req.headers.origin;
    if ((site && site !== 'same-origin') || (origin && origin !== 'http://' + req.headers.host)) { res.statusCode = 403; return res.end('{}'); }
    if (req.method !== 'GET') { res.statusCode = 405; return res.end('{}'); }
    try { return res.end(JSON.stringify(await systemApps())); }
    catch { res.statusCode = 500; return res.end('{"ok":false}'); }
  }
  if (path === '/api/deckmem') {
    res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store');
    const site = req.headers['sec-fetch-site'];
    if (site && site !== 'same-origin') { res.statusCode = 403; return res.end('{}'); }
    if (req.method !== 'GET') { res.statusCode = 405; return res.end('{}'); }
    return res.end(JSON.stringify(deckMemory()));
  }
  if (path === '/api/rss') return rss(req, res).catch(() => { res.statusCode = 502; res.end('{}'); });
  if (path === '/api/markets') return markets(req, res).catch(() => { res.statusCode = 502; res.end('{}'); });
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; return res.end(); }
  if (!PUBLIC.test(path) || path.includes('..')) { res.statusCode = 404; return res.end('not found'); }
  const file = normalize(join(ROOT, path === '/' ? 'index.html' : path));
  if (!file.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep)) { res.statusCode = 404; return res.end(); }
  try {
    const body = await readFile(file);
    res.setHeader('content-type', TYPES[extname(file)] || 'application/octet-stream');
    res.setHeader('cache-control', path.startsWith('/fonts/') ? 'public, max-age=31536000, immutable' : 'no-cache');
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch { res.statusCode = 404; res.end('not found'); }
}).listen(PORT, HOST, () => console.log(`OmaKarDeck  ->  http://${HOST}:${PORT}   (Ctrl+C to stop)`));
