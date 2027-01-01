// Dec 30, 2026 (Kar Page): ALIVE glass-tube neon for the 05 TIMER and 06 WORLD RADIO title bars, the same handmade tubes the
// header draws over OMAKARDECK (mint/white) and NEWS FEED (amber). Drawn in a fixed overlay, so nothing moves.
// CALM removes the overlay and the printed words come back exactly as before. Reduced motion: lit tubes, no ignition, no flicker.
(() => {
  const root = document.documentElement;
  const $ = (s, r = document) => r.querySelector(s);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const SVG = 'http://www.w3.org/2000/svg';
  const sv = (t, a, p) => { const e = document.createElementNS(SVG, t); for (const k in a) e.setAttribute(k, a[k]); if (p) p.append(e); return e; };
  const mk = (t, c) => { const e = document.createElement(t); if (c) e.className = c; return e; };

  // single tube strokes, x and y from 0 to 1 (same set as the header, plus the letters and digits the bottom bars use)
  const GLYPH = {
    O: ['M0.36 0C0.08 0 0 0.07 0 0.22L0 0.78C0 0.93 0.08 1 0.36 1', 'M0.64 0C0.92 0 1 0.07 1 0.22L1 0.78C1 0.93 0.92 1 0.64 1'],
    M: ['M0 1L0 0L0.5 0.6L1 0L1 1'], A: ['M0 1L0.4 0L0.6 0L1 1', 'M0.32 0.66L0.68 0.66'],
    K: ['M0 0L0 1', 'M1 0L0.34 0.48L1 1'], R: ['M0 1L0 0L0.6 0C0.92 0 1 0.08 1 0.26C1 0.45 0.92 0.53 0.6 0.53L0.36 0.53', 'M0.58 0.62L1 1'],
    D: ['M0 0L0 1', 'M0.36 0L0.5 0C0.9 0 1 0.1 1 0.28L1 0.72C1 0.9 0.9 1 0.5 1L0.36 1'],
    E: ['M1 0L0 0L0 1L1 1', 'M0.36 0.5L0.86 0.5'], C: ['M1 0.24C1 0.07 0.86 0 0.5 0C0.12 0 0 0.08 0 0.26L0 0.74C0 0.92 0.12 1 0.5 1C0.86 1 1 0.93 1 0.76'],
    N: ['M0 1L0 0L1 1L1 0'], W: ['M0 0L0.22 1L0.5 0.35L0.78 1L1 0'],
    S: ['M1 0.16C0.95 0.04 0.8 0 0.5 0C0.12 0 0 0.08 0 0.25C0 0.42 0.14 0.46 0.5 0.5C0.86 0.54 1 0.6 1 0.76C1 0.92 0.88 1 0.5 1C0.2 1 0.05 0.96 0 0.84'],
    F: ['M1 0L0 0L0 1', 'M0.36 0.5L0.86 0.5'],
    T: ['M0 0L1 0', 'M0.5 0L0.5 1'], I: ['M0.5 0L0.5 1'], L: ['M0 0L0 1L1 1'],
    B: ['M0 0L0 1', 'M0 0L0.55 0C0.85 0 0.97 0.1 0.97 0.25C0.97 0.41 0.85 0.5 0.55 0.5L0 0.5', 'M0 0.5L0.6 0.5C0.9 0.5 1 0.6 1 0.75C1 0.9 0.9 1 0.6 1L0 1'],
    Y: ['M0 0L0.5 0.52L1 0', 'M0.5 0.52L0.5 1'],
    0: ['M0.36 0C0.08 0 0 0.07 0 0.22L0 0.78C0 0.93 0.08 1 0.36 1', 'M0.64 0C0.92 0 1 0.07 1 0.22L1 0.78C1 0.93 0.92 1 0.64 1'],
    1: ['M0.18 0.22L0.52 0L0.52 1', 'M0.2 1L0.84 1'],
    2: ['M0 0.24C0 0.08 0.16 0 0.5 0C0.84 0 1 0.1 1 0.27C1 0.42 0.9 0.52 0.7 0.64L0 1L1 1'],
    3: ['M0 0.16C0.1 0.04 0.3 0 0.5 0C0.82 0 1 0.1 1 0.26C1 0.42 0.84 0.5 0.55 0.5', 'M0.55 0.5C0.86 0.5 1 0.58 1 0.75C1 0.91 0.82 1 0.5 1C0.28 1 0.1 0.96 0 0.84'],
    4: ['M0.74 1L0.74 0L0 0.7L1 0.7'],
    5: ['M0.96 0L0.06 0L0.06 0.43L0.55 0.43C0.85 0.43 1 0.54 1 0.72C1 0.9 0.84 1 0.52 1C0.3 1 0.12 0.95 0 0.84'],
    6: ['M0.9 0.1C0.8 0.02 0.66 0 0.52 0C0.2 0 0 0.16 0 0.46L0 0.74C0 0.91 0.16 1 0.5 1C0.82 1 1 0.9 1 0.73C1 0.56 0.84 0.46 0.52 0.46C0.24 0.46 0 0.56 0 0.73'],
    7: ['M0 0L1 0L0.36 1'],
    8: ['M0.5 0.5C0.2 0.5 0.06 0.4 0.06 0.25C0.06 0.1 0.22 0 0.5 0C0.78 0 0.94 0.1 0.94 0.25C0.94 0.4 0.8 0.5 0.5 0.5C0.18 0.5 0.02 0.6 0.02 0.75C0.02 0.9 0.2 1 0.5 1C0.8 1 0.98 0.9 0.98 0.75C0.98 0.6 0.82 0.5 0.5 0.5'],
    9: ['M0.1 0.9C0.2 0.98 0.34 1 0.48 1C0.8 1 1 0.84 1 0.54L1 0.26C1 0.09 0.84 0 0.5 0C0.18 0 0 0.1 0 0.27C0 0.44 0.16 0.54 0.48 0.54C0.76 0.54 1 0.44 1 0.27'],
    '-': ['M0.12 0.52L0.88 0.52'],
  };
  const TUBE = { white: ['#8fe9d0', '#d9fff3', '#ffffff', '#7dffe0'], green: ['#14cf86', '#2bffac', '#e2fff1', '#12f59a'], amber: ['#c9780e', '#ffb52e', '#fff6da', '#ff9d1c'], mint: ['#1b9d7a', '#5dffd2', '#f0fffa', '#3fffc8'] };
  const fit = (d, x, y, w, h) => { let n = 0; return d.replace(/-?\d*\.?\d+/g, v => (n++ % 2 ? y + v * h : x + v * w).toFixed(2)); };
  const chars = el => { const out = [], tw = document.createTreeWalker(el, 4), g = document.createRange(); for (let t; (t = tw.nextNode());) for (let i = 0; i < t.length; i++) { if (!t.data[i].trim()) continue; g.setStart(t, i); g.setEnd(t, i + 1); out.push({ ch: t.data[i].toUpperCase(), r: g.getBoundingClientRect() }); } return out; };
  function tube(base, light, ds, hue, sw) {
    // Same stack as header tube() in alive-mode.js: cast + unlit glass, then far/near halo, edge, body, near-white core.
    // Classes match the header so the theme tube colours (--nw-*, --na-*) apply. An extra wide bloom sits behind the halo.
    const [edge, body, core, halo] = TUBE[hue], b = sv('g', { class: 'glass' }, base), l = sv('g', { class: 'gas' }, light);
    const ln = (p, d, stroke, w, o, extra = {}) => sv('path', { d, stroke, 'stroke-width': w.toFixed(2), opacity: o, ...extra }, p);
    for (const d of ds) {
      ln(b, d, '#000', sw * 1.15, .9, { class: 'cast', transform: 'translate(' + (sw * .75).toFixed(2) + ' ' + (sw * 1.15).toFixed(2) + ')' });
      ln(b, d, '#33564b', sw, 1, { class: 'gw' }); ln(b, d, '#0c1a16', sw * .55, .9, { class: 'gi' });
      ln(b, d, '#bfe6d8', sw * .14, .7, { class: 'gh', transform: 'translate(' + (-sw * .22).toFixed(2) + ' ' + (-sw * .22).toFixed(2) + ')' });
      ln(l, d, halo, sw * 2.6, .5, { class: 'far h-' + hue }); ln(l, d, halo, sw * 1.5, .7, { class: 'near h-' + hue });
      ln(l, d, edge, sw, 1, { class: 'te h-' + hue }); ln(l, d, body, sw * .76, 1, { class: 'tb h-' + hue }); ln(l, d, core, sw * .4, 1, { class: 'tc h-' + hue });
    }
    return l;
  }
  const rectPath = (l, t, r, b) => { const f = v => v.toFixed(2); return 'M' + f(l) + ' ' + f(t) + 'L' + f(r) + ' ' + f(t) + 'L' + f(r) + ' ' + f(b) + 'L' + f(l) + ' ' + f(b) + 'Z'; };

  const fx = mk('div', 'bn-fx'); fx.hidden = true; fx.setAttribute('aria-hidden', 'true'); document.body.append(fx);
  const bars = new Map();   // .ph -> { o, key, gas }
  let flickerT = 0, raf = 0, wasOn = false;

  const alive = () => root.dataset.alive === '1' && root.dataset.pro === '1' && root.dataset.layout === 'standard';

  function build(ph) {
    let bar = bars.get(ph);
    const H = ph.getBoundingClientRect(); if (!H.width) return false;
    if (!bar) { const o = mk('div', 'bn-bar'); fx.append(o); bar = { o, key: '', gas: [] }; bars.set(ph, bar); }
    const o = bar.o;
    Object.assign(o.style, { transform: 'translate(' + H.x + 'px,' + H.y + 'px)', width: H.width + 'px', height: H.height + 'px' });
    const parts = ['.ix', '.ttl', '.ser', '.chip-st'].map(s => $(s, ph)).filter(Boolean);
    const hz = getComputedStyle(ph, '::before');
    const key = [H.width, H.height, hz.width, ...parts.map(e => e.textContent + '@' + JSON.stringify(e.getBoundingClientRect()))].join('|');
    if (key === bar.key) return true;
    bar.key = key; bar.gas = [];
    const X = v => v - H.x, Y = v => v - H.y;
    const S = c => sv('svg', { class: c, viewBox: '0 0 ' + H.width + ' ' + H.height });
    const base = S('glassware'), sign = S('sign'), pool = mk('i', 'pool'), warm = mk('i', 'pool am');
    o.replaceChildren(pool, warm, base, sign);
    const haze = (x, y, w, h, hue) => { const e = sv('rect', { x: x.toFixed(2), y: y.toFixed(2), width: Math.max(0, w).toFixed(2), height: Math.max(0, h).toFixed(2), class: 'haze ' + hue }); sign.prepend(e); return e; };

    // hazard tape: thin amber tube frame, square corners, with a soft amber halo
    const first = $('.ix', ph);
    if (first && hz.content !== 'none') {
      const fr = first.getBoundingClientRect(), hw = parseFloat(hz.width), hh = parseFloat(hz.height);
      const gap = parseFloat(getComputedStyle(ph).columnGap) || 0;
      const right = fr.left - gap, left = right - hw, cy = H.top + H.height / 2;
      const L = X(left) - 2.5, T = Y(cy - hh / 2) - 2.5, R = X(right) + 2.5, B = Y(cy + hh / 2) + 2.5;
      haze(L + 1.2, T + 1.2, R - L - 2.4, B - T - 2.4, 'am');
      const d = rectPath(L, T, R, B);
      bar.gas.push(tube(base, sign, [d], 'amber', Math.max(1.25, hh * .14)));
    }

    const drawText = (list, fs, hue, ls) => {
      const t = Math.max(1.05, fs * .15), cap = fs * .78;
      for (const c of list) {
        const g = GLYPH[c.ch]; if (!g) continue;
        const w = Math.max(2, c.r.width - ls - t - fs * .05), x = X(c.r.left) + t / 2 + fs * .025;
        const cy = Y(c.r.top + c.r.height / 2);
        bar.gas.push(tube(base, sign, g.map(d => fit(d, x, cy - cap / 2 + t / 2, w, cap - t)), hue, t));
      }
    };
    for (const sel of ['.ix', '.ttl']) {
      const e = $(sel, ph); if (!e) continue;
      const cs = getComputedStyle(e); drawText(chars(e), parseFloat(cs.fontSize), sel === '.ix' ? 'amber' : 'white', parseFloat(cs.letterSpacing) || 0);
    }
    const ser = $('.ser', ph);
    if (ser) { const cs = getComputedStyle(ser); drawText(chars(ser), parseFloat(cs.fontSize) * 1.05, 'amber', parseFloat(cs.letterSpacing) || 0); }
    const chip = $('.chip-st', ph);
    if (chip) {
      const cr = chip.getBoundingClientRect(), cs = getComputedStyle(chip), bfs = parseFloat(cs.fontSize), ls = parseFloat(cs.letterSpacing) || 0;
      // OFF is a ::before label; lay its letters out inside the ::before box
      const before = getComputedStyle(chip, '::before'), label = (before.content || '').replace(/^["']|["']$/g, '');
      if (label && before.display !== 'none') {
        const bw = parseFloat(before.width) || 0, pl = parseFloat(before.paddingLeft) || 0, pr = parseFloat(before.paddingRight) || 0;
        const inner = bw, n = label.length, adv = n ? (inner + ls) / n : 0; // ::before is content-box: width is already the text width
        const list = [...label.toUpperCase()].map((ch, i) => ({ ch, r: { left: cr.left + pl + i * adv, width: adv, top: cr.top, height: cr.height } }));
        drawText(list, bfs, 'amber', ls);
      }
      const lamp = $('.lamp', chip);
      const textNodes = chars(chip);
      drawText(textNodes, bfs, 'amber', ls);
      // square amber tube ring around the pill
      const pl = X(cr.left) - 1.5, pt = Y(cr.top) - 1.5, pr = X(cr.right) + 1.5, pb = Y(cr.bottom) + 1.5;
      haze(pl + 1.4, pt + 1.4, pr - pl - 2.8, pb - pt - 2.8, 'am');
      bar.gas.push(tube(base, sign, [rectPath(pl, pt, pr, pb)], 'amber', Math.max(1.2, bfs * .15)));
      if (lamp) { /* the status lamp stays as printed */ }
    }
    const ix = $('.ix', ph);
    if (ix) {
      const r = ix.getBoundingClientRect();
      const ttl = $('.ttl', ph);
      const right = ttl ? X(ttl.getBoundingClientRect().right) : X(r.right) + 80;
      Object.assign(pool.style, { left: (X(r.left) - 28) + 'px', width: Math.max(180, right - X(r.left) + 56) + 'px' });
    }
    const warmEl = chip || ser;
    if (warmEl) {
      const a = chip ? chip.getBoundingClientRect() : ser.getBoundingClientRect();
      const b = ser ? ser.getBoundingClientRect() : a;
      const left = Math.min(a.left, b.left), right = Math.max(a.right, b.right);
      Object.assign(warm.style, { left: (X(left) - 22) + 'px', width: (right - left + 44) + 'px' });
    } else warm.style.display = 'none';
    return true;
  }

  function ignite() {
    if (reduced.matches) return;
    const T = 1500, k = l => l.map(([ms, v]) => ({ opacity: v, offset: ms / T }));
    let i = 0;
    for (const bar of bars.values()) for (const g of bar.gas) {
      const j = i++ * 23 + Math.random() * 90, lock = 690 + (i % 10) * 24 + Math.random() * 210;
      g.animate(k([[0, 0], [60 + j * .5, 0], [85 + j * .5, .9], [140 + j * .5, .08], [350 + j * .4, .05], [380 + j * .4, .75], [440 + j * .4, .1], [lock - 25, .12], [lock, 1], [lock + 45, .55], [lock + 95, 1], [T, 1]]), { duration: T, fill: 'backwards' });
    }
  }

  function scheduleFlicker() {
    clearTimeout(flickerT);
    if (!alive() || reduced.matches) return;
    flickerT = setTimeout(() => {
      const all = [...bars.values()].flatMap(b => b.gas);
      if (all.length && !document.hidden) {
        // one occasional, subtle dip on a single tube group: calm, never alarm-like
        all[Math.random() * all.length | 0].animate([{ opacity: 1 }, { opacity: .55, offset: .18 }, { opacity: .95, offset: .38 }, { opacity: .7, offset: .58 }, { opacity: 1 }], { duration: 420, easing: 'ease-in-out' });
      }
      scheduleFlicker();
    }, 9000 + Math.random() * 11000);
  }

  function update(igniteNow) {
    if (!alive()) {
      fx.hidden = true; delete root.dataset.bnTubes; clearTimeout(flickerT); wasOn = false;
      for (const b of bars.values()) b.o.remove(); bars.clear();
      return;
    }
    fx.hidden = false;
    let ok = true;
    for (const ph of ['.w-timer > .ph', '.w-radio > .ph'].map(s => $(s)).filter(Boolean)) ok = build(ph) && ok;
    root.dataset.bnTubes = ok && bars.size ? '1' : '0';
    if (!wasOn) { wasOn = true; if (igniteNow) ignite(); scheduleFlicker(); }
  }
  const later = ign => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => update(ign)); };

  let prevAlive = root.dataset.alive === '1';
  new MutationObserver(() => { const now = root.dataset.alive === '1'; const userSwitch = now && !prevAlive; prevAlive = now; later(userSwitch); }).observe(root, { attributes: true, attributeFilter: ['data-alive', 'data-layout', 'data-pro', 'data-edit'] });
  addEventListener('resize', () => later(false));
  document.fonts?.ready.then(() => later(false));
  setInterval(() => { if (alive()) later(false); }, 1500);
  // expose for verification only
  window.__bottomNeon = { flickerNow() { for (const b of bars.values()) for (const g of b.gas) g.animate([{ opacity: 1 }, { opacity: .55, offset: .18 }, { opacity: .95, offset: .38 }, { opacity: .7, offset: .58 }, { opacity: 1 }], { duration: 420 }); } };
  update(false);
})();
