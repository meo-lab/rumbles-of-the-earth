// ================================================================ Line tab (rumbles along a line)
(() => {
const $ = id => document.getElementById(id);
const N = 2048, SR = 44100;
const PRESETS = [
  { zone: 'Deserts', name: 'Badain Jaran megadunes, China', a: [102.2, 39.8], b: [102.6, 39.8], sig: 'elev' },
  { zone: 'Deserts', name: 'Namib Sand Sea, Namibia', a: [15.2, -25.3], b: [15.6, -25.3], sig: 'elev' },
  { zone: 'Mountains & ice', name: 'Himalaya through Everest', a: [86.9, 27.0], b: [86.9, 28.8], sig: 'elev' },
  { zone: 'Mountains & ice', name: 'Zagros fold belt, Iran', a: [49.6, 32.4], b: [51.0, 31.2], sig: 'elev' },
  { zone: 'Mountains & ice', name: 'Across the Alps', a: [7.0, 46.0], b: [8.4, 46.6], sig: 'elev' },
  { zone: 'Mountains & ice', name: 'Valley and Ridge, Pennsylvania', a: [-77.75, 40.95], b: [-76.95, 40.45], sig: 'elev' },
  { zone: 'Mountains & ice', name: 'Greenland ice-sheet margin', a: [-50.5, 67.0], b: [-48.0, 67.0], sig: 'elev' },
  { zone: 'Fjords', name: 'Fjords of western Norway', a: [6.0, 60.4], b: [6.0, 62.2], sig: 'elev' },
  { zone: 'Fjords', name: 'Fiordland, New Zealand', a: [166.8, -45.9], b: [167.6, -44.9], sig: 'elev' },
  { zone: 'Rainforest', name: 'Amazon plateaus near Manaus', a: [-60.2, -2.6], b: [-59.7, -2.6], sig: 'elev' },
  { zone: 'Rainforest', name: 'Gunung Mulu karst, Borneo', a: [114.7, 4.0], b: [115.1, 4.2], sig: 'elev' },
  { zone: 'Rainforest', name: 'Amazon river meanders (imagery)', a: [-65.0, -3.5], b: [-64.6, -3.5], sig: 'img' },
  { zone: 'Farmland', name: 'Hani rice terraces, Yunnan', a: [102.70, 23.10], b: [102.82, 23.10], sig: 'elev' },
  { zone: 'Farmland', name: 'Dutch polders (imagery)', a: [5.0, 52.45], b: [5.25, 52.45], sig: 'img' },
  { zone: 'Farmland', name: 'Iowa mile grid (imagery)', a: [-93.9, 42.05], b: [-93.4, 42.05], sig: 'img' },
  { zone: 'Cities', name: 'Manhattan along 2nd Avenue (imagery)', a: [-73.9876, 40.7258], b: [-73.9617, 40.7615], sig: 'img' },
  { zone: 'Cities', name: 'Barcelona Eixample grid (imagery)', a: [2.1420, 41.3797], b: [2.1880, 41.4110], sig: 'img' },
  { zone: 'Cities', name: 'Phoenix suburbs (imagery)', a: [-112.30, 33.45], b: [-112.00, 33.45], sig: 'img' },
];
const NOTES = []; const NN = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
for (let m = 24; m <= 84; m++) NOTES.push({ name: NN[m % 12] + (Math.floor(m / 12) - 1), f: 440 * 2 ** ((m - 69) / 12) });
[...new Set(PRESETS.map(p => p.zone))].forEach(z => $('ln-preset').insertAdjacentHTML('beforeend',
  `<optgroup label="${z}">${PRESETS.map((p, i) => p.zone === z ? `<option value="${i}">${p.name}</option>` : '').join('')}</optgroup>`));
$('ln-preset').insertAdjacentHTML('beforeend', '<option value="custom" hidden>Your line</option>');
NOTES.forEach((n, i) => $('ln-note').insertAdjacentHTML('beforeend', `<option value="${i}" ${n.name === 'A2' ? 'selected' : ''}>${n.name}</option>`));

// ---------- map (shared with the Area tab) ----------
let A = null, B = null, drawing = 0;
const mk = c => { const e = document.createElement('div'); e.style.cssText = `width:14px;height:14px;border-radius:50%;background:${c};border:2px solid #fff;box-shadow:0 0 4px #000`; return e; };
const mA = new maplibregl.Marker({ element: mk('#4cc3a4'), draggable: true }), mB = new maplibregl.Marker({ element: mk('#f0a742'), draggable: true });
const cursor = new maplibregl.Marker({ element: (() => { const e = mk('#ffffff'); e.style.width = e.style.height = '10px'; return e; })() });
[mA, mB].forEach(m => m.on('dragend', () => { A = mA.getLngLat().toArray(); B = mB.getLngLat().toArray(); $('ln-preset').value = 'custom'; update(); }));
const lineGeo = () => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: A && B ? gcPoints(A, B, 64) : [] } });
function addLineLayer() {
  if (map.getSource('ln-line')) return;
  map.addSource('ln-line', { type: 'geojson', data: lineGeo() });
  map.addLayer({ id: 'ln-casing', type: 'line', source: 'ln-line', paint: { 'line-color': '#000', 'line-width': 5, 'line-opacity': .5 } });
  map.addLayer({ id: 'ln-line', type: 'line', source: 'ln-line', paint: { 'line-color': '#f0a742', 'line-width': 2.5 } });
}
function showLine(on) {
  if (!map.getSource('ln-line')) addLineLayer();
  for (const id of ['ln-casing', 'ln-line']) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  if (on && A && B) { mA.setLngLat(A).addTo(map); mB.setLngLat(B).addTo(map); } else { mA.remove(); mB.remove(); cursor.remove(); }
}
$('ln-draw').onclick = () => { drawing = 1; $('ln-draw').classList.add('on'); hint('Click the start point'); map.getCanvas().style.cursor = 'crosshair'; };
map.on('click', e => {
  if (!drawing || window.RUMBLE_TAB !== 'line') return; const p = e.lngLat.toArray();
  if (drawing === 1) { A = p; mA.setLngLat(A).addTo(map); mB.remove(); drawing = 2; hint('Click the end point'); }
  else { B = p; mB.setLngLat(B).addTo(map); drawing = 0; $('ln-draw').classList.remove('on'); hint(''); map.getCanvas().style.cursor = ''; $('ln-preset').value = 'custom'; update(); }
});
function hint(t) { $('ln-hint').textContent = t; $('ln-hint').style.display = t ? 'block' : 'none'; }
$('ln-preset').onchange = () => $('ln-preset').value !== 'custom' && loadPreset(+$('ln-preset').value);
function setSig(sg) { SIG = sg; for (const b of $('ln-sig').children) b.classList.toggle('on', b.dataset.s === sg); }
$('ln-sig').onclick = e => { const b = e.target.closest('button'); if (b && b.dataset.s !== SIG) { setSig(b.dataset.s); update(); } };
ui('source').addEventListener('change', () => { if (SIG === 'img' && window.RUMBLE_TAB === 'line') update(); });
function loadPreset(i, fly = true) {
  const p = PRESETS[i]; A = p.a; B = p.b; setSig(p.sig); showLine(true);
  if (fly) map.fitBounds([[Math.min(A[0], B[0]), Math.min(A[1], B[1])], [Math.max(A[0], B[0]), Math.max(A[1], B[1])]], { padding: 80, duration: 1500 }); update();
}
let started = false, pendingLine = null;
// state for permalinks: get the current line/sound settings, or apply saved ones
window.lineGet = () => ({ a: A, b: B, sig: SIG, preset: $('ln-preset').value, mode, note: $('ln-note').value, dur: $('ln-dur').value });
window.lineSet = st => { pendingLine = st; if (started) applyLine(st); };
function applyLine(st) {
  pendingLine = null;
  if (st.mode) { mode = st.mode; [...$('ln-mode').children].forEach(x => x.classList.toggle('on', x.dataset.m === mode)); }
  if (st.note != null && $('ln-note').options[st.note]) $('ln-note').value = st.note;
  if (st.dur) { $('ln-dur').value = st.dur; $('ln-durv').textContent = st.dur + ' s'; }
  if (st.preset != null && st.preset !== 'custom' && PRESETS[+st.preset]) { $('ln-preset').value = st.preset; loadPreset(+st.preset, false); return; }
  if (st.a && st.b) {
    A = st.a; B = st.b; $('ln-preset').value = 'custom'; setSig(st.sig || 'elev'); showLine(true);
    const bnd = map.getBounds(), inView = [A, B].every(p => bnd.contains(p));
    if (!inView) map.fitBounds([[Math.min(A[0], B[0]), Math.min(A[1], B[1])], [Math.max(A[0], B[0]), Math.max(A[1], B[1])]], { padding: 80, duration: 0 });
    update(); return;
  }
  loadPreset(0);
}
window.lineTab = on => {           // called by the tab switcher
  if (!on) { stop(); drawing = 0; $('ln-draw').classList.remove('on'); hint(''); map.getCanvas().style.cursor = ''; if (map.getSource('ln-line')) showLine(false); return; }
  const go = () => { addLineLayer(); if (!started) { started = true; pendingLine ? applyLine(pendingLine) : loadPreset(0); } else { showLine(true); draw(); } };
  map.loaded() ? go() : map.once('load', go);
};

