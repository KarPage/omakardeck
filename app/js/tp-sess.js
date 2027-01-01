// Dec 30, 2026 (Kar Page): four matching market corner tabs outside the full-width tape.
(function () {
  const tape = document.querySelector('.tape');
  if (!tape) return;
  const st = tape.querySelector('.tp-gx .tf-st');
  if (!st) return;
  // Split only the presentation of the futures status; preserve the original text.
  function split() {
    if (st.querySelector('.tf-primary')) return;
    const raw = st.textContent || '';
    if (!raw) return;
    let primary = raw, rest = '';
    const m = raw.match(/^(OPEN OVERNIGHT|OPEN|CLOSED|PRE-OPEN|OVERNIGHT MARGIN|DAY MARGIN ENDS|CLOSE TRADES)(?:\s*·\s*|\s+)?(.*)$/);
    if (m) { primary = m[1]; rest = m[2] || ''; }
    const a = document.createElement('span');
    a.className = 'tf-primary';
    a.textContent = primary;
    const bits = [a];
    if (rest) {
      const b = document.createElement('span');
      b.className = 'tf-note';
      b.textContent = rest;
      bits.push(b);
    }
    st.replaceChildren(...bits);
  }
  split();
  new MutationObserver(split).observe(st, { childList:true, characterData:true, subtree:true });
})();
