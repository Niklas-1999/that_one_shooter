// 2D overlay canvas: crisp outlined numbers (HP, squad size, floating
// rewards) and coins that fly into the HUD counter.

import * as THREE from 'three';
import { easeOutBack, fmt } from './utils.js';

const FONT = '"Lilita One", "Arial Black", system-ui, sans-serif';
const _v = new THREE.Vector3();

export class Labels {
  constructor(canvas, camera) {
    this.cv = canvas;
    this.g = canvas.getContext('2d');
    this.camera = camera;
    this.w = 1; this.h = 1; this.dpr = 1;
    this.floats = [];
    this.coins = [];
  }

  resize(w, h, dpr) {
    this.dpr = Math.min(dpr, 2);
    this.w = w; this.h = h;
    this.cv.width = Math.round(w * this.dpr);
    this.cv.height = Math.round(h * this.dpr);
    this.cv.style.width = w + 'px';
    this.cv.style.height = h + 'px';
    // scale text with the smaller screen dimension so phones and desktops match
    this.unit = Math.min(w, h * 0.62) / 400;
  }

  project(x, y, z) {
    _v.set(x, y, z).project(this.camera);
    return { x: (_v.x * 0.5 + 0.5) * this.w, y: (-_v.y * 0.5 + 0.5) * this.h, vis: _v.z < 1 && _v.z > -1 };
  }

  begin() {
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.cv.width, this.cv.height);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
  }

  /** Outlined game text. */
  text(x, y, str, size, fill = '#fff', stroke = '#1b1f3a', alpha = 1) {
    const g = this.g;
    size *= this.unit;
    g.globalAlpha = alpha;
    g.font = `${size}px ${FONT}`;
    g.lineWidth = Math.max(2, size * 0.2);
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    g.strokeText(str, x, y + size * 0.08);
    g.strokeStyle = stroke;
    g.strokeText(str, x, y);
    g.fillStyle = fill;
    g.fillText(str, x, y);
    g.globalAlpha = 1;
  }

  pill(x, y, str, size, bg, fg = '#fff') {
    const g = this.g;
    const s = size * this.unit;
    g.font = `${s}px ${FONT}`;
    const tw = g.measureText(str).width;
    const w = tw + s * 1.1, h = s * 1.35;
    g.fillStyle = 'rgba(0,0,0,0.28)';
    this.round(x - w / 2, y - h / 2 + s * 0.12, w, h, h / 2); g.fill();
    g.fillStyle = bg;
    this.round(x - w / 2, y - h / 2, w, h, h / 2); g.fill();
    g.lineWidth = Math.max(1.5, s * 0.1);
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.stroke();
    // little pointer
    g.fillStyle = bg;
    g.beginPath(); g.moveTo(x - s * 0.25, y + h / 2 - 1); g.lineTo(x + s * 0.25, y + h / 2 - 1); g.lineTo(x, y + h / 2 + s * 0.3); g.fill();
    g.fillStyle = fg;
    g.fillText(str, x, y + s * 0.04);
  }

  round(x, y, w, h, r) {
    const g = this.g;
    g.beginPath();
    g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  bar(x, y, w, h, frac, color) {
    const g = this.g;
    w *= this.unit; h *= this.unit;
    g.fillStyle = 'rgba(15,18,40,0.75)';
    this.round(x - w / 2 - 2, y - h / 2 - 2, w + 4, h + 4, (h + 4) / 2); g.fill();
    g.fillStyle = color;
    if (frac > 0.01) { this.round(x - w / 2, y - h / 2, w * Math.min(1, frac), h, h / 2); g.fill(); }
  }

  /** World-space floating text (rewards, damage). */
  float(x, y, z, str, o = {}) {
    if (this.floats.length > 40) this.floats.shift();
    this.floats.push({ x, y, z, str, t: 0, life: o.life ?? 1.1, size: o.size ?? 30, fill: o.fill ?? '#fff', stroke: o.stroke ?? '#1b1f3a', rise: o.rise ?? 2.2, dx: o.dx ?? 0 });
  }

  /** Coins flying from a screen point into the HUD counter. */
  coinFly(sx, sy, target, n, onArrive) {
    const r = target.getBoundingClientRect();
    const tx = r.left + r.width * 0.25, ty = r.top + r.height / 2;
    for (let i = 0; i < n; i++) {
      if (this.coins.length > 30) break;
      this.coins.push({
        sx: sx + (Math.random() - 0.5) * 40, sy: sy + (Math.random() - 0.5) * 30, tx, ty,
        cx: sx + (Math.random() - 0.5) * 220, cy: sy - 80 - Math.random() * 120,
        t: -i * 0.05, dur: 0.55 + Math.random() * 0.25, cb: i === 0 ? onArrive : null, each: onArrive,
      });
    }
  }

  drawFloats(dt) {
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.t += dt;
      if (f.t >= f.life) { this.floats.splice(i, 1); continue; }
      f.y += f.rise * dt * (1 - f.t / f.life);
      f.x += f.dx * dt;
      const p = this.project(f.x, f.y, f.z);
      if (!p.vis) continue;
      const k = Math.min(1, f.t / 0.22);
      const s = f.size * (0.4 + 0.6 * easeOutBack(k));
      const a = f.t > f.life * 0.65 ? 1 - (f.t - f.life * 0.65) / (f.life * 0.35) : 1;
      this.text(p.x, p.y, f.str, s, f.fill, f.stroke, a);
    }
  }

  drawCoins(dt) {
    const g = this.g;
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i];
      c.t += dt;
      if (c.t < 0) continue;
      const k = Math.min(1, c.t / c.dur);
      if (k >= 1) { this.coins.splice(i, 1); if (c.each) c.each(); continue; }
      const e = k * k * (3 - 2 * k);
      const u = 1 - e;
      const x = u * u * c.sx + 2 * u * e * c.cx + e * e * c.tx;
      const y = u * u * c.sy + 2 * u * e * c.cy + e * e * c.ty;
      const r = (9 + 4 * Math.sin(k * Math.PI)) * this.unit;
      const sq = Math.abs(Math.cos(c.t * 14));
      g.fillStyle = '#b66d00';
      g.beginPath(); g.ellipse(x, y + r * 0.15, r * (0.35 + 0.65 * sq), r, 0, 0, 7); g.fill();
      g.fillStyle = '#ffc928';
      g.beginPath(); g.ellipse(x, y, r * (0.35 + 0.65 * sq), r, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.8)';
      g.beginPath(); g.ellipse(x - r * 0.25 * sq, y - r * 0.3, r * 0.22 * sq + 0.5, r * 0.3, 0, 0, 7); g.fill();
    }
  }

  clear() { this.floats.length = 0; this.coins.length = 0; }
}

export { fmt };