// ---------- geometry ----------
const R = 6371008.8, rad = Math.PI / 180;
const toV = ([lo, la]) => [Math.cos(la * rad) * Math.cos(lo * rad), Math.cos(la * rad) * Math.sin(lo * rad), Math.sin(la * rad)];
const toLL = v => [Math.atan2(v[1], v[0]) / rad, Math.asin(Math.max(-1, Math.min(1, v[2]))) / rad];
function gcPoints(a, b, n) {
  const p = toV(a), q = toV(b), w = Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]))), s = Math.sin(w) || 1, out = [];
  for (let i = 0; i < n; i++) { const t = i / (n - 1), u = w ? Math.sin((1 - t) * w) / s : 1 - t, v = w ? Math.sin(t * w) / s : t; out.push(toLL([0, 1, 2].map(k => u * p[k] + v * q[k]))); }
  return out;
}
const gcDist = (a, b) => { const p = toV(a), q = toV(b); return R * Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]))); };

// ---------- signals: elevation (Terrarium tiles) or basemap brightness ----------
let SIG = 'elev';
const ELEV_SRC = 'AWS Terrain Tiles (Mapzen terrarium; SRTM, GMTED2010, ETOPO1, USGS 3DEP and others)';
function sigSpec() {
  if (SIG === 'elev') return { key: 'elev', url: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png', zmax: 14, unit: 'm', label: 'Elevation profile', source: ELEV_SRC,
    dec: (d, j) => d[j] * 256 + d[j + 1] + d[j + 2] / 256 - 32768 };
  const k = SOURCES[ui('source').value]?.tiles ? ui('source').value : 'esri', src = SOURCES[k];   // WMS basemaps fall back to Esri imagery
  return { key: k, url: src.tiles[0], zmax: Math.min(18, src.maxzoom ?? 18), unit: '', label: 'Brightness profile', source: 'basemap brightness: ' + src.attribution,
    dec: (d, j) => 0.2126 * d[j] + 0.7152 * d[j + 1] + 0.0722 * d[j + 2] };
}
const tileCache = new Map();
function tile(z, x, y, sp = sigSpec()) {
  const k = `${sp.key}/${z}/${x}/${y}`; if (tileCache.has(k)) return tileCache.get(k);
  const pr = fetch(sp.url.replace('{z}', z).replace('{x}', x).replace('{y}', y)).then(r => { if (!r.ok) throw new Error('tile ' + k); return r.blob(); })
    .then(createImageBitmap).then(bm => { const c = new OffscreenCanvas(256, 256), g = c.getContext('2d'); g.drawImage(bm, 0, 0, 256, 256);
      const d = g.getImageData(0, 0, 256, 256).data, e = new Float32Array(65536);
      for (let i = 0; i < 65536; i++) e[i] = sp.dec(d, 4 * i); return e; });
  tileCache.set(k, pr); pr.catch(() => tileCache.delete(k)); return pr;
}
const merc = ([lo, la], z) => { const n = 256 * 2 ** z, s = Math.sin(Math.max(-85, Math.min(85, la)) * rad); return [(lo + 180) / 360 * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n]; };
async function sampleLine(a, b) {
  const L = gcDist(a, b), step = L / (N - 1), lat = (a[1] + b[1]) / 2;
  const sp = sigSpec();
  let z = Math.max(2, Math.min(sp.zmax, Math.floor(Math.log2(156543 * Math.cos(lat * rad) / Math.max(step, 1)))));
  const pts = gcPoints(a, b, N);
  let px, keys;
  for (;; z--) { px = pts.map(p => merc(p, z)); keys = new Set(); px.forEach(([x, y]) => { for (const dx of [0, 1]) for (const dy of [0, 1]) keys.add(`${Math.floor((x - .5 + dx) / 256)},${Math.floor((y - .5 + dy) / 256)}`); }); if (keys.size <= 80 || z <= 2) break; }
  const n = 2 ** z, tiles = {};
  await Promise.all([...keys].map(async k => { const [x, y] = k.split(',').map(Number); tiles[k] = await tile(z, ((x % n) + n) % n, Math.max(0, Math.min(n - 1, y)), sp); }));
  const get = (X, Y) => { const tx = Math.floor(X / 256), ty = Math.floor(Y / 256), t = tiles[`${tx},${ty}`]; return t ? t[(Y - ty * 256) * 256 + (X - tx * 256)] : 0; };
  const e = new Float32Array(N);
  px.forEach(([x, y], i) => { x -= .5; y -= .5; const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    e[i] = (get(x0, y0) * (1 - fx) + get(x0 + 1, y0) * fx) * (1 - fy) + (get(x0, y0 + 1) * (1 - fx) + get(x0 + 1, y0 + 1) * fx) * fy; });
  return { e, L, step, z, pts, sp, pixel_m: 156543 * Math.cos(lat * rad) / 2 ** z };
}

