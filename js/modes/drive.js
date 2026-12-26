// ROAD RAGE: drive an armored pickup up a zombie-choked highway. Plow
// through the horde (every kill fills the nitro), jump the ramps over
// roadblocks (landing sends a shockwave), dodge wrecks, let the roof turret
// soften up brutes, and reach the finish line with the truck in one piece.

import * as THREE from 'three';
import { ENEMY_TYPES, WEAPONS, BULLET_Y } from '../config.js';
import { mulberry32, clamp, rand, damp, fmt } from '../utils.js';
import { Crate, Ramp, Obstacle, Pickup, FinishLine } from '../objects.js';
import { FXWorld } from '../fx.js';
import { Audio } from '../audio.js';
import { Save } from '../save.js';
import { toughness, zombieMix, weighted } from './common.js';

const ROAD = 6.4;
const CAR_HW = 1.15;          // half width
const CAR_FRONT = 2.5;        // nose distance ahead of the car origin
const CAR_BACK = 2.6;
const BOOST_T = 3.4;
const ARENA = 40;             // boss standoff this far before the finish line

export class DriveMode {
  constructor(game, info) {
    this.g = game; this.info = info; this.n = info.n;
    this.r = mulberry32(info.seed);
    this.S = toughness(info.n);
    this.range = 46;
    this.music = 'drive';
    this.separation = 4;
    this.showSquad = false;
    this.camLag = 6;
    this.length = 520 + 22 * info.n;
    this.base = 15 + 0.035 * info.n;
    this.dmgK = 1 + 0.5 * info.ramp;
    this.ramps = []; this.obstacles = []; this.pickups = [];
    this.generate();
  }

  layout() { return { roadHalf: ROAD, mode: 'drive', seed: this.info.seed }; }

  generate() {
    const r = this.r, n = this.n;
    const ev = [];
    const end = -this.length;
    let z = -40;
    let pickupZ = -110;
    let gunGiven = 0;
    const mix = zombieMix(n).map(([t, w]) => [t, t === 'exploder' ? Math.min(w, 0.025) : w]);
    const hpZ = ENEMY_TYPES.walker.hp * this.S;
    const horde = (z0, w, depth, count) => {
      const cx = r.range(-ROAD + w, ROAD - w);
      for (let i = 0; i < count; i++) {
        const type = weighted(r, mix);
        ev.push({ t: 'z', type, x: clamp(cx + r.range(-w, w), -ROAD + 0.5, ROAD - 0.5), z: z0 - r() * depth, hp: ENEMY_TYPES[type].hp * this.S });
      }
    };
    while (z > end + ARENA + 110) {
      const roll = r();
      const dens = 1 + n * 0.012 + 0.5 * this.info.ramp;
      if (roll < 0.36) {
        // a loose crowd
        horde(z, r.range(2.5, 5), r.range(8, 16), Math.round((7 + r.int(0, 6)) * dens));
        if (n >= 3 && r() < 0.35) ev.push({ t: 'barrel', x: r.range(-ROAD + 1, ROAD - 1), z: z - r.range(2, 8) });
        z -= r.range(18, 28);
      } else if (roll < 0.5) {
        // a wall of the dead, side to side
        const cnt = Math.round((14 + r.int(0, 8)) * dens);
        for (let i = 0; i < cnt; i++) {
          const type = weighted(r, mix);
          ev.push({ t: 'z', type, x: -ROAD + 0.5 + (2 * ROAD - 1) * (i / cnt) + r.range(-0.2, 0.2), z: z - r.range(0, 3), hp: ENEMY_TYPES[type].hp * this.S });
        }
        z -= r.range(22, 30);
      } else if (roll < 0.64) {
        // ramp, then a roadblock to jump, then zombies to land on
        const x = r.range(-ROAD + 2.4, ROAD - 2.4);
        ev.push({ t: 'ramp', x, z, w: 3.6 });
        if (n >= 5 && r() < 0.75) {
          const bz = z - 9;
          for (let bx = -ROAD + 1.6; bx < ROAD; bx += 3.2) ev.push({ t: 'obs', kind: 'barrier', x: bx, z: bz, rot: 0 });
        }
        horde(z - 18, 3, 8, Math.round(9 * dens));
        z -= 40;
      } else if (roll < 0.76 && n >= 5) {
        // wrecks to weave around
        const cnt = 1 + (r() < 0.3 + this.info.ramp * 0.4 ? 1 : 0);
        for (let i = 0; i < cnt; i++) ev.push({ t: 'obs', kind: r() < 0.25 && n >= 15 ? 'bus' : 'wreck', x: r.range(-ROAD + 1.6, ROAD - 1.6), z: z - i * 9, rot: r.range(-0.5, 0.5) + (r() < 0.4 ? Math.PI / 2 : 0), variant: r.int(0, 2) });
        horde(z - 6, 4, 10, Math.round(6 * dens));
        z -= 30;
      } else if (roll < 0.86 && n >= 8) {
        // brutes guarding the road
        const nb = 1 + (r() < this.info.ramp ? 1 : 0);
        for (let i = 0; i < nb; i++) ev.push({ t: 'z', type: 'brute', x: r.range(-ROAD + 1.5, ROAD - 1.5), z: z - i * 4, hp: ENEMY_TYPES.brute.hp * this.S * 1.4 });
        horde(z - 3, 4, 6, Math.round(6 * dens));
        z -= 26;
      } else {
        // a big shambling horde
        horde(z, ROAD - 1, 20, Math.round((18 + r.int(0, 10)) * dens));
        z -= 34;
      }
      if (z < pickupZ) {
        const kind = gunGiven < 1 + Math.floor(n / 25) && r() < 0.6 ? 'gun' : r.pick(n >= 40 ? ['repair', 'nitro', 'repair', 'repair'] : ['repair', 'nitro', 'nitro', 'repair']);
        if (kind === 'gun') gunGiven++;
        ev.push({ t: 'pickup', kind, x: r.range(-ROAD + 1.5, ROAD - 1.5), z: z + 8 });
        pickupZ = z - r.range(90, 140) * (1 - 0.25 * this.info.ramp);
      }
    }
    this.events = ev.sort((a, b) => b.z - a.z);
    this.evIdx = 0;
    this.finishZ = end;
    this.arenaZ = end + ARENA;
    this.hpZ = hpZ;
  }

