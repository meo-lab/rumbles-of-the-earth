// ================================================================ Explore / Studio modes, plain-language layer
// Explore (default) is for everyone: big play button, places and the power spectrum. Studio replaces the play button
// with the keyboard and reveals the analysis and sound-design controls (elements with class "keys"); Studio is the beat grid (js/beat.js, class "beat").

const UIMODE_KEY = 'rumbles-ui-mode';
let uiMode = 'explore';
function setUIMode(m, save = true) {
  if (m === 'studio') m = 'keys';                                   // old name of Keys (saved choices, links)
  uiMode = ['keys', 'beat'].includes(m) ? m : 'explore';
  for (const k of ['explore', 'keys', 'beat']) document.body.classList.toggle(k + '-mode', uiMode === k);
  for (const b of ui('modes').children) b.classList.toggle('on', b.dataset.mode === uiMode);
  // Studio hides the Listen buttons (the keyboard takes their place), so stop anything they started
  if (uiMode !== 'explore') { Engine.claim('mode-switch', null); Engine.release('mode-switch'); }
  if (save) { try { localStorage.setItem(UIMODE_KEY, uiMode); } catch (e) {} }
  // one volume slider and one power spectrum, placed where each mode needs them (no duplicates)
  ui(uiMode === 'keys' ? 'vol-keys' : 'vol-explore').appendChild(ui('volrow'));
  ui(uiMode === 'keys' ? 'psd-keys' : 'psd-explore').appendChild(ui('psdblock'));
  ui(uiMode === 'keys' ? 'lnmode-keys' : 'lnmode-explore').appendChild(ui('ln-mode'));
  // canvases inside previously hidden sections need a redraw at their real size
  if (last) { drawPSD(last); drawPSD2D(last); drawFingerprint(last); }
  if (window.RUMBLE_TAB === 'line') dispatchEvent(new Event('resize'));
  window.saveState?.();
}
ui('modes').onclick = e => { const b = e.target.closest('button'); if (b) setUIMode(b.dataset.mode); };
try { setUIMode(localStorage.getItem(UIMODE_KEY) || 'explore', false); } catch (e) { setUIMode('explore', false); }

// ---------------------------------------------------------------- field chips (friendly names for the Analyze menu)
ui('fieldchips').onclick = e => {
  const b = e.target.closest('button');
  if (b && b.dataset.f !== mode) setMode(b.dataset.f);
};
window.onFieldMode = m => {
  for (const b of ui('fieldchips').children) b.classList.toggle('on', b.dataset.f === m);
  ui('explain').innerHTML = m === 'aef'
    ? 'AlphaEarth is an AI that summarises every 10 m of the Earth in 64 numbers. Press <b>Load</b> to fetch them for this view.'
    : '';
  if (m !== 'rgb') clearFingerprint();
  window.saveState?.();
};

// ---------------------------------------------------------------- one-sentence explanation
const FIELD_NAMES = {
  rgb: 'The satellite image', lc: 'The land-cover map', lst: 'The temperature map',
  aef: "AlphaEarth's AI view", satclip: "SatCLIP's AI view",
};
function spectralSlope(res) {
  const { P, R } = res;
  let sx = 0, sy = 0, sxx = 0, sxy = 0, n = 0;
  for (let r = 2; r <= R; r++) { const x = Math.log(r), y = Math.log(P[r] + 1e-30); sx += x; sy += y; sxx += x * x; sxy += x * y; n++; }
  return -(n * sxy - sx * sy) / (n * sxx - sx * sx);
}
function explainArea(res) {
  const name = FIELD_NAMES[mode] || 'This view';
  const beta = spectralSlope(res), loud = loudnessOf(res);
  const lo = audioOfK(1 / (res.N * res.mpp)), hi = audioOfK(res.R / (res.N * res.mpp));
  const range = hi < 250 ? 'low' : lo > 500 ? 'high' : 'middle';
  let what;
  if (mode === 'satclip' && beta > 4) what = 'is almost flat at this scale: SatCLIP only knows patterns larger than about 1000 km, so it goes <b>quiet</b>. Zoom out to hear it';
  else if (!isFinite(beta) || loud < 0.3) what = 'is very uniform here, so you hear a <b>soft, quiet hum</b>';
  else if (beta > 2.6) what = 'shows only large, smooth shapes here, so you hear a <b>deep, dark rumble</b>';
  else if (beta > 1.9) what = 'is dominated by large shapes here, so you hear a <b>deep rumble</b>';
  else if (beta > 1.55) what = 'mixes large and small shapes here, so you hear a <b>rushing sound</b>';
  else what = 'is full of fine detail here, so you hear a <b>bright hiss</b>';
  if (loud >= 0.3 && loud < 0.5 && !(mode === 'satclip' && beta > 4)) what += ', and a quiet one, because little changes';
  return `${name} ${what}. <span class="more">Pitch range right now: ${range}. </span>Zoom out to go deeper, zoom in to go higher.`;
}

