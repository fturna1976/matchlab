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
  // Fütüristik açılış: yükselen sentez süpürmesi + parlak arpej + yumuşak "kilit" tonu
  function sweep(t0) {
    const c = ac(); const o = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    o.type = 'sawtooth'; o2.type = 'sawtooth'; o.frequency.setValueAtTime(110, t0); o.frequency.exponentialRampToValueAtTime(440, t0 + 1.1);
    o2.frequency.setValueAtTime(111.5, t0); o2.frequency.exponentialRampToValueAtTime(443, t0 + 1.1);
    f.type = 'lowpass'; f.Q.value = 8; f.frequency.setValueAtTime(300, t0); f.frequency.exponentialRampToValueAtTime(5200, t0 + 1.1);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.07, t0 + 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.35);
    o.connect(f); o2.connect(f); f.connect(g).connect(c.destination); o.start(t0); o2.start(t0); o.stop(t0 + 1.4); o2.stop(t0 + 1.4);
  }
  function ping(t0, fr, dur, vol) {
    const c = ac(); const o = c.createOscillator(), g = c.createGain(), d = c.createDelay(), fb = c.createGain();
    o.type = 'sine'; o.frequency.value = fr; d.delayTime.value = 0.13; fb.gain.value = 0.32;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(c.destination); g.connect(d); d.connect(fb).connect(d); d.connect(c.destination);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }
  const SFX = {
    get on() { return on; },
    toggle() { on = !on; try { localStorage.setItem('ml_sound', on ? 'on' : 'off'); } catch (e) {} if (on) SFX.intro(); return on; },
    intro() { go(() => { const t = now(); sweep(t); [659, 880, 988, 1319].forEach((fr, i) => ping(t + 0.55 + i * 0.11, fr, 0.5, 0.06)); ping(t + 1.15, 1760, 1.1, 0.05); ping(t + 1.15, 880, 1.2, 0.04); introDone = true; }); },
    whistle() {}, goal() {}, cheer() {}, // maç sırasında ses yok (bilerek)
    autoIntro() {
      if (!on) return; const c = ac(); if (!c) return;
      if (c.state === 'running') { SFX.intro(); return; }
      const once = () => { window.removeEventListener('pointerdown', once, true); if (!introDone) SFX.intro(); };
      window.addEventListener('pointerdown', once, true); setTimeout(() => window.removeEventListener('pointerdown', once, true), 6000);
    },
  };
  window.ML_SFX = SFX;
})();
