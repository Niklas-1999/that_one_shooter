// Core engine shared by every game mode: renderer + post-processing, the
// squad, weapons and firing, bullet collisions (spatial grid), zombies with
// knockback and ragdoll corpses, gore, explosions, airstrikes, kill combos,
// camera, level flow (intro -> play -> win/fail -> map) and adaptive quality.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { MAX_VISIBLE_SOLDIERS, MAX_SOLDIERS, OVERFLOW_DMG, BULLET_Y, WEAPONS, MAX_WEAPON, ENEMY_TYPES, SKINS, COMBO_STEPS, ITEMS, weaponDps, lin } from './config.js';
import { levelInfo, MODE_INFO } from './regions.js';
import { clamp, damp, rand, easeOutBack, fmt, isTouch } from './utils.js';
import { World } from './world.js';
import { Crowd, buildSoldierGeometry, buildZombieGeometry, globalTime } from './characters.js';
import { Bullets, PointFX, Debris, Rings, Decals, FXWorld } from './fx.js';
import { Labels } from './labels.js';
import { Vehicle } from './vehicle.js';
import { Audio } from './audio.js';
import { Save } from './save.js';
import { DefenseMode } from './modes/defense.js';
import { RunMode } from './modes/run.js';
import { DriveMode } from './modes/drive.js';

const SLOT_C = 0.43;
const QUALITY = {
  low:    { pr: 0.9,  bloom: false, shadows: false, samples: 0, bullets: 70,  fx: 0.5, zombies: 300, corpses: 40 },
  medium: { pr: 1.35, bloom: true,  shadows: true,  samples: 0, bullets: 110, fx: 0.8, zombies: 460, corpses: 110 },
  high:   { pr: 2.0,  bloom: true,  shadows: true,  samples: 4, bullets: 160, fx: 1.0, zombies: 600, corpses: 180 },
};
const ORDER = ['low', 'medium', 'high'];
const MODES = { defense: DefenseMode, boss: DefenseMode, run: RunMode, drive: DriveMode };
/** Extra hit radius for bullets (their visual width), so near-misses still connect. */
const BULLET_PAD = 0.22;

/** Walk-cycle rate for a zombie's actual speed: faster movers take longer, quicker strides. */
const gaitRate = (e) => Math.pow(e.speed / e.T.gait, 0.65);

