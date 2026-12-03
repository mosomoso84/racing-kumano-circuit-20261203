// render.js — everything drawn, nothing decided. The frame is a pure function of the world
// state plus this module's own seeded rng, so a given seed replays identical pixels at any
// frame rate: no Date.now() anywhere in the pipeline.
'use strict';
var GG = (typeof window !== 'undefined' ? window : globalThis).G;

GG.Render = function (canvas, world) {
  this.canvas = canvas;
  this.ctx = canvas.getContext('2d');
  this.world = world;
  this.rng = GG.mulberry32(world.seed ^ 0x5eed);
  this.particles = [];
  this.confetti = [];
  this.skids = this.makeSkidLayer();
  this.grassDots = this.makeGrassDots();
  this.miniPath = this.makeMinimapPath();
};

// Pre-baked grass texture: fixed dots, drawn once into a layer the camera pans over.
GG.Render.prototype.makeGrassDots = function () {
  const W = this.world.cfg.world;
  const dots = [];
  for (let i = 0; i < 900; i++) {
    dots.push({
      x: W.minX - 60 + this.rng() * (W.maxX - W.minX + 120),
      y: W.minY - 60 + this.rng() * (W.maxY - W.minY + 120),
      r: 2 + this.rng() * 9,
      a: 0.05 + this.rng() * 0.08
    });
  }
  return dots;
};

// Skid marks live on an offscreen layer in world coordinates and persist for the race.
GG.Render.prototype.makeSkidLayer = function () {
  const W = this.world.cfg.world;
  const c = document.createElement('canvas');
  c.width = W.maxX - W.minX + 120;
  c.height = W.maxY - W.minY + 120;
  return c;
};

GG.Render.prototype.makeMinimapPath = function () {
  const pts = this.world.track.pts;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
  }
  return { minX: minX, minY: minY, w: maxX - minX, h: maxY - minY };
};

GG.Render.prototype.camFor = function (car, shakeX, shakeY) {
  const cfg = this.world.cfg, V = cfg.view;
  let cx = car.x + Math.cos(car.heading) * car.v * 0.16;
  let cy = car.y + Math.sin(car.heading) * car.v * 0.16;
  const W = cfg.world;
  cx = Math.max(W.minX + V.width / 2 - 40, Math.min(W.maxX - V.width / 2 + 40, cx));
  cy = Math.max(W.minY + V.height / 2 - 40, Math.min(W.maxY - V.height / 2 + 40, cy));
  return { x: cx - V.width / 2 + shakeX, y: cy - V.height / 2 + shakeY };
};

// ---- main entry --------------------------------------------------------------
GG.Render.prototype.draw = function (world, ui) {
  const ctx = this.ctx, V = world.cfg.view;
  const player = world.cars.find(function (c) { return c.player; });
  const cam = this.camFor(player, ui.shakeX || 0, ui.shakeY || 0);

  ctx.fillStyle = '#2e5b34';
  ctx.fillRect(0, 0, V.width, V.height);

  ctx.save();
  ctx.translate(-cam.x, -cam.y);

  // grass texture
  for (const d of this.grassDots) {
    if (d.x < cam.x - 20 || d.x > cam.x + V.width + 20 || d.y < cam.y - 20 || d.y > cam.y + V.height + 20) continue;
    ctx.fillStyle = 'rgba(190, 235, 160, ' + d.a.toFixed(3) + ')';
    ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, 6.2832); ctx.fill();
  }

  this.drawTrack(ctx);
  const W = world.cfg.world;
  ctx.drawImage(this.skids, W.minX - 60, W.minY - 60);
  this.updateParticles(world);
  this.drawCars(ctx, world);

  ctx.restore();

  this.drawHUD(ctx, world, ui, player);
  if (world.state === 'countdown') this.drawCountdown(ctx, world);
  if (ui.state === 'title') this.drawTitle(ctx, world);
  if (world.state === 'finished') this.drawFinish(ctx, world, ui);
  if (ui.msg && ui.msg.t > 0) this.drawMessage(ctx, ui.msg);
};

GG.Render.prototype.strokeTrackPath = function (ctx) {
  const pts = this.world.track.pts;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
};

