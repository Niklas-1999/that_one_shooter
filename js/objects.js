// Shootable / interactive world objects: number gates, the power field,
// upgrade crates (every item type), explosive barrels, the bonus wall, the
// defense barricade, and the driving-mode ramps, wrecks, pickups and finish.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ITEMS } from './config.js';
import { buildProp } from './props.js';

const FONT = '"Lilita One", "Arial Black", system-ui, sans-serif';
export const FIELD_MAX = 3;

export function roundRect(g, x, y, w, h, r) {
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
  switch (kind) {
    case 'add': case 'mul': case 'squad':
      g.beginPath(); g.arc(0, -28, 17, 0, 7); g.fill();
      roundRect(g, -24, -8, 48, 44, 14); g.fill();
      break;
    case 'dmg':
      g.beginPath(); g.moveTo(-12, 40); g.lineTo(-12, -10); g.quadraticCurveTo(0, -46, 12, -10); g.lineTo(12, 40); g.closePath(); g.fill();
      break;
    case 'rate':
      g.beginPath(); g.moveTo(10, -46); g.lineTo(-24, 6); g.lineTo(0, 6); g.lineTo(-10, 46); g.lineTo(26, -8); g.lineTo(2, -8); g.closePath(); g.fill();
      break;
    case 'range':
      g.beginPath(); g.arc(0, 0, 30, 0, 7); g.stroke();
      g.beginPath(); g.moveTo(0, -46); g.lineTo(0, -16); g.moveTo(0, 46); g.lineTo(0, 16); g.moveTo(-46, 0); g.lineTo(-16, 0); g.moveTo(46, 0); g.lineTo(16, 0); g.stroke();
      break;
    case 'gun': case 'weapon':
      roundRect(g, -46, -14, 78, 22, 6); g.fill();
      g.fillRect(28, -10, 22, 10);
      g.beginPath(); g.moveTo(-30, 4); g.lineTo(-14, 4); g.lineTo(-20, 38); g.lineTo(-36, 38); g.closePath(); g.fill();
      g.fillRect(-8, 4, 12, 22);
      break;
    case 'repair':
      g.save(); g.rotate(-0.7);
      roundRect(g, -9, -8, 18, 58, 8); g.fill();
      g.beginPath(); g.arc(0, -26, 24, 0, 7); g.fill();
      g.globalCompositeOperation = 'destination-out';
      g.fillRect(-9, -56, 18, 30);
      g.restore();
      break;
    case 'turret':
      roundRect(g, -34, 6, 68, 30, 8); g.fill();
      g.beginPath(); g.arc(0, 4, 22, Math.PI, 0); g.fill();
      roundRect(g, -6, -44, 12, 40, 5); g.fill();
      break;
    case 'airstrike':
      g.beginPath(); g.moveTo(0, -48); g.lineTo(10, -20); g.lineTo(46, 0); g.lineTo(46, 10); g.lineTo(10, 2); g.lineTo(8, 30); g.lineTo(20, 42); g.lineTo(-20, 42); g.lineTo(-8, 30); g.lineTo(-10, 2); g.lineTo(-46, 10); g.lineTo(-46, 0); g.lineTo(-10, -20); g.closePath(); g.fill();
      break;
    case 'nitro':
      g.beginPath(); g.moveTo(0, -48); g.quadraticCurveTo(34, -6, 22, 22); g.quadraticCurveTo(12, 46, 0, 46); g.quadraticCurveTo(-12, 46, -22, 22); g.quadraticCurveTo(-34, -6, 0, -48); g.fill();
      break;
    case 'shield':
      g.beginPath(); g.moveTo(0, -46); g.lineTo(38, -30); g.quadraticCurveTo(38, 24, 0, 46); g.quadraticCurveTo(-38, 24, -38, -30); g.closePath(); g.fill();
      break;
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
    const pw = this.w - 0.34, ph = 2.65 * Math.min(1, this.w / 4.4);
    this.panelMat = new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    this.panel = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), this.panelMat);
    this.panel.position.y = 0.3 + ph / 2;
    this.panel.renderOrder = 5;
    this.postMat = new THREE.MeshStandardMaterial({ color: 0xf4f6fb, roughness: 0.25, metalness: 0.3 });
    this.glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const postGeo = new RoundedBoxGeometry(0.26, ph + 0.55, 0.32, 2, 0.08);
    const stripGeo = new THREE.BoxGeometry(0.08, ph, 0.34);
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(postGeo, this.postMat);
      post.position.set(s * (this.w / 2 - 0.13), (ph + 0.55) / 2, 0);
      post.castShadow = true;
      const strip = new THREE.Mesh(stripGeo, this.glowMat);
      strip.position.set(s * (this.w / 2 - 0.13) - s * 0.06, 0.3 + ph / 2, 0);
      this.group.add(post, strip);
    }
    const base = new THREE.Mesh(new THREE.BoxGeometry(this.w - 0.1, 0.05, 0.28), this.glowMat);
    base.position.y = 0.03;
    this.group.add(this.panel, base);
    scene.add(this.group);
    this.updateColors();
  }

  get good() { return gateIsGood(this.kind, this.value); }
  stepCost() { return this.kind === 'mul' ? this.baseCost * 5 * Math.pow(1.25, this.steps) : this.baseCost * Math.pow(this.kind === 'add' ? 1.15 : 1.12, this.steps); }

  setZ(z) { this.z = z; this.group.position.z = z; }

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
    this.glowMat.color.setRGB(...(this.good ? [0.4, 1.6, 4.0] : [4.0, 0.5, 0.6]));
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
    const sh = g.createLinearGradient(0, 0, W, H);
    sh.addColorStop(0, 'rgba(255,255,255,0.28)'); sh.addColorStop(0.45, 'rgba(255,255,255,0.0)');
    g.fillStyle = sh; roundRect(g, 10, 10, W - 20, H * 0.45, 18); g.fill();
    drawIcon(g, this.kind, 58, 50, 46, 'rgba(255,255,255,0.95)');
    outlined(g, GATE_LABEL[this.kind], W / 2 + 22, 50, 32);
    outlined(g, gateText(this.kind, this.value), W / 2, 132, 92);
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
    this.x = 0; this.z = o.z; this.w = o.w;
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
    this.postMat = new THREE.MeshStandardMaterial({ color: 0x2a2440, roughness: 0.3, metalness: 0.6 });
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new RoundedBoxGeometry(0.34, 3.7, 0.4, 2, 0.1), this.postMat); post.position.set(s * (this.w / 2 - 0.17), 1.85, 0); post.castShadow = true;
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 3.3, 0.42), this.glowMat); strip.position.set(s * (this.w / 2 - 0.17), 1.85, 0);
      this.group.add(post, strip);
    }
    const top = new THREE.Mesh(new RoundedBoxGeometry(this.w, 0.3, 0.42, 2, 0.1), this.postMat); top.position.y = 3.65;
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
    g.fillStyle = 'rgba(255,255,255,0.07)';
    for (let y = 14; y < H - 10; y += 8) g.fillRect(12, y, W - 24, 3);
    outlined(g, 'POWER FIELD', W / 2, 34, 30, '#fff3c4');
    outlined(g, 'x' + this.value.toFixed(1), W / 2 - 70, 112, 96, '#ffffff');
    const wb = this.weaponBonus;
    drawIcon(g, 'gun', W / 2 + 120, 100, 70, wb > 0 ? '#ffe66b' : 'rgba(255,255,255,0.45)');
    outlined(g, wb > 0 ? `+${wb} GUN` : 'x2 = GUN UP', W / 2 + 120, 146, 26, wb > 0 ? '#ffe66b' : '#fff');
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
const CRATE_STYLE = {
  blue:   ['#2c5aa8', '#7fd3ff', '#e6f4ff', 'squad'],
  gold:   ['#6b6a2e', '#ffc61a', '#fff4c2', 'gun'],
  yellow: ['#8a7a1a', '#ffe94a', '#fffbe0', 'rate'],
  orange: ['#8a3f1a', '#ff9b4a', '#ffeadc', 'dmg'],
  green:  ['#2a6a3a', '#7dff9a', '#e8ffe8', 'repair'],
  olive:  ['#3f4a22', '#b0ff5c', '#f0ffd8', 'turret'],
  red:    ['#7a1a1a', '#ff5a5a', '#ffe0e0', 'airstrike'],
};
const crateTextures = {};
function crateTexture(style) {
  if (crateTextures[style]) return crateTextures[style];
  if (style === 'barrel') {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
    const g = cv.getContext('2d');
    g.fillStyle = '#d8232f'; g.fillRect(0, 0, 256, 128);
    g.fillStyle = '#f5f5f5'; g.fillRect(0, 46, 256, 36);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 10, 256, 6); g.fillRect(0, 112, 256, 6);
    for (const x of [40, 168]) {
      g.fillStyle = '#ffcf2e'; g.beginPath(); g.moveTo(x, 50); g.lineTo(x + 24, 80); g.lineTo(x - 24, 80); g.closePath(); g.fill();
      g.fillStyle = '#111'; g.font = 'bold 24px sans-serif'; g.textAlign = 'center'; g.fillText('!', x, 76);
    }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    return (crateTextures[style] = t);
  }
  const [base, stripe, iconCol, icon] = CRATE_STYLE[style];
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1600; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.08})`; g.fillRect(Math.random() * 256, Math.random() * 256, 3, 3); }
  g.save(); g.beginPath(); g.rect(0, 0, 256, 256); g.rect(28, 28, 200, 200); g.clip('evenodd');
  g.fillStyle = '#1b1b1f'; g.fillRect(0, 0, 256, 256);
  g.fillStyle = stripe;
  for (let i = -256; i < 512; i += 40) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 20, 0); g.lineTo(i + 20 - 256, 256); g.lineTo(i - 256, 256); g.fill(); }
  g.restore();
  g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 4; g.strokeRect(30, 30, 196, 196);
  g.fillStyle = 'rgba(255,255,255,0.5)';
  for (const [x, y] of [[44, 44], [212, 44], [44, 212], [212, 212]]) { g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); }
  drawIcon(g, icon, 128, 130, 130, iconCol);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return (crateTextures[style] = t);
}

const crateGeo = new RoundedBoxGeometry(1.7, 1.7, 1.7, 3, 0.14);
const barrelGeo = new THREE.CylinderGeometry(0.48, 0.48, 1.15, 18);
const rimGeo = new THREE.TorusGeometry(0.48, 0.045, 6, 20);

export class Crate {
  /** o: { kind, x, z, hp, amount?, value? } */
  constructor(scene, o) {
    this.scene = scene;
    this.kind = o.kind;
    this.x = o.x; this.z = o.z; this.hp = this.maxHp = o.hp; this.amount = o.amount || 0; this.value = o.value || 0;
    this.alive = true; this.flash = 0; this.shake = 0; this.spawn = o.spawnAnim ? 0 : 1;
    this.lane = o.lane || 0;
    const style = ITEMS[this.kind].crate;
    this.mat = new THREE.MeshStandardMaterial({ map: crateTexture(style), roughness: this.kind === 'barrel' ? 0.35 : 0.45, metalness: this.kind === 'barrel' ? 0.4 : 0.35 });
    this.group = new THREE.Group();
    if (this.kind === 'barrel') {
      this.r = 0.55; this.baseY = 0.58;
      const m = new THREE.Mesh(barrelGeo, this.mat); m.castShadow = true; this.group.add(m);
      for (const y of [-0.42, 0.42]) { const rim = new THREE.Mesh(rimGeo, this.mat); rim.rotation.x = Math.PI / 2; rim.position.y = y; this.group.add(rim); }
    } else {
      this.r = 1.0; this.baseY = 0.85;
      const m = new THREE.Mesh(crateGeo, this.mat); m.castShadow = true; this.group.add(m);
    }
    this.group.position.set(this.x, this.baseY, this.z);
    scene.add(this.group);
  }

  setZ(z) { this.z = z; }

  hit(dmg) {
    this.hp -= dmg;
    this.flash = 1;
    this.shake = 1;
    return this.hp <= 0;
  }

  update(dt, time) {
    this.flash = Math.max(0, this.flash - dt * 7);
    this.shake = Math.max(0, this.shake - dt * 8);
    if (this.spawn < 1) this.spawn = Math.min(1, this.spawn + dt * 2.5);
    this.mat.emissive.setRGB(this.flash * 0.9, this.flash * 0.8, this.flash * 0.6);
    const m = this.group;
    m.position.set(this.x + Math.sin(time * 70) * 0.05 * this.shake, this.baseY + (1 - this.spawn) * 6, this.z);
    if (this.kind !== 'barrel') m.rotation.y = Math.sin(time * 1.3 + this.z * 0.3) * 0.12;
    const s = (1 + this.shake * 0.05) * (0.4 + 0.6 * this.spawn);
    m.scale.set(s, s, s);
  }

  dispose() {
    this.alive = false;
    if (this.group.parent) this.scene.remove(this.group);
    this.mat.dispose();
  }
}

// ------------------------------------------------------------------ Bonus wall block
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
    this.mesh = new THREE.Mesh(new THREE.BoxGeometry(o.w, 1.6, 1.3), this.mats);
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
    this.mesh.geometry.dispose(); this.tex.dispose(); this.mats[0].dispose(); this.mats[4].dispose();
  }
}

// ------------------------------------------------------------------ Barricade (defense)
export class Barricade {
  constructor(scene, o) {
    this.scene = scene;
    this.z = o.z; this.half = o.half;
    this.hp = this.maxHp = o.hp;
    this.flash = 0; this.shake = 0;
    this.group = new THREE.Group();
    this.group.position.set(0, 0, this.z);
    // sandbags (smooth flattened capsules) in 3 staggered rows
    const bagGeo = new THREE.CapsuleGeometry(0.22, 0.5, 3, 10);
    bagGeo.rotateZ(Math.PI / 2); bagGeo.scale(1, 0.62, 1.05);
    this.bagMat = new THREE.MeshStandardMaterial({ color: 0xb8a074, roughness: 0.95 });
    const per = Math.ceil((this.half * 2) / 0.92);
    this.bags = [];
    for (let row = 0; row < 3; row++) for (let i = 0; i < per; i++) {
      const x = -this.half + 0.46 + i * 0.92 + (row % 2) * 0.46;
      if (x > this.half - 0.3) continue;
      this.bags.push([x, 0.16 + row * 0.27, (row === 1 ? 0.08 : 0) + (Math.random() - 0.5) * 0.05, (Math.random() - 0.5) * 0.25]);
    }
    this.bagMesh = new THREE.InstancedMesh(bagGeo, this.bagMat, this.bags.length);
    this.bagMesh.castShadow = true; this.bagMesh.receiveShadow = true;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
    const col = new THREE.Color();
    // shuffle so damage removes bags from random places
    this.order = this.bags.map((_, i) => i).sort(() => Math.random() - 0.5);
    this.bags.forEach((b, i) => {
      e.set(0, b[3], 0); q.setFromEuler(e); v.set(b[0], b[1], b[2]); m.compose(v, q, s);
      this.bagMesh.setMatrixAt(i, m);
      this.bagMesh.setColorAt(i, col.setHSL(0.1, 0.25 + Math.random() * 0.1, 0.5 + Math.random() * 0.12));
    });
    this.group.add(this.bagMesh);
    // wooden spikes (czech-hedgehog-ish logs) in front
    const logGeo = new THREE.CylinderGeometry(0.07, 0.1, 1.5, 8);
    this.logMat = new THREE.MeshStandardMaterial({ color: 0x7a5232, roughness: 0.9 });
    const tipGeo = new THREE.ConeGeometry(0.07, 0.25, 8);
    this.spikes = new THREE.Group();
    for (let x = -this.half + 0.6; x < this.half; x += 1.1) {
      for (const a of [-0.6, 0.6]) {
        const log = new THREE.Mesh(logGeo, this.logMat);
        log.position.set(x, 0.5, -0.65); log.rotation.set(-0.9, 0, a);
        log.castShadow = true;
        const tip = new THREE.Mesh(tipGeo, this.logMat); tip.position.y = 0.85; log.add(tip);
        this.spikes.add(log);
      }
    }
    this.group.add(this.spikes);
    scene.add(this.group);
    this.shown = this.bags.length;
  }

  get alive() { return this.hp > 0; }

  damage(d) {
    if (this.hp <= 0) return false;
    this.hp = Math.max(0, this.hp - d);
    this.flash = Math.min(1, this.flash + 0.3);
    this.shake = Math.min(1, this.shake + 0.4);
    return this.hp <= 0;
  }

  repair(amount) { this.hp = Math.min(this.maxHp, this.hp + amount); this.updateBags(true); }

  updateBags(force = false) {
    const want = this.hp <= 0 ? 0 : Math.max(1, Math.ceil(this.bags.length * (0.25 + 0.75 * this.hp / this.maxHp)));
    if (want === this.shown && !force) return [];
    const removed = [];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
    for (let k = 0; k < this.order.length; k++) {
      const i = this.order[k];
      const b = this.bags[i];
      const vis = k < want;
      e.set(0, b[3], 0); q.setFromEuler(e); v.set(b[0], b[1], b[2]); s.setScalar(vis ? 1 : 0);
      m.compose(v, q, s);
      this.bagMesh.setMatrixAt(i, m);
      if (!vis && k < this.shown) removed.push(b);
    }
    this.bagMesh.instanceMatrix.needsUpdate = true;
    this.shown = want;
    this.spikes.visible = this.hp > 0;
    return removed;
  }

  update(dt, time) {
    this.flash = Math.max(0, this.flash - dt * 5);
    this.shake = Math.max(0, this.shake - dt * 6);
    this.group.position.x = Math.sin(time * 60) * 0.04 * this.shake;
    this.bagMat.emissive.setRGB(this.flash * 0.5, this.flash * 0.15, this.flash * 0.1);
  }

  dispose() {
    this.scene.remove(this.group);
    this.bagMesh.geometry.dispose(); this.bagMat.dispose(); this.logMat.dispose();
  }
}

// ------------------------------------------------------------------ driving mode
let rampTex = null;
function rampTexture() {
  if (rampTex) return rampTex;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = '#2a2a2e'; g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#ffc61a';
  for (let i = -256; i < 512; i += 48) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 24, 0); g.lineTo(i + 24 - 128, 256); g.lineTo(i - 128, 256); g.fill(); }
  for (let i = 0; i < 2000; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.15})`; g.fillRect(Math.random() * 256, Math.random() * 256, 3, 3); }
  rampTex = new THREE.CanvasTexture(cv); rampTex.colorSpace = THREE.SRGBColorSpace; rampTex.wrapS = rampTex.wrapT = THREE.RepeatWrapping;
  return rampTex;
}

