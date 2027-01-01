import { h, bus } from './util.js';
import { loadKrakenCatalog, searchYahoo, searchSuggestions, validateMarket, lookupMarket } from './market-lookup.js';

export const editorState = { on: false, focus: null, bottom: false };
const cache = { kraken: [] };

export function mountMarketEditor(c) {
  const { body, panel, cfg, items, list, removeSymbol, moveSym } = c;
  const ctl = new AbortController(), signal = ctl.signal;
  const on = (el, type, fn, opts = {}) => el.addEventListener(type, fn, { ...opts, signal });
  const editing = () => editorState.on;
  const serial = panel.querySelector('.ph .ser');
  const icon = (kind) => {
    const svg = h('svg:svg', { viewBox: '0 0 16 16', class: 'mk-ico mk-ico-' + kind, 'aria-hidden': 'true', focusable: 'false' });
    const path = (d) => h('svg:path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': kind === 'plus' ? '1.5' : '1.25', 'stroke-linecap': 'butt', 'stroke-linejoin': 'miter' });
    // All glyphs share a 16 x 16 grid centred on (8, 8).
    if (kind === 'plus') svg.append(h('svg:path', { d: 'M7.2 2.4h1.6v4.8h4.8v1.6H8.8v4.8H7.2V8.8H2.4V7.2h4.8z', fill: 'currentColor', stroke: 'none' }));
    else if (kind === 'trash') svg.append(
      path('M6.3 3.8V2.3h3.4v1.5'),
      path('M2.5 4.3h11'),
      path('M4 5.4l.65 8.2h6.7L12 5.4'),
      path('M6.65 7.1v4.6M9.35 7.1v4.6')
    );
    else if (kind === 'check') svg.append(h('svg:path', { d: 'M3.2 8l3.2 3.2L12.8 4.8', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'square', 'stroke-linejoin': 'miter' }));
    else if (kind === 'x') svg.append(h('svg:path', { d: 'M4.5 4.5l7 7M11.5 4.5l-7 7', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'butt' }));
    else if (kind === 'grip') {
      svg.setAttribute('viewBox','3.5 2 9 12');
      for (const x of [4.5, 9.5]) for (const y of [3, 7, 11]) {
        svg.append(h('svg:rect', { x, y, width: 2, height: 2, fill: 'currentColor' }));
      }
    }
    return svg;
  };
  const plus = h('button', { type: 'button', class: 'mk-ctl mk-plus', 'aria-label': 'Add market symbol', title: 'Add symbol' }, icon('plus'));
  const trash = h('button', { type: 'button', class: 'mk-ctl mk-trash', 'aria-label': 'Remove markets', 'aria-pressed': 'false', title: 'Remove symbols' }, icon('trash'));
  serial.before(plus, trash);
  const hazard = h('div', { class: 'mk-hazard', 'aria-hidden': 'true' },
    h('i', { class: 'mk-hz mk-hz-t' }), h('i', { class: 'mk-hz mk-hz-b' }),
    h('i', { class: 'mk-hz mk-hz-l' }), h('i', { class: 'mk-hz mk-hz-r' }));
  panel.append(hazard);
  let search = null, drag = null, suppressClick = false, clickTimer = 0;
  const header = serial.closest('.ph');
  const status = header.querySelector('.chip-st');

  // Keep the two header buttons square and exactly as tall as the status chip.
  function syncHeader() {
    if (!status || !panel.isConnected) return;
    const hr = header.getBoundingClientRect();
    const hs = getComputedStyle(header);
    const localHeight = parseFloat(hs.height) + (hs.boxSizing === 'border-box' ? 0 : (parseFloat(hs.paddingTop)||0)+(parseFloat(hs.paddingBottom)||0)+(parseFloat(hs.borderTopWidth)||0)+(parseFloat(hs.borderBottomWidth)||0));
    const k = localHeight && hr.height ? hr.height / localHeight : 1;
    const height = status.getBoundingClientRect().height / (k || 1);
    if (height > 0) {
      const v = (Math.round(height * 100) / 100) + 'px';
      if (panel.style.getPropertyValue('--mk-btn') !== v) panel.style.setProperty('--mk-btn', v);
    }
    positionSearch();
  }
  function positionSearch() {
    const box = panel.querySelector(':scope > .mk-search');
    if (box) box.style.top = (header.offsetTop + header.offsetHeight + 4) + 'px';
  }

  function closeSearch(focus = false) {
    if (search) { search.close(); search = null; }
    if (focus) plus.focus({ preventScroll: true });
  }
  function fitRemove() {
    if (!editorState.on || !panel.isConnected) return;
    // Only compress text when the dedicated remove and grip controls need the room.
    for (const t of body.querySelectorAll('.tile:not(.addtile)')) {
      const tr = t.getBoundingClientRect();
      if (!tr.width || !tr.height) continue;
      const cs = getComputedStyle(t);
      const scale = tr.width / (t.offsetWidth || 1) || 1;
      const line = t.classList.contains('mk-big') || body.dataset.mkDensity === 'big' ? t.querySelector('.t-top') : t;
      if (!line) continue;
      const children = [...line.children].filter(e => {
        const st = getComputedStyle(e);
        return st.display !== 'none' && st.visibility !== 'hidden' && !['absolute','fixed'].includes(st.position);
      });
      const texts = children.flatMap(e => e.matches('.t-top') ? [...e.querySelectorAll('.sym')] : [e])
        .filter(e => e.matches('.sym,.price,.chg'));
      const textWidth = e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().width / scale; };
      const widthOf = e => {
        if (e.matches('.t-top')) return [...e.querySelectorAll('.sym')].reduce((n,k)=>n+textWidth(k),0);
        if (e.matches('.sym,.price')) return textWidth(e);
        return e.getBoundingClientRect().width / scale;
      };
      const ls = getComputedStyle(line);
      const lr = line.getBoundingClientRect();
      let room = lr.width / scale;
      if (ls.boxSizing === 'border-box') room -= (parseFloat(ls.paddingLeft)||0)+(parseFloat(ls.paddingRight)||0)+(parseFloat(ls.borderLeftWidth)||0)+(parseFloat(ls.borderRightWidth)||0);
      room -= (parseFloat(ls.columnGap)||0) * Math.max(0,children.length-1) + .5;
      for (let n = 0; n < 5; n++) {
        const total = children.reduce((sum,e)=>sum+widthOf(e),0);
        if (total <= room) break;
        const tw = texts.reduce((sum,e)=>sum+textWidth(e),0);
        if (!tw) break;
        const ratio = Math.max(.7, (tw - (total-room)-.5) / tw);
        for (const e of texts) {
          const size = parseFloat(getComputedStyle(e).fontSize);
          e.style.setProperty('font-size', Math.max(6, Math.floor(size*ratio*10)/10)+'px','important');
        }
      }
    }
  }
  function render() {
    if (editorState.on) panel.dataset.mkEdit = '1'; else delete panel.dataset.mkEdit;
    trash.replaceChildren(icon(editorState.on ? 'check' : 'trash'));
    trash.setAttribute('aria-pressed', String(editorState.on));
    trash.setAttribute('aria-label', editorState.on ? 'Done removing markets' : 'Remove markets');
    trash.title = editorState.on ? 'Done' : 'Remove symbols';
    for (const t of body.querySelectorAll('.tile:not(.addtile)')) {
      const rm = t.querySelector('.rm');
      let grip = t.querySelector('.mk-grip');
      if (!grip) {
        grip = h('span', { class: 'mk-grip', 'aria-hidden': 'true' }, icon('grip'));
        t.append(grip);
      }
      if (rm) {
        rm.tabIndex = editorState.on || document.documentElement.dataset.edit ? 0 : -1;
        if (!rm.querySelector('svg')) rm.replaceChildren(icon('x'));
      }
      const top = t.querySelector(':scope > .t-top');
      const inTop = editorState.on && top && (t.classList.contains('mk-big') || body.dataset.mkDensity === 'big');
      if (inTop) {
        top.prepend(grip);
        if (rm) top.append(rm);
      } else {
        if (grip.parentNode !== t) t.append(grip);
        if (rm && rm.parentNode !== t) t.insertBefore(rm, t.querySelector(':scope > .mvm') || grip);
      }
    }
    if (c.refit) c.refit();
    fitRemove();
    syncHeader();
  }
  function setEditing(v, focus = true) {
    endDrag(false);
    closeSearch();
    editorState.on = v;
    render();
    if (!v) {
      try { localStorage.setItem('omakardeck.config.v1', JSON.stringify(cfg)); } catch {}
      c.save(false);
    }
    if (focus) trash.focus({ preventScroll: true });
  }
  on(trash, 'click', e => setEditing(!editorState.on, e.detail === 0));

  function openMarketSearch() {
    if (search) { search.input.focus(); return; }
    const input = h('input', { type: 'text', class: 'mk-search-input', placeholder: 'Search crypto, stocks, futures…', 'aria-label': 'Search market symbols', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'mk-search-results', 'aria-autocomplete': 'list', autocomplete: 'off', spellcheck: 'false', maxlength: 40 });
    const results = h('div', { class: 'mk-search-results', id: 'mk-search-results', role: 'listbox' });
    const message = h('div', { class: 'mk-search-msg', role: 'status', 'aria-live': 'polite' });
    const closeBtn = h('button', { type: 'button', class: 'mk-search-close', 'aria-label': 'Close symbol search' }, '×');
    const box = h('div', { class: 'mk-search', role: 'dialog', 'aria-label': 'Add market symbol' },
      h('div', { class: 'mk-search-top' }, h('span', { class: 'mk-search-sign', 'aria-hidden': 'true' }, icon('plus')), input, closeBtn), results, message);
    closeBtn.replaceChildren(icon('x'));
    panel.append(box);
    plus.setAttribute('aria-expanded', 'true');
    positionSearch();
    let open = true, active = 0, shown = [], yahoo = [], timer = 0, seq = 0, busy = false, loading = false;
    const exists = d => cfg.symbols.some(s => s.pair === d.pair || s.sym === d.sym);
    const cleanQ = () => input.value.trim();

    function paint() {
      if (!open) return;
      shown = searchSuggestions(items, cache.kraken, yahoo, cleanQ(), cfg);
      if (active >= shown.length) active = 0;
      results.replaceChildren(...shown.map((it, i) => {
        const added = exists(it.data);
        return h('button', { type: 'button', role: 'option', id: 'mk-search-' + i, class: 'mk-option' + (i === active ? ' on' : ''), 'aria-selected': String(i === active), 'aria-disabled': String(added), 'data-pair': it.data.pair,
          onpointerdown: e => e.preventDefault(),
          onclick: () => choose(it.data) },
          h('b', null, it.label), h('span', { class: 'mk-option-name' }, it.sub),
          h('span', { class: 'mk-option-end' }, added ? 'ADDED' : it.data.src === 'yahoo' ? 'FUT' : it.data.stock ? 'STOCK' : 'CRYPTO'));
      }));
      if (shown[active]) input.setAttribute('aria-activedescendant', 'mk-search-' + active);
      else input.removeAttribute('aria-activedescendant');
    }
    async function choose(d) {
      if (busy) return;
      if (d && exists(d)) { message.textContent = d.sym + ' is already in your list'; return; }
      const q = cleanQ();
      if (!d && !q) return;
      busy = true; message.textContent = 'Checking…'; box.setAttribute('aria-busy', 'true');
      const r = d ? await validateMarket(d, cfg) : await lookupMarket(q, cfg, [...items, ...cache.kraken, ...yahoo]);
      if (!open) return;
      busy = false; box.removeAttribute('aria-busy');
      if (r.status !== 'ok') {
        message.textContent = r.status === 'unavailable' ? 'Quote unavailable · not added' : 'Not found · not added';
        return;
      }
      if (exists(r.data)) { message.textContent = r.data.sym + ' is already in your list'; return; }
      c.addVerified(r);
    }
    function query() {
      const q = cleanQ(), my = ++seq;
      clearTimeout(timer); yahoo = []; active = 0; message.textContent = '';
      paint();
      if (!q) { loading = false; return; }
      loading = true;
      timer = setTimeout(async () => {
        let failed = false;
        try { const found = await searchYahoo(q, cfg); if (!open || my !== seq) return; yahoo = found; }
        catch { failed = true; }
        if (!open || my !== seq) return;
        loading = false;
        const chosen = shown[active]?.data.pair;
        paint();
        if (active > 0) {
          const idx = shown.findIndex(x => x.data.pair === chosen);
          if (idx >= 0) active = idx;
          paint();
        }
        if (!shown.length && !busy) message.textContent = failed ? 'Stock search unavailable · press Enter to check this symbol' : 'No matching symbols';
      }, 220);
    }
    on(input, 'input', query);
    on(box, 'keydown', e => {
      if (e.key === 'Escape') return;
      e.stopPropagation();
      if (e.target !== input) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!shown.length) return;
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
        paint(); results.children[active]?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (!cleanQ() && !shown[active]) return;
        choose(shown[active]?.data || null);
      }
    });
    on(closeBtn, 'click', () => closeSearch(true));
    search = { input, close() { open = false; clearTimeout(timer); box.remove(); plus.setAttribute('aria-expanded', 'false'); } };
    paint(); input.focus({ preventScroll: true });
    loadKrakenCatalog(items).then(k => {
      cache.kraken = k;
      if (open && !busy) {
        const chosen = shown[active]?.data.pair;
        paint();
        if (active > 0) { const idx = shown.findIndex(x => x.data.pair === chosen); if (idx >= 0) { active = idx; paint(); } }
      }
    }).catch(() => {});
  }
  on(plus, 'click', () => search ? closeSearch(true) : openMarketSearch());
  on(document, 'pointerdown', e => {
    if (search && !e.target.closest('.mk-search,.mk-plus,.mk-trash')) closeSearch();
  });

  // Drag between both the pinned chart cards and the scrolling list.
  function targetAt(x, y) {
    const br = body.getBoundingClientRect();
    if (x < br.left - 4 || x > br.right + 4 || y < br.top - 4 || y > br.bottom + 4) return null;
    const lr = list.getBoundingClientRect();
    let best = null, score = Infinity;
    for (const t of body.querySelectorAll('.tile:not(.addtile)')) {
      const r = t.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      let top = r.top, bottom = r.bottom;
      if (t.parentNode === list) { top = Math.max(top, lr.top); bottom = Math.min(bottom, lr.bottom); }
      if (bottom <= top) continue;
      const dx = Math.max(r.left - x, 0, x - r.right), dy = Math.max(top - y, 0, y - bottom);
      const dist = Math.hypot(dx, dy);
      const s = dist * 10000 + Math.hypot(x - (r.left + r.right) / 2, y - (top + bottom) / 2);
      if (dist <= 18 && s < score) { best = t; score = s; }
    }
    return best;
  }
  function updateDrag() {
    if (!drag?.active) return;
    const d = drag;
    d.ghost.style.transform = 'translate3d(' + (d.x - d.gx) + 'px,' + (d.y - d.gy) + 'px,0)';
    const t = targetAt(d.x, d.y);
    d.to = t;
    if (!t) { d.marker.hidden = true; return; }
    const r = t.getBoundingClientRect(), i = +t.dataset.i;
    Object.assign(d.marker.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    d.marker.hidden = false;
    d.marker.dataset.to = String(i);
    d.marker.firstChild.textContent = i === d.from ? '' : (fromTopLabel(d.from, i));
    d.marker.classList.toggle('before', i <= d.from);
    d.marker.classList.toggle('after', i > d.from);
  }
  function fromTopLabel(from, to) {
    if (from >= 4 && to < 4) return 'TOP ' + (to + 1);
    return String(to + 1);
  }
  function autoScroll() {
    if (!drag?.active) return;
    const d = drag, now = performance.now(), dt = Math.min(40, now - (d.last || now)); d.last = now;
    const r = list.getBoundingClientRect();
    if (!list.hidden && d.x >= r.left && d.x <= r.right && d.y >= r.top - 6 && d.y <= r.bottom + 6) {
      const edge = Math.min(28, r.height * .25);
      let speed = 0;
      if (d.y < r.top + edge) speed = -Math.min(1, (r.top + edge - d.y) / edge);
      else if (d.y > r.bottom - edge) speed = Math.min(1, (d.y - (r.bottom - edge)) / edge);
      if (speed) { list.scrollTop += speed * dt * .28; updateDrag(); }
    }
    d.raf = requestAnimationFrame(autoScroll);
  }
  function endDrag(commit) {
    if (!drag) return;
    const d = drag; drag = null;
    if (!d.active) return;
    cancelAnimationFrame(d.raf);
    d.ghost.remove(); d.marker.remove();
    d.tile.classList.remove('mk-dragging');
    panel.classList.remove('mk-sorting');
    list.style.scrollSnapType = 'y mandatory';
    c.settle();
    suppressClick = true;
    clearTimeout(clickTimer); clickTimer = setTimeout(() => { suppressClick = false; }, 250);
    if (commit && d.to) {
      const to = +d.to.dataset.i;
      if (to !== d.from) { editorState.focus = d.from; moveSym(d.from, to, true); }
    }
  }
  on(body, 'pointerdown', e => {
    if (e.button !== 0 || e.target.closest('.rm,.mk-search')) return;
    const t = e.target.closest('.tile:not(.addtile)');
    if (!t) return;
    e.stopImmediatePropagation();
    suppressClick = false;
    drag = { tile: t, from: +t.dataset.i, id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, active: false, to: null };
  }, { capture: true });
  on(window, 'pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; d.x = e.clientX; d.y = e.clientY;
    if (!d.active) {
      if (Math.hypot(d.x - d.x0, d.y - d.y0) < 6) return;
      d.active = true;
      const r = d.tile.getBoundingClientRect();
      const width = r.width, height = r.height;
      d.gx = Math.min(width - 8, Math.max(8, d.x0 - r.left));
      d.gy = Math.min(height - 6, Math.max(6, d.y0 - r.top));
      d.ghost = d.tile.cloneNode(true);
      // Preserve the exact appearance of the tile outside the clipped panel.
      const originals = [d.tile, ...d.tile.querySelectorAll('*')];
      const copies = [d.ghost, ...d.ghost.querySelectorAll('*')];
      const props = ['display','position','top','right','bottom','left','box-sizing','width','height','min-width','max-width','min-height','max-height',
        'margin','padding','border','border-radius','background','color','font','font-family','font-size','font-weight','font-style','line-height','letter-spacing','text-align','text-transform','text-shadow','font-variant-numeric','white-space','overflow',
        'flex-direction','flex-wrap','flex-grow','flex-shrink','flex-basis','align-items','align-content','align-self','justify-content','justify-items','justify-self','gap','order',
        'grid-template-columns','grid-template-rows','grid-column','grid-row','opacity','visibility','fill','stroke','stroke-width','stroke-linecap','stroke-linejoin','vertical-align','container-type','aspect-ratio','transform','z-index'];
      originals.forEach((o, i) => {
        const cs = getComputedStyle(o), copy = copies[i];
        for (const prop of props) {
          const value = cs.getPropertyValue(prop);
          if (value) copy.style.setProperty(prop, value, 'important');
        }
      });
      // Resolved borders are split into individual sides on these tiles.
      const sourceStyle = getComputedStyle(d.tile);
      for (const side of ['top','right','bottom','left']) {
        for (const part of ['width','style','color']) {
          const prop = 'border-' + side + '-' + part;
          d.ghost.style.setProperty(prop, sourceStyle.getPropertyValue(prop), 'important');
        }
      }
      d.ghost.classList.add('mk-ghost');
      d.ghost.classList.remove('mk-dragging');
      d.ghost.removeAttribute('id');
      d.ghost.setAttribute('aria-hidden', 'true');
      d.ghost.tabIndex = -1;
      for (const [k,v] of Object.entries({
        width:width+'px',height:height+'px','min-width':width+'px','max-width':width+'px','min-height':height+'px','max-height':height+'px',
        position:'fixed',left:'0',top:'0',right:'auto',bottom:'auto',margin:'0','z-index':'10002','pointer-events':'none',
        opacity:'.96',overflow:'hidden','border-radius':'0',outline:'1px solid '+(editorState.on?'#ffc23a':'var(--acc,#3fd8a4)'),'outline-offset':'-1px',
        'box-shadow':'0 6px 16px rgba(0,0,0,.45)','background-color':sourceStyle.backgroundColor
      })) d.ghost.style.setProperty(k,v,'important');
      d.marker = h('div', { class: 'mk-drop', 'aria-hidden': 'true' }, h('span'));
      d.marker.classList.toggle('removing', editorState.on);
      document.body.append(d.marker, d.ghost);
      d.tile.classList.add('mk-dragging'); panel.classList.add('mk-sorting');
      c.stopSnap();
      list.style.scrollSnapType = 'none';
      try { d.tile.setPointerCapture(e.pointerId); } catch {}
      d.raf = requestAnimationFrame(autoScroll);
    }
    e.preventDefault(); updateDrag();
  });
  on(window, 'pointerup', e => { if (drag && e.pointerId === drag.id) { if (drag.active) { drag.x = e.clientX; drag.y = e.clientY; updateDrag(); } endDrag(true); } });
  on(window, 'pointercancel', () => endDrag(false));
  on(body, 'click', e => {
    if (suppressClick) {
      e.preventDefault(); e.stopImmediatePropagation(); suppressClick = false;
    }
  }, { capture: true });
  on(body, 'dragstart', e => { if (e.target.closest?.('.tile')) e.preventDefault(); });

  on(window, 'keydown', e => {
    if (e.key === 'Escape' && (search || editorState.on || drag?.active)) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (drag?.active) { endDrag(false); return; }
      if (search) { closeSearch(true); return; }
      setEditing(false);
      return;
    }
    const t = e.target.closest?.('.tile:not(.addtile)');
    if (!t || !body.contains(t)) return;
    if ((editorState.on || document.documentElement.dataset.edit) && (e.key === 'Delete' || e.key === 'Backspace') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault(); e.stopImmediatePropagation();
      removeSymbol(+t.dataset.i);
    }
  }, { capture: true });
  let syncing = false;
  const syncObserver = new ResizeObserver(() => {
    if (syncing) return;
    syncing = true;
    syncHeader();
    syncing = false;
  });
  syncObserver.observe(header);
  if (status) syncObserver.observe(status);
  const offLayoutEditor = bus.on('layout', () => requestAnimationFrame(() => { if (!signal.aborted) syncHeader(); }));
  syncHeader();
  requestAnimationFrame(() => { if (!signal.aborted) syncHeader(); });
  const off = bus.on('select', sym => {
    for (const [t] of c.entries()) t.el.setAttribute('aria-pressed', String(t.s.sym === sym));
  });
  render();
  if (editorState.on && editorState.focus != null) {
    const i = editorState.focus; editorState.focus = null;
    requestAnimationFrame(() => {
      const t = body.querySelector('.tile[data-i="' + i + '"]');
      if (t) { t.focus({ preventScroll: true }); c.reveal(t, false); }
    });
  } else editorState.focus = null;
  if (editorState.bottom) {
    editorState.bottom = false;
    requestAnimationFrame(() => {
      const all = body.querySelectorAll('.tile:not(.addtile)'), t = [...all].find(x => +x.dataset.i === cfg.symbols.length - 1);
      if (t) { t.focus({ preventScroll: true }); c.reveal(t, false); }
    });
  }
  return {
    openSearch: openMarketSearch,
    fitRemove,
    destroy() {
      endDrag(false); closeSearch(); clearTimeout(clickTimer); ctl.abort(); off();
      syncObserver.disconnect(); offLayoutEditor?.();
    }
  };
}
