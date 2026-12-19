// ================================================================ Harmonics on the map
// Studio, Area tab, sound type "Harmonics": the analysed field (satellite image, land cover, temperature, AlphaEarth,
// SatCLIP) is filtered in 2D Fourier space with exactly the bands shown in the 2D spectrum (padFilter, display width ≥ ½ bin),
// transformed back, and drawn over the square on the map: what the landscape looks like when only the harmonics remain.
// Drawn on its own canvas above the map (not a map layer), so the live satellite capture never sees its own output.

const pmCanvas = document.createElement('canvas');
pmCanvas.id = 'padmap'; pmCanvas.hidden = true;
ui('mapwrap').appendChild(pmCanvas);
let pmCorners = null, pmQueued = false;

function pmPlace() {
  if (pmCanvas.hidden || !pmCorners) return;
  const a = map.project(pmCorners[0]), b = map.project(pmCorners[2]);         // top-left, bottom-right
  Object.assign(pmCanvas.style, { left: a.x + 'px', top: a.y + 'px', width: (b.x - a.x) + 'px', height: (b.y - a.y) + 'px' });
}
map.on('move', pmPlace);

const pmActive = () => uiMode === 'keys' && window.RUMBLE_TAB !== 'line' && ui('pm-show').checked && field && padFilter();

// filtered field: per channel mean removal → 2D FFT → × weight(|k|) → inverse FFT → + mean
function pmReconstruct(f) {
  const { N, C, data, valid } = f, NN = N * N;
  const W = padWeights(N, f.mpp);                                        // shared with the 2D spectrum (js/plots.js)
  const out = new Float32Array(NN * C), re = new Float64Array(NN), im = new Float64Array(NN);
  const rr = new Float64Array(N), ri = new Float64Array(N);
  const fft2 = inv => {
    for (let y = 0; y < N; y++) { const o = y * N; for (let x = 0; x < N; x++) { rr[x] = re[o + x]; ri[x] = im[o + x]; } fft(rr, ri, inv); for (let x = 0; x < N; x++) { re[o + x] = rr[x]; im[o + x] = ri[x]; } }
    for (let x = 0; x < N; x++) { for (let y = 0; y < N; y++) { rr[y] = re[y * N + x]; ri[y] = im[y * N + x]; } fft(rr, ri, inv); for (let y = 0; y < N; y++) { re[y * N + x] = rr[y]; im[y * N + x] = ri[y]; } }
  };
  for (let c = 0; c < C; c++) {
    let mean = 0, n = 0;
    for (let i = 0; i < NN; i++) if (!valid || valid[i]) { mean += data[i * C + c]; n++; }
    mean /= n || 1;
    for (let i = 0; i < NN; i++) { re[i] = (!valid || valid[i]) ? data[i * C + c] - mean : 0; im[i] = 0; }
    fft2(false);
    for (let i = 0; i < NN; i++) { re[i] *= W[i]; im[i] *= W[i]; }
    fft2(true);                                                            // unscaled inverse
    for (let i = 0; i < NN; i++) out[i * C + c] = re[i] / NN + mean;
  }
  return out;
}

// colour the filtered field like the original view; deviations are contrast-stretched (±2.5 σ), since only a small
// part of the variance survives the filter
function pmColour(f, X) {
  const { N, C } = f, NN = N * N, img = new ImageData(N, N), d = img.data;
  const stretch = c => { let m = 0, s = 0; for (let i = 0; i < NN; i++) m += X[i * C + c]; m /= NN;
    for (let i = 0; i < NN; i++) s += (X[i * C + c] - m) ** 2; return [m, Math.sqrt(s / NN) || 1]; };
  if (mode === 'rgb') {                                                   // satellite image: RGB around its mean colour
    const st = [0, 1, 2].map(stretch);
    for (let i = 0; i < NN; i++) for (let c = 0; c < 3; c++) { const [m, s] = st[c]; d[i * 4 + c] = Math.max(0, Math.min(255, 128 + (X[i * 3 + c] - m) / (2.5 * s) * 127)); }
  } else if (mode === 'lc') {                                             // land cover: mix of class colours, weighted by class share
    const cols = LC.map(([, , h]) => hex(h));
    for (let i = 0; i < NN; i++) { let r = 0, g = 0, b = 0, w = 0;
      for (let c = 0; c < C; c++) { const v = Math.max(0, X[i * C + c]); r += v * cols[c][0]; g += v * cols[c][1]; b += v * cols[c][2]; w += v; }
      w = w || 1; d[i * 4] = r / w; d[i * 4 + 1] = g / w; d[i * 4 + 2] = b / w; }
  } else if (C === 1) {                                                   // temperature: cold blue ↔ warm red
    const [m, s] = stretch(0);
    for (let i = 0; i < NN; i++) { const t = Math.max(0, Math.min(1, 0.5 + (X[i] - m) / (5 * s)));
      d[i * 4] = 255 * t; d[i * 4 + 1] = 80 + 60 * (1 - Math.abs(t - 0.5) * 2); d[i * 4 + 2] = 255 * (1 - t); }
  } else {                                                                // embeddings: first 3 principal components → RGB
    const cv = pcaOverlay(X, f.valid || new Uint8Array(NN).fill(1), N, C);
    return cv ? cv.getContext('2d').getImageData(0, 0, N, N) : img;
  }
  for (let i = 0; i < NN; i++) d[i * 4 + 3] = (!f.valid || f.valid[i]) ? 255 : 0;
  return img;
}

function pmRender() {
  pmQueued = false;
  const pf = pmActive();
  if (!pf) { pmCanvas.hidden = true; return; }
  const f = field, X = pmReconstruct(f), img = pmColour(f, X);
  pmCanvas.width = f.N; pmCanvas.height = f.N;
  pmCanvas.getContext('2d').putImageData(img, 0, 0);
  pmCorners = f.corners; pmCanvas.hidden = false; pmPlace();
}
function pmSchedule() { if (!pmQueued) { pmQueued = true; requestAnimationFrame(pmRender); } }

// redraw whenever the 2D spectrum is redrawn (new view, width, root, sound type, mapping sliders, mode switch)
const _drawPSD2D = drawPSD2D;
drawPSD2D = res => { _drawPSD2D(res); pmSchedule(); };
ui('pm-show').addEventListener('change', pmSchedule);
ui('tabs').addEventListener('click', () => setTimeout(pmSchedule, 0));
ui('modes').addEventListener('click', () => setTimeout(pmSchedule, 0));
