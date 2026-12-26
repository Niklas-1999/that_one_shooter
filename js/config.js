// Balance, content tables and tuning knobs.

export const ROAD_HALF = 5.2;          // half width of the drivable bridge deck
export const MAX_VISIBLE_SOLDIERS = 140;
export const SQUAD_SPEED = 8.2;        // forward units / second
export const BULLET_Y = 0.78;

/** Weapon tiers, in upgrade order. dps/soldier roughly doubles every ~1.5 tiers. */
export const WEAPONS = [
  { id: 'pistol',  name: 'Pistol',        dmg: 1.0, rate: 2.6,  speed: 46, spread: 0.025, pellets: 1, pierce: 0, color: [3.2, 2.4, 1.0],  len: 0.55, width: 0.07, sound: 'gun_pistol',  gun: [0.16, 0.16, 0.18], gunLen: 0.8, glow: 0 },
  { id: 'smg',     name: 'SMG',           dmg: 1.0, rate: 5.0,  speed: 50, spread: 0.05,  pellets: 1, pierce: 0, color: [3.4, 2.2, 0.8],  len: 0.6,  width: 0.07, sound: 'gun_smg',     gun: [0.10, 0.10, 0.11], gunLen: 0.95, glow: 0 },
  { id: 'rifle',   name: 'Assault Rifle', dmg: 2.2, rate: 4.6,  speed: 56, spread: 0.03,  pellets: 1, pierce: 0, color: [3.6, 2.0, 0.6],  len: 0.8,  width: 0.08, sound: 'gun_rifle',   gun: [0.22, 0.24, 0.16], gunLen: 1.25, glow: 0 },
  { id: 'shotgun', name: 'Shotgun',       dmg: 1.7, rate: 1.9,  speed: 48, spread: 0.13,  pellets: 5, pierce: 0, color: [3.6, 1.6, 0.5],  len: 0.45, width: 0.09, sound: 'gun_shotgun', gun: [0.30, 0.18, 0.10], gunLen: 1.15, glow: 0 },
  { id: 'minigun', name: 'Minigun',       dmg: 2.0, rate: 11.5, speed: 60, spread: 0.06,  pellets: 1, pierce: 0, color: [3.8, 2.6, 1.0],  len: 0.9,  width: 0.07, sound: 'gun_minigun', gun: [0.42, 0.44, 0.48], gunLen: 1.35, glow: 0 },
  { id: 'plasma',  name: 'Plasma Rifle',  dmg: 7.5, rate: 4.4,  speed: 54, spread: 0.03,  pellets: 1, pierce: 1, color: [0.6, 3.2, 4.0],  len: 1.0,  width: 0.16, sound: 'gun_plasma',  gun: [0.10, 0.55, 0.75], gunLen: 1.2, glow: 1 },
  { id: 'rail',    name: 'Rail Cannon',   dmg: 24,  rate: 2.3,  speed: 80, spread: 0.01,  pellets: 1, pierce: 4, color: [4.0, 0.9, 3.6],  len: 2.4,  width: 0.11, sound: 'gun_rail',    gun: [0.70, 0.12, 0.65], gunLen: 1.45, glow: 1 },
];
export const MAX_WEAPON = WEAPONS.length - 1;

/** Permanent upgrades bought with coins. */
export const UPGRADES = [
  { id: 'squad',  name: 'Squad',      desc: '+1 starting soldier',  base: 35,  growth: 1.5,  max: 40, icon: 'squad' },
  { id: 'power',  name: 'Firepower',  desc: '+15% bullet damage',   base: 45,  growth: 1.42, max: 99, icon: 'power' },
  { id: 'rate',   name: 'Fire Rate',  desc: '+7% fire rate',        base: 55,  growth: 1.45, max: 30, icon: 'rate' },
  { id: 'income', name: 'Income',     desc: '+12% coins earned',    base: 70,  growth: 1.55, max: 99, icon: 'income' },
  { id: 'armory', name: 'Armory',     desc: 'Start with a better gun', base: 500, growth: 3.4, max: 3, icon: 'armory' },
];

export function upgradeCost(u, level) {
  return Math.round(u.base * Math.pow(u.growth, level) / 5) * 5;
}

export const ENEMY_TYPES = {
  grunt:  { hp: 2.2, speed: 2.4, r: 0.42, scale: 1.0,  bite: 1, coins: 1, tint: [0.42, 0.85, 0.36] },
  runner: { hp: 1.2, speed: 5.0, r: 0.36, scale: 0.85, bite: 1, coins: 1, tint: [1.0, 0.55, 0.18] },
  brute:  { hp: 22,  speed: 1.7, r: 0.95, scale: 2.1,  bite: 4, coins: 4, tint: [0.62, 0.36, 0.95] },
  boss:   { hp: 300, speed: 1.35, r: 2.0, scale: 4.4,  bite: 999, coins: 25, tint: [0.95, 0.22, 0.25] },
};

/** Enemy HP multiplier per level: gentle early, steeper later. */
export function hpScale(level) {
  // fitted to the meta-upgrade power curve (squad, firepower, fire rate, armory)
  const l = level - 1;
  return (1 + 0.35 * l + 0.01 * l * l) * Math.pow(1.09, l);
}

