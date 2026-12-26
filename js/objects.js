// Shootable world objects: number gates, the power (multiplier) field,
// weapon / supply crates, explosive barrels and the bonus multiplier wall.

import * as THREE from 'three';
import { ROAD_HALF } from './config.js';

const FONT = '"Lilita One", "Arial Black", system-ui, sans-serif';
const FIELD_MAX = 3;

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

function outlined(g, str, x, y, size, fill = '#fff', stroke = 'rgba(10,20,60,0.85)') {
  g.font = `${size}px ${FONT}`;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.lineWidth = size * 0.16;
  g.strokeStyle = stroke; g.strokeText(str, x, y);
  g.fillStyle = fill; g.fillText(str, x, y);
}

// ------------------------------------------------------------------ icons
export function drawIcon(g, kind, x, y, s, color = '#fff') {
  g.save();
  g.translate(x, y); g.scale(s / 100, s / 100);
  g.fillStyle = color; g.strokeStyle = color; g.lineWidth = 9; g.lineCap = 'round'; g.lineJoin = 'round';
  if (kind === 'add' || kind === 'mul') {
    // little soldier
    g.beginPath(); g.arc(0, -28, 17, 0, 7); g.fill();
    roundRect(g, -24, -8, 48, 44, 14); g.fill();
  } else if (kind === 'dmg') {
    // bullet
    g.beginPath(); g.moveTo(-12, 40); g.lineTo(-12, -10); g.quadraticCurveTo(0, -46, 12, -10); g.lineTo(12, 40); g.closePath(); g.fill();
  } else if (kind === 'rate') {
    // lightning
    g.beginPath(); g.moveTo(10, -46); g.lineTo(-24, 6); g.lineTo(0, 6); g.lineTo(-10, 46); g.lineTo(26, -8); g.lineTo(2, -8); g.closePath(); g.fill();
  } else if (kind === 'range') {
    // crosshair
    g.beginPath(); g.arc(0, 0, 30, 0, 7); g.stroke();
    g.beginPath(); g.moveTo(0, -46); g.lineTo(0, -16); g.moveTo(0, 46); g.lineTo(0, 16); g.moveTo(-46, 0); g.lineTo(-16, 0); g.moveTo(46, 0); g.lineTo(16, 0); g.stroke();
  } else if (kind === 'gun') {
    roundRect(g, -46, -14, 78, 22, 6); g.fill();
    g.fillRect(28, -10, 22, 10);
    g.beginPath(); g.moveTo(-30, 4); g.lineTo(-14, 4); g.lineTo(-20, 38); g.lineTo(-36, 38); g.closePath(); g.fill();
    g.fillRect(-8, 4, 12, 22);
  }
  g.restore();
}

export const GATE_LABEL = { add: 'SOLDIERS', mul: 'SOLDIERS', dmg: 'DAMAGE', rate: 'FIRE RATE', range: 'RANGE' };

function gateText(kind, v) {
  if (kind === 'add') return (v >= 0 ? '+' : '') + v;
  if (kind === 'mul') return (v >= 1 ? 'x' : '÷') + (v >= 1 ? v.toFixed(1).replace('.0', '') : (1 / v).toFixed(1).replace('.0', ''));
  return (v >= 0 ? '+' : '') + v + '%';
}

export function gateIsGood(kind, v) { return kind === 'mul' ? v >= 1 : v >= 0; }

