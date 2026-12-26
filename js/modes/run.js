// GATE RUN: the classic forward runner. The squad marches up a long road;
// shoot gates to raise their numbers, pick a side, crack crates for guns,
// juice the power field, survive the waves, kill the boss, then blast through
// the bonus wall for a star multiplier. Starts with one soldier and a pistol.

import * as THREE from 'three';
import { ENEMY_TYPES, WEAPONS } from '../config.js';
import { mulberry32, clamp, rand, fmt } from '../utils.js';
import { Gate, Crate, Field, BonusBlock, gateIsGood } from '../objects.js';
import { Audio } from '../audio.js';
import { Save } from '../save.js';
import { toughness, knobs, Expect, squadAmount, zombieMix, weighted } from './common.js';

const ROAD = 5.2;
const SPEED = 8.2;
const SPACING = 27;
const BONUS = [1.2, 1.4, 1.6, 1.8, 2.0, 2.3, 2.6, 3.0, 3.5, 4.0, 5.0];

export class RunMode {
  constructor(game, info) {
    this.g = game; this.info = info; this.n = info.n;
    this.r = mulberry32(info.seed);
    this.K = knobs(info);
    this.S = toughness(info.n);
    this.range = 31;
    this.music = 'run';
    this.separation = 5;
    this.generate();
  }

  layout() { return { roadHalf: ROAD, mode: 'run', seed: this.info.seed }; }

  /** Build the whole level up-front using the power model. */
  generate() {
    const r = this.r, n = this.n, E = new Expect(0.65), K = this.K;
    const events = [];
    let z = -34;
    const segs = 8 + Math.floor(n / 5);
    const rhythm = ['gates', 'wave', 'crate', 'gates', 'wave', 'field', 'gates', 'wave', 'brute', 'gates', 'crate', 'wave', 'gates', 'barrels', 'field', 'gates', 'wave', 'brute', 'gates', 'wave'];
    let fields = 0;
    let lastZ = 0;
    const pressureAt = (s) => 0.4 + 0.36 * this.info.ramp * Math.min(1, s / 8);
    for (let s = 0; s < segs; s++) {
      const pressure = pressureAt(s);
      E.update((lastZ - z) / SPEED); lastZ = z;
      const P = E.power();
      let kind = rhythm[s % rhythm.length];
      if (kind === 'brute' && n < 4) kind = 'wave';
      if (kind === 'barrels' && n < 3) kind = 'crate';
      if (kind === 'field' && fields >= 2) kind = 'gates';
      const push = (e, dz = 0) => events.push({ ...e, z: z + dz + (e.dz || 0), P });
      switch (kind) {
        case 'gates': for (const gt of this.gatePair(r, s, P, E)) push(gt); break;
        case 'wave': for (const e of this.wave(r, P * pressure * (SPACING / SPEED) * (0.8 + s * 0.03), s < 5)) push(e); break;
        case 'brute': {
          const nb = 1 + Math.floor(n / 40) + (s > 12 && n > 30 ? 1 : 0);
          const hp = Math.max(ENEMY_TYPES.brute.hp * this.S, P * (1.8 + 1.6 * this.info.ramp) / (0.6 + 0.4 * nb));
          for (let i = 0; i < nb; i++) push({ type: 'enemy', etype: 'brute', x: nb === 1 ? r.range(-1.5, 1.5) : -2.6 + 5.2 * i / (nb - 1), dz: -i * 1.5, hp });
          for (const e of this.wave(r, P * pressure)) push(e, -4);
          break;
        }
        case 'crate': {
          const side = r() < 0.5 ? -1 : 1;
          push({ type: 'crate', kind: 'weapon', x: side * r.range(1.2, 3.2), hp: Math.round(P * K.crateSec * 1.0) });
          E.add('weapon', 1, 0);
          if (r() < 0.6) {
            const amount = squadAmount(r, E.soldiers);
            push({ type: 'crate', kind: 'squad', x: -side * r.range(1.5, 3.2), hp: Math.round(P * K.crateSec * 0.75), amount }, -2);
            E.add('squad', amount * 0.7, 0);
          }
          break;
        }
        case 'barrels': {
          for (const e of this.wave(r, P * pressure * 1.6)) push(e, -2);
          const nb = 2 + (n > 30 ? 1 : 0);
          for (let i = 0; i < nb; i++) push({ type: 'crate', kind: 'barrel', x: r.range(-3.6, 3.6), hp: Math.max(1, Math.round(P * 0.3)) }, 3 + i * 0.7);
          break;
        }
        case 'field':
          fields++;
          push({ type: 'field', cost: P * 0.55 });
          E.add('mul', 1.6, 0); E.add('weapon', 1, 0);
          break;
      }
      z -= SPACING + r.range(-3, 3);
    }
    E.update((lastZ - z) / SPEED);
    const P = E.power();
    this.events = events.sort((a, b) => b.z - a.z);
    this.evIdx = 0;
    this.bossZ = z - 30;
    this.bossHp = Math.max(ENEMY_TYPES.boss.hp * this.S, P * (6.5 + 8 * this.info.ramp));
    this.bonusP = P;
    this.endP = P;
  }