GG.Render.prototype.drawTrack = function (ctx) {
  const tw = this.world.track.width;
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  // red-and-white kerbs: a wide light ribbon, dashed red on top
  this.strokeTrackPath(ctx);
  ctx.strokeStyle = '#e8e8e8'; ctx.lineWidth = tw + 22; ctx.stroke();
  this.strokeTrackPath(ctx);
  ctx.setLineDash([26, 26]);
  ctx.strokeStyle = '#c93b3b'; ctx.lineWidth = tw + 22; ctx.stroke();
  ctx.setLineDash([]);
  // asphalt
  this.strokeTrackPath(ctx);
  ctx.strokeStyle = '#4a4f57'; ctx.lineWidth = tw; ctx.stroke();
  // faint centre line for readability at speed
  this.strokeTrackPath(ctx);
  ctx.setLineDash([30, 46]);
  ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 3; ctx.stroke();
  ctx.setLineDash([]);

  // start / finish: checkered band across the ribbon at s = 0
  const T = this.world.track;
  const a = T.pointAt(0, -tw / 2), b = T.pointAt(0, tw / 2);
  const cells = 10, cw = (tw * 1.08) / cells;
  ctx.save();
  ctx.translate(a.x, a.y);
  ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x));
  for (let i = 0; i < cells; i++) {
    for (let j = 0; j < 3; j++) {
      ctx.fillStyle = ((i + j) % 2 === 0) ? '#f4f4f4' : '#1c1e22';
      ctx.fillRect(i * cw - cw * 0.04, -9 + j * 6, cw, 6);
    }
  }
  ctx.restore();
};

GG.Render.prototype.updateParticles = function (world) {
  const P = world.cfg.physics, rng = this.rng;
  const W = world.cfg.world;
  const sk = this.skids.getContext('2d');
  // spawn: grass roost and corner skids, fed by live car state
  for (const car of world.cars) {
    if (car.finished || world.state !== 'race') continue;
    if (car.offTrack && Math.abs(car.v) > 70 && rng() < 0.65) {
      this.particles.push({
        x: car.x - Math.cos(car.heading) * 18 + (rng() - 0.5) * 16,
        y: car.y - Math.sin(car.heading) * 18 + (rng() - 0.5) * 16,
        vx: (rng() - 0.5) * 40, vy: (rng() - 0.5) * 40 - 12,
        life: 0.55 + rng() * 0.3, t: 0, kind: 'dust'
      });
    }
    if (Math.abs(car.v) > 380 && rng() < 0.4) {
      const back = car.heading + Math.PI;
      for (const side of [-1, 1]) {
        const ox = Math.cos(back + Math.PI / 2 * side) * 10;
        const oy = Math.sin(back + Math.PI / 2 * side) * 10;
        sk.fillStyle = 'rgba(20,20,24,0.35)';
        sk.beginPath();
        sk.arc(car.x + ox - (W.minX - 60), car.y + oy - (W.minY - 60), 3.4, 0, 6.2832);
        sk.fill();
      }
    }
  }
  // sparks from contact events land in the same stream (main forwards them here)
  const next = [];
  for (const p of this.particles) {
    p.t += P.dt;
    if (p.t >= p.life) continue;
    p.x += p.vx * P.dt; p.y += p.vy * P.dt;
    p.vx *= 0.96; p.vy *= 0.96;
    next.push(p);
  }
  this.particles = next.slice(-450);

  if (world.state === 'finished') {
    const V = world.cfg.view;
    for (let i = 0; i < 3; i++) {
      this.confetti.push({
        x: rng() * V.width, y: -8,
        vx: (rng() - 0.5) * 60, vy: 90 + rng() * 120,
        life: 4, t: 0, kind: 'confetti',
        hue: Math.floor(rng() * 360), rot: rng() * 6.28
      });
    }
    const cn = [];
    for (const p of this.confetti) {
      p.t += P.dt; if (p.t >= p.life) continue;
      p.x += p.vx * P.dt; p.y += p.vy * P.dt; p.rot += 3 * P.dt;
      cn.push(p);
    }
    this.confetti = cn.slice(-500);
  }
};

