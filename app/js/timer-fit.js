// OmaKarDeck Linux · 0.7.35 (Kar Page, Dec 15, 2026): approved timer keys fit, copied from the live web deck 0.7.35 js/fill.js (PR 144).
// Only the timer-fit part is ported. The web fill engine in web fill.js is not, so the Linux keeps its own edge-to-edge layout.
const root = document.documentElement;

// Preview revision 3 (Dec 15, 2026): keep every timer key (incl. WAVE, SOUND, TRY) inside the timer panel on narrow desktop windows,
// with the group labels kept and the keys widened to use the spare width (no zoom). When a key runs past the panel edge:
//  1. if the panel is tall enough, the key rows wrap onto two rows with their group labels, keys stretched across each group;
//  2. else the same two labelled rows, made compact (tighter gaps, status line moved beside the digits) while the readout stays readable;
//  3. else the timer takes two more of the bottom row's 18 columns from World Radio, so one row fits, with the keys filling the width.
// When every key already fits, nothing is set and the timer is exactly as before.
const K_DIG_MIN = 16;   // px of seven-segment digit height kept above the wrapped rows
function timerKeysClip(tw) {
  const panel = tw.closest('.w-timer'), body = panel.querySelector('.body') || panel;
  const bb = body.getBoundingClientRect();
  const keys = [...tw.querySelectorAll('.kb')].filter(k => k.getBoundingClientRect().width > 2 && getComputedStyle(k).visibility !== 'hidden');
  return keys.some(k => { const r = k.getBoundingClientRect(); return r.right > bb.right - 0.5 || r.left < bb.left + 0.5 || r.bottom > bb.bottom - 0.5 || r.top < bb.top - 0.5; });
}
function wrapReadable(tw) {
  const dig = tw.querySelector('.tw-dig').getBoundingClientRect();
  const note = tw.querySelector('.tw-nbox').getBoundingClientRect();
  const keys = [...tw.querySelectorAll('.kb')].filter(k => k.getBoundingClientRect().width > 2 && getComputedStyle(k).visibility !== 'hidden');
  const top = Math.min(...keys.map(k => k.getBoundingClientRect().top));
  const labs = [...tw.querySelectorAll('.tgl')].filter(l => l.getBoundingClientRect().height > 1);
  const labTop = Math.min(...labs.map(l => l.getBoundingClientRect().top));
  return dig.height >= K_DIG_MIN && note.bottom <= Math.min(top, labTop) + 0.5 && !timerKeysClip(tw);
}
let kfitBusy = false;
function fitTimerKeys() {
  const tw = document.querySelector('.w-timer .tw.twm');
  if (!tw || kfitBusy) return;
  kfitBusy = true;
  try {
    delete tw.dataset.kfit;
    delete root.dataset.kwide;
    if (root.dataset.pro !== '1' || root.dataset.layout !== 'standard') return;   // Linux: desktop PRO board (web: data-webfill)
    if (!timerKeysClip(tw)) return;
    tw.dataset.kfit = 'wrap';
    if (wrapReadable(tw)) return;
    tw.dataset.kfit = 'wrapc';
    if (wrapReadable(tw)) return;
    delete tw.dataset.kfit;
    root.dataset.kwide = '2';
  } finally { kfitBusy = false; }
}
addEventListener('resize', () => requestAnimationFrame(fitTimerKeys));
addEventListener('load', () => requestAnimationFrame(fitTimerKeys));
document.fonts?.ready.then(() => requestAnimationFrame(fitTimerKeys));
new MutationObserver(() => requestAnimationFrame(fitTimerKeys)).observe(root, { attributes: true, attributeFilter: ['data-layout', 'data-pro'] });
{
  const t = document.querySelector('.w-timer');
  if (t) new MutationObserver(() => requestAnimationFrame(fitTimerKeys)).observe(t, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden', 'data-mode'] });
}
requestAnimationFrame(fitTimerKeys);
