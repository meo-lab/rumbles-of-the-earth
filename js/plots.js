// ---------------------------------------------------------------- plots
function fmtLen(m) {
  if (m >= 999.5) return (m / 1000 >= 99.5 ? (m / 1000).toFixed(0) : (m / 1000).toPrecision(2)) + ' km';
  return (m >= 10 ? m.toFixed(0) : m.toPrecision(2)) + ' m';
}
function fmtHz(f) { return f >= 1000 ? (f / 1000).toPrecision(2) + 'k' : f.toFixed(0); }

// Tuned pad as a filter on the spatial spectrum: amplitude weight (0…1) of spatial frequency k (cycles/m), exactly as in
// areaPeriod (js/audio.js): a Gaussian band of ±padCents() around every harmonic of the root note, audio band 25 Hz–14 kHz.
// Returns null when Harmonics is not active (Full spectrum, or the Line tab). Internal value: 'pad'.
function padFilter() {
  if (window.RUMBLE_TAB === 'line' || document.querySelector('#smp-type button.on')?.dataset.v !== 'pad') return null;
  const f0 = midiHz(+ui('smp-root').value), cents = padCents(), s = +ui('comp').value;
  // minSigmaR > 0 widens bands that are narrower than a display cell (in radial bins at radius r), so they stay visible
  return (k, r = 0, minSigmaR = 0) => {
    const f = audioOfK(k); if (f < 25 || f > 14000) return 0;
    const h = Math.max(1, Math.round(f / f0)), d = f - h * f0, bw = centsHz(h * f0, cents);
    if (!minSigmaR) return Math.exp(-0.5 * (d / bw) ** 2);
    const toR = r / (s * f);                                       // dr/df, since r ∝ f^(1/s)
    return Math.exp(-0.5 * (d * toR / Math.max(bw * toR, minSigmaR)) ** 2);
  };
}

// The filter's amplitude weight for every cell of an N×N spectrum (unshifted FFT layout), display width ≥ ½ bin.
// Cached on its parameters: the 2D spectrum and the map overlay (js/padmap.js) share one computation per change.
let padWCache = { key: null, W: null };
function padWeights(N, mpp) {
  const pf = padFilter(); if (!pf) return null;
  const key = [N, mpp, ui('smp-root').value, padCents(), ui('comp').value, ui('base').value].join('|');
  if (padWCache.key === key) return padWCache.W;
  const R = N / 2, W = new Float64Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const fy = y <= R ? y : y - N, fx = x <= R ? x : x - N, r = Math.hypot(fx, fy);
    W[y * N + x] = r < 1 ? 0 : pf(r / (N * mpp), r, 0.5);
  }
  padWCache = { key, W }; return W;
}
// redraw both spectra at most once per frame (for sliders that fire many events)
let spectraQueued = false;
function redrawSpectraSoon() { if (spectraQueued || !last) return; spectraQueued = true; requestAnimationFrame(() => { spectraQueued = false; if (last) { drawPSD(last); drawPSD2D(last); } }); }

// fixed global axes so you can see the spectrum move with zoom
const KMIN = 3e-8, KMAX = 3;
function drawPSD(res) {
  const cv = ui('psd'), g = cv.getContext('2d'), W = cv.width, H = cv.height;
  const ml = 46, mr = 10, mt = 30, mb = 34;
  g.clearRect(0, 0, W, H);
  g.font = '18px system-ui'; g.fillStyle = '#8a929c'; g.strokeStyle = '#2a313a'; g.lineWidth = 1;
  const lx = k => ml + (Math.log10(k) - Math.log10(KMIN)) / (Math.log10(KMAX) - Math.log10(KMIN)) * (W - ml - mr);
  const { P, mpp, N, R } = res;
  const pts = [];
  for (let r = 1; r <= R; r++) pts.push([r / (N * mpp), P[r]]);
  // y range: fixed decades below a normalized max
  const lp = pts.map(p => Math.log10(p[1] + 1e-30));
  const ymax = Math.max(...lp), ymin = ymax - 7;
  const ly = v => mt + (ymax - v) / (ymax - ymin) * (H - mt - mb);
  // grid + bottom axis (wavelength), top axis (audio Hz)
  g.textAlign = 'center';
  for (let e = -7; e <= 0; e++) {
    const k = Math.pow(10, e), x = lx(k);
    g.beginPath(); g.moveTo(x, mt); g.lineTo(x, H - mb); g.stroke();
    g.fillText(fmtLen(1 / k), x, H - 10);
    g.fillText(fmtHz(audioOfK(k)), x, 20);
  }
  g.textAlign = 'left';
  g.fillText('Hz', 4, 20); g.fillText('λ', 4, H - 10);
  // visible band
  g.fillStyle = 'rgba(240,167,66,0.07)';
  g.fillRect(lx(pts[0][0]), mt, lx(pts[pts.length - 1][0]) - lx(pts[0][0]), H - mt - mb);
  // white-noise / k^-2 reference
  g.strokeStyle = '#3d4652'; g.setLineDash([6, 6]);
  g.beginPath();
  const kr = pts[0][0];
  for (const [k] of [pts[0], pts[pts.length - 1]]) {
    const v = lp[0] - 2 * Math.log10(k / kr);
    k === kr ? g.moveTo(lx(k), ly(v)) : g.lineTo(lx(k), ly(v));
  }
  g.stroke(); g.setLineDash([]);
  g.fillStyle = '#5a6470'; g.fillText('k⁻²', lx(pts[pts.length - 1][0]) + 4, ly(lp[0] - 2 * Math.log10(pts[pts.length - 1][0] / kr)));
  // curve: the measured spectrum, or with the Tuned pad the filtered spectrum that is actually heard
  const pf = padFilter();
  g.strokeStyle = pf ? '#5a6470' : '#f0a742'; g.lineWidth = pf ? 1.5 : 2.5; g.beginPath();
  pts.forEach(([k], i) => { const x = lx(k), y = ly(lp[i]); i ? g.lineTo(x, y) : g.moveTo(x, y); });
  g.stroke();
  if (pf) {
    // fine grid in log k (bands can be far narrower than one radial bin); P interpolated in log r
    const k0 = pts[0][0], k1 = pts[pts.length - 1][0], M = 2400, base = H - mb;
    const lpAt = r => { const r0 = Math.max(1, Math.min(R - 1, Math.floor(r))), t = Math.min(1, Math.max(0, r - r0)); return lp[r0 - 1] * (1 - t) + lp[r0] * t; };
    g.beginPath(); g.moveTo(lx(k0), base);
    for (let i = 0; i <= M; i++) {
      const k = k0 * Math.pow(k1 / k0, i / M), w = pf(k), v = lpAt(k * N * mpp) + 2 * Math.log10(w + 1e-12);   // power × weight²
      g.lineTo(lx(k), Math.min(base, ly(v)));
    }
    g.lineTo(lx(k1), base); g.closePath();
    g.fillStyle = 'rgba(240,167,66,.35)'; g.fill(); g.strokeStyle = '#f0a742'; g.lineWidth = 1.5; g.stroke();
    g.fillStyle = '#8a929c'; g.font = '15px system-ui'; g.fillText('grey: measured · orange: harmonics only (what you hear)', ml + 6, mt + 16);
  }
}

