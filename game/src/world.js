// world.js — the whole simulation: track geometry, car physics, AI opponents, laps and the
// finish. Pure numbers in, events out; no DOM here, so it runs headless for tests too.
'use strict';
var GG = (typeof window !== 'undefined' ? window : globalThis).G;

// ---- track geometry ----------------------------------------------------------
// The circuit is a closed polyline. Any position projects onto it as (s, lat):
// distance travelled along the centre line plus signed lateral offset. Lap logic,
// off-track detection and the AI racing line all read from this one parameterisation.
GG.Track = function (points, width) {
  const n = points.length;
  this.pts = points.map(function (p) { return { x: p[0], y: p[1] }; });
  this.width = width;
  this.segs = [];
  this.length = 0;
  for (let i = 0; i < n; i++) {
    const a = this.pts[i], b = this.pts[(i + 1) % n];
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    this.segs.push({ ax: a.x, ay: a.y, dx: dx, dy: dy, len: len, cum: this.length });
    this.length += len;
  }
};

GG.Track.prototype.project = function (x, y) {
  let best = null;
  for (const g of this.segs) {
    let t = ((x - g.ax) * g.dx + (y - g.ay) * g.dy) / (g.len * g.len);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = x - (g.ax + g.dx * t), py = y - (g.ay + g.dy * t);
    const d2 = px * px + py * py;
    if (!best || d2 < best.d2) {
      // signed lateral: positive to the left of travel direction
      const lat = (g.dx * py - g.dy * px) / g.len;
      best = { s: g.cum + g.len * t, lat: lat, d2: d2 };
    }
  }
  return best;
};

GG.Track.prototype.pointAt = function (s, lat) {
  s = ((s % this.length) + this.length) % this.length;
  let g = this.segs[0];
  for (const q of this.segs) { if (s >= q.cum && s < q.cum + q.len) { g = q; break; } }
  const t = (s - g.cum) / g.len;
  const ux = g.dx / g.len, uy = g.dy / g.len;   // unit tangent
  return {
    x: g.ax + g.dx * t - uy * (lat || 0),
    y: g.ay + g.dy * t + ux * (lat || 0),
    ang: Math.atan2(uy, ux)
  };
};

// Speed a corner allows: fit the circle through three points ahead and take v = sqrt(grip * R).
// Scanning a window of corners means braking happens early enough to stay honest at speed.
GG.Track.prototype.speedAt = function (s, lookahead, grip) {
  let v = Infinity;
  for (let d = lookahead * 0.45; d <= lookahead * 1.6; d += lookahead * 0.38) {
    const p0 = this.pointAt(s, 0), p1 = this.pointAt(s + d * 0.5, 0), p2 = this.pointAt(s + d, 0);
    const a = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    const b = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const c = Math.hypot(p2.x - p0.x, p2.y - p0.y);
    const area2 = Math.abs((p1.x - p0.x) * (p2.y - p0.y) - (p2.x - p0.x) * (p1.y - p0.y));
    if (area2 < 1e-6) continue;
    const R = (a * b * c) / (2 * area2);
    const vv = Math.sqrt(grip * R);
    if (vv < v) v = vv;
  }
  return v;
};

// ---- world -------------------------------------------------------------------
GG.World = function (seed) {
  this.cfg = GG.CONFIG;
  this.track = new GG.Track(this.cfg.track.points, this.cfg.track.width);
  this.seed = seed >>> 0;
  this.reset();
};

GG.World.prototype.reset = function () {
  const P = this.cfg.physics;
  this.state = 'countdown';          // countdown -> race -> finished
  this.countdown = this.cfg.race.countdown;
  this.raceTime = 0;
  this.events = [];
  this.cars = this.cfg.cars.map(function (spec, i) {
    return {
      spec: spec, name: spec.name, player: !!spec.player,
      x: 0, y: 0, heading: 0, v: 0,
      s: 0, lastS: 0, dist: 0, startDist: 0,
      lap: 1, finished: false, finishTime: null,
      offTrack: false, braking: false, hitFlash: 0,
      lane: spec.offset, rng: GG.mulberry32(GG.worldSeedSalt ? GG.worldSeedSalt + i * 7919 : 1000 + i),
      grid: i
    };
  });
  // Grid: two-by-two rows behind the start line at s = 0. Player starts last.
  const L = this.track.length;
  for (let i = 0; i < this.cars.length; i++) {
    const car = this.cars[i];
    const row = Math.floor(i / 2), col = i % 2;
    const s = -46 - row * 62;
    const lat = (col === 0 ? -38 : 38);
    const p = this.track.pointAt(s, lat);
    car.x = p.x; car.y = p.y; car.heading = p.ang;
    car.s = ((s % L) + L) % L; car.lastS = car.s;
    car.dist = s; car.startDist = s;
  }
};

GG.angleDiff = function (a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
};