/** Damage needed to bump a gate one step. */
export function gateStepCost(level) {
  return 3 * hpScale(level);
}

export function levelReward(level) {
  return Math.round(40 * Math.pow(1.15, level - 1) + 15 * level);
}

/** Biome palettes; a biome lasts 4 levels then cycles. */
export const BIOMES = [
  {
    name: 'Azure Coast',
    skyTop: 0x2f7fe0, skyHorizon: 0xc7ecff, sun: 0xfff1d0, sunDir: [0.35, 0.55, -0.75],
    fog: 0xb9e2fb, fogNear: 90, fogFar: 340,
    waterDeep: 0x0b4f8a, waterShallow: 0x1ba6d6,
    road: 0x4d5566, roadLine: 0xffffff, rail: 0xf3f5f9, railAccent: 0xff4d5e, pillar: 0xdfe4ea,
    ground: 0x6cc24a, rock: 0x9aa3ad, tree: 0x3fae5a, trunk: 0x8a5a3b, sand: 0xf2dca0,
    hemiSky: 0xcfe9ff, hemiGround: 0x6a8a6a, sunIntensity: 2.6, hemiIntensity: 1.25,
    lamp: [3.0, 2.6, 1.8], night: 0, palms: true, cloud: 1.0,
  },
  {
    name: 'Sunset Bay',
    skyTop: 0x3b2a78, skyHorizon: 0xffa36c, sun: 0xffc48a, sunDir: [-0.4, 0.18, -0.9],
    fog: 0xf1a184, fogNear: 80, fogFar: 320,
    waterDeep: 0x24306e, waterShallow: 0x8d5f9e,
    road: 0x4a4258, roadLine: 0xffe7c2, rail: 0xf7e6dc, railAccent: 0xffb13b, pillar: 0xe8cfc4,
    ground: 0x8fae4a, rock: 0xb08a7a, tree: 0x5c9e4a, trunk: 0x6e4430, sand: 0xf0c28e,
    hemiSky: 0xffc7a8, hemiGround: 0x5a4a6a, sunIntensity: 2.4, hemiIntensity: 1.1,
    lamp: [3.2, 2.2, 1.2], night: 0.25, palms: true, cloud: 0.9,
  },
  {
    name: 'Neon Night',
    skyTop: 0x05061a, skyHorizon: 0x3a1a66, sun: 0xb9a8ff, sunDir: [0.2, 0.3, -0.9],
    fog: 0x24133f, fogNear: 70, fogFar: 280,
    waterDeep: 0x050a1e, waterShallow: 0x1a1d4a,
    road: 0x22243a, roadLine: 0x5cf3ff, rail: 0x2c2f4a, railAccent: 0xff3df2, pillar: 0x34385a,
    ground: 0x2b2d4f, rock: 0x3b3f66, tree: 0x2a8f8f, trunk: 0x2a2440, sand: 0x3a3360,
    hemiSky: 0x8a7cff, hemiGround: 0x201a3a, sunIntensity: 1.25, hemiIntensity: 0.95,
    lamp: [1.2, 3.4, 4.0], night: 1, palms: false, cloud: 0.35,
  },
  {
    name: 'Frost Fjord',
    skyTop: 0x3f86d4, skyHorizon: 0xd6ebfa, sun: 0xfff8ee, sunDir: [0.5, 0.42, -0.7],
    fog: 0xc4dcf0, fogNear: 95, fogFar: 340,
    waterDeep: 0x235d82, waterShallow: 0x5fb5d3,
    road: 0x4a5262, roadLine: 0xffffff, rail: 0xe8eef6, railAccent: 0x2f7dff, pillar: 0xdfe6ee,
    ground: 0xf4f8fc, rock: 0x8f9cab, tree: 0x2f7a5a, trunk: 0x5e4636, sand: 0xe6eef5,
    hemiSky: 0xdceeff, hemiGround: 0x6a8296, sunIntensity: 2.1, hemiIntensity: 1.0,
    lamp: [3.0, 3.0, 3.2], night: 0, palms: false, cloud: 1.1,
  },
  {
    name: 'Canyon Lagoon',
    skyTop: 0x3c8ee0, skyHorizon: 0xffe3b8, sun: 0xfff0c8, sunDir: [-0.45, 0.5, -0.72],
    fog: 0xf5d9b0, fogNear: 85, fogFar: 330,
    waterDeep: 0x0d6e73, waterShallow: 0x2ccbb8,
    road: 0x5a4c46, roadLine: 0xfff4d6, rail: 0xfff1e0, railAccent: 0x2ccbb8, pillar: 0xe9c9a3,
    ground: 0xd9935a, rock: 0xc4693f, tree: 0x6c9c3c, trunk: 0x7a4a2c, sand: 0xf0c890,
    hemiSky: 0xffe8c8, hemiGround: 0x8a5a3a, sunIntensity: 2.7, hemiIntensity: 1.15,
    lamp: [3.2, 2.6, 1.6], night: 0, palms: true, cloud: 0.7,
  },
];

export const biomeFor = (level) => BIOMES[Math.floor((level - 1) / 4) % BIOMES.length];
