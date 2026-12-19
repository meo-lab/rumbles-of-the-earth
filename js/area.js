// ---------------------------------------------------------------- loop
function positionROI() {
  const el = map.getContainer(), W = el.clientWidth, H = el.clientHeight, S = Math.min(W, H) * 0.9;
  Object.assign(ui('roi').style, { left: (W - S) / 2 + 'px', top: (H - S) / 2 + 'px', width: S + 'px', height: S + 'px' });
}
window.addEventListener('resize', positionROI); positionROI();

// ---------------------------------------------------------------- field selection + overlay
let mode = 'rgb', field = null, fieldSeq = 0, aefStale = false;
const LIVE = { lc: fieldLC, lst: fieldLST, satclip: fieldSatCLIP };
const ATTR = {
  lc: 'Land cover: Esri | Impact Observatory | Microsoft, Sentinel-2 10 m Land Use/Land Cover 2024.',
  lst: 'Temperature: NASA GIBS, MODIS Terra monthly daytime land surface temperature, averaged over 2024 (≈5.6 km).',
  satclip: 'SatCLIP location encoder (Klemmer et al. 2023, Microsoft, <a href="data/satclip/LICENSE.txt" target="_blank" style="color:inherit">MIT licence</a>), ResNet50-L40 weights, evaluated in your browser.',
  aef: 'The AlphaEarth Foundations Satellite Embedding dataset is produced by Google and Google DeepMind (CC-BY 4.0), via Source Cooperative.',
};
function setStatus(msg, err = false) { ui('fstatus').textContent = msg; ui('fstatus').classList.toggle('err', err); }

function showOverlay(f) {
  const vis = f && f.overlay ? 'visible' : 'none';
  if (vis === 'visible') {
    // upscale without smoothing so classes stay crisp ('raster-resampling: nearest' renders black on some GPUs)
    const big = newCanvas(Math.min(1024, f.overlay.width * 4)), bx = big.getContext('2d');
    bx.imageSmoothingEnabled = false; bx.drawImage(f.overlay, 0, 0, big.width, big.height);
    const url = big.toDataURL();
    if (!map.getSource('field')) {
      map.addSource('field', { type: 'image', url, coordinates: f.corners });
      map.addLayer({ id: 'field', type: 'raster', source: 'field',
                     paint: { 'raster-opacity': +ui('opacity').value, 'raster-fade-duration': 0 } });
    } else map.getSource('field').updateImage({ url, coordinates: f.corners });
  }
  if (map.getLayer('field')) map.setLayoutProperty('field', 'visibility', vis);
}

function legendFor(m) {
  if (m === 'lc') return LC.map(([, n, c]) => `<span><i style="background:${c}"></i>${n}</span>`).join('');
  if (m === 'lst') return `<div class="bar" style="background:linear-gradient(90deg,#c900ff,#0028ff,#00d0ff,#00ff40,#ffff00,#ff8000,#ff0100)"></div>
    <div class="ends"><span>colder</span><span>colours stretched to the range in view</span><span>warmer</span></div>`;
  if (m === 'satclip') return '<span>An implicit neural representation: lat/lon → spherical harmonics (L=40) → SIREN → 256-d. Band-limited by design, so zoomed in it goes quiet. Overlay: first 3 principal components → RGB.</span>';
  if (m === 'aef') return '<span>Overlay: first 3 principal components of the loaded bands → RGB. The COGs store each band as separate tiles, so fewer bands = faster.</span>';
  return '';
}

