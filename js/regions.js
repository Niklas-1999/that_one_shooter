// The campaign: 10 themed regions x 10 levels. Each region has its own
// palette, ground, road, props, weather, zombie outfits and music key; each
// level inside a region gets its own time of day, layout seed and game mode.

import * as THREE from 'three';
import { mulberry32 } from './utils.js';

export const LEVELS = 100;

/** Mode of each level inside a region (index 0..9). */
const SCHEDULE = ['defense', 'defense', 'run', 'defense', 'drive', 'defense', 'run', 'defense', 'drive', 'boss'];

export const MODE_INFO = {
  defense: { name: 'Hold the Line', icon: 'shield', desc: 'Stop the horde before it breaks the barricade, then kill its boss. Shoot crates in the side lanes and stand in the lane to catch what drops.' },
  run:     { name: 'Gate Run',      icon: 'run',    desc: 'Push forward through the horde. Shoot gates to power them up, crack crates for better guns, beat the boss and smash the bonus wall.' },
  drive:   { name: 'Road Rage',     icon: 'car',    desc: 'Floor it! Plow through the horde, jump the ramps, dodge the wrecks. A boss guards the finish: fill your nitro and ram it.' },
  boss:    { name: 'Boss Siege',    icon: 'skull',  desc: 'Hold the line against a giant and its horde. When the boss falls, the whole horde falls with it.' },
};