  setup() {
    const g = this.g;
    g.sq.z = 0; g.sq.x = g.sq.tx = 0;
    g.sq.minX = -ROAD + CAR_HW + 0.2; g.sq.maxX = ROAD - CAR_HW - 0.2;
    this.car = { v: 0, y: 0, vy: 0, air: false, airT: 0, pitch: 0, roll: 0, yaw: 0, hp: 100, nitro: 0, boost: 0, boostK: 0, ramp: null, clawT: 0, aim: 0, recoil: 0, engine: 0 };
    g.vehicle.root.visible = true;
    g.vehicle.setNight(g.world.atmos.night);
    g.bullets.y = 2.2;
    this.finish = new FinishLine(g.scene, { z: this.finishZ, half: ROAD });
    this.pose(0);
    g.ui.vehicle(1, 0);
  }

  start() {
    this.car.v = 4;
    if (!Save.data.tutorial.drive) this.g.ui.hint('Steer into the horde! Kills charge your NITRO.', 5);
    Audio.loop('engine', true, { vol: 0.5 });
  }

  // ---------------------------------------------------------------- squad hooks
  shooterCount() { return 2; }
  squadLabel() { return 'TRUCK'; }
  focus() { return [this.g.sq.x, this.g.sq.z]; }
  gunPos(i) {
    const c = this.car, sq = this.g.sq;
    const s = i % 2 ? 1 : -1;
    return [sq.x + Math.sin(c.aim) * 1.1 + s * 0.11, sq.z + 0.35 - Math.cos(c.aim) * 1.3, c.aim];
  }
  onShot() { this.car.recoil = 1; }
  canFire() { return !this.wrecked; }

