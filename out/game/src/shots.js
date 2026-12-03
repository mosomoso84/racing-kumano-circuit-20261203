// shots.js — the four deterministic screenshots, and nothing else. Each shot is a time in
// the seeded simulation; the harness opens index.html?shot=<name>&seed=<n>, waits for
// window.__shotDone, and captures the pixel it finds. Same seed, same pixels, forever.
'use strict';
var GG = (typeof window !== 'undefined' ? window : globalThis).G;

GG.SHOTS = {
  // cover: lights out on the main straight, four cars as one blob of speed
  start:  { t: 3.7 },
  // mid-pack through the top-right hairpin complex, lap one
  race:   { t: 11.2 },
  // lap two, the player diving down the inside of the chicane
  move:   { t: 16.4 },
  // results table a beat after the flag (wait: hold until the finish state, then +after)
  finish: { wait: true, after: 1.3 }
};