export class Ramp {
  constructor(scene, o) {
    this.scene = scene;
    this.x = o.x; this.z = o.z; this.w = o.w; this.len = 5; this.h = 1.4;
    this.used = false;
    const shape = new THREE.Shape();
    shape.moveTo(0, 0); shape.lineTo(this.len, 0); shape.lineTo(this.len, this.h); shape.lineTo(this.len - 0.4, this.h); shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: this.w, bevelEnabled: false });
    geo.translate(-this.len, 0, -this.w / 2);
    geo.rotateY(Math.PI / 2);
    this.mat = new THREE.MeshStandardMaterial({ map: rampTexture(), roughness: 0.7, metalness: 0.2 });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.position.set(this.x, 0, this.z);
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    scene.add(this.mesh);
  }
  dispose() { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mat.dispose(); }
}

const obstacleCache = {};
export class Obstacle {
  constructor(scene, o) {
    this.scene = scene;
    this.kind = o.kind; this.x = o.x; this.z = o.z;
    this.alive = true;
    const key = o.kind + (o.variant || 0);
    if (!obstacleCache[key]) {
      const p = buildProp(o.kind === 'barrier' ? 'barrier' : o.kind === 'bus' ? 'bus' : 'wreck', 17 + (o.variant || 0) * 31);
      obstacleCache[key] = p;
    }
    const p = obstacleCache[key];
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.15 });
    this.mesh = new THREE.Mesh(p.geo, this.mat);
    this.mesh.position.set(this.x, 0, this.z);
    this.mesh.rotation.y = o.rot ?? 0;
    this.mesh.castShadow = true;
    scene.add(this.mesh);
    // collision half-extents (x, z)
    if (o.kind === 'barrier') { this.hw = 1.6; this.hd = 0.7; }
    else if (o.kind === 'bus') { this.hw = 1.4; this.hd = 5; }
    else { this.hw = 1.2; this.hd = 2.2; }
    if (Math.abs(Math.sin(this.mesh.rotation.y)) > 0.7) [this.hw, this.hd] = [this.hd, this.hw];
    this.vel = null;
  }
  launch(vx, vy, vz) { this.vel = new THREE.Vector3(vx, vy, vz); this.spin = new THREE.Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6); this.alive = false; }
  update(dt) {
    if (!this.vel) return;
    this.vel.y -= 26 * dt;
    this.mesh.position.addScaledVector(this.vel, dt);
    this.mesh.rotation.x += this.spin.x * dt; this.mesh.rotation.z += this.spin.z * dt;
    if (this.mesh.position.y < 0) { this.mesh.position.y = 0; this.vel.y *= -0.3; this.vel.x *= 0.6; this.vel.z *= 0.6; this.spin.multiplyScalar(0.5); }
  }
  dispose() { this.scene.remove(this.mesh); this.mat.dispose(); }
}