  gatePair(r, seg, P, E) {
    const n = this.n;
    const kinds = seg === 0 ? ['add'] : n < 10 ? ['add', 'add', 'add', 'rate', 'dmg'] : ['add', 'add', 'add', 'mul', 'dmg', 'rate', 'rate', 'dmg', 'add'];
    const k0 = Math.min(4, Math.floor(seg * 0.25 + E.soldiers * 0.12));
    const goodVal = (k) => k === 'add' ? r.int(1, 2 + k0) : k === 'mul' ? r.pick([1.5, 1.5, 2]) : r.pick([10, 15, 20, 25]);
    const badVal = (k) => k === 'add' ? -Math.min(r.int(1, 2 + k0 + Math.floor(n / 15)), Math.max(1, Math.floor(E.soldiers * 0.6))) : k === 'mul' ? 0.5 : -r.pick([10, 15, 20]);
    let a = r.pick(kinds), b = r.pick(kinds);
    if (a === 'mul' && b === 'mul') b = 'add';
    const roll = r();
    let va, vb;
    if (seg !== 0 && roll < 0.42) { va = goodVal(a); vb = badVal(b); }
    else if (roll < 0.9 || seg === 0 || E.soldiers < 8 || n < 20) { va = goodVal(a); vb = goodVal(b); }
    else { va = badVal(a); vb = badVal(b); }
    if (r() < 0.5) { [va, vb] = [vb, va]; [a, b] = [b, a]; }
    const best = (k, v) => k === 'add' ? Math.max(0, v) + 2 : k === 'mul' ? Math.max(1, v) : Math.max(0, v) + 10;
    const pa = best(a, va), pb = best(b, vb);
    // the virtual player takes the better side
    const score = (k, v) => k === 'add' ? v / Math.max(1, E.soldiers) : k === 'mul' ? v - 1 : v / 100;
    const [kb, vbest] = score(a, pa) >= score(b, pb) ? [a, pa] : [b, pb];
    E.add(kb === 'add' ? 'squad' : kb, vbest, 0);
    const cost = P * 0.22;
    const maxFor = (k, v) => k === 'add' ? Math.max(v, 0) + 4 + Math.floor(k0 / 2) : k === 'mul' ? Math.max(v, 1) + 0.5 : Math.max(v, 0) + 25;
    return [
      { type: 'gate', kind: a, value: va, max: maxFor(a, va), x: -ROAD / 2, w: ROAD, cost },
      { type: 'gate', kind: b, value: vb, max: maxFor(b, vb), x: ROAD / 2, w: ROAD, cost },
    ];
  }

