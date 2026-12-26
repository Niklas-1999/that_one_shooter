// Shared level-generation maths for every mode.
//
// Balance is built on a "power model": a virtual player collects a fixed share
// of every upgrade the level offers, which gives the expected squad DPS at any
// moment. Zombie HP flow and crate / gate / boss toughness are expressed in
// seconds of that expected DPS. Upgrades the real player misses therefore make
// the level harder, and upgrades they grab make it easier, while the overall
// curve stays fair from level 1 to 100.

import * as THREE from 'three';
import { WEAPONS, MAX_WEAPON, MAX_SOLDIERS, OVERFLOW_DMG, weaponDps } from '../config.js';

/** Per-zombie HP multiplier. One pistol shot kills a walker on level 1. */
export const toughness = (n) => 0.45 * (1 + 0.012 * (n - 1));

/** Difficulty knobs derived from the level's ramp (0 at level 1, ~0.9 at 100). */
export function knobs(info) {
  const r = info.ramp;
  return {
    pressure: 0.36 + 0.24 * r,      // share of the squad's DPS the horde soaks up
    crateSec: 1.2 + 0.6 * r,        // seconds of full DPS to crack a supply crate
    interval: 3.6 + 0.6 * r,        // seconds between supply drops
    collect: 0.4,                   // share of upgrades the virtual player gets
    wallK: 0.6 + 0.6 * r,           // barricade damage multiplier
    countCap: Math.min(40, 10 + 0.25 * info.n), // max zombies spawned per second (more = bigger horde, weaker zombies)
  };
}

/** Smooth DPS of a (possibly fractional) weapon tier. */
export function tierDps(t) {
  t = Math.max(0, Math.min(MAX_WEAPON, t));
  const a = Math.floor(t), b = Math.min(MAX_WEAPON, a + 1);
  return weaponDps(a) + (weaponDps(b) - weaponDps(a)) * (t - a);
}

/** The virtual player used for balancing. */
export const SQUAD_CAP = MAX_SOLDIERS;

export class Expect {
  constructor(collect = 0.75) {
    this.c = collect;
    this.soldiers = 1; this.tier = 0; this.dmg = 0; this.rate = 0; this.turrets = 0; this.extraDmg = 1;
    this.queue = [];
    this.t = 0;
  }
  power() {
    return (Math.min(SQUAD_CAP, this.soldiers) + this.turrets * 2.2) * tierDps(this.tier) * (1 + this.dmg) * (1 + this.rate) * this.extraDmg;
  }
  /** Soldiers past the squad cap turn into +1% damage each (as in Game.applyItem). */
  overflow() {
    if (this.soldiers <= SQUAD_CAP) return;
    this.dmg += (this.soldiers - SQUAD_CAP) * OVERFLOW_DMG;
    this.soldiers = SQUAD_CAP;
  }
  /** Schedule an upgrade's expected effect `delay` seconds from now. */
  add(kind, v, delay = 6) { this.queue.push({ t: this.t + delay, kind, v }); }
  update(dt) {
    this.t += dt;
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i];
      if (q.t > this.t) continue;
      this.queue.splice(i, 1);
      const c = this.c;
      switch (q.kind) {
        case 'squad': this.soldiers += q.v * c; this.overflow(); break;
        case 'mul': this.soldiers *= 1 + (q.v - 1) * c; this.overflow(); break;
        case 'weapon': if (this.tier >= MAX_WEAPON) this.extraDmg *= 1 + 0.3 * c; else this.tier = Math.min(MAX_WEAPON, this.tier + c); break;
        case 'dmg': this.dmg += q.v / 100 * c; break;
        case 'rate': this.rate += q.v / 100 * c; break;
        case 'turret': this.turrets += c; break;
      }
    }
  }
}

/** Squad amount for a soldier crate given the expected squad size. */
export const squadAmount = (r, soldiers) => Math.max(1, Math.round(1 + Math.min(SQUAD_CAP, soldiers) * (0.26 + r() * 0.12)));

/** Weighted pick from [[item, weight], ...]. */
export function weighted(r, list) {
  let tot = 0;
  for (const [, w] of list) tot += Math.max(0, w);
  let x = r() * tot;
  for (const [k, w] of list) { x -= Math.max(0, w); if (x <= 0) return k; }
  return list[list.length - 1][0];
}

/** Zombie type mix for level n (weights). */
export function zombieMix(n) {
  return [
    ['walker', 1],
    ['runner', n >= 3 ? 0.12 + Math.min(0.2, n * 0.004) : 0],
    ['armored', n >= 8 ? 0.06 + Math.min(0.16, n * 0.002) : 0],
    ['exploder', n >= 6 ? 0.035 + Math.min(0.05, n * 0.0006) : 0],
  ];
}

/**
 * Fit the camera so that `half` world units either side of the look point stay
 * visible on any aspect ratio. Returns { pos, look, fov }.
 */
export function fitCamera(aspect, x, z, half, o = {}) {
  const fov = o.fov ?? 55;
  const pitch = o.pitch ?? 0.68;     // radians below horizontal
  const minDist = o.minDist ?? 15;
  const t = Math.tan(THREE.MathUtils.degToRad(fov) / 2);
  const dist = Math.max(minDist, half / (t * Math.min(aspect, 1.6)));
  const look = new THREE.Vector3(x, o.lookY ?? 0, z);
  const pos = new THREE.Vector3(x * (o.follow ?? 0.5) + (o.dx ?? 0), look.y + Math.sin(pitch) * dist, z + Math.cos(pitch) * dist);
  look.x = x * (o.lookFollow ?? 0.4);
  return { pos, look, fov };
}

export { WEAPONS };