// ---------- signal ----------
function fft(re, im, inv) {           // in-place radix-2
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) { const a = (inv ? 2 : -2) * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { const ur = re[i + k], ui = im[i + k], vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
      re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } } }
  if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
let S = null, sel = null;   // current analysis, selected peak bin
function analyse(prof) {
  const e = prof.e, d = new Float64Array(N);
  for (let i = 0; i < N; i++) d[i] = e[i] - (e[0] + (e[N - 1] - e[0]) * i / (N - 1));          // endpoint detrend: the line loops seamlessly
  let m = 0; for (const v of d) m += v / N; for (let i = 0; i < N; i++) d[i] -= m;
  const re = Float64Array.from(d, (v, i) => v * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1)))), im = new Float64Array(N); fft(re, im);
  const P = new Float64Array(N / 2); for (let k = 0; k < N / 2; k++) P[k] = re[k] ** 2 + im[k] ** 2;
  const kmax = Math.floor(N / 2 * Math.min(1, prof.step / prof.pixel_m));     // above this, tiles are coarser than the samples
  let tot = 0; for (let k = 2; k < kmax; k++) tot += P[k];
  const peaks = [];
  for (let k = 2; k < kmax - 1; k++) if (P[k] >= P[k - 1] && P[k] >= P[k + 1] && P[k] >= (P[k - 2] ?? 0) && P[k] >= (P[k + 2] ?? 0)) peaks.push(k);
  peaks.sort((a, b) => P[b] - P[a]);
  return { ...prof, d, P, kmax, peaks: peaks.slice(0, 6), share: k => P[k] / tot, relief: Math.max(...e) - Math.min(...e) };
}
const lam = k => S.L / k;       // wavelength (m) of bin k (k cycles along the line)
const fmtLen = m => m >= 1000 ? (m / 1000).toPrecision(m >= 10000 ? 3 : 2) + ' km' : Math.round(m) + ' m';