export const REGIONS = [
  {
    id: 'industrial', name: 'Rust Yards', sub: 'Industrial Zone',
    sky: { top: 0x5b8fd0, horizon: 0xe8dcc8, fog: 0xcfc4b0, sun: 0xfff0d8, sunDir: [0.4, 0.5, -0.75], cloud: 1.0 },
    fogNear: 70, fogFar: 300,
    tods: ['day', 'overcast', 'dusk', 'day', 'night', 'overcast', 'dusk', 'day', 'night', 'dusk'],
    ground: { color: 0x8c877c, color2: 0x6f6a60, pattern: 'concrete' },
    road: { color: 0x4a4b50, line: 0xffd23f, style: 'asphalt' },
    near: [['barrels', 3], ['pallets', 2], ['cones', 2], ['wreck', 2], ['lamp', 2], ['fence', 3], ['forklift', 1]],
    mid: [['container', 6], ['warehouse', 3], ['tank', 2], ['pipes', 2]],
    far: [['chimney', 3], ['factory', 3], ['crane', 2]],
    weather: 'dust', fires: 0.6,
    outfits: [0xff8a1f, 0xd8e02a, 0x2c4f8a, 0x6b6b6b, 0x8a5a3a, 0x3a5a3a],
    lamp: [3.2, 2.5, 1.5], music: { root: 45, bpm: 112 },
    map: ['#a88e6c', '#5d5a62'], mapIcon: 'factory',
  },
  {
    id: 'suburbs', name: 'Maple Heights', sub: 'Suburbs',
    sky: { top: 0x3f8be8, horizon: 0xd2ecff, fog: 0xc2def2, sun: 0xfff3dc, sunDir: [-0.35, 0.55, -0.75], cloud: 1.1 },
    fogNear: 80, fogFar: 330,
    tods: ['day', 'day', 'dusk', 'overcast', 'day', 'night', 'dusk', 'day', 'overcast', 'night'],
    ground: { color: 0x6fb04a, color2: 0x5a983c, pattern: 'grass' },
    road: { color: 0x50555f, line: 0xffffff, style: 'asphalt' },
    near: [['hedge', 3], ['mailbox', 2], ['picket', 3], ['roundtree', 3], ['car', 2], ['lamp', 2], ['hydrant', 1]],
    mid: [['house', 6], ['roundtree', 5], ['picket', 1]],
    far: [['hills', 3], ['watertower', 1], ['roundtree', 3]],
    weather: 'leaves', fires: 0.35,
    outfits: [0xe86a8a, 0x6ab0e8, 0xf2d16b, 0x8ae08a, 0xf2f2f2, 0x9a7ae0, 0x3a3a4a],
    lamp: [3.2, 2.7, 1.8], music: { root: 48, bpm: 110 },
    map: ['#7cc65a', '#3f8a4a'], mapIcon: 'house',
  },
  {
    id: 'beach', name: 'Sunny Shores', sub: 'Beach Resort',
    sky: { top: 0x2f86e8, horizon: 0xcff0ff, fog: 0xbfe6f8, sun: 0xfff3d6, sunDir: [0.3, 0.55, -0.78], cloud: 0.8 },
    fogNear: 90, fogFar: 360,
    tods: ['day', 'day', 'dusk', 'day', 'overcast', 'dusk', 'day', 'night', 'day', 'dusk'],
    ground: { color: 0xf0d9a0, color2: 0xe0c084, pattern: 'sand' },
    road: { color: 0xc9bfa9, line: 0xffffff, style: 'boardwalk' },
    water: { x: -34, deep: 0x0b5f9a, shallow: 0x22b8d8 },
    near: [['umbrella', 4], ['palm', 3], ['chair', 2], ['surfboard', 2], ['rock', 2], ['lifebuoy', 1]],
    mid: [['palm', 5], ['hut', 3], ['lifeguard', 1], ['umbrella', 2]],
    far: [['hotel', 4], ['hills', 2], ['palm', 2]],
    oneSided: true, weather: 'none', fires: 0.25,
    outfits: [0xff5a5a, 0xffb02e, 0x2ee0c8, 0xff6ad5, 0x5ad1ff, 0xf5f5f5],
    lamp: [3.2, 2.6, 1.6], music: { root: 50, bpm: 116 },
    map: ['#ffe2a0', '#2bb3d9'], mapIcon: 'palm',
  },
  {
    id: 'desert', name: 'Dustbowl', sub: 'Desert Highway',
    sky: { top: 0x3a86d6, horizon: 0xffe0b0, fog: 0xf0d2a4, sun: 0xfff0c8, sunDir: [-0.45, 0.5, -0.72], cloud: 0.4 },
    fogNear: 90, fogFar: 380,
    tods: ['day', 'day', 'dusk', 'day', 'overcast', 'night', 'day', 'dusk', 'day', 'dusk'],
    ground: { color: 0xd9a066, color2: 0xc48a52, pattern: 'dunes' },
    road: { color: 0x4e4a48, line: 0xffe08a, style: 'asphalt' },
    near: [['cactus', 4], ['rock', 3], ['bush', 3], ['skull', 1], ['wreck', 1], ['sign', 1]],
    mid: [['mesa_small', 2], ['cactus', 3], ['gasstation', 1], ['billboard', 1], ['rock', 2]],
    far: [['mesa', 5], ['butte', 2]],
    weather: 'dust', fires: 0.3,
    outfits: [0xc8b088, 0x4a6a9a, 0x8a5a3a, 0xe0d0b0, 0xb05a3a, 0x6a7a4a],
    lamp: [3.2, 2.5, 1.4], music: { root: 40, bpm: 104 },
    map: ['#f2b56b', '#b8643a'], mapIcon: 'cactus',
  },
  {
    id: 'forest', name: 'Darkwood', sub: 'Haunted Forest',
    sky: { top: 0x2a4f7a, horizon: 0xa8c4cc, fog: 0x86a0a4, sun: 0xffe8c8, sunDir: [0.35, 0.4, -0.8], cloud: 1.2 },
    fogNear: 28, fogFar: 170,
    tods: ['dusk', 'night', 'overcast', 'night', 'dusk', 'night', 'day', 'night', 'overcast', 'night'],
    ground: { color: 0x3f6a3a, color2: 0x2f522c, pattern: 'forest' },
    road: { color: 0x6a543e, line: null, style: 'dirt' },
    near: [['pine', 6], ['log', 2], ['mushroom', 2], ['rock', 2], ['stump', 2]],
    mid: [['pine', 9], ['cabin', 1], ['rock', 1]],
    far: [['forestmountain', 4], ['pine', 4]],
    weather: 'fireflies', fires: 0.4,
    outfits: [0xb0302a, 0x2a6a3a, 0x6a4a2a, 0x3a3a5a, 0xd0a040],
    lamp: [3.4, 2.4, 1.2], music: { root: 43, bpm: 100 },
    map: ['#3d6e46', '#1d3328'], mapIcon: 'pine',
  },
  {
    id: 'downtown', name: 'Neon Downtown', sub: 'City Center',
    sky: { top: 0x2a3a6a, horizon: 0xb7bfd6, fog: 0x9fa6bc, sun: 0xfff0e0, sunDir: [0.3, 0.5, -0.8], cloud: 1.0 },
    fogNear: 60, fogFar: 300,
    tods: ['night', 'dusk', 'overcast', 'night', 'day', 'night', 'dusk', 'night', 'overcast', 'night'],
    ground: { color: 0x9a9aa0, color2: 0x86868c, pattern: 'tiles' },
    road: { color: 0x3a3c44, line: 0xffffff, style: 'asphalt' },
    near: [['wreck', 4], ['hydrant', 1], ['trafficlight', 1], ['bus', 1], ['lamp', 3], ['cones', 1], ['barrier', 2]],
    mid: [['building', 7]],
    far: [['skyscraper', 9]],
    weather: 'rain', fires: 0.7,
    outfits: [0x2a2e3a, 0x3a4a6a, 0xe8e8e8, 0x6a2a2a, 0x8a8a8a, 0x4a3a2a],
    lamp: [1.6, 2.8, 4.0], music: { root: 45, bpm: 120 },
    map: ['#5560a0', '#1e2340'], mapIcon: 'city',
  },
  {
    id: 'hospital', name: 'St. Mercy', sub: 'Quarantine Zone',
    sky: { top: 0x4a6a8a, horizon: 0xd8e0e0, fog: 0xc0ccc8, sun: 0xf6fff4, sunDir: [-0.4, 0.5, -0.75], cloud: 1.3 },
    fogNear: 55, fogFar: 280,
    tods: ['overcast', 'day', 'night', 'dusk', 'overcast', 'night', 'day', 'overcast', 'dusk', 'night'],
    ground: { color: 0xa8aca6, color2: 0x92968f, pattern: 'concrete' },
    road: { color: 0x45484c, line: 0xff4a4a, style: 'asphalt' },
    near: [['hazbarrel', 3], ['tent', 2], ['ambulance', 1], ['fence', 3], ['barrier', 2], ['lamp', 2]],
    mid: [['hospital', 4], ['tent', 2], ['ambulance', 1]],
    far: [['skyscraper', 3], ['hospital', 2]],
    weather: 'spores', fires: 0.4,
    outfits: [0xa8d0e8, 0xf0f0f0, 0x8ab0c8, 0x7ad0a0, 0xd0e8f0, 0xe8a0a0],
    lamp: [2.4, 3.4, 3.0], music: { root: 44, bpm: 108 },
    map: ['#b9d6cf', '#4c7a78'], mapIcon: 'cross',
  },
  {
    id: 'arctic', name: 'Frostbite Base', sub: 'Arctic Outpost',
    sky: { top: 0x3f86d4, horizon: 0xd6ebfa, fog: 0xc8def0, sun: 0xfff8ee, sunDir: [0.5, 0.4, -0.7], cloud: 1.1 },
    fogNear: 60, fogFar: 300,
    tods: ['day', 'overcast', 'day', 'night', 'dusk', 'overcast', 'night', 'day', 'overcast', 'night'],
    ground: { color: 0xf0f5fa, color2: 0xd6e2ec, pattern: 'snow' },
    road: { color: 0x8c97a6, line: 0x2f7dff, style: 'snow' },
    near: [['ice', 3], ['snowpine', 3], ['crates', 2], ['barrels', 1], ['snowman', 1]],
    mid: [['quonset', 3], ['radar', 2], ['fueltank', 2], ['snowpine', 4]],
    far: [['snowmountain', 5], ['snowpine', 3]],
    weather: 'snow', fires: 0.3,
    outfits: [0xff6a2a, 0xe83a3a, 0x2a6ae8, 0xf0c020, 0x3a3a3a, 0x2aa0a0],
    lamp: [3.0, 3.0, 3.3], music: { root: 38, bpm: 106 },
    map: ['#e6f2fb', '#7fa6c8'], mapIcon: 'snow',
  },
  {
    id: 'volcano', name: 'Hellfire Caldera', sub: 'Volcanic Wastes',
    sky: { top: 0x2a0f14, horizon: 0xff7a40, fog: 0x7a3020, sun: 0xffb070, sunDir: [-0.3, 0.25, -0.9], cloud: 1.3 },
    fogNear: 50, fogFar: 260, todStrength: 0.35,
    tods: ['dusk', 'night', 'dusk', 'night', 'dusk', 'night', 'dusk', 'night', 'dusk', 'night'],
    ground: { color: 0x3a302c, color2: 0x241d1b, pattern: 'lava' },
    road: { color: 0x2a2628, line: 0xff7a20, style: 'basalt' },
    near: [['lavarock', 4], ['deadtree', 2], ['bones', 2], ['spike', 3]],
    mid: [['pillar', 3], ['lavapool', 2], ['deadtree', 2], ['spike', 2]],
    far: [['volcano', 4], ['pillar', 2]],
    weather: 'embers', fires: 0.8,
    outfits: [0x2a2422, 0x4a2a22, 0x3a3a3a, 0x6a3a1a, 0x5a1a1a],
    skinTint: [1.15, 0.8, 0.7],
    lamp: [4.0, 1.8, 0.6], music: { root: 41, bpm: 124 },
    map: ['#ff7a3a', '#3a1212'], mapIcon: 'volcano',
  },
  {
    id: 'space', name: 'Moonbase Omega', sub: 'Lunar Colony',
    sky: { top: 0x000006, horizon: 0x0c1030, fog: 0x0a0c1c, sun: 0xffffff, sunDir: [0.5, 0.45, -0.7], cloud: 0.0 },
    fogNear: 110, fogFar: 460, todStrength: 0,
    tods: ['space', 'space', 'space', 'space', 'space', 'space', 'space', 'space', 'space', 'space'],
    ground: { color: 0x8e8e94, color2: 0x6c6c72, pattern: 'craters' },
    road: { color: 0x474b56, line: 0x5cf3ff, style: 'metal' },
    near: [['moonrock', 4], ['antenna', 2], ['solar', 2], ['crater', 2]],
    mid: [['dome', 3], ['module', 3], ['rover', 1], ['solar', 2]],
    far: [['craterrim', 5]],
    weather: 'none', fires: 0.1, planet: true, gravity: 0.42,
    outfits: [0xf0f0f0, 0xff8a2a, 0xe8e8f0, 0x5a8ad0],
    lamp: [1.2, 3.2, 4.0], music: { root: 47, bpm: 118 },
    map: ['#3a3f6a', '#07081a'], mapIcon: 'planet',
  },
];

