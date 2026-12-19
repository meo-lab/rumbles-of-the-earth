// ---------------------------------------------------------------- field: basemap pixels
const grab = newCanvas(256);
const gctx = grab.getContext('2d', { willReadFrequently: true });
function fieldRGB() {
  const N = 256, g = roi(), mc = map.getCanvas(), dpr = mc.width / g.W;
  gctx.drawImage(mc, (g.W - g.S) / 2 * dpr, (g.H - g.S) / 2 * dpr, g.S * dpr, g.S * dpr, 0, 0, N, N);
  const px = gctx.getImageData(0, 0, N, N).data, data = new Float32Array(N * N * 3);
  for (let i = 0; i < N * N; i++) for (let c = 0; c < 3; c++) data[i * 3 + c] = px[i * 4 + c];
  return { N, C: 3, data, valid: null, scale: 1 / 255, mpp: g.widthM / N, corners: g.corners, overlay: null };
}

// ---------------------------------------------------------------- field: land cover (Esri / Impact Observatory, 10 m)
const LC_URL = 'https://ic.imagery1.arcgis.com/arcgis/rest/services/Sentinel2_10m_LandCover/ImageServer/exportImage';
const LC = [[1, 'Water', '#419bdf'], [2, 'Trees', '#397d49'], [4, 'Flooded veg.', '#7a87c6'], [5, 'Crops', '#e49635'],
            [7, 'Built area', '#c4281b'], [8, 'Bare ground', '#a59b8f'], [9, 'Snow/ice', '#a8ebff'], [11, 'Rangeland', '#e3e2c3']];
async function fieldLC(g) {
  const N = 256;
  const url = `${LC_URL}?bbox=${g.x0},${g.y0},${g.x1},${g.y1}&bboxSR=3857&imageSR=3857&size=${N},${N}` +
    `&format=png&pixelType=U8&interpolation=RSP_NearestNeighbor&time=1704067200000,1735689599000` +
    `&renderingRule=${encodeURIComponent('{"rasterFunction":"None"}')}&f=image`;
  const px = imgPixels(await loadImg(url), N);
  const C = LC.length, data = new Float32Array(N * N * C), valid = new Uint8Array(N * N);
  const cv = newCanvas(N), cx = cv.getContext('2d'), img = cx.createImageData(N, N);
  const idx = {}; LC.forEach(([v], k) => idx[v] = k);
  const cols = LC.map(l => hex(l[2]));
  for (let i = 0; i < N * N; i++) {
    const k = idx[px[i * 4]];
    if (k === undefined) continue;            // no data / clouds
    valid[i] = 1; data[i * C + k] = 1;
    img.data.set([...cols[k], 255], i * 4);
  }
  cx.putImageData(img, 0, 0);
  return { N, C, data, valid, scale: 1, mpp: g.widthM / N, corners: g.corners, overlay: cv };
}

