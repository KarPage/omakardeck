// OmaKarDeck local system square. Linux only.
(() => {
  if (!['127.0.0.1', 'localhost'].includes(location.hostname)) return;
  const root = document.documentElement;
  const GB = 1024 ** 3;
  let grid = null, panel = null, timer = 0, controller = null, stopped = false, epoch = 0;
  const rows = [];
  let temp, fan, ram, summary, list;

  const el = (tag, cls, text = '') => {
    const e = document.createElement(tag);
    e.className = cls;
    if (text) e.textContent = text;
    return e;
  };
  function set(e, value) {
    if (e.textContent !== value) e.textContent = value;
  }
  function hot(e, on) {
    if (e.classList.contains('sa-hot') !== on) e.classList.toggle('sa-hot', on);
  }
  const enabled = () => root.dataset.pro === '1' && root.dataset.layout === 'standard';
  let inView = false;
  const active = () => !stopped && !document.hidden && inView && enabled() && !!panel?.isConnected;

  function create() {
    panel = el('section', 'p w-sysapps');
    panel.dataset.ix = '07';
    panel.setAttribute('aria-label', 'System');
    const head = el('div', 'ph');
    head.append(el('span', 'ix', '07'), el('span', 'ttl', 'System'), el('span', 'sp'), el('span', 'ser', 'SYS-0007'));
    const body = el('div', 'body sa-body');
    list = el('div', 'sa-list');
    for (let i = 0; i < 5; i++) {
      const row = el('div', 'sa-row');
      const name = el('span', 'sa-name', '—'), mem = el('span', 'sa-mem', ''), cpu = el('span', 'sa-cpu', '');
      row.append(name, mem, cpu);
      list.append(row);
      rows.push({ name, mem, cpu });
    }
    summary = el('div', 'sa-summary');
    temp = el('span', 'sa-temp', '--°C');
    fan = el('span', '', '-- RPM');
    ram = el('span', '', 'RAM --');
    summary.append(temp, fan, ram);
    body.append(list);
    head.insertBefore(summary, head.querySelector('.ser'));
    panel.append(head, body);
  }

  function render(d) {
    if (!d || !d.ok) throw new Error('No system data');
    rows.forEach((r, i) => {
      const a = d.apps[i];
      set(r.name, a ? a.name : '—');
      set(r.mem, a ? (a.mem / GB).toFixed(1) + ' GB' : '');
      set(r.cpu, a ? (a.cpu < 10 ? a.cpu.toFixed(1) : String(Math.round(a.cpu))) + '%' : '');
      hot(r.cpu, !!a && a.cpu >= 100);
    });
    set(temp, d.temp == null ? '--°C' : d.temp + '°C');
    hot(temp, d.temp != null && d.temp >= 90);
    set(fan, d.fan == null ? 'FAN --' : 'FAN ' + d.fan + ' RPM');
    set(ram, 'RAM ' + (d.ramUsed / GB).toFixed(1) + '/' + Math.round(d.ramTotal / GB) + ' GB');
  }

  function pause() {
    epoch++;
    clearTimeout(timer);
    timer = 0;
    if (controller) controller.abort();
    controller = null;
  }

  async function poll() {
    timer = 0;
    if (!active() || controller) return;
    const started = performance.now(), token = epoch;
    const c = new AbortController();
    controller = c;
    try {
      const r = await fetch('/api/sysapps', { cache: 'no-store', signal: c.signal });
      if (!r.ok) throw new Error('No system data');
      const d = await r.json();
      if (token !== epoch || !active()) return;
      render(d);
    } catch (e) {
      if (token === epoch && e.name !== 'AbortError') {
        set(ram, 'NO DATA');
        for (const r of rows) {
          set(r.name, '—'); set(r.mem, ''); set(r.cpu, ''); hot(r.cpu, false);
        }
        set(temp, '--°C'); hot(temp, false); set(fan, 'FAN --');
      }
    } finally {
      if (controller === c) {
        controller = null;
        if (active() && token === epoch) timer = setTimeout(poll, Math.max(250, 2000 - (performance.now() - started)));
      }
    }
  }

  function resume() {
    if (!active()) { pause(); return; }
    if (!timer && !controller) poll();
  }

  let app = null, radio = null, resize = null, intersection = null;

  function align() {
    if (!panel || !app || !radio) return;
    const p = app.getBoundingClientRect(), r = radio.getBoundingClientRect();
    if (!r.width) return;
    const left = (r.left - p.left - app.clientLeft) + 'px';
    const timerPanel = grid?.querySelector(':scope > .w-timer');
    const tw = timerPanel ? timerPanel.getBoundingClientRect().width : 0;
    const width = (tw > 0 ? Math.min(r.width, tw) : r.width) + 'px';
    if (panel.style.left !== left) panel.style.left = left;
    if (panel.style.width !== width) panel.style.width = width;
  }

  function mount() {
    const next = document.querySelector('.app');
    const g = next?.querySelector(':scope > .grid');
    if (!next || !g) return;
    app = next; grid = g;
    if (!panel) create();
    if (panel.parentElement !== app) app.append(panel);
    const nextRadio = g.querySelector(':scope > .w-radio');
    if (nextRadio !== radio || !resize) {
      resize?.disconnect();
      radio = nextRadio;
      resize = new ResizeObserver(align);
      resize.observe(app);
      resize.observe(grid);
      if (radio) resize.observe(radio);
    }
    if (!intersection) {
      intersection = new IntersectionObserver(entries => {
        const e = entries[entries.length - 1];
        inView = e.isIntersecting && e.intersectionRatio > 0;
        if (inView) resume(); else pause();
      // The panel touches the bottom edge of the default view, so threshold 0 alone
    // can report an initial intersection without reporting later scrolling.
    }, { threshold: [0, 0.001, 0.5, 1] });
    }
    intersection.observe(panel);
  }

  function syncLayout() {
    const next = document.querySelector('.app');
    const g = next?.querySelector(':scope > .grid');
    const nextRadio = g?.querySelector(':scope > .w-radio');
    if (!panel || !panel.isConnected || next !== app || g !== grid || nextRadio !== radio) mount();
    const on = enabled() && !!panel?.isConnected;
    if (root.classList.contains('has-sysapps-scroll') !== on) {
      root.classList.toggle('has-sysapps-scroll', on);
      if (!on) {
        document.body.scrollTop = 0;
        window.scrollTo(0, 0);
      }
    }
    align();
    if (on) resume(); else pause();
  }

  function start() {
    mount();
    syncLayout();
    // Only direct deck structure changes can remount the panel.
    const observe = new MutationObserver(records => {
      if (records.some(r => r.target === document.body || r.target === app || r.target === grid)) {
        const next = document.querySelector('.app');
        const g = next?.querySelector(':scope > .grid');
        if (!panel?.isConnected || next !== app || g !== grid || g?.querySelector(':scope > .w-radio') !== radio) syncLayout();
      }
    });
    const watch = () => {
      observe.disconnect();
      observe.observe(document.body, { childList: true });
      if (app) observe.observe(app, { childList: true });
      if (grid) observe.observe(grid, { childList: true });
    };
    watch();

    let layoutTimer = 0;
    const queueLayout = () => {
      clearTimeout(layoutTimer);
      layoutTimer = setTimeout(() => { syncLayout(); watch(); }, 60);
    };
    new MutationObserver(queueLayout).observe(root, { attributes: true, attributeFilter: ['data-pro', 'data-layout', 'data-kwide', 'data-xwin', 'data-side', 'data-edit'] });
    addEventListener('resize', queueLayout);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) pause(); else {
        if (panel?.isConnected) {
          const r = panel.getBoundingClientRect();
          inView = inView && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
        }
        resume();
      }
    });
    addEventListener('pagehide', () => { stopped = true; pause(); });
    addEventListener('pageshow', () => { stopped = false; resume(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
