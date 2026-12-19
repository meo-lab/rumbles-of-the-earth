// ================================================================ sampler: render → loop → filter → envelope → WAV
// One pipeline for both tabs. Used by Save (Explore, with defaults), Export sample (Studio) and the keyboard.

const SMP = {
  seg: id => document.querySelector(`#${id} button.on`)?.dataset.v,
  fmt: () => { const [sr, bits] = ui('smp-fmt').value.split('/').map(Number); return { sr, bits }; },
  cutoffHz: () => { const v = +ui('smp-cut').value; return v >= 0.999 ? null : 20 * Math.pow(1000, v); },
};

// root note menu (C1…C6), default A2
for (let m = 24; m <= 84; m++) ui('smp-root').insertAdjacentHTML('beforeend', `<option value="${m}" ${m === 45 ? 'selected' : ''}>${midiName(m)}</option>`);

// ---------------------------------------------------------------- length (seconds or bars at a tempo)
window.sampleSeconds = () => {
  if (SMP.seg('smp-lenmode') === 'bars') {
    const bpm = Math.max(40, Math.min(240, +ui('smp-bpm').value || 120));
    return +ui('smp-bars').value * 4 * 60 / bpm;               // 4/4
  }
  return +ui('smp-sec').value;
};
function lengthInfo() {
  ui('smp-barsinfo').textContent = SMP.seg('smp-lenmode') === 'bars' ? `= ${window.sampleSeconds().toFixed(2)} s` : '';
}

// ---------------------------------------------------------------- render the raw sound of the active tab
// returns { x: Float32Array(n + extra), sr, root, n, meta, name }
function renderRaw(sr, seconds, extra) {
  const n = Math.round(seconds * sr);
  if (window.RUMBLE_TAB === 'line') {
    const r = window.lineRender?.(sr, (n + extra) / sr);
    if (!r) throw new Error('the line is still loading');
    return { x: r.data, sr, root: r.root, n, meta: r.meta, name: r.slug };
  }
  if (!last) throw new Error('nothing analysed yet');
  const opts = areaSoundOpts(), need = n + extra;
  let Lf = 1 << 14; while (Lf < need && Lf < (1 << 19)) Lf <<= 1;     // period ≤ ~11 s, tiled beyond that
  const per = areaPeriod(last, sr, Lf, opts), x = new Float32Array(need);
  for (let i = 0; i < need; i++) x[i] = per[i % Lf];
  const c = map.getCenter();
  const meta = {
    title: `Rumbles of the Earth – ${FIELD_NAMES[mode] || mode} at ${c.lat.toFixed(4)}, ${c.lng.toFixed(4)}`,
    center_lonlat: [+c.lng.toFixed(5), +c.lat.toFixed(5)], zoom: +map.getZoom().toFixed(2),
    view_width_m: Math.round(last.N * last.mpp), field: mode, field_name: FIELD_NAMES[mode],
    spectral_slope_beta: +spectralSlope(last).toFixed(3),
    data_source: ATTR[mode] || ('basemap: ' + SOURCES[ui('source').value].attribution),
    sound: { type: opts.type, root: midiName(opts.root), base_pitch_hz: +ui('base').value, compression: +ui('comp').value, whitening: +ui('alpha').value },
    link: location.href,
  };
  const name = `rumbles_${c.lat.toFixed(3)}_${c.lng.toFixed(3)}_z${map.getZoom().toFixed(1)}_${mode}_${opts.type}_${midiName(opts.root).replace('♯', 's')}`;
  return { x, sr, root: opts.root, n, meta, name };
}

