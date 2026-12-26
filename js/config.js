// Content tables and tuning constants shared by every game mode.

export const MAX_VISIBLE_SOLDIERS = 120;
export const MAX_SOLDIERS = 260;
export const OVERFLOW_DMG = 0.01;   // +damage per soldier gained past MAX_SOLDIERS
export const BULLET_Y = 0.78;

/**
 * Weapon tiers in upgrade order. Every level starts on the pistol; better guns
 * are earned inside the level (weapon crates, power fields, pickups).
 */
export const WEAPONS = [
  { id: 'pistol',  name: 'Pistol',        dmg: 1.0, rate: 1.9,  speed: 46, spread: 0.02,  pellets: 1, pierce: 0, color: [3.2, 2.4, 1.0], len: 0.55, width: 0.07, sound: 'gun_pistol',  gun: [0.16, 0.16, 0.18], gunLen: 0.75, glow: 0 },
  { id: 'smg',     name: 'SMG',           dmg: 0.9, rate: 4.6,  speed: 50, spread: 0.05,  pellets: 1, pierce: 0, color: [3.4, 2.2, 0.8], len: 0.6,  width: 0.07, sound: 'gun_smg',     gun: [0.10, 0.10, 0.11], gunLen: 0.95, glow: 0 },
  { id: 'rifle',   name: 'Assault Rifle', dmg: 2.0, rate: 4.4,  speed: 56, spread: 0.03,  pellets: 1, pierce: 0, color: [3.6, 2.0, 0.6], len: 0.8,  width: 0.08, sound: 'gun_rifle',   gun: [0.22, 0.24, 0.16], gunLen: 1.25, glow: 0 },
  { id: 'shotgun', name: 'Shotgun',       dmg: 1.5, rate: 1.8,  speed: 48, spread: 0.14,  pellets: 6, pierce: 0, color: [3.6, 1.6, 0.5], len: 0.45, width: 0.09, sound: 'gun_shotgun', gun: [0.30, 0.18, 0.10], gunLen: 1.15, glow: 0 },
  { id: 'minigun', name: 'Minigun',       dmg: 1.9, rate: 11.0, speed: 60, spread: 0.06,  pellets: 1, pierce: 0, color: [3.8, 2.6, 1.0], len: 0.9,  width: 0.07, sound: 'gun_minigun', gun: [0.42, 0.44, 0.48], gunLen: 1.35, glow: 0 },
  { id: 'plasma',  name: 'Plasma Rifle',  dmg: 7.0, rate: 4.2,  speed: 54, spread: 0.03,  pellets: 1, pierce: 1, color: [0.6, 3.2, 4.0], len: 1.0,  width: 0.16, sound: 'gun_plasma',  gun: [0.10, 0.55, 0.75], gunLen: 1.2,  glow: 1 },
  { id: 'rail',    name: 'Rail Cannon',   dmg: 22,  rate: 2.1,  speed: 80, spread: 0.01,  pellets: 1, pierce: 5, color: [4.0, 0.9, 3.6], len: 2.4,  width: 0.11, sound: 'gun_rail',    gun: [0.70, 0.12, 0.65], gunLen: 1.45, glow: 1 },
];
export const MAX_WEAPON = WEAPONS.length - 1;

/** Effective single-soldier DPS used by the level generators' power model. */
export function weaponDps(tier) {
  const w = WEAPONS[Math.min(tier, MAX_WEAPON)];
  return w.dmg * w.rate * w.pellets * (1 + 0.35 * Math.min(w.pierce, 3));
}

/**
 * Zombie archetypes. hp is multiplied by the level's toughness, `wall` is
 * damage per second dealt to a barricade, `bite` is how many soldiers it can
 * take down before it is spent.
 */
export const ENEMY_TYPES = {
  // speed: units/s. gait: the speed the walk cycle was animated for (legs speed up with it)
  walker:   { hp: 2.2, speed: 5.7,  gait: 1.9,  r: 0.42, scale: 1.0,  sx: 1.0,  bite: 1,   wall: 1.0, mass: 1 },
  runner:   { hp: 1.4, speed: 8.6,  gait: 4.3,  r: 0.36, scale: 0.96, sx: 0.84, bite: 1,   wall: 0.8, mass: 0.8 },
  armored:  { hp: 7.0, speed: 4.8,  gait: 1.6,  r: 0.45, scale: 1.08, sx: 1.05, bite: 1,   wall: 1.6, mass: 1.3, acc: 1 },
  exploder: { hp: 4.0, speed: 4.5,  gait: 1.5,  r: 0.52, scale: 1.12, sx: 1.3,  bite: 2,   wall: 8,   mass: 1.5, acc: 2 },
  brute:    { hp: 26,  speed: 3.4,  gait: 1.35, r: 0.95, scale: 2.1,  sx: 1.12, bite: 4,   wall: 6,   mass: 5 },
  boss:     { hp: 300, speed: 1.6,  gait: 1.0,  r: 2.0,  scale: 4.4,  sx: 1.1,  bite: 999, wall: 40,  mass: 40 },
};

/** sRGB triplet -> linear (instance colours go straight into the shader). */
export const lin = (c) => c.map((v) => Math.pow(v, 2.2));

/** Zombie skin tones (sRGB, tinted per instance): sickly greens and greys. */
export const SKINS = [
  [0.56, 0.70, 0.42], [0.50, 0.64, 0.47], [0.62, 0.66, 0.50], [0.52, 0.60, 0.56],
  [0.66, 0.68, 0.52], [0.58, 0.66, 0.38], [0.54, 0.57, 0.48],
].map(lin);

/** In-level upgrade items (crates, lane drops, pickups). */
export const ITEMS = {
  squad:     { caption: 'SOLDIERS',  color: '#8fe4ff', crate: 'blue' },
  weapon:    { caption: 'NEW GUN',   color: '#ffd23f', crate: 'gold' },
  rate:      { caption: 'FIRE RATE', color: '#ffe066', crate: 'yellow' },
  dmg:       { caption: 'DAMAGE',    color: '#ff9b6b', crate: 'orange' },
  repair:    { caption: 'REPAIR',    color: '#7dff9a', crate: 'green' },
  turret:    { caption: 'TURRET',    color: '#b0ff5c', crate: 'olive' },
  airstrike: { caption: 'AIRSTRIKE', color: '#ff6b6b', crate: 'red' },
  barrel:    { caption: '',          color: '#ff6b6b', crate: 'barrel' },
};

/** Kill-streak milestones that play the combo chime. */
export const COMBO_STEPS = [10, 25, 50, 100, 200, 400];