  camera(aspect) {
    const sq = this.g.sq, c = this.car;
    const k = clamp(1.15 / aspect, 1, 1.7);
    const speedK = clamp(c.v / 25, 0, 1.2);
    const pos = new THREE.Vector3(sq.x * 0.65, 6.0 * k + c.y * 0.55, sq.z + 9.2 * k + speedK * 1.5);
    const look = new THREE.Vector3(sq.x * 0.85, 1 + c.y * 0.4, sq.z - 13);
    const fov = clamp(56 + speedK * 6 + c.boostK * 10, 50, 80);
    return { pos, look, fov };
  }

  pose(dt) {
    const g = this.g, c = this.car, sq = g.sq;
    g.vehicle.pose(sq.x, c.y, sq.z, c.yaw, c.pitch, c.roll, c.v, c.boostK, dt, g.time);
    g.vehicle.turret.rotation.y = -c.aim;
    c.recoil = Math.max(0, c.recoil - dt * 12);
    g.vehicle.recoil(c.recoil);
  }

  // ---------------------------------------------------------------- per-frame
  update(dt, ended = false) {
    const g = this.g, c = this.car, sq = g.sq;
    if (ended) {
      c.v = damp(c.v, this.wrecked ? 0 : 0, this.wrecked ? 4 : 1.5, dt);
      c.boostK = damp(c.boostK, 0, 4, dt);
      sq.z -= c.v * dt;
      if (!c.air) { c.y = 0; c.pitch = damp(c.pitch, 0, 6, dt); }
      else this.flight(dt);
      this.pose(dt);
      Audio.loopParams('engine', { rate: 0.6 + c.v / 30, vol: this.wrecked ? 0 : 0.35 });
      return;
    }
    // speed + nitro
    if (c.boost > 0) { c.boost -= dt; c.nitro = Math.max(0, c.boost / BOOST_T); }
    else if (c.nitro >= 1) this.startBoost();
    c.boostK = damp(c.boostK, c.boost > 0 ? 1 : 0, 6, dt);
    if (this.bossPhase && !this.bossDead) this.bossDrive(dt);
    else {
      const vt = c.boost > 0 ? 27 + this.n * 0.03 : this.base;
      c.v = damp(c.v, vt, c.boost > 0 ? 3 : c.v < vt ? 0.9 : 2, dt);
    }
    sq.z -= c.v * dt;
    if (!this.bossPhase && sq.z <= this.arenaZ + 45) this.startBoss();
    // steering feel
    const steer = sq.tx - sq.x;
    c.yaw = damp(c.yaw, clamp(-steer * 0.09, -0.35, 0.35), 8, dt);
    c.roll = damp(c.roll, clamp(steer * 0.03, -0.08, 0.08), 6, dt);
    this.spawn();
    this.ramping(dt);
    this.collisions(dt);
    this.turretAim(dt);
    for (const p of this.pickups) if (p.alive) p.update(dt, g.time);
    for (const o of this.obstacles) o.update(dt);
    this.pose(dt);
    // dust + exhaust
    if (!c.air && c.v > 8 && Math.random() < 0.5 * g.q.fx) {
      const col = g.world.region.ground.color;
      const cc = new THREE.Color(col);
      for (const s of [-1, 1]) g.fxSmoke.emit(sq.x + s * 1.05, 0.3, sq.z + 2.2, s * rand(0.3, 1), rand(0.4, 1.2), rand(2, 4), rand(0.6, 1), 0.6, 2.2, [cc.r, cc.g, cc.b, 0.35], [cc.r, cc.g, cc.b, 0], -0.2, 0.8);
    }
    if (c.boostK > 0.1) for (const s of [-1, 1]) g.fxAdd.emit(sq.x + s * 0.55, 0.7 + c.y, sq.z + 3.2, rand(-0.3, 0.3), rand(0, 0.5), rand(4, 8), 0.18, 0.9 * c.boostK, 0.2, [1, 2.2, 4.5, 1], [0.2, 0.4, 1.5, 0], 0, 1);
    Audio.loopParams('engine', { rate: 0.55 + c.v / 26 + c.boostK * 0.2, vol: 0.32 + c.boostK * 0.2 });
    g.ui.vehicle(c.hp / 100, c.boost > 0 ? c.boost / BOOST_T : c.nitro, c.boost > 0);
    if (sq.z <= this.finishZ && !this.done && (!this.bossPhase || this.bossDead)) {
      this.done = true;
      g.ui.toast('FINISH!', null, '#7dff9a');
      Audio.play('level_win', { vol: 0.4 });
      g.win();
    }
  }

