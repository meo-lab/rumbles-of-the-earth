// ================================================================ Introduction tour
// Shown once on the first visit (and from the ? button): a welcome card, then short steps that point at the real
// controls (the rest of the screen is dimmed, everything stays clickable so you can try it), through Explore → Keys →
// Studio. The tour switches modes itself and restores the user's mode and tab at the end.

(() => {
const SEEN = 'rumbles-intro-seen';
// the ground-to-pitch scale with the current mapping (Keys → Sound design can change it)
const scale = () => [[100e3, '100 km'], [1e3, '1 km'], [10, '10 m']].map(([m, t]) => { const f = audioOfK(1 / m);
  return `<span><b>${t}</b> → ${f >= 1000 ? (f / 1000).toFixed(1) + ' kHz' : Math.round(f) + ' Hz'}</span>`; }).join('');
const STEPS = [
  { card: 'welcome' },
  { sel: '#roi', mode: 'explore', tab: 'area', kicker: '1 · Explore', title: 'Listen to a place',
    text: () => `The square becomes sound: every size of pattern on the ground gets its own pitch.
      <div class="ic-scale">${scale()}</div>
      <b>Zoom out</b> for the deep rumble of large shapes, <b>zoom in</b> for the bright hiss of fine details.` },
  { sel: '#fieldchips', mode: 'explore', tab: 'area', kicker: '1 · Explore', title: 'Pick a field',
    text: 'A satellite image, land cover, temperature – or AI Earth embeddings. Then <b>▶ Listen</b>.' },
  { sel: '#lnmode-explore', mode: 'explore', tab: 'line', kicker: '1 · Explore · Line', title: 'Travel along a line',
    text: 'Draw a line with ✎ on the map, then choose how it sounds:<br><b>Fly-over</b> – a point travels, the pitch follows the land.<br><b>Waveform</b> – the whole line becomes one tone.<br><b>Rhythm</b> – only its strongest repeating pattern.' },
  { sel: '#tab-area .libsave', mode: 'explore', tab: 'area', kicker: '1 · Explore', title: 'Keep what you like',
    text: '<b>♥ Save</b> puts the sound in your library.' },
  { sel: '.kbdwrap', mode: 'keys', tab: 'area', kicker: '2 · Keys', title: 'Play it',
    text: 'Your sound on a keyboard. <b>Harmonics</b> picks single notes out of the Earth’s noise – watch the map change.' },
  { sel: '#sampler .env', mode: 'keys', tab: 'area', kicker: '2 · Keys', title: 'Shape it',
    text: 'Attack, decay, sustain, release, filter, length – then <b>♥ Save</b> it, or export a WAV for your own sampler.' },
  { sel: '#bt-demo', mode: 'beat', kicker: '3 · Studio', title: 'Make a beat',
    text: 'Your saved sounds become rows; click the grid, press play, export. Start with the <b>demo beat</b>.' },
  { card: 'end', mode: 'explore', tab: 'area' },
];

const shade = document.createElement('div'); shade.id = 'intro-spot'; shade.hidden = true;
const card = document.createElement('div'); card.id = 'intro-card'; card.hidden = true; card.setAttribute('role', 'dialog');
document.body.append(shade, card);
let i = 0, restore = null, onKey = null;

function place(el) {
  const pad = 6, vw = innerWidth, vh = innerHeight;
  if (!el) { shade.hidden = true; card.classList.add('center'); card.style.left = card.style.top = ''; return; }
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const r = el.getBoundingClientRect();
  Object.assign(shade.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + 2 * pad + 'px', height: r.height + 2 * pad + 'px' });
  shade.hidden = false; card.classList.remove('center');
  const cw = card.offsetWidth, ch = card.offsetHeight, gap = 14;
  // beside the target if there is room (left of the panel, right of the map), else below / above
  let x, y;
  if (r.left - cw - gap > 8) { x = r.left - cw - gap; y = r.top; }
  else if (r.right + cw + gap < vw - 8) { x = r.right + gap; y = r.top; }
  else { x = r.left + r.width / 2 - cw / 2; y = r.bottom + gap + ch < vh ? r.bottom + gap : r.top - gap - ch; }
  card.style.left = Math.max(8, Math.min(vw - cw - 8, x)) + 'px';
  card.style.top = Math.max(8, Math.min(vh - ch - 8, y)) + 'px';
}

function show(k) {
  i = Math.max(0, Math.min(STEPS.length - 1, k));
  const s = STEPS[i], n = STEPS.length - 2;
  if (s.mode && s.mode !== uiMode) setUIMode(s.mode, false);
  if (s.tab && window.RUMBLE_TAB !== s.tab) setTab(s.tab);
  if (s.card === 'welcome') card.innerHTML = `
    <div class="ic-title">Rumbles of the <span>Earth</span></div>
    <p>Our planet is made of spatial fields – terrain, land cover, temperature. Their patterns have frequencies.<br><b>Here you can hear them.</b></p>
    <div class="ic-flow"><span>🔎 Explore</span><i>→</i><span>🎹 Keys</span><i>→</i><span>🥁 Studio</span></div>
    <div class="ic-btns"><button data-a="skip">Skip</button><button data-a="next" class="ic-go">Show me how · 1 min</button></div>`;
  else if (s.card === 'end') card.innerHTML = `
    <div class="ic-title">Go and find the <span>rumbles of the Earth</span></div>
    <p>Deserts rumble, cities hiss, mountains sing. The <b>?</b> next to the title brings this tour back.</p>
    <label class="ic-check"><input type="checkbox" id="intro-never" checked> Don’t show this again</label>
    <div class="ic-btns"><button data-a="back">Back</button><button data-a="done" class="ic-go">Start exploring</button></div>`;
  else card.innerHTML = `
    <div class="ic-kicker">${s.kicker}</div><div class="ic-title">${s.title}</div><p>${typeof s.text === 'function' ? s.text() : s.text}</p>
    <div class="ic-btns"><span class="ic-dots">${Array.from({ length: n }, (_, j) => `<i class="${j === i - 1 ? 'on' : ''}"></i>`).join('')}</span>
      <button data-a="skip" class="ic-quiet">Skip</button><button data-a="back">Back</button><button data-a="next" class="ic-go">Next</button></div>`;
  card.hidden = false;
  // wait one frame so mode / tab switches have laid out before measuring the target
  const el = s.sel ? document.querySelector(s.sel) : null;
  el?.closest('details')?.setAttribute('open', '');                 // a collapsed section: open it to show the target
  requestAnimationFrame(() => requestAnimationFrame(() => place(el)));
}

function open() {
  if (!card.hidden) return;
  restore = { mode: uiMode, tab: window.RUMBLE_TAB };
  onKey = e => {                                                    // the tour owns arrows, Enter and Esc while it is open
    if (['ArrowRight', 'Enter'].includes(e.key)) { e.preventDefault(); e.stopPropagation(); i === STEPS.length - 1 ? close(true) : show(i + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); show(i - 1); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
  };
  addEventListener('keydown', onKey, true);
  addEventListener('resize', reflow);
  show(0);
}
function close(remember) {
  const never = card.querySelector('#intro-never');
  if (remember && (!never || never.checked)) { try { localStorage.setItem(SEEN, '1'); } catch (e) {} }
  card.hidden = true; shade.hidden = true;
  removeEventListener('keydown', onKey, true); removeEventListener('resize', reflow);
  if (restore) { if (restore.tab && restore.tab !== window.RUMBLE_TAB) setTab(restore.tab); setUIMode(restore.mode, false); restore = null; }
}
const reflow = () => { const s = STEPS[i]; place(s.sel ? document.querySelector(s.sel) : null); };
card.addEventListener('click', e => {
  const a = e.target.closest('button')?.dataset.a; if (!a) return;
  if (a === 'next') show(i + 1); else if (a === 'back') show(i - 1);
  else if (a === 'skip') close(true); else if (a === 'done') close(true);
});

// ? button next to the title
const help = document.createElement('button');
help.id = 'intro-help'; help.textContent = '?'; help.title = 'How does this work?'; help.setAttribute('aria-label', 'Introduction');
document.querySelector('.head h1').appendChild(help);
help.onclick = open;

// first visit: open once the map is there
let seen = false; try { seen = !!localStorage.getItem(SEEN); } catch (e) {}
if (!seen) { const go = () => setTimeout(open, 900); map.loaded() ? go() : map.once('load', go); }
window.rumblesIntro = open;
})();
