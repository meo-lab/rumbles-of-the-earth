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

const midiHz = m => 440 * 2 ** ((m - 69) / 12);
const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const midiName = m => NOTE_NAMES[m % 12] + (Math.floor(m / 12) - 1);
// Area sound settings live in the Studio "Sample" section; defaults apply in Explore
function areaSoundOpts() {
  const t = document.querySelector('#smp-type button.on');
  return { type: t ? t.dataset.v : 'noise', root: +(ui('smp-root')?.value || 36), cents: padCents() };
}

// One period (Lf samples, Lf a power of two) of the Area sound: the radial spectrum P(k), mapped to audio
// frequencies, with random phases. 'pad' keeps only narrow resonances at the harmonics of the root note.
// Returns a Float64Array with RMS 1. The result loops seamlessly every Lf samples.
// Tuned pad band width: the Gaussian σ around each harmonic, in cents (log slider 0…1 → 2…600 cents)
function padCents() { const el = ui('smp-bw'); return el ? 2 * Math.pow(300, +el.value) : 5; }
const centsHz = (f, c) => f * (Math.pow(2, c / 1200) - 1);
function areaPeriod(res, sr, Lf, opts = areaSoundOpts()) {
  const alpha = +ui('alpha').value;
  const { P, mpp, N, R } = res;
  const logP = new Float64Array(R + 1);
  for (let r = 1; r <= R; r++) logP[r] = Math.log(P[r] * Math.pow(r, alpha) + 1e-30);
  const re = new Float64Array(Lf), im = new Float64Array(Lf);
  const lrMax = Math.log(R), f0 = midiHz(opts.root), binHz = sr / Lf;
  for (let b = 1; b < Lf / 2; b++) {
    const f = b * binHz;
    if (f < 25 || f > 14000) continue;
    const r = kOfAudio(f) * N * mpp;         // radial bin in the N-grid
    if (r < 1 || r > R) continue;
    let comb = 1;
    if (opts.type === 'pad') {
      const h = Math.max(1, Math.round(f / f0)), d = f - h * f0, bw = Math.max(0.8 * binHz, centsHz(h * f0, opts.cents));
      comb = Math.exp(-0.5 * (d / bw) ** 2);
      if (comb < 1e-3) continue;
    }
    const r0 = Math.floor(r), r1 = Math.min(R, r0 + 1), t = r - r0;
    const lp = logP[r0] * (1 - t) + logP[r1] * t;
    // soft taper at both ends of the visible band (in log r) to avoid hard edges
    const u = Math.log(r) / lrMax;
    const taper = Math.min(1, u / 0.12, (1 - u) / 0.12);
    const amp = comb * Math.exp(lp / 2) * Math.max(0, taper) / Math.sqrt(f);  // 1/sqrt(f): flat → pink
    const ph = Math.random() * 2 * Math.PI;
    re[b] = amp * Math.cos(ph); im[b] = amp * Math.sin(ph);
    re[Lf - b] = re[b]; im[Lf - b] = -im[b];
  }
  fft(re, im, true);
  let rms = 0;
  for (let i = 0; i < Lf; i++) rms += re[i] * re[i];
  rms = Math.sqrt(rms / Lf) || 1;
  for (let i = 0; i < Lf; i++) re[i] /= rms;
  return re;
}

function synthBuffer(res) {
  const sr = ctx.sampleRate, x = areaPeriod(res, sr, L);
  const buf = ctx.createBuffer(1, L, sr), ch = buf.getChannelData(0);
  for (let i = 0; i < L; i++) ch[i] = Math.max(-1, Math.min(1, x[i] * 0.18));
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
