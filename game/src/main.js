// main.js — the loop and the state machine. One fixed-step simulation drives physics, render
// and audio alike; no wall clock enters anywhere except requestAnimationFrame's own beat, so
// the game behaves identically at 30, 60 or 144 Hz. Keyboard only, start to finish.
'use strict';
var GG = (typeof window !== 'undefined' ? window : globalThis).G;

(function () {
  const canvas = document.getElementById('game');
  const statusEl = document.getElementById('status');
  canvas.width = GG.CONFIG.view.width;
  canvas.height = GG.CONFIG.view.height;

  let seed = (parseInt(GG.urlParam('seed'), 10) | 0) || 7;
  let world = new GG.World(seed);
  let render = new GG.Render(canvas, world);
  const input = GG.createInput(window);

  const shotName = GG.urlParam('shot');
  const shotSpec = shotName && GG.SHOTS[shotName];
  let simTime = 0;              // seconds of simulation since load, including the countdown
  let finishedHold = 0;         // shot=finish: seconds spent on the results screen

  const ui = { state: shotSpec ? 'race' : 'title', msg: null, muted: false, shakeX: 0, shakeY: 0, shakeMag: 0 };
  const shakeRng = GG.mulberry32(seed ^ 0xa5a5);

  function say(text, color) { ui.msg = { text: text, color: color || '#ffd54a', t: 1.6 }; }
  function announce(text) { if (statusEl) statusEl.textContent = text; }

  // Any key starts from the title; Enter restarts after the flag; M mutes.
  window.addEventListener('keydown', function (e) {
    GG.sfx.init();
    if (ui.state === 'title') { ui.state = 'race'; announce('Race starting: two laps, last grid slot.'); }
    else if (world.state === 'finished' && (e.code === 'Enter' || e.code === 'Space')) restart();
    if (e.code === 'KeyM') { GG.sfx.muted = !GG.sfx.muted; ui.muted = GG.sfx.muted; }
  });

  function restart() {
    seed = (seed + 1) >>> 0;
    world = new GG.World(seed);
    render = new GG.Render(canvas, world);
    simTime = 0; finishedHold = 0;
    ui.state = 'race'; ui.msg = null;
    announce('Race restarted.');
  }

  function playerInput() {
    // In shot mode the autopilot takes the wheel: screenshots show the game played well,
    // and they must not depend on a human hammering keys at the right moment.
    if (shotSpec) return GG.drive(world, world.cars.find(function (c) { return c.player; }), { skill: 0.99 });
    return input.state;
  }

  function handleEvents() {
    for (const ev of world.events) {
      if (ev.type === 'go') { say('GO!', '#7dff8a'); GG.sfx.blip(880, 0.15, 'square'); }
      else if (ev.type === 'lap' && ev.car.player) {
        const final = world.cfg.race.laps - ev.car.lap + 1;
        say(final === 1 ? 'FINAL LAP' : 'LAP ' + ev.car.lap, final === 1 ? '#ff9a4a' : '#ffd54a');
        GG.sfx.blip(660, 0.12, 'square');
        announce('Lap ' + ev.car.lap + ' of ' + world.cfg.race.laps);
      } else if (ev.type === 'hit') {
        GG.sfx.blip(140, 0.08, 'sawtooth');
      } else if (ev.type === 'finish' && ev.car.player) {
        const pos = world.standings().findIndex(function (c) { return c.player; }) + 1;
        say(pos === 1 ? 'WINNER!' : 'FINISHED P' + pos, pos === 1 ? '#ffd54a' : '#e8ecf3');
        GG.sfx.fanfare();
        announce('Finished in position ' + pos + '. Press Enter to race again.');
      }
    }
    // camera shake decays every frame; the rng is seeded so shaken frames replay exactly
    if (ui.shakeMag > 0.2) {
      ui.shakeX = (shakeRng() - 0.5) * ui.shakeMag;
      ui.shakeY = (shakeRng() - 0.5) * ui.shakeMag;
      ui.shakeMag *= 0.86;
    } else { ui.shakeMag = 0; ui.shakeX = 0; ui.shakeY = 0; }
  }

  let acc = 0, prev = 0, pumping = false;
  function frame(ts) {
    // in shot mode drive the loop with timers: headless virtual time pumps those
    // far more reliably than compositor frames, and simTime is fixed-step either way
    if (!shotSpec) requestAnimationFrame(frame);
    if (shotSpec && window.__shotDone) return;
    if (!prev) prev = ts;
    acc += Math.min(0.25, (ts - prev) / 1000);
    prev = ts;

    while (acc >= GG.CONFIG.physics.dt) {
      acc -= GG.CONFIG.physics.dt;
      if (ui.state !== 'title') {
        const before = world.state;
        world.step(playerInput());
        simTime += GG.CONFIG.physics.dt;
        for (const ev of world.events) if (ev.type === 'hit') ui.shakeMag = 9;
        handleEvents();
        if (before !== 'finished' && world.state === 'finished') finishedHold = 0;
        if (world.state === 'finished') finishedHold += GG.CONFIG.physics.dt;
      }
      if (ui.msg && ui.msg.t > 0) ui.msg.t -= GG.CONFIG.physics.dt;
      if (urlParam('tick')) document.title = 'T' + simTime.toFixed(1) + '/' + world.state;
      GG.sfx.tick(world.cars.find(function (c) { return c.player; }).v, world.state === 'race');

      if (shotSpec) {
        const done = shotSpec.wait
          ? (world.state === 'finished' && finishedHold >= shotSpec.after)
          : (simTime >= shotSpec.t);
        if (done) {
          render.draw(world, ui);
          window.__shotDone = true;
          return;
        }
      }
    }
    render.draw(world, ui);
    if (shotSpec && !window.__shotDone && !pumping) {
      // deterministic capture pump: iterate in place with exact 16 ms virtual ticks, so the
      // draw count before __shotDone is pure arithmetic and pixels are byte-stable per seed.
      pumping = true;
      let vt = ts + 16;
      while (!window.__shotDone) { frame(vt); vt += 16; }
      pumping = false;
    }
  }
  setTimeout(function () { frame(performance.now()); }, 16);
})();
