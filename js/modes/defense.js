// HOLD THE LINE (and BOSS SIEGE): the squad stands behind a sandbag barricade
// and can only slide left and right. The horde pours down the middle; supply
// crates and number gates slide down the two side lanes. Every second spent
// shooting a crate is a second the horde gets closer: that's the whole game.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ENEMY_TYPES, WEAPONS } from '../config.js';
import { mulberry32, clamp, rand, damp, fmt } from '../utils.js';
import { Gate, Crate, Barricade, Pickup } from '../objects.js';
import { Audio } from '../audio.js';
import { Save } from '../save.js';
import { toughness, knobs, Expect, squadAmount, weighted, zombieMix } from './common.js';

const HALF = 7.6;        // whole play area half width
const DIV = 4.3;         // lane dividers
const LANE_X = 5.95;     // lane centre
const LANE_W = 2.9;      // side-lane (conveyor) width
const OPENING_MIX = [['walker', 1], ['runner', 0.15]];   // the first 20-35 s of every level
const ZH = DIV - 0.45;   // horde half width
const BARR_Z = -2.8;
const SPAWN_Z = -64;
const ITEM_Z = -60;
const ROW = 7, SP = 0.56;

let laneTex = null;
function laneTexture() {
  if (laneTex) return laneTex;
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
  const g = cv.getContext('2d');
  g.clearRect(0, 0, 128, 128);
  g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 14; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(24, 40); g.lineTo(64, 84); g.lineTo(104, 40); g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillRect(0, 0, 6, 128); g.fillRect(122, 0, 6, 128);
  laneTex = new THREE.CanvasTexture(cv);
  laneTex.wrapS = laneTex.wrapT = THREE.RepeatWrapping;
  laneTex.colorSpace = THREE.SRGBColorSpace;
  return laneTex;
}

class Turret {
  constructor(scene, x, z) {
    this.scene = scene; this.x = x; this.z = z; this.aim = 0; this.cool = Math.random() * 0.3; this.target = null; this.retarget = 0; this.recoil = 0;
    this.group = new THREE.Group();
    const dark = new THREE.MeshStandardMaterial({ color: 0x3a4030, roughness: 0.55, metalness: 0.6 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x8a9098, roughness: 0.3, metalness: 0.9 });
    this.mats = [dark, steel];
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.55, 0.5, 14), dark); base.position.y = 0.95; base.castShadow = true;
    this.head = new THREE.Group(); this.head.position.y = 1.35;
    const body = new THREE.Mesh(new RoundedBoxGeometry(0.55, 0.38, 0.8, 2, 0.08), dark); body.castShadow = true;
    this.barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.0, 10), steel); this.barrel.rotation.x = Math.PI / 2; this.barrel.position.set(0, 0.03, -0.75);
    const box = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.26, 0.34, 2, 0.05), steel); box.position.set(0.36, -0.05, 0.05);
    this.head.add(body, this.barrel, box);
    this.group.add(base, this.head);
    this.group.position.set(x, 0, z);
    this.group.scale.setScalar(0.01);
    this.spawn = 0;
    scene.add(this.group);
  }
  update(dt) {
    this.spawn = Math.min(1, this.spawn + dt * 3);
    const s = this.spawn < 1 ? 1 + Math.sin(this.spawn * Math.PI) * 0.3 : 1;
    this.group.scale.setScalar(Math.max(0.01, this.spawn * s));
    this.head.rotation.y = -this.aim;
    this.recoil = Math.max(0, this.recoil - dt * 10);
    this.barrel.position.z = -0.75 + this.recoil * 0.15;
  }
  dispose() { this.scene.remove(this.group); this.mats.forEach((m) => m.dispose()); }
}

export class DefenseMode {
  constructor(game, info) {
    this.g = game; this.info = info; this.n = info.n;
    this.boss = info.mode === 'boss';
    this.r = mulberry32(info.seed);
    this.K = knobs(info);
    this.S = toughness(info.n);
    this.exp = new Expect(this.K.collect);
    this.W = Math.min(10, 3 + Math.floor((info.n - 1) / 12));
    this.D = 18 + 0.14 * (info.n - 1);
    this.range = 44;
    this.music = 'run';
    this.separation = 7;
    this.objects = [];
    this.turrets = [];
    this.drops = [];
    this.turretOffers = 0;
  }

  layout() { return { roadHalf: HALF, mode: 'defense', seed: this.info.seed }; }

