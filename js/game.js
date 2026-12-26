// Core game: state machine, squad, firing, collisions, enemies, boss, bonus
// wall, camera, rendering pipeline and adaptive quality.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { ROAD_HALF, MAX_VISIBLE_SOLDIERS, SQUAD_SPEED, BULLET_Y, WEAPONS, MAX_WEAPON, UPGRADES, ENEMY_TYPES, upgradeCost, levelReward, biomeFor } from './config.js';
import { clamp, damp, lerp, rand, easeOutBack, fmt, isTouch } from './utils.js';
import { World } from './world.js';
import { Crowd, buildSoldierGeometry, buildEnemyGeometry, globalTime } from './characters.js';
import { Bullets, PointFX, Debris, Rings, Decals } from './fx.js';
import { Labels } from './labels.js';
import { Gate, Field, Crate, BonusBlock, GATE_LABEL } from './objects.js';
import { generateLevel, bonusWall } from './level.js';
import { Audio } from './audio.js';
import { Save } from './save.js';

const SLOT_C = 0.43;
const MAX_SOLDIERS = 400;
const QUALITY = {
  low:    { pr: 0.9,  bloom: false, shadows: false, samples: 0, bullets: 70,  fx: 0.5 },
  medium: { pr: 1.35, bloom: true,  shadows: true,  samples: 0, bullets: 110, fx: 0.8 },
  high:   { pr: 2.0,  bloom: true,  shadows: true,  samples: 4, bullets: 160, fx: 1.0 },
};
const ORDER = ['low', 'medium', 'high'];

const SOLDIER_DEBRIS = [[0.18, 0.48, 1.0], [0.15, 0.22, 0.45], [0.95, 0.76, 0.49]];

export class Game {
  constructor(canvas, overlay, ui) {
    this.ui = ui;
    this.canvas = canvas;
    this.state = 'boot';
    this.time = 0;
    this.timeScale = 1;
    this.slowmo = 0;
    this.hitstop = 0;
    this.trauma = 0;

    const r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.renderer = r;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.3, 2400);
    this.camPos = new THREE.Vector3(0, 10, 12);
    this.camLook = new THREE.Vector3(0, 0, -10);

    this.world = new World(r, this.scene);
    this.soldierCrowd = new Crowd(this.scene, buildSoldierGeometry(), { max: MAX_VISIBLE_SOLDIERS + 10, hip: 0.46, shoulder: 0.8, name: 'soldier', roughness: 0.45 });
    this.enemyCrowd = new Crowd(this.scene, buildEnemyGeometry(), { max: 260, hip: 0.44, shoulder: 0.98, name: 'enemy', colors: true, eye: 0xfff04a, roughness: 0.55 });
    this.bullets = new Bullets(this.scene, 1600);
    this.bullets.y = BULLET_Y;
    this.fxAdd = new PointFX(this.scene, 3000, true);
    this.fxSmoke = new PointFX(this.scene, 900, false);
    this.debris = new Debris(this.scene, 700);
    this.rings = new Rings(this.scene, 12);
    this.decals = new Decals(this.scene, 180);
    this.debris.onSplat = (x, z, c, i) => { if (Math.random() < 0.18) this.decals.add(x, z, 0.35 + Math.random() * 0.3, [c[i * 3], c[i * 3 + 1], c[i * 3 + 2]]); };
    this.flashLight = new THREE.PointLight(0xffaa55, 0, 22, 1.6);
    this.flashLight.position.set(0, -50, 0);
    this.scene.add(this.flashLight);

    this.labels = new Labels(overlay, this.camera);

    this.input = { dragging: false, startX: 0, startTx: 0, left: false, right: false, moved: false };
    this.bindInput(overlay);

    this.quality = null;
    this.resScale = 1;
    this.fpsAcc = 0; this.fpsFrames = 0; this.lowFpsStrikes = 0;
    this.applySettings();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.visualViewport?.addEventListener('resize', () => this.resize());