/** Static facts about level n (1..100). */
export function levelInfo(n) {
  n = Math.max(1, Math.min(LEVELS, Math.floor(n)));
  const ri = Math.min(REGIONS.length - 1, Math.floor((n - 1) / 10));
  const idx = (n - 1) % 10;
  const region = REGIONS[ri];
  return {
    n, ri, idx, region,
    mode: SCHEDULE[idx],
    tod: region.tods[idx],
    ramp: 1 - Math.exp(-(n - 1) / 40), // 0 at level 1, ~0.9 at level 100
    seed: n * 7919 + 13,
  };
}

// ---------------------------------------------------------------- atmosphere

const TOD = {
  day:      null,
  dusk:     { top: 0x3b2a78, horizon: 0xff9a5c, fog: 0xe0937a, sun: 0xffa868, w: 0.72, sunY: 0.13, sunI: 0.8, hemiI: 0.85, night: 0.25, fogK: 0.85, cloud: 1.0 },
  night:    { top: 0x03061a, horizon: 0x1c2552, fog: 0x161c3c, sun: 0x9fb4ff, w: 0.86, sunY: 0.55, sunI: 0.5, hemiI: 0.55, night: 1, fogK: 0.75, cloud: 0.6 },
  overcast: { top: 0x8995a6, horizon: 0xc6ccd3, fog: 0xb6bdc6, sun: 0xe8eef6, w: 0.65, sunY: 0.6, sunI: 0.55, hemiI: 1.2, night: 0.08, fogK: 0.8, cloud: 1.6 },
  space:    { top: 0x000006, horizon: 0x0c1030, fog: 0x0a0c1c, sun: 0xffffff, w: 0, sunY: 0.45, sunI: 1.15, hemiI: 0.45, night: 1, fogK: 1, cloud: 0 },
};