// Shared driver brain: steer for a racing-line point ahead, brake for corners by the
// circle-fit speed limit. Used by every AI car and by the shot-mode autopilot.
GG.drive = function (world, car, opts) {
  const P = world.cfg.physics, T = world.track;
  const skill = opts.skill !== undefined ? opts.skill : 1;
  const la = 175 + car.v * 0.34;
  const wob = opts.noise ? (car.rng() - 0.5) * 26 : 0;      // AI lane weave, seeded per car

  // Overtaking: when a car sits just ahead in our lane, aim at the open side of it.
  // The choice is sticky for a second so nobody wobbles between two lines.
  let laneTarget = car.lane + wob;
  const half = T.width / 2 - 24;
  if (car.avoidT > 0) { car.avoidT -= P.dt; laneTarget = car.avoidLane; }
  else {
    for (const o of world.cars) {
      if (o === car || o.finished) continue;
      const dd = o.dist - car.dist;
      if (dd > 8 && dd < 95 && Math.abs((o.lat || 0) - laneTarget) < 46) {
        laneTarget = Math.max(-half, Math.min(half, ((o.lat || 0) > 0 ? -1 : 1) * 40));
        car.avoidT = 1.0; car.avoidLane = laneTarget;
        break;
      }
    }
  }

  const look = T.pointAt(car.s + la, laneTarget);
  const want = Math.atan2(look.y - car.y, look.x - car.x);
  const err = GG.angleDiff(want, car.heading);
  const steer = Math.max(-1, Math.min(1, err * 3.2));
  const limit = T.speedAt(car.s + la * 0.55, la, P.latGrip) * skill;
  const up = car.v < limit * 1.0;
  const down = !up && car.v > limit * 1.04;
  return { up: up, down: down, left: steer < -0.12, right: steer > 0.12, steer: steer };
};

GG.World.prototype.step = function (playerInput) {
  const P = this.cfg.physics, T = this.track, L = T.length;
  this.events.length = 0;

  if (this.state === 'countdown') {
    this.countdown -= P.dt;
    if (this.countdown <= 0) { this.state = 'race'; this.events.push({ type: 'go' }); }
    return;
  }
  if (this.state !== 'race') return;
  this.raceTime += P.dt;

  for (const car of this.cars) {
    if (car.finished) continue;
    const inp = car.player ? playerInput : GG.drive(this, car, { skill: car.spec.skill, noise: true });

    // steering: authority grows in with speed, so a parked car cannot pirouette
    const auth = Math.min(1, Math.abs(car.v) / 120);
    let steerIn = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
    if (steerIn === 0 && typeof inp.steer === 'number') steerIn = inp.steer;
    car.heading += steerIn * P.steerRate * auth * (car.v < 0 ? -1 : 1) * P.dt;

    // longitudinal: throttle, brake, coast, capped by surface
    const proj = T.project(car.x, car.y);
    car.offTrack = Math.abs(proj.lat) > T.width / 2 - 15;
    // marshal recovery: an AI car stuck in the grass for a few seconds is put back
    // on the racing line ahead of where it went missing (deterministic, no RNG)
    if (!car.player) {
      car.offT = car.offTrack ? (car.offT || 0) + P.dt : 0;
      if (car.offT > 3.2) {
        const rec = T.pointAt(car.s + 60, 0);
        car.x = rec.x; car.y = rec.y; car.heading = rec.ang;
        car.v = Math.min(Math.abs(car.v), 140); car.offT = 0;
      }
    }
    const vmax = car.offTrack ? P.maxSpeedGrass : P.maxSpeed;
    if (inp.up) car.v += P.accel * P.dt;
    else if (inp.down) car.v -= P.brake * P.dt;
    else {
      const drag = P.dragCoast * P.dt;
      if (car.v > 0) car.v = Math.max(0, car.v - drag);
      else car.v = Math.min(0, car.v + drag);
    }
    if (car.offTrack && car.v > vmax) car.v -= (car.v - vmax) * Math.min(1, 4.5 * P.dt);
    car.v = Math.max(-150, Math.min(vmax, car.v));
    car.braking = !!inp.down && car.v > 30;

    car.x += Math.cos(car.heading) * car.v * P.dt;
    car.y += Math.sin(car.heading) * car.v * P.dt;

    // world bounds: a soft wall so nobody can leave the frame
    const W = this.cfg.world;
    if (car.x < W.minX) { car.x = W.minX; car.v *= 0.55; }
    if (car.x > W.maxX) { car.x = W.maxX; car.v *= 0.55; }
    if (car.y < W.minY) { car.y = W.minY; car.v *= 0.55; }
    if (car.y > W.maxY) { car.y = W.maxY; car.v *= 0.55; }

    const now = T.project(car.x, car.y);
    car.lat = now.lat;
    let delta = now.s - car.lastS;
    if (delta > L / 2) delta -= L;
    if (delta < -L / 2) delta += L;
    car.dist += delta; car.lastS = now.s; car.s = now.s;

    const done = car.dist - car.startDist;
    const lapNow = Math.max(1, Math.min(this.cfg.race.laps, Math.floor(done / L) + 1));
    if (lapNow > car.lap) { car.lap = lapNow; this.events.push({ type: 'lap', car: car }); }
    if (done >= this.cfg.race.laps * L && !car.finished) {
      car.finished = true; car.finishTime = this.raceTime;
      this.events.push({ type: 'finish', car: car });
    }
    if (car.hitFlash > 0) car.hitFlash -= P.dt;
  }

  // car-vs-car contact: separate, trade a little speed, spark
  const R2 = (P.carRadius * 2) * (P.carRadius * 2);
  for (let i = 0; i < this.cars.length; i++) {
    for (let j = i + 1; j < this.cars.length; j++) {
      const a = this.cars[i], b = this.cars[j];
      if (a.finished || b.finished) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= R2 || d2 < 1e-9) continue;
      const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
      const push = (P.carRadius * 2 - d) / 2 + 0.01;
      a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
      if (Math.abs(a.v) > Math.abs(b.v)) { a.v *= 0.87; b.v = Math.max(b.v, a.v * 0.5); }
      else { b.v *= 0.87; a.v = Math.max(a.v, b.v * 0.5); }
      a.hitFlash = b.hitFlash = 0.25;
      this.events.push({ type: 'hit', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    }
  }

  if (this.cars.some(function (c) { return c.player && c.finished; })) {
    this.state = 'finished';
  }
};

// Standing: finished cars by time, then everyone else by distance travelled.
GG.World.prototype.standings = function () {
  return this.cars.slice().sort(function (a, b) {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.dist - a.dist;
  });
};
