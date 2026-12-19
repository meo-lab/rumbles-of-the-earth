// ================================================================ shared audio engine
// One AudioContext for the whole app (Area and Line tabs), one master volume, one sound at a time,
// and the iOS workarounds in one place.
const Engine = (() => {
  let ctx = null, master = null, owner = null, ownerStop = null, volume = 0.6;
  const listeners = new Set();

  // iOS mutes Web Audio when the ringer switch is on silent. Two workarounds:
  // (1) Safari 17+: declare the page as media playback; (2) older iOS: playing an
  // <audio> element (even silent) switches the session to the playback category.
  const silentLoop = new Audio(URL.createObjectURL(new Blob([(() => {
    const n = 4000, dv = new DataView(new ArrayBuffer(44 + n * 2));   // 0.5 s of silence @ 8 kHz
    const ws = (o, t) => [...t].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
    ws(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); ws(8, 'WAVEfmt '); dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, 8000, true);
    dv.setUint32(28, 16000, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    ws(36, 'data'); dv.setUint32(40, n * 2, true);
    return dv;
  })()], { type: 'audio/wav' })));
  silentLoop.loop = true;
  silentLoop.setAttribute('playsinline', '');

  const notify = () => listeners.forEach(f => f());

  // Must be called synchronously inside a user gesture (tap/click) the first time.
  function ensure() {
    if (!ctx) {
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = volume;
      master.connect(ctx.destination);
      ctx.onstatechange = notify;
    }
    silentLoop.play().catch(() => {});
    if (ctx.state !== 'running') ctx.resume().then(notify).catch(notify);
    notify();
    return ctx;
  }
  // Take over the speaker: whoever was playing before is asked to stop.
  function claim(name, stopFn) {
    if (owner && owner !== name && ownerStop) { const f = ownerStop; ownerStop = null; f(); }
    owner = name; ownerStop = stopFn;
  }
  function release(name) {
    if (owner === name) { owner = null; ownerStop = null; silentLoop.pause(); }
  }
  function setVolume(v) {
    volume = v;
    if (master) master.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
  }
  function status() {
    return ctx ? `audio: ${ctx.state}, ${(ctx.sampleRate / 1000).toFixed(1)} kHz` : 'audio: off';
  }
  // iOS can 'interrupt' the context (calls, app switch); try to come back
  document.addEventListener('visibilitychange', () => {
    if (owner && ctx && document.visibilityState === 'visible' && ctx.state !== 'running') ctx.resume();
  });
  return {
    ensure, claim, release, setVolume, status,
    onChange: f => listeners.add(f),
    get ctx() { return ctx; }, get master() { return master; }, get owner() { return owner; },
  };
})();
