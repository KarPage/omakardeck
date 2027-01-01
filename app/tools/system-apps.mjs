// local system square. Read-only; scans only when the visible deck asks.
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

function getconf(name, fallback) {
  try { const n = +execFileSync('getconf', [name], { encoding: 'utf8' }).trim(); return n > 0 ? n : fallback; }
  catch { return fallback; }
}
const HZ = getconf('CLK_TCK', 100);
const PAGE = getconf('PAGESIZE', 4096);
const read = p => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };
const base = s => s.slice(s.lastIndexOf('/') + 1);

let sensorPaths = null;
function discoverSensors() {
  const out = { temp: null, fan: null, fallbackFan: null };
  try {
    for (const d of readdirSync('/sys/class/hwmon')) {
      const dir = '/sys/class/hwmon/' + d;
      const name = read(dir + '/name').trim();
      if (!['coretemp', 'k10temp', 'dell_ddv', 'dell_smm'].includes(name)) continue;
      let files = [];
      try { files = readdirSync(dir); } catch { continue; }
      for (const f of files) {
        const m = f.match(/^(temp|fan)\d+_label$/);
        if (!m) continue;
        const label = read(dir + '/' + f).trim();
        const input = dir + '/' + f.replace('_label', '_input');
        if (name === 'coretemp' && label === 'Package id 0') out.temp = input;
        else if (name === 'k10temp' && !out.temp && (label === 'Tctl' || label === 'Tdie')) out.temp = input;
        else if (name === 'dell_ddv' && label === 'CPU Fan') out.fan = input;
      }
      if (name === 'dell_smm') out.fallbackFan = dir + '/fan2_input';
    }
  } catch {}
  sensorPaths = out;
}
function sensor(p) {
  if (!p) return null;
  const s = read(p).trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const ALIASES = {
  'grok-bot': 'GROK BOT', grokbot: 'GROK BOT', superwhisper: 'SUPERWHISPER',
  chromium: 'CHROMIUM', 'chromium-browser': 'CHROMIUM', chrome: 'CHROME',
  'google-chrome': 'CHROME', 'google-chrome-stable': 'CHROME',
  brave: 'BRAVE', 'brave-browser': 'BRAVE', helium: 'HELIUM', 'helium-browser': 'HELIUM',
  firefox: 'FIREFOX', thunderbird: 'THUNDERBIRD', spotify: 'SPOTIFY',
  discord: 'DISCORD', slack: 'SLACK', signal: 'SIGNAL', 'signal-desktop': 'SIGNAL',
  code: 'VS CODE', cursor: 'CURSOR', obsidian: 'OBSIDIAN', figma: 'FIGMA',
  foot: 'FOOT', alacritty: 'ALACRITTY', kitty: 'KITTY', ghostty: 'GHOSTTY',
  nautilus: 'FILES', quickshell: 'QUICKSHELL', qs: 'QUICKSHELL'
};

function known(cmd, comm) {
  const c = comm.toLowerCase();
  const first = (cmd.split(' ', 1)[0] || '');
  const exe = base(first).toLowerCase();
  const head = cmd.slice(0, Math.max(0, cmd.indexOf(' --') >= 0 ? cmd.indexOf(' --') : Math.min(cmd.length, 180))).toLowerCase();

  if (c === 'grok-bot' || head.includes('/grok bot/') || exe === 'grok-bot') return 'GROK BOT';
  if (c.startsWith('superwhisper') || head.includes('/superwhisper/')) return 'SUPERWHISPER';

  const isChromium = /^(chromium|chromium-browser|chrome|google-chrome|brave|brave-browser|helium|helium-browser|chrome_crashpad)/.test(c) ||
    /^(chromium|chromium-browser|chrome|google-chrome|brave|brave-browser|helium|helium-browser|chrome_crashpad)/.test(exe);
  if (isChromium) {
    const l = cmd.toLowerCase();
    if (l.includes('/omakardeck/') || l.includes('--class=omakardeck ') || l.endsWith('--class=omakardeck') || l.includes('--app=http://127.0.0.1:5178')) return 'OMAKARDECK';
    if (l.includes('/omakardash/')) return 'OMAKARDASH';
    if (l.includes('/opt/grok bot/') || l.includes('/config/grok bot')) return 'GROK BOT';
    if (l.includes('/superwhisper/')) return 'SUPERWHISPER';
    if (l.includes('--app=https://x.com')) return 'X';
    if (c.startsWith('brave') || exe.startsWith('brave') || l.includes('/bravesoftware/')) return 'BRAVE';
    if (c.startsWith('helium') || exe.startsWith('helium') || l.includes('/net.imput.helium/')) return 'HELIUM';
    if (c === 'chrome_crashpad' || exe === 'chrome_crashpad_handler') return null;
    return ALIASES[c] || ALIASES[exe] || 'CHROMIUM';
  }

  if (c.startsWith('quickshell')) return 'QUICKSHELL';
  if (ALIASES[c]) return ALIASES[c];
  if (ALIASES[exe]) return ALIASES[exe];

  if (/^(node|node-mainthread|nodejs|python[\d.]*|bash|sh|zsh|deno|bun)$/.test(c) ||
      /^(node|nodejs|python[\d.]*|bash|sh|zsh|deno|bun)$/.test(exe)) {
    const script = scriptName(cmd);
    if (/^omakardeck(?:-|\.|$)/.test(script)) return 'OMAKARDECK';
    if (/^omakardash(?:-|\.|$)/.test(script)) return 'OMAKARDASH';
    if (/^(superwhisper)(?:-|\.|$)/.test(script)) return 'SUPERWHISPER';
    if (/^(grok-bot)(?:-|\.|$)/.test(script)) return 'GROK BOT';
  }
  if (c.startsWith('omakardeck') || (exe === 'node' && /(?:^|\s)\S*\/omakardeck\/app\/dev-server\.mjs(?:\s|$)/.test(cmd))) return 'OMAKARDECK';
  if (c === 'hyprland') return 'HYPRLAND';
  if (c === 'owed' || c === 'owe-render') return 'OWE';
  if (c === 'pipewire' || c === 'pipewire-pulse') return 'PIPEWIRE';
  return null;
}

function scriptName(cmd) {
  const args = cmd.split(' ');
  for (let i = 1; i < args.length && i < 6; i++) {
    const a = args[i];
    if (!a) continue;
    if (a === '-c' || a === '-e') return '';
    if (a === '-m') return clean(args[i + 1] || '');
    if (a[0] === '-') continue;
    return clean(base(a));
  }
  return '';
}
function clean(s) {
  return String(s || '').replace(/^\(?(.*?)\)$/, '$1').replace(/\.(mjs|cjs|js|py|sh)$/i, '').replace(/[^a-zA-Z0-9 _.-]/g, '').trim().toLowerCase();
}
function label(s) {
  return (s || 'OTHER').toUpperCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 20);
}

