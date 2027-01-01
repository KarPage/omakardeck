// Weather mood v2: visual only. Normal weather adds no elements and changes no styles.
import { WX_TEXT } from './wx.js';

export const WEATHER_MOODS = {
  rain:          { label:'RAIN',          rgb:'62,145,205' },
  storm:         { label:'HEAVY RAIN',    rgb:'76,105,190' },
  snow:          { label:'SNOW',          rgb:'177,211,226' },
  fog:           { label:'FOG',           rgb:'157,181,171' },
  wind:          { label:'STRONG WIND',   rgb:'85,184,166' },
  heat:          { label:'EXTREME HEAT',  rgb:'238,111,48' },
  cold:          { label:'EXTREME COLD',  rgb:'112,181,235' }
};

export function weatherMood(w) {
  if (!w || w.temp == null || !Number.isFinite(+w.temp)) return null;
  const c = w.code == null ? -1 : +w.code;
  const t = +w.temp;
  let id = null;
  if ([65,67,82,95,96,99].includes(c)) id = 'storm';
  else if ((c >= 71 && c <= 77) || c === 85 || c === 86) id = 'snow';
  else if ((c >= 51 && c <= 67) || c === 80 || c === 81) id = 'rain';
  else if (Number.isFinite(w.wind) && w.wind >= 40) id = 'wind';
  else if (t >= 35) id = 'heat';
  else if (t <= -5) id = 'cold';
  else if (c === 45 || c === 48) id = 'fog';
  if (!id) return null;
  const label = ['wind','heat','cold'].includes(id) ? WEATHER_MOODS[id].label : (WX_TEXT[c] || WEATHER_MOODS[id].label);
  let intensity = 'medium';
  if (id === 'rain' && ((c >= 51 && c <= 57) || c === 61 || c === 66 || c === 80)) intensity = 'light';
  else if (id === 'snow' && (c === 71 || c === 77 || c === 85)) intensity = 'light';
  else if (id === 'storm' || (id === 'snow' && (c === 75 || c === 86))) intensity = 'heavy';
  return { id, label, thunder:c >= 95, intensity };
}

const root = document.documentElement;
function readOverride() {
  let v = new URLSearchParams(location.search).get('weatherMood');
  if (v == null) { try { v = localStorage.getItem('okd.weatherMood'); } catch {} }
  if (v === 'clear' || v === 'none') return 'none';
  if (v === 'thunderstorm' || v === 'drizzle' || v === 'light-snow' || v === 'heavy-snow') return v;
  return v && Object.hasOwn(WEATHER_MOODS,v) ? v : null;
}
let override = readOverride();
const hosts = new Map();

function node(tag, cls) {
  const e = document.createElement(tag);
  e.className = cls;
  e.setAttribute('aria-hidden','true');
  return e;
}
function resolve(w) {
  if (override === 'none') return null;
  if (override === 'thunderstorm') return { id:'storm', label:'THUNDERSTORM', thunder:true, intensity:'heavy' };
  if (override === 'drizzle') return { id:'rain', label:'DRIZZLE', thunder:false, intensity:'light' };
  if (override === 'light-snow') return { id:'snow', label:'SNOW', thunder:false, intensity:'light' };
  if (override === 'heavy-snow') return { id:'snow', label:'HEAVY SNOW', thunder:false, intensity:'heavy' };
  if (override) return { id:override, label:WEATHER_MOODS[override].label, thunder:false, intensity:override === 'storm' ? 'heavy' : 'medium' };
  return weatherMood(w);
}

// One static micro layer per notable city; only the hero gets a moving layer.
export function paintWeatherMood(host, w, kind) {
  let rec = hosts.get(host);
  if (!rec) { rec = { w, kind, key:null, layers:[] }; hosts.set(host,rec); }
  rec.w = w;
  const enabled = root.dataset.pro === '1' && root.dataset.layout === 'standard';
  const m = enabled ? resolve(w) : null;
  const key = m ? [kind,m.id,m.label,m.thunder,m.intensity].join('|') : '';
  if (rec.key === key) return m;
  rec.key = key;
  for (const e of rec.layers) e.remove();
  rec.layers = [];
  host.classList.remove('wm-active');
  delete host.dataset.weatherMood;
  if (!m) return null;

  host.dataset.weatherMood = m.id;
  host.classList.add('wm-active');
  const make = (target,extra) => {
    const layer = node('div','wm-layer wm-' + kind + (extra ? ' ' + extra : ''));
    layer.dataset.mood = m.id;
    layer.dataset.intensity = m.intensity;
    layer.style.setProperty('--wm',WEATHER_MOODS[m.id].rgb);
    if (kind === 'hero') {
      layer.append(node('i','wm-pattern'));
      if (m.thunder && !extra) layer.append(node('i','wm-flash'));
    }
    target.prepend(layer);
    rec.layers.push(layer);
  };
  if (kind === 'hero') {
    // Tint covers only the outer panel; the opaque clock display stays untinted.
    const body = host.querySelector(':scope > .body');
    make(body || host,'');
    const lcd = host.querySelector('.lcd');
    if (lcd) make(lcd,'wm-inner');
  } else {
    // Faint static tint and cue outside the world clock's opaque digit display.
    make(host,'');
  }
  return m;
}

export function clearWeatherMoodHosts(container) {
  for (const host of hosts.keys()) if (host === container || container.contains(host)) hosts.delete(host);
}

const refresh = () => {
  override = readOverride();
  for (const [host,rec] of hosts) {
    if (!host.isConnected) continue;
    paintWeatherMood(host,rec.w,rec.kind);
  }
  window.dispatchEvent(new Event('weather-mood:labels'));
};
addEventListener('storage',e => { if (e.key === 'okd.weatherMood' || e.key === null) refresh(); });
// Same-tab testing: dispatch a "weather-mood:override" event with detail set to a preset, or null.
addEventListener('weather-mood:override',e => {
  if (e.detail == null) localStorage.removeItem('okd.weatherMood');
  else localStorage.setItem('okd.weatherMood',String(e.detail));
  refresh();
});
new MutationObserver(refresh).observe(root,{attributes:true,attributeFilter:['data-pro','data-layout']});