// ---------------------------------------------------------------- field: mean land surface temperature (NASA GIBS WMS)
const GIBS_WMS = 'https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi';
const LST_LAYER = 'MODIS_Terra_L3_Land_Surface_Temp_Monthly_Day';
let lstLUT = null;   // { byRGB: Map(rgb → K), sorted: [[K, r, g, b]] }
async function lstColormap() {
  if (lstLUT) return lstLUT;
  const xml = await (await fetch('https://gibs.earthdata.nasa.gov/colormaps/v1.3/MODIS_Land_Surface_Temp.xml')).text();
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const byRGB = new Map(), sorted = [];
  for (const e of doc.querySelectorAll('ColorMapEntry')) {
    const v = e.getAttribute('value');
    if (!v || e.getAttribute('nodata') === 'true') continue;
    const [a, b] = v.replace(/[\[\]\(\)]/g, '').split(',').map(Number);
    const K = Math.min((a + b) / 2, a + 5);          // open-ended first/last bins
    const [r, gg, bb] = e.getAttribute('rgb').split(',').map(Number);
    byRGB.set((r << 16) | (gg << 8) | bb, K); sorted.push([K, r, gg, bb]);
  }
  sorted.sort((p, q) => p[0] - q[0]);
  return lstLUT = { byRGB, sorted };
}
async function fieldLST(g) {
  const N = 256, lut = await lstColormap();
  const months = Array.from({ length: 12 }, (_, m) => `2024-${String(m + 1).padStart(2, '0')}-01`);
  const imgs = await Promise.allSettled(months.map(t => loadImg(
    `${GIBS_WMS}?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=${LST_LAYER}&STYLES=&TIME=${t}` +
    `&SRS=EPSG:3857&BBOX=${g.x0},${g.y0},${g.x1},${g.y1}&WIDTH=${N}&HEIGHT=${N}&FORMAT=image/png`)));
  const sum = new Float64Array(N * N), cnt = new Uint8Array(N * N);
  let ok = 0;
  for (const r of imgs) {
    if (r.status !== 'fulfilled') continue;
    ok++;
    const px = imgPixels(r.value, N);
    for (let i = 0; i < N * N; i++) {
      if (px[i * 4 + 3] < 255) continue;
      const K = lut.byRGB.get((px[i * 4] << 16) | (px[i * 4 + 1] << 8) | px[i * 4 + 2]);
      if (K !== undefined) { sum[i] += K; cnt[i]++; }
    }
  }
  if (!ok) throw new Error('temperature service not reachable');
  const data = new Float32Array(N * N), valid = new Uint8Array(N * N);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < N * N; i++) if (cnt[i]) {
    valid[i] = 1; data[i] = sum[i] / cnt[i];
    lo = Math.min(lo, data[i]); hi = Math.max(hi, data[i]);
  }
  // overlay: re-colour the annual mean with the same palette
  const cv = newCanvas(N), cx = cv.getContext('2d'), img = cx.createImageData(N, N), S = lut.sorted;
  // display only: stretch the palette to the temperature range in view
  for (let i = 0; i < N * N; i++) if (valid[i]) {
    const t = hi > lo ? (data[i] - lo) / (hi - lo) : 0.5;
    const e = S[Math.round(20 + t * (S.length - 41))];
    img.data.set([e[1], e[2], e[3], 255], i * 4);
  }
  cx.putImageData(img, 0, 0);
  return { N, C: 1, data, valid, scale: 1 / 20, mpp: g.widthM / N, corners: g.corners, overlay: cv,
           info: isFinite(lo) ? `${(lo - 273.15).toFixed(1)} … ${(hi - 273.15).toFixed(1)} °C in view (${ok}/12 months)` : 'no land in view' };
}

