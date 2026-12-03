// audio.js — a tiny WebAudio engine note and a few blips. Sound is garnish: every call is
// wrapped so a browser that refuses audio before a key press still runs the game untouched.
'use strict';
var GG = (typeof window !== 'undefined' ? window : globalThis).G;

GG.sfx = {
  ctx: null, engine: null, gain: null, muted: false,

  init: function () {
    if (this.ctx || typeof AudioContext === 'undefined') return;
    try {
      this.ctx = new AudioContext();
      this.engine = this.ctx.createOscillator();
      this.engine.type = 'sawtooth';
      this.engine.frequency.value = 58;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 640;
      this.gain = this.ctx.createGain();
      this.gain.gain.value = 0;
      this.engine.connect(lp); lp.connect(this.gain); this.gain.connect(this.ctx.destination);
      this.engine.start();
    } catch (e) { this.ctx = null; }
  },

  tick: function (v, racing) {
    if (!this.ctx || !this.engine) return;
    try {
      const t = this.ctx.currentTime;
      this.engine.frequency.setTargetAtTime(56 + Math.abs(v) * 0.42, t, 0.05);
      const g = this.muted || !racing ? 0 : Math.min(0.045, Math.abs(v) / 640 * 0.05);
      this.gain.gain.setTargetAtTime(g, t, 0.08);
    } catch (e) { /* ignore */ }
  },

  blip: function (freq, dur, type) {
    if (!this.ctx || this.muted) return;
    try {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type || 'square';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.06, this.ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + dur);
      o.connect(g); g.connect(this.ctx.destination);
      o.start(); o.stop(this.ctx.currentTime + dur);
    } catch (e) { /* ignore */ }
  },

  fanfare: function () {
    const notes = [523, 659, 784, 1046];
    for (let i = 0; i < notes.length; i++) {
      const f = notes[i];
      setTimeout(function () { GG.sfx.blip(f, 0.22, 'triangle'); }, i * 140);
    }
  }
};