  spawn() {
    const g = this.g, sq = g.sq;
    while (this.evIdx < this.events.length && this.events[this.evIdx].z > sq.z - 130) {
      const e = this.events[this.evIdx++];
      if (e.t === 'z') { const en = g.spawnEnemy(e.type, e.x, e.z, e.hp, { spawn: 1 }); en.face = rand(-0.5, 0.5); }
      else if (e.t === 'barrel') { const c = new Crate(g.scene, { kind: 'barrel', x: e.x, z: e.z, hp: Math.max(1, this.hpZ * 2) }); g.crates.push(c); }
      else if (e.t === 'ramp') this.ramps.push(new Ramp(g.scene, { x: e.x, z: e.z, w: e.w }));
      else if (e.t === 'obs') this.obstacles.push(new Obstacle(g.scene, { kind: e.kind, x: e.x, z: e.z, rot: e.rot, variant: e.variant }));
      else if (e.t === 'pickup') this.pickups.push(new Pickup(g.scene, { kind: e.kind, x: e.x, z: e.z }));
    }
    // clean up what's behind us
    if (g.frame % 30 === 0) {
      const cut = sq.z + 30;
      this.ramps = this.ramps.filter((rp) => { if (rp.z > cut) { rp.dispose(); return false; } return true; });
      this.obstacles = this.obstacles.filter((o) => { if (o.z > cut && (!o.vel || o.mesh.position.z > cut)) { o.dispose(); return false; } return true; });
      this.pickups = this.pickups.filter((p) => { if (!p.alive) return false; if (p.z > cut) { p.dispose(); return false; } return true; });
      for (const c of g.crates) if (c.alive && c.z > cut) c.dispose();
    }
  }

  ramping(dt) {
    const g = this.g, c = this.car, sq = g.sq;
    if (c.air) { this.flight(dt); return; }
    let on = null;
    for (const rp of this.ramps) {
      if (Math.abs(sq.x - rp.x) < rp.w / 2 + 0.3 && sq.z > rp.z && sq.z < rp.z + rp.len) { on = rp; break; }
    }
    if (on) {
      const k = 1 - (sq.z - on.z) / on.len;
      c.y = on.h * k;
      c.pitch = damp(c.pitch, Math.atan(on.h / on.len) * 1.4, 14, dt);
      c.ramp = on;
    } else if (c.ramp) {
      // left the lip: launch!
      const rp = c.ramp;
      c.ramp = null;
      if (sq.z <= rp.z + 0.5) {
        c.air = true; c.airT = 0;
        c.vy = 5.5 + c.v * 0.32;
        c.y = rp.h;
        Audio.play('jump', { vol: 0.7, rev: 0.3 });
        g.addTrauma(0.15);
      } else c.y = 0;
    } else {
      c.y = 0;
      c.pitch = damp(c.pitch, 0, 8, dt);
    }
  }