// ---------------------------------------------------------------- sound fingerprint: what you hear, as bars
function clearFingerprint() { const cv = ui('fp'); if (!cv) return; cv.getContext('2d').clearRect(0, 0, cv.width, cv.height); }
function drawFingerprint(res) {
  const cv = ui('fp'); if (!cv || !cv.offsetParent) return;           // replaced by the power spectrum; kept for reuse
  const g = cv.getContext('2d'), W = cv.width, H = cv.height;                      // hidden (Studio mode)
  g.clearRect(0, 0, W, H);
  const { P, R } = res, alpha = +ui('alpha').value, bars = 28, gap = 4, bw = (W - gap * (bars - 1)) / bars;
  const vals = [];
  for (let i = 0; i < bars; i++) {
    const r0 = Math.exp(i / bars * Math.log(R)), r1 = Math.exp((i + 1) / bars * Math.log(R));
    let s = 0, n = 0;
    for (let r = Math.max(1, Math.floor(r0)); r <= Math.min(R, Math.ceil(r1)); r++) { s += P[r] * Math.pow(r, alpha); n++; }
    vals.push(Math.log10(s / Math.max(1, n) + 1e-30));
  }
  const top = Math.max(...vals), loud = Math.min(1, loudnessOf(res));
  vals.forEach((v, i) => {
    const h = Math.max(2, Math.max(0, 1 - (top - v) / 3) * (H - 6) * (0.25 + 0.75 * loud));
    const t = i / (bars - 1);
    g.fillStyle = `hsl(${28 + 22 * t}, ${85 - 10 * t}%, ${45 + 20 * t}%)`;
    g.fillRect(i * (bw + gap), H - h, bw, h);
  });
}
window.onAreaResult = res => {
  ui('explain').innerHTML = explainArea(res);
  drawFingerprint(res);
};

// ---------------------------------------------------------------- share
function toast(msg) {
  const t = ui('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => t.classList.remove('show'), 2200);
}
async function shareLink() {
  window.saveState?.(true);
  const url = location.href;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: 'Rumbles of the Earth', text: 'Listen to this place on Earth', url }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(url); toast('Link copied – it opens exactly this place and sound'); }
  catch (e) { prompt('Copy this link:', url); }
}
document.querySelectorAll('.sharebtn').forEach(b => b.onclick = shareLink);

// ---------------------------------------------------------------- phones
const COARSE = matchMedia('(pointer: coarse)').matches;
if (COARSE) {
  // Studio sections start collapsed on phones, and AlphaEarth loads fewer bands (~3 MB instead of ~6 MB)
  document.querySelectorAll('details.keys').forEach(d => d.open = false);
  ui('aefbands').value = '4';
}
// MapLibre opens the compact attribution on load; on small screens it covers the map, so fold it
function foldAttribution() {
  if (innerWidth > 800) return;
  const a = document.querySelector('.maplibregl-ctrl-attrib');
  if (a) a.classList.remove('maplibregl-compact-show');
}
map.on('load', () => setTimeout(foldAttribution, 50));
ui('source').addEventListener('change', () => setTimeout(foldAttribution, 300));