const pickupTex = {};
function pickupTexture(kind) {
  if (pickupTex[kind]) return pickupTex[kind];
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const col = { repair: '#4dff7a', nitro: '#4dd2ff', gun: '#ffd23f' }[kind] || ITEMS[kind]?.color || '#ffffff';
  g.fillStyle = col; g.beginPath(); g.arc(64, 64, 58, 0, 7); g.fill();
  g.lineWidth = 8; g.strokeStyle = '#fff'; g.stroke();
  drawIcon(g, kind === 'gun' ? 'gun' : kind, 64, 66, 70, '#1b1f3a');
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return (pickupTex[kind] = t);
}

export class Pickup {
  constructor(scene, o) {
    this.scene = scene;
    this.kind = o.kind; this.x = o.x; this.z = o.z;
    this.alive = true;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: pickupTexture(this.kind), toneMapped: false, depthWrite: false }));
    this.sprite.scale.set(1.6, 1.6, 1);
    const c = { repair: [0.4, 3, 1], nitro: [0.4, 2.2, 3.5], gun: [3.5, 2.6, 0.5] }[this.kind];
    const ringCol = c ? new THREE.Color(...c) : new THREE.Color(ITEMS[this.kind]?.color || '#ffffff').multiplyScalar(2.5);
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.07, 8, 32), new THREE.MeshBasicMaterial({ color: ringCol, toneMapped: false }));
    this.ring.rotation.x = Math.PI / 2;
    this.group = new THREE.Group();
    this.group.add(this.sprite, this.ring);
    this.group.position.set(this.x, 1.3, this.z);
    scene.add(this.group);
  }
  update(dt, time) {
    this.sprite.position.y = Math.sin(time * 3 + this.z) * 0.2;
    this.ring.position.y = -1.15;
    this.ring.scale.setScalar(1 + Math.sin(time * 5) * 0.08);
  }
  dispose() { this.alive = false; this.scene.remove(this.group); this.sprite.material.dispose(); this.ring.geometry.dispose(); this.ring.material.dispose(); }
}

export class FinishLine {
  constructor(scene, o) {
    this.scene = scene;
    this.z = o.z;
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 64;
    const g = cv.getContext('2d');
    for (let y = 0; y < 2; y++) for (let x = 0; x < 16; x++) { g.fillStyle = (x + y) % 2 ? '#111' : '#fff'; g.fillRect(x * 32, y * 32, 32, 32); }
    this.tex = new THREE.CanvasTexture(cv); this.tex.colorSpace = THREE.SRGBColorSpace;
    this.group = new THREE.Group();
    const postMat = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.4, metalness: 0.5 });
    for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 6, 10), postMat); p.position.set(s * (o.half + 0.6), 3, 0); p.castShadow = true; this.group.add(p); }
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(o.half * 2 + 1.2, 1.2), new THREE.MeshBasicMaterial({ map: this.tex, side: THREE.DoubleSide, toneMapped: false }));
    banner.position.y = 5.4;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(o.half * 2, 1.6), new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -6 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = 0.03;
    this.group.add(banner, floor);
    this.group.position.z = this.z;
    scene.add(this.group);
  }
  dispose() { this.scene.remove(this.group); this.tex.dispose(); }
}
