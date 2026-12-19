// ================================================================ Library + Studio (beat grid)
// Flow: Explore → ♥ save sounds you like · Keys → shape and save · Studio → make a beat from the saved sounds.
// Library: IndexedDB in this browser (audio + "recipe" = the permalink of the place and settings), export/import as ZIP.
// Studio: rows = saved sounds, columns = 16th notes (1 bar to start, up to 8), loop scheduled on the Web Audio clock
// (lookahead scheduler). Each row has its own envelope (attack, decay, sustain, release), pitch and hit length, and can
// carry a melody with chords (piano roll, any number of notes per step). Selecting a sound flies the map to where it comes from; 🎹 opens it in
// Keys to reshape it and replace it in the library. Exports: beat as WAV (offline, seamless loop), ZIP for DAWs.

(() => {                                                          // own scope: names must not clash with the other scripts
// ---------------------------------------------------------------- library (IndexedDB)
const LIB = { db: null, items: [] };
function idb() {
  return LIB.db ??= new Promise((res, rej) => {
    const r = indexedDB.open('rumbles-of-the-earth', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('sounds', { keyPath: 'id' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function libTx(mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => { const t = db.transaction('sounds', mode), q = fn(t.objectStore('sounds'));
    t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); });
}
const libGet = id => LIB.items.find(s => s.id === id);
async function libLoad() {
  try { LIB.items = ((await libTx('readonly', st => st.getAll())) || []).sort((a, b) => a.created - b.created); }
  catch (e) { LIB.items = []; console.warn('library unavailable', e); }
  renderLib(); renderGrid(); renderSel(); libBadge(); editBanner();
}
async function libPut(item) { await libTx('readwrite', st => st.put(item)); }
async function libDelete(id) { await libTx('readwrite', st => st.delete(id)); }
function libBadge() {
  const b = document.querySelector('#modes button[data-mode=beat]');
  if (b) b.innerHTML = 'Studio' + (LIB.items.length ? ` <small>${LIB.items.length}</small>` : '');
}
const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// a readable default name: place · what you listen to · how it sounds
const stripIcon = t => (t || '').replace(/^[^\p{L}\p{N}]+/u, '').trim();
function suggestName(s) {
  const on = sel => stripIcon(document.querySelector(sel + ' button.on')?.textContent);
  if (window.RUMBLE_TAB === 'line') {
    const place = on('#ln-places') || 'My line';
    return [place, on('#ln-sig'), on('#ln-mode'), uiMode === 'keys' ? midiName(s.root) : ''].filter(Boolean).join(' · ');
  }
  const c = map.getCenter(), z = map.getZoom(), b = map.getBounds();
  const t = TOUR.find(t => b.contains(t.center) && Math.abs(t.zoom - z) < 2.5);
  const place = t ? t.label : `${c.lat.toFixed(2)}°, ${c.lng.toFixed(2)}°`;
  return [place, on('#fieldchips'), uiMode === 'keys' ? on('#smp-type') + ' ' + midiName(s.root) : ''].filter(Boolean).join(' · ');
}
const soundFields = s => ({ sr: s.sr, root: s.root, loop: s.loop, seconds: s.seconds, audio: s.x, recipe: location.hash, meta: s.meta || {},
  tab: window.RUMBLE_TAB, from: uiMode });
async function saveToLibrary(btn) {
  const label = btn.textContent; btn.disabled = true; btn.textContent = '… rendering';
  try {
    const s = await renderSample();
    window.saveState?.(true);
    const name = prompt('Name this sound for your library:', suggestName(s));
    if (name === null) return;
    const item = { id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random(), name: name.trim() || suggestName(s),
      created: Date.now(), v: 1, ...soundFields(s) };
    await libPut(item); LIB.items.push(item);
    renderLib(); libBadge();
    toast(`♥ Saved “${item.name}” · ${LIB.items.length} sound${LIB.items.length > 1 ? 's' : ''} in your library (Studio)`);
  } catch (e) { toast(e.message); console.error(e); }
  finally { btn.disabled = false; btn.textContent = label; }
}
document.querySelectorAll('.libsave').forEach(b => b.onclick = () => saveToLibrary(b));

// ---------------------------------------------------------------- edit a library sound in Keys, then replace it
// 🎹 in Studio opens the sound's place and settings in Keys; a banner there offers "Replace" (same sound in the
// library and in every beat row that uses it) or "Save as new".
const EDIT_KEY = 'rumbles-edit';
function editInKeys(s) {
  try { sessionStorage.setItem(EDIT_KEY, s.id); localStorage.setItem('rumbles-ui-mode', 'keys'); } catch (e) {}
  location.hash = (s.recipe || '#').replace(/([#&])m=\w+/, '$1').replace(/&$/, '') + (s.recipe && s.recipe.length > 1 ? '&' : '') + 'm=keys';
  location.reload();
}
function editId() { try { return sessionStorage.getItem(EDIT_KEY); } catch (e) { return null; } }
function editBanner() {
  const el = ui('edit-banner'), s = editId() && libGet(editId());
  if (!s) { el.hidden = true; return; }
  el.hidden = false;
  el.querySelector('.eb-name').textContent = s.name;
}
ui('eb-replace').onclick = async () => {
  const s = libGet(editId()), btn = ui('eb-replace'); if (!s) return;
  btn.disabled = true;
  try {
    const r = await renderSample(); window.saveState?.(true);
    Object.assign(s, soundFields(r), { v: (s.v || 1) + 1, updated: Date.now() });
    await libPut(s);
    try { sessionStorage.removeItem(EDIT_KEY); } catch (e) {}
    renderLib(); renderGrid(); renderSel(); editBanner();
    toast(`Replaced “${s.name}” – back in Studio`);
    setUIMode('beat');
  } catch (e) { toast(e.message); console.error(e); }
  btn.disabled = false;
};
ui('eb-new').onclick = () => saveToLibrary(ui('eb-new'));
ui('eb-cancel').onclick = () => { try { sessionStorage.removeItem(EDIT_KEY); } catch (e) {} editBanner(); };

// ---------------------------------------------------------------- the map follows the sounds
function flyToSound(s) {
  if (!s?.recipe) return;
  const q = new URLSearchParams(s.recipe.replace(/^#/, '')), n = k => q.get(k)?.split(',').map(Number);
  const la = n('la'), lb = n('lb'), c = n('c');
  // the map shows this sound's own data layer (e.g. SatCLIP colours), not the one of the previous sound
  const f = q.get('v') === 'line' ? 'rgb' : (q.get('f') || 'rgb');
  if (typeof setMode === 'function' && f !== mode && ui('field').querySelector(`option[value="${f}"]`)) setMode(f);
  if (q.get('v') === 'line' && la && lb) map.fitBounds([[Math.min(la[0], lb[0]), Math.min(la[1], lb[1])], [Math.max(la[0], lb[0]), Math.max(la[1], lb[1])]], { padding: 120, duration: 2500 });
  else if (c && c.length === 3) map.flyTo({ center: [c[0], c[1]], zoom: c[2], duration: 2500, essential: true });
}

// ---------------------------------------------------------------- beat state (saved in this browser)
const SPB = 16, MAXBARS = 8;                                    // steps per bar (16th notes, 4/4)
const DEF_ENV = { a: 0.005, d: 0.3, s: 1, r: 0.05 };
const BT = { bpm: 120, bars: 1, rows: [] };
// row: { sid, steps[0|1], chords[[semitones…]], melody, vol, mute, solo, pitch, len: 'cut' | 'step' | 'ring', env: { a, d, s, r } }
// chords[i]: the notes of step i relative to the row's pitch (a melody can stack several = harmony); [0] for a plain hit
const nSteps = () => BT.bars * SPB, stepDur = () => 60 / BT.bpm / 4;
try { Object.assign(BT, JSON.parse(localStorage.getItem('rumbles-beat') || '{}')); } catch (e) {}
const fixRow = r => {
  r.env = { ...DEF_ENV, ...(r.env || {}) }; r.melody = !!r.melody;
  r.steps = Array.from({ length: nSteps() }, (_, i) => r.steps?.[i] || 0);
  r.chords = Array.from({ length: nSteps() }, (_, i) => Array.isArray(r.chords?.[i]) ? [...r.chords[i]] : r.steps[i] ? [r.notes?.[i] ?? 0] : []);   // older beats: one note per step
  r.steps = r.chords.map(c => c.length ? 1 : 0); delete r.notes; return r;
};
function setHit(r, i, on) { r.steps[i] = on ? 1 : 0; r.chords[i] = on ? (r.chords[i].length ? r.chords[i] : [0]) : []; }
function setNote(r, i, lane, on) {                               // melody: add / remove one note of the chord at step i
  const c = r.chords[i].filter(l => l !== lane); if (on) c.push(lane); c.sort((a, b) => b - a);
  r.chords[i] = c; r.steps[i] = c.length ? 1 : 0;
}
BT.rows.forEach(fixRow);
const beatSave = () => { try { localStorage.setItem('rumbles-beat', JSON.stringify(BT)); } catch (e) {} };
// what you hear: not muted, and if any row is soloed, only the soloed rows
const audible = r => !r.mute && (r.solo || !BT.rows.some(x => x.solo));
let SEL = -1, VIEW = 'grid';                                     // selected row; dock shows the beat grid or a melody
function addRow(sid) {
  BT.rows.push(fixRow({ sid, vol: 0.8, mute: false, pitch: 0, len: 'cut' }));
  SEL = BT.rows.length - 1; VIEW = 'grid';
  beatSave(); renderGrid(); renderSel(); flyToSound(libGet(sid));
}
function setBars(b) {                                           // longer: repeat the existing bars; shorter: keep the start
  b = Math.max(1, Math.min(MAXBARS, b));
  const old = nSteps(); BT.bars = b;
  for (const r of BT.rows) { r.chords = Array.from({ length: nSteps() }, (_, i) => [...(r.chords[i % old] || [])]); r.steps = r.chords.map(c => c.length ? 1 : 0); }
  beatSave(); renderGrid();
}

// ---------------------------------------------------------------- sound: one hit (row envelope, pitch, melody)
const bufCache = new WeakMap();                                 // AudioContext → Map(sound id/version → AudioBuffer)
function bufFor(ctx, s) {
  if (!bufCache.has(ctx)) bufCache.set(ctx, new Map());
  const m = bufCache.get(ctx), k = s.id + '/' + (s.v || 1);
  if (!m.has(k)) { const b = ctx.createBuffer(1, s.audio.length, s.sr); b.copyToChannel(s.audio, 0); m.set(k, b); }
  return m.get(k);
}
function hit(ctx, dest, row, ri, t, held, i = 0) {
  const s = libGet(row.sid); if (!s) return;
  const E = row.env || DEF_ENV, A = Math.max(0.002, E.a), R = Math.max(0.01, E.r);
  const lanes = row.melody && row.chords[i]?.length ? row.chords[i] : [0], v = row.vol / Math.sqrt(lanes.length);   // chords: same loudness
  const prev = held[ri];
  if (row.len === 'cut' && prev) for (const p of prev) {          // the next hit in the row releases the previous one
    p.g.gain.cancelScheduledValues(t); p.g.gain.setTargetAtTime(0, t, R / 4);
    try { p.src.stop(t + R * 1.5 + 0.02); } catch (e) {}
  }
  held[ri] = lanes.map(lane => {
    const rate = 2 ** ((row.pitch + lane) / 12), src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = bufFor(ctx, s); src.playbackRate.value = rate;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + A); g.gain.linearRampToValueAtTime(v * E.s, t + A + Math.max(0.001, E.d));
    src.connect(g).connect(dest); src.start(t);
    const end = t + src.buffer.duration / rate;                 // the sample's own end: release before it runs out
    const off = row.len === 'step' ? Math.min(end, t + stepDur() * 0.95) : end;
    g.gain.setTargetAtTime(0, Math.max(t + A, off - (row.len === 'step' ? 0 : Math.min(R, (off - t) / 2))), R / 4);
    src.stop(off + R * 1.5);
    return { src, g };
  });
}

// ---------------------------------------------------------------- transport: lookahead scheduler on the audio clock
let bus = null, timer = null, nextT = 0, step = 0, held = {}, queue = [], anim = null, shown = -1;
function beatSchedule() {
  const ctx = Engine.ctx;
  while (nextT < ctx.currentTime + 0.12) {
    BT.rows.forEach((r, ri) => { if (audible(r) && r.steps[step]) hit(ctx, bus, r, ri, nextT, held, step); });
    queue.push({ step, t: nextT });
    nextT += stepDur(); step = (step + 1) % nSteps();
  }
}
function playhead() {
  const ctx = Engine.ctx;
  while (queue.length && queue[0].t <= ctx.currentTime) { const q = queue.shift(); if (q.step !== shown) { markStep(q.step); shown = q.step; } }
  anim = requestAnimationFrame(playhead);
}
function beatStart() {
  if (timer) return;
  if (!BT.rows.length) { toast('Add sounds from your library first (+)'); return; }
  const ctx = Engine.ensure(); Engine.claim('beat', beatStop);
  bus = ctx.createGain(); bus.gain.value = 0.8; bus.connect(Engine.master);
  nextT = ctx.currentTime + 0.06; step = 0; held = {}; queue = [];
  timer = setInterval(beatSchedule, 25); beatSchedule(); playhead();
  ui('bt-play').textContent = '■ Stop'; ui('bt-play').classList.add('on');
}
function beatStop() {
  clearInterval(timer); timer = null; cancelAnimationFrame(anim); markStep(-1); shown = -1;
  if (bus) { const b = bus, t = Engine.ctx.currentTime; b.gain.setTargetAtTime(0, t, 0.03); setTimeout(() => b.disconnect(), 300); bus = null; }
  Engine.release('beat');
  ui('bt-play').textContent = '▶ Play loop'; ui('bt-play').classList.remove('on');
}
window.beatToggle = () => timer ? beatStop() : beatStart();
ui('bt-play').onclick = window.beatToggle;
function audition(r, i = 0) { const ctx = Engine.ensure(); hit(ctx, Engine.master, r, -1, ctx.currentTime, {}, i); }
function preview(s) {
  const ctx = Engine.ensure(), src = ctx.createBufferSource(), g = ctx.createGain();
  src.buffer = bufFor(ctx, s); g.gain.value = 0.8; src.connect(g).connect(Engine.master); src.start();
  setTimeout(() => { try { src.stop(); } catch (e) {} }, Math.min(4, s.seconds) * 1000);
}

// ---------------------------------------------------------------- library list (Studio panel)
function renderLib() {
  const el = ui('lib-list');
  if (!LIB.items.length) { el.innerHTML = '<div class="hint">Nothing saved yet. In Explore or Keys, press <b>♥ Save</b> on a sound you like.</div>'; return; }
  el.innerHTML = LIB.items.map(s => `<div class="libitem" data-id="${s.id}">
      <button data-a="play" title="Listen">▶</button>
      <span class="libname" data-a="fly" title="${esc(s.name)} · ${s.seconds.toFixed(1)} s · root ${midiName(s.root)} · click: show on the map · double-click: rename">${esc(s.name)}</span>
      <button data-a="add" class="libadd" title="Add to the beat">+</button>
      <button data-a="keys" title="Open in Keys to reshape it (then replace it here)">🎹</button>
      <button data-a="del" title="Delete from the library">×</button></div>`).join('');
}
ui('lib-list').onclick = async e => {
  const b = e.target.closest('[data-a]'), it = e.target.closest('.libitem'); if (!b || !it) return;
  const s = libGet(it.dataset.id); if (!s) return;
  if (b.dataset.a === 'play') { preview(s); flyToSound(s); }
  if (b.dataset.a === 'fly') flyToSound(s);
  if (b.dataset.a === 'add') addRow(s.id);
  if (b.dataset.a === 'keys') editInKeys(s);
  if (b.dataset.a === 'del') {
    const used = BT.rows.some(r => r.sid === s.id);
    if (!confirm(`Delete “${s.name}” from your library?${used ? ' It is also removed from the beat.' : ''}`)) return;
    await libDelete(s.id); LIB.items = LIB.items.filter(x => x.id !== s.id);
    BT.rows = BT.rows.filter(r => r.sid !== s.id); SEL = -1; VIEW = 'grid'; beatSave(); renderLib(); renderGrid(); renderSel(); libBadge();
  }
};
ui('lib-list').ondblclick = async e => {
  const it = e.target.closest('.libitem'); if (!it) return;
  const s = libGet(it.dataset.id), name = prompt('Rename:', s.name);
  if (!name || !name.trim()) return;
  s.name = name.trim(); await libPut(s); renderLib(); renderGrid(); renderSel();
};

// ---------------------------------------------------------------- selected row: shape it (Studio panel)
const ENV_UI = [['a', 'Attack', 0, 1, 0.001, ' s'], ['d', 'Decay', 0, 2, 0.01, ' s'], ['s', 'Sustain', 0, 1, 0.01, ''], ['r', 'Release', 0.01, 2, 0.01, ' s']];
function renderSel() {
  const el = ui('bt-sel'), r = BT.rows[SEL], s = r && libGet(r.sid);
  if (!r || !s) { el.innerHTML = '<div class="hint">Click a sound’s name in the beat to shape it (envelope, pitch, melody).</div>'; return; }
  el.innerHTML = `<div class="sel-head"><b title="${esc(s.name)}">${esc(s.name)}</b>
      <button data-a="fly" title="Show where it comes from">↗ map</button><button data-a="keys" title="Reshape it in Keys, then replace it">🎹 Keys</button></div>
    ${ENV_UI.map(([k, lab, mn, mx, st, u]) => `<label>${lab} <input data-env="${k}" type="range" min="${mn}" max="${mx}" step="${st}" value="${r.env[k]}"><span class="v">${r.env[k]}${u}</span></label>`).join('')}
    <label>Volume <input data-k="vol" type="range" min="0" max="1" step="0.01" value="${r.vol}"><span class="v">${Math.round(r.vol * 100)} %</span></label>
    <label>Pitch <span class="pitchbox"><button data-a="p-">−</button><b>${r.pitch >= 0 ? '+' : ''}${r.pitch}</b><button data-a="p+">+</button></span></label>
    <label>Hit length <select data-k="len"><option value="cut"${r.len === 'cut' ? ' selected' : ''}>until the next hit</option><option value="step"${r.len === 'step' ? ' selected' : ''}>short (one step)</option><option value="ring"${r.len === 'ring' ? ' selected' : ''}>ring out</option></select></label>
    <button data-a="melody" class="${VIEW === 'melody' ? 'on' : ''}">♪ ${VIEW === 'melody' ? 'Back to the beat grid' : r.melody ? 'Edit melody' : 'Add a melody'}</button>`;
}
ui('bt-sel').addEventListener('input', e => {
  const r = BT.rows[SEL]; if (!r) return;
  const k = e.target.dataset.env, f = e.target.dataset.k;
  if (k) { r.env[k] = +e.target.value; const u = ENV_UI.find(x => x[0] === k)[5]; e.target.nextElementSibling.textContent = r.env[k] + u; }
  if (f === 'vol') { r.vol = +e.target.value; e.target.nextElementSibling.textContent = Math.round(r.vol * 100) + ' %'; renderGrid(); }
  if (f === 'len') r.len = e.target.value;
  beatSave();
});
ui('bt-sel').addEventListener('change', e => { const r = BT.rows[SEL]; if (r && (e.target.dataset.env || e.target.dataset.k === 'len') && !timer) audition(r); });
ui('bt-sel').addEventListener('click', e => {
  const b = e.target.closest('button'), r = BT.rows[SEL]; if (!b || !r) return;
  const a = b.dataset.a, s = libGet(r.sid);
  if (a === 'fly') flyToSound(s);
  if (a === 'keys') editInKeys(s);
  if (a === 'p-' || a === 'p+') { r.pitch = Math.max(-24, Math.min(24, r.pitch + (a === 'p+' ? 1 : -1))); beatSave(); renderSel(); renderGrid(); if (!timer) audition(r); }
  if (a === 'melody') { if (VIEW === 'melody') VIEW = 'grid'; else { VIEW = 'melody'; r.melody = true; beatSave(); } renderGrid(); renderSel(); }
});

// ---------------------------------------------------------------- dock: beat grid, or the melody of the selected row
const LANES = 12;                                               // melody: ±12 semitones around the row's pitch
function renderGrid() {
  const el = ui('beatgrid'), N = nSteps();
  ui('bt-bpm').value = BT.bpm; ui('bt-barsv').textContent = `${BT.bars} bar${BT.bars > 1 ? 's' : ''}`;
  ui('bt-less').disabled = BT.bars <= 1; ui('bt-more').disabled = BT.bars >= MAXBARS;
  if (LIB.items.length) BT.rows = BT.rows.filter(r => libGet(r.sid));        // drop rows whose sound was deleted
  if (SEL >= BT.rows.length) SEL = -1;
  if (!BT.rows.length) { VIEW = 'grid'; el.innerHTML = `<div class="bt-empty">Your beat is empty. Add sounds from <b>Your sounds</b> on the right with <b>+</b>, then click the grid to place hits – or <button data-a="demo">★ load the demo beat</button></div>`; return; }
  const cls = i => `${i % 4 === 0 ? ' beat' : ''}${i % SPB === 0 ? ' bar' : ''}${Math.floor(i / 4) % 2 ? ' alt' : ''}`;
  const ruler = (label) => `<div class="bt-row bt-ruler"><div class="bt-head">${label}</div>` + Array.from({ length: N }, (_, i) =>
    `<div class="bt-cell bt-num${cls(i)}" data-s="${i}">${i % SPB === 0 ? i / SPB + 1 : i % 4 === 0 ? '·' : ''}</div>`).join('') + '</div>';
  if (VIEW === 'melody' && BT.rows[SEL]) {
    const r = BT.rows[SEL], s = libGet(r.sid), base = s.root + r.pitch;
    el.innerHTML = ruler(`<span class="mel-title" title="Click several notes on one step for a chord">♪ Melody · ${esc(s.name)}</span><button data-a="grid">← Beat grid</button>`) +
      Array.from({ length: 2 * LANES + 1 }, (_, k) => { const lane = LANES - k, nm = midiName(base + lane), black = /♯|#/.test(nm);
        return `<div class="bt-row mel-row${black ? ' black' : ''}${lane === 0 ? ' rootlane' : ''}" data-lane="${lane}"><div class="bt-head mel-key">${nm}${lane === 0 ? ' · root' : ''}</div>` +
          r.chords.map((c, i) => `<div class="bt-cell${c.includes(lane) ? ' on' : ''}${cls(i)}" data-s="${i}"></div>`).join('') + '</div>'; }).join('');
    return;
  }
  el.innerHTML = ruler('') + BT.rows.map((r, ri) => {
    const s = libGet(r.sid), name = s ? s.name : '…', base = s ? s.root + r.pitch : 60;
    return `<div class="bt-row${audible(r) ? '' : ' muted'}${ri === SEL ? ' sel' : ''}" data-r="${ri}"><div class="bt-head">
        <span class="bt-name" data-a="select" title="${esc(name)} · click to shape it">${r.melody ? '♪ ' : ''}${esc(name)}</span>
        <button data-a="mute" class="${r.mute ? 'on' : ''}" title="Mute">M</button>
        <button data-a="solo" class="solo${r.solo ? ' on' : ''}" title="Solo: hear only this sound (and other soloed ones)">S</button>
        <button data-a="del" title="Remove this row">×</button></div>` +
      r.steps.map((v, i) => `<div class="bt-cell${v ? ' on' : ''}${r.melody && r.chords[i].length > 1 ? ' chord' : ''}${cls(i)}" data-s="${i}" title="${v && r.melody ? r.chords[i].map(l => midiName(base + l)).join(' ') : ''}">${v && r.melody && (r.chords[i].length > 1 || r.chords[i][0]) ? r.chords[i].map(l => midiName(base + l).replace(/\d+$/, '')).join('') : ''}</div>`).join('') + '</div>';
  }).join('');
}
function markStep(sIdx) {
  ui('beatgrid').querySelectorAll('.bt-cell.ph').forEach(c => c.classList.remove('ph'));
  if (sIdx >= 0) ui('beatgrid').querySelectorAll(`.bt-cell[data-s="${sIdx}"]`).forEach(c => c.classList.add('ph'));
}
// click to toggle, drag to paint (beat grid); click / drag to place notes (melody: one note per step)
let paint = null;
ui('beatgrid').addEventListener('pointerdown', e => {
  const c = e.target.closest('.bt-cell'); if (!c || c.classList.contains('bt-num')) return;
  const i = +c.dataset.s, mel = e.target.closest('.mel-row'), row = e.target.closest('.bt-row[data-r]');
  e.preventDefault();
  if (mel) {                                                                  // melody: toggle this note; stack notes for a chord
    const r = BT.rows[SEL], lane = +mel.dataset.lane;
    paint = { on: !r.chords[i].includes(lane) };
    setNote(r, i, lane, paint.on); c.classList.toggle('on', paint.on);
    if (paint.on && !timer) audition(r, i);                                   // hear the whole chord of this step
    return;
  }
  if (!row) return;
  const r = BT.rows[+row.dataset.r];
  paint = { v: r.steps[i] ? 0 : 1, row: +row.dataset.r };
  setHit(r, i, paint.v); c.classList.toggle('on', !!paint.v);
  if (paint.v && !timer) audition(r, i);                                     // hear what you place
});
ui('beatgrid').addEventListener('pointerover', e => {
  if (!paint) return;
  const c = e.target.closest('.bt-cell'); if (!c || c.classList.contains('bt-num')) return;
  const i = +c.dataset.s;
  if (VIEW === 'melody') { const mel = e.target.closest('.mel-row'); if (mel) { setNote(BT.rows[SEL], i, +mel.dataset.lane, paint.on); c.classList.toggle('on', paint.on); } return; }
  const row = e.target.closest('.bt-row[data-r]'); if (!row || +row.dataset.r !== paint.row) return;
  setHit(BT.rows[paint.row], i, paint.v); c.classList.toggle('on', !!paint.v);
});
addEventListener('pointerup', () => { if (paint) { paint = null; beatSave(); if (VIEW === 'grid') renderGrid(); } });
ui('beatgrid').addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  if (b.dataset.a === 'grid') { VIEW = 'grid'; renderGrid(); renderSel(); return; }
  const row = e.target.closest('.bt-row[data-r]'); if (!row) return;
  const ri = +row.dataset.r;
  if (b.dataset.a === 'select') { SEL = ri; renderGrid(); renderSel(); flyToSound(libGet(BT.rows[ri].sid)); return; }
  if (b.dataset.a === 'mute') BT.rows[ri].mute = !BT.rows[ri].mute;
  if (b.dataset.a === 'solo') BT.rows[ri].solo = !BT.rows[ri].solo;
  if (b.dataset.a === 'del') { BT.rows.splice(ri, 1); if (SEL === ri) SEL = -1; else if (SEL > ri) SEL--; renderSel(); }
  beatSave(); renderGrid();
});
ui('bt-bpm').addEventListener('change', e => { BT.bpm = Math.max(40, Math.min(240, Math.round(+e.target.value || 120))); e.target.value = BT.bpm; beatSave(); });
ui('bt-less').onclick = () => setBars(BT.bars - 1);
ui('bt-more').onclick = () => setBars(BT.bars + 1);
ui('bt-clear').onclick = () => { if (BT.rows.some(r => r.steps.some(Boolean)) && !confirm('Clear all hits and notes?')) return; BT.rows.forEach(r => { r.steps.fill(0); r.chords = r.chords.map(() => []); }); beatSave(); renderGrid(); };

// ---------------------------------------------------------------- demo beat (data/presets/earth-beat)
// Five sounds rendered with this app from real places and settings (see each sound's ↗ map / 🎹 Keys), stored as 16-bit
// audio next to the site, plus the pattern. Loading adds the sounds to the library (once) and replaces the beat.
async function loadDemo() {
  const base = 'data/presets/earth-beat/', btn = ui('bt-demo');
  if (BT.rows.some(r => r.steps.some(Boolean)) && !confirm('Replace your current beat with the demo beat? Your saved sounds stay in the library.')) return;
  await busy(btn, async () => {
    const P = await (await fetch(base + 'preset.json')).json();
    let k = 0;
    for (const s of P.sounds) {
      if (libGet(s.id)) continue;
      const i16 = new Int16Array(await (await fetch(base + s.file)).arrayBuffer());
      const { file, ...meta } = s, item = { ...meta, audio: Float32Array.from(i16, v => v / 32768), created: Date.now() + k++, v: 1 };
      await libPut(item); LIB.items.push(item);
    }
    if (beatTimer()) beatStop();
    BT.bpm = P.bpm; BT.bars = P.bars; BT.rows = P.rows.map(r => fixRow(JSON.parse(JSON.stringify(r))));
    SEL = -1; VIEW = 'grid'; beatSave(); renderLib(); renderGrid(); renderSel(); libBadge();
    toast(`★ ${P.name}: ${P.description}`);
    flyToSound(libGet(P.sounds[P.sounds.length - 1].id));
  });
}
const beatTimer = () => timer;
ui('bt-demo').onclick = loadDemo;
ui('beatgrid').addEventListener('click', e => { if (e.target.closest('[data-a=demo]')) loadDemo(); });

// ---------------------------------------------------------------- export: beat as WAV (offline, seamless loop)
async function bounce(sr = 48000) {
  const L = nSteps() * stepDur(), n = Math.round(L * sr);
  const oc = new OfflineAudioContext(1, 2 * n, sr), h = {};       // two passes; keep the second, so tails wrap into the loop
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < nSteps(); i++)
    BT.rows.forEach((r, ri) => { if (audible(r) && r.steps[i]) hit(oc, oc.destination, r, ri, (pass * nSteps() + i) * stepDur(), h, i); });
  const x = (await oc.startRendering()).getChannelData(0).slice(n, 2 * n);
  normalize(x);
  return { x, sr, root: 60, loop: true, n, seconds: L, bpm: BT.bpm, meta: { title: `Rumbles of the Earth - beat ${BT.bars} bars ${BT.bpm} bpm` } };
}
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
async function busy(btn, f) { const l = btn.textContent; btn.disabled = true; btn.textContent = '… working'; try { await f(); } catch (e) { toast(e.message); console.error(e); } btn.disabled = false; btn.textContent = l; }
ui('bt-wav').onclick = () => busy(ui('bt-wav'), async () => {
  if (!BT.rows.length) throw new Error('the beat is empty');
  download(wavFile(await bounce(), 24), `rumbles_beat_${BT.bars}bars_${BT.bpm}bpm.wav`);
});

// ---------------------------------------------------------------- export: MIDI file (one track per row) + ZIP
// Notes at the sound's root note + row pitch (+ melody), so a sampler that reads the root from the WAV (smpl chunk)
// plays them exactly as in Studio. 96 ticks per quarter, a 16th = 24 ticks.
function midiFile() {
  const PPQ = 96, T16 = PPQ / 4, vlq = n => { const b = [n & 127]; while ((n >>= 7)) b.unshift((n & 127) | 128); return b; };
  const str = t => [...new TextEncoder().encode(t)];
  const u32 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255], u16 = n => [(n >> 8) & 255, n & 255];
  const track = ev => { const body = []; let now = 0;
    ev.sort((a, b) => a.t - b.t || a.o - b.o).forEach(e => { body.push(...vlq(e.t - now), ...e.d); now = e.t; });
    body.push(0, 0xFF, 0x2F, 0); return [...str('MTrk'), ...u32(body.length), ...body]; };
  const us = Math.round(60e6 / BT.bpm), N = nSteps(), title = str('Rumbles of the Earth beat');
  const tracks = [track([{ t: 0, o: 0, d: [0xFF, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255] },
                         { t: 0, o: 0, d: [0xFF, 0x58, 4, 4, 2, 24, 8] }, { t: 0, o: 0, d: [0xFF, 0x03, ...vlq(title.length), ...title] }])];
  BT.rows.forEach((r, ri) => {
    const s = libGet(r.sid), ch = ri % 16, vel = Math.max(1, Math.round(r.vol * 127));
    const name = str(`${String(ri + 1).padStart(2, '0')} ${s ? s.name : 'sound'}`.replace(/·/g, '-').replace(/[^\x20-\x7E]/g, '?')).slice(0, 60);
    const ev = [{ t: 0, o: 0, d: [0xFF, 0x03, ...vlq(name.length), ...name] }];
    const on = r.steps.map((v, i) => v && !r.mute ? i : -1).filter(i => i >= 0);
    on.forEach((i, k) => {
      const next = k + 1 < on.length ? on[k + 1] : N, ringSteps = s ? Math.ceil(s.seconds * 2 ** (-r.pitch / 12) / stepDur()) : 1;
      const len = r.len === 'step' ? 1 : r.len === 'cut' ? next - i : Math.min(ringSteps, N - i);
      for (const lane of (r.melody && r.chords[i].length ? r.chords[i] : [0])) {             // chords: one note each
        const note = Math.max(0, Math.min(127, (s ? s.root : 60) + r.pitch + lane));
        ev.push({ t: i * T16, o: 1, d: [0x90 | ch, note, vel] }, { t: (i + len) * T16 - 1, o: 0, d: [0x80 | ch, note, 0] });
      }
    });
    tracks.push(track(ev));
  });
  const hdr = [...str('MThd'), ...u32(6), ...u16(1), ...u16(tracks.length), ...u16(PPQ)];
  return new Uint8Array([...hdr, ...tracks.flat()]);
}
// minimal ZIP writer/reader (stored, no compression)
const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = u8 => { let c = ~0; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
function zip(files) {
  const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = f.data, crc = crc32(data), h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
    parts.push(new Uint8Array(h.buffer), name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    cen.push(new Uint8Array(c.buffer), name); off += 30 + name.length + data.length;
  }
  const cenLen = cen.reduce((a, p) => a + p.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cenLen, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...cen, new Uint8Array(e.buffer)], { type: 'application/zip' });
}
function unzip(buf) {                                             // reads stored entries (as written by zip())
  const dv = new DataView(buf), out = {}, dec = new TextDecoder(); let p = 0;
  while (p + 30 <= buf.byteLength && dv.getUint32(p, true) === 0x04034b50) {
    if (dv.getUint16(p + 8, true) !== 0) throw new Error('compressed ZIP entries are not supported – use a library file exported here');
    const n = dv.getUint32(p + 18, true), nl = dv.getUint16(p + 26, true), xl = dv.getUint16(p + 28, true);
    out[dec.decode(new Uint8Array(buf, p + 30, nl))] = new Uint8Array(buf, p + 30 + nl + xl, n); p += 30 + nl + xl + n;
  }
  return out;
}
const safe = t => t.replace(/[^\p{L}\p{N} ._-]+/gu, '_').replace(/\s+/g, ' ').trim().slice(0, 60);
const wavBytes = async s => new Uint8Array(await wavFile({ x: s.audio, sr: s.sr, root: s.root, loop: s.loop, n: s.audio.length, seconds: s.seconds,
  meta: { ...s.meta, title: s.name } }, 24).arrayBuffer());
ui('bt-daw').onclick = () => busy(ui('bt-daw'), async () => {
  if (!BT.rows.length) throw new Error('the beat is empty');
  const files = [{ name: 'beat.mid', data: midiFile() }, { name: 'beat.wav', data: new Uint8Array(await wavFile(await bounce(), 24).arrayBuffer()) }];
  const lines = [`Rumbles of the Earth – beat, ${BT.bars} bar${BT.bars > 1 ? 's' : ''} at ${BT.bpm} BPM (4/4)`, '',
    'beat.wav   the whole loop, rendered (loops seamlessly)', 'beat.mid   one MIDI track per row; notes at the sound\'s root note + row pitch (+ melody)', '', 'Tracks:'];
  for (const [ri, r] of BT.rows.entries()) {
    const s = libGet(r.sid); if (!s) continue;
    const fn = `sounds/${String(ri + 1).padStart(2, '0')} ${safe(s.name)}.wav`;
    files.push({ name: fn, data: await wavBytes(s) });
    lines.push(`  ${ri + 1}. ${s.name}  ->  ${fn}  (root ${midiName(s.root)}, pitch ${r.pitch >= 0 ? '+' : ''}${r.pitch}, volume ${Math.round(r.vol * 100)} %` +
      `, envelope A ${r.env.a} s D ${r.env.d} s S ${r.env.s} R ${r.env.r} s${r.melody ? ', melody' : ''}${r.mute ? ', muted' : ''})`);
  }
  lines.push('', 'Load each sound into a sampler (it reads the root note and loop from the WAV) on the MIDI track of the same number.');
  files.push({ name: 'README.txt', data: new TextEncoder().encode(lines.join('\n')) });
  download(zip(files), `rumbles_beat_${BT.bars}bars_${BT.bpm}bpm.zip`);
});

// ---------------------------------------------------------------- library backup: export / import
ui('lib-export').onclick = () => busy(ui('lib-export'), async () => {
  if (!LIB.items.length) throw new Error('the library is empty');
  const files = [{ name: 'library.json', data: new TextEncoder().encode(JSON.stringify({ app: 'rumbles-of-the-earth', version: 1,
    sounds: LIB.items.map(({ audio, ...m }) => ({ ...m, file: `sounds/${m.id}.f32` })), beat: BT }, null, 1)) }];
  for (const s of LIB.items) files.push({ name: `sounds/${s.id}.f32`, data: new Uint8Array(s.audio.buffer.slice(0)) });
  download(zip(files), `rumbles_library_${new Date().toISOString().slice(0, 10)}.zip`);
});
ui('lib-import').onclick = () => ui('lib-file').click();
ui('lib-file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const z = unzip(await f.arrayBuffer()), lib = JSON.parse(new TextDecoder().decode(z['library.json']));
    let added = 0;
    for (const m of lib.sounds) {
      if (libGet(m.id) || !z[m.file]) continue;
      const { file, ...meta } = m, audio = new Float32Array(z[file].slice().buffer);
      const item = { ...meta, audio }; await libPut(item); LIB.items.push(item); added++;
    }
    if (lib.beat && !BT.rows.length && confirm('Also load the beat saved in this file?')) { Object.assign(BT, lib.beat); BT.rows.forEach(fixRow); beatSave(); }
    LIB.items.sort((a, b) => a.created - b.created); renderLib(); renderGrid(); renderSel(); libBadge();
    toast(`Imported ${added} sound${added === 1 ? '' : 's'}`);
  } catch (err) { toast('Import failed: ' + err.message); console.error(err); }
};

// ---------------------------------------------------------------- MIDI keyboard → Keys (Web MIDI: Chrome, Edge)
ui('midi-btn').onclick = async () => {
  if (!navigator.requestMIDIAccess) { toast('This browser has no Web MIDI (use Chrome or Edge)'); return; }
  try {
    const acc = await navigator.requestMIDIAccess();
    const bind = () => { let n = 0; for (const inp of acc.inputs.values()) { inp.onmidimessage = onMidi; n++; }
      const names = [...acc.inputs.values()].map(i => i.name).join(', ');
      ui('midi-btn').classList.toggle('on', n > 0); ui('midi-btn').title = n ? `MIDI: ${names}` : 'no MIDI device found';
      toast(n ? `MIDI connected: ${names}` : 'No MIDI device found – plug one in and press again'); };
    acc.onstatechange = bind; bind();
  } catch (err) { toast('MIDI not allowed: ' + err.message); }
};
function onMidi(e) {
  const [st, note, vel] = e.data, cmd = st & 0xF0;
  if (uiMode === 'beat') { if (cmd === 0x90 && vel > 0) { const r = BT.rows[(note - 36) % Math.max(1, BT.rows.length)]; if (r) audition(r); } return; }
  if (uiMode !== 'keys') return;
  const semi = note - rootMidi();
  if (cmd === 0x90 && vel > 0) noteOn(semi); else if (cmd === 0x80 || (cmd === 0x90 && vel === 0)) noteOff(semi);
}

libLoad();
window.RUMBLES_BEAT = { BT, LIB, hit, bounce, midiFile };                // for debugging and tests
})();
