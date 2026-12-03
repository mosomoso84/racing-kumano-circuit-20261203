// test-race.mjs — headless harness: load the browser sources as-is, run the autopilot, and
// report finish times per seed. This is how the physics stay honest between browser runs.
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

let worst = 0, fails = 0;
for (let seed = 1; seed <= 25; seed++) {
  const w = new G.World(seed);
  let t = 0;
  while (w.state === 'race' || w.state === 'countdown') {
    const player = w.cars.find(c => c.player);
    if (w.state === 'race') w.step(G.drive(w, player, { skill: 0.99 }));
    else w.step({ up: false, down: false, left: false, right: false });
    t += G.CONFIG.physics.dt;
    if (t > 120) break;
  }
  const standings = w.standings();
  const pos = standings.findIndex(c => c.player) + 1;
  const p = w.cars.find(c => c.player);
  worst = Math.max(worst, t);
  if (!p.finished || t > 33) fails++;
  console.log(`seed ${String(seed).padStart(2)}: finish=${p.finishTime ? p.finishTime.toFixed(1) + 's' : 'DNF'} total=${t.toFixed(1)}s pos=P${pos} | ` +
    standings.map(c => c.name + (c.finished ? ' ' + c.finishTime.toFixed(1) : ' dnf')).join(', '));
}
console.log(`WORST ${worst.toFixed(1)}s  FAILS ${fails}`);