// ---- cars --------------------------------------------------------------------
GG.Render.prototype.drawCars = function (ctx, world) {
  // draw far cars first so the player reads clearly on top when overlapping
  const order = world.cars.slice().sort(function (a, b) { return a.y - b.y; });
  for (const car of order) {
    ctx.save();
    ctx.translate(car.x, car.y);
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath(); ctx.ellipse(3, 4, 24, 14, car.heading, 0, 6.2832); ctx.fill();
    ctx.rotate(car.heading);
    // body
    const g = ctx.createLinearGradient(0, -12, 0, 12);
    g.addColorStop(0, car.spec.color); g.addColorStop(1, car.spec.dark);
    ctx.fillStyle = g;
    roundRect(ctx, -22, -12, 44, 24, 7); ctx.fill();
    // nose wedge and rear wing
    ctx.fillStyle = car.spec.dark;
    ctx.fillRect(16, -9, 5, 18);
    ctx.fillRect(-23, -11, 5, 22);
    // cockpit
    ctx.fillStyle = '#182028';
    roundRect(ctx, -6, -7, 14, 14, 5); ctx.fill();
    // brake lights
    if (car.braking) {
      ctx.fillStyle = '#ff4b3a';
      ctx.fillRect(-23, -10, 3, 6); ctx.fillRect(-23, 4, 3, 6);
    }
    // contact flash
    if (car.hitFlash > 0) {
      ctx.fillStyle = 'rgba(255,255,255,' + (car.hitFlash * 2.4).toFixed(2) + ')';
      roundRect(ctx, -22, -12, 44, 24, 7); ctx.fill();
    }
    ctx.restore();
    // grass tells the player they are off the ribbon
    if (car.offTrack && !car.finished) {
      ctx.fillStyle = 'rgba(255,235,140,0.9)';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(car.player ? 'OFF TRACK!' : '', car.x, car.y - 30);
    }
  }
  // particles sit above the cars they came from
  for (const p of this.particles) {
    const a = Math.max(0, 1 - p.t / p.life);
    if (p.kind === 'dust') {
      ctx.fillStyle = 'rgba(158, 132, 84, ' + (a * 0.5).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(p.x, p.y, 4 + p.t * 14, 0, 6.2832); ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(255, ' + (140 + Math.floor(a * 90)) + ', 40, ' + a.toFixed(3) + ')';
      ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
    }
  }
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---- HUD -----------------------------------------------------------------------
GG.Render.prototype.drawHUD = function (ctx, world, ui, player) {
  const V = world.cfg.view;
  ctx.textBaseline = 'alphabetic';

  // top-left: lap and position
  const standings = world.standings();
  let pos = 1;
  for (const c of standings) if (c.player) break; else pos++;
  panel(ctx, 14, 12, 168, 52);
  ctx.fillStyle = '#f2f4f8'; ctx.font = 'bold 20px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('LAP ' + player.lap + '/' + world.cfg.race.laps, 26, 36);
  ctx.fillStyle = pos === 1 ? '#ffd54a' : '#b9c2d0';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillText('P' + pos + ' / ' + world.cars.length, 26, 56);

  // top-centre: race clock
  panel(ctx, V.width / 2 - 74, 12, 148, 36);
  ctx.fillStyle = '#f2f4f8'; ctx.font = 'bold 20px ui-monospace, monospace'; ctx.textAlign = 'center';
  ctx.fillText(fmtTime(world.raceTime), V.width / 2, 37);

  // bottom-left: speed
  panel(ctx, 14, V.height - 66, 210, 52);
  const kmh = Math.max(0, Math.round(player.v * world.cfg.physics.kmhPerUnit));
  ctx.fillStyle = '#f2f4f8'; ctx.font = 'bold 26px ui-monospace, monospace'; ctx.textAlign = 'left';
  ctx.fillText(String(kmh).padStart(3, ' ') + ' km/h', 26, V.height - 27);
  const frac = Math.min(1, Math.abs(player.v) / world.cfg.physics.maxSpeed);
  ctx.fillStyle = player.offTrack ? '#e0a43c' : '#5cc8f0';
  ctx.fillRect(26, V.height - 22, 186 * frac, 5);

  // top-right: minimap with live dots
  const mm = this.miniPath, mw = 132, mh = 92, mx = V.width - mw - 14, my = 12;
  panel(ctx, mx, my, mw, mh);
  ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
  ctx.beginPath();
  const pts = world.track.pts;
  for (let i = 0; i < pts.length; i++) {
    const x = mx + 8 + ((pts[i].x - mm.minX) / mm.w) * (mw - 16);
    const y = my + 8 + ((pts[i].y - mm.minY) / mm.h) * (mh - 16);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath(); ctx.stroke();
  for (const car of world.cars) {
    const x = mx + 8 + ((car.x - mm.minX) / mm.w) * (mw - 16);
    const y = my + 8 + ((car.y - mm.minY) / mm.h) * (mh - 16);
    ctx.fillStyle = car.spec.color;
    ctx.beginPath(); ctx.arc(x, y, car.player ? 4.5 : 3.2, 0, 6.2832); ctx.fill();
    if (car.player) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.4; ctx.stroke(); }
  }

  if (ui.muted) {
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = '12px system-ui, sans-serif'; ctx.textAlign = 'right';
    ctx.fillText('muted (M)', V.width - 16, V.height - 14);
  }

  // finish-screen confetti lives in screen space
  for (const p of this.confetti) {
    const a = Math.max(0, 1 - p.t / p.life);
    ctx.save();
    ctx.translate(p.x, p.y); ctx.rotate(p.rot);
    ctx.fillStyle = 'hsla(' + p.hue + ', 85%, 60%, ' + a.toFixed(2) + ')';
    ctx.fillRect(-4, -2, 8, 4);
    ctx.restore();
  }
};

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(10, 13, 19, 0.62)';
  roundRect(ctx, x, y, w, h, 8); ctx.fill();
}

