// audio.js — WebAudio synthesized engine, effects and music. No audio files.
// Everything is created lazily on the first user gesture (browser policy).

export function createAudio() {
  let ctx = null;
  let master = null;
  let engineOsc = null;
  let engineOsc2 = null;
  let engineGain = null;
  let engineFilter = null;
  let screechGain = null;
  let musicGain = null;
  let musicTimer = null;
  let musicStep = 0;
  let muted = false;

  const AC = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;

  function unlock() {
    if (!AC) return;
    try {
      if (!ctx) {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = muted ? 0 : 0.9;
        master.connect(ctx.destination);
        buildEngine();
        buildScreech();
        musicGain = ctx.createGain();
        musicGain.gain.value = 0.16;
        musicGain.connect(master);
      }
      if (ctx.state === 'suspended') ctx.resume();
    } catch (e) {
      ctx = null;
    }
  }

  function buildEngine() {
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc2 = ctx.createOscillator();
    engineOsc2.type = 'square';
    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 900;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0.0;
    engineOsc.connect(engineFilter);
    engineOsc2.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(master);
    engineOsc.start();
    engineOsc2.start();
  }

  function buildScreech() {
    const len = ctx.sampleRate * 1;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2400;
    bp.Q.value = 2;
    screechGain = ctx.createGain();
    screechGain.gain.value = 0;
    src.connect(bp);
    bp.connect(screechGain);
    screechGain.connect(master);
    src.start();
  }

  function blip(freq, dur, type, vol, slideTo) {
    if (!ctx || muted) return;
    try {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type || 'square';
      o.frequency.value = freq;
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), ctx.currentTime + dur);
      g.gain.setValueAtTime(vol || 0.2, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
      o.connect(g);
      g.connect(master);
      o.start();
      o.stop(ctx.currentTime + dur + 0.02);
    } catch (e) { /* ignore */ }
  }

  function noiseBurst(dur, freq, vol) {
    if (!ctx || muted) return;
    try {
      const len = Math.floor(ctx.sampleRate * dur);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'lowpass';
      bp.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = vol;
      src.connect(bp);
      bp.connect(g);
      g.connect(master);
      src.start();
    } catch (e) { /* ignore */ }
  }

  // cheerful arpeggio: Cmaj7 - Am7 - Fmaj7 - G7, 8th notes
  const CHORDS = [
    [261.6, 329.6, 392.0, 493.9],
    [220.0, 261.6, 329.6, 440.0],
    [174.6, 220.0, 261.6, 349.2],
    [196.0, 246.9, 293.7, 392.0],
  ];
  const BASS = [130.8, 110.0, 87.3, 98.0];

  function startMusic() {
    if (!ctx || musicTimer) return;
    musicStep = 0;
    musicTimer = setInterval(() => {
      if (!ctx || muted) return;
      try {
        const step = musicStep++;
        const chord = CHORDS[Math.floor(step / 8) % CHORDS.length];
        const note = chord[step % 4];
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = step % 2 === 0 ? 'triangle' : 'square';
        o.frequency.value = note * (step % 8 >= 4 ? 2 : 1);
        const t = ctx.currentTime;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.12, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
        o.connect(g);
        g.connect(musicGain);
        o.start(t);
        o.stop(t + 0.2);
        if (step % 8 === 0) {
          const b = ctx.createOscillator();
          const bg = ctx.createGain();
          b.type = 'sine';
          b.frequency.value = BASS[Math.floor(step / 8) % BASS.length];
          const t2 = ctx.currentTime;
          bg.gain.setValueAtTime(0.0001, t2);
          bg.gain.exponentialRampToValueAtTime(0.22, t2 + 0.03);
          bg.gain.exponentialRampToValueAtTime(0.001, t2 + 0.5);
          b.connect(bg);
          bg.connect(musicGain);
          b.start(t2);
          b.stop(t2 + 0.55);
        }
      } catch (e) { /* ignore */ }
    }, 165);
  }

  function stopMusic() {
    if (musicTimer) {
      clearInterval(musicTimer);
      musicTimer = null;
    }
  }

  return {
    unlock: unlock,
    get muted() { return muted; },
    toggleMute: function () {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.9;
      return muted;
    },
    setEngine: function (speedRatio, drifting, boosting) {
      if (!ctx || !engineOsc) return;
      const r = Math.max(0, Math.min(1, speedRatio));
      const f = 62 + r * 150 + (boosting ? 55 : 0);
      try {
        engineOsc.frequency.setTargetAtTime(f, ctx.currentTime, 0.06);
        engineOsc2.frequency.setTargetAtTime(f * 0.5 + 2, ctx.currentTime, 0.06);
        engineFilter.frequency.setTargetAtTime(500 + r * 1600, ctx.currentTime, 0.1);
        engineGain.gain.setTargetAtTime(0.05 + r * 0.075, ctx.currentTime, 0.08);
        screechGain.gain.setTargetAtTime(drifting ? 0.05 : 0, ctx.currentTime, 0.05);
      } catch (e) { /* ignore */ }
    },
    engineOff: function () {
      if (!ctx || !engineGain) return;
      try {
        engineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
        screechGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
      } catch (e) { /* ignore */ }
    },
    beep: function (final) { blip(final ? 880 : 440, final ? 0.5 : 0.18, 'square', 0.25); },
    go: function () { blip(880, 0.4, 'square', 0.3); blip(1320, 0.3, 'square', 0.2); },
    boost: function () { noiseBurst(0.5, 3000, 0.3); blip(220, 0.45, 'sawtooth', 0.2, 660); },
    driftBoost: function (charge) { noiseBurst(0.3 + charge * 0.3, 2600, 0.25); blip(300, 0.4, 'sawtooth', 0.18, 700 + charge * 300); },
    pad: function () { blip(500, 0.25, 'square', 0.18, 900); },
    roulette: function () { blip(700, 0.07, 'square', 0.12); },
    itemGet: function () { blip(660, 0.09, 'square', 0.2); blip(990, 0.14, 'square', 0.2); },
    throw: function () { blip(400, 0.2, 'triangle', 0.22, 180); },
    hit: function () { noiseBurst(0.35, 500, 0.5); blip(120, 0.3, 'sawtooth', 0.3, 50); },
    bump: function () { noiseBurst(0.12, 900, 0.25); },
    shieldUp: function () { blip(520, 0.2, 'sine', 0.25, 780); },
    shieldBreak: function () { noiseBurst(0.25, 1800, 0.3); blip(300, 0.25, 'square', 0.2, 120); },
    shieldPop: function () { blip(340, 0.18, 'sine', 0.22, 140); },
    surge: function () { blip(440, 0.5, 'sawtooth', 0.22, 1760); noiseBurst(0.6, 4000, 0.2); },
    finalLap: function () { blip(523, 0.15, 'square', 0.22); blip(784, 0.25, 'square', 0.22); },
    fanfare: function () {
      const notes = [523, 659, 784, 1047, 784, 1047];
      notes.forEach((f, i) => setTimeout(() => blip(f, 0.3, 'square', 0.24), i * 130));
    },
    startMusic: startMusic,
    stopMusic: stopMusic,
  };
}