  setup() {
    const g = this.g, scene = g.scene;
    g.sq.z = 0; g.sq.x = g.sq.tx = 0;
    g.sq.minX = -LANE_X; g.sq.maxX = LANE_X;
    g.addSoldiers(1, false);
    for (const s of g.soldiers) s.spawn = 1;
    this.barricade = new Barricade(scene, { z: BARR_Z, half: DIV - 0.05, hp: 100 });
    // lane floors with chevrons sliding toward the player
    const tex = laneTexture().clone();
    tex.needsUpdate = true;
    tex.repeat.set(1, 66 / 3);
    this.laneTex = tex;
    this.laneMat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.0, 0.78, 0.32), transparent: true, opacity: 0.2, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(LANE_W, 66), this.laneMat);
      m.rotation.x = -Math.PI / 2; m.position.set(s * LANE_X, 0.025, -35); m.renderOrder = 1;
      scene.add(m); this.objects.push(m);
    }
    // jersey-barrier dividers
    const segGeo = new RoundedBoxGeometry(0.5, 0.8, 2.1, 2, 0.12);
    this.divMat = new THREE.MeshStandardMaterial({ color: 0xd4d2ca, roughness: 0.85 });
    const count = 2 * 30;
    const div = new THREE.InstancedMesh(segGeo, this.divMat, count);
    const m4 = new THREE.Matrix4();
    let i = 0;
    for (const s of [-1, 1]) for (let k = 0; k < 30; k++) { m4.makeTranslation(s * DIV, 0.4, BARR_Z - 0.2 - k * 2.25); div.setMatrixAt(i++, m4); }
    div.castShadow = true; div.receiveShadow = true;
    scene.add(div); this.objects.push(div);
    this.segGeo = segGeo;
    // state
    this.wave = 0; this.waveT = 0; this.waveActive = false; this.gapT = 1.2; this.spawningDone = false;
    this.flowAcc = 0; this.itemT = 2.2; this.items = 0; this.lastWeapon = -12; this.nextSide = this.r() < 0.5 ? -1 : 1;
    this.bossE = null; this.bossDead = false; this.winQueued = false; this.t = 0;
    this.streamX = 0; this.streamTx = 0; this.streamT = 3;
    this.broken = false;
    g.ui.barricade(1);
    g.ui.wave(`WAVE 1/${this.W}`);
    // the horde is already shambling in when the level opens
    const pre = 5;
    const hp0 = ENEMY_TYPES.walker.hp * toughness(1);   // one pistol shot each
    for (let k = 0; k < pre; k++) {
      const e = g.spawnEnemy('walker', rand(-ZH, ZH), rand(-62, -38), hp0, { active: true, spawn: 1 });
      e.face = 0;
    }
    this.flowAcc = -pre * hp0 * 0.6;
  }

  start() {
    const g = this.g;
    if (!Save.data.tutorial.move) g.ui.hint('◀  DRAG TO MOVE  ▶');
    Audio.play('wave', { vol: 0.7, rev: 0.4 });
  }

  /**
   * Power the level scales against: a geometric blend of the expected (virtual
   * player) power and the real squad's. Horde flow, crate HP and boss HP all
   * use it, so a stronger squad faces a bigger horde but upgrades still pay off.
   */
  actualPower() { return this.g.power() + this.turrets.length * 1.6 * this.g.power() / Math.max(1, this.g.total()); }

  pEff() {
    const E = this.exp.power();
    const A = this.actualPower();
    // ahead of the curve: the horde follows the real squad closely (more so late on);
    // behind it: meet halfway, so missed upgrades hurt without a hopeless spiral
    const w = A >= E ? 0.72 + 0.16 * this.info.ramp : 0.65;
    return Math.pow(E, 1 - w) * Math.pow(A, w);
  }

  // ---------------------------------------------------------------- formation
  slot(i, n) {
    const row = Math.floor(i / ROW);
    const inRow = Math.min(ROW, n - row * ROW);
    const col = i % ROW;
    return [(col - (inRow - 1) / 2) * SP + (row % 2) * 0.12, row * SP * 0.95];
  }
  squadMoving() { return Math.abs(this.g.sq.tx - this.g.sq.x) > 0.2; }
  focus() { return [this.g.sq.x, 0]; }

  camera(aspect) {
    const sq = this.g.sq;
    const rows = Math.min(10, Math.ceil(this.g.soldiers.length / ROW));
    const k = Math.pow(clamp(1.6 / aspect, 1, 2.8), 0.72);
    const boss = this.bossE && !this.bossE.dead ? 1.12 : 1;
    const pos = new THREE.Vector3(sq.x * 0.4, (7.6 * k + rows * 0.18) * boss, (9.6 * k + rows * 0.35) * boss);
    const look = new THREE.Vector3(sq.x * 0.3, 0, -14);
    return { pos, look, fov: aspect < 1 ? 64 : 52 };
  }

  // ---------------------------------------------------------------- per-frame
  update(dt, failing = false) {
    const g = this.g;
    this.t += dt;
    this.laneTex.offset.y += dt * this.laneSpeed() / 3;   // chevrons ride with the conveyor
    this.barricade.update(dt, g.time);
    for (const t of this.turrets) t.update(dt);
    if (failing) return;
    this.exp.update(dt);
    this.updateWaves(dt);
    this.updateItems(dt);
    this.updateTurrets(dt);
    // barricade bags fly off as it takes damage
    const removed = this.barricade.updateBags();
    for (const b of removed) {
      for (let k = 0; k < 4 * g.q.fx; k++) g.chunks.emit(b[0], b[1] + 0.2, BARR_Z + b[2], rand(-2, 2), rand(2, 6), rand(0.5, 4), rand(0.12, 0.24), [0.62, 0.52, 0.36], 1.5);
      g.fxSmoke.emit(b[0], 0.5, BARR_Z, 0, 1, 1, 1.2, 0.8, 2.2, [0.65, 0.58, 0.45, 0.6], [0.6, 0.55, 0.45, 0], -0.2, 1);
    }
    g.ui.barricade(this.barricade.hp / this.barricade.maxHp);
    if (this.bossE) g.ui.bossBar(this.bossE.dead ? null : Math.max(0, this.bossE.hp / this.bossE.maxHp), 'BOSS');
    if (g.total() <= 0) { g.fail('OVERRUN!'); return; }
    if (this.spawningDone && !this.winQueued) {
      const alive = g.enemies.some((e) => !e.dead);
      if (!alive) {
        this.winQueued = true;
        g.ui.toast('CLEARED!', null, '#7dff9a');
        g.pending.push({ t: 1.2, fn: () => g.win() });
      }
    }
  }

  idle(dt) { this.laneTex.offset.y += dt * this.laneSpeed() / 3; this.barricade.update(dt, this.g.time); }

  /** Opening grace: the horde builds from about half strength over the first ~30 s
   *  (up to ~60 s on late levels), so one soldier with a pistol can get going. */
  warm() { return Math.min(1, 0.45 + this.t / (55 + 60 * this.info.ramp)); }

  /** Conveyor speed of the side lanes (crates, drops and gates ride it). */
  laneSpeed() { return 8.8 + this.info.ramp * 1.6; }

  updateWaves(dt) {
    const g = this.g;
    if (this.spawningDone) return;
    if (!this.waveActive) {
      this.gapT -= dt;
      if (this.gapT <= 0) this.startWave();
      return;
    }
    this.waveT += dt;
    const k = this.waveT / this.D;
    const last = this.wave === this.W - 1;
    if (k >= 1 && !(last && this.bossE && !this.bossE.dead)) {
      this.waveActive = false;
      this.wave++;
      if (this.wave >= this.W) { this.spawningDone = true; return; }
      this.gapT = 3.5;
      g.ui.wave(`WAVE ${this.wave + 1}/${this.W}`);
      return;
    }
    if (this.bossDead) return;
    // HP flow: a share of the squad's DPS, swelling through each wave
    const P = this.pEff();
    let flow = this.K.pressure * P * (0.62 + 0.7 * Math.min(1, k)) * (last ? 1.15 - 0.15 * this.info.ramp : 1) * this.warm();
    if (this.bossE && !this.bossE.dead) flow *= 0.3;
    const avgHp = ENEMY_TYPES.walker.hp * this.S * 1.35;
    const hpMul = Math.max(1, flow / (this.K.countCap * avgHp));
    this.flowAcc += flow * dt;
    const mix = this.t < 20 + 15 * this.info.ramp ? OPENING_MIX : zombieMix(this.n);
    let guard = 0;
    // the horde comes in a stream that drifts across the lane: track it to mow it down
    this.streamT -= dt;
    if (this.streamT <= 0) { this.streamT = rand(2.5, 5); this.streamTx = rand(-ZH + 1, ZH - 1); }
    this.streamX = damp(this.streamX, this.streamTx, 0.6, dt);
    while (this.flowAcc > 0 && guard++ < 30) {
      const type = weighted(this.r, mix);
      const hp = ENEMY_TYPES[type].hp * this.S * hpMul;
      this.flowAcc -= hp;
      const x = Math.random() < 0.75 ? clamp(this.streamX + (Math.random() + Math.random() - 1) * 1.6, -ZH, ZH) : rand(-ZH, ZH);
      const e = g.spawnEnemy(type, x, SPAWN_Z - rand(0, 5), hp, { active: true, spawn: 1, speedMul: 1 + 0.12 * this.info.ramp });
      e.face = 0;
    }
    // brutes in the middle of later waves
    if (this.n >= 4 && this.wave >= 1 && !this.bruteDone && k > 0.45) {
      this.bruteDone = true;
      const nb = 1 + Math.floor(this.n / 40) + (last ? 1 : 0);
      for (let i = 0; i < nb; i++) {
        const hp = Math.max(ENEMY_TYPES.brute.hp * this.S, P * this.K.pressure * (2.5 + 2 * this.info.ramp) / (0.6 + 0.4 * nb));
        this.flowAcc -= hp * 0.5;
        g.spawnEnemy('brute', rand(-ZH + 1, ZH - 1), SPAWN_Z - i * 3, hp, { active: true, spawn: 1 });
      }
      Audio.play('brute_roar', { vol: 0.7, rev: 0.4 });
    }
    // explosive barrels rolling with the horde
    if (this.n >= 2 && this.barrelT !== undefined) {
      this.barrelT -= dt;
      if (this.barrelT <= 0) {
        this.barrelT = rand(7, 12);
        const c = new Crate(g.scene, { kind: 'barrel', x: rand(-ZH + 0.6, ZH - 0.6), z: SPAWN_Z + 6, hp: Math.max(1, P * 0.35) });
        c.roll = true;
        g.crates.push(c);
      }
    }
  }

  startWave() {
    const g = this.g;
    this.waveActive = true; this.waveT = 0; this.bruteDone = false;
    this.barrelT = rand(3, 6);
    const last = this.wave === this.W - 1;
    if (this.wave > 0) {
      g.ui.toast(last ? 'BOSS INCOMING!' : `WAVE ${this.wave + 1}`, last ? null : `${this.W - this.wave} to go`, last ? '#ff4d5e' : '#ffd23f');
      Audio.play('wave', { vol: 0.8, rev: 0.4 });
      g.addTrauma(0.15);
    }
    if (last) {
      // every level ends on a boss: a giant in Boss Siege, a smaller brute-lord otherwise
      const P = this.pEff();
      const big = this.boss;
      const hp = Math.max(ENEMY_TYPES.boss.hp * this.S * (big ? 1 : 0.6), P * (big ? 12 + 10 * this.info.ramp : 6 + 3 * this.info.ramp));
      this.bossE = g.spawnEnemy('boss', 0, SPAWN_Z + 6, hp, { active: true, spawn: 1, speedMul: 1.25, scaleMul: big ? 1 : 0.72 });
      Audio.play('boss_roar', { vol: 0.95, rev: 0.5 });
      Audio.setMusic('boss', this.info.region.music);
      g.addTrauma(0.5);
    }
  }

  // ---------------------------------------------------------------- side-lane supplies
  updateItems(dt) {
    const g = this.g;
    this.itemT -= dt;
    if (this.itemT <= 0 && !this.spawningDone) {
      this.itemT = this.K.interval * rand(0.85, 1.15);
      this.spawnItem();
    }
    const speed = this.laneSpeed();
    const lossZ = BARR_Z - 0.8;
    for (const c of g.crates) {
      if (!c.alive) continue;
      if (c.roll) {
        // explosive barrels roll with the horde and wedge against the barricade
        const stop = this.barricade.alive ? BARR_Z - 1.3 : 2;
        c.z = Math.min(stop, c.z + 1.6 * dt);
        continue;
      }
      if (c.spawn < 1) continue;
      c.z += speed * dt;
      if (c.z > lossZ) {
        c.dispose();
        g.labels.float(c.x, 2, c.z, 'MISSED', { size: 26, fill: '#c0c4d0' });
        for (let k = 0; k < 14 * g.q.fx; k++) g.fxSmoke.emit(c.x + rand(-0.6, 0.6), rand(0.3, 1.6), c.z, rand(-1, 1), rand(0.5, 2), rand(-1, 1), rand(0.6, 1), 0.7, 1.8, [0.7, 0.72, 0.78, 0.6], [0.6, 0.62, 0.66, 0], -0.3, 1);
        Audio.play('ui_whoosh', { vol: 0.35, pan: c.x / 8 });
      }
    }
    // upgrades dropped from broken crates ride the conveyor: stand in the lane to catch them
    for (const d of this.drops) {
      if (!d.alive) continue;
      d.z += speed * dt;
      d.group.position.z = d.z;
      d.update(dt, g.time);
      if (d.z > lossZ - 0.4) {
        if (this.inLane(d.x)) {
          g.applyItem(d.kind, { amount: d.amount, value: d.value });
          g.rings.spawn(d.x, 0.1, d.z, 0.5, 3.5, 0.45, [0.5, 1, 0.6], 3);
          Audio.play('pickup', { vol: 0.8, pan: d.x / 8 });
        } else {
          g.labels.float(d.x, 2, d.z, 'MISSED', { size: 26, fill: '#c0c4d0' });
          Audio.play('ui_whoosh', { vol: 0.35, pan: d.x / 8 });
        }
        d.dispose();
      }
    }
    this.drops = this.drops.filter((d) => d.alive);
    for (const gt of g.gates) {
      if (!gt.alive || gt.passed) continue;
      gt.setZ(gt.z + speed * dt);
      if (gt.z > lossZ - 0.4) {
        // only counts if the squad is actually standing in that lane
        if (this.inLane(gt.x)) this.applyGate(gt);
        else this.missGate(gt);
      }
    }
  }

  spawnItem() {
    const g = this.g, r = this.r, E = this.exp, n = this.n;
    const side = this.nextSide;
    this.nextSide = r() < 0.72 ? -side : side;
    const x = side * LANE_X;
    // crates and gates are sized from the squad you actually have: they must be
    // breakable in the few seconds the conveyor gives you
    const P = this.actualPower();
    const B = this.barricade;
    this.items++;
    const tSinceWeapon = this.t - this.lastWeapon;
    let kind;
    if (this.items === 1) kind = 'squad';
    else if (this.items === 3 || tSinceWeapon > 24) kind = 'weapon';   // never starve the squad of guns
    else kind = weighted(r, [
      ['squad', 3], ['squadGate', n >= 2 ? 1.5 : 0],
      ['weapon', tSinceWeapon > 14 ? Math.min(2.5, (tSinceWeapon - 14) / 10) : 0],
      ['rate', 1.0], ['dmg', 1.0], ['statGate', n >= 3 ? 0.9 : 0],
      ['repair', B.hp / B.maxHp < 0.75 ? 1.8 * (1 - B.hp / B.maxHp) * 2 : 0],
      ['turret', n >= 4 && this.turretOffers < 3 ? 0.4 : 0],
      ['airstrike', n >= 6 ? 0.3 : 0],
    ]);
    const hp = (k) => Math.max(2, Math.round(P * this.K.crateSec * k));
    const delay = 8;
    if (kind === 'squadGate' || kind === 'statGate') {
      if (kind === 'squadGate') {
        const neg = n >= 12 && E.soldiers >= 6 && r() < 0.35 + 0.25 * this.info.ramp;
        const v = neg ? -r.int(1, 2 + Math.floor(E.soldiers * 0.12)) : r.int(1, 2);
        const gt = new Gate(g.scene, { kind: 'add', value: v, x, z: ITEM_Z, w: LANE_W, cost: P * 0.2, max: Math.max(v, 0) + 4 + Math.floor(E.soldiers * 0.3) });
        g.gates.push(gt);
        E.add('squad', Math.max(v, 0) + 2.5 + E.soldiers * 0.12, delay);
      } else {
        const k = r() < 0.5 ? 'dmg' : 'rate';
        const neg = n >= 15 && r() < 0.4;
        const v = neg ? -10 : 5;
        g.gates.push(new Gate(g.scene, { kind: k, value: v, x, z: ITEM_Z, w: LANE_W, cost: P * 0.28, max: v + 35 }));
        E.add(k, 15, delay);
      }
      return;
    }
    const o = { kind, x, z: ITEM_Z, spawnAnim: true, hp: hp(1) };
    switch (kind) {
      case 'squad': o.amount = squadAmount(r, E.soldiers); E.add('squad', o.amount, delay); break;
      case 'weapon': o.hp = hp(1.2); this.lastWeapon = this.t; E.add('weapon', 1, delay); break;
      case 'rate': case 'dmg': o.value = r.pick([10, 15, 20, 25]); E.add(kind, o.value, delay); break;
      case 'repair': o.value = 35; o.hp = hp(0.8); break;
      case 'turret': o.hp = hp(1.4); this.turretOffers++; E.add('turret', 1, delay); break;
      case 'airstrike': o.hp = hp(1.2); break;
    }
    const c = new Crate(g.scene, o);
    g.crates.push(c);
    if (!Save.data.tutorial.defense && !this.hinted) {
      this.hinted = true;
      g.pending.push({ t: 1.5, fn: () => { g.ui.hint('Slide into the side lanes and shoot the crates to upgrade!', 5); } });
    }
  }

  /** Is the squad standing in the side lane at x? */
  inLane(x) { return Math.abs(this.g.sq.x - x) < LANE_W / 2 + 0.6; }

  /** A broken crate drops its upgrade onto the conveyor instead of granting it. */
  dropItem(c) {
    const d = new Pickup(this.g.scene, { kind: c.kind, x: c.x, z: c.z });
    d.amount = c.amount; d.value = c.value;
    d.caption = this.g.crateCaption(c);
    this.drops.push(d);
  }

  drawLabels(L) {
    for (const d of this.drops) {
      if (!d.alive) continue;
      const p = L.project(d.x, 2.7, d.z);
      if (p.vis) L.text(p.x, p.y, d.caption.text, 15, d.caption.color, '#101830');
    }
  }

  missGate(gt) {
    const g = this.g;
    gt.passed = true; gt.alive = false;
    g.labels.float(gt.x, 2, gt.z, 'MISSED', { size: 26, fill: '#c0c4d0' });
    Audio.play('ui_whoosh', { vol: 0.35, pan: gt.x / 8 });
  }

  applyGate(gt) {
    const g = this.g;
    gt.passed = true; gt.alive = false;
    const v = gt.value, good = gt.good;
    let label;
    if (gt.kind === 'add') {
      if (v >= 0) g.addSoldiers(v); else g.removeSoldiers(Math.min(g.total() - 1, -v)); // gates never take the last soldier
      label = (v >= 0 ? '+' : '') + v;
    } else {
      if (gt.kind === 'dmg') g.run.dmg += v / 100; else g.run.rate += v / 100;
      label = (v >= 0 ? '+' : '') + v + '% ' + (gt.kind === 'dmg' ? 'DMG' : 'RATE');
    }
    g.updateStatsUI();
    g.labels.float(g.sq.x, 2.8, -1, label, { size: gt.kind === 'add' ? 50 : 34, fill: good ? '#8fe4ff' : '#ff8080' });
    Audio.play(good ? 'gate_good' : 'gate_bad', { vol: 0.75, rev: 0.35 });
    const c = good ? [0.5, 1.4, 3.5] : [3.5, 0.6, 0.6];
    for (let i = 0; i < 40 * g.q.fx; i++) g.fxAdd.emit(gt.x + rand(-1.4, 1.4), rand(0.3, 2.4), gt.z, rand(-2, 2), rand(-1, 3), rand(-1, 4), rand(0.4, 0.8), 0.4, 0.05, [c[0], c[1], c[2], 1], [c[0] * 0.3, c[1] * 0.3, c[2] * 0.3, 0], 3, 1.5);
    g.rings.spawn(g.sq.x, 0.1, 0, 0.5, 4, 0.5, good ? [0.4, 0.8, 1] : [1, 0.3, 0.3], 3);
    if (!good) { g.addTrauma(0.25); g.haptic(25); }
  }

  // ---------------------------------------------------------------- specials
  repair(v) {
    const g = this.g, B = this.barricade;
    const wasBroken = !B.alive;
    B.repair(B.maxHp * v / 100);
    g.labels.float(0, 2.4, BARR_Z, '+' + v + '% BARRICADE', { size: 34, fill: '#7dff9a' });
    Audio.play('repair', { vol: 0.8, rev: 0.3 });
    for (let i = 0; i < 30 * g.q.fx; i++) g.fxAdd.emit(rand(-DIV, DIV), rand(0.2, 1), BARR_Z, 0, rand(1, 3), 0, rand(0.5, 0.9), 0.35, 0.05, [0.6, 3, 1, 1], [0.2, 1, 0.3, 0], -1, 1);
    if (wasBroken && B.alive) {
      this.broken = false;
      for (const e of g.enemies) if (!e.dead && e.z < BARR_Z - 0.4) e.breached = false;
    }
  }

  addTurret() {
    const g = this.g;
    const spots = [-2.4, 2.4, 0];
    if (this.turrets.length >= spots.length) { g.run.dmg += 0.15; g.labels.float(0, 2.8, -1, '+15% DMG', { size: 34, fill: '#ff9b6b' }); return; }
    const t = new Turret(g.scene, spots[this.turrets.length], BARR_Z + 0.25);
    this.turrets.push(t);
    g.ui.toast('TURRET ONLINE!', null, '#b0ff5c');
    Audio.play('turret_deploy', { vol: 0.8, rev: 0.3 });
  }

  updateTurrets(dt) {
    const g = this.g;
    if (!this.turrets.length) return;
    const w = WEAPONS[g.tier];
    const rate = Math.min(9, w.rate * 1.6) * g.rateMul();
    const dmg = w.dmg * w.pellets * g.dmgMul() * (w.rate * 1.6 / Math.min(9, w.rate * 1.6)) * (1 + 0.35 * Math.min(w.pierce, 3));
    for (const t of this.turrets) {
      t.retarget -= dt;
      if (t.retarget <= 0 || !t.target || t.target.dead) {
        t.retarget = 0.3;
        let best = null, bs = Infinity;
        for (const e of g.enemies) {
          if (e.dead || e.z > t.z - 1 || e.z < -50) continue;
          const s = (t.z - e.z) + Math.abs(e.x - t.x) * 2 - (e.type === 'exploder' ? 8 : 0);
          if (s < bs) { bs = s; best = e; }
        }
        t.target = best;
      }
      if (!t.target) continue;
      const e = t.target;
      const want = Math.atan2(e.x - t.x, -(e.z - t.z));
      t.aim += clamp(want - t.aim, -6 * dt, 6 * dt);
      t.cool -= dt;
      if (t.cool <= 0 && t.spawn >= 1 && Math.abs(want - t.aim) < 0.2) {
        t.cool = 1 / rate;
        t.recoil = 1;
        const gx = t.x + Math.sin(t.aim) * 1.2, gz = t.z - Math.cos(t.aim) * 1.2;
        g.bullets.spawn(gx, gz, Math.sin(t.aim) * w.speed, -Math.cos(t.aim) * w.speed, dmg, 70 / w.speed, 0, w);
        g.fxAdd.emit(gx, 1.38, gz, 0, 0, -3, 0.06, 1.0, 0.3, [w.color[0] * 1.3, w.color[1] * 1.3, w.color[2] * 1.3, 1], [w.color[0], w.color[1] * 0.5, w.color[2] * 0.3, 0]);
        if (Math.random() < 0.35) Audio.play(w.sound, { vol: 0.25, pan: t.x / 9, rev: 0.1 });
      }
    }
  }

  airstrike() { this.g.airstrike(-ZH, ZH, -46, -8); }

  // ---------------------------------------------------------------- zombie brain
  moveEnemy(e, dt) {
    const g = this.g, B = this.barricade;
    const sp = e.speed * (e.stagger > 0 ? 0.3 : 1);
    e.contact = false;
    if (B.alive && !e.breached) {
      const stopZ = BARR_Z - 0.75 - e.r * 0.65;
      if (e.z < stopZ) {
        e.z = Math.min(stopZ, e.z + sp * dt);
        e.x += Math.sin(g.time * 0.6 + e.wander) * 0.3 * dt;
        e.face = Math.sin(g.time * 0.9 + e.wander) * 0.15;
      } else {
        e.z = stopZ;
        e.contact = true;
        e.face = 0;
        e.biteT -= dt;
        if (e.biteT <= 0) {
          e.biteT = 0.55 + Math.random() * 0.2;
          e.attack = 1;
          if (e.type === 'exploder') {
            B.damage(e.T.wall * this.K.wallK * this.warm());
            g.killEnemy(e, { bySquad: true, dx: 0, dz: -1, power: 1, up: 2 });
            return;
          }
          B.damage(e.T.wall * this.K.wallK * 0.6 * this.warm());
          if (Math.random() < 0.15) Audio.play('barricade_hit', { vol: 0.3, pan: e.x / 8 });
          if (e.type === 'boss') { g.addTrauma(0.25); Audio.play('boss_stomp', { vol: 0.8 }); }
          if (!B.alive) this.onBreak();
        }
      }
      const lim = ZH - e.r * 0.5;
      e.x = clamp(e.x, -lim, lim);
      return;
    }
    // barricade is down: go for the squad
    e.breached = true;
    const sq = g.sq;
    const rows = Math.ceil(g.soldiers.length / ROW);
    const halfW = Math.min(ROW, g.soldiers.length) * SP * 0.5;
    const tx = sq.x + clamp(e.x - sq.x, -halfW, halfW);
    const tz = Math.min(e.z + 2, sq.z + rows * SP * 0.5);
    let dx = tx - e.x, dz = tz - e.z;
    const d = Math.hypot(dx, dz) || 1;
    e.x += dx / d * sp * 1.1 * dt; e.z += dz / d * sp * 1.1 * dt;
    e.face = Math.atan2(dx, dz);
    // bite the nearest soldier
    let bi = -1, bd = Infinity;
    for (let i = 0; i < g.soldiers.length; i++) {
      const s = g.soldiers[i];
      const q = (sq.x + s.ox - e.x) ** 2 + (sq.z + s.oz - e.z) ** 2;
      if (q < bd) { bd = q; bi = i; }
    }
    if (bi >= 0 && bd < (e.r + 0.35) ** 2) {
      e.contact = true;
      e.biteT -= dt;
      if (e.biteT <= 0) {
        e.biteT = e.type === 'boss' ? 0.06 : 0.15;
        e.attack = 1;
        g.killSoldierAt(bi);
        Audio.play('crunch', { vol: 0.5, pan: e.x / 8 });
        if (--e.bite <= 0) g.killEnemy(e, { bySquad: true, dx: 0, dz: -1, power: 1.5, up: 2 });
        if (g.total() <= 0) g.fail('OVERRUN!');
      }
    } else if (!g.soldiers.length && g.extra > 0) {
      g.removeSoldiers(1);
    }
  }

  onBreak() {
    const g = this.g;
    if (this.broken) return;
    this.broken = true;
    g.ui.toast('BARRICADE DOWN!', 'Repair it or hold them off!', '#ff4d5e');
    Audio.play('barricade_break', { vol: 0.9, rev: 0.4 });
    g.addTrauma(0.6); g.haptic(60);
    for (let i = 0; i < 40 * g.q.fx; i++) g.chunks.emit(rand(-DIV, DIV), rand(0.2, 0.8), BARR_Z, rand(-3, 3), rand(3, 8), rand(0, 5), rand(0.15, 0.3), i % 3 ? [0.62, 0.52, 0.36] : [0.48, 0.32, 0.2], 2);
  }

  onBossKilled(e) {
    const g = this.g;
    this.bossDead = true;
    g.ui.bossBar(null);
    Save.data.stats.bosses++;
    g.slowmo = 1.4;
    Audio.play('boss_die', { vol: 1, rev: 0.6 });
    g.explode(e.x, e.z, 5, 0, { quiet: true });
    g.rings.spawn(e.x, 0.15, e.z, 1, 18, 1.0, [1, 0.4, 0.3], 4);
    g.addTrauma(1); g.haptic(90);
    g.ui.toast('BOSS DOWN!', 'The horde collapses', '#ffd23f');
    // the horde dies with its master
    const rest = g.enemies.filter((x) => !x.dead && x !== e);
    rest.forEach((x, i) => g.pending.push({ t: 0.25 + Math.min(1.4, i * 0.012), fn: () => {
      if (x.dead) return;
      const dx = x.x - e.x, dz = x.z - e.z, d = Math.hypot(dx, dz) || 1;
      g.killEnemy(x, { dx: dx / d, dz: dz / d, power: rand(3, 8), up: rand(4, 9), spin: true, quiet: i % 4 !== 0 });
    } }));
    this.waveActive = false; this.spawningDone = true;
  }

  onCrateBroken(c) { if (c.kind !== 'barrel' && !Save.data.tutorial.defense) this.g.ui.hint(false); }

  // ---------------------------------------------------------------- results
  progress() {
    if (this.spawningDone) return 1;
    const k = this.waveActive ? Math.min(1, this.waveT / this.D) : 0;
    return clamp((this.wave + k) / this.W, 0, 1);
  }
  stars() {
    const f = this.barricade.hp / this.barricade.maxHp;
    return f >= 0.8 ? 3 : f >= 0.4 ? 2 : 1;
  }
  starHint() { return ['Win', 'Barricade above 40%', 'Barricade above 80%']; }
  resultRows() {
    Save.data.tutorial.defense = true;
    return { rows: [
      ['Barricade', Math.round(100 * this.barricade.hp / this.barricade.maxHp) + '%'],
      ['Squad', fmt(this.g.total())],
      ['Weapon', WEAPONS[this.g.tier].name],
    ] };
  }

  dispose() {
    const g = this.g;
    this.barricade?.dispose();
    for (const o of this.objects) { g.scene.remove(o); }
    this.laneMat?.dispose(); this.laneTex?.dispose(); this.divMat?.dispose(); this.segGeo?.dispose();
    for (const t of this.turrets) t.dispose();
    this.turrets = [];
    for (const d of this.drops) if (d.alive) d.dispose();
    this.drops = [];
    g.ui.bossBar(null);
  }
}