// ---------------------------------------------------------------- field: AlphaEarth embeddings (COGs on Source Cooperative)
const AEF_BASE = 'https://data.source.coop/tge-labs/aef/v1/annual/2024/';
const AEF_N = 128;
let GeoTIFF = null, proj4 = null;
const aefIndex = {}, aefTiffs = {};
const deq = new Float32Array(256).map((_, i) => { const v = i - 128; return Math.sign(v) * (v / 127.5) ** 2; });
async function aefZone(zone) {
  if (!aefIndex[zone]) aefIndex[zone] = fetch(`data/aef_index/${zone}.csv`).then(r => r.ok ? r.text() : '').then(t =>
    t.trim().split('\n').filter(Boolean).map(l => { const p = l.split(','); return { name: p[0], zone, u: p.slice(5, 9).map(Number) }; }));
  return aefIndex[zone];
}
// Every COG tile that has been read stays in memory (decoded, LRU, ~128 MB), together with the per-level headers.
// A changed view, a zoom into a loaded area, or a line (Line tab) is then sampled from memory without new requests:
// at the requested resolution if those tiles are loaded, otherwise from the finest loaded coarser overview (bilinear).
const AEF_TILE_MAX = matchMedia('(pointer: coarse)').matches ? 700 : 2000;
const aefTileCache = new Map(), aefMeta = new Map();
const aefLevel = mpp => Math.max(0, Math.min(7, Math.round(Math.log2(mpp / 10))));
function aefPut(k, v) { aefTileCache.delete(k); aefTileCache.set(k, v); while (aefTileCache.size > AEF_TILE_MAX) aefTileCache.delete(aefTileCache.keys().next().value); }
async function aefLibs(progress) {
  if (GeoTIFF) return;
  progress('loading GeoTIFF reader…');
  [GeoTIFF, proj4] = await Promise.all([
    import('https://cdn.jsdelivr.net/npm/geotiff@3.0.5/+esm'),
    import('https://cdn.jsdelivr.net/npm/proj4@2.23.0/+esm').then(m => m.default)]);
}
async function aefLevelMeta(url, level) {
  const key = url + '|' + level; if (aefMeta.has(key)) return aefMeta.get(key);
  if (!aefTiffs[url]) aefTiffs[url] = GeoTIFF.fromUrl(url, { blockSize: 65536, cacheSize: 400 });
  const tiff = await aefTiffs[url];
  const full = await tiff.getImage(0), lv = Math.min(level, (await tiff.getImageCount()) - 1), im = await tiff.getImage(lv);
  // geotiff.js parses the header (block-cached); the tiles themselves we fetch as separate parallel
  // range requests, because its block cache merges distant tiles into one huge request
  const fd = im.fileDirectory, tag = k => fd.loadValue(k).catch(() => undefined);
  const [offs, cnts, comp, tw, th, pc, bps, pred] = await Promise.all(
    ['TileOffsets', 'TileByteCounts', 'Compression', 'TileWidth', 'TileLength', 'PlanarConfiguration', 'BitsPerSample', 'Predictor'].map(tag));
  // AEF COGs are band-separate (PlanarConfiguration 2): every band has its own tile grid
  if (pc !== 2) throw new Error('unexpected COG layout (expected band-separate tiles)');
  const decoder = await GeoTIFF.getDecoder(comp, { tileWidth: tw, tileHeight: th, planarConfiguration: pc || 1, bitsPerSample: bps, predictor: pred || 1 });
  const W = im.getWidth(), H = im.getHeight(), across = Math.ceil(W / tw);
  const m = { url, level: lv, offs, cnts, decoder, tw, th, W, H, across, perBand: across * Math.ceil(H / th), oy: full.getOrigin()[1] };
  aefMeta.set(key, m); return m;
}
// Sample AlphaEarth at arbitrary points. lon/lat: arrays of M points; targetMpp: wanted ground resolution (m);
// K: number of bands. cacheOnly: use only tiles in memory (returns null if they do not cover the points).
async function aefSample(lon, lat, targetMpp, K, progress = () => {}, cacheOnly = false) {
  if (cacheOnly && !proj4) return null;
  if (!cacheOnly) await aefLibs(progress);
  const M = lon.length, bands = Array.from({ length: K }, (_, k) => Math.floor(k * 64 / K)), C = K;
  // which UTM zone / COG holds each point?
  const groups = new Map(), projs = {}, xs = new Float64Array(M), ys = new Float64Array(M);
  for (let p = 0; p < M; p++) {
    const zn = Math.min(60, Math.floor((lon[p] + 180) / 6) + 1), zone = zn + (lat[p] >= 0 ? 'N' : 'S');
    if (!projs[zone]) projs[zone] = proj4('EPSG:4326', `+proj=utm +zone=${zn} ${lat[p] < 0 ? '+south ' : ''}+datum=WGS84 +units=m +no_defs`);
    const [x, y] = projs[zone].forward([lon[p], lat[p]]);
    xs[p] = x; ys[p] = y;
    if (!groups.has(zone)) groups.set(zone, []);
    groups.get(zone).push(p);
  }
  const byFile = new Map();
  for (const [zone, pts] of groups) {
    const idx = await aefZone(zone);
    for (const p of pts) {
      const t = idx.find(t => xs[p] >= t.u[0] && xs[p] < t.u[2] && ys[p] >= t.u[1] && ys[p] < t.u[3]);
      if (!t) continue;
      if (!byFile.has(t)) byFile.set(t, []);
      byFile.get(t).push(p);
    }
  }
  if (byFile.size === 0) { if (cacheOnly) return null; throw new Error('no AlphaEarth coverage here (ocean?)'); }
  if (byFile.size > 6) { if (cacheOnly) return null; throw new Error(`this spans ${byFile.size} COG files — zoom in a bit`); }
  const want = aefLevel(targetMpp);
  // per file: pixel geometry at a level, and the tile indices the points need (incl. bilinear neighbours)
  const plan = (t, m, pts) => {
    const [uw, us, ue, un] = t.u, res = (ue - uw) / m.W, bottomUp = Math.abs(m.oy - us) < Math.abs(m.oy - un);
    const fc = p => (xs[p] - uw) / res - 0.5, fr = p => (bottomUp ? (ys[p] - us) : (un - ys[p])) / res - 0.5;   // pixel centres
    const cl = (v, n) => Math.min(n - 1, Math.max(0, v));
    const spatial = new Set();
    for (const p of pts) { const c0 = Math.floor(fc(p)), r0 = Math.floor(fr(p));
      for (const r of [r0, r0 + 1]) for (const c of [c0, c0 + 1]) spatial.add(Math.floor(cl(r, m.H) / m.th) * m.across + Math.floor(cl(c, m.W) / m.tw)); }
    const need = []; for (const sIdx of spatial) for (const b of bands) need.push(b * m.perBand + sIdx);
    return { fc, fr, cl, need };
  };
  // choose the level: the wanted one (loading if needed), or from memory the finest level that covers everything
  const chosen = new Map();
  for (const [t, pts] of byFile) {
    const url = AEF_BASE + t.zone + '/' + t.name + '.tiff';
    if (!cacheOnly) { const m = await aefLevelMeta(url, want); chosen.set(t, { url, m, pl: plan(t, m, pts) }); continue; }
    let hit = null;
    for (let lv = want; lv <= 7 && !hit; lv++) {
      const m = aefMeta.get(url + '|' + lv); if (!m) continue;
      const pl = plan(t, m, pts);
      if (pl.need.every(i => !Number(m.cnts[i]) || aefTileCache.has(url + '|' + m.level + '|' + i))) hit = { url, m, pl };
    }
    if (!hit) return null;
    chosen.set(t, hit);
  }
  const data = new Float32Array(M * C), valid = new Uint8Array(M);
  let done = 0, levelUsed = 0;
  if (!cacheOnly) progress(`reading ${byFile.size} COG${byFile.size > 1 ? 's' : ''} at ${10 * 2 ** want} m…`);
  await Promise.all([...byFile].map(async ([t, pts]) => {
    const { url, m, pl } = chosen.get(t), tkey = i => url + '|' + m.level + '|' + i;
    levelUsed = Math.max(levelUsed, m.level);
    await Promise.all(pl.need.map(async i => {
      if (aefTileCache.has(tkey(i))) { aefPut(tkey(i), aefTileCache.get(tkey(i))); return; }
      const o = Number(m.offs[i]), n = Number(m.cnts[i]);
      if (!n) return;
      const r = await fetch(url, { headers: { Range: `bytes=${o}-${o + n - 1}` } });
      if (!r.ok) throw new Error(`COG tile request failed (${r.status})`);
      aefPut(tkey(i), new Int8Array(await m.decoder.decode(await r.arrayBuffer())));
    }));
    const px = (r, c, b) => {               // raw int8 at pixel (r, c) of band b, or null for nodata / missing
      r = pl.cl(r, m.H); c = pl.cl(c, m.W);
      const tile = aefTileCache.get(tkey(b * m.perBand + Math.floor(r / m.th) * m.across + Math.floor(c / m.tw)));
      if (!tile) return null; const v = tile[(r % m.th) * m.tw + (c % m.tw)]; return v === -128 ? null : v;
    };
    for (const p of pts) {
      const x = pl.fc(p), y = pl.fr(p), c0 = Math.floor(x), r0 = Math.floor(y), ax = x - c0, ay = y - r0;
      if (px(Math.round(y), Math.round(x), bands[0]) == null) continue;          // nodata
      valid[p] = 1;
      bands.forEach((b, ch) => {
        let s = 0, w = 0;
        for (const [dr, dc, wt] of [[0, 0, (1 - ay) * (1 - ax)], [0, 1, (1 - ay) * ax], [1, 0, ay * (1 - ax)], [1, 1, ay * ax]]) {
          const v = px(r0 + dr, c0 + dc, b); if (v != null && wt > 0) { s += wt * deq[v + 128]; w += wt; } }
        data[p * C + ch] = w ? s / w : 0;
      });
    }
    if (!cacheOnly) progress(`read ${++done}/${byFile.size} COGs`);
  }));
  return { data, valid, C, files: byFile.size, level: levelUsed, mppUsed: 10 * 2 ** levelUsed, want, cached: cacheOnly };
}
async function fieldAEF(g, progress, cacheOnly = false) {
  if (!cacheOnly && g.widthM > 250e3) throw new Error('zoom in further: AlphaEarth loads views up to ~250 km wide');
  const N = AEF_N, K = +ui('aefbands').value, mpp = g.widthM / N;
  const { lon, lat } = gridLonLat(g, N);
  const r = await aefSample(lon, lat, mpp, K, progress, cacheOnly);
  if (!r) return null;
  const coarse = r.level > r.want;
  return { N, C: r.C, data: r.data, valid: r.valid, scale: 1, mpp, corners: g.corners, overlay: pcaOverlay(r.data, r.valid, N, r.C), coarse,
           info: `${K} of 64 bands, ${r.files} COG${r.files > 1 ? 's' : ''}, ${r.mppUsed} m overview` + (cacheOnly ? ', from memory' : '') };
}
// ---------------------------------------------------------------- field: SatCLIP location encoder, run in the browser
// SatCLIP (Klemmer et al. 2023, ResNet50-L40): spherical harmonics up to degree 40 (1600 features) → SIREN 512 → 512 → 256.
// Weights converted from microsoft/SatCLIP-ResNet50-L40 to fp16. SatCLIP's "analytic" harmonics equal the standard
// real harmonics without Condon–Shortley phase and with an extra factor π for m = 0; we reproduce that exactly.
const SATCLIP_N = 64;
const satclipWorkerSrc = `
const L = 40, H = 512, D = 256, M = 2 * L - 1;
let W0, b0, W1, b1, W2, b2, C;
function f16(u) { const s = (u & 0x8000) ? -1 : 1, e = (u >> 10) & 31, f = u & 1023;
  return e === 0 ? s * Math.pow(2, -14) * (f / 1024) : e === 31 ? (f ? NaN : s * Infinity) : s * Math.pow(2, e - 15) * (1 + f / 1024); }
function logFact(n) { let s = 0; for (let i = 2; i <= n; i++) s += Math.log(i); return s; }
onmessage = (e) => {
  const d = e.data;
  if (d.type === 'init') {
    const u = new Uint16Array(d.buf); let o = 0; const out = [];
    for (const n of d.sizes) { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = f16(u[o + i]); o += n; out.push(a); }
    [W0, b0, W1, b1, W2, b2] = out;
    C = new Float64Array(L * L);
    for (let l = 0; l < L; l++) for (let m = -l; m <= l; m++) {
      const am = Math.abs(m), K = Math.sqrt((2 * l + 1) / (4 * Math.PI) * Math.exp(logFact(l - am) - logFact(l + am)));
      C[l * l + l + m] = m === 0 ? Math.PI * K : ((am % 2) ? -1 : 1) * Math.SQRT2 * K;
    }
    postMessage({ type: 'ready' }); return;
  }
  // d.lons: longitude per column, d.lats: latitude per row (the Mercator grid is separable)
  const { N, lons, lats, id } = d, t0 = performance.now();
  const T = new Float64Array(N * M);                       // longitude part per column
  for (let j = 0; j < N; j++) {
    const phi = (lons[j] + 180) * Math.PI / 180;
    for (let m = -(L - 1); m < L; m++) T[j * M + m + L - 1] = m < 0 ? Math.sin(-m * phi) : m === 0 ? 1 : Math.cos(m * phi);
  }
  const A = new Float64Array(N * H * M), P = new Float64Array(L * L), G = new Float64Array(L * L);
  for (let i = 0; i < N; i++) {                            // latitude part per row, folded into layer 1
    const x = Math.cos((lats[i] + 90) * Math.PI / 180), somx2 = Math.sqrt(Math.max(0, (1 - x) * (1 + x)));
    let pmm = 1;
    for (let m = 0; m < L; m++) {
      if (m > 0) pmm *= -(2 * m - 1) * somx2;
      P[m * L + m] = pmm;
      if (m + 1 < L) P[(m + 1) * L + m] = x * (2 * m + 1) * pmm;
      for (let l = m + 2; l < L; l++) P[l * L + m] = ((2 * l - 1) * x * P[(l - 1) * L + m] - (l + m - 1) * P[(l - 2) * L + m]) / (l - m);
    }
    for (let l = 0; l < L; l++) for (let m = -l; m <= l; m++) G[l * l + l + m] = C[l * l + l + m] * P[l * L + Math.abs(m)];
    const Ai = i * H * M;
    for (let o = 0; o < H; o++) {
      const w = o * L * L, a = Ai + o * M;
      for (let l = 0; l < L; l++) for (let m = -l; m <= l; m++) A[a + m + L - 1] += W0[w + l * l + l + m] * G[l * l + l + m];
    }
  }
  const out = new Float32Array(N * N * D), h1 = new Float64Array(H), h2 = new Float64Array(H);
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const Ai = i * H * M, Tj = j * M;
    for (let o = 0; o < H; o++) {
      let z = b0[o]; const a = Ai + o * M;
      for (let k = 0; k < M; k++) z += T[Tj + k] * A[a + k];
      h1[o] = Math.sin(30 * z);
    }
    for (let o = 0; o < H; o++) {
      let z = b1[o]; const w = o * H;
      for (let k = 0; k < H; k++) z += W1[w + k] * h1[k];
      h2[o] = Math.sin(z);
    }
    const p = (i * N + j) * D;
    for (let o = 0; o < D; o++) {
      let z = b2[o]; const w = o * H;
      for (let k = 0; k < H; k++) z += W2[w + k] * h2[k];
      out[p + o] = z;
    }
  }
  postMessage({ type: 'done', id, out, ms: performance.now() - t0 }, [out.buffer]);
};`;
let satclipWorker = null, satclipReady = null, satclipJobs = 0;
const satclipPending = {};
function satclipInit(progress) {
  if (satclipReady) return satclipReady;
  satclipReady = (async () => {
    progress('loading SatCLIP weights (2.4 MB)…');
    const [man, buf] = await Promise.all([
      fetch('data/satclip/manifest.json').then(r => r.json()),
      fetch('data/satclip/satclip_l40.f16.bin').then(r => { if (!r.ok) throw new Error('SatCLIP weights not found'); return r.arrayBuffer(); })]);
    satclipWorker = new Worker(URL.createObjectURL(new Blob([satclipWorkerSrc], { type: 'text/javascript' })));
    await new Promise((res, rej) => {
      satclipWorker.onmessage = e => { if (e.data.type === 'ready') res(); };
      satclipWorker.onerror = e => rej(new Error('SatCLIP worker failed: ' + e.message));
      satclipWorker.postMessage({ type: 'init', buf, sizes: man.layers.map(l => l.shape.reduce((a, b) => a * b, 1)) }, [buf]);
    });
    satclipWorker.onmessage = e => { const cb = satclipPending[e.data.id]; delete satclipPending[e.data.id]; if (cb) cb(e.data); };
  })();
  satclipReady.catch(() => { satclipReady = null; });
  return satclipReady;
}
async function fieldSatCLIP(g, progress = setStatus) {
  await satclipInit(progress);
  const N = SATCLIP_N, D = 256;
  const lons = new Float64Array(N), lats = new Float64Array(N);
  for (let k = 0; k < N; k++) {
    lons[k] = fromMerc(g.x0 + (k + 0.5) / N * (g.x1 - g.x0), 0)[0];
    lats[k] = fromMerc(0, g.y1 - (k + 0.5) / N * (g.y1 - g.y0))[1];
  }
  progress(`running SatCLIP on ${N}×${N} locations…`);
  const id = ++satclipJobs;
  const res = await new Promise(r => { satclipPending[id] = r; satclipWorker.postMessage({ type: 'run', N, lons, lats, id }); });
  const valid = new Uint8Array(N * N).fill(1);
  return { N, C: D, data: res.out, valid, scale: 1 / 8, mpp: g.widthM / N, corners: g.corners,
           overlay: pcaOverlay(res.out, valid, N, D), info: `SatCLIP L=40, ${N}×${N} locations in ${(res.ms / 1000).toFixed(1)} s` };
}

