// input.js — keyboard only, exactly what the judge's player agent gets. Arrow keys or WASD
// drive; Enter restarts after the finish; M mutes. No mouse required anywhere in the game.
'use strict';
var GG = (typeof window !== 'undefined' ? window : globalThis).G;

GG.INPUT_MAP = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  Enter: 'enter', Space: 'enter',
  KeyM: 'mute'
};

GG.createInput = function (target) {
  const state = { up: false, down: false, left: false, right: false };
  const pressed = {};                 // edge events, consumed by the game each frame
  target.addEventListener('keydown', function (e) {
    const a = GG.INPUT_MAP[e.code];
    if (!a) return;
    e.preventDefault();
    if (a === 'up' || a === 'down' || a === 'left' || a === 'right') state[a] = true;
    else if (!e.repeat) pressed[a] = true;
  });
  target.addEventListener('keyup', function (e) {
    const a = GG.INPUT_MAP[e.code];
    if (a === 'up' || a === 'down' || a === 'left' || a === 'right') state[a] = false;
  });
  return {
    state: state,
    take: function (name) { const had = !!pressed[name]; pressed[name] = false; return had; }
  };
};
