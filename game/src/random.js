// random.js — the one seeded generator. Every run replays bit-for-bit at its seed, so a
// screenshot is a claim about the code, not a lucky frame someone cropped.
'use strict';
var GG = (typeof window !== 'undefined' ? window : globalThis).G;

GG.mulberry32 = function (seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

GG.urlParam = function (name) {
  const m = new RegExp('[?&]' + name + '=([^&#]*)').exec(
    (typeof window !== 'undefined' && window.location) ? window.location.search : '');
  return m ? decodeURIComponent(m[1]) : null;
};