const BLOOD = [[0.5, 0.03, 0.05], [0.36, 0.02, 0.04], [0.62, 0.08, 0.06]];
const SOLDIER_DEBRIS = [[0.18, 0.45, 1.0], [0.15, 0.22, 0.45], [0.95, 0.76, 0.49]];
const GRID = 2;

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
    this.frame = 0;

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

    const detail = Save.data.settings.quality === 'low' ? 0 : 1;
    this.world = new World(r, this.scene);
    this.soldierCrowd = new Crowd(this.scene, buildSoldierGeometry(detail), { max: MAX_VISIBLE_SOLDIERS + 10, hip: 0.5, shoulder: 0.9, name: 'soldier', roughness: 0.5 });
    this.zombieCrowd = new Crowd(this.scene, buildZombieGeometry(detail), { max: 800, hip: 0.52, shoulder: 1.0, name: 'zombie', zombie: true, eye: 0xfff04a, roughness: 0.6 });
    this.bullets = new Bullets(this.scene, 1600);
    this.bullets.y = BULLET_Y;
    this.fxAdd = new PointFX(this.scene, 3200, true);
    this.fxSmoke = new PointFX(this.scene, 1100, false);
    this.gore = new Debris(this.scene, 900, true);
    this.chunks = new Debris(this.scene, 500, false);
    this.rings = new Rings(this.scene, 14);
    this.decals = new Decals(this.scene, 260);
    this.gore.onSplat = (x, z, c, i) => { if (Math.random() < 0.3) this.decals.add(x, z, 0.3 + Math.random() * 0.35, [c[i * 3], c[i * 3 + 1], c[i * 3 + 2]]); };
    this.world.fx = { add: this.fxAdd, smoke: this.fxSmoke };
    this.flashLight = new THREE.PointLight(0xffaa55, 0, 24, 1.6);
    this.flashLight.position.set(0, -50, 0);
    this.scene.add(this.flashLight);
    this.vehicle = new Vehicle(this.scene);

    this.labels = new Labels(overlay, this.camera);
    this.input = { dragging: false, startX: 0, startTx: 0, left: false, right: false };
    this.bindInput(overlay);

    this.quality = null;
    this.resScale = 1;
    this.fpsAcc = 0; this.fpsFrames = 0; this.lowFpsStrikes = 0;
    this.applySettings();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.visualViewport?.addEventListener('resize', () => this.resize());

    this.mode = null;
    this.info = null;
    this.grid = new Map();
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
    if (this.quality === q && this.composer !== undefined) return;
    this.quality = q;
    this.q = QUALITY[q];
    this.world.setQuality(q, this.q);
    this.renderer.shadowMap.enabled = this.q.shadows;
    this.scene.traverse((o) => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => (m.needsUpdate = true)); } });
    this.buildComposer();
  }

  buildComposer() {
    if (this.composer) { this.composer.renderTarget1.dispose(); this.composer.renderTarget2.dispose(); }
    this.composer = null;
    if (!this.q.bloom) return;
    const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: this.q.samples });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.4, 0.45, 1.05);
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
    this.world.weather.u.uScale.value = scale;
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
      const span = this.sq.maxX - this.sq.minX;
      const dx = (e.clientX - I.startX) / Math.min(this.w, this.h * 0.75);
      this.sq.tx = I.startTx + dx * Math.max(10, span * 1.1);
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
    if (this.state === 'play' && !Save.data.tutorial.move) { Save.data.tutorial.move = true; Save.saveSoon(); this.ui.hint(false); }
  }

  // ------------------------------------------------------------- run state
  resetRun() {
    this.sq = { x: 0, tx: 0, z: 0, speed: 0, R: 0.5, minX: -5, maxX: 5 };
    this.soldiers = [];
    this.extra = 0;
    this.enemies = [];
    this.corpses = [];
    this.gates = [];
    this.crates = [];
    this.fields = [];
    this.blocks = [];
    this.pending = [];
    this.run = { dmg: 0, rate: 0, range: 0, overDmg: 1 };
    this.tier = 0;
    this.fireAcc = 0; this.fireIdx = 0;
    this.kills = 0;
    this.combo = { n: 0, t: 0, best: 0, word: 0 };
    this.levelTime = 0;
    this.stateT = 0;
    this.result = null;
    this.slowmo = 0; this.hitstop = 0; this.timeScale = 1;
    this.bullets.clear(); this.fxAdd.clear(); this.fxSmoke.clear(); this.gore.clear(); this.chunks.clear(); this.decals.clear(); this.labels.clear();
    this.groanT = 2;
  }

  disposeObjects() {
    for (const g of this.gates) g.dispose();
    for (const f of this.fields) f.dispose();
    for (const c of this.crates) c.dispose();
    for (const b of this.blocks) b.dispose();
    if (this.mode) this.mode.dispose();
    this.mode = null;
  }

  /** Build level n and show its title card. */
  startLevel(n) {
    this.disposeObjects();
    this.resetRun();
    const info = levelInfo(n);
    this.info = info;
    this.levelNum = info.n;
    Save.data.last = info.n;
    const ModeClass = MODES[info.mode];
    this.mode = new ModeClass(this, info);
    this.world.setLevel(info, this.mode.layout());
    FXWorld.gravity = info.region.gravity || 1;
    for (const fx of [this.fxAdd, this.fxSmoke]) {
      fx.uniforms.uFogNear.value = this.world.atmos.fogNear;
      fx.uniforms.uFogFar.value = this.world.atmos.fogFar;
      fx.uniforms.uFogColor.value.copy(this.world.atmos.fog);
    }
    this.soldierCrowd.uniforms.uRim.value.copy(this.world.atmos.hemiSky).multiplyScalar(0.6);
    this.zombieCrowd.uniforms.uRim.value.copy(this.world.atmos.hemiSky).multiplyScalar(0.45);
    this.vehicle.setNight(this.world.atmos.night);
    this.mode.setup();
    this.updateWeaponLook();
    this.sq.R = this.squadRadius();
    this.state = 'intro';
    this.stateT = 0;
    this.snapCamera();
    this.ui.showIntro(info);
    this.ui.showHud(info.mode);
    this.ui.setLevelTitle(info);
    this.ui.setWeapon(WEAPONS[this.tier], this.tier);
    this.updateStatsUI();
    this.ui.setKills(0);
    this.ui.setCombo(0);
    Save.data.stats.runs++;
    Save.saveSoon();
    Audio.setMusic('menu', info.region.music);
    Audio.play('level_start', { rev: 0.3 });
    this.warmup();
  }

  beginPlay() {
    this.state = 'play';
    this.stateT = 0;
    this.mode.start();
    Audio.setMusic(this.mode.music || 'run', this.info.region.music);
  }

  retry() { this.ui.hideAll(); this.startLevel(this.levelNum); }

  toMap(opts = {}) {
    this.disposeObjects();
    this.resetRun();
    this.state = 'map';
    this.ui.showMap(opts);
    Audio.setMusic('menu', { root: 45, bpm: 100 });
  }

  togglePause() { if (this.state === 'play' || this.state === 'intro') this.pause(); else if (this.state === 'paused') this.resume(); }
  pause() { if (this.state !== 'play' && this.state !== 'intro') return; this.pausedFrom = this.state; this.state = 'paused'; this.ui.showPause(true); Audio.duck(true); }
  resume() { if (this.state !== 'paused') return; this.state = this.pausedFrom || 'play'; this.ui.showPause(false); Audio.duck(false); }
  quitToMap() { this.ui.showPause(false); Audio.duck(false); this.toMap(); }

  // ------------------------------------------------------------- squad
  total() { return this.soldiers.length + this.extra; }

  squadRadius() { return SLOT_C * Math.sqrt(Math.max(1, this.soldiers.length)) + 0.25; }

  slot(i) {
    if (this.mode?.slot) return this.mode.slot(i, this.soldiers.length);
    const a = i * 2.39996323;
    const r = SLOT_C * Math.sqrt(i + 0.35);
    const half = (this.sq.maxX - this.sq.minX) / 2 + 0.6;
    const squeeze = Math.min(1, (half - 0.45) / Math.max(0.1, this.sq.R));
    return [Math.cos(a) * r * squeeze, Math.sin(a) * r * 0.92];
  }

  addSoldiers(k, fx = true) {
    k = Math.min(Math.floor(k), MAX_SOLDIERS - this.total());
    if (k <= 0) return;
    let shown = 0;
    for (let i = 0; i < k; i++) {
      if (this.soldiers.length < MAX_VISIBLE_SOLDIERS) {
        const [ox, oz] = this.slot(this.soldiers.length);
        this.soldiers.push({ ox: ox * 0.3, oz: oz * 0.3, phase: Math.random() * 6.28, spawn: 0, delay: fx ? Math.min(0.6, shown * 0.03) : 0, recoil: 0 });
        shown++;
      } else this.extra++;
    }
    if (fx) {
      const n = Math.min(8, Math.ceil(k / 2));
      for (let i = 0; i < n; i++) Audio.play('soldier_add', { vol: 0.5, rate: 1 + i * 0.07, jitter: 0.02, delay: i * 0.045 });
    }
    Save.data.stats.maxSquad = Math.max(Save.data.stats.maxSquad, this.total());
    this.updateStatsUI();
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
    this.updateStatsUI();
    if (silent) return;
    const fx = this.q.fx;
    for (let i = 0; i < 6 * fx; i++) this.chunks.emit(x, 0.6, z, rand(-3, 3), rand(3, 7), rand(-2, 3), rand(0.1, 0.18), SOLDIER_DEBRIS[i % 3], 1.2);
    for (let i = 0; i < 6 * fx; i++) this.gore.emit(x, 0.7, z, rand(-2.5, 2.5), rand(2, 5), rand(-2, 2), rand(0.1, 0.2), BLOOD[i % 3], 1.6);
    Audio.play('soldier_die', { vol: 0.55, pan: x / 8 });
    this.addTrauma(0.12);
    this.haptic(12);
  }

  removeSoldiers(k) {
    k = Math.floor(k);
    const fromExtra = Math.min(this.extra, k);
    this.extra -= fromExtra; k -= fromExtra;
    for (let i = 0; i < k && this.soldiers.length; i++) this.killSoldierAt(this.soldiers.length - 1, i > 10);
    this.updateStatsUI();
  }

  setTotal(n) {
    n = Math.min(MAX_SOLDIERS, Math.max(0, Math.round(n)));
    const t = this.total();
    if (n > t) this.addSoldiers(n - t);
    else if (n < t) this.removeSoldiers(t - n);
  }

  /** DPS of the whole squad right now (used for scaling specials). */
  power() {
    const shooters = this.mode?.shooterCount ? this.mode.shooterCount() : this.total();
    return Math.max(1, shooters) * weaponDps(this.tier) * this.dmgMul() * this.rateMul();
  }
  dmgMul() { return Math.max(0.3, 1 + this.run.dmg) * this.run.overDmg; }
  rateMul() { return Math.max(0.3, 1 + this.run.rate); }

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
    const [cx, cz] = this.mode?.focus ? this.mode.focus() : [this.sq.x, this.sq.z];
    this.rings.spawn(cx, 0.1, cz, 0.5, 6, 0.6, [1, 0.8, 0.3], 3);
    for (let i = 0; i < 40 * this.q.fx; i++) this.fxAdd.emit(cx + rand(-2, 2), rand(0.2, 2), cz + rand(-2, 2), 0, rand(2, 6), 0, 0.7, 0.4, 0.05, [4, 3, 1, 1], [2, 0.8, 0.2, 0], -1, 1);
  }

  updateWeaponLook() {
    const w = WEAPONS[this.tier];
    const U = this.soldierCrowd.uniforms;
    U.uGunColor.value.setRGB(...w.gun);
    U.uGunGlow.value = w.glow;
    U.uGunLen.value = w.gunLen;
  }

  updateStatsUI() {
    this.ui.setStats({ dmg: this.dmgMul(), rate: this.rateMul(), squad: this.mode?.squadLabel ? this.mode.squadLabel() : this.total() });
  }

  /** Apply an upgrade item (from crates, lane drops, pickups). */
  applyItem(kind, o = {}, at = null) {
    const [fx, fz] = at || (this.mode?.focus ? this.mode.focus() : [this.sq.x, this.sq.z]);
    const float = (str, fill, size = 44) => this.labels.float(fx, 2.8, fz - 1, str, { size, fill });
    switch (kind) {
      case 'squad': {
        const room = MAX_SOLDIERS - this.total();
        if (room < o.amount) { const over = o.amount - Math.max(0, room); this.run.dmg += over * OVERFLOW_DMG; float('+' + Math.round(over * OVERFLOW_DMG * 100) + '% DMG', '#ff9b6b'); }
        if (room > 0) { this.addSoldiers(Math.min(room, o.amount)); float('+' + Math.min(room, o.amount), '#8fe4ff', 52); }
        break;
      }
      case 'weapon': this.upgradeWeapon(1); break;
      case 'rate': this.run.rate += o.value / 100; float('+' + o.value + '% RATE', '#ffe066'); Audio.play('upgrade', { vol: 0.8, rev: 0.3 }); break;
      case 'dmg': this.run.dmg += o.value / 100; float('+' + o.value + '% DMG', '#ff9b6b'); Audio.play('upgrade', { vol: 0.8, rate: 0.9, rev: 0.3 }); break;
      case 'repair': this.mode?.repair?.(o.value); break;
      case 'turret': this.mode?.addTurret?.(); break;
      case 'airstrike': this.mode?.airstrike ? this.mode.airstrike() : this.airstrike(-4, 4, fz - 70, fz - 12); break;
    }
    this.updateStatsUI();
    this.rings.spawn(fx, 0.1, fz, 0.5, 5, 0.5, [0.4, 0.9, 1], 3);
  }

  // ------------------------------------------------------------- enemies
  spawnEnemy(type, x, z, hp, o = {}) {
    const T = ENEMY_TYPES[type];
    const reg = this.info?.region;
    const st = reg?.skinTint || [1, 1, 1];
    let skin = SKINS[Math.floor(Math.random() * SKINS.length)].map((c, i) => c * st[i] * rand(0.92, 1.08));
    const outfits = reg?.outfits || [0x6a6a6a];
    const oc = new THREE.Color(outfits[Math.floor(Math.random() * outfits.length)]);
    let cloth = [oc.r * rand(0.85, 1.1), oc.g * rand(0.85, 1.1), oc.b * rand(0.85, 1.1)];
    if (type === 'boss') { skin = lin([0.82, 0.42, 0.36]); cloth = lin([0.3, 0.12, 0.14]); }
    if (type === 'brute') { skin = skin.map((c, i) => c * [1.05, 0.85, 1.15][i]); cloth = cloth.map((c) => c * 0.6); }
    if (type === 'exploder') skin = lin([0.86, 0.7, 0.42]);
    const e = {
      type, T, x, x0: x, z, y: 0, hp, maxHp: hp, r: T.r, speed: T.speed * rand(0.88, 1.12) * (o.speedMul || 1), scale: T.scale * rand(0.95, 1.05), sx: T.sx,
      skin, cloth, acc: T.acc || (reg?.id === 'space' && Math.random() < 0.5 ? 1 : 0), bite: T.bite, phase: rand(0, 6.28),
      flash: 0, attack: 0, biteT: 0, kx: 0, kz: 0, stagger: 0, active: !!o.active, contact: false, dead: false,
      spawn: o.spawn ?? 1, dmgAcc: 0, dmgT: 0, stepPh: 0, face: 0, lane: o.lane || 0, wander: rand(0, 6.28),
    };
    if (o.scaleMul) { e.scale *= o.scaleMul; e.r *= o.scaleMul; }
    this.enemies.push(e);
    return e;
  }

  /** Bucket live enemies by z for fast bullet + separation queries. */
  buildGrid() {
    const G = this.grid;
    for (const arr of G.values()) arr.length = 0;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const k = Math.floor(e.z / GRID);
      let a = G.get(k);
      if (!a) { a = []; G.set(k, a); }
      a.push(e);
    }
  }

  updateEnemies(dt) {
    const M = this.mode;
    for (const e of this.enemies) {
      if (e.dead) continue;
      e.flash = Math.max(0, e.flash - dt * 9);
      e.attack = Math.max(0, e.attack - dt * 4);
      e.stagger = Math.max(0, e.stagger - dt);
      if (e.spawn < 1) e.spawn = Math.min(1, e.spawn + dt * 1.6);
      // knockback velocity
      if (e.kx || e.kz) {
        e.x += e.kx * dt; e.z += e.kz * dt;
        const d = Math.exp(-9 * dt); e.kx *= d; e.kz *= d;
        if (Math.abs(e.kx) + Math.abs(e.kz) < 0.02) { e.kx = 0; e.kz = 0; }
      }
      M.moveEnemy(e, dt);
      if (e.dead) continue;
      e.dmgT -= dt;
      if (e.dmgAcc > 0 && e.dmgT <= 0) {
        this.labels.float(e.x + rand(-0.5, 0.5), e.scale * 1.9, e.z, fmt(Math.ceil(e.dmgAcc)), { size: 20, fill: '#ffe066', life: 0.6, rise: 2.5 });
        e.dmgAcc = 0; e.dmgT = 0.18;
      }
      if (e.type === 'boss' && e.active && !e.contact) {
        const ph = (e.phase + this.time * 4.2 * gaitRate(e)) / Math.PI;
        const step = Math.floor(ph);
        if (step !== e.stepPh) { e.stepPh = step; Audio.play('boss_stomp', { vol: 0.7, rev: 0.3 }); this.addTrauma(0.12); }
      }
      if (this.state !== 'play' && this.state !== 'fail') break;
    }
    this.buildGrid();
    this.separate(dt);
    if (this.enemies.length > 60 || this.frame % 30 === 0) this.enemies = this.enemies.filter((e) => !e.dead);
    // ambient groans from the horde
    this.groanT -= dt;
    if (this.groanT <= 0 && this.enemies.length) {
      this.groanT = rand(0.7, 2.2) / Math.min(3, 1 + this.enemies.length / 40);
      const e = this.enemies[Math.floor(Math.random() * this.enemies.length)];
      if (!e.dead && e.type !== 'boss') Audio.play('zombie_groan', { vol: 0.22 + Math.random() * 0.15, pan: e.x / 10, rate: e.type === 'brute' ? 0.7 : e.type === 'runner' ? 1.2 : rand(0.9, 1.1), rev: 0.3 });
    }
  }

  /** Cheap crowd separation so the horde doesn't collapse into one blob. */
  separate(dt) {
    const G = this.grid;
    const k = this.mode.separation ?? 6;
    for (const [key, arr] of G) {
      const next = G.get(key + 1);
      for (let i = 0; i < arr.length; i++) {
        const a = arr[i];
        const test = (b) => {
          const dx = b.x - a.x, dz = b.z - a.z;
          const rr = (a.r + b.r) * 0.85;
          const d2 = dx * dx + dz * dz;
          if (d2 >= rr * rr || d2 < 1e-6) return;
          const d = Math.sqrt(d2);
          const push = (rr - d) / d * k * dt * 0.5;
          const wa = b.T.mass / (a.T.mass + b.T.mass), wb = 1 - wa;
          a.x -= dx * push * wa; a.z -= dz * push * wa * 0.6;
          b.x += dx * push * wb; b.z += dz * push * wb * 0.6;
        };
        for (let j = i + 1; j < arr.length; j++) test(arr[j]);
        if (next) for (const b of next) test(b);
      }
    }
  }

  hitEnemy(e, dmg, x, col, dirx = 0, dirz = -1, silent = false) {
    if (e.dead) return;
    e.hp -= dmg;
    if (e.flash < 0.15) e.flash = e.type === 'boss' ? 0.45 : e.type === 'brute' ? 0.7 : 1;
    const kb = e.type === 'boss' ? 0 : e.type === 'brute' ? 0.25 : 1;
    const imp = Math.min(3.2, 0.6 + dmg / e.maxHp * 5) * kb;
    e.kx += dirx * imp; e.kz += dirz * imp;
    e.stagger = Math.max(e.stagger, 0.12 * kb);
    if (!silent) {
      this.sparks(x, 0.85 * e.scale, e.z + e.r * 0.8, col, 1);
      if (Math.random() < 0.45) this.gore.emit(x, 0.9 * e.scale, e.z + e.r * 0.5, rand(-1.5, 1.5) - dirx * 2, rand(1.5, 3.5), -dirz * rand(1, 3), rand(0.06, 0.11), BLOOD[Math.floor(Math.random() * 3)], 0.9);
      Audio.play('hit_flesh', { vol: 0.16, pan: x / 9, rev: 0.05 });
    }
    if (e.type === 'brute' || e.type === 'boss') e.dmgAcc += dmg;
    if (e.hp <= 0) this.killEnemy(e, { dx: dirx, dz: dirz, power: 2 + Math.min(4, dmg / e.maxHp * 3), up: rand(1.5, 3) });
  }

  /**
   * Kill an enemy: ragdoll corpse, gore, decals, sound, combo.
   * cause: { dx, dz, power, up, spin, bySquad, quiet }
   */
  killEnemy(e, cause = {}) {
    if (e.dead) return;
    e.dead = true;
    const fx = this.q.fx;
    const big = e.type === 'brute' || e.type === 'boss';
    const sc = e.scale;
    // gore burst
    const n = (e.type === 'boss' ? 60 : big ? 26 : 10) * fx;
    for (let i = 0; i < n; i++) {
      const c = i % 4 === 0 ? e.skin.map((v) => v * 0.7) : BLOOD[i % 3];
      this.gore.emit(e.x + rand(-0.3, 0.3) * sc, rand(0.4, 1.3) * sc, e.z + rand(-0.3, 0.3) * sc,
        rand(-3.5, 3.5) * (big ? 1.5 : 1) + (cause.dx || 0) * 3, rand(3, 8) * (big ? 1.3 : 1), rand(-3, 3) + (cause.dz || 0) * 3,
        rand(0.08, 0.2) * Math.sqrt(sc), c, 2.2);
    }
    for (let i = 0; i < 4 * fx * (big ? 3 : 1); i++) {
      this.fxSmoke.emit(e.x, rand(0.4, 1.2) * sc, e.z, rand(-2, 2), rand(0.5, 2.5), rand(-2, 2), rand(0.35, 0.6), 0.5 * sc, 1.4 * sc, [0.45, 0.05, 0.06, 0.8], [0.25, 0.03, 0.04, 0], 3, 2.5);
    }
    this.decals.add(e.x, e.z, 1.0 * sc * rand(0.8, 1.3), BLOOD[Math.floor(Math.random() * 3)]);
    // ragdoll corpse
    {
      const pw = cause.power ?? 2.5;
      const c = {
        x: e.x, y: 0, z: e.z, vx: (cause.dx || 0) * pw + rand(-0.6, 0.6), vy: cause.up ?? rand(1.5, 3), vz: (cause.dz ?? -1) * pw + rand(-0.4, 0.4),
        rotY: e.face, tilt: 0, tiltZ: 0, wt: -(3 + Math.random() * 3) * (cause.spin ? rand(1.5, 3) : 1), wtz: (cause.spin ? rand(-8, 8) : rand(-1.5, 1.5)),
        scale: e.scale, sx: e.sx, skin: e.skin, cloth: e.cloth, acc: e.acc, flash: 1, t: 0, rest: 0, phase: e.phase, big, landed: false,
      };
      if (e.type === 'boss') { c.vx *= 0.1; c.vz *= 0.1; c.vy = 2; c.wt = -1.2; c.wtz = 0; }
      this.corpses.push(c);
      const budget = this.q.corpses;
      if (this.corpses.length > budget) for (let i = 0; i < this.corpses.length - budget; i++) this.corpses[i].rest = Math.max(this.corpses[i].rest, 3);
    }
    if (!cause.bySquad) {
      this.kills++;
      Save.data.stats.kills++;
      this.ui.setKills(this.kills);
      this.bumpCombo();
    }
    if (e.type === 'exploder') {
      this.pending.push({ t: 0.05, fn: () => this.explode(e.x, e.z, 3.4, Math.max(8, this.power() * 0.8), { hurtSquad: false, quiet: false, kind: 'goo' }) });
    }
    if (e.type === 'boss') this.mode.onBossKilled?.(e);
    else if (big) {
      Audio.play('brute_die', { vol: 0.85, pan: e.x / 9, rev: 0.3 });
      this.addTrauma(0.35); this.hitstop = 0.05;
      this.rings.spawn(e.x, 0.1, e.z, 0.5, 4, 0.45, [0.8, 0.15, 0.15], 2.5);
    } else if (!cause.quiet) {
      Audio.play('splat', { vol: 0.5, pan: e.x / 9, rev: 0.12 });
      Audio.play('enemy_die', { vol: 0.32, pan: e.x / 9, rev: 0.1 });
    }
    this.mode.onEnemyKilled?.(e, cause);
  }

  updateCorpses(dt) {
    const g = 22 * FXWorld.gravity;
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      const c = this.corpses[i];
      c.t += dt;
      c.flash = Math.max(0, c.flash - dt * 5);
      if (!c.landed || c.y > 0) {
        c.vy -= g * dt;
        c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
        c.tilt += c.wt * dt; c.tiltZ += c.wtz * dt;
        if (c.y <= 0 && c.vy < 0) {
          c.y = 0;
          if (c.vy < -6 && !c.big) {
            c.vy *= -0.28; c.vx *= 0.5; c.vz *= 0.5; c.wt *= 0.4; c.wtz *= 0.4;
            this.decals.add(c.x, c.z, 0.7 * c.scale, BLOOD[0]);
            if (Math.random() < 0.5) Audio.play('splat', { vol: 0.2, pan: c.x / 9, rate: 0.8 });
          } else { c.landed = true; c.vy = 0; }
        }
      } else {
        // slide to a stop and settle flat on the back / front
        const f = Math.exp(-7 * dt);
        c.vx *= f; c.vz *= f;
        c.x += c.vx * dt; c.z += c.vz * dt;
        const tgt = Math.round((c.tilt + Math.PI / 2) / Math.PI) * Math.PI - Math.PI / 2;
        c.tilt = damp(c.tilt, tgt, 6, dt);
        c.tiltZ = damp(c.tiltZ, Math.round(c.tiltZ / Math.PI) * Math.PI, 5, dt);
        c.rest += dt;
        if (c.rest > 3.2) c.y -= dt * 0.35 * (c.big ? 0.5 : 1);
        if (c.y < -0.7 * c.scale) this.corpses.splice(i, 1);
      }
    }
  }

  bumpCombo() {
    const C = this.combo;
    C.n++;
    C.t = 1.6;
    if (C.n > C.best) C.best = C.n;
    this.ui.setCombo(C.n);
    const next = COMBO_STEPS[C.word];
    if (next && C.n >= next) {
      // milestone: just a chime, no banner (the corner counter shows the streak)
      C.word++;
      Audio.play('combo', { vol: 0.75, rate: 1 + C.word * 0.06, jitter: 0, rev: 0.35 });
      this.haptic(20);
    }
  }

  updateCombo(dt) {
    const C = this.combo;
    if (C.n <= 0) return;
    C.t -= dt;
    if (C.t <= 0) {
      C.n = 0; C.word = 0;
      this.ui.setCombo(0);
      Save.data.stats.bestCombo = Math.max(Save.data.stats.bestCombo, C.best);
    }
  }

  // ------------------------------------------------------------- firing & collisions
  fire(dt) {
    const M = this.mode;
    const n = M.shooterCount ? M.shooterCount() : this.soldiers.length;
    if (!n || M.canFire?.() === false) return;
    const w = WEAPONS[this.tier];
    const rate = w.rate * this.rateMul();
    const totalShooters = M.shooterCount ? n : this.total();
    const shots = totalShooters * rate;
    const budget = this.q.bullets / w.pellets;
    const vis = Math.min(shots, budget);
    const dmgMul = shots / vis;
    this.fireAcc = Math.min(this.fireAcc + vis * dt, 10);
    const dmg = w.dmg * this.dmgMul() * dmgMul;
    const range = (M.range || 31) * Math.max(0.5, 1 + this.run.range);
    const life = range / w.speed;
    let shotsThisFrame = 0;
    while (this.fireAcc >= 1) {
      this.fireAcc -= 1;
      const i = this.fireIdx++ % n;
      // soldiers always fire straight ahead: positioning is the aiming
      let gx, gz, aim = 0;
      if (M.gunPos) { const g = M.gunPos(i); gx = g[0]; gz = g[1]; aim = g[2] || 0; }
      else {
        const s = this.soldiers[i];
        if (s.spawn < 0.5) continue;
        gx = this.sq.x + s.ox + 0.07; gz = this.sq.z + s.oz - 0.45 - 0.5 * w.gunLen;
        s.recoil = 1;
      }
      for (let p = 0; p < w.pellets; p++) {
        let a = aim + (Math.random() - 0.5) * 2 * w.spread;
        if (w.pellets > 1) a = aim + (p / (w.pellets - 1) - 0.5) * w.spread * 2 + (Math.random() - 0.5) * w.spread * 0.4;
        this.bullets.spawn(gx, gz, Math.sin(a) * w.speed, -Math.cos(a) * w.speed, dmg, life * rand(0.95, 1.05), w.pierce, w);
      }
      const c = w.color;
      this.fxAdd.emit(gx, this.bullets.y + 0.02, gz - 0.1, 0, 0, -3, 0.06, w.glow ? 1.3 : 0.9, 0.3, [c[0] * 1.3, c[1] * 1.3, c[2] * 1.3, 1], [c[0], c[1] * 0.5, c[2] * 0.3, 0]);
      if (shotsThisFrame++ < 3) Audio.play(w.sound, { vol: 0.42 + Math.min(0.25, totalShooters * 0.006), pan: gx / 10, rev: 0.1 });
      M.onShot?.(i);
    }
  }

  collide() {
    const B = this.bullets;
    const G = this.grid;
    const crates = this.crates.filter((c) => c.alive);
    const gates = this.gates.filter((g) => g.alive && !g.passed);
    const fields = this.fields.filter((f) => f.alive && !f.passed);
    const block = this.blocks.find((b) => b.alive);
    const extra = this.mode.extraTargets ? this.mode.extraTargets() : null;
    for (let i = B.n - 1; i >= 0; i--) {
      const x = B.x[i], z = B.z[i], px = B.px[i], pz = B.pz[i];
      const sx = x - px, sz = z - pz;
      const sl2 = sx * sx + sz * sz || 1e-6;
      let best = null, bt = 0, btT = Infinity;
      const k0 = Math.floor(Math.min(z, pz) / GRID) - 1, k1 = Math.floor(Math.max(z, pz) / GRID) + 1;
      for (let k = k0; k <= k1; k++) {
        const arr = G.get(k);
        if (!arr) continue;
        for (let j = 0; j < arr.length; j++) {
          const e = arr[j];
          if (e.dead || e.spawn < 0.3) continue;
          // closest point on the bullet's segment this frame
          let t = ((e.x - px) * sx + (e.z - pz) * sz) / sl2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const dx = px + sx * t - e.x, dz = pz + sz * t - e.z;
          const rr = e.r + BULLET_PAD;
          if (dx * dx + dz * dz > rr * rr) continue;
          if (B.hitMask[i] && B.hitMask[i].includes(e)) continue;
          if (t < btT) { btT = t; best = e; bt = 1; }
        }
      }
      const tz = (oz) => (pz - oz) / (pz - z || 1e-6);
      for (const c of crates) {
        if (c.z - c.r > Math.max(z, pz) || c.z + c.r < Math.min(z, pz) || Math.abs(c.x - x) > c.r) continue;
        const t = tz(c.z + c.r);
        if (t < btT) { btT = t; best = c; bt = 2; }
      }
      for (const g of gates) {
        if (g.z > pz || g.z < z || Math.abs(g.x - x) > g.w / 2) continue;
        const t = tz(g.z);
        if (t < btT) { btT = t; best = g; bt = 3; }
      }
      for (const f of fields) {
        if (f.z > pz || f.z < z) continue;
        const t = tz(f.z);
        if (t < btT) { btT = t; best = f; bt = 4; }
      }
      if (block && block.z + 0.65 <= pz && block.z + 0.65 >= z) {
        const t = tz(block.z + 0.65);
        if (t < btT) { btT = t; best = block; bt = 5; }
      }
      if (extra) for (const o of extra) {
        if (!o.alive || o.z - o.r > Math.max(z, pz) || o.z + o.r < Math.min(z, pz) || Math.abs(o.x - x) > o.r) continue;
        const t = tz(o.z + o.r);
        if (t < btT) { btT = t; best = o; bt = 6; }
      }
      if (!best) continue;
      const dmg = B.dmg[i];
      const col = [B.col[i * 3], B.col[i * 3 + 1], B.col[i * 3 + 2]];
      const inv = 1 / Math.sqrt(sl2);
      if (bt === 1) {
        this.hitEnemy(best, dmg, x, col, sx * inv, sz * inv);
        if (B.pierce[i] > 0) { B.pierce[i]--; (B.hitMask[i] ||= []).push(best); continue; }
      } else if (bt === 2) this.hitCrate(best, dmg, x, col);
      else if (bt === 3) this.hitGate(best, dmg, x, col);
      else if (bt === 4) this.hitField(best, dmg, x, col);
      else if (bt === 5) this.hitBlock(best, dmg, x, col);
      else if (bt === 6) this.mode.hitExtra(best, dmg, x, col);
      B.kill(i);
    }
  }

  sparks(x, y, z, col, n = 2, back = 1) {
    n = Math.max(1, Math.round(n * this.q.fx));
    for (let i = 0; i < n; i++) {
      this.fxAdd.emit(x, y, z, rand(-3, 3), rand(0.5, 4), back * rand(1, 5), rand(0.15, 0.3), 0.28, 0.05, [col[0] * 1.2, col[1] * 1.2, col[2] * 1.2, 1], [col[0], col[1] * 0.4, col[2] * 0.2, 0], 12, 3);
    }
  }

  hitCrate(c, dmg, x, col) {
    this.sparks(x, c.baseY, c.z + c.r, [3, 2.6, 1.6], 2);
    Audio.play('hit_metal', { vol: 0.25, pan: x / 9, rev: 0.1 });
    c.dmgAcc = (c.dmgAcc || 0) + dmg;
    if (c.hit(dmg)) this.breakCrate(c, true);
  }

  breakCrate(c, reward) {
    if (!c.alive) return;
    c.dispose();
    const fx = this.q.fx;
    if (c.kind === 'barrel') { this.explode(c.x, c.z, 4.2, Math.max(30, this.power() * 1.6), { hurtSquad: !reward }); return; }
    const style = { squad: [0.17, 0.35, 0.66], weapon: [0.42, 0.42, 0.18], rate: [0.55, 0.5, 0.1], dmg: [0.55, 0.25, 0.1], repair: [0.17, 0.42, 0.23], turret: [0.25, 0.3, 0.14], airstrike: [0.48, 0.1, 0.1] }[c.kind] || [0.4, 0.4, 0.4];
    for (let i = 0; i < 22 * fx; i++) this.chunks.emit(c.x + rand(-0.8, 0.8), rand(0.3, 1.6), c.z + rand(-0.8, 0.8), rand(-5, 5), rand(4, 10), rand(-4, 3), rand(0.15, 0.4), i % 3 ? style : [0.12, 0.12, 0.12], 2);
    for (let i = 0; i < 30 * fx; i++) this.fxAdd.emit(c.x, 1, c.z, rand(-5, 5), rand(1, 7), rand(-5, 5), rand(0.3, 0.6), 0.45, 0.05, [4, 3, 1.4, 1], [1.5, 0.6, 0.1, 0], 8, 2);
    this.rings.spawn(c.x, 0.1, c.z, 0.4, 3.5, 0.45, [1, 0.8, 0.3], 2.5);
    Audio.play('crate_break', { vol: 0.8, pan: c.x / 9, rev: 0.25 });
    this.addTrauma(0.2);
    if (!reward) return;
    if (this.mode.dropItem) this.mode.dropItem(c);     // the mode delivers it (e.g. on a conveyor)
    else this.applyItem(c.kind, { amount: c.amount, value: c.value });
    this.mode.onCrateBroken?.(c);
  }

  /** Radial blast: damages zombies, flings corpses, chains barrels. */
  explode(x, z, radius, dmg, o = {}) {
    const fx = this.q.fx;
    const goo = o.kind === 'goo';
    for (let i = 0; i < 46 * fx; i++) {
      const a = rand(0, 6.28), sp = rand(2, 9);
      if (goo) this.gore.emit(x, rand(0.3, 1.2), z, Math.cos(a) * sp, rand(3, 9), Math.sin(a) * sp, rand(0.08, 0.2), [0.75, 0.55, 0.15], 1.6);
      else this.fxAdd.emit(x, rand(0.3, 1.2), z, Math.cos(a) * sp, rand(1, 7), Math.sin(a) * sp, rand(0.35, 0.7), rand(1.1, 1.8), 2.6, [4, 2.2, 0.7, 1], [1.2, 0.25, 0.08, 0], -1.5, 3);
    }
    for (let i = 0; i < 16 * fx; i++) this.fxSmoke.emit(x + rand(-1, 1), rand(0.5, 1.5), z + rand(-1, 1), rand(-1.5, 1.5), rand(1.5, 4), rand(-1.5, 1.5), rand(1, 1.6), 1.6, 4.2, goo ? [0.55, 0.45, 0.15, 0.6] : [0.25, 0.22, 0.22, 0.75], [0.15, 0.15, 0.16, 0], -0.6, 1.4);
    for (let i = 0; i < 12 * fx; i++) this.chunks.emit(x, 0.8, z, rand(-7, 7), rand(5, 12), rand(-7, 7), rand(0.12, 0.3), i % 2 ? [0.85, 0.14, 0.18] : [0.2, 0.2, 0.2], 1.8);
    this.rings.spawn(x, 0.12, z, 0.5, radius * 1.5, 0.55, goo ? [0.9, 0.7, 0.2] : [1, 0.55, 0.2], 3.5);
    this.decals.add(x, z, radius * 0.9, goo ? [0.4, 0.35, 0.1] : [0.05, 0.05, 0.06]);
    this.flashLight.position.set(x, 2.5, z); this.flashLight.intensity = goo ? 25 : 70;
    if (!o.quiet) Audio.play(goo ? 'splat_big' : 'explosion', { vol: 0.9, pan: x / 10, rev: 0.45 });
    this.addTrauma(goo ? 0.3 : 0.6);
    this.haptic(30);
    for (const e of this.enemies) {
      if (e.dead) continue;
      const dx = e.x - x, dz = e.z - z;
      const d = Math.hypot(dx, dz);
      if (d < radius + e.r) {
        const k = 1 - 0.5 * d / (radius + e.r);
        const before = e.hp;
        e.hp -= dmg * k;
        e.flash = 1;
        if (e.hp <= 0 && before > 0) {
          const inv = 1 / Math.max(0.3, d);
          this.killEnemy(e, { dx: dx * inv, dz: dz * inv, power: rand(5, 11) * k, up: rand(7, 13) * k, spin: true, quiet: Math.random() < 0.7 });
        } else if (e.type !== 'boss') { e.kx += dx / Math.max(0.3, d) * 6 * k; e.kz += dz / Math.max(0.3, d) * 6 * k; if (e.type === 'brute' || e.type === 'boss') e.dmgAcc += dmg * k; }
      }
    }
    for (const c of this.crates) {
      if (c.alive && c.kind === 'barrel' && Math.hypot(c.x - x, c.z - z) < radius) {
        c.hp = 0;
        this.pending.push({ t: 0.12, fn: () => this.breakCrate(c, true) });
      }
    }
    this.mode.onExplosion?.(x, z, radius, dmg, o);
    if (o.hurtSquad) {
      let killed = 0;
      for (let i = this.soldiers.length - 1; i >= 0 && killed < 6; i--) {
        const [sx, sz] = this.soldierPos(this.soldiers[i]);
        if (Math.hypot(sx - x, sz - z) < radius * 0.7) { this.killSoldierAt(i); killed++; }
      }
    }
  }

  /** A jet sweeps over and carpet-bombs a strip of the road. */
  airstrike(xMin, xMax, zFrom, zTo, dmg = null) {
    const power = dmg ?? Math.max(40, this.power() * 2.5);
    Audio.play('airstrike', { vol: 0.9, rev: 0.4 });
    this.ui.toast('AIRSTRIKE!', null, '#ff6b6b');
    const n = 9;
    for (let i = 0; i < n; i++) {
      const t = 0.9 + i * 0.13;
      const z = zFrom + (zTo - zFrom) * (i / (n - 1));
      this.pending.push({ t, fn: () => this.explode(rand(xMin, xMax), z + rand(-2, 2), 4.6, power, { quiet: i % 2 === 1 }) });
    }
  }

  hitGate(g, dmg, x, col) {
    const res = g.hit(dmg);
    const good = g.good;
    this.fxAdd.emit(x, this.bullets.y, g.z + 0.05, rand(-1, 1), rand(-1, 1), 2, 0.15, 0.5, 0.1, good ? [1, 2.5, 4, 1] : [4, 1, 1, 1], [0, 0, 0, 0]);
    const semis = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
    if (res === 'flip') {
      Audio.play('gate_flip', { vol: 0.65, pan: g.x / 9, rev: 0.35 });
      this.labels.float(g.x, 3.3, g.z, 'NICE!', { size: 30, fill: '#9ff0ff' });
      this.rings.spawn(g.x, 0.1, g.z, 0.4, 3, 0.4, [0.4, 0.8, 1], 2.5);
    } else if (res === 'step') {
      const semi = semis[Math.min(semis.length - 1, g.steps % semis.length)];
      Audio.play('gate_step', { vol: 0.32, rate: Math.pow(2, semi / 12) * 0.75, jitter: 0, pan: g.x / 9, rev: 0.2 });
    } else Audio.play('gate_hit', { vol: 0.16, rate: good ? 1 : 0.84, pan: g.x / 9, rev: 0.15 });
  }

  hitField(f, dmg, x, col) {
    const res = f.hit(dmg);
    this.fxAdd.emit(x, this.bullets.y, f.z + 0.05, rand(-1, 1), rand(-1, 1), 2, 0.15, 0.5, 0.1, [4, 3, 1, 1], [0, 0, 0, 0]);
    if (res === 'milestone') {
      Audio.play('field_level', { vol: 0.6, rev: 0.4 });
      this.labels.float(0, 4.2, f.z, 'GUN +' + f.weaponBonus + '!', { size: 34, fill: '#ffe66b' });
      this.rings.spawn(0, 0.1, f.z, 0.5, 7, 0.5, [1, 0.8, 0.3], 3);
    } else if (res === 'step') Audio.play('field_hit', { vol: 0.28, rate: 0.7 + (f.value - 1) * 0.18, jitter: 0, rev: 0.2 });
  }

  hitBlock(b, dmg, x, col) {
    this.sparks(x, 0.9, b.z + 0.7, col, 2);
    if (b.hit(dmg)) {
      b.dispose();
      this.mode.onBlockBroken?.(b);
    }
  }

  // ------------------------------------------------------------- end of level
  win(extra = {}) {
    if (this.state !== 'play') return;
    this.state = 'win';
    this.stateT = 0;
    this.bullets.clear();
    const stars = Math.max(1, Math.min(3, this.mode.stars()));
    const rec = { kills: this.kills, combo: this.combo.best, time: Math.round(this.levelTime) };
    const res = Save.completeLevel(this.levelNum, stars, rec);
    Save.data.stats.wins++;
    Save.data.stats.bestCombo = Math.max(Save.data.stats.bestCombo, this.combo.best);
    Save.save();
    this.result = { win: true, level: this.levelNum, stars, kills: this.kills, combo: this.combo.best, time: this.levelTime, unlocked: res.unlockedNext, mode: this.info.mode, ...this.mode.resultRows(), ...extra };
    Audio.play('level_win', { vol: 0.9, rev: 0.4 });
    Audio.setMusic('menu', this.info.region.music);
    const [cx, cz] = this.mode.focus ? this.mode.focus() : [this.sq.x, this.sq.z];
    for (let i = 0; i < 80 * this.q.fx; i++) this.fxAdd.emit(cx + rand(-4, 4), rand(2, 5), cz + rand(-6, 2), rand(-3, 3), rand(2, 8), rand(-3, 3), rand(1, 2), 0.4, 0.2, [rand(1, 4), rand(1, 4), rand(1, 4), 1], [1, 1, 1, 0], 6, 1);
    this.ui.hideHud();
    setTimeout(() => { if (this.state === 'win') this.ui.showWin(this.result); }, 1400);
  }

  fail(reason = 'OVERRUN!') {
    if (this.state !== 'play') return;
    this.state = 'fail';
    this.stateT = 0;
    this.slowmo = 0.8;
    this.ui.bossBar(null);
    Save.data.stats.fails++;
    Save.save();
    this.result = { win: false, level: this.levelNum, reason, progress: this.mode.progress(), kills: this.kills, combo: this.combo.best, mode: this.info.mode };
    Audio.play('level_fail', { vol: 0.9, rev: 0.4 });
    Audio.setMusic('menu', this.info.region.music);
    this.haptic(120);
    this.ui.hideHud();
    setTimeout(() => { if (this.state === 'fail') this.ui.showFail(this.result); }, 1500);
  }

  // ------------------------------------------------------------- effects helpers
  addTrauma(a) { if (Save.data.settings.shake) this.trauma = Math.min(1, this.trauma + a); }
  haptic(ms) { if (Save.data.settings.haptics && navigator.vibrate) try { navigator.vibrate(ms); } catch {} }

  snapCamera() { this.updateCamera(0, true); }

  updateCamera(dt, snap = false) {
    const aspect = this.w / this.h;
    let cam = this.mode ? this.mode.camera(aspect) : { pos: new THREE.Vector3(0, 8, 12), look: new THREE.Vector3(0, 0, -10), fov: 55 };
    if (this.state === 'intro' && this.mode) {
      // swoop from a high establishing shot into the play camera
      const k = easeOutBack(clamp(this.stateT / 1.9, 0, 1)) ;
      const hi = { pos: cam.pos.clone().add(new THREE.Vector3(6, 14, 12)), look: cam.look.clone().add(new THREE.Vector3(0, 0, -20)) };
      cam = { pos: hi.pos.lerp(cam.pos, Math.min(1, k)), look: hi.look.lerp(cam.look, Math.min(1, k)), fov: cam.fov };
    } else if (this.state === 'win' && this.mode) {
      const [cx, cz] = this.mode.focus ? this.mode.focus() : [this.sq.x, this.sq.z];
      const a = this.stateT * 0.35;
      cam = { pos: new THREE.Vector3(cx + Math.sin(a) * 9, 5.5, cz + Math.cos(a) * 9), look: new THREE.Vector3(cx, 1, cz - 1), fov: 55 };
    }
    if (snap || this.state === 'intro') { this.camPos.copy(cam.pos); this.camLook.copy(cam.look); this.camera.fov = cam.fov; }
    else {
      const l = this.state === 'win' ? 2.5 : (this.mode?.camLag ?? 4.5);
      this.camPos.x = damp(this.camPos.x, cam.pos.x, l, dt); this.camPos.y = damp(this.camPos.y, cam.pos.y, l, dt); this.camPos.z = damp(this.camPos.z, cam.pos.z, l * 2, dt);
      this.camLook.x = damp(this.camLook.x, cam.look.x, l, dt); this.camLook.y = damp(this.camLook.y, cam.look.y, l, dt); this.camLook.z = damp(this.camLook.z, cam.look.z, l * 2, dt);
      this.camera.fov = damp(this.camera.fov, cam.fov, 3, dt);
    }
    this.camera.position.copy(this.camPos);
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
    this.frame++;
    if (this.state === 'map' || this.state === 'boot') return;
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
    if (this.state === 'intro' && this.stateT > 2.0) this.beginPlay();

    if (playing) {
      this.levelTime += dt;
      const I = this.input;
      if (I.left) sq.tx -= 13 * dt;
      if (I.right) sq.tx += 13 * dt;
      sq.R = this.squadRadius();
      sq.tx = clamp(sq.tx, sq.minX, sq.maxX);
      sq.x = damp(sq.x, sq.tx, 14, dt);
      this.mode.update(dt);
      if (this.state === 'play') {
        this.fire(dt);
        this.bullets.move(dt);
        this.collide();
      }
      if (this.state === 'play') this.updateEnemies(dt);
      this.updateCombo(dt);
      if (this.state === 'play') this.ui.setProgress(this.mode.progress());
    } else if (this.state === 'fail' || this.state === 'win') {
      this.bullets.move(dt);
      this.mode.update(dt, true);
      if (this.state === 'fail') this.updateEnemies(dt);
    } else if (this.state === 'intro') {
      this.mode.idle?.(dt);
    }

    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      p.t -= dt;
      if (p.t <= 0) { this.pending.splice(i, 1); p.fn(); }
    }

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

    this.updateCorpses(dt);
    this.fxAdd.update(dt); this.fxSmoke.update(dt); this.gore.update(dt); this.chunks.update(dt); this.rings.update(dt);
    this.flashLight.intensity = Math.max(0, this.flashLight.intensity - rawDt * 220);

    this.updateCamera(rawDt);
    const [fx, fz] = this.mode?.focus ? this.mode.focus() : [sq.x, sq.z];
    this.world.update(dt, this.camera, fx, fz);
    this.renderCrowds();
    this.renderLabels(rawDt);
    this.bullets.render();
  }

  renderCrowds() {
    const sq = this.sq;
    const M = this.mode;
    const moving = this.state === 'play' && (M?.squadMoving?.() ?? sq.speed > 0.1);
    const cel = this.state === 'win';
    const C = this.soldierCrowd;
    C.begin();
    if (!M || M.showSquad !== false) {
      for (const s of this.soldiers) {
        const sc = easeOutBack(Math.max(0, s.spawn));
        if (sc <= 0.01) continue;
        const jump = cel ? Math.abs(Math.sin(this.time * 7 + s.phase)) * 0.5 : 0;
        const wob = moving ? Math.sin(this.time * 5 + s.phase) * 0.04 : 0;
        C.push(sq.x + s.ox, jump, sq.z + s.oz, wob + (cel ? Math.sin(this.time * 3 + s.phase) * 0.3 : 0), sc, s.phase, moving ? 11 : 0.6, 0, s.recoil);
      }
    }
    C.end();
    const E = this.zombieCrowd;
    E.begin();
    const budget = this.q.zombies;
    let n = 0;
    for (const e of this.enemies) {
      if (e.dead || n++ > budget) continue;
      const sp = e.spawn < 1 ? easeOutBack(e.spawn) : 1;
      const walking = e.active && !e.contact;
      const anim = walking ? (e.type === 'boss' ? 4.2 : e.type === 'runner' ? 14 : e.type === 'brute' ? 6.5 : 8.5) * gaitRate(e) * (e.stagger > 0 ? 0.3 : 1) : 1.5;
      const lean = e.type === 'runner' && walking ? 0.25 : 0;
      E.push(e.x, e.y, e.z, e.face + Math.sin(this.time * 2 + e.phase) * 0.1, e.scale * sp, e.phase, anim, e.flash, e.attack, e.skin, e.acc, e.cloth, lean - e.flash * 0.18, 0, e.sx);
    }
    for (const c of this.corpses) {
      const lift = Math.abs(Math.sin(c.tilt)) * 0.18 * c.scale;
      E.push(c.x, c.y + lift, c.z, c.rotY, c.scale, c.phase, -1, c.flash, 0, c.skin, c.acc, c.cloth, c.tilt, c.tiltZ, c.sx);
    }
    E.end();
  }

  renderLabels(dt) {
    const L = this.labels;
    L.begin();
    const M = this.mode;
    if (M && (this.state === 'play' || this.state === 'win' || this.state === 'intro')) {
      if (this.soldiers.length && M.showSquad !== false && this.state !== 'intro') {
        const sq = this.sq;
        const p = L.project(sq.x, 1.95 + Math.min(sq.R, 2.5) * 0.25, sq.z - Math.min(sq.R, 3) * 0.2);
        if (p.vis) L.pill(p.x, p.y - 10 * L.unit, fmt(this.total()), 22, '#2a7bff');
      }
      for (const e of this.enemies) {
        if (e.dead || (e.type !== 'brute' && e.type !== 'boss')) continue;
        const p = L.project(e.x, e.scale * 1.8 + 0.3, e.z);
        if (!p.vis) continue;
        L.text(p.x, p.y, fmt(Math.ceil(e.hp)), e.type === 'boss' ? 30 : 22, '#fff', '#5a1030');
        if (e.type === 'brute') L.bar(p.x, p.y + 16 * L.unit, 46, 6, e.hp / e.maxHp, '#ff4d6d');
      }
      const focusZ = M.focus ? M.focus()[1] : this.sq.z;
      for (const c of this.crates) {
        if (!c.alive) continue;
        const p = L.project(c.x, c.kind === 'barrel' ? 1.6 : 2.3, c.z);
        if (!p.vis) continue;
        const near = focusZ - c.z < 48;
        if (near && c.kind !== 'barrel') {
          const cap = M.crateCaption ? M.crateCaption(c) : this.crateCaption(c);
          L.text(p.x, p.y - 22 * L.unit, cap.text, 14, cap.color, '#101830');
        }
        L.text(p.x, p.y, fmt(Math.ceil(c.hp)), 26, '#fff', '#202030');
      }
      M.drawLabels?.(L);
    }
    L.drawFloats(dt);
  }

  crateCaption(c) {
    const it = ITEMS[c.kind];
    let text = it.caption;
    if (c.kind === 'squad') text = '+' + c.amount + ' ' + text;
    else if (c.kind === 'rate' || c.kind === 'dmg') text = '+' + c.value + '% ' + text;
    else if (c.kind === 'repair') text = '+' + c.value + '% ' + text;
    return { text, color: it.color };
  }

  render() {
    if (this.state === 'map' || this.state === 'boot') return;
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  /** Compile shaders up-front so the first frames of a level don't hitch. */
  warmup() {
    try { this.renderer.compile(this.scene, this.camera); } catch (e) { console.warn(e); }
  }
}

export { MODE_INFO };