// first three principal components → RGB, for display only
function pcaOverlay(data, valid, N, C) {
  const mean = new Float64Array(C); let n = 0;
  for (let p = 0; p < N * N; p++) if (valid[p]) { n++; for (let c = 0; c < C; c++) mean[c] += data[p * C + c]; }
  if (!n) return null;
  mean.forEach((v, c) => mean[c] = v / n);
  const cov = new Float64Array(C * C);
  for (let p = 0; p < N * N; p += 2) if (valid[p]) {
    for (let a = 0; a < C; a++) { const da = data[p * C + a] - mean[a]; for (let b = a; b < C; b++) cov[a * C + b] += da * (data[p * C + b] - mean[b]); }
  }
  for (let a = 0; a < C; a++) for (let b = 0; b < a; b++) cov[a * C + b] = cov[b * C + a];
  const comps = [];
  for (let k = 0; k < Math.min(3, C); k++) {
    let v = new Float64Array(C).map(() => Math.random() - 0.5);
    for (let it = 0; it < 40; it++) {
      const w = new Float64Array(C);
      for (let a = 0; a < C; a++) for (let b = 0; b < C; b++) w[a] += cov[a * C + b] * v[b];
      for (const u of comps) { const d = w.reduce((s, x, i) => s + x * u[i], 0); for (let i = 0; i < C; i++) w[i] -= d * u[i]; }
      const nrm = Math.hypot(...w) || 1; v = w.map(x => x / nrm);
    }
    comps.push(v);
  }
  const proj = comps.map(() => new Float32Array(N * N));
  for (let p = 0; p < N * N; p++) if (valid[p]) comps.forEach((u, k) => {
    let s = 0; for (let c = 0; c < C; c++) s += (data[p * C + c] - mean[c]) * u[c]; proj[k][p] = s; });
  while (proj.length < 3) proj.push(proj[0]);
  const cv = newCanvas(N), cx = cv.getContext('2d'), img = cx.createImageData(N, N);
  const ranges = proj.map(a => { const v = [...a].filter((_, p) => valid[p]).sort((x, y) => x - y);
    return [v[Math.floor(v.length * 0.02)], v[Math.floor(v.length * 0.98)]]; });
  for (let p = 0; p < N * N; p++) if (valid[p]) {
    for (let k = 0; k < 3; k++) { const [lo, hi] = ranges[k]; img.data[p * 4 + k] = 255 * Math.max(0, Math.min(1, (proj[k][p] - lo) / (hi - lo || 1))); }
    img.data[p * 4 + 3] = 255;
  }
  cx.putImageData(img, 0, 0);
  return cv;
}