// ------------------------------------------------------------------ Gate
export class Gate {
  constructor(scene, o) {
    this.scene = scene;
    this.kind = o.kind;
    this.value = o.value;
    this.x = o.x; this.z = o.z; this.w = o.w;
    this.baseCost = o.cost;
    this.max = o.max ?? Infinity;
    this.steps = 0;
    this.progress = 0;
    this.alive = true;
    this.passed = false;
    this.flash = 0;
    this.punch = 0;
    this.dirty = true;
    this.lastDraw = -1;
    this.pair = null;
    this.fade = 1;

    this.cv = document.createElement('canvas');
    this.cv.width = 320; this.cv.height = 230;
    this.tex = new THREE.CanvasTexture(this.cv);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.group = new THREE.Group();
    this.group.position.set(this.x, 0, this.z);
    const pw = this.w - 0.34, ph = 2.65;
    this.panelMat = new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    this.panel = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), this.panelMat);
    this.panel.position.y = 1.62;
    this.panel.renderOrder = 5;
    this.postMat = new THREE.MeshStandardMaterial({ color: 0xf4f6fb, roughness: 0.25, metalness: 0.3 });
    this.glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const postGeo = new THREE.BoxGeometry(0.26, 3.2, 0.32);
    const stripGeo = new THREE.BoxGeometry(0.08, 2.7, 0.34);
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(postGeo, this.postMat);
      post.position.set(s * (this.w / 2 - 0.13), 1.6, 0);
      post.castShadow = true;
      const strip = new THREE.Mesh(stripGeo, this.glowMat);
      strip.position.set(s * (this.w / 2 - 0.13) - s * 0.06, 1.6, 0);
      this.group.add(post, strip);
    }
    const base = new THREE.Mesh(new THREE.BoxGeometry(this.w - 0.1, 0.05, 0.28), this.glowMat);
    base.position.y = 0.03;
    this.group.add(this.panel, base);
    scene.add(this.group);
    this.updateColors();
  }

  get good() { return gateIsGood(this.kind, this.value); }
  // geometric cost: big squads still charge gates, but with diminishing returns
  stepCost() { return this.kind === 'mul' ? this.baseCost * 5 * Math.pow(1.25, this.steps) : this.baseCost * Math.pow(this.kind === 'add' ? 1.15 : 1.12, this.steps); }

  /** Returns 'step' | 'flip' | null */
  hit(dmg) {
    this.progress += dmg;
    this.flash = Math.min(1, this.flash + 0.35);
    this.punch = 1;
    let res = null;
    while (this.progress >= this.stepCost()) {
      if (this.value >= this.max - 1e-6) { this.progress = this.stepCost(); break; }
      this.progress -= this.stepCost();
      const was = this.good;
      this.steps++;
      if (this.kind === 'add') this.value += 1;
      else if (this.kind === 'mul') this.value = Math.min(3, Math.round((this.value + 0.1) * 10) / 10);
      else this.value += 5;
      res = !was && this.good ? 'flip' : (res || 'step');
      if (this.steps > 400) break;
    }
    this.dirty = true;
    if (res) this.updateColors();
    return res;
  }

  updateColors() {
    const good = this.good;
    this.glowMat.color.setRGB(...(good ? [0.4, 1.6, 4.0] : [4.0, 0.5, 0.6]));
  }

  draw() {
    const g = this.cv.getContext('2d');
    const W = this.cv.width, H = this.cv.height;
    g.clearRect(0, 0, W, H);
    const good = this.good;
    const gr = g.createLinearGradient(0, 0, 0, H);
    if (good) { gr.addColorStop(0, 'rgba(90,200,255,0.82)'); gr.addColorStop(1, 'rgba(25,100,235,0.78)'); }
    else { gr.addColorStop(0, 'rgba(255,110,110,0.82)'); gr.addColorStop(1, 'rgba(210,30,60,0.78)'); }
    roundRect(g, 6, 6, W - 12, H - 12, 22);
    g.fillStyle = gr; g.fill();
    g.lineWidth = 7; g.strokeStyle = 'rgba(255,255,255,0.92)'; g.stroke();
    // sheen
    const sh = g.createLinearGradient(0, 0, W, H);
    sh.addColorStop(0, 'rgba(255,255,255,0.28)'); sh.addColorStop(0.45, 'rgba(255,255,255,0.0)');
    g.fillStyle = sh; roundRect(g, 10, 10, W - 20, H * 0.45, 18); g.fill();
    // caption + icon
    drawIcon(g, this.kind, 58, 50, 46, 'rgba(255,255,255,0.95)');
    outlined(g, GATE_LABEL[this.kind], W / 2 + 22, 50, 32);
    outlined(g, gateText(this.kind, this.value), W / 2, 132, 92);
    // progress to next step
    const maxed = this.value >= this.max - 1e-6;
    const k = maxed ? 1 : Math.min(1, this.progress / this.stepCost());
    roundRect(g, 40, H - 40, W - 80, 16, 8); g.fillStyle = 'rgba(0,0,30,0.35)'; g.fill();
    if (k > 0.02) { roundRect(g, 40, H - 40, (W - 80) * k, 16, 8); g.fillStyle = maxed ? '#ffe066' : '#fff'; g.fill(); }
    if (maxed) outlined(g, 'MAX', W / 2, H - 32, 22, '#ffe066');
    this.tex.needsUpdate = true;
  }

  update(dt, time) {
    this.flash = Math.max(0, this.flash - dt * 4);
    this.punch = Math.max(0, this.punch - dt * 7);
    if (this.dirty && time - this.lastDraw > 0.07) { this.draw(); this.dirty = false; this.lastDraw = time; }
    const f = 1 + this.flash * 0.6;
    this.panelMat.color.setRGB(f, f, f);
    const s = 1 + this.punch * 0.035;
    this.panel.scale.set(s, s, 1);
    if (!this.alive) {
      this.fade -= dt * 3;
      this.group.scale.setScalar(Math.max(0.001, this.fade));
      this.panelMat.opacity = Math.max(0, this.fade);
      if (this.fade <= 0) this.dispose();
    }
  }

  dispose() {
    if (!this.group.parent) return;
    this.scene.remove(this.group);
    this.panel.geometry.dispose(); this.panelMat.dispose(); this.tex.dispose(); this.postMat.dispose(); this.glowMat.dispose();
  }
}