let generation = 1;
const kernel = new Set();
let previous = new Map(), prevTime = 0, cached = null, cachedTime = 0;

let sensorSource = null;
export function useExistingSensors(fn) { sensorSource = fn; }

function sample() {
  const now = performance.now();
  const stale = !prevTime || now - prevTime > 10000;
  const dt = (now - prevTime) / 1000;
  const current = new Map();
  const seenKernel = new Set();
  let pids = [];
  try { pids = readdirSync('/proc'); } catch {}

  for (const pid of pids) {
    const ch = pid.charCodeAt(0);
    if (ch < 48 || ch > 57) continue;
    if (kernel.has(pid)) { seenKernel.add(pid); continue; }
    let s;
    try { s = readFileSync('/proc/' + pid + '/stat', 'utf8'); } catch { continue; }
    const open = s.indexOf('('), end = s.lastIndexOf(')');
    const f = s.slice(end + 2).split(' ');
    if (+f[6] & 0x00200000) { kernel.add(pid); seenKernel.add(pid); continue; } // kernel threads
    const comm = s.slice(open + 1, end);
    const id = +pid, start = f[19];
    const old = previous.get(id);
    let p;
    if (old && old.start === start && old.comm === comm && (old.ppid === +f[1])) {
      p = old;
    } else {
      const cmd = read('/proc/' + id + '/cmdline').replace(/\0/g, ' ').trim();
      const c = comm.toLowerCase();
      let own = '';
      if (/^(node|node-mainthread|nodejs|python[\d.]*|deno|bun)$/.test(c)) own = scriptName(cmd);
      p = { id, start, comm, ppid: +f[1], direct: known(cmd, comm), own: own || comm, ticks: 0, rss: 0, app: null, group: false };
      p.group = !!p.direct && p.direct !== 'HYPRLAND';
    }
    const ticks = +f[11] + +f[12];
    const delta = !stale && old && old.start === start ? Math.max(0, ticks - old.ticks) : 0;
    p.delta = delta;
    p.ticks = ticks;
    p.rss = Math.max(0, +f[21] || 0) * PAGE;
    current.set(id, p);
  }

  const groups = new Map();
  function resolve(p, depth = 0) {
    if (p.generation === generation) return p.app;
    let app = p.direct;
    if (app === 'CHROMIUM' || app === 'CHROME') {
      const parent = current.get(p.ppid);
      if (parent && parent !== p && depth < 30 && (parent.direct || parent.app)) {
        const pa = resolve(parent, depth + 1);
        if (parent.group && ['OMAKARDECK','OMAKARDASH','GROK BOT','SUPERWHISPER','BRAVE','HELIUM','X','CHROMIUM','CHROME'].includes(pa)) app = pa;
      }
    }
    if (!app) {
      const parent = current.get(p.ppid);
      if (parent && parent !== p && depth < 30) {
        const pa = resolve(parent, depth + 1);
        if (parent.group) app = pa;
      }
      if (!app) {
        if (p.comm === 'chrome_crashpad') {
          // Crash handlers are reparented to systemd; identify them only once.
          if (!p.fallback) {
            const cg = read('/proc/' + p.id + '/cgroup');
            const cmd = read('/proc/' + p.id + '/cmdline');
            p.fallback = cmd.includes('Grok Bot') ? 'GROK BOT' :
              cg.includes('omakardeck') ? 'OMAKARDECK' :
              /brave/i.test(cg + cmd) ? 'BRAVE' :
              /helium/i.test(cg + cmd) ? 'HELIUM' : 'CHROMIUM';
          }
          app = p.fallback;
        } else app = label(clean(p.own) || p.comm);
      }
    }
    p.group = p.direct ? p.direct !== 'HYPRLAND' : !!(current.get(p.ppid)?.group);
    p.app = app;
    p.generation = generation;
    return app;
  }
  for (const p of current.values()) {
    const app = resolve(p);
    let g = groups.get(app);
    if (!g) { g = { name: app, mem: 0, cpu: 0 }; groups.set(app, g); }
    g.mem += p.rss;
    if (!stale && dt > 0) g.cpu += p.delta / HZ / dt * 100;
  }
  for (const k of kernel) if (!seenKernel.has(k)) kernel.delete(k);
  previous = current;
  prevTime = now;
  generation++;

  let temp = null, fan = null;
  const existing = sensorSource ? sensorSource() : null;
  if (existing) {
    temp = existing.cpuTemp ?? null;
    fan = existing.fanCpu ?? null;
  } else {
    if (!sensorPaths) discoverSensors();
    temp = sensor(sensorPaths.temp);
    fan = sensor(sensorPaths.fan) ?? sensor(sensorPaths.fallbackFan);
    if (temp == null && fan == null) {
      discoverSensors();
      temp = sensor(sensorPaths.temp);
      fan = sensor(sensorPaths.fan) ?? sensor(sensorPaths.fallbackFan);
    }
  }
  const mi = read('/proc/meminfo');
  const total = +((mi.match(/^MemTotal:\s+(\d+)/m) || [])[1] || 0) * 1024;
  const avail = +((mi.match(/^MemAvailable:\s+(\d+)/m) || [])[1] || 0) * 1024;
  const apps = [...groups.values()].sort((a, b) => b.cpu - a.cpu || b.mem - a.mem || a.name.localeCompare(b.name)).slice(0, 5)
    .map(a => ({ name: a.name, mem: a.mem, cpu: Math.round(a.cpu * 10) / 10 }));
  return { ok: true, ready: !stale, apps, temp: temp == null ? null : Math.round(temp / 1000), fan, ramUsed: Math.max(0, total - avail), ramTotal: total };
}


let waiting = null;
export async function systemApps() {
  const now = performance.now();
  if (cached && cached.ready && now - cachedTime < 1500) return cached;
  if (waiting) return waiting;
  const first = sample();
  if (first.ready) {
    cached = first; cachedTime = performance.now();
    return first;
  }
  waiting = new Promise(resolve => setTimeout(() => {
    try { cached = sample(); cachedTime = performance.now(); resolve(cached); }
    finally { waiting = null; }
  }, 1000));
  return waiting;
}
