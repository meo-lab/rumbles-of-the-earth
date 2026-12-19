// ---------------------------------------------------------------- frequency mapping
const K0 = 5e-8;   // k = 5e-8 cycles/m (≈ 20,000 km wavelength) ↔ base pitch
const ui = id => document.getElementById(id);
// phone speakers can't reproduce much below ~200 Hz: start higher on touch devices
if (matchMedia('(pointer: coarse)').matches) { ui('base').value = 100; ui('comp').value = 0.25; }
const audioOfK = k => +ui('base').value * Math.pow(k / K0, +ui('comp').value);
const kOfAudio = f => K0 * Math.pow(f / +ui('base').value, 1 / +ui('comp').value);

// ---------------------------------------------------------------- audio
let ctx = null, master = null, current = null, last = null;
const L = 1 << 15;

function synthBuffer(res) {
  const sr = ctx.sampleRate, alpha = +ui('alpha').value;
  const { P, mpp, N, R } = res;
  const logP = new Float64Array(R + 1);
  for (let r = 1; r <= R; r++) logP[r] = Math.log(P[r] * Math.pow(r, alpha) + 1e-30);
  const re = new Float64Array(L), im = new Float64Array(L);
  const lrMin = 0, lrMax = Math.log(R);
  for (let b = 1; b < L / 2; b++) {
    const f = b * sr / L;
    if (f < 25 || f > 14000) continue;
    const r = kOfAudio(f) * N * mpp;         // radial bin in the N-grid
    if (r < 1 || r > R) continue;
    const r0 = Math.floor(r), r1 = Math.min(R, r0 + 1), t = r - r0;
    const lp = logP[r0] * (1 - t) + logP[r1] * t;
    // soft taper at both ends of the visible band (in log r) to avoid hard edges
    const u = (Math.log(r) - lrMin) / (lrMax - lrMin);
    const taper = Math.min(1, u / 0.12, (1 - u) / 0.12);
    const amp = Math.exp(lp / 2) * Math.max(0, taper) / Math.sqrt(f);  // 1/sqrt(f): flat → pink
    const ph = Math.random() * 2 * Math.PI;
    re[b] = amp * Math.cos(ph); im[b] = amp * Math.sin(ph);
    re[L - b] = re[b]; im[L - b] = -im[b];
  }
  fft(re, im, true);
  let rms = 0;
  for (let i = 0; i < L; i++) rms += re[i] * re[i];
  rms = Math.sqrt(rms / L) || 1;
  const buf = ctx.createBuffer(1, L, sr);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < L; i++) ch[i] = Math.max(-1, Math.min(1, re[i] / rms * 0.18));
  return buf;
}

function loudnessOf(res) {
  if (!ui('varloud').checked) return 1;
  // std of a "busy" scene is ~0.15–0.25; flat ocean/desert much less
  return Math.min(1.3, Math.sqrt(res.variance) / 0.15);
}

function updateSound(res) {
  if (!ctx || !playing) return;
  const now = ctx.currentTime, xf = 0.35;
  const src = ctx.createBufferSource();
  src.buffer = synthBuffer(res); src.loop = true;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, now);
  g.gain.linearRampToValueAtTime(loudnessOf(res), now + xf);
  src.connect(g).connect(master);
  src.start(now, Math.random() * L / ctx.sampleRate);
  if (current) {
    const old = current;
    old.g.gain.cancelScheduledValues(now);
    old.g.gain.setValueAtTime(old.g.gain.value, now);
    old.g.gain.linearRampToValueAtTime(0, now + xf);
    old.src.stop(now + xf + 0.05);
  }
  current = { src, g };
}

function showAudioStatus() { ui('astatus').textContent = Engine.status(); }
Engine.onChange(showAudioStatus);

let playing = false;
function stopArea() {
  playing = false;
  if (current && ctx) {
    const now = ctx.currentTime, old = current;
    old.g.gain.cancelScheduledValues(now); old.g.gain.setValueAtTime(old.g.gain.value, now);
    old.g.gain.linearRampToValueAtTime(0, now + 0.25); old.src.stop(now + 0.3);
    current = null;
  }
  ui('play').textContent = '▶ Listen'; ui('play').classList.remove('on');
  Engine.release('area');
}
ui('play').onclick = () => {
  if (playing) return stopArea();
  // everything up to resume() must happen synchronously inside the tap
  ctx = Engine.ensure(); master = Engine.master;
  Engine.claim('area', stopArea);
  playing = true;
  // short blip so the user hears that audio works at all
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.value = 660; g.gain.setValueAtTime(0.0001, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.15);
  o.connect(g).connect(master); o.start(); o.stop(ctx.currentTime + 0.2);
  if (last) updateSound(last);
  ui('play').textContent = '■ Stop'; ui('play').classList.add('on');
};

// WAV export of 5 s of the current loop
ui('wav').onclick = () => {
  if (!last) return;
  if (!ctx) { ctx = Engine.ensure(); master = Engine.master; }
  const buf = synthBuffer(last), sr = buf.sampleRate, n = sr * 5;
  const src = buf.getChannelData(0), g = loudnessOf(last) * +ui('vol').value;
  const dv = new DataView(new ArrayBuffer(44 + n * 2));
  const ws = (o, s) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
  ws(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); ws(8, 'WAVEfmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2, true); dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true); ws(36, 'data'); dv.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const fade = Math.min(1, i / 2000, (n - i) / 2000);
    dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, src[i % L] * g * fade)) * 32767, true);
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([dv], { type: 'audio/wav' }));
  const c = map.getCenter();
  a.download = `rumble_${c.lat.toFixed(3)}_${c.lng.toFixed(3)}_z${map.getZoom().toFixed(1)}.wav`;
  a.click();
};