// ---------------------------------------------------------------- DSP helpers
// Seamless loop of exactly n samples from a signal of n + X samples: equal-power crossfade of the tail
// (n … n+X) into the head (0 … X). Sample n-1 flows into sample 0 because x[n-1] → x[n] is continuous.
function makeLoop(x, n, X) {
  const out = x.slice(0, n);
  for (let i = 0; i < X; i++) {
    const t = (i + 0.5) / X, a = Math.sin(t * Math.PI / 2), b = Math.cos(t * Math.PI / 2);
    out[i] = x[i] * a + x[n + i] * b;
  }
  return out;
}
async function lowpass(x, sr, hz, q, loop) {
  // for loops, filter two copies back to back and keep the second: no start transient, still seamless
  const src = loop ? (() => { const d = new Float32Array(x.length * 2); d.set(x); d.set(x, x.length); return d; })() : x;
  const oc = new OfflineAudioContext(1, src.length, sr);
  const buf = oc.createBuffer(1, src.length, sr); buf.copyToChannel(src, 0);
  const s = oc.createBufferSource(); s.buffer = buf;
  const f = oc.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = Math.min(hz, sr * 0.45); f.Q.value = q;
  s.connect(f).connect(oc.destination); s.start();
  const out = (await oc.startRendering()).getChannelData(0);
  return loop ? out.slice(x.length) : out;
}
function envelopeOneShot(x, sr) {
  const A = +ui('smp-a').value * sr, D = +ui('smp-d').value * sr, S = +ui('smp-s').value, Rl = Math.min(x.length, +ui('smp-r').value * sr);
  const relStart = x.length - Rl;
  for (let i = 0; i < x.length; i++) {
    let g = i < A ? i / A : i < A + D ? 1 - (1 - S) * (i - A) / D : S;
    if (i >= relStart) g *= Rl > 0 ? 1 - (i - relStart) / Rl : 0;
    x[i] *= g;
  }
  // tiny fades so even A = 0 / R = 0 never click
  const f = Math.min(64, x.length >> 2);
  for (let i = 0; i < f; i++) { x[i] *= i / f; x[x.length - 1 - i] *= i / f; }
}
function normalize(x, peak = 0.891) {            // −1 dBFS
  let m = 0; for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
  const g = m ? peak / m : 0; for (let i = 0; i < x.length; i++) x[i] *= g;
}

// ---------------------------------------------------------------- the full pipeline
async function renderSample(opts = {}) {
  const { sr } = opts.sr ? opts : SMP.fmt();
  const seconds = opts.seconds ?? window.sampleSeconds(), loop = opts.loop ?? ui('smp-loop').checked;
  const n = Math.round(seconds * sr), X = loop ? Math.min(Math.round(0.25 * sr), n >> 2) : 0;
  const raw = renderRaw(sr, seconds, X);
  let x = loop ? makeLoop(raw.x, n, X) : raw.x.slice(0, n);
  const hz = SMP.cutoffHz();
  if (hz) x = await lowpass(x, sr, hz, +ui('smp-q').value, loop);
  if (!loop) envelopeOneShot(x, sr);
  normalize(x);
  return { x, sr, root: raw.root, loop, n: x.length, meta: raw.meta, name: raw.name, seconds };
}

