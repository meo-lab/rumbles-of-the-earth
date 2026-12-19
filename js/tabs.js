// ================================================================ tabs
window.RUMBLE_TAB = 'area';
function setTab(t) {
  if (t === window.RUMBLE_TAB) return;
  window.RUMBLE_TAB = t;
  document.body.classList.toggle('tab-line', t === 'line');
  for (const b of ui('tabs').children) b.classList.toggle('on', b.dataset.t === t);
  ui('tab-area').hidden = t !== 'area'; ui('tab-line').hidden = t !== 'line'; ui('roi').style.display = t === 'area' ? '' : 'none';
  if (t === 'line' && playing) stopArea();          // one sound at a time
  window.lineTab(t === 'line');
  if (t === 'area') refresh('moveend');
  window.saveState?.();
}
ui('tabs').onclick = e => { const b = e.target.closest('button'); if (b) setTab(b.dataset.t); };