  flight(dt) {
    const g = this.g, c = this.car, sq = g.sq;
    c.airT += dt;
    c.vy -= 24 * FXWorld.gravity * dt;
    c.y += c.vy * dt;
    c.pitch = damp(c.pitch, clamp(c.vy * 0.035, -0.3, 0.35), 4, dt);
    if (c.y <= 0) {
      c.y = 0; c.air = false;
      const impact = Math.min(1, -c.vy / 14);
      c.vy = 0; c.pitch = -0.08 * impact;
      if (this.g.state !== 'play') return;
      Audio.play('land', { vol: 0.9, rev: 0.4 });
      g.addTrauma(0.35 + impact * 0.3); g.haptic(40);
      g.rings.spawn(sq.x, 0.15, sq.z, 0.6, 7, 0.55, [1, 0.8, 0.5], 3);
      const cc = new THREE.Color(g.world.region.ground.color);
      for (let i = 0; i < 26 * g.q.fx; i++) {
        const a = rand(0, 6.28);
        g.fxSmoke.emit(sq.x + Math.cos(a) * 1.5, 0.4, sq.z + Math.sin(a) * 2, Math.cos(a) * rand(3, 7), rand(0.5, 2), Math.sin(a) * rand(3, 7), rand(0.8, 1.4), 1, 3, [cc.r, cc.g, cc.b, 0.55], [cc.r, cc.g, cc.b, 0], -0.3, 1.5);
      }
      // shockwave
      let k = 0;
      for (const e of g.enemies) {
        if (e.dead) continue;
        const dx = e.x - sq.x, dz = e.z - sq.z, d = Math.hypot(dx, dz);
        if (d < 5.5 + e.r) {
          if (e.type === 'brute' || e.type === 'boss') { e.hp -= this.hpZ * 10; e.flash = 1; e.kx += dx / d * 8; e.kz += dz / d * 8; if (e.hp <= 0) g.killEnemy(e, { dx: dx / d, dz: dz / d, power: 6, up: 8, spin: true }); continue; }
          g.killEnemy(e, { dx: dx / (d || 1), dz: dz / (d || 1), power: rand(6, 11), up: rand(7, 12), spin: true, quiet: k++ > 3 });
        }
      }
      if (c.airT > 0.9) {
        g.labels.float(sq.x, 3.5, sq.z - 3, k >= 5 ? 'BIG AIR! x' + k : 'BIG AIR!', { size: 40, fill: '#ffd23f' });
        c.nitro = Math.min(1, c.nitro + 0.12);
      }
    }
  }

  startBoost() {
    const g = this.g, c = this.car;
    c.boost = BOOST_T;
    g.ui.toast('NITRO!', null, '#5cd2ff');
    Audio.play('nitro', { vol: 0.9, rev: 0.3 });
    g.addTrauma(0.25);
  }

  turretAim(dt) {
    const g = this.g, c = this.car, sq = g.sq;
    if (g.frame % 5 === 0) {
      let best = null, bs = Infinity;
      for (const e of g.enemies) {
        if (e.dead) continue;
        const ahead = sq.z - e.z;
        if (ahead < (e.type === 'boss' ? 2 : 6) || ahead > 40) continue;
        const s = ahead + Math.abs(e.x - sq.x) * 1.5 - (e.type === 'boss' ? 30 : e.type === 'brute' ? 25 : e.type === 'exploder' ? 12 : 0);
        if (s < bs) { bs = s; best = e; }
      }
      this.target = best;
    }
    const t = this.target;
    const want = t && !t.dead ? clamp(Math.atan2(t.x - sq.x, sq.z - t.z), -0.6, 0.6) : 0;
    c.aim = damp(c.aim, want, 10, dt);
  }