// ---------------------------------------------------------------- WAV writer (PCM 16/24-bit, INFO, smpl, acid)
function wavFile(s, bits) {
  const enc = t => new TextEncoder().encode(t);
  const chunk = (id, body) => { const pad = body.length & 1, b = new Uint8Array(8 + body.length + pad), dv = new DataView(b.buffer);
    b.set(enc(id)); dv.setUint32(4, body.length, true); b.set(body, 8); return b; };
  const zstr = t => enc(t.replace(/[–—]/g, '-').replace(/♯/g, '#').replace(/[^\x20-\x7E]/g, '?') + '\0');      // INFO strings: plain ASCII
  const m = s.meta || {};
  // fmt
  const bps = bits / 8, fmt = new DataView(new ArrayBuffer(16));
  fmt.setUint16(0, 1, true); fmt.setUint16(2, 1, true); fmt.setUint32(4, s.sr, true);
  fmt.setUint32(8, s.sr * bps, true); fmt.setUint16(12, bps, true); fmt.setUint16(14, bits, true);
  // INFO
  const where = m.center_lonlat ? `center ${m.center_lonlat.join(',')} zoom ${m.zoom}` : m.start_lonlat ? `line ${m.start_lonlat.join(',')} -> ${m.end_lonlat.join(',')}` : '';
  const cmt = `${m.title || 'Rumbles of the Earth'} | ${where} (lon,lat WGS84) | root ${midiName(s.root)} | ${s.loop ? 'loop' : 'one-shot'} ${s.seconds.toFixed(3)} s | source: ${m.data_source || m.signal_source || ''} | ${m.link || m.app || ''}`;
  const info = [chunk('INAM', zstr(m.title || 'Rumbles of the Earth')), chunk('ICMT', zstr(cmt)),
    chunk('ISFT', zstr('Rumbles of the Earth (MEO Lab, University of Bonn)')), chunk('ICRD', zstr(new Date().toISOString().slice(0, 10)))];
  const infoBody = new Uint8Array(4 + info.reduce((a, c) => a + c.length, 0)); infoBody.set(enc('INFO'));
  let o = 4; for (const c of info) { infoBody.set(c, o); o += c.length; }
  // smpl: root note + one forward loop over the whole file
  const smpl = new DataView(new ArrayBuffer(36 + (s.loop ? 24 : 0)));
  smpl.setUint32(8, Math.round(1e9 / s.sr), true); smpl.setUint32(12, s.root, true); smpl.setUint32(28, s.loop ? 1 : 0, true);
  if (s.loop) { smpl.setUint32(36 + 8, 0, true); smpl.setUint32(36 + 12, s.n - 1, true); }
  // acid: root note, beats and tempo (Ableton, FL Studio and others read it)
  const bpm = SMP.seg('smp-lenmode') === 'bars' ? (+ui('smp-bpm').value || 120) : 120;
  const acid = new DataView(new ArrayBuffer(24));
  acid.setUint32(0, (s.loop ? 0 : 0x01) | 0x02, true); acid.setUint16(4, s.root, true); acid.setUint16(6, 0x8000, true);
  acid.setUint32(12, Math.max(1, Math.round(s.seconds * bpm / 60)), true); acid.setUint16(16, 4, true); acid.setUint16(18, 4, true);
  acid.setFloat32(20, bpm, true);
  // PCM
  const pcm = new Uint8Array(s.n * bps), pv = new DataView(pcm.buffer);
  for (let i = 0; i < s.n; i++) {
    const v = Math.max(-1, Math.min(1, s.x[i]));
    if (bits === 16) pv.setInt16(i * 2, Math.round(v * 32767), true);
    else { const q = Math.round(v * 8388607); pcm[i * 3] = q & 255; pcm[i * 3 + 1] = (q >> 8) & 255; pcm[i * 3 + 2] = (q >> 16) & 255; }
  }
  const parts = [enc('WAVE'), chunk('fmt ', new Uint8Array(fmt.buffer)), chunk('LIST', infoBody),
    chunk('smpl', new Uint8Array(smpl.buffer)), chunk('acid', new Uint8Array(acid.buffer)), chunk('data', pcm)];
  const size = parts.reduce((a, p) => a + p.length, 0), head = new DataView(new ArrayBuffer(8));
  head.setUint8(0, 82); head.setUint8(1, 73); head.setUint8(2, 70); head.setUint8(3, 70);   // 'RIFF'
  head.setUint32(4, size, true);
  return new Blob([head.buffer, ...parts], { type: 'audio/wav' });
}