async function update() {
  stop(); map.getSource('ln-line')?.setData(lineGeo()); window.saveState?.();
  $('ln-pinfo').textContent = 'loading…';
  try { S = analyse(await sampleLine(A, B)); } catch (err) { $('ln-pinfo').textContent = 'tiles failed to load'; console.error(err); return; }
  sel = S.peaks.find(k => k >= 4) ?? S.peaks[0] ?? 4; draw();
}

// ---------- drawing ----------
function prep(c) { const r = c.getBoundingClientRect(), dpr = devicePixelRatio || 1; c.width = r.width * dpr; c.height = c.clientHeight * dpr; const g = c.getContext('2d'); g.scale(dpr, dpr); return [g, r.width, c.clientHeight]; }
let hoverI = null;
function draw() {
  if (!S) return;
  { const [g, W, H] = prep($('ln-prof')); const e = S.e, lo = Math.min(...e), hi = Math.max(...e), pad = 8, X = i => pad + i / (N - 1) * (W - 2 * pad), Y = v => H - 18 - (v - lo) / (hi - lo || 1) * (H - 30);
    g.fillStyle = '#4cc3a422'; g.beginPath(); g.moveTo(X(0), H - 18); for (let i = 0; i < N; i++) g.lineTo(X(i), Y(e[i])); g.lineTo(X(N - 1), H - 18); g.fill();
    g.strokeStyle = '#4cc3a4'; g.lineWidth = 1.5; g.beginPath(); for (let i = 0; i < N; i++) g[i ? 'lineTo' : 'moveTo'](X(i), Y(e[i])); g.stroke();
    g.fillStyle = '#9aa3ad'; g.font = '11px system-ui'; g.fillText(`${Math.round(hi)} ${S.sp.unit}`, pad + 2, 12); g.fillText(`${Math.round(lo)} ${S.sp.unit}`, pad + 2, H - 22); $('ln-plabel').textContent = S.sp.label;
    g.textAlign = 'right'; g.fillText(fmtLen(S.L), W - pad, H - 4); g.textAlign = 'left'; g.fillText('0', pad, H - 4);
    if (hoverI != null) { g.strokeStyle = '#fff8'; g.beginPath(); g.moveTo(X(hoverI), 0); g.lineTo(X(hoverI), H - 18); g.stroke(); }
    $('ln-pinfo').textContent = `${fmtLen(S.L)} · ${N} samples every ${fmtLen(S.step)}`; }
  { const [g, W, H] = prep($('ln-spec')); const k0 = 1, k1 = S.kmax, pad = 8, X = k => pad + Math.log(k / k0) / Math.log(k1 / k0) * (W - 2 * pad);
    const dB = k => 10 * Math.log10(S.P[k] + 1e-12), top = Math.max(...Array.from({ length: k1 - 2 }, (_, i) => dB(i + 2))), Y = v => 10 + (top - v) / 60 * (H - 32);
    for (const m of [10, 30, 100, 300, 1000, 3000, 10000, 30000, 100000]) { const k = S.L / m; if (k < k0 || k > k1) continue;
      g.strokeStyle = '#222831'; g.beginPath(); g.moveTo(X(k), 4); g.lineTo(X(k), H - 18); g.stroke(); g.fillStyle = '#6b7480'; g.font = '10px system-ui'; g.textAlign = 'center'; g.fillText(fmtLen(m), Math.max(pad + 16, Math.min(W - pad - 16, X(k))), H - 5); }
    g.strokeStyle = '#4cc3a4'; g.lineWidth = 1.3; g.beginPath(); for (let k = 2; k < k1; k++) g[k > 2 ? 'lineTo' : 'moveTo'](X(k), Math.min(H - 18, Y(dB(k)))); g.stroke();
    S.peaks.forEach((k, i) => { const x = X(k), y = Math.min(H - 18, Y(dB(k))); g.fillStyle = k === sel ? '#f5a524' : '#9aa3ad'; g.beginPath(); g.arc(x, y, k === sel ? 5 : 3.5, 0, 7); g.fill();
      if (i < 3 || k === sel) { g.font = (k === sel ? '600 ' : '') + '10.5px system-ui'; g.textAlign = 'center'; g.fillText(fmtLen(lam(k)), x, Math.max(10, y - 8)); } });
    g.textAlign = 'left'; g.fillStyle = '#6b7480'; g.font = '10px system-ui'; g.fillText('wavelength (log) →', pad, H - 5 > 0 ? 12 : 0); }
  const p = S.peaks.slice(0, 3).map(k => `${fmtLen(lam(k))} (${Math.round(100 * S.share(k))} %)`).join(', ');
  $('ln-stats').innerHTML = `<div><span>${S.sp.unit ? 'relief' : 'brightness range'}</span> ${Math.round(S.relief)} ${S.sp.unit}</div><div><span>tile pixel</span> ${fmtLen(S.pixel_m)} (z${S.z})</div>
    <div style="grid-column:1/3"><span>strongest rhythms</span> ${p || '–'}</div>
    <div style="grid-column:1/3"><span>selected</span> <b style="color:var(--peak)">${fmtLen(lam(sel))}</b> = ${sel} cycles along the line</div>`;
  describe();
}
addEventListener('resize', () => window.RUMBLE_TAB === 'line' && draw());
$('ln-spec').onclick = ev => { if (!S) return; const r = $('ln-spec').getBoundingClientRect(), x = ev.clientX - r.left, pad = 8, W = r.width;
  const kx = Math.exp((x - pad) / (W - 2 * pad) * Math.log(S.kmax)); let best = S.peaks[0], bd = 1e9;
  for (let k = Math.max(2, Math.floor(kx * .85)); k <= Math.min(S.kmax - 1, Math.ceil(kx * 1.18)); k++) { const d = -S.P[k]; if (d < bd) { bd = d; best = k; } }
  sel = best; draw(); };