function fmtTime(t) {
  const m = Math.floor(t / 60), s = t - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
}

GG.Render.prototype.drawCountdown = function (ctx, world) {
  const V = world.cfg.view;
  const n = Math.ceil(world.countdown);
  const frac = world.countdown - Math.floor(world.countdown);
  ctx.save();
  ctx.translate(V.width / 2, V.height / 2 - 40);
  ctx.scale(1 + (1 - frac) * 0.35, 1 + (1 - frac) * 0.35);
  ctx.font = 'bold 110px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = n >= 2 ? '#ff5b4a' : '#ffd54a';
  ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 8;
  const label = String(Math.min(3, n));
  ctx.strokeText(label, 0, 0); ctx.fillText(label, 0, 0);
  ctx.restore();
};

GG.Render.prototype.drawTitle = function (ctx, world) {
  const V = world.cfg.view;
  ctx.fillStyle = 'rgba(8, 10, 16, 0.72)';
  ctx.fillRect(0, 0, V.width, V.height);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd54a'; ctx.font = 'bold 54px system-ui, sans-serif';
  ctx.fillText('KUMA CIRCUIT GP', V.width / 2, 190);
  ctx.fillStyle = '#dfe5ee'; ctx.font = '19px system-ui, sans-serif';
  ctx.fillText('Two laps. Four cars. One of you.', V.width / 2, 232);
  ctx.fillStyle = '#b9c2d0'; ctx.font = '16px ui-monospace, monospace';
  ctx.fillText('\u2191 / W  accelerate      \u2193 / S  brake', V.width / 2, 300);
  ctx.fillText('\u2190 \u2192 / A D  steer          M  mute', V.width / 2, 328);
  const pulse = 0.6 + 0.4 * Math.sin(world.countdown * 4);
  ctx.fillStyle = 'rgba(255, 213, 74, ' + pulse.toFixed(2) + ')';
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.fillText('Press any key to start', V.width / 2, 408);
};

GG.Render.prototype.drawFinish = function (ctx, world, ui) {
  const V = world.cfg.view;
  ctx.fillStyle = 'rgba(8, 10, 16, 0.74)';
  ctx.fillRect(0, 0, V.width, V.height);
  const standings = world.standings();
  const playerPos = standings.findIndex(function (c) { return c.player; }) + 1;

  ctx.textAlign = 'center';
  ctx.fillStyle = playerPos === 1 ? '#ffd54a' : '#e8ecf3';
  ctx.font = 'bold 46px system-ui, sans-serif';
  ctx.fillText(playerPos === 1 ? 'YOU WIN!' : 'FINISHED P' + playerPos, V.width / 2, 170);

  panel(ctx, V.width / 2 - 210, 200, 420, 210);
  ctx.font = 'bold 18px ui-monospace, monospace';
  const leaderDist = standings[0].dist;
  let y = 236;
  for (let i = 0; i < standings.length; i++) {
    const c = standings[i];
    ctx.textAlign = 'left';
    ctx.fillStyle = c.player ? '#ffd54a' : '#dfe5ee';
    // Signed lag behind the leader, in seconds: distance gap / this car's own speed.
    // A finished car shows its time; a runner never shows +0.0s (clamped to +0.1s).
    let t = '';
    if (c.finished) {
      t = fmtTime(c.finishTime);
    } else if (world.raceTime > 0) {
      const spd = (typeof c.v === 'number' && c.v > 1) ? c.v : 520;
      let lag = (leaderDist - c.dist) / spd;
      if (lag < 0.1) lag = 0.1;
      t = '+' + lag.toFixed(1) + 's';
    }
    ctx.fillText((i + 1) + '  ' + c.name.padEnd(10, ' ') + t, V.width / 2 - 180, y);
    y += 42;
  }

  const pulse = 0.6 + 0.4 * Math.sin(world.raceTime * 4);
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255, 213, 74, ' + pulse.toFixed(2) + ')';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText('Press Enter to race again', V.width / 2, 470);
};

GG.Render.prototype.drawMessage = function (ctx, msg) {
  const V = this.world.cfg.view; // was bare `world` — not in scope here (latent ReferenceError)
  const a = Math.min(1, msg.t * 2);
  ctx.save();
  ctx.globalAlpha = a;
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 7;
  ctx.strokeText(msg.text, V.width / 2, 140);
  ctx.fillStyle = msg.color || '#ffd54a';
  ctx.fillText(msg.text, V.width / 2, 140);
  ctx.restore();
};