/** Final lighting/sky parameters for a region + time of day (+ seeded jitter). */
export function atmosphere(region, tod, seed = 1) {
  const r = mulberry32(seed);
  const s = region.sky;
  const T = TOD[tod];
  const k = T ? T.w * (region.todStrength ?? 1) : 0;
  const mix = (a, b) => new THREE.Color(a).lerp(new THREE.Color(b), k);
  const top = T ? mix(s.top, T.top) : new THREE.Color(s.top);
  const horizon = T ? mix(s.horizon, T.horizon) : new THREE.Color(s.horizon);
  const fog = T ? mix(s.fog, T.fog) : new THREE.Color(s.fog);
  const sun = T ? mix(s.sun, T.sun) : new THREE.Color(s.sun);
  if (tod === 'space') { top.set(s.top); horizon.set(s.horizon); fog.set(s.fog); sun.set(s.sun); }
  // small per-level hue drift so neighbouring levels never look identical
  const hs = (r() - 0.5) * 0.03;
  for (const c of [top, horizon, fog]) c.offsetHSL(hs, (r() - 0.5) * 0.06, 0);
  const sd = new THREE.Vector3(...s.sunDir);
  sd.applyAxisAngle(new THREE.Vector3(0, 1, 0), (r() - 0.5) * 0.9);
  if (T && T.sunY !== undefined) sd.y = T.sunY + (tod === 'night' ? 0 : (r() - 0.5) * 0.08);
  sd.normalize();
  const night = T ? T.night * (tod === 'space' ? 1 : Math.max(0.3, region.todStrength ?? 1)) : 0;
  return {
    top, horizon, fog, sun, sunDir: sd,
    sunI: (T ? T.sunI : 1) * (tod === 'space' ? 2.6 : 2.5),
    hemiI: (T ? T.hemiI : 1) * 1.15,
    hemiSky: horizon.clone().lerp(new THREE.Color(0xffffff), 0.35),
    hemiGround: new THREE.Color(region.ground.color).multiplyScalar(0.7).lerp(fog, 0.3),
    night,
    cloud: (T ? T.cloud : 1) * s.cloud,
    fogNear: region.fogNear * (T ? T.fogK : 1),
    fogFar: region.fogFar * (T ? T.fogK : 1),
    lamps: night > 0.2,
    tod,
  };
}
