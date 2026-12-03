// probe.mjs — one race, then dump every car's final state (debug aid, not shipped)
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const base = new URL('./game/src/', import.meta.url);
const sandbox = { window: {}, console, Math, performance: { now: () => 0 }, setTimeout };
sandbox.window.location = { search: '' };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
for (const f of ['config.js', 'random.js', 'world.js']) {
  vm.runInContext(readFileSync(new URL(f, base), 'utf8'), sandbox, { filename: f });
}
const G = sandbox.window.G;

const w = new G.World(7);
let t = 0;
while (w.state === 'race' || w.state === 'countdown') {
  const player = w.cars.find(c => c.player);
  if (w.state === 'race') w.step(G.drive(w, player, { skill: 0.99 }));
  else w.step({ up: false, down: false, left: false, right: false });
  t += G.CONFIG.physics.dt;
  if (t > 120) break;
}
for (const c of w.cars) {
  console.log(`${c.name} x=${c.x.toFixed(0)} y=${c.y.toFixed(0)} v=${c.v.toFixed(0)} s=${c.s.toFixed(0)} lap=${c.lap} fin=${c.finished} offTrack=${c.offTrack} offT=${(c.offT || 0).toFixed(1)}`);
}
