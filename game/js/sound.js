/* Racetrack sounds, synthesised with Web Audio (no sound files). */
(function (RT) {
  'use strict';
  let ctx = null, master = null;
  const S = { on: true };

  function audio() {
    if (!ctx) {
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = 0.35; master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, dur, { type = 'square', vol = 0.3, slide = 0, delay = 0 } = {}) {
    const a = audio(); if (!a) return;
    const t = a.currentTime + delay, o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }

  function noise(dur, vol = 0.4) {
    const a = audio(); if (!a) return;
    const n = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = a.createBufferSource(), g = a.createGain(), f = a.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 900;
    g.gain.value = vol; src.buffer = buf; src.connect(f); f.connect(g); g.connect(master); src.start();
  }

  const FX = {
    move:   () => tone(110, 0.16, { type: 'sawtooth', vol: 0.18, slide: 90 }),
    click:  () => tone(660, 0.05, { vol: 0.12 }),
    turn:   () => { tone(880, 0.08, { type: 'triangle', vol: 0.25 }); tone(1320, 0.1, { type: 'triangle', vol: 0.2, delay: 0.09 }); },
    crash:  () => { noise(0.45, 0.5); tone(90, 0.4, { type: 'sawtooth', vol: 0.2, slide: -50 }); },
    oil:    () => tone(300, 0.35, { type: 'sine', vol: 0.25, slide: -200 }),
    boost:  () => tone(300, 0.3, { type: 'square', vol: 0.15, slide: 700 }),
    lap:    () => [523, 659].forEach((f, i) => tone(f, 0.12, { type: 'triangle', vol: 0.25, delay: i * 0.1 })),
    finish: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.18, { type: 'triangle', vol: 0.28, delay: i * 0.12 })),
    lose:   () => [392, 330, 262].forEach((f, i) => tone(f, 0.22, { type: 'triangle', vol: 0.22, delay: i * 0.16 })),
    emote:  () => tone(1200, 0.06, { type: 'sine', vol: 0.2 })
  };

  S.play = name => { if (S.on && FX[name]) { try { FX[name](); } catch (e) { /* audio unavailable */ } } };
  S.unlock = () => { if (S.on) audio(); };
  RT.sound = S;
})(globalThis.RT || (globalThis.RT = {}));