  wave(r, totalHp, easy = false) {
    const mix = easy ? [['walker', 1], ['runner', this.n >= 3 ? 0.2 : 0]] : zombieMix(this.n);
    const base = ENEMY_TYPES.walker.hp * this.S;
    let count = Math.max(3, Math.round(totalHp / (base * 1.3)));
    const hpMul = Math.max(1, count / 60);
    count = Math.min(60, count);
    const cols = Math.min(8, Math.max(3, Math.round(Math.sqrt(count) * 1.4)));
    const cx = r.range(-ROAD * 0.35, ROAD * 0.35);
    const out = [];
    for (let i = 0; i < count; i++) {
      const c = i % cols, row = Math.floor(i / cols);
      const type = weighted(r, mix);
      const x = clamp(cx + (c - (cols - 1) / 2) * 1.05 + r.range(-0.25, 0.25), -ROAD + 0.5, ROAD - 0.5);
      out.push({ type: 'enemy', etype: type, x, dz: -row * 1.05 + r.range(-0.3, 0.3), hp: ENEMY_TYPES[type].hp * this.S * hpMul });
    }
    return out;
  }

  setup() {
    const g = this.g;
    g.sq.z = 0; g.sq.x = g.sq.tx = 0; g.sq.speed = 0;
    g.addSoldiers(1, false);
    for (const s of g.soldiers) s.spawn = 1;
    this.bossPhase = false; this.bonusPhase = false; this.bossE = null; this.bonusMult = 1;
    this.lim();
  }

  start() {
    this.g.sq.speed = SPEED;
    if (!Save.data.tutorial.run) this.g.ui.hint('Shoot the gates to raise their numbers, then walk through the better one!', 5);
  }

  lim() {
    const sq = this.g.sq;
    const l = Math.max(0, ROAD - 0.35 - Math.min(sq.R, ROAD - 0.45) * 0.9);
    sq.minX = -l; sq.maxX = l;
  }

  squadMoving() { return this.g.sq.speed > 0.1; }