  collisions(dt) {
    const g = this.g, c = this.car, sq = g.sq;
    const boosting = c.boost > 0;
    const low = c.air && c.y > 1.1;
    // zombies
    let claw = 0;
    for (const e of g.enemies) {
      if (e.dead) continue;
      if (e.type === 'boss') { if (!low) this.bossContact(e, dt, boosting); continue; }
      const dz = e.z - sq.z;
      if (dz > CAR_BACK + 1 || dz < -CAR_FRONT - 1.2) continue;
      const dx = e.x - sq.x;
      if (Math.abs(dx) > CAR_HW + e.r) continue;
      if (low) continue;
      const front = dz < -CAR_FRONT + 1.2;
      if (c.v < 5.5) { claw++; e.contact = true; e.attack = Math.max(e.attack, 0.6); continue; }
      if (e.type === 'brute' && !boosting) {
        if (e.bumpT > 0) { e.kx += Math.sign(dx || 1) * 10 * dt; continue; }   // just hit: no repeat damage
        e.hp -= c.v * 1.1 * this.S * 2;
        e.flash = 1;
        if (e.hp <= 0) { this.ram(e, dx, true); continue; }
        this.damage(14, 'brute');
        c.v = 2.5;
        e.bumpT = 1.6; e.stagger = 1.2;
        e.kz -= 7; e.kx += Math.sign(dx || 1) * 7;
        e.z = sq.z - CAR_FRONT - e.r - 0.2;
        Audio.play('car_crash', { vol: 0.7, rate: 1.2 });
        g.addTrauma(0.5);
        continue;
      }
      if (!front && Math.abs(dx) < CAR_HW - 0.3 && dz > -CAR_FRONT + 1.2) {
        // zombie got under/along the side: shove away
        e.kx += Math.sign(dx || 1) * 6;
      }
      this.ram(e, dx, false);
      if (e.type === 'exploder' && !boosting) this.damage(2.5, 'exploder');
      else if (e.type === 'armored') c.v *= 0.97;
      else c.v *= boosting ? 0.998 : 0.988;
    }
    if (claw > 0) {
      c.clawT -= dt;
      if (c.clawT <= 0) { c.clawT = 0.35; this.damage(1.2 * claw, 'claw'); Audio.play('barricade_hit', { vol: 0.35 }); }
    }
    // obstacles
    for (const o of this.obstacles) {
      if (!o.alive) continue;
      if (Math.abs(o.x - sq.x) < o.hw + CAR_HW && sq.z - CAR_FRONT < o.z + o.hd && sq.z + CAR_BACK > o.z - o.hd) {
        if (low) continue;
        o.launch(Math.sign(o.x - sq.x || 1) * rand(2, 5), rand(5, 9), -c.v * 0.8);
        this.damage(boosting ? 8 : 18, 'crash');
        c.v = boosting ? c.v * 0.7 : 3;
        Audio.play('car_crash', { vol: 1, rev: 0.3 });
        g.addTrauma(0.8); g.haptic(70);
        g.hitstop = 0.06;
        for (let i = 0; i < 26 * g.q.fx; i++) g.chunks.emit(o.x, rand(0.4, 1.5), o.z + o.hd, rand(-5, 5), rand(3, 9), rand(-8, -2), rand(0.1, 0.3), i % 2 ? [0.5, 0.5, 0.52] : [0.75, 0.3, 0.15], 2);
        for (let i = 0; i < 20 * g.q.fx; i++) g.fxAdd.emit(o.x + rand(-1, 1), rand(0.4, 1.4), o.z + o.hd, rand(-6, 6), rand(1, 5), rand(-5, 2), rand(0.2, 0.4), 0.3, 0.05, [4, 3, 1.5, 1], [1.5, 0.5, 0.1, 0], 10, 2);
      }
    }
    // explosive barrels on the road
    for (const b of g.crates) {
      if (!b.alive || low) continue;
      if (Math.abs(b.x - sq.x) < CAR_HW + b.r && Math.abs(b.z - (sq.z - CAR_FRONT * 0.5)) < CAR_FRONT * 0.6 + b.r) {
        g.breakCrate(b, true);
        this.damage(6, 'barrel');
      }
    }
    // pickups
    for (const p of this.pickups) {
      if (!p.alive) continue;
      if (Math.abs(p.x - sq.x) < 1.9 && Math.abs(p.z - sq.z) < 2.6 && c.y < 3) this.collect(p);
    }
  }

  ram(e, dx, big) {
    const g = this.g, c = this.car;
    const side = (dx >= 0 ? 1 : -1) * rand(0.25, 0.9);
    const f = c.v;
    g.killEnemy(e, { dx: side, dz: -1, power: f * rand(0.7, 1.05), up: 3 + f * rand(0.2, 0.42), spin: true, quiet: Math.random() < 0.6 });
    if (Math.random() < 0.5) Audio.play('car_hit', { vol: 0.55, pan: dx / 6, rate: rand(0.9, 1.1) });
    g.addTrauma(big ? 0.4 : 0.03);
    c.nitro = c.boost > 0 ? c.nitro : Math.min(1, c.nitro + (big ? 0.12 : 0.014));
    if (big) { g.hitstop = 0.05; g.labels.float(e.x, 3, e.z, 'ROADKILL!', { size: 34, fill: '#ffd23f' }); }
  }

