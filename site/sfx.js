// MatchLab ses efektleri: dosya yok, tarayıcının ses motoruyla üretilir (Web Audio)
(function () {
  let ctx = null, on = true, introDone = false;
  try { on = localStorage.getItem('ml_sound') !== 'off'; } catch (e) {}
  const ac = () => { if (!ctx) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return null; ctx = new A(); } return ctx; };
  function noise(c, dur) { const b = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; const s = c.createBufferSource(); s.buffer = b; return s; }
  function crowd(t0, dur, peak, freq) {
    const c = ac(); if (!c) return; const n = noise(c, dur), f = c.createBiquadFilter(), g = c.createGain();
    f.type = 'bandpass'; f.frequency.value = freq || 850; f.Q.value = 0.6;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + dur * 0.45); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    n.connect(f).connect(g).connect(c.destination); n.start(t0); n.stop(t0 + dur);
  }
  function whistle(t0, dur) {
    const c = ac(); if (!c) return; const o = c.createOscillator(), lfo = c.createOscillator(), lg = c.createGain(), g = c.createGain();
    o.type = 'sine'; o.frequency.value = 2850; lfo.frequency.value = 34; lg.gain.value = 120;
    lfo.connect(lg).connect(o.frequency);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.16, t0 + 0.03); g.gain.setValueAtTime(0.16, t0 + dur - 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(c.destination); o.start(t0); lfo.start(t0); o.stop(t0 + dur); lfo.stop(t0 + dur);
  }
  const now = () => { const c = ac(); return c ? c.currentTime + 0.02 : 0; };
  const go = (fn) => { if (!on) return; const c = ac(); if (!c) return; if (c.state === 'suspended') c.resume().then(fn).catch(() => {}); else fn(); };
  // Yumuşak fütüristik açılış: hafif "whoosh", cam gibi parlayan akor, yankılı tek "ding". Sert tını yok (yalnızca sinüs).
  let rev = null;
  function reverb(c) {
    if (rev) return rev;
    const len = Math.floor(c.sampleRate * 1.8), ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    const cv = c.createConvolver(); cv.buffer = ir; const wet = c.createGain(); wet.gain.value = 0.45; cv.connect(wet).connect(c.destination);
    rev = cv; return rev;
  }
  function out(c, node) { node.connect(c.destination); node.connect(reverb(c)); }
  function whoosh(t0) {
    const c = ac(), n = noise(c, 1.1), f = c.createBiquadFilter(), g = c.createGain();
    f.type = 'bandpass'; f.Q.value = 1.2; f.frequency.setValueAtTime(350, t0); f.frequency.exponentialRampToValueAtTime(2600, t0 + 0.9);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.13, t0 + 0.45); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.05);
    n.connect(f).connect(g); out(c, g); n.start(t0); n.stop(t0 + 1.1);
  }
  function pad(t0, freqs, dur, vol) {
    const c = ac(), g = c.createGain(), lp = c.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 2400;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    for (const fr of freqs) for (const dt of [-3, 3]) { const o = c.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(fr * 0.985, t0); o.frequency.exponentialRampToValueAtTime(fr, t0 + 0.6); o.detune.value = dt; o.connect(lp); o.start(t0); o.stop(t0 + dur + 0.05); }
    lp.connect(g); out(c, g);
  }
  function ding(t0, fr, vol) {
    const c = ac(), o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain();
    o.type = 'sine'; o.frequency.value = fr; o2.type = 'sine'; o2.frequency.value = fr * 2.01;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.3);
    o.connect(g); o2.connect(g); out(c, g); o.start(t0); o2.start(t0); o.stop(t0 + 1.35); o2.stop(t0 + 1.35);
  }
  const SFX = {
    get on() { return on; },
    toggle() { on = !on; try { localStorage.setItem('ml_sound', on ? 'on' : 'off'); } catch (e) {} if (on) SFX.intro(); return on; },
    intro() { go(() => { const t = now(); whoosh(t); pad(t + 0.25, [392, 587.3, 784], 2.2, 0.125); ding(t + 0.85, 1174.7, 0.13); ding(t + 1.05, 1568, 0.085); introDone = true; }); },
    whistle() {}, goal() {}, cheer() {}, // maç sırasında ses yok (bilerek)
    needsTap() { if (!on) return false; const c = ac(); return !!c && c.state !== 'running'; },
    start() { const c = ac(); if (c) { try { const b = c.createBuffer(1, 1, 22050), s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0); } catch (e) {} } SFX.intro(); },
    // iPhone/Safari sesi ancak bir dokunuştan sonra açar: açılışta çalamazsa ilk dokunuşta (zaman sınırı yok) bir kez çalar.
    autoIntro() {
      if (!on) return; const c = ac(); if (!c) return;
      if (c.state === 'running') { SFX.intro(); return; }
      const EV = ['touchend', 'click', 'keydown'];
      const once = () => {
        EV.forEach((e) => window.removeEventListener(e, once, true));
        try { const b = c.createBuffer(1, 1, 22050), s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0); } catch (e) {} // iOS ses kilidini açar
        if (!introDone) SFX.intro();
      };
      EV.forEach((e) => window.addEventListener(e, once, true));
    },
  };
  window.ML_SFX = SFX;
})();
