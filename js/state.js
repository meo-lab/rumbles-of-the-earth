// ================================================================ permalinks
// Everything needed to recreate a sound lives in the URL hash, e.g.
//   #v=area&c=7.0982,50.7339,12&f=lc&b=esri
//   #v=line&la=102.2,39.8&lb=102.6,39.8&ls=elev&lm=loop&ln=12&ld=3&sp=<sampler settings>&m=keys
// Old links of the form #line still work.

function readState() {
  const h = location.hash.slice(1);
  if (!h) return {};
  if (h === 'line') return { v: 'line' };
  const q = new URLSearchParams(h), st = {};
  for (const [k, v] of q) st[k] = v;
  return st;
}
const nums = s => s ? s.split(',').map(Number).filter(Number.isFinite) : null;

function writeState() {
  const q = new URLSearchParams();
  const tab = window.RUMBLE_TAB || 'area';
  q.set('v', tab);
  const c = map.getCenter();
  q.set('c', `${c.lng.toFixed(4)},${c.lat.toFixed(4)},${map.getZoom().toFixed(2)}`);
  q.set('b', ui('source').value);
  if (tab === 'area') {
    q.set('f', mode);
    if (uiMode === 'keys') q.set('ap', ['base', 'comp', 'alpha'].map(id => ui(id).value).join(',') + ',' + (ui('varloud').checked ? 1 : 0));
  } else if (window.lineGet) {
    const l = window.lineGet();
    if (l.preset !== 'custom' && l.preset !== '') q.set('lp', l.preset);
    if (l.a && l.b) { q.set('la', l.a.map(v => (+v).toFixed(5)).join(',')); q.set('lb', l.b.map(v => (+v).toFixed(5)).join(',')); }
    q.set('ls', l.sig);
    if (uiMode === 'keys') { q.set('lm', l.mode); q.set('ln', l.note); q.set('ld', l.dur); }
  }
  if (uiMode === 'keys') { q.set('sp', window.samplerGet()); q.set('m', 'keys'); }
  if (uiMode === 'beat') q.set('m', 'beat');
  history.replaceState(null, '', '#' + q.toString().replace(/%2C/g, ','));
}
let saveTimer = null, stateReady = false;
window.saveState = (now = false) => {
  if (!stateReady) return;
  clearTimeout(saveTimer);
  if (now) writeState(); else saveTimer = setTimeout(writeState, 300);
};

function applyState(st) {
  if (st.m === 'keys' || st.m === 'studio') setUIMode('keys', false);   // 'studio' = old name of Keys
  else if (st.m === 'beat') setUIMode('beat', false);
  if (st.sp) window.samplerSet(st.sp);
  else if (st.ld) { ui('smp-sec').value = st.ld; ui('smp-sec').dispatchEvent(new Event('input')); }   // older links: Line length
  const c = nums(st.c);
  if (c && c.length === 3) map.jumpTo({ center: [c[0], c[1]], zoom: c[2] });
  if (st.b && SOURCES[st.b]) ui('source').value = st.b;
  const ap = nums(st.ap);
  if (ap && ap.length === 4) {
    ['base', 'comp', 'alpha'].forEach((id, i) => { ui(id).value = ap[i]; const v = ui(id + '_v'); if (v) v.textContent = ap[i]; });
    ui('varloud').checked = !!ap[3];
  }
  if (st.v === 'line') {
    const la = nums(st.la), lb = nums(st.lb);
    window.lineSet({ preset: st.lp ?? (la && lb ? 'custom' : null), a: la, b: lb, sig: st.ls, mode: st.lm, note: st.ln, dur: st.ld });
    setTab('line');
  }
  return st.f && st.f !== 'rgb' && ui('field').querySelector(`option[value="${st.f}"]`) ? st.f : null;
}

(() => {
  const st = readState();
  const field = applyState(st);
  const start = () => {
    if (st.b && st.b !== 'esri') setSource(st.b);
    if (field && window.RUMBLE_TAB !== 'line') setMode(field);
    stateReady = true;
    writeState();
  };
  map.loaded() ? start() : map.once('load', start);
  map.on('moveend', () => window.saveState());
  ui('source').addEventListener('change', () => window.saveState());
  ['base', 'comp', 'alpha', 'varloud'].forEach(id => ui(id).addEventListener('change', () => window.saveState()));
  addEventListener('hashchange', () => { const s = readState(); if ((s.v || 'area') !== window.RUMBLE_TAB) setTab(s.v === 'line' ? 'line' : 'area'); });
})();
