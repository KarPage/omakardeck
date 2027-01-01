
// Linux deck: the financial ticker runs from window edge to window edge.
// Corner market tabs stay outside the tape at their original positions.
(function () {
  const root = document.documentElement;
  let tape = null, grid = null, layer = null, queued = 0;
  const observed = new Set();

  function node(tag, cls) {
    const e = document.createElement(tag);
    e.className = cls;
    e.setAttribute('aria-hidden', 'true');
    return e;
  }
  function set(e, k, v) {
    if (e.style.getPropertyValue(k) !== v) e.style.setProperty(k, v);
  }
  function box(e, x, y, w, h) {
    e.hidden = !(w > 0 && h > 0);
    if (e.hidden) return;
    set(e, 'left', x + 'px');
    set(e, 'top', y + 'px');
    set(e, 'width', w + 'px');
    set(e, 'height', h + 'px');
  }

  function fit() {
    queued = 0;
    tape = document.querySelector('.grid > .tape, .tape');
    if (!tape) return;
    const track = tape.querySelector('.tp-track');
    if (track && track.style.clipPath) track.style.clipPath = '';
    grid = tape.parentElement;
    const enabled = root.dataset.pro === '1' && root.dataset.layout === 'standard' && grid.matches('.grid');

    if (!layer) {
      layer = node('div', 'tp-fullbleed');
      for (const side of ['left', 'right']) for (const end of ['top', 'bottom']) {
        layer.append(node('i', 'tp-fb-line tp-fb-' + end + '-' + side));
        layer.append(node('i', 'tp-fb-cap tp-fb-cap-' + end + '-' + side));
      }
    }
    if (layer.parentNode !== tape) tape.append(layer);

    if (!enabled) {
      tape.removeAttribute('data-fullbleed');
      layer.hidden = true;
      for (const k of ['--fb-left', '--fb-right', '--fb-width']) tape.style.removeProperty(k);
      return;
    }

    // Read the original grid allocation, then expand only this ticker.
    tape.removeAttribute('data-fullbleed');
    const original = tape.getBoundingClientRect();
    const left = original.left;
    const right = Math.max(0, document.documentElement.clientWidth - original.right);
    const viewport = document.documentElement.clientWidth;
    set(tape, '--fb-left', left + 'px');
    set(tape, '--fb-right', right + 'px');
    set(tape, '--fb-width', viewport + 'px');
    tape.setAttribute('data-fullbleed', '');
    layer.hidden = false;

    const t = tape.getBoundingClientRect();
    const panels = [...grid.querySelectorAll(':scope > .p')].map(e => e.getBoundingClientRect()).filter(r => r.width && r.height);
    const cap = 5;
    for (const side of ['left', 'right']) {
      const edge = side === 'left' ? original.left : original.right - 1;
      const aligned = panels.filter(r => side === 'left' ? Math.abs(r.left - original.left) < 3 : Math.abs(r.right - original.right) < 3);
      for (const end of ['top', 'bottom']) {
        const line = layer.querySelector('.tp-fb-line.tp-fb-' + end + '-' + side);
        const stop = layer.querySelector('.tp-fb-cap-' + end + '-' + side);
        let from, to, crossing = false;
        if (end === 'top') {
          to = t.top;
          const candidates = aligned.filter(r => r.top < t.top && (r.bottom <= t.top + 1 || r.bottom > t.bottom));
          candidates.sort((a, b) => b.bottom - a.bottom);
          const p = candidates[0];
          crossing = !!p && p.bottom > t.bottom;
          from = p ? (crossing ? t.top - cap : p.bottom) : t.top - cap;
        } else {
          from = t.bottom;
          const candidates = aligned.filter(r => r.bottom > t.bottom && (r.top >= t.bottom - 1 || r.top < t.top));
          candidates.sort((a, b) => a.top - b.top);
          const p = candidates[0];
          crossing = !!p && p.top < t.top;
          to = p ? (crossing ? t.bottom + cap : p.top) : t.bottom + cap;
        }
        // Outer coordinates are relative to the tape's padding box.
        const x = edge - t.left;
        if (crossing) line.hidden = true;
        else box(line, x, from - t.top, 1, Math.max(0, to - from));

        // End caps extend inward from the outer frame, in a mirrored pair.
        const cx = side === 'left' ? x - 2 : x - 2;
        const cy = end === 'top' ? -cap : t.height;
        box(stop, cx, cy, cap, cap);
      }
    }
    observe();
  }

  const schedule = () => { if (!queued) queued = requestAnimationFrame(fit); };
  const resize = new ResizeObserver(schedule);
  function observe() {
    const next = new Set([grid, ...grid.querySelectorAll(':scope > .p')].filter(Boolean));
    for (const e of observed) if (!next.has(e)) { resize.unobserve(e); observed.delete(e); }
    for (const e of next) if (!observed.has(e)) { resize.observe(e); observed.add(e); }
  }

  let lastMode = '';
  function init() {
    fit();
    addEventListener('resize', schedule);
    addEventListener('load', schedule);
    document.fonts?.ready.then(schedule);
    new MutationObserver(schedule).observe(root, { attributes: true, attributeFilter: ['data-layout', 'data-pro', 'data-xwin', 'data-side', 'data-mk'] });
    const g = document.querySelector('.grid');
    if (g) new MutationObserver(records => {
      if (records.some(r => r.type === 'childList' || r.target !== tape)) schedule();
    }).observe(g, { childList: true, attributes: true, attributeFilter: ['style', 'class'], subtree: false });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