  camera(aspect) {
    const sq = this.g.sq;
    const k = clamp(1.25 / aspect, 1, 1.45);
    const pull = this.bossE && !this.bossE.dead ? 1.12 : 1;
    const pos = new THREE.Vector3(sq.x * 0.4, 10.4 * k * pull, sq.z + 10.6 * k * pull);
    const look = new THREE.Vector3(sq.x * 0.3, 0.4, sq.z - 13.5);
    const d = pos.distanceTo(new THREE.Vector3(sq.x, 0, sq.z));
    const hf = Math.atan((ROAD + 1.2) / d);
    const fov = clamp(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hf) / aspect)), 50, 76);
    return { pos, look, fov };
  }

  update(dt, failing = false) {
    const g = this.g, sq = g.sq;
    if (failing) return;
    this.lim();
    sq.z -= sq.speed * dt;
    if (!this.bossPhase && sq.z <= this.bossZ + 34) { sq.z = this.bossZ + 34; this.startBoss(); }
    while (this.evIdx < this.events.length && this.events[this.evIdx].z > sq.z - 100) {
      const e = this.events[this.evIdx++];
      const f = this.adapt(e.P);
      // behind the curve: thin the horde (each zombie that reaches the squad costs
      // a soldier, so fewer bodies matter more than softer ones); ahead: tougher
      if (e.type === 'enemy' && e.etype !== 'brute' && f < 1) { if (Math.random() > f) continue; }
      else if (e.hp) e.hp *= f;
      if (e.cost) e.cost *= f;
      if (e.type === 'enemy') g.spawnEnemy(e.etype, e.x, e.z, Math.max(ENEMY_TYPES[e.etype].hp * this.S * 0.5, e.hp), { spawn: 1 });
      else if (e.type === 'gate') {
        const gt = new Gate(g.scene, e);
        const mate = g.gates.find((o) => o !== gt && Math.abs(o.z - gt.z) < 0.01 && !o.pair);
        if (mate) { mate.pair = gt; gt.pair = mate; }
        g.gates.push(gt);
      } else if (e.type === 'crate') g.crates.push(new Crate(g.scene, e));
      else if (e.type === 'field') g.fields.push(new Field(g.scene, { z: e.z, w: ROAD * 2, cost: e.cost }));
    }
    this.checkPassing();
    if (this.bossE && !this.bossE.dead) {
      g.ui.bossBar(Math.max(0, this.bossE.hp / this.bossE.maxHp), 'BOSS');
      if (this.n >= 2) {
        this.minionT -= dt;
        if (this.minionT <= 0) {
          this.minionT = Math.max(2.9, 4.8 - this.n * 0.025);
          const cnt = Math.min(9, 3 + Math.floor(this.n / 10));
          const hp = Math.max(ENEMY_TYPES.walker.hp * this.S, this.endP * 0.05);
          for (let i = 0; i < cnt; i++) {
            const e = g.spawnEnemy(Math.random() < 0.3 ? 'runner' : 'walker', rand(-ROAD + 0.6, ROAD - 0.6), this.bossE.z + rand(-1, 1), hp, { spawn: 0, active: true });
            e.face = 0;
          }
        }
      }
    }
    if (this.bonusPhase) {
      const b = g.blocks.find((x) => x.alive);
      if (!b) g.win();
      else if (sq.z - sq.R * 0.8 <= b.z + 0.75) { sq.speed = 0; g.win(); }
    }
    if (g.total() <= 0) g.fail('SQUAD WIPED!');
  }

  checkPassing() {
    const g = this.g, sq = g.sq;
    for (const gt of g.gates) {
      if (gt.passed || sq.z > gt.z + 0.1) continue;
      gt.passed = true;
      if (!gt.alive) continue;
      const inside = Math.abs(sq.x - gt.x) <= gt.w / 2 + 0.001 && !(gt.pair && Math.abs(sq.x - gt.pair.x) < Math.abs(sq.x - gt.x));
      if (inside) this.applyGate(gt);
      gt.alive = false;
    }
    for (const f of g.fields) {
      if (f.passed || sq.z > f.z + 0.1) continue;
      f.passed = true; f.alive = false;
      this.applyField(f);
    }
    for (const c of g.crates) {
      if (!c.alive) continue;
      if (c.z > sq.z + 3) { c.dispose(); continue; }
      if (Math.abs(c.z - sq.z) < c.r + sq.R * 0.7 && Math.abs(c.x - sq.x) < c.r + sq.R * 0.75) {
        g.breakCrate(c, false);
        if (c.kind !== 'barrel') {
          g.labels.float(c.x, 2.4, c.z, 'CRASH!', { size: 34, fill: '#ff8a7a' });
          g.removeSoldiers(Math.min(3, g.total() - 1));
          Audio.play('gate_bad', { vol: 0.6 });
        }
      }
    }
  }

  applyGate(gt) {
    const g = this.g;
    const good = gt.good, v = gt.value, t = g.total();
    let label = '';
    switch (gt.kind) {
      case 'add': if (v >= 0) g.addSoldiers(v); else g.removeSoldiers(Math.min(t - 1, -v)); label = (v >= 0 ? '+' : '') + v; break;
      case 'mul': g.setTotal(Math.max(1, t * v)); label = v >= 1 ? 'x' + v : '÷' + Math.round(1 / v); break;
      case 'dmg': g.run.dmg += v / 100; label = (v >= 0 ? '+' : '') + v + '% DMG'; break;
      case 'rate': g.run.rate += v / 100; label = (v >= 0 ? '+' : '') + v + '% RATE'; break;
      case 'range': g.run.range += v / 100; label = (v >= 0 ? '+' : '') + v + '% RANGE'; break;
    }
    g.updateStatsUI();
    g.labels.float(g.sq.x, 2.8, g.sq.z - 1, label, { size: gt.kind === 'add' || gt.kind === 'mul' ? 52 : 36, fill: good ? '#8fe4ff' : '#ff8080' });
    Audio.play(good ? 'gate_good' : 'gate_bad', { vol: 0.75, rev: 0.35 });
    const c = good ? [0.5, 1.4, 3.5] : [3.5, 0.6, 0.6];
    const fx = g.q.fx;
    for (let i = 0; i < 50 * fx; i++) g.fxAdd.emit(gt.x + rand(-gt.w / 2, gt.w / 2), rand(0.3, 3), gt.z, rand(-2, 2), rand(-1, 3), rand(-1, 4), rand(0.4, 0.8), 0.4, 0.05, [c[0], c[1], c[2], 1], [c[0] * 0.3, c[1] * 0.3, c[2] * 0.3, 0], 3, 1.5);
    for (let i = 0; i < 16 * fx; i++) g.chunks.emit(gt.x + rand(-gt.w / 2, gt.w / 2), rand(0.5, 2.8), gt.z, rand(-3, 3), rand(1, 5), rand(-2, 3), rand(0.08, 0.18), good ? [0.55, 0.85, 1] : [1, 0.5, 0.5], 1.2);
    g.rings.spawn(g.sq.x, 0.1, g.sq.z, 0.5, 5, 0.5, good ? [0.4, 0.8, 1] : [1, 0.3, 0.3], 3);
    if (!good) { g.addTrauma(0.3); g.haptic(25); }
  }

  applyField(f) {
    const g = this.g;
    const m = f.value;
    if (m > 1.001) g.setTotal(g.total() * m);
    g.labels.float(g.sq.x, 3, g.sq.z - 1, 'x' + m.toFixed(1), { size: 60, fill: '#ffe66b' });
    Audio.play('gate_good', { vol: 0.8, rev: 0.4 });
    g.rings.spawn(g.sq.x, 0.1, g.sq.z, 0.5, 8, 0.7, [1, 0.8, 0.3], 3.5);
    for (let i = 0; i < 70 * g.q.fx; i++) g.fxAdd.emit(rand(-ROAD, ROAD), rand(0.3, 3.5), f.z, rand(-2, 2), rand(-1, 3), rand(0, 5), rand(0.4, 0.9), 0.45, 0.05, [4, 3, 0.8, 1], [1.5, 0.5, 0.1, 0], 2, 1.5);
    if (f.weaponBonus > 0) g.pending.push({ t: 0.25, fn: () => g.upgradeWeapon(f.weaponBonus) });
  }

  /** Rubber band: content was sized for an expected player of power `P`; scale it
   *  toward the actual squad so a weak run stays winnable and a strong one stays
   *  challenging (capped so good play still pays off). */
  adapt(P, hi = 1.3) {
    if (!P) return 1;
    return clamp(Math.pow(this.g.power() / P, 0.4), 0.5, hi);
  }

  startBoss() {
    const g = this.g;
    this.bossPhase = true;
    g.sq.speed = 0;
    this.bossE = g.spawnEnemy('boss', 0, g.sq.z - 34, Math.max(ENEMY_TYPES.boss.hp * this.S, this.bossHp * this.adapt(this.endP)), { active: true, spawn: 1 });
    this.endP *= this.adapt(this.endP);
    Audio.play('boss_roar', { vol: 0.9, rev: 0.5 });
    Audio.setMusic('boss', this.info.region.music);
    g.ui.toast('BOSS!', 'Kill it before it reaches you', '#ff4d5e');
    g.addTrauma(0.4);
    this.minionT = 3;
  }

  onBossKilled(e) {
    const g = this.g;
    g.ui.bossBar(null);
    Save.data.stats.bosses++;
    g.slowmo = 1.1;
    Audio.play('boss_die', { vol: 1, rev: 0.6 });
    g.explode(e.x, e.z, 4, 0, { quiet: true });
    g.rings.spawn(e.x, 0.15, e.z, 1, 14, 0.9, [1, 0.4, 0.3], 4);
    g.addTrauma(1); g.haptic(80);
    for (const en of g.enemies) if (!en.dead && en !== e) g.killEnemy(en, { dx: rand(-0.5, 0.5), dz: -1, power: rand(3, 6), up: rand(3, 7), spin: true, quiet: true });
    g.pending.push({ t: 1.4, fn: () => this.startBonus() });
  }

  startBonus() {
    const g = this.g;
    if (g.state !== 'play') return;
    this.bonusPhase = true;
    this.bonusP *= this.adapt(this.bonusP, 1.6);
    BONUS.forEach((v, i) => g.blocks.push(new BonusBlock(g.scene, { value: v, hp: Math.max(3, this.bonusP * 0.22 * Math.pow(1.6, i)), idx: i, z: g.sq.z - 16 - i * 2.3, w: ROAD * 2 })));
    g.sq.speed = 7;
    g.ui.toast('BONUS!', 'Shoot through for stars', '#ffd23f');
    g.ui.setBonus(1);
    Audio.setMusic('run', this.info.region.music);
  }

  onBlockBroken(b) {
    const g = this.g;
    this.bonusMult = b.value;
    for (let i = 0; i < 28 * g.q.fx; i++) g.chunks.emit(rand(-ROAD, ROAD), rand(0.2, 1.5), b.z, rand(-3, 3), rand(3, 8), rand(-5, 0), rand(0.2, 0.45), b.color, 1.6);
    Audio.play('bonus_block', { vol: 0.8, rate: Math.pow(2, b.idx / 12 * 1.5), jitter: 0, rev: 0.3 });
    g.labels.float(g.sq.x, 2.8, g.sq.z - 2, 'x' + b.value.toFixed(1), { size: 40, fill: '#ffe66b' });
    g.addTrauma(0.15);
    g.ui.setBonus(b.value);
  }

  moveEnemy(e, dt) {
    const g = this.g, sq = g.sq, R = sq.R;
    const ahead = sq.z - e.z;
    if (!e.active && ahead < (e.type === 'boss' ? 999 : 46)) e.active = true;
    if (e.active && !e.contact) {
      const sp = e.speed * (e.stagger > 0 ? 0.3 : 1);
      e.z += sp * dt;
      const tx = sq.x * 0.75 + e.x0 * 0.4;
      const steer = ahead < 18 ? 1 : 0.35;
      const dx = clamp(tx - e.x, -1, 1) * sp * 0.5 * steer;
      e.x += dx * dt;
      e.x = clamp(e.x, -ROAD + e.r * 0.6, ROAD - e.r * 0.6);
      e.face = Math.atan2(dx, sp) * 0.6;
    }
    e.contact = false;
    if (Math.abs(e.z - sq.z) < R + e.r && Math.abs(e.x - sq.x) < R + e.r && g.soldiers.length) {
      let bi = -1, bd = Infinity;
      for (let i = 0; i < g.soldiers.length; i++) {
        const s = g.soldiers[i];
        const d = (sq.x + s.ox - e.x) ** 2 + (sq.z + s.oz - e.z) ** 2;
        if (d < bd) { bd = d; bi = i; }
      }
      if (bd < (e.r + 0.32) ** 2) {
        e.contact = true;
        e.biteT -= dt;
        if (e.biteT <= 0) {
          g.killSoldierAt(bi);
          Audio.play('crunch', { vol: 0.4, pan: e.x / 8 });
          e.bite--; e.attack = 1;
          e.biteT = e.type === 'boss' ? 0.085 : 0.13;
          if (e.bite <= 0) g.killEnemy(e, { bySquad: true, quiet: true });
          if (g.total() <= 0) { g.fail('SQUAD WIPED!'); return; }
        }
      }
    }
    if (e.z > sq.z + 6) e.dead = true;
  }

  progress() { return clamp(-this.g.sq.z / (-(this.bossZ + 34)), 0, 1) * (this.bonusPhase ? 1 : 0.97); }
  stars() { return this.bonusMult >= 3 ? 3 : this.bonusMult >= 2 ? 2 : 1; }
  starHint() { return ['Win', 'Bonus x2.0', 'Bonus x3.0']; }
  resultRows() {
    Save.data.tutorial.run = true;
    return { rows: [['Bonus', 'x' + this.bonusMult.toFixed(1)], ['Squad', fmt(this.g.total())], ['Weapon', WEAPONS[this.g.tier].name]] };
  }
  dispose() { this.g.ui.bossBar(null); this.g.ui.setBonus(null); }
}