// ------------------------------------------------------------------ Power field
export class Field {
  constructor(scene, o) {
    this.scene = scene;
    this.x = 0; this.z = o.z; this.w = ROAD_HALF * 2 + 0.4;
    this.value = 1.0;
    this.cost = o.cost;
    this.steps = 0;
    this.progress = 0;
    this.alive = true; this.passed = false;
    this.flash = 0; this.dirty = true; this.lastDraw = -1; this.fade = 1;
    this.cv = document.createElement('canvas'); this.cv.width = 512; this.cv.height = 200;
    this.tex = new THREE.CanvasTexture(this.cv); this.tex.colorSpace = THREE.SRGBColorSpace;
    this.group = new THREE.Group(); this.group.position.set(0, 0, this.z);
    this.panelMat = new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    this.panel = new THREE.Mesh(new THREE.PlaneGeometry(this.w - 0.5, 2.9), this.panelMat);
    this.panel.position.y = 1.75; this.panel.renderOrder = 5;
    this.glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2.6, 0.6), toneMapped: false });
    const postMat = new THREE.MeshStandardMaterial({ color: 0x2a2440, roughness: 0.3, metalness: 0.6 });
    this.postMat = postMat;
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.34, 3.7, 0.4), postMat); post.position.set(s * (this.w / 2 - 0.17), 1.85, 0); post.castShadow = true;
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 3.3, 0.42), this.glowMat); strip.position.set(s * (this.w / 2 - 0.17), 1.85, 0);
      this.group.add(post, strip);
    }
    const top = new THREE.Mesh(new THREE.BoxGeometry(this.w, 0.3, 0.42), postMat); top.position.y = 3.65;
    const topGlow = new THREE.Mesh(new THREE.BoxGeometry(this.w - 0.4, 0.08, 0.44), this.glowMat); topGlow.position.y = 3.55;
    const base = new THREE.Mesh(new THREE.BoxGeometry(this.w, 0.05, 0.5), this.glowMat); base.position.y = 0.03;
    this.group.add(this.panel, top, topGlow, base);
    scene.add(this.group);
  }

  stepCost() { return this.cost * Math.pow(1.45, this.steps); }

  get weaponBonus() { return Math.max(0, Math.floor(this.value + 1e-6) - 1); }

  hit(dmg) {
    this.progress += dmg;
    this.flash = Math.min(1, this.flash + 0.3);
    let res = null;
    while (this.progress >= this.stepCost() && this.value < FIELD_MAX) {
      this.progress -= this.stepCost();
      this.steps++;
      const before = this.weaponBonus;
      this.value = Math.round((this.value + 0.1) * 10) / 10;
      res = this.weaponBonus > before ? 'milestone' : (res || 'step');
    }
    this.dirty = true;
    return res;
  }

  draw() {
    const g = this.cv.getContext('2d'), W = 512, H = 200;
    g.clearRect(0, 0, W, H);
    const k = Math.min(1, (this.value - 1) / (FIELD_MAX - 1));
    const gr = g.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, `rgba(${120 + k * 135 | 0},${60 + k * 120 | 0},${255 - k * 200 | 0},0.78)`);
    gr.addColorStop(1, `rgba(${200 + k * 55 | 0},${80 + k * 100 | 0},${200 - k * 170 | 0},0.78)`);
    roundRect(g, 6, 6, W - 12, H - 12, 26); g.fillStyle = gr; g.fill();
    g.lineWidth = 7; g.strokeStyle = 'rgba(255,240,200,0.95)'; g.stroke();
    // scanlines
    g.fillStyle = 'rgba(255,255,255,0.07)';
    for (let y = 14; y < H - 10; y += 8) g.fillRect(12, y, W - 24, 3);
    outlined(g, 'POWER FIELD', W / 2, 34, 30, '#fff3c4');
    outlined(g, 'x' + this.value.toFixed(1), W / 2 - 70, 112, 96, '#ffffff');
    const wb = this.weaponBonus;
    drawIcon(g, 'gun', W / 2 + 120, 100, 70, wb > 0 ? '#ffe66b' : 'rgba(255,255,255,0.45)');
    outlined(g, wb > 0 ? `+${wb} GUN` : 'x2 = GUN UP', W / 2 + 120, 146, 26, wb > 0 ? '#ffe66b' : '#fff');
    // progress to next whole multiplier
    const next = Math.floor(this.value) + 1;
    const frac = this.value >= FIELD_MAX ? 1 : Math.min(1, (this.value - Math.floor(this.value)) + 0.1 * this.progress / this.stepCost());
    roundRect(g, 40, H - 32, W - 80, 14, 7); g.fillStyle = 'rgba(0,0,30,0.4)'; g.fill();
    if (frac > 0.01) { roundRect(g, 40, H - 32, (W - 80) * frac, 14, 7); g.fillStyle = '#ffe66b'; g.fill(); }
    if (this.value < FIELD_MAX) outlined(g, 'x' + next, W - 30, H - 25, 20, '#ffe66b');
    this.tex.needsUpdate = true;
  }

  update(dt, time) {
    this.flash = Math.max(0, this.flash - dt * 4);
    if (this.dirty && time - this.lastDraw > 0.07) { this.draw(); this.dirty = false; this.lastDraw = time; }
    const f = 1 + this.flash * 0.5 + Math.sin(time * 6) * 0.05;
    this.panelMat.color.setRGB(f, f, f);
    const p = 1 + Math.sin(time * 4) * 0.25;
    this.glowMat.color.setRGB(4 * p, 2.6 * p, 0.6 * p);
    if (!this.alive) {
      this.fade -= dt * 3;
      this.group.scale.setScalar(Math.max(0.001, this.fade));
      if (this.fade <= 0) this.dispose();
    }
  }

  dispose() {
    if (!this.group.parent) return;
    this.scene.remove(this.group);
    this.tex.dispose(); this.panelMat.dispose(); this.glowMat.dispose(); this.postMat.dispose();
  }
}