function setMode(m) {
  mode = m; ui('field').value = m;
  if (window.onFieldMode) window.onFieldMode(m); field = null; fieldSeq++; aefStale = false;
  ui('aefrow').hidden = m !== 'aef';
  ui('opacityrow').hidden = m === 'rgb';
  ui('legend').innerHTML = legendFor(m) + (ATTR[m] ? `<span style="width:100%;opacity:.75">${ATTR[m]}</span>` : '');
  showOverlay(null);
  setStatus(m === 'aef' ? 'Pan/zoom to a place (≤ ~250 km wide), then press Load. Reads ~1–10 MB of COG tiles directly in the browser.' : '');
  refresh('mode');
}
ui('field').onchange = e => setMode(e.target.value);
ui('opacity_v').textContent = ui('opacity').value;
ui('opacity').addEventListener('input', () => { ui('opacity_v').textContent = ui('opacity').value; if (map.getLayer('field')) map.setPaintProperty('field', 'raster-opacity', +ui('opacity').value); });

async function refresh(trigger) {
  if (!map.getLayer('base')) return;
  if (mode === 'rgb') { if (trigger !== 'moveend') { field = fieldRGB(); compute(); } return; }
  if (LIVE[mode]) {
    if (trigger === 'move' || trigger === 'idle') return;
    const seq = ++fieldSeq;
    setStatus('loading…');
    try {
      const f = await LIVE[mode](roi());
      if (seq !== fieldSeq) return;              // a newer request superseded this one
      field = f; showOverlay(f); compute();
      setStatus(f.info || '');
    } catch (e) { if (seq === fieldSeq) setStatus(e.message, true); }
    return;
  }
  if (mode === 'aef' && trigger === 'moveend') {
    // the new view from AlphaEarth tiles already in memory (zooming into a loaded area needs no new download)
    const seq = ++fieldSeq;
    let f = null; try { f = await fieldAEF(roi(), () => {}, true); } catch (e) { f = null; }
    if (seq !== fieldSeq) return;
    if (f) { field = f; aefStale = !!f.coarse; showOverlay(f); compute();
      setStatus(f.coarse ? `From loaded data (${f.info}). Press Load for full detail of this view.` : `From loaded data: ${f.info}.`); }
    else if (field && !aefStale) { aefStale = true; setStatus('This view is outside the loaded area. The sound still comes from there; press Load to fetch this view.'); }
  }
}
ui('loadaef').onclick = async () => {
  const seq = ++fieldSeq, btn = ui('loadaef');
  btn.disabled = true;
  try {
    const t0 = performance.now();
    const f = await fieldAEF(roi(), msg => { if (seq === fieldSeq) setStatus(msg); });
    if (seq !== fieldSeq) return;
    field = f; aefStale = false; showOverlay(f); compute();
    setStatus(`AlphaEarth loaded: ${f.info}, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  } catch (e) { if (seq === fieldSeq) setStatus(e.message, true); console.error(e); }
  btn.disabled = false;
};

function compute() {
  if (!field) return;
  const res = analyze(field);
  last = res;
  drawPSD(res); drawPSD2D(res); drawStats(res);
  updateSound(res);
  if (window.onAreaResult) window.onAreaResult(res);
}

let pending = false, lastRun = 0;
function run() { pending = false; if (window.RUMBLE_TAB === 'line') return; lastRun = performance.now(); refresh('move'); }
function schedule(delay = 0) {
  if (pending) return;
  pending = true;
  setTimeout(() => requestAnimationFrame(run), Math.max(delay, 250 - (performance.now() - lastRun)));
}
let moveEndTimer = null;
map.on('move', () => { if (mode === 'rgb') schedule(0); });
map.on('idle', () => { if (mode === 'rgb') schedule(0); });
map.on('moveend', () => { clearTimeout(moveEndTimer); moveEndTimer = setTimeout(() => window.RUMBLE_TAB !== 'line' && refresh('moveend'), 400); });
for (const id of ['base', 'comp', 'alpha', 'vol', 'varloud']) {
  const el = ui(id), v = ui(id + '_v');
  const show = () => { if (v) v.textContent = el.value; };
  show();
  el.addEventListener('input', () => {
    show();
    if (id === 'vol') Engine.setVolume(+el.value);
    else if (field) compute();
  });
}
