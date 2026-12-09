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
  const SFX = {
    get on() { return on; },
    toggle() { on = !on; try { localStorage.setItem('ml_sound', on ? 'on' : 'off'); } catch (e) {} if (on) SFX.whistle(1); return on; },
    intro() { go(() => { const t = now(); crowd(t, 2.2, 0.22, 700); whistle(t + 0.55, 0.32); whistle(t + 0.95, 0.7); introDone = true; }); },
    whistle(k) { go(() => { const t = now(); if (k === 3) { whistle(t, 0.35); whistle(t + 0.5, 0.35); whistle(t + 1, 0.9); } else if (k === 2) { whistle(t, 0.3); whistle(t + 0.42, 0.6); } else whistle(t, 0.55); }); },
    goal() { go(() => { const t = now(); crowd(t, 2.6, 0.5, 950); crowd(t + 0.1, 2.2, 0.25, 420); }); },
    cheer() { go(() => crowd(now(), 1.4, 0.18, 900)); },
    // Açılış: tarayıcı izin veriyorsa hemen, vermiyorsa ilk dokunuşta bir kez
    autoIntro() {
      if (!on) return; const c = ac(); if (!c) return;
      if (c.state === 'running') { SFX.intro(); return; }
      const once = () => { window.removeEventListener('pointerdown', once, true); if (!introDone) SFX.intro(); };
      window.addEventListener('pointerdown', once, true); setTimeout(() => window.removeEventListener('pointerdown', once, true), 8000);
    },
  };
  window.ML_SFX = SFX;
})();