async function exportSample(btn) {
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = '… rendering';
  try {
    const { bits } = SMP.fmt(), s = await renderSample();
    const len = SMP.seg('smp-lenmode') === 'bars' ? `${ui('smp-bars').value}bars${ui('smp-bpm').value}bpm` : `${+s.seconds.toFixed(2)}s`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(wavFile(s, bits));
    a.download = `${s.name}_${s.loop ? 'loop' : 'oneshot'}_${len}.wav`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch (e) { toast(e.message); console.error(e); }
  btn.disabled = false; btn.textContent = label;
}
// Save (Explore + Studio) and Export (Studio) all use the same pipeline
['wav', 'ln-wav', 'smp-export'].forEach(id => ui(id).onclick = () => exportSample(ui(id)));

// ---------------------------------------------------------------- keyboard: play the sample across pitches
const KEYMAP = 'awsedftgyhujk';                 // C … C' relative to the root, piano layout on the home row
const voices = new Map();
let kbdSample = null, kbdDirty = true, kbdRendering = null;
function kbdInvalidate() { kbdDirty = true; }
async function kbdBuffer() {
  if (!kbdDirty && kbdSample) return kbdSample;
  if (!kbdRendering) kbdRendering = (async () => {
    const ctx = Engine.ctx, s = await renderSample({ sr: ctx.sampleRate, seconds: Math.min(window.sampleSeconds(), 6), loop: true });
    const buf = ctx.createBuffer(1, s.n, s.sr); buf.copyToChannel(s.x, 0);
    kbdSample = { buf, root: s.root }; kbdDirty = false;
  })().finally(() => { kbdRendering = null; });
  await kbdRendering;
  return kbdSample;
}
function stopVoices() { for (const k of [...voices.keys()]) noteOff(k, true); }
async function noteOn(semi) {
  if (voices.has(semi)) return;
  const ctx = Engine.ensure();
  Engine.claim('keys', stopVoices);
  voices.set(semi, null);
  let smp;
  try { smp = await kbdBuffer(); } catch (e) { voices.delete(semi); toast(e.message); return; }
  if (!voices.has(semi)) return;                // released while rendering
  const src = ctx.createBufferSource(), g = ctx.createGain(), t = ctx.currentTime;
  src.buffer = smp.buf; src.loop = true; src.playbackRate.value = 2 ** (semi / 12);
  const A = Math.max(0.005, +ui('smp-a').value), D = +ui('smp-d').value, S = +ui('smp-s').value;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.5, t + A); g.gain.linearRampToValueAtTime(0.5 * S, t + A + D);
  src.connect(g).connect(Engine.master); src.start(t, Math.random() * smp.buf.duration);
  voices.set(semi, { src, g });
  keyEl(semi)?.classList.add('on');
}
function noteOff(semi, now = false) {
  const v = voices.get(semi); voices.delete(semi);
  keyEl(semi)?.classList.remove('on');
  if (!v) return;
  const t = Engine.ctx.currentTime, R = now ? 0.05 : Math.max(0.02, +ui('smp-r').value);
  v.g.gain.cancelScheduledValues(t); v.g.gain.setValueAtTime(v.g.gain.value, t); v.g.gain.linearRampToValueAtTime(0, t + R);
  v.src.stop(t + R + 0.05);
  if (!voices.size) Engine.release('keys');
}
// on-screen keyboard: one octave from the root (13 keys); finger-friendly, multi-touch
const BLACK = new Set([1, 3, 6, 8, 10]);
function rootMidi() { return window.RUMBLE_TAB === 'line' ? 24 + +ui('ln-note').value : +ui('smp-root').value; }
function keyEl(semi) { return ui('kbd').querySelector(`[data-semi="${semi}"]`); }
function buildKeyboard() {
  const kb = ui('kbd'), root = rootMidi();
  kb.innerHTML = '';
  const whites = [];
  for (let s = 0; s <= 12; s++) if (!BLACK.has((root + s) % 12)) whites.push(s);
  const ww = 100 / whites.length;
  whites.forEach(s => kb.insertAdjacentHTML('beforeend', `<div class="w${s % 12 === 0 ? ' root' : ''}" data-semi="${s}">${midiName(root + s)}</div>`));
  for (let s = 0; s <= 12; s++) if (BLACK.has((root + s) % 12)) {
    const left = whites.filter(w => w < s).length * ww - ww * 0.3;
    kb.insertAdjacentHTML('beforeend', `<div class="b" data-semi="${s}" style="left:${left}%;width:${ww * 0.6}%"></div>`);
  }
}
const held = new Map();                          // pointerId → semi
ui('kbd').addEventListener('pointerdown', e => {
  const k = e.target.closest('[data-semi]'); if (!k) return;
  e.preventDefault(); try { ui('kbd').setPointerCapture(e.pointerId); } catch (err) {}   // keeps the note held if the finger slides off
  const s = +k.dataset.semi; held.set(e.pointerId, s); noteOn(s);
});
const release = e => { const s = held.get(e.pointerId); if (s != null) { held.delete(e.pointerId); noteOff(s); } };
['pointerup', 'pointercancel', 'lostpointercapture'].forEach(ev => ui('kbd').addEventListener(ev, release));
addEventListener('keydown', e => {
  const ae = document.activeElement;           // typing into a text/number field or a menu must not play notes
  if (uiMode !== 'studio' || e.repeat || e.metaKey || e.ctrlKey || e.altKey || ae?.tagName === 'SELECT' || ae?.tagName === 'TEXTAREA'
      || (ae?.tagName === 'INPUT' && !['range', 'checkbox', 'button'].includes(ae.type))) return;
  const s = KEYMAP.indexOf(e.key.toLowerCase()); if (s >= 0) { e.preventDefault(); noteOn(s); }
});
addEventListener('keyup', e => { const s = KEYMAP.indexOf(e.key.toLowerCase()); if (s >= 0) noteOff(s); });
addEventListener('blur', stopVoices);