$('ln-prof').onpointermove = ev => { if (!S) return; const r = $('ln-prof').getBoundingClientRect(); hoverI = Math.max(0, Math.min(N - 1, Math.round((ev.clientX - r.left - 8) / (r.width - 16) * (N - 1))));
  cursor.setLngLat(S.pts[hoverI]).addTo(map); draw(); };
$('ln-prof').onpointerleave = () => { hoverI = null; cursor.remove(); draw(); };

// ---------- sound ----------
let mode = 'loop';
$('ln-mode').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; mode = b.dataset.m; [...$('ln-mode').children].forEach(x => x.classList.toggle('on', x === b)); describe(); window.saveState?.(); };
$('ln-dur').oninput = () => { $('ln-durv').textContent = $('ln-dur').value + ' s'; describe(); window.saveState?.(); };
$('ln-note').onchange = () => { describe(); window.saveState?.(); };
const note = () => NOTES[+$('ln-note').value];
function status(on) { const m = { loop: 'Wave', tone: 'Tone', sweep: 'Sweep' }[mode]; $('ln-status').textContent = S ? `${on ? 'playing' : 'ready'}: ${m} · ${note().name} · ${$('ln-dur').value} s` : 'loading line…'; }
function describe() {
  status(!!src);
  if (!S) return; const n = note(), fl = n.f / sel;
  $('ln-mapdesc').innerHTML = mode === 'sweep'
    ? `Travel along the line in ${$('ln-dur').value} s; pitch follows elevation over two octaves around ${n.name}.`
    : `The line is played ${fl.toFixed(1)} times per second, so the <b style="color:var(--peak)">${fmtLen(lam(sel))}</b> rhythm sounds as ${n.name} (${n.f.toFixed(1)} Hz)` +
      (mode === 'loop' ? '; all other rhythms of the landscape become its overtones and undertones.' : ', isolated from the rest of the landscape.');
}
function wavetable() {
  let w = Float64Array.from(S.d);
  if (mode === 'tone') { const re = Float64Array.from(w), im = new Float64Array(N); fft(re, im); const bw = Math.max(1, Math.round(sel * 0.12));
    for (let k = 0; k < N; k++) { const kk = Math.min(k, N - k); if (Math.abs(kk - sel) > bw) { re[k] = 0; im[k] = 0; } } fft(re, im, true); w = re; }
  const mx = Math.max(...w.map(Math.abs)) || 1; return w.map(v => v / mx);
}
function synth() {
  const T = +$('ln-dur').value, n = Math.round(T * SR), out = new Float32Array(n), f = note().f;
  if (mode === 'sweep') {
    const e = S.e, lo = Math.min(...e), hi = Math.max(...e); let ph = 0;
    for (let i = 0; i < n; i++) { const x = i / n * (N - 1), j = Math.floor(x), v = e[j] + (e[Math.min(N - 1, j + 1)] - e[j]) * (x - j), u = (v - lo) / (hi - lo || 1);
      ph += 2 * Math.PI * f * 2 ** (2 * (u - 0.5)) / SR; out[i] = 0.7 * Math.sin(ph) + 0.2 * Math.sin(2 * ph) + 0.1 * Math.sin(3 * ph); }
  } else {
    const w = wavetable(), fl = f / sel; let ph = 0;
    for (let i = 0; i < n; i++) { const x = ph * N, j = Math.floor(x), t = x - j; out[i] = w[j % N] * (1 - t) + w[(j + 1) % N] * t; ph = (ph + fl / SR) % 1; }
  }
  const fade = Math.round(0.02 * SR); for (let i = 0; i < fade; i++) { out[i] *= i / fade; out[n - 1 - i] *= i / fade; }
  let mx = 0; for (const v of out) mx = Math.max(mx, Math.abs(v)); for (let i = 0; i < n; i++) out[i] *= 0.9 / (mx || 1);
  return out;
}
let src = null, anim = null;
function stop() { if (src) { src.onended = null; try { src.stop(); } catch {} src = null; } Engine.release('line'); cancelAnimationFrame(anim); $('ln-play').textContent = '▶ Listen'; $('ln-play').classList.remove('on'); status(); if (hoverI == null) cursor.remove(); }
$('ln-play').onclick = () => {
  if (src) return stop(); if (!S) return;
  const ctx = Engine.ensure(); Engine.claim('line', stop); const data = synth(), buf = ctx.createBuffer(1, data.length, SR); buf.copyToChannel(data, 0);
  src = ctx.createBufferSource(); src.buffer = buf; src.connect(Engine.master); src.onended = stop; const t0 = ctx.currentTime; src.start();
  $('ln-play').textContent = '■ Stop'; $('ln-play').classList.add('on'); status(true);
  if (mode === 'sweep') { const T = +$('ln-dur').value; const tick = () => { const u = (ctx.currentTime - t0) / T; if (u > 1 || !src) return; cursor.setLngLat(S.pts[Math.min(N - 1, Math.round(u * (N - 1)))]).addTo(map); anim = requestAnimationFrame(tick); }; tick(); }
};