  damage(d, why) {
    const g = this.g, c = this.car;
    if (this.wrecked) return;
    c.hp = Math.max(0, c.hp - d * this.dmgK);
    (this.dmgLog ||= {})[why] = (this.dmgLog[why] || 0) + d * this.dmgK;
    g.ui.flashDamage?.();
    if (d >= 8) g.labels.float(g.sq.x, 3, g.sq.z, '-' + Math.round(d * this.dmgK), { size: 30, fill: '#ff6b6b' });
    if (c.hp <= 0) {
      this.wrecked = true;
      g.explode(g.sq.x, g.sq.z, 4, 0, { quiet: false });
      g.vehicle.root.visible = true;
      Audio.loop('engine', false);
      g.fail('WRECKED!');
    }
  }

  collect(p) {
    const g = this.g, c = this.car;
    p.dispose();
    Audio.play('pickup', { vol: 0.8, rev: 0.3 });
    g.rings.spawn(p.x, 0.2, p.z, 0.5, 4, 0.5, p.kind === 'repair' ? [0.4, 1, 0.5] : p.kind === 'nitro' ? [0.4, 0.8, 1] : [1, 0.8, 0.3], 3);
    if (p.kind === 'repair') { c.hp = Math.min(100, c.hp + 30); g.labels.float(p.x, 3, p.z, '+30 HP', { size: 36, fill: '#7dff9a' }); Audio.play('repair', { vol: 0.7 }); }
    else if (p.kind === 'nitro') { c.nitro = Math.min(1, c.nitro + 0.5); g.labels.float(p.x, 3, p.z, '+NITRO', { size: 36, fill: '#5cd2ff' }); }
    else g.upgradeWeapon(1);
  }

  moveEnemy(e, dt) {
    const g = this.g, sq = g.sq;
    const ahead = sq.z - e.z;
    if (e.type === 'boss') {
      const sp = e.speed * (e.stagger > 0 ? 0.2 : 1);
      e.z += sp * dt;
      e.x = clamp(e.x + clamp(sq.x - e.x, -1, 1) * 2.2 * dt, -ROAD + 1.5, ROAD - 1.5);
      e.z = Math.min(e.z, sq.z - CAR_FRONT - e.r * 0.8);
      e.face = clamp(sq.x - e.x, -1, 1) * 0.3;
      return;
    }
    if (e.bumpT > 0) e.bumpT -= dt;
    if (!e.active && ahead < 45) e.active = true;
    if (e.active && !e.contact) {
      const sp = e.speed * (e.stagger > 0 ? 0.3 : 1) * 0.8;
      const dx = clamp(sq.x - e.x, -1, 1) * (ahead > 0 && ahead < 25 ? 0.5 : 0.1);
      e.z += sp * dt;
      e.x = clamp(e.x + dx * sp * dt, -ROAD + 0.4, ROAD - 0.4);
      e.face = Math.atan2(dx, 1) * 0.5;
    }
    e.contact = false;
    if (ahead < -5) e.dead = true;
  }

  // ---------------------------------------------------------------- boss finale
  // The road ends in a standoff: the truck holds position while a boss and its
  // minions come at it. The turret chips away, kills and time fill the nitro,
  // and a full tank sends the truck charging into the boss for a huge hit.
  startBoss() {
    const g = this.g;
    this.bossPhase = true;
    this.smashT = 0;
    const P = Math.max(1, g.power());
    const hp = Math.max(ENEMY_TYPES.boss.hp * this.S, P * (9 + 8 * this.info.ramp));
    this.bossE = g.spawnEnemy('boss', 0, this.arenaZ - 40, hp, { active: true, spawn: 0, speedMul: 1.2 });
    this.minionT = 2.5;
    Audio.play('boss_roar', { vol: 0.95, rev: 0.5 });
    Audio.setMusic('boss', this.info.region.music);
    g.ui.toast('BOSS!', 'Fill your nitro, then RAM it!', '#ff4d5e');
    g.addTrauma(0.5);
  }