function drawPSD2D(res) {
  const cv = ui('psd2d'), g = cv.getContext('2d'), { N, R, P2 } = res;
  const tmp = newCanvas(N), tg = tmp.getContext('2d'), img = tg.createImageData(N, N);
  let mx = -Infinity, mn = Infinity;
  const L2 = new Float64Array(N * N);
  for (let i = 0; i < N * N; i++) { L2[i] = Math.log10(P2[i] + 1e-12); if (i) { mx = Math.max(mx, L2[i]); } }
  mn = mx - 6;
  // Tuned pad: multiply by the filter's power weight per pixel (radius = |k|); same colour scale, so suppressed parts go dark
  const PW = padWeights(N, res.mpp);
  if (PW) for (let i = 0; i < N * N; i++) L2[i] += 2 * Math.log10(PW[i] + 1e-12);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const sx = (x + R) % N, sy = (y + R) % N;     // fftshift
    const t = Math.max(0, Math.min(1, (L2[sy * N + sx] - mn) / (mx - mn)));
    const o = (y * N + x) * 4;
    img.data[o] = 255 * Math.pow(t, 0.8); img.data[o + 1] = 167 * Math.pow(t, 1.6); img.data[o + 2] = 66 * Math.pow(t, 3);
    img.data[o + 3] = 255;
  }
  tg.putImageData(img, 0, 0);
  g.imageSmoothingEnabled = false;
  g.drawImage(tmp, 0, 0, cv.width, cv.height);
}

function drawStats(res) {
  const { P, mpp, variance, N, R } = res;
  // spectral slope β: least squares of log P vs log r over r = 2..R
  let sx = 0, sy = 0, sxx = 0, sxy = 0, n = 0, num = 0, den = 0;
  for (let r = 2; r <= R; r++) {
    const x = Math.log(r), y = Math.log(P[r] + 1e-30);
    sx += x; sy += y; sxx += x * x; sxy += x * y; n++;
  }
  const beta = -(n * sxy - sx * sy) / (n * sxx - sx * sx);
  // spectral centroid (power-weighted in log k), mapped to audio
  for (let r = 1; r <= R; r++) { const w = P[r] * r * r; num += w * Math.log(r); den += w; }
  const rc = Math.exp(num / den), kc = rc / (N * mpp);
  const z = map.getZoom();
  ui('stats').innerHTML = `
    <span>zoom</span><b>${z.toFixed(2)}</b>
    <span>view width</span><b>${fmtLen(N * mpp)}</b>
    <span>pixel</span><b>${fmtLen(mpp)}</b>
    <span>slope β</span><b>${beta.toFixed(2)}</b>
    <span>std</span><b>${Math.sqrt(variance).toFixed(3)}</b>
    <span>band</span><b>${fmtHz(audioOfK(1 / (N * mpp)))}–${fmtHz(audioOfK(R / (N * mpp)))} Hz</b>
    <span>centroid</span><b>${fmtLen(1 / kc)}</b>
    <span>≙</span><b>${fmtHz(audioOfK(kc))} Hz</b>`;
}

