// One four-quarter frame for both CALM and ALIVE, driven by the market tabs.
(function () {
  const tape = document.querySelector('.tape');
  const frame = tape && tape.querySelector('.tp-frame');
  if (!frame) return;
  const root = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const corners = [
    { key:'tl', tab:'.tp-pin-m' },
    { key:'tr', tab:'.tp-pin-a' },
    { key:'bl', tab:'.tp-gx' },
    { key:'br', tab:'.tp-pin-b' }
  ];
  function deco(tag, cls) {
    const e = document.createElement(tag);
    e.className = cls;
    e.setAttribute('aria-hidden','true');
    return e;
  }
  const lights = deco('div','tp-quarters');
  frame.prepend(lights);

  function state(tab, key) {
    const tone = tab.dataset.tone || tab.dataset.st;
    if (key === 'bl') {
      if (tone === 'day' || tone === 'overnight' || tone === 'open') return 'open';
      if (tone === 'preopen' || tone === 'warn') return 'pre';
      if (tone === 'after') return 'after';
      return 'closed';
    }
    if (tone === 'open' || tone === 'pre' || tone === 'after') return tone;
    if (tone === 'lunch') return 'pre';
    return 'closed';
  }

  for (const [n,c] of corners.entries()) {
    const q = deco('div','tq tq-' + c.key);
    const body = deco('div','tq-body');
    body.append(deco('b','tq-glow'),deco('b','tq-core'));
    q.append(deco('i','tq-base'),body);
    lights.append(q);
    c.q = q; c.body = body;
    c.tabEl = tape.querySelector(c.tab);

    if (c.tabEl) {
      const layer = deco('span','cl-tab');
      layer.dataset.cl = c.key;
      const tabGlow = deco('span','cl-tab-glow');
      const space = deco('span','cl-tab-space');
      space.append(deco('span','cl-tab-halo'),deco('span','cl-con cl-con-halo'));
      tabGlow.append(space);
      layer.append(tabGlow, deco('span','cl-tab-core'), deco('span','cl-tab-hot'), deco('span','cl-con cl-con-core'));
      const br = deco('span','cl-br cl-tab-br ' + (c.key[0] === 't' ? 'cl-top ' : 'cl-bottom ') + (c.key[1] === 'l' ? 'cl-left' : 'cl-right'));
      layer.append(br);
      c.tabEl.append(layer);
      c.layer = layer;
      const hazard = deco('span','thz');
      hazard.append(deco('span','thz-glow'),deco('span','thz-core'));
      c.tabEl.append(hazard);
      c.hazard = hazard;
      hazard.style.setProperty('--cl-period',[8.0,8.6,9.2,8.8][n]+'s');
      hazard.style.setProperty('--cl-delay',[-1.1,-3.7,-.4,-4.8][n]+'s');
    }
    c.group = [body,c.layer,c.hazard].filter(Boolean);
    for (const e of [q,c.layer].filter(Boolean)) {
      e.style.setProperty('--cl-period',[8.0,8.6,9.2,8.8][n]+'s');
      e.style.setProperty('--cl-delay',[-1.1,-3.7,-.4,-4.8][n]+'s');
    }
  }

  function sync() {
    for (const c of corners) {
      const tab = c.tabEl;
      if (!tab) continue;
      if (c.layer && c.layer.parentNode !== tab) tab.append(c.layer);
      if (c.hazard && c.hazard.parentNode !== tab) tab.append(c.hazard);
      const s = state(tab,c.key);
      if (c.q.dataset.q !== s) c.q.dataset.q = s;
      if (tab.dataset.q !== s) tab.dataset.q = s;
    }
  }

  // Independent, infrequent flickers. Timers only start finite CSS animations.
  const timers = {}, ends = {};
  let running = false;
  function clearFlicker(c) {
    clearTimeout(ends[c.key]); delete ends[c.key];
    for (const e of c.group) e.classList.remove('cl-f2','cl-f3');
  }
  function schedule(c,initial=false) {
    const hazard = c.q.dataset.q === 'pre' || c.q.dataset.q === 'after';
    const delay = hazard ? 30000 + Math.random()*30000 : 8000 + Math.random()*12000;
    const due = Date.now()+delay;
    c.flickerDue = due;
    timers[c.key] = setTimeout(() => {
      const three = Math.random() < .5;
      const isHazard = c.q.dataset.q === 'pre' || c.q.dataset.q === 'after';
      clearFlicker(c);
      // A tab that entered a hazard state waits for the longer hazard interval.
      if (isHazard && !hazard) { schedule(c); return; }
      for (const e of c.group) e.classList.add(three ? 'cl-f3' : 'cl-f2');
      ends[c.key] = isHazard
        ? setTimeout(() => clearFlicker(c),1200)
        : setTimeout(() => clearFlicker(c),three ? 600 : 460);
      schedule(c);
    },delay);
  }
  function mode() {
    if (document.hidden) tape.setAttribute('data-cl-hidden','');
    else if (tape.hasAttribute('data-cl-hidden')) tape.removeAttribute('data-cl-hidden');
    const active = root.dataset.alive === '1' && root.dataset.pro === '1' &&
      root.dataset.layout === 'standard' && !reduced.matches && !document.hidden;
    if (active === running) return;
    running = active;
    for (const c of corners) {
      clearTimeout(timers[c.key]); delete timers[c.key];
      clearFlicker(c);
      if (active) schedule(c);
    }
  }

  const observer = new MutationObserver(sync);
  for (const c of corners) if (c.tabEl) observer.observe(c.tabEl,{
    attributes:true,attributeFilter:['data-st','data-tone']
  });
  new MutationObserver(mode).observe(root,{
    attributes:true,attributeFilter:['data-alive','data-layout','data-pro']
  });
  reduced.addEventListener('change',mode);
  document.addEventListener('visibilitychange',mode);
  sync(); mode();
})();