// ---------- export ----------
function meta() {
  const p = $('ln-preset').value === 'custom' ? null : PRESETS[+$('ln-preset').value], n = note();
  return { title: `Rumbles of the Earth – ${p ? p.name : 'line at ' + A.map(v => v.toFixed(4)).join(', ')}`, place: p ? p.name : null,
    start_lonlat: A.map(v => +v.toFixed(5)), end_lonlat: B.map(v => +v.toFixed(5)), length_m: Math.round(S.L), samples: N, sample_spacing_m: +S.step.toFixed(2),
    signal: S.sp.unit ? 'elevation (m)' : 'basemap brightness (0–255, Rec. 709 luma)', signal_source: S.sp.source, tile_zoom: S.z, tile_pixel_m: +S.pixel_m.toFixed(1),
    range: Math.round(S.relief), strongest_wavelengths_m: S.peaks.slice(0, 5).map(k => Math.round(lam(k))),
    sound: { mode: { loop: 'wave', tone: 'tone', sweep: 'sweep' }[mode], note: n.name, note_hz: +n.f.toFixed(2), duration_s: +$('ln-dur').value, sample_rate: SR,
      selected_wavelength_m: Math.round(lam(sel)), mapping: mode === 'sweep' ? 'pitch = note × 2^(2·(elevation_norm − 0.5)), travel time = duration'
        : `profile played ${(n.f / sel).toFixed(3)} times per second; the selected wavelength sounds at the note frequency` },
    elevation_profile_m: Array.from(S.e, v => Math.round(v * 10) / 10), created: new Date().toISOString(), app: location.href.split('#')[0] };
}
const slug = () => { const m = meta(); return `rumbles_${(m.place || `${A[1].toFixed(3)}_${A[0].toFixed(3)}`).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}_${m.sound.mode}_${fmtLen(lam(sel)).replace(' ', '')}_${m.sound.note.replace('♯', 's')}`; };
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
function wavBlob(data, m) {
  const enc = s => new TextEncoder().encode(s), chunk = (id, bytes) => { const pad = bytes.length % 2, b = new Uint8Array(8 + bytes.length + pad), dv = new DataView(b.buffer);
    b.set(enc(id)); dv.setUint32(4, bytes.length, true); b.set(bytes, 8); return b; };
  const z = s => { const b = enc(s + '\0'); return b; };
  const cmt = `${m.place || 'Line'} | start ${m.start_lonlat.join(',')} end ${m.end_lonlat.join(',')} (lon,lat WGS84) | length ${m.length_m} m | selected wavelength ${m.sound.selected_wavelength_m} m -> ${m.sound.note} | mode ${m.sound.mode} | signal: ${m.signal}, ${m.signal_source}`;
  const info = [chunk('INAM', z(m.title)), chunk('ICMT', z(cmt)), chunk('ISFT', z('Rumbles of the Earth – line samples (MEO Lab, University of Bonn)')), chunk('ICRD', z(m.created.slice(0, 10)))];
  const infoLen = info.reduce((s, c) => s + c.length, 4), list = new Uint8Array(8 + infoLen), dvl = new DataView(list.buffer);
  list.set(enc('LIST')); dvl.setUint32(4, infoLen, true); list.set(enc('INFO'), 8); let o = 12; for (const c of info) { list.set(c, o); o += c.length; }
  const pcm = new Int16Array(data.length); for (let i = 0; i < data.length; i++) pcm[i] = Math.max(-1, Math.min(1, data[i])) * 32767;
  const h = new ArrayBuffer(36), dv = new DataView(h), w = (p, s) => new Uint8Array(h, p, 4).set(enc(s));
  // RIFF size = file size − 8 = 28 (WAVE + fmt chunk) + LIST + 8 (data header) + pcm
  w(0, 'RIFF'); dv.setUint32(4, 36 + list.length + pcm.byteLength, true); w(8, 'WAVE'); w(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, SR, true); dv.setUint32(28, SR * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  const dh = new ArrayBuffer(8), dd = new DataView(dh); new Uint8Array(dh, 0, 4).set(enc('data')); dd.setUint32(4, pcm.byteLength, true);
  const blob = new Blob([h, list, dh, pcm.buffer], { type: 'audio/wav' });
  return blob;
}
$('ln-wav').onclick = () => { if (S) download(wavBlob(synth(), meta()), slug() + '.wav'); };
$('ln-json').onclick = () => { if (S) download(new Blob([JSON.stringify(meta(), null, 1)], { type: 'application/json' }), slug() + '.json'); };

})();

