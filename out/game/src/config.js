// config.js — every tuning number and the circuit shape. One place to read, one place to change.
'use strict';
var G = (typeof window !== 'undefined' ? window : globalThis);
G.G = G.G || {};
G = G.G;

G.CONFIG = {
  view: { width: 960, height: 600 },
  world: { minX: 140, minY: 150, maxX: 2280, maxY: 1350 },
  physics: {
    dt: 1 / 60,            // fixed simulation step: the game is deterministic at every frame rate
    accel: 470,            // units/s^2 while the throttle is held
    brake: 700,            // units/s^2 on the brake pedal
    dragCoast: 170,        // engine braking when neither pedal is touched
    maxSpeed: 680,         // top speed on asphalt (units/s)
    maxSpeedGrass: 235,    // grass eats the speed hard — stay on the track
    latGrip: 1350,         // lateral grip in units/s^2: sets corner speed through v = sqrt(grip * R)
    steerRate: 2.6,        // rad/s at full steering authority
    steerSpeedRef: 175,    // below this speed you already have full authority
    carRadius: 23,         // circle used for car-vs-car contact
    kmhPerUnit: 0.14       // HUD speed conversion
  },
  race: { laps: 2, countdown: 2.6 },
  track: {
    width: 152,            // asphalt ribbon width; half is the drivable margin
    // The circuit: one closed loop of waypoints, drawn as a round-joined stroke so the
    // Suzuka-flavoured loop: long home straight feeds T1 right, S-curve kinks
    // climb the east side to a back straight and NW sweeper, then a spoon U
    // and chicane return along the west. closed loop; s=0 is mid-home-straight
    // so the grid and start/finish sit on it.
    points: [
      [780, 1205], [1400, 1215], [1790, 1185], [2010, 1075],
      [2095, 900], [2030, 745], [1860, 690], [1775, 545],
      [1590, 480], [1380, 420], [1130, 355], [910, 330], [700, 385],
      [560, 510], [490, 690], [495, 880], [585, 1030], [680, 1130]
    ]
  },
  cars: [
    // Grid order is front to back; the player starts last so every place is a fight.
    { name: 'Vega', color: '#5cc8f0', dark: '#2a7fa8', player: false, offset: -22, skill: 0.965 },
    { name: 'Riko', color: '#f07a7a', dark: '#a83c3c', player: false, offset: 26,  skill: 0.925 },
    { name: 'Ozzy', color: '#9be08a', dark: '#5c9e4a', player: false, offset: -48, skill: 0.885 },
    { name: 'Kuma', color: '#e8b64c', dark: '#a07a1e', player: true,  offset: 0,   skill: 1.0 }
  ]
};