    this.level = null;
    this.biome = null;
    this.resetRun();
  }

  // ------------------------------------------------------------- settings / quality
  applySettings() {
    const s = Save.data.settings;
    Audio.setVolumes(s.sfx, s.music);
    let q = s.quality;
    if (q === 'auto') q = this.autoQuality || (isTouch() ? 'medium' : 'high');
    this.setQuality(q);
  }

  setQuality(q) {
    if (this.quality === q && this.composer) return;
    this.quality = q;
    this.q = QUALITY[q];
    this.world.setQuality(q);
    this.renderer.shadowMap.enabled = this.q.shadows;
    this.scene.traverse((o) => { if (o.material && o.material.needsUpdate !== undefined) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => (m.needsUpdate = true)); } });
    this.buildComposer();
  }

  buildComposer() {
    if (this.composer) { this.composer.renderTarget1.dispose(); this.composer.renderTarget2.dispose(); this.composer = null; }
    if (!this.q.bloom) return;
    const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: this.q.samples });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.38, 0.45, 1.05);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.w = w; this.h = h;
    const pr = Math.min(window.devicePixelRatio || 1, this.q.pr) * this.resScale;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
    if (this.composer) { this.composer.setPixelRatio(pr); this.composer.setSize(w, h); }
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.labels.resize(w, h, window.devicePixelRatio || 1);
    const scale = (h * pr) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2));
    this.fxAdd.uniforms.uScale.value = scale;
    this.fxSmoke.uniforms.uScale.value = scale;
  }

  /** Lower quality automatically when the device struggles. */
  monitorFps(rawDt) {
    if (Save.data.settings.quality !== 'auto' || this.state !== 'play') return;
    this.fpsAcc += rawDt; this.fpsFrames++;
    if (this.fpsAcc < 2.5) return;
    const fps = this.fpsFrames / this.fpsAcc;
    this.fpsAcc = 0; this.fpsFrames = 0;
    if (fps < 46) {
      if (++this.lowFpsStrikes < 2) return;
      this.lowFpsStrikes = 0;
      if (this.resScale > 0.8) { this.resScale = 0.8; this.resize(); return; }
      const i = ORDER.indexOf(this.quality);
      if (i > 0) { this.autoQuality = ORDER[i - 1]; this.resScale = 1; this.setQuality(this.autoQuality); console.info('[quality] ->', this.autoQuality, fps.toFixed(1)); }
    } else this.lowFpsStrikes = 0;
  }

  // ------------------------------------------------------------- input
  bindInput(el) {
    const I = this.input;
    el.addEventListener('pointerdown', (e) => {
      I.dragging = true; I.startX = e.clientX; I.startTx = this.sq.tx;
      el.setPointerCapture?.(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!I.dragging) return;
      const dx = (e.clientX - I.startX) / Math.min(this.w, this.h * 0.75);
      this.sq.tx = I.startTx + dx * ROAD_HALF * 2.3;
      if (Math.abs(e.clientX - I.startX) > 12) this.onPlayerMoved();
    });
    const up = () => { I.dragging = false; };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') { I.left = true; this.onPlayerMoved(); }
      if (e.code === 'ArrowRight' || e.code === 'KeyD') { I.right = true; this.onPlayerMoved(); }
      if (e.code === 'Escape' || e.code === 'KeyP') this.togglePause();
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') I.left = false;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') I.right = false;
    });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && this.state === 'play') this.pause(); });
  }

  onPlayerMoved() {
    if (this.state === 'play' && !Save.data.tutorialDone) { Save.data.tutorialDone = true; Save.saveSoon(); this.ui.hint(false); }
  }

  // ------------------------------------------------------------- meta
  get meta() {
    const u = Save.data.upgrades;
    return {
      dmg: Math.pow(1.15, u.power),
      rate: Math.pow(1.07, u.rate),
      soldiers: 1 + u.squad,
      tier: Math.min(u.armory, 3),
      income: 1 + 0.12 * u.income,
    };
  }

  buyUpgrade(id) {
    const u = UPGRADES.find((x) => x.id === id);
    const lv = Save.data.upgrades[id];
    if (lv >= u.max) return false;
    const cost = upgradeCost(u, lv);
    if (Save.data.coins < cost) { Audio.play('ui_error'); return false; }
    Save.data.coins -= cost;
    Save.data.upgrades[id]++;
    Save.save();
    Audio.play('ui_buy', { rev: 0.25 });
    if (this.state === 'menu') this.setupMenuSquad();
    return true;
  }

  // ------------------------------------------------------------- run lifecycle
  resetRun() {
    this.sq = { x: 0, tx: 0, z: 0, speed: 0, R: 0.5 };
    this.soldiers = [];
    this.extra = 0;
    this.enemies = [];
    this.gates = [];
    this.crates = [];
    this.fields = [];
    this.blocks = [];
    this.pending = [];
    this.run = { dmg: 0, rate: 0, range: 0, overDmg: 1 };
    this.tier = 0;
    this.fireAcc = 0; this.fireIdx = 0;
    this.runCoins = 0; this.kills = 0;
    this.boss = null;
    this.bonusMult = 1;
    this.stateT = 0;
    this.minionT = 0;
    this.rewardBanked = false;
    this.bossPhase = false;
    this.bonusPhase = false;
    this.minionsOn = false;
    this.slowmo = 0; this.hitstop = 0; this.timeScale = 1;
    this.bullets.clear(); this.fxAdd.clear(); this.fxSmoke.clear(); this.debris.clear(); this.decals.clear(); this.labels.clear();
  }

  disposeObjects() {
    for (const g of this.gates) g.dispose();
    for (const f of this.fields) f.dispose();
    for (const c of this.crates) c.dispose();
    for (const b of this.blocks) b.dispose();
  }

  prepareLevel(L) {
    this.disposeObjects();
    this.resetRun();
    this.levelNum = L;
    this.level = generateLevel(L);
    this.events = [...this.level.events].sort((a, b) => b.z - a.z);
    this.evIdx = 0;
    const b = biomeFor(L);
    if (b !== this.biome) { this.biome = b; this.world.setBiome(b); }
    const m = this.meta;
    this.tier = m.tier;
    this.addSoldiers(m.soldiers, false);
    for (const s of this.soldiers) s.spawn = 1;
    this.updateWeaponLook();
    this.sq.R = this.squadRadius();
    this.ui.setLevel(L, b.name);
  }

  setupMenuSquad() {
    this.prepareLevel(Save.data.level);
    this.state = 'menu';
    this.snapCamera();
  }

  enterMenu() {
    this.setupMenuSquad();
    this.ui.showMenu();
    Audio.setMusic('menu');
  }

  startLevel() {
    if (this.state !== 'menu') this.prepareLevel(Save.data.level);
    this.state = 'play';
    this.stateT = 0;
    this.sq.speed = SQUAD_SPEED;
    Save.data.stats.runs++;
    Save.saveSoon();
    this.ui.showHud();
    this.ui.setWeapon(WEAPONS[this.tier], this.tier);
    this.updateStatsUI();
    this.ui.hint(!Save.data.tutorialDone);
    Audio.play('level_start', { rev: 0.3 });
    Audio.setMusic('run');
  }

  retry() { this.prepareLevel(Save.data.level); this.state = 'menu'; this.startLevel(); }

  next() { this.enterMenu(); }

  togglePause() { if (this.state === 'play') this.pause(); else if (this.state === 'paused') this.resume(); }
  pause() { if (this.state !== 'play') return; this.state = 'paused'; this.ui.showPause(true); Audio.setMusic('menu'); }
  resume() { if (this.state !== 'paused') return; this.state = 'play'; this.ui.showPause(false); Audio.setMusic(this.boss ? 'boss' : 'run'); }
  quitToMenu() { this.ui.showPause(false); this.bankFail(); this.enterMenu(); }

  // ------------------------------------------------------------- squad
  total() { return this.soldiers.length + this.extra; }

  squadRadius() { return SLOT_C * Math.sqrt(Math.max(1, this.soldiers.length)) + 0.25; }

  slot(i) {
    const a = i * 2.39996323;
    const r = SLOT_C * Math.sqrt(i + 0.35);
    const squeeze = Math.min(1, (ROAD_HALF - 0.45) / Math.max(0.1, this.sq.R));
    return [Math.cos(a) * r * squeeze, Math.sin(a) * r * 0.92];
  }

  addSoldiers(k, fx = true) {
    k = Math.min(Math.floor(k), MAX_SOLDIERS - this.total());
    let shown = 0;
    for (let i = 0; i < k; i++) {
      if (this.soldiers.length < MAX_VISIBLE_SOLDIERS) {
        const [ox, oz] = this.slot(this.soldiers.length);
        this.soldiers.push({ ox: ox * 0.3, oz: oz * 0.3, phase: Math.random() * 6.28, spawn: 0, delay: fx ? Math.min(0.6, shown * 0.02) : 0, recoil: 0 });
        shown++;
      } else this.extra++;
    }
    if (fx && k > 0) {
      const n = Math.min(8, Math.ceil(k / 3));
      for (let i = 0; i < n; i++) setTimeout(() => Audio.play('soldier_add', { vol: 0.5, rate: 1 + i * 0.07, jitter: 0.02 }), i * 45);
    }
    Save.data.stats.maxSquad = Math.max(Save.data.stats.maxSquad, this.total());
  }

  soldierPos(s) { return [this.sq.x + s.ox, this.sq.z + s.oz]; }

  killSoldierAt(idx, silent = false) {
    const s = this.soldiers[idx];
    if (!s) return;
    const [x, z] = this.soldierPos(s);
    this.soldiers.splice(idx, 1);
    if (this.extra > 0) {
      this.extra--;
      const [ox, oz] = this.slot(this.soldiers.length);
      this.soldiers.push({ ox, oz, phase: Math.random() * 6.28, spawn: 0.3, delay: 0, recoil: 0 });
    }
    if (silent) return;
    const fx = this.q.fx;
    for (let i = 0; i < 6 * fx; i++) {
      const c = SOLDIER_DEBRIS[i % 3];
      this.debris.emit(x, 0.6, z, rand(-3, 3), rand(3, 7), rand(-2, 3), rand(0.1, 0.18), c, 1.2);
    }
    for (let i = 0; i < 5 * fx; i++) this.fxAdd.emit(x, 0.7, z, rand(-2, 2), rand(1, 4), rand(-2, 2), 0.3, 0.5, 0.1, [2.5, 2.8, 4, 1], [0.5, 0.8, 2, 0], 4, 2);
    Audio.play('soldier_die', { vol: 0.5, pan: x / 8 });
    this.addTrauma(0.12);
    this.haptic(12);
  }

  killNearestSoldier(x, z) {
    let best = -1, bd = Infinity;
    for (let i = 0; i < this.soldiers.length; i++) {
      const [sx, sz] = this.soldierPos(this.soldiers[i]);
      const d = (sx - x) ** 2 + (sz - z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    if (best >= 0) this.killSoldierAt(best);
  }

  removeSoldiers(k) {
    k = Math.floor(k);
    // take from the hidden overflow first, then visible (from the outside in)
    const fromExtra = Math.min(this.extra, k);
    this.extra -= fromExtra; k -= fromExtra;
    for (let i = 0; i < k && this.soldiers.length; i++) this.killSoldierAt(this.soldiers.length - 1, i > 10);
  }

  setTotal(n) {
    n = Math.min(MAX_SOLDIERS, Math.max(0, Math.round(n)));
    const t = this.total();
    if (n > t) this.addSoldiers(n - t);
    else if (n < t) this.removeSoldiers(t - n);
  }

  upgradeWeapon(k) {
    if (k <= 0) return;
    const before = this.tier;
    const target = this.tier + k;
    this.tier = Math.min(MAX_WEAPON, target);
    const overflow = target - this.tier;
    if (overflow > 0) this.run.overDmg *= Math.pow(1.3, overflow);
    const w = WEAPONS[this.tier];
    Audio.play('weapon_up', { rev: 0.3 });
    if (this.tier !== before) this.ui.toast(w.name.toUpperCase() + '!', 'WEAPON UPGRADE', '#ffd23f');
    else this.ui.toast('+' + Math.round((Math.pow(1.3, overflow) - 1) * 100) + '% DAMAGE', 'MAX WEAPON BONUS', '#ffd23f');
    this.ui.setWeapon(w, this.tier);
    this.updateWeaponLook();
    this.updateStatsUI();
    for (const s of this.soldiers) s.recoil = 1;
    this.rings.spawn(this.sq.x, 0.1, this.sq.z, 0.5, 6, 0.6, [1, 0.8, 0.3], 3);
    for (let i = 0; i < 40 * this.q.fx; i++) this.fxAdd.emit(this.sq.x + rand(-2, 2), rand(0.2, 2), this.sq.z + rand(-2, 2), 0, rand(2, 6), 0, 0.7, 0.4, 0.05, [4, 3, 1, 1], [2, 0.8, 0.2, 0], -1, 1);
  }

  updateWeaponLook() {
    const w = WEAPONS[this.tier];
    const U = this.soldierCrowd.uniforms;
    U.uGunColor.value.setRGB(...w.gun);
    U.uGunGlow.value = w.glow;
    U.uGunLen.value = w.gunLen;
  }

  updateStatsUI() {
    const m = this.meta;
    this.ui.setStats({
      dmg: m.dmg * Math.max(0.3, 1 + this.run.dmg) * this.run.overDmg,
      rate: m.rate * Math.max(0.3, 1 + this.run.rate),
      range: Math.max(0.5, 1 + this.run.range),
    });
  }

  // ------------------------------------------------------------- spawning
  spawnEvents() {
    while (this.evIdx < this.events.length && this.events[this.evIdx].z > this.sq.z - 100) {
      const e = this.events[this.evIdx++];
      if (e.type === 'enemy') this.spawnEnemy(e.etype, e.x, e.z, e.hp);
      else if (e.type === 'gate') {
        const g = new Gate(this.scene, e);
        this.gates.push(g);
        const mate = this.gates.find((o) => o !== g && Math.abs(o.z - g.z) < 0.01 && !o.pair);
        if (mate) { mate.pair = g; g.pair = mate; }
      } else if (e.type === 'crate') this.crates.push(new Crate(this.scene, e));
      else if (e.type === 'field') this.fields.push(new Field(this.scene, e));
    }
  }

  spawnEnemy(type, x, z, hp) {
    const T = ENEMY_TYPES[type];
    const e = {
      type, x, x0: x, z, hp, maxHp: hp, r: T.r, speed: T.speed * rand(0.9, 1.1), scale: T.scale * rand(0.95, 1.05),
      tint: T.tint.map((c) => c * rand(0.88, 1.12)), bite: T.bite, coins: T.coins, phase: rand(0, 6.28),
      flash: 0, attack: 0, biteT: 0, active: false, contact: false, dead: false, spawn: type === 'boss' ? 0 : 1, dmgAcc: 0, dmgT: 0, stepPh: 0,
    };
    this.enemies.push(e);
    return e;
  }

  // ------------------------------------------------------------- firing & collisions
  fire(dt) {
    const n = this.soldiers.length;
    if (!n) return;
    const w = WEAPONS[this.tier];
    const m = this.meta;
    const rate = w.rate * m.rate * Math.max(0.3, 1 + this.run.rate);
    const shots = this.total() * rate;
    const budget = this.q.bullets / w.pellets;
    const vis = Math.min(shots, budget);
    const dmgMul = shots / vis;
    this.fireAcc = Math.min(this.fireAcc + vis * dt, 10);
    const dmg = w.dmg * m.dmg * Math.max(0.3, 1 + this.run.dmg) * this.run.overDmg * dmgMul;
    const range = 31 * Math.max(0.5, 1 + this.run.range);
    const life = range / w.speed;
    while (this.fireAcc >= 1) {
      this.fireAcc -= 1;
      const s = this.soldiers[this.fireIdx++ % n];
      if (s.spawn < 0.5) continue;
      const gx = this.sq.x + s.ox + 0.07, gz = this.sq.z + s.oz - 0.45 - 0.5 * w.gunLen;
      for (let p = 0; p < w.pellets; p++) {
        let a = (Math.random() - 0.5) * 2 * w.spread;
        if (w.pellets > 1) a = (p / (w.pellets - 1) - 0.5) * w.spread * 2 + (Math.random() - 0.5) * w.spread * 0.4;
        this.bullets.spawn(gx, gz, Math.sin(a) * w.speed, -Math.cos(a) * w.speed, dmg, life * rand(0.95, 1.05), w.pierce, w);
      }
      s.recoil = 1;
      const c = w.color;
      this.fxAdd.emit(gx, BULLET_Y + 0.02, gz - 0.1, 0, 0, -3, 0.06, w.glow ? 1.3 : 0.9, 0.3, [c[0] * 1.3, c[1] * 1.3, c[2] * 1.3, 1], [c[0], c[1] * 0.5, c[2] * 0.3, 0]);
      Audio.play(w.sound, { vol: 0.42 + Math.min(0.25, this.total() * 0.006), pan: gx / 9, rev: 0.1 });
    }
  }

  collide() {
    const B = this.bullets;
    const zMin = this.sq.z - 60, zMax = this.sq.z + 3;
    const ens = this.enemies.filter((e) => !e.dead && e.z > zMin && e.z < zMax && e.spawn > 0.3);
    const crates = this.crates.filter((c) => c.alive && c.z > zMin);
    const gates = this.gates.filter((g) => g.alive && !g.passed && g.z > zMin);
    const fields = this.fields.filter((f) => f.alive && !f.passed && f.z > zMin);
    const block = this.blocks.find((b) => b.alive);
    for (let i = B.n - 1; i >= 0; i--) {
      const x = B.x[i], z = B.z[i], pz = B.pz[i];
      let best = null, bz = -Infinity, bt = 0;
      for (let k = 0; k < ens.length; k++) {
        const e = ens[k];
        if (e.dead || e.z - e.r > pz || e.z + e.r < z || Math.abs(e.x - x) > e.r) continue;
        if (B.hitMask[i] && B.hitMask[i].includes(e)) continue;
        if (e.z + e.r > bz) { bz = e.z + e.r; best = e; bt = 1; }
      }
      for (const c of crates) {
        if (!c.alive || c.z - c.r > pz || c.z + c.r < z || Math.abs(c.x - x) > c.r) continue;
        if (c.z + c.r > bz) { bz = c.z + c.r; best = c; bt = 2; }
      }
      for (const g of gates) {
        if (g.z > pz || g.z < z || Math.abs(g.x - x) > g.w / 2) continue;
        if (g.z > bz) { bz = g.z; best = g; bt = 3; }
      }
      for (const f of fields) {
        if (f.z > pz || f.z < z) continue;
        if (f.z > bz) { bz = f.z; best = f; bt = 4; }
      }
      if (block && block.z + 0.65 <= pz && block.z + 0.65 >= z) {
        if (block.z + 0.65 > bz) { bz = block.z + 0.65; best = block; bt = 5; }
      }
      if (!best) continue;
      const dmg = B.dmg[i];
      const col = [B.col[i * 3], B.col[i * 3 + 1], B.col[i * 3 + 2]];
      if (bt === 1) {
        this.hitEnemy(best, dmg, x, col);
        if (B.pierce[i] > 0) { B.pierce[i]--; (B.hitMask[i] ||= []).push(best); continue; }
      } else if (bt === 2) this.hitCrate(best, dmg, x, col);
      else if (bt === 3) this.hitGate(best, dmg, x, col);
      else if (bt === 4) this.hitField(best, dmg, x, col);
      else if (bt === 5) this.hitBlock(best, dmg, x, col);
      B.kill(i);
    }
  }

  sparks(x, y, z, col, n = 2, back = 1) {
    n = Math.max(1, Math.round(n * this.q.fx));
    for (let i = 0; i < n; i++) {
      this.fxAdd.emit(x, y, z, rand(-3, 3), rand(0.5, 4), back * rand(1, 5), rand(0.15, 0.3), 0.28, 0.05, [col[0] * 1.2, col[1] * 1.2, col[2] * 1.2, 1], [col[0], col[1] * 0.4, col[2] * 0.2, 0], 12, 3);
    }
  }

  hitEnemy(e, dmg, x, col) {
    e.hp -= dmg;
    if (e.flash < 0.15) e.flash = e.type === 'boss' ? 0.45 : e.type === 'brute' ? 0.7 : 1;
    if (e.type !== 'boss') e.z -= Math.min(0.25, 0.03 + dmg / e.maxHp * 0.3);
    this.sparks(x, 0.8 * e.scale * 0.9, e.z + e.r * 0.8, col, 2);
    if (Math.random() < 0.3) this.fxSmoke.emit(x, 0.8 * e.scale, e.z + e.r, rand(-1, 1), rand(0, 2), rand(0, 2), 0.35, 0.3, 0.7, [e.tint[0] * 0.6, e.tint[1] * 0.6, e.tint[2] * 0.6, 0.9], [e.tint[0] * 0.4, e.tint[1] * 0.4, e.tint[2] * 0.4, 0], 6, 2);
    Audio.play('hit_flesh', { vol: 0.16, pan: x / 8, rev: 0.05 });
    if (e.type === 'brute' || e.type === 'boss') e.dmgAcc += dmg;
    if (e.hp <= 0) this.killEnemy(e);
  }

  killEnemy(e, bySquad = false) {
    if (e.dead) return;
    e.dead = true;
    const fx = this.q.fx;
    const big = e.type === 'brute' || e.type === 'boss';
    const n = (e.type === 'boss' ? 70 : big ? 26 : 9) * fx;
    const sc = e.scale;
    for (let i = 0; i < n; i++) {
      const t = e.tint;
      const c = i % 3 === 0 ? [t[0] * 0.5, t[1] * 0.5, t[2] * 0.5] : i % 5 === 0 ? [1, 0.95, 0.4] : t;
      this.debris.emit(e.x + rand(-0.3, 0.3) * sc, rand(0.3, 1.2) * sc, e.z + rand(-0.3, 0.3) * sc, rand(-4, 4) * (big ? 1.6 : 1), rand(4, 9) * (big ? 1.3 : 1), rand(-6, 1), rand(0.1, 0.22) * Math.sqrt(sc), c, 1.8);
    }
    for (let i = 0; i < 7 * fx * (big ? 3 : 1); i++) {
      const t = e.tint;
      this.fxSmoke.emit(e.x, rand(0.3, 1.2) * sc, e.z, rand(-2.5, 2.5), rand(0.5, 3), rand(-2.5, 2), rand(0.4, 0.7), 0.6 * sc, 1.6 * sc, [t[0] * 0.8, t[1] * 0.8, t[2] * 0.8, 0.95], [t[0] * 0.5, t[1] * 0.5, t[2] * 0.5, 0], 3, 2.5);
    }
    this.decals.add(e.x, e.z, 1.1 * sc, e.tint);
    if (!bySquad) {
      this.runCoins += e.coins;
      this.kills++;
      Save.data.stats.kills++;
      if (Math.random() < (big ? 1 : 0.22)) {
        const p = this.labels.project(e.x, 1, e.z);
        this.labels.coinFly(p.x, p.y, this.ui.coinTarget, big ? Math.min(10, e.coins) : 1, () => { Audio.play('coin', { vol: 0.35 }); this.ui.bumpCoins(); });
      }
    }
    if (e.type === 'boss') this.onBossKilled(e);
    else if (big) {
      Audio.play('brute_die', { vol: 0.8, pan: e.x / 8, rev: 0.3 });
      this.addTrauma(0.35); this.hitstop = 0.05;
      this.rings.spawn(e.x, 0.1, e.z, 0.5, 4, 0.45, e.tint, 2.5);
    } else Audio.play('enemy_die', { vol: 0.55, pan: e.x / 8, rev: 0.12 });
  }

  hitCrate(c, dmg, x, col) {
    this.sparks(x, c.baseY, c.z + c.r, [3, 2.6, 1.6], 2);
    Audio.play('hit_metal', { vol: 0.25, pan: x / 8, rev: 0.1 });
    c.dmgAcc = (c.dmgAcc || 0) + dmg;
    if (c.hit(dmg)) this.breakCrate(c, true);
  }

  breakCrate(c, reward) {
    if (!c.alive) return;
    c.dispose();
    const fx = this.q.fx;
    if (c.kind === 'barrel') { this.explode(c.x, c.z, 3.8, 45 * this.level.S, reward ? false : true); return; }
    const color = c.kind === 'weapon' ? [[0.42, 0.42, 0.18], [1, 0.78, 0.1], [0.12, 0.12, 0.12]] : [[0.17, 0.35, 0.66], [0.5, 0.83, 1], [0.12, 0.12, 0.12]];
    for (let i = 0; i < 22 * fx; i++) this.debris.emit(c.x + rand(-0.8, 0.8), rand(0.3, 1.6), c.z + rand(-0.8, 0.8), rand(-5, 5), rand(4, 10), rand(-4, 3), rand(0.15, 0.4), color[i % 3], 2);
    for (let i = 0; i < 30 * fx; i++) this.fxAdd.emit(c.x, 1, c.z, rand(-5, 5), rand(1, 7), rand(-5, 5), rand(0.3, 0.6), 0.45, 0.05, [4, 3, 1.4, 1], [1.5, 0.6, 0.1, 0], 8, 2);
    this.rings.spawn(c.x, 0.1, c.z, 0.4, 3.5, 0.45, c.kind === 'weapon' ? [1, 0.8, 0.3] : [0.4, 0.8, 1], 2.5);
    Audio.play('crate_break', { vol: 0.8, pan: c.x / 8, rev: 0.25 });
    this.addTrauma(0.2);
    if (!reward) return;
    if (c.kind === 'weapon') this.upgradeWeapon(1);
    else {
      this.addSoldiers(c.amount);
      this.labels.float(this.sq.x, 2.6, this.sq.z, '+' + c.amount, { size: 44, fill: '#8fe4ff' });
    }
  }

  explode(x, z, radius, dmg, hurtSquad) {
    const fx = this.q.fx;
    for (let i = 0; i < 46 * fx; i++) {
      const a = rand(0, 6.28), sp = rand(2, 9);
      this.fxAdd.emit(x, rand(0.3, 1.2), z, Math.cos(a) * sp, rand(1, 7), Math.sin(a) * sp, rand(0.35, 0.7), rand(1.1, 1.8), 2.6, [4, 2.2, 0.7, 1], [1.2, 0.25, 0.08, 0], -1.5, 3);
    }
    for (let i = 0; i < 18 * fx; i++) this.fxSmoke.emit(x + rand(-1, 1), rand(0.5, 1.5), z + rand(-1, 1), rand(-1.5, 1.5), rand(1.5, 4), rand(-1.5, 1.5), rand(1, 1.6), 1.6, 4.2, [0.25, 0.22, 0.22, 0.75], [0.15, 0.15, 0.16, 0], -0.6, 1.4);
    for (let i = 0; i < 16 * fx; i++) this.debris.emit(x, 0.8, z, rand(-7, 7), rand(5, 12), rand(-7, 7), rand(0.12, 0.3), i % 2 ? [0.85, 0.14, 0.18] : [0.2, 0.2, 0.2], 1.8);
    this.rings.spawn(x, 0.12, z, 0.5, radius * 1.5, 0.55, [1, 0.55, 0.2], 3.5);
    this.decals.add(x, z, radius * 0.9, [0.05, 0.05, 0.06]);
    this.flashLight.position.set(x, 2.5, z); this.flashLight.intensity = 60;
    Audio.play('explosion', { vol: 0.9, pan: x / 8, rev: 0.45 });
    this.addTrauma(0.65);
    this.haptic(40);
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = Math.hypot(e.x - x, e.z - z);
      if (d < radius + e.r) this.hitEnemy(e, dmg * (1 - 0.5 * d / (radius + e.r)), e.x, [4, 2, 0.6]);
    }
    for (const c of this.crates) {
      if (c.alive && c.kind === 'barrel' && Math.hypot(c.x - x, c.z - z) < radius) {
        c.hp = 0;
        this.pending.push({ t: 0.12, fn: () => this.breakCrate(c, true) });
      }
    }
    if (hurtSquad) {
      let killed = 0;
      for (let i = this.soldiers.length - 1; i >= 0 && killed < 6; i--) {
        const [sx, sz] = this.soldierPos(this.soldiers[i]);
        if (Math.hypot(sx - x, sz - z) < radius * 0.7) { this.killSoldierAt(i); killed++; }
      }
    }
  }

  hitGate(g, dmg, x, col) {
    const res = g.hit(dmg);
    const good = g.good;
    this.fxAdd.emit(x, BULLET_Y, g.z + 0.05, rand(-1, 1), rand(-1, 1), 2, 0.15, 0.5, 0.1, good ? [1, 2.5, 4, 1] : [4, 1, 1, 1], [0, 0, 0, 0]);
    const semis = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
    if (res === 'flip') {
      Audio.play('gate_flip', { vol: 0.65, pan: g.x / 8, rev: 0.35 });
      this.labels.float(g.x, 3.3, g.z, 'NICE!', { size: 30, fill: '#9ff0ff' });
      this.rings.spawn(g.x, 0.1, g.z, 0.4, 3, 0.4, [0.4, 0.8, 1], 2.5);
    } else if (res === 'step') {
      const semi = semis[Math.min(semis.length - 1, g.steps % semis.length)];
      Audio.play('gate_step', { vol: 0.32, rate: Math.pow(2, semi / 12) * 0.75, jitter: 0, pan: g.x / 8, rev: 0.2 });
    } else Audio.play('gate_hit', { vol: 0.16, rate: good ? 1 : 0.84, pan: g.x / 8, rev: 0.15 });
  }

  hitField(f, dmg, x, col) {
    const res = f.hit(dmg);
    this.fxAdd.emit(x, BULLET_Y, f.z + 0.05, rand(-1, 1), rand(-1, 1), 2, 0.15, 0.5, 0.1, [4, 3, 1, 1], [0, 0, 0, 0]);
    if (res === 'milestone') {
      Audio.play('field_level', { vol: 0.6, rev: 0.4 });
      this.labels.float(0, 4.2, f.z, 'GUN +' + f.weaponBonus + '!', { size: 34, fill: '#ffe66b' });
      this.rings.spawn(0, 0.1, f.z, 0.5, 7, 0.5, [1, 0.8, 0.3], 3);
    } else if (res === 'step') {
      Audio.play('field_hit', { vol: 0.28, rate: 0.7 + (f.value - 1) * 0.18, jitter: 0, rev: 0.2 });
    }
  }

  hitBlock(b, dmg, x, col) {
    this.sparks(x, 0.9, b.z + 0.7, col, 2);
    if (b.hit(dmg)) {
      b.dispose();
      this.bonusMult = b.value;
      for (let i = 0; i < 28 * this.q.fx; i++) this.debris.emit(rand(-ROAD_HALF, ROAD_HALF), rand(0.2, 1.5), b.z, rand(-3, 3), rand(3, 8), rand(-5, 0), rand(0.2, 0.45), b.color, 1.6);
      Audio.play('bonus_block', { vol: 0.8, rate: Math.pow(2, b.idx / 12 * 1.5), jitter: 0, rev: 0.3 });
      Audio.play('coin', { vol: 0.4 });
      this.labels.float(this.sq.x, 2.8, this.sq.z - 2, 'x' + b.value.toFixed(1), { size: 40, fill: '#ffe66b' });
      this.addTrauma(0.15);
      this.ui.setBonus(b.value);
    }
  }

  // ------------------------------------------------------------- gates / fields passing
  checkPassing() {
    const sq = this.sq;
    for (const g of this.gates) {
      if (g.passed || sq.z > g.z + 0.1) continue;
      g.passed = true;
      if (!g.alive) continue;
      const inside = Math.abs(sq.x - g.x) <= g.w / 2 + 0.001 && !(g.pair && Math.abs(sq.x - g.pair.x) < Math.abs(sq.x - g.x));
      if (inside) this.applyGate(g);
      g.alive = false;
    }
    for (const f of this.fields) {
      if (f.passed || sq.z > f.z + 0.1) continue;
      f.passed = true; f.alive = false;
      this.applyField(f);
    }
    for (const c of this.crates) {
      if (!c.alive) continue;
      if (c.z > sq.z + 3) { c.dispose(); continue; }
      if (Math.abs(c.z - sq.z) < c.r + sq.R * 0.7 && Math.abs(c.x - sq.x) < c.r + sq.R * 0.75) {
        // squad crashed into an unbroken crate
        if (c.kind === 'barrel') this.breakCrate(c, false);
        else {
          this.breakCrate(c, false);
          this.labels.float(c.x, 2.4, c.z, 'CRASH!', { size: 34, fill: '#ff8a7a' });
          this.removeSoldiers(Math.min(3, this.total()));
          Audio.play('gate_bad', { vol: 0.6 });
        }
      }
    }
  }

  applyGate(g) {
    const good = g.good;
    const v = g.value;
    const t = this.total();
    let label = '';
    switch (g.kind) {
      case 'add': if (v >= 0) this.addSoldiers(v); else this.removeSoldiers(Math.min(t, -v)); label = (v >= 0 ? '+' : '') + v; break;
      case 'mul': this.setTotal(t * v); label = v >= 1 ? 'x' + v : '÷' + Math.round(1 / v); break;
      case 'dmg': this.run.dmg += v / 100; label = (v >= 0 ? '+' : '') + v + '% DMG'; break;
      case 'rate': this.run.rate += v / 100; label = (v >= 0 ? '+' : '') + v + '% RATE'; break;
      case 'range': this.run.range += v / 100; label = (v >= 0 ? '+' : '') + v + '% RANGE'; break;
    }
    this.updateStatsUI();
    this.labels.float(this.sq.x, 2.8, this.sq.z - 1, label, { size: g.kind === 'add' || g.kind === 'mul' ? 52 : 36, fill: good ? '#8fe4ff' : '#ff8080' });
    Audio.play(good ? 'gate_good' : 'gate_bad', { vol: 0.75, rev: 0.35 });
    const c = good ? [0.5, 1.4, 3.5] : [3.5, 0.6, 0.6];
    const fx = this.q.fx;
    for (let i = 0; i < 50 * fx; i++) this.fxAdd.emit(g.x + rand(-g.w / 2, g.w / 2), rand(0.3, 3), g.z, rand(-2, 2), rand(-1, 3), rand(-1, 4), rand(0.4, 0.8), 0.4, 0.05, [c[0], c[1], c[2], 1], [c[0] * 0.3, c[1] * 0.3, c[2] * 0.3, 0], 3, 1.5);
    for (let i = 0; i < 16 * fx; i++) this.debris.emit(g.x + rand(-g.w / 2, g.w / 2), rand(0.5, 2.8), g.z, rand(-3, 3), rand(1, 5), rand(-2, 3), rand(0.08, 0.18), good ? [0.55, 0.85, 1] : [1, 0.5, 0.5], 1.2);
    this.rings.spawn(this.sq.x, 0.1, this.sq.z, 0.5, 5, 0.5, good ? [0.4, 0.8, 1] : [1, 0.3, 0.3], 3);
    if (!good) { this.addTrauma(0.3); this.haptic(25); }
    if (this.total() <= 0) this.onFail();
  }

  applyField(f) {
    const m = f.value;
    const t = this.total();
    if (m > 1.001) this.setTotal(t * m);
    this.labels.float(this.sq.x, 3, this.sq.z - 1, 'x' + m.toFixed(1), { size: 60, fill: '#ffe66b' });
    Audio.play('gate_good', { vol: 0.8, rev: 0.4 });
    this.rings.spawn(this.sq.x, 0.1, this.sq.z, 0.5, 8, 0.7, [1, 0.8, 0.3], 3.5);
    for (let i = 0; i < 70 * this.q.fx; i++) this.fxAdd.emit(rand(-ROAD_HALF, ROAD_HALF), rand(0.3, 3.5), f.z, rand(-2, 2), rand(-1, 3), rand(0, 5), rand(0.4, 0.9), 0.45, 0.05, [4, 3, 0.8, 1], [1.5, 0.5, 0.1, 0], 2, 1.5);
    if (f.weaponBonus > 0) setTimeout(() => this.upgradeWeapon(f.weaponBonus), 250);
  }

  // ------------------------------------------------------------- enemies
  updateEnemies(dt) {
    const sq = this.sq;
    const R = sq.R;
    for (const e of this.enemies) {
      if (e.dead) continue;
      e.flash = Math.max(0, e.flash - dt * 9);
      e.attack = Math.max(0, e.attack - dt * 4);
      if (e.spawn < 1) e.spawn = Math.min(1, e.spawn + dt * 1.2);
      const ahead = sq.z - e.z;
      if (!e.active && ahead < (e.type === 'boss' ? 999 : 46)) e.active = true;
      if (e.active && !e.contact) {
        e.z += e.speed * dt;
        const tx = sq.x * 0.75 + e.x0 * 0.4;
        const steer = ahead < 18 ? 1 : 0.35;
        e.x += clamp(tx - e.x, -1, 1) * e.speed * 0.5 * steer * dt;
        e.x = clamp(e.x, -ROAD_HALF + e.r * 0.6, ROAD_HALF - e.r * 0.6);
      }
      // dmg popups for big guys
      e.dmgT -= dt;
      if (e.dmgAcc > 0 && e.dmgT <= 0) {
        this.labels.float(e.x + rand(-0.5, 0.5), e.scale * 1.9, e.z, fmt(Math.ceil(e.dmgAcc)), { size: 20, fill: '#ffe066', life: 0.6, rise: 2.5 });
        e.dmgAcc = 0; e.dmgT = 0.18;
      }
      // boss footsteps
      if (e.type === 'boss' && e.active && !e.contact) {
        const ph = (e.phase + this.time * 4.2) / Math.PI;
        const step = Math.floor(ph);
        if (step !== e.stepPh) { e.stepPh = step; Audio.play('boss_stomp', { vol: 0.7, rev: 0.3 }); this.addTrauma(0.12); }
      }
      // contact
      e.contact = false;
      if (Math.abs(e.z - sq.z) < R + e.r && Math.abs(e.x - sq.x) < R + e.r && this.soldiers.length) {
        let bi = -1, bd = Infinity;
        for (let i = 0; i < this.soldiers.length; i++) {
          const s = this.soldiers[i];
          const d = (sq.x + s.ox - e.x) ** 2 + (sq.z + s.oz - e.z) ** 2;
          if (d < bd) { bd = d; bi = i; }
        }
        if (bd < (e.r + 0.32) ** 2) {
          e.contact = true;
          e.biteT -= dt;
          if (e.biteT <= 0) {
            this.killSoldierAt(bi);
            e.bite--;
            e.attack = 1;
            e.biteT = e.type === 'boss' ? 0.085 : 0.13;
            if (e.bite <= 0) this.killEnemy(e, true);
            if (this.total() <= 0) { this.onFail(); return; }
          }
        }
      }
      if (e.z > sq.z + 6) e.dead = true; // ran past
    }
    if (this.enemies.length > 40 || this.frame % 30 === 0) this.enemies = this.enemies.filter((e) => !e.dead);
  }

  // ------------------------------------------------------------- boss / bonus / end
  startBoss() {
    this.state = 'play';
    this.bossPhase = true;
    this.sq.speed = 0;
    const L = this.levelNum;
    this.boss = this.spawnEnemy('boss', 0, this.sq.z - 34, this.level.bossHp);
    this.boss.active = true;
    Audio.play('boss_roar', { vol: 0.9, rev: 0.5 });
    Audio.setMusic('boss');
    this.ui.toast('BOSS!', 'Kill it before it reaches you', '#ff4d5e');
    this.ui.bossBar(1);
    this.addTrauma(0.4);
    this.minionT = 3;
    this.minionsOn = L >= 2;
  }

  onBossKilled(e) {
    this.ui.bossBar(null);
    Save.data.stats.bosses++;
    this.slowmo = 1.1;
    Audio.play('boss_die', { vol: 1, rev: 0.6 });
    this.explode(e.x, e.z, 4, 0, false);
    this.rings.spawn(e.x, 0.15, e.z, 1, 14, 0.9, [1, 0.4, 0.3], 4);
    this.addTrauma(1);
    this.haptic(80);
    for (const en of this.enemies) if (!en.dead && en !== e) this.killEnemy(en);
    this.boss = null;
    this.pending.push({ t: 1.4, fn: () => this.startBonus() });
  }

  startBonus() {
    if (this.state !== 'play') return;
    this.bonusPhase = true;
    const wall = bonusWall(this.levelNum, this.level.S);
    wall.forEach((b, i) => this.blocks.push(new BonusBlock(this.scene, { ...b, z: this.sq.z - 16 - i * 2.3 })));
    this.sq.speed = 7;
    this.ui.toast('BONUS!', 'Shoot through for a multiplier', '#ffd23f');
    this.ui.setBonus(1);
    Audio.setMusic('run');
  }

  updateBonus() {
    const b = this.blocks.find((x) => x.alive);
    if (!b) { this.onWin(); return; }
    if (this.sq.z - this.sq.R * 0.8 <= b.z + 0.75) { this.sq.speed = 0; this.onWin(); }
  }

  onWin() {
    if (this.state !== 'play') return;
    this.state = 'win';
    this.stateT = 0;
    this.sq.speed = 0;
    this.bullets.clear();
    const L = this.levelNum;
    const m = this.meta;
    const base = levelReward(L);
    const total = Math.round((base * this.bonusMult + this.runCoins) * m.income);
    this.result = { win: true, base, kills: this.runCoins, mult: this.bonusMult, income: m.income, total, level: L, soldiers: this.total() };
    Save.data.coins += total;
    Save.data.stats.coinsEarned += total;
    Save.data.stats.wins++;
    Save.data.level = L + 1;
    Save.data.best = Math.max(Save.data.best, L + 1);
    Save.save();
    this.rewardBanked = true;
    Audio.play('level_win', { vol: 0.9, rev: 0.4 });
    Audio.setMusic('menu');
    for (let i = 0; i < 80 * this.q.fx; i++) this.fxAdd.emit(this.sq.x + rand(-4, 4), rand(2, 5), this.sq.z + rand(-6, 2), rand(-3, 3), rand(2, 8), rand(-3, 3), rand(1, 2), 0.4, 0.2, [rand(1, 4), rand(1, 4), rand(1, 4), 1], [1, 1, 1, 0], 6, 1);
    setTimeout(() => this.ui.showWin(this.result), 1300);
  }

  onFail() {
    if (this.state !== 'play') return;
    this.state = 'fail';
    this.stateT = 0;
    this.slowmo = 0.8;
    this.ui.bossBar(null);
    const prog = this.progress();
    this.bankFail();
    Audio.play('level_fail', { vol: 0.9, rev: 0.4 });
    Audio.setMusic('menu');
    this.haptic(120);
    setTimeout(() => this.ui.showFail({ progress: prog, coins: this.result.total, level: this.levelNum }), 1400);
  }

  bankFail() {
    if (this.rewardBanked || !this.level) return;
    // failing still pays: loot + a share of the level reward based on distance reached
    const total = Math.round((this.runCoins + levelReward(this.levelNum) * 0.5 * this.progress()) * this.meta.income);
    this.result = { win: false, total };
    Save.data.coins += total;
    Save.data.stats.coinsEarned += total;
    Save.save();
    this.rewardBanked = true;
  }

  progress() {
    if (!this.level) return 0;
    return clamp(-this.sq.z / (-(this.level.bossZ + 34)), 0, 1);
  }

  // ------------------------------------------------------------- effects helpers
  addTrauma(a) { if (Save.data.settings.shake) this.trauma = Math.min(1, this.trauma + a); }
  haptic(ms) { if (Save.data.settings.haptics && navigator.vibrate) try { navigator.vibrate(ms); } catch {} }

  snapCamera() { this.updateCamera(0, true); }

  updateCamera(dt, snap = false) {
    const sq = this.sq;
    const aspect = this.w / this.h;
    let pos, look, fov;
    if (this.state === 'menu' || this.state === 'boot') {
      const portrait = aspect < 1;
      pos = new THREE.Vector3(portrait ? 2.2 : 3.4, portrait ? 3.4 : 2.6, sq.z - (portrait ? 8.5 : 6.2));
      look = new THREE.Vector3(portrait ? 0 : -1.4, portrait ? 1.6 : 1.1, sq.z);
      fov = portrait ? 62 : 48;
    } else if (this.state === 'win') {
      const a = this.stateT * 0.35;
      pos = new THREE.Vector3(sq.x + Math.sin(a) * 8.5, 5.2, sq.z + Math.cos(a) * 8.5);
      look = new THREE.Vector3(sq.x, 1, sq.z - 1);
      fov = 55;
    } else {
      const k = clamp(1.25 / aspect, 1, 1.45);
      const bossPull = this.boss ? 1.12 : 1;
      pos = new THREE.Vector3(sq.x * 0.4, 10.4 * k * bossPull, sq.z + 10.6 * k * bossPull);
      look = new THREE.Vector3(sq.x * 0.3, 0.4, sq.z - 13.5);
      const d = pos.distanceTo(new THREE.Vector3(sq.x, 0, sq.z));
      const hf = Math.atan((ROAD_HALF + 1.2) / d);
      fov = clamp(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hf) / aspect)), 50, 76);
    }
    if (snap) { this.camPos.copy(pos); this.camLook.copy(look); this.camera.fov = fov; }
    else {
      const l = this.state === 'win' ? 2.5 : 4.5;
      this.camPos.x = damp(this.camPos.x, pos.x, l, dt); this.camPos.y = damp(this.camPos.y, pos.y, l, dt); this.camPos.z = damp(this.camPos.z, pos.z, l * 2, dt);
      this.camLook.x = damp(this.camLook.x, look.x, l, dt); this.camLook.y = damp(this.camLook.y, look.y, l, dt); this.camLook.z = damp(this.camLook.z, look.z, l * 2, dt);
      this.camera.fov = damp(this.camera.fov, fov, 3, dt);
    }
    this.camera.position.copy(this.camPos);
    // trauma shake (squared for punch)
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    const s = this.trauma * this.trauma;
    if (s > 0) {
      const t = this.time * 40;
      this.camera.position.x += (Math.sin(t * 1.3) + Math.sin(t * 2.9)) * 0.22 * s;
      this.camera.position.y += (Math.sin(t * 1.7 + 2) + Math.sin(t * 3.3)) * 0.18 * s;
    }
    this.camera.lookAt(this.camLook);
    if (s > 0) this.camera.rotateZ(Math.sin(this.time * 31) * 0.02 * s);
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------- main update
  update(rawDt) {
    rawDt = Math.min(rawDt, 0.05);
    this.frame = (this.frame || 0) + 1;
    this.monitorFps(rawDt);
    if (this.slowmo > 0) { this.slowmo -= rawDt; this.timeScale = damp(this.timeScale, 0.25, 12, rawDt); }
    else this.timeScale = damp(this.timeScale, 1, 6, rawDt);
    let dt = rawDt * this.timeScale;
    if (this.hitstop > 0) { this.hitstop -= rawDt; dt *= 0.05; }
    if (this.state === 'paused') dt = 0;
    this.time += dt;
    this.stateT += dt;
    globalTime.value = this.time;

    const playing = this.state === 'play';
    const sq = this.sq;

    if (playing) {
      // steering
      const I = this.input;
      if (I.left) sq.tx -= 11 * dt;
      if (I.right) sq.tx += 11 * dt;
      sq.R = this.squadRadius();
      const lim = Math.max(0, ROAD_HALF - 0.35 - Math.min(sq.R, ROAD_HALF - 0.45) * 0.9);
      sq.tx = clamp(sq.tx, -lim, lim);
      sq.x = damp(sq.x, sq.tx, 14, dt);
      sq.z -= sq.speed * dt;
      // phases
      if (!this.bossPhase && sq.z <= this.level.bossZ + 34) { sq.z = this.level.bossZ + 34; this.startBoss(); }
      this.spawnEvents();
      this.fire(dt);
      this.bullets.move(dt);
      this.collide();
      this.checkPassing();
      if (this.state === 'play') this.updateEnemies(dt);
      if (this.boss && this.state === 'play') {
        this.ui.bossBar(Math.max(0, this.boss.hp / this.boss.maxHp));
        if (this.minionsOn) {
          this.minionT -= dt;
          if (this.minionT <= 0) {
            this.minionT = Math.max(2.6, 5 - this.levelNum * 0.08);
            const n = Math.min(10, 3 + Math.floor(this.levelNum / 2));
            for (let i = 0; i < n; i++) {
              const e = this.spawnEnemy(Math.random() < 0.3 ? 'runner' : 'grunt', rand(-ROAD_HALF + 0.6, ROAD_HALF - 0.6), this.boss.z + rand(-1, 1), Math.max(1, Math.round(ENEMY_TYPES.grunt.hp * this.level.S)));
              e.spawn = 0; e.active = true;
            }
          }
        }
      }
      if (this.bonusPhase && this.state === 'play') this.updateBonus();
      this.ui.setProgress(this.progress());
    } else if (this.state === 'fail' || this.state === 'win') {
      this.bullets.move(dt);
      if (this.state === 'fail') this.updateEnemies(dt);
    }

    // timers
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      p.t -= dt;
      if (p.t <= 0) { this.pending.splice(i, 1); p.fn(); }
    }

    // soldiers follow their formation slots
    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i];
      const [tx, tz] = this.slot(i);
      s.ox = damp(s.ox, tx, 7, dt); s.oz = damp(s.oz, tz, 7, dt);
      if (s.delay > 0) s.delay -= dt; else s.spawn = Math.min(1, s.spawn + dt * 3.5);
      s.recoil = Math.max(0, s.recoil - dt * 11);
    }

    for (const g of this.gates) g.update(dt, this.time);
    for (const f of this.fields) f.update(dt, this.time);
    for (const c of this.crates) if (c.alive) c.update(dt, this.time);
    for (const b of this.blocks) if (b.alive) b.update(dt);
    if (this.frame % 60 === 0) {
      this.gates = this.gates.filter((g) => g.group.parent);
      this.fields = this.fields.filter((f) => f.group.parent);
      this.crates = this.crates.filter((c) => c.alive);
    }

    this.fxAdd.update(dt); this.fxSmoke.update(dt); this.debris.update(dt); this.rings.update(dt);
    this.flashLight.intensity = Math.max(0, this.flashLight.intensity - rawDt * 220);

    this.updateCamera(rawDt);
    this.world.update(dt, this.camera, sq.x, sq.z);
    this.renderCrowds();
    this.renderLabels(rawDt);
    this.bullets.render();
    this.ui.setCoins(Save.data.coins + (this.rewardBanked ? 0 : this.runCoins));
  }

  renderCrowds() {
    const sq = this.sq;
    const moving = this.state === 'play' && sq.speed > 0.1;
    const cel = this.state === 'win';
    const C = this.soldierCrowd;
    C.begin();
    for (const s of this.soldiers) {
      const sc = easeOutBack(Math.max(0, s.spawn)) * 1.0;
      if (sc <= 0.01) continue;
      const jump = cel ? Math.abs(Math.sin(this.time * 7 + s.phase)) * 0.5 : 0;
      const wob = moving ? Math.sin(this.time * 5 + s.phase) * 0.04 : 0;
      C.push(sq.x + s.ox, jump, sq.z + s.oz, wob + (cel ? Math.sin(this.time * 3 + s.phase) * 0.3 : 0), sc, s.phase, moving ? 11 : (this.state === 'menu' ? 0.6 : 0), 0, s.recoil);
    }
    C.end();
    const E = this.enemyCrowd;
    E.begin();
    for (const e of this.enemies) {
      if (e.dead) continue;
      const sp = e.spawn < 1 ? easeOutBack(e.spawn) : 1;
      const anim = e.active ? (e.type === 'boss' ? 4.2 : e.type === 'runner' ? 14 : e.type === 'brute' ? 6.5 : 9.5) : 1.5;
      E.push(e.x, e.type === 'boss' ? 0 : 0, e.z, Math.sin(this.time * 2 + e.phase) * 0.12, e.scale * sp, e.phase, anim, e.flash, e.attack, e.tint);
    }
    E.end();
  }

  renderLabels(dt) {
    const L = this.labels;
    L.begin();
    const sq = this.sq;
    if (this.state === 'play' || this.state === 'win' || this.state === 'menu') {
      if (this.soldiers.length && this.state !== 'menu') {
        const p = L.project(sq.x, 1.9 + sq.R * 0.25, sq.z - sq.R * 0.2);
        if (p.vis) L.pill(p.x, p.y - 10 * L.unit, fmt(this.total()), 22, '#2a7bff');
      }
      for (const e of this.enemies) {
        if (e.dead || (e.type !== 'brute' && e.type !== 'boss')) continue;
        const p = L.project(e.x, e.scale * 1.75 + 0.3, e.z);
        if (!p.vis) continue;
        L.text(p.x, p.y, fmt(Math.ceil(e.hp)), e.type === 'boss' ? 30 : 22, '#fff', '#5a1030');
        if (e.type === 'brute') L.bar(p.x, p.y + 16 * L.unit, 46, 6, e.hp / e.maxHp, '#ff4d6d');
      }
      for (const c of this.crates) {
        if (!c.alive) continue;
        const p = L.project(c.x, c.kind === 'barrel' ? 1.6 : 2.25, c.z);
        if (!p.vis) continue;
        const col = c.kind === 'weapon' ? '#ffd23f' : c.kind === 'squad' ? '#8fe4ff' : '#ff6b6b';
        const near = this.sq.z - c.z < 42;
        if (near && c.kind === 'weapon') L.text(p.x, p.y - 22 * L.unit, this.tier >= MAX_WEAPON ? '+DMG' : WEAPONS[this.tier + 1].name.toUpperCase(), 14, col, '#2a2000');
        if (near && c.kind === 'squad') L.text(p.x, p.y - 22 * L.unit, '+' + c.amount + ' SOLDIERS', 14, col, '#002040');
        L.text(p.x, p.y, fmt(Math.ceil(c.hp)), 26, '#fff', '#202030');
      }
      const fb = this.blocks.find((b) => b.alive);
      if (fb) {
        const p = L.project(0, 2.0, fb.z + 0.6);
        if (p.vis) L.text(p.x, p.y, fmt(Math.ceil(fb.hp)), 28, '#fff', '#202030');
      }
    }
    L.drawFloats(dt);
    L.drawCoins(dt);
  }

  render() {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  /** Compile shaders up-front so the first frames of a level don't hitch. */
  warmup() {
    try { this.renderer.compile(this.scene, this.camera); } catch (e) { console.warn(e); }
  }
}