// ---------------------------------------------------------------- wiring
function segClick(id, after) {
  ui(id).onclick = e => { const b = e.target.closest('button'); if (!b) return;
    for (const x of ui(id).children) x.classList.toggle('on', x === b); after?.(); };
}
segClick('smp-type', () => { kbdInvalidate(); if (last) updateSound(last); window.saveState?.(); });
segClick('smp-lenmode', () => {
  const bars = SMP.seg('smp-lenmode') === 'bars';
  ui('smp-secrow').hidden = bars; ui('smp-barsrow').hidden = !bars; lengthInfo(); kbdInvalidate(); window.saveState?.();
});
for (const id of ['smp-sec', 'smp-a', 'smp-d', 'smp-s', 'smp-r', 'smp-cut', 'smp-q']) {
  const el = ui(id), v = ui(id + '_v');
  const show = () => { if (!v) return;
    v.textContent = id === 'smp-cut' ? (SMP.cutoffHz() ? (SMP.cutoffHz() >= 1000 ? (SMP.cutoffHz() / 1000).toFixed(1) + 'k' : Math.round(SMP.cutoffHz())) : 'off')
      : id === 'smp-s' || id === 'smp-q' ? el.value : el.value + ' s'; };
  show(); el.addEventListener('input', () => { show(); kbdInvalidate(); });
  el.addEventListener('change', () => window.saveState?.());
}
for (const id of ['smp-bpm', 'smp-bars', 'smp-loop', 'smp-fmt']) ui(id).addEventListener('change', () => { lengthInfo(); kbdInvalidate(); window.saveState?.(); });
ui('smp-root').addEventListener('change', () => { buildKeyboard(); kbdInvalidate(); if (last) updateSound(last); window.saveState?.(); });
ui('ln-note').addEventListener('change', () => { buildKeyboard(); kbdInvalidate(); });
ui('tabs').addEventListener('click', () => setTimeout(() => { buildKeyboard(); kbdInvalidate(); }, 0));
for (const id of ['base', 'comp', 'alpha']) ui(id).addEventListener('input', kbdInvalidate);
const _onAreaResult = window.onAreaResult;
window.onAreaResult = res => { kbdInvalidate(); _onAreaResult?.(res); };
buildKeyboard(); lengthInfo();

// state for permalinks
window.samplerGet = () => [SMP.seg('smp-type'), ui('smp-root').value, SMP.seg('smp-lenmode'), ui('smp-sec').value, ui('smp-bpm').value,
  ui('smp-bars').value, ui('smp-loop').checked ? 1 : 0, ui('smp-a').value, ui('smp-d').value, ui('smp-s').value, ui('smp-r').value,
  ui('smp-cut').value, ui('smp-q').value, ui('smp-fmt').value.replace('/', '-')].join(',');
window.samplerSet = str => {
  const p = str.split(','); if (p.length < 14) return;
  const setSeg = (id, v) => { for (const x of ui(id).children) x.classList.toggle('on', x.dataset.v === v); };
  setSeg('smp-type', p[0]); ui('smp-root').value = p[1]; setSeg('smp-lenmode', p[2]);
  ['smp-sec', 'smp-bpm', 'smp-bars'].forEach((id, i) => ui(id).value = p[3 + i]);
  ui('smp-loop').checked = p[6] === '1';
  ['smp-a', 'smp-d', 'smp-s', 'smp-r', 'smp-cut', 'smp-q'].forEach((id, i) => { ui(id).value = p[7 + i]; ui(id).dispatchEvent(new Event('input')); });
  ui('smp-fmt').value = p[13].replace('-', '/');
  const bars = p[2] === 'bars'; ui('smp-secrow').hidden = bars; ui('smp-barsrow').hidden = !bars;
  lengthInfo(); buildKeyboard(); kbdInvalidate();
};
