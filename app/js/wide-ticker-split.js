/* WIDE LAYOUT (Dec 23, 2026): wide windows. The financial ticker crosses the 04 MARKETS column; 4 cards (2 x 2) go above
   it and 6 cards (3 x 2) below it. Cards keep their approved shape (height / width) and are sized to the tighter of the
   two zones, then each zone's rows are spread evenly. Positions are measured from the live ticker and panel boxes. */
(function () {
  const mq = matchMedia('(min-aspect-ratio: 3/2)');
  const root = document.documentElement;
  let busy = false;
  const clear = tiles => { for (const t of tiles) for (const p of ['position','left','top','width','height','flex','margin']) t.style.removeProperty(p); };
  function place() {
    if (busy) return; busy = true;
    try {
      const panel = document.querySelector('.w-markets'), body = panel && panel.querySelector('.body'), tape = document.querySelector('.tape');
      if (!body) return;
      if (body.dataset.mkDensity && root.dataset.pro === '1' && root.dataset.layout === 'standard') return; // markets.js places the unified list
      const tiles = [...body.querySelectorAll('.tile:not(.addtile)')];
      const on = mq.matches && root.dataset.pro === '1' && root.dataset.layout === 'standard' && root.hasAttribute('data-xwin') && tiles.length === 10;
      if (!on) { if (body.dataset.pvSplit) { clear(tiles); delete body.dataset.pvSplit; } return; }
      body.dataset.pvSplit = '1';
      const bb = body.getBoundingClientRect(), tb = tape.getBoundingClientRect(), cs = getComputedStyle(body);
      const padL = parseFloat(cs.paddingLeft), padR = parseFloat(cs.paddingRight), padT = parseFloat(cs.paddingTop), padB = parseFloat(cs.paddingBottom);
      const gap = parseFloat(cs.columnGap) || 7;
      const r0 = tiles[0].getBoundingClientRect();
      const ratio = body.dataset.pvRatio ? +body.dataset.pvRatio : (tiles[0].style.position === 'absolute' ? 1.007 : r0.height / r0.width);
      body.dataset.pvRatio = String(ratio);
      const innerW = bb.width - padL - padR;
      const wByWidth = (innerW - gap) / 2;
      const top0 = bb.top + padT, bot0 = bb.bottom - padB;
      const aboveH = tb.top - top0, belowH = bot0 - tb.bottom;
      const wAbove = ((aboveH - gap) / 2) / ratio, wBelow = ((belowH - 2 * gap) / 3) / ratio;
      const gmin = 0.3 * (parseFloat(getComputedStyle(root).fontSize) || 16);
      const wAboveGap = ((aboveH - 3 * gmin) / 2) / ratio;
      const w = Math.min(wByWidth, wAbove, wBelow, wAboveGap), h = w * ratio;
      const x0 = padL + (innerW - (2 * w + gap)) / 2;
      const gapA = (aboveH - 2 * h) / 3, gapB = (belowH - 3 * h) / 4;
      void 0;
      tiles.forEach((t, i) => {
        const col = i % 2, row = Math.floor(i / 2);
        let y;
        if (row < 2) y = (top0 - bb.top) + gapA + row * (h + gapA);
        else y = (tb.bottom - bb.top) + gapB + (row - 2) * (h + gapB);
        const st = t.style;
        st.setProperty('position', 'absolute', 'important'); st.setProperty('flex', 'none', 'important'); st.setProperty('margin', '0', 'important');
        st.setProperty('width', w + 'px', 'important'); st.setProperty('height', h + 'px', 'important');
        st.setProperty('left', (x0 + col * (w + gap)) + 'px', 'important'); st.setProperty('top', y + 'px', 'important');
      });
    } finally { busy = false; }
  }
  const later = () => requestAnimationFrame(place);
  addEventListener('resize', later); addEventListener('load', later); mq.addEventListener('change', later);
  document.fonts?.ready.then(later);
  const start = () => { const body = document.querySelector('.w-markets .body'); if (!body) return later();
    new ResizeObserver(later).observe(body); new MutationObserver(later).observe(body, { childList: true, subtree: false });
    new MutationObserver(later).observe(root, { attributes: true, attributeFilter: ['data-layout', 'data-pro', 'data-xwin'] });
    later(); setInterval(place, 1500); };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', start); else start();
})();
