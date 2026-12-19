// Render the demo-beat sounds with the app itself (keys mode, sampler settings from the permalink) → int16 files.
const fs = require('fs');
// usage: python3 -m http.server 8000 (repo root), then  APP=http://localhost:8000/ node tools/render_demo_beat.js
// (needs the playwright package); the pattern itself lives in data/presets/earth-beat/preset.json
const { chromium: C } = require('playwright');
const OUT = __dirname + '/../data/presets/earth-beat/', APP = process.env.APP || 'http://localhost:8000/';
// sp = type, root, lenmode, seconds, bpm, bars, loop, attack, decay, sustain, release, lowpass(0..1), resonance, format, width
const SOUNDS = [
  { id: 'demo-kick',  name: 'Kick · Great Sand Sea rumble',   hash: 'v=area&c=25.5,26,8.5&b=esri&f=rgb&ap=40,0.3,1.5,0&sp=noise,36,sec,0.5,120,2,0,0.002,0.16,0,0.06,0.28,7,48000-24,0.1606&m=keys' },
  { id: 'demo-snare', name: 'Snare · Manhattan hiss',          hash: 'v=area&c=-73.985,40.758,15&b=esri&f=rgb&ap=40,0.3,1.5,0&sp=noise,36,sec,0.3,120,2,0,0.001,0.11,0,0.07,0.86,1.2,48000-24,0.1606&m=keys' },
  { id: 'demo-hat',   name: 'Hi-hat · Tokyo close-up',         hash: 'v=area&c=139.767,35.681,17&b=esri&f=rgb&ap=40,0.3,2.6,0&sp=noise,36,sec,0.12,120,2,0,0.001,0.035,0,0.03,1,0.7,48000-24,0.1606&m=keys' },
  { id: 'demo-bass',  name: 'Bass · Alxa desert (Badain Jaran), harmonics', hash: 'v=area&c=102.4,39.8,6&b=esri&f=rgb&ap=40,0.3,1.5,1&sp=pad,48,sec,2,120,2,1,0.005,0.3,0.9,0.1,0.5,1.2,48000-24,0.1606&m=keys' },
  { id: 'demo-lead',  name: 'Melody · Alps harmonics',         hash: 'v=area&c=7.66,45.98,11&b=esri&f=rgb&ap=40,0.3,1.5,1&sp=pad,48,sec,2,120,2,1,0.03,0.3,0.7,0.3,0.82,0.9,48000-24,0.1606&m=keys' },
];
(async () => {
  const b = await C.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const out = [];
  for (const s of SOUNDS) {
    const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
    p.on('pageerror', e => console.log('PAGEERROR', s.id, e.message));
    await p.goto(APP + '#' + s.hash); await p.waitForTimeout(9000);
    const r = await p.evaluate(async () => {
      const x = await renderSample();
      const i16 = new Int16Array(x.x.length); for (let i = 0; i < i16.length; i++) i16[i] = Math.max(-32768, Math.min(32767, Math.round(x.x[i] * 32767)));
      let bin = ''; const u8 = new Uint8Array(i16.buffer); for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
      return { b64: btoa(bin), sr: x.sr, root: x.root, loop: x.loop, seconds: x.seconds, meta: x.meta, uiMode, tab: window.RUMBLE_TAB, info: document.getElementById('fstatus')?.textContent || document.getElementById('ln-pinfo')?.textContent };
    });
    fs.writeFileSync(OUT + s.id + '.s16', Buffer.from(r.b64, 'base64'));
    console.log(`${s.id}: ${r.seconds} s, root ${r.root}, loop ${r.loop}, ${r.tab}/${r.uiMode} | ${r.info}`);
    out.push({ id: s.id, name: s.name, file: s.id + '.s16', sr: r.sr, root: r.root, loop: r.loop, seconds: r.seconds, recipe: '#' + s.hash, tab: r.tab, from: 'keys', meta: r.meta });
    await p.close();
  }
  fs.writeFileSync(OUT + 'sounds.json', JSON.stringify(out, null, 1));   // merge into preset.json (sounds) by hand
  await b.close();
})();