  bossDrive(dt) {
    const g = this.g, c = this.car, sq = g.sq;
    if (c.boost > 0) c.v = damp(c.v, 30, 4, dt);                 // charge!
    else {
      c.v = damp(c.v, clamp((sq.z - this.arenaZ) * 1.6, -9, this.base), 3, dt);
      c.nitro = Math.min(1, c.nitro + dt * 0.08);
    }
    const B = this.bossE;
    if (!B || B.dead) return;
    g.ui.bossBar(Math.max(0, B.hp / B.maxHp), 'BOSS');
    this.minionT -= dt;
    if (this.minionT <= 0) {
      this.minionT = Math.max(2.2, 3.6 - this.info.ramp * 1.2);
      const cnt = 3 + Math.floor(this.n / 12);
      for (let i = 0; i < cnt; i++) {
        const type = Math.random() < 0.3 ? 'runner' : 'walker';
        const m = g.spawnEnemy(type, clamp(B.x + rand(-4, 4), -ROAD + 0.6, ROAD - 0.6), B.z - rand(0.5, 3), ENEMY_TYPES[type].hp * this.S, { spawn: 0.3, active: true });
        m.face = rand(-0.4, 0.4);
      }
    }
  }

  bossContact(e, dt, boosting) {
    const g = this.g, c = this.car, sq = g.sq;
    const reach = CAR_FRONT + e.r * 0.8;
    if (sq.z - e.z > reach + 0.35 || Math.abs(e.x - sq.x) > CAR_HW + e.r * 0.8) return;
    if (boosting) {
      g.hitEnemy(e, e.maxHp * 0.25, e.x, [1, 0.8, 0.3], 0, -1, true);
      c.boost = 0; c.nitro = 0; c.v = -12;
      e.kz -= 80; e.stagger = 1.5;
      g.labels.float(e.x, 5, e.z, 'RAM!', { size: 48, fill: '#ffd23f' });
      Audio.play('car_crash', { vol: 1, rev: 0.4 });
      g.addTrauma(0.9); g.haptic(80); g.hitstop = 0.1;
      return;
    }
    this.smashT -= dt;
    if (this.smashT <= 0) {
      this.smashT = 1.1;
      e.attack = 1;
      this.damage(12, 'boss');
      c.v = -9;
      Audio.play('boss_stomp', { vol: 0.9 });
      g.addTrauma(0.6);
    }
  }

  onEnemyKilled(e) {
    if (this.bossPhase && !this.bossDead && this.car.boost <= 0) this.car.nitro = Math.min(1, this.car.nitro + 0.05);
  }

  onBossKilled(e) {
    const g = this.g;
    this.bossDead = true;
    g.ui.bossBar(null);
    Save.data.stats.bosses++;
    g.slowmo = 1.2;
    Audio.play('boss_die', { vol: 1, rev: 0.6 });
    Audio.setMusic('drive', this.info.region.music);
    g.explode(e.x, e.z, 4, 0, { quiet: true });
    g.rings.spawn(e.x, 0.15, e.z, 1, 14, 0.9, [1, 0.4, 0.3], 4);
    g.addTrauma(1); g.haptic(80);
    g.ui.toast('BOSS DOWN!', 'Cross the finish line!', '#ffd23f');
    for (const en of g.enemies) if (!en.dead && en !== e) g.killEnemy(en, { dx: rand(-0.5, 0.5), dz: -1, power: rand(3, 6), up: rand(3, 7), spin: true, quiet: true });
  }

  progress() { return clamp(-this.g.sq.z / this.length, 0, 1) * (this.bossPhase && !this.bossDead ? 0.97 : 1); }
  stars() { const h = this.car.hp; return h >= 70 ? 3 : h >= 35 ? 2 : 1; }
  starHint() { return ['Win', 'Truck above 35%', 'Truck above 70%']; }
  resultRows() {
    Save.data.tutorial.drive = true;
    return { rows: [['Truck', Math.round(this.car.hp) + '%'], ['Distance', fmt(Math.round(this.length)) + ' m'], ['Turret', WEAPONS[this.g.tier].name]] };
  }

  dispose() {
    const g = this.g;
    Audio.loop('engine', false);
    g.vehicle.root.visible = false;
    g.bullets.y = BULLET_Y;
    for (const rp of this.ramps) rp.dispose();
    for (const o of this.obstacles) o.dispose();
    for (const p of this.pickups) if (p.alive) p.dispose();
    this.finish?.dispose();
    g.ui.vehicle(null);
  }
}
