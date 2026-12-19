// ---------------------------------------------------------------- FFT
// in-place iterative radix-2 complex FFT; inverse=true gives unscaled inverse
function fft(re, im, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = 2 * Math.PI / len * (inverse ? 1 : -1);
    const wlr = Math.cos(ang), wli = Math.sin(ang), h = len >> 1;
    for (let i = 0; i < n; i += len) {
      let wr = 1, wi = 0;
      for (let j = 0; j < h; j++) {
        const a = i + j, b = a + h;
        const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
        const t = wr * wlr - wi * wli; wi = wr * wli + wi * wlr; wr = t;
      }
    }
  }
}

// FFT plans (window, radial bins) per grid size
const plans = {};
function plan(N) {
  if (plans[N]) return plans[N];
  const R = N / 2;
  const hann = new Float64Array(N).map((_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1)));
  const radIdx = new Int32Array(N * N), radCount = new Float64Array(R + 1);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const fx = x < R ? x : x - N, fy = y < R ? y : y - N;
    const r = Math.round(Math.hypot(fx, fy));
    radIdx[y * N + x] = r <= R ? r : -1;
    if (r <= R) radCount[r]++;
  }
  return plans[N] = { hann, radIdx, radCount };
}

// A "field" is what we analyze: { N, C, data: Float32Array(N*N*C) pixel-interleaved,
//   valid: Uint8Array(N*N) | null, scale, mpp (ground m per grid px), corners, overlay canvas | null }
// Returns { P (radial, length R+1), P2 (2D), variance, mpp, N, R }
function analyze(f) {
  const { N, C, data, valid, scale } = f, R = N / 2, { hann, radIdx, radCount } = plan(N);
  const P2 = new Float64Array(N * N);
  const re = new Float64Array(N * N), im = new Float64Array(N * N);
  const rowR = new Float64Array(N), rowI = new Float64Array(N);
  let nValid = 0;
  for (let i = 0; i < N * N; i++) if (!valid || valid[i]) nValid++;
  let variance = 0;
  if (nValid < 16) return { P: new Float64Array(R + 1).fill(1e-30), P2, variance: 0, mpp: f.mpp, N, R };
  for (let c = 0; c < C; c++) {
    let mean = 0;
    for (let i = 0; i < N * N; i++) if (!valid || valid[i]) mean += data[i * C + c];
    mean /= nValid;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const v = (!valid || valid[i]) ? (data[i * C + c] - mean) * scale : 0;   // gaps → mean
      variance += v * v;
      re[i] = v * hann[x] * hann[y]; im[i] = 0;
    }
    for (let y = 0; y < N; y++) {                       // rows
      const o = y * N;
      for (let x = 0; x < N; x++) { rowR[x] = re[o + x]; rowI[x] = im[o + x]; }
      fft(rowR, rowI);
      for (let x = 0; x < N; x++) { re[o + x] = rowR[x]; im[o + x] = rowI[x]; }
    }
    for (let x = 0; x < N; x++) {                       // cols
      for (let y = 0; y < N; y++) { rowR[y] = re[y * N + x]; rowI[y] = im[y * N + x]; }
      fft(rowR, rowI);
      for (let y = 0; y < N; y++) { const i = y * N + x; P2[i] += rowR[y] * rowR[y] + rowI[y] * rowI[y]; }
    }
  }
  variance /= C * nValid;
  const P = new Float64Array(R + 1);
  for (let i = 0; i < N * N; i++) { const r = radIdx[i]; if (r >= 0) P[r] += P2[i]; }
  for (let r = 0; r <= R; r++) P[r] /= radCount[r];
  return { P, P2, variance, mpp: f.mpp, N, R };
}

// ---------------------------------------------------------------- geometry of the analysis square
const R_EARTH = 6378137, HALF = Math.PI * R_EARTH;
const toMerc = (lng, lat) => [lng * HALF / 180, Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * R_EARTH];
const fromMerc = (x, y) => [x / HALF * 180, (2 * Math.atan(Math.exp(y / R_EARTH)) - Math.PI / 2) * 180 / Math.PI];
const clampM = v => Math.max(-HALF, Math.min(HALF, v));
function roi() {
  const el = map.getContainer(), W = el.clientWidth, H = el.clientHeight, S = Math.min(W, H) * 0.9;
  const tl = map.unproject([(W - S) / 2, (H - S) / 2]), br = map.unproject([(W + S) / 2, (H + S) / 2]);
  let [x0, y1] = toMerc(tl.lng, tl.lat), [x1, y0] = toMerc(br.lng, br.lat);
  [x0, x1, y0, y1] = [x0, x1, y0, y1].map(clampM);
  const [, latC] = fromMerc(0, (y0 + y1) / 2);
  const widthM = (x1 - x0) * Math.cos(latC * Math.PI / 180);       // ground metres
  const [w, n] = fromMerc(x0, y1), [e, s] = fromMerc(x1, y0);
  return { W, H, S, x0, y0, x1, y1, widthM, corners: [[w, n], [e, n], [e, s], [w, s]] };
}
// lon/lat of grid-cell centres (row 0 = north)
function gridLonLat(g, N) {
  const lon = new Float64Array(N * N), lat = new Float64Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const [a, b] = fromMerc(g.x0 + (i + 0.5) / N * (g.x1 - g.x0), g.y1 - (j + 0.5) / N * (g.y1 - g.y0));
    lon[j * N + i] = a; lat[j * N + i] = b;
  }
  return { lon, lat };
}

function loadImg(url) {
  return new Promise((res, rej) => {
    const im = new Image(); im.crossOrigin = 'anonymous';
    im.onload = () => res(im); im.onerror = () => rej(new Error('image request failed'));
    im.src = url;
  });
}
function imgPixels(im, N) {
  const c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(im, 0, 0, N, N);
  return x.getImageData(0, 0, N, N).data;
}
function newCanvas(N) { const c = document.createElement('canvas'); c.width = c.height = N; return c; }
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