// ------------------------------------------------------------------ Crates / barrels
let crateTextures = null;
function getCrateTextures() {
  if (crateTextures) return crateTextures;
  const make = (base, stripe, icon) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    const g = cv.getContext('2d');
    g.fillStyle = base; g.fillRect(0, 0, 256, 256);
    // metal plates
    for (let i = 0; i < 1600; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.08})`; g.fillRect(Math.random() * 256, Math.random() * 256, 3, 3); }
    // hazard border
    g.save(); g.beginPath(); g.rect(0, 0, 256, 256); g.rect(28, 28, 200, 200); g.clip('evenodd');
    g.fillStyle = '#1b1b1f'; g.fillRect(0, 0, 256, 256);
    g.fillStyle = stripe;
    for (let i = -256; i < 512; i += 40) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 20, 0); g.lineTo(i + 20 - 256, 256); g.lineTo(i - 256, 256); g.fill(); }
    g.restore();
    g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 4; g.strokeRect(30, 30, 196, 196);
    // rivets
    g.fillStyle = 'rgba(255,255,255,0.5)';
    for (const [x, y] of [[44, 44], [212, 44], [44, 212], [212, 212]]) { g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); }
    if (icon === 'gun') drawIcon(g, 'gun', 128, 128, 140, '#fff4c2');
    else drawIcon(g, 'add', 128, 132, 120, '#e6f4ff');
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  };
  const barrel = (() => {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
    const g = cv.getContext('2d');
    g.fillStyle = '#d8232f'; g.fillRect(0, 0, 256, 128);
    g.fillStyle = '#f5f5f5'; g.fillRect(0, 46, 256, 36);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 10, 256, 6); g.fillRect(0, 112, 256, 6);
    for (const x of [40, 168]) {
      g.fillStyle = '#ffcf2e'; g.beginPath(); g.moveTo(x, 50); g.lineTo(x + 24, 80); g.lineTo(x - 24, 80); g.closePath(); g.fill();
      g.fillStyle = '#111'; g.font = 'bold 24px sans-serif'; g.textAlign = 'center'; g.fillText('!', x, 76);
    }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  crateTextures = { weapon: make('#6b6a2e', '#ffc61a', 'gun'), squad: make('#2c5aa8', '#7fd3ff', 'add'), barrel };
  return crateTextures;
}

const crateGeo = new THREE.BoxGeometry(1.7, 1.7, 1.7);
const barrelGeo = new THREE.CylinderGeometry(0.48, 0.48, 1.15, 16);

export class Crate {
  constructor(scene, o) {
    this.scene = scene;
    this.kind = o.kind; // 'weapon' | 'squad' | 'barrel'
    this.x = o.x; this.z = o.z; this.hp = this.maxHp = o.hp; this.amount = o.amount || 0;
    this.alive = true; this.flash = 0; this.shake = 0;
    const T = getCrateTextures();
    if (this.kind === 'barrel') {
      this.r = 0.55;
      this.mat = new THREE.MeshStandardMaterial({ map: T.barrel, roughness: 0.35, metalness: 0.4 });
      this.mesh = new THREE.Mesh(barrelGeo, this.mat);
      this.mesh.position.set(this.x, 0.58, this.z);
      this.baseY = 0.58;
    } else {
      this.r = 1.0;
      this.mat = new THREE.MeshStandardMaterial({ map: T[this.kind], roughness: 0.45, metalness: 0.35 });
      this.mesh = new THREE.Mesh(crateGeo, this.mat);
      this.mesh.position.set(this.x, 0.85, this.z);
      this.baseY = 0.85;
    }
    this.mesh.castShadow = true;
    scene.add(this.mesh);
  }

  hit(dmg) {
    this.hp -= dmg;
    this.flash = 1;
    this.shake = 1;
    return this.hp <= 0;
  }

  update(dt, time) {
    this.flash = Math.max(0, this.flash - dt * 7);
    this.shake = Math.max(0, this.shake - dt * 8);
    this.mat.emissive.setRGB(this.flash * 0.9, this.flash * 0.8, this.flash * 0.6);
    const m = this.mesh;
    m.position.x = this.x + Math.sin(time * 70) * 0.05 * this.shake;
    if (this.kind !== 'barrel') m.rotation.y = Math.sin(time * 1.3 + this.z) * 0.12;
    const s = 1 + this.shake * 0.05;
    m.scale.set(s, s, s);
  }

  dispose() {
    this.alive = false;
    if (this.mesh.parent) this.scene.remove(this.mesh);
    this.mat.dispose();
  }
}

// ------------------------------------------------------------------ Bonus wall block
const blockGeo = new THREE.BoxGeometry(ROAD_HALF * 2 + 0.2, 1.6, 1.3);
export class BonusBlock {
  constructor(scene, o) {
    this.scene = scene;
    this.z = o.z; this.value = o.value; this.hp = this.maxHp = o.hp; this.idx = o.idx;
    this.alive = true; this.flash = 0;
    const hue = (0.58 - o.idx * 0.06 + 1) % 1;
    const col = new THREE.Color().setHSL(hue, 0.75, 0.55);
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96;
    const g = cv.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 96);
    gr.addColorStop(0, '#' + col.clone().offsetHSL(0, 0, 0.12).getHexString());
    gr.addColorStop(1, '#' + col.clone().offsetHSL(0, 0, -0.1).getHexString());
    g.fillStyle = gr; g.fillRect(0, 0, 512, 96);
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(0, 0, 512, 8);
    outlined(g, 'x' + o.value.toFixed(1), 256, 50, 62);
    this.tex = new THREE.CanvasTexture(cv); this.tex.colorSpace = THREE.SRGBColorSpace;
    const side = new THREE.MeshStandardMaterial({ color: col, roughness: 0.35, metalness: 0.1 });
    const front = new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.35, metalness: 0.1 });
    this.mats = [side, side, side, side, front, side];
    this.mesh = new THREE.Mesh(blockGeo, this.mats);
    this.mesh.position.set(0, 0.8, this.z);
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.color = [col.r, col.g, col.b];
    scene.add(this.mesh);
  }

  hit(dmg) { this.hp -= dmg; this.flash = 1; return this.hp <= 0; }

  update(dt) {
    this.flash = Math.max(0, this.flash - dt * 8);
    for (const m of [this.mats[0], this.mats[4]]) m.emissive.setRGB(this.flash * 0.6, this.flash * 0.6, this.flash * 0.6);
    this.mesh.position.y = 0.8 + this.flash * 0.04;
  }

  dispose() {
    this.alive = false;
    if (this.mesh.parent) this.scene.remove(this.mesh);
    this.tex.dispose(); this.mats[0].dispose(); this.mats[4].dispose();
  }
}
