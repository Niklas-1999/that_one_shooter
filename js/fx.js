// Visual effects: bullets, additive sparks/glows, smoke, physical debris
// (smooth gore gibs and hard chunks), shockwave rings and ground decals.
// Everything is pooled and instanced.

import * as THREE from 'three';

/** Shared physics knobs (set per level: low gravity on the moon). */
export const FXWorld = { gravity: 1 };

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

// ---------------------------------------------------------------- Bullets
export class Bullets {
  constructor(scene, max = 1600) {
    this.max = max;
    this.n = 0;
    const F = (k = 1) => new Float32Array(max * k);
    this.x = F(); this.z = F(); this.px = F(); this.pz = F();
    this.vx = F(); this.vz = F(); this.dmg = F(); this.life = F(); this.pierce = F();
    this.len = F(); this.wid = F(); this.col = F(3); this.hitMask = new Array(max);
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.y = 0.8;
  }

  spawn(x, z, vx, vz, dmg, life, pierce, w) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.x[i] = this.px[i] = x; this.z[i] = this.pz[i] = z;
    this.vx[i] = vx; this.vz[i] = vz; this.dmg[i] = dmg; this.life[i] = life;
    this.pierce[i] = pierce; this.len[i] = w.len; this.wid[i] = w.width;
    this.col[i * 3] = w.color[0]; this.col[i * 3 + 1] = w.color[1]; this.col[i * 3 + 2] = w.color[2];
    this.hitMask[i] = null;
  }

  kill(i) {
    const j = --this.n;
    if (i !== j) {
      this.x[i] = this.x[j]; this.z[i] = this.z[j]; this.px[i] = this.px[j]; this.pz[i] = this.pz[j];
      this.vx[i] = this.vx[j]; this.vz[i] = this.vz[j]; this.dmg[i] = this.dmg[j]; this.life[i] = this.life[j];
      this.pierce[i] = this.pierce[j]; this.len[i] = this.len[j]; this.wid[i] = this.wid[j];
      this.col[i * 3] = this.col[j * 3]; this.col[i * 3 + 1] = this.col[j * 3 + 1]; this.col[i * 3 + 2] = this.col[j * 3 + 2];
      this.hitMask[i] = this.hitMask[j];
    }
  }

  move(dt) {
    for (let i = this.n - 1; i >= 0; i--) {
      this.px[i] = this.x[i]; this.pz[i] = this.z[i];
      this.x[i] += this.vx[i] * dt; this.z[i] += this.vz[i] * dt;
      this.life[i] -= dt;
      if (this.life[i] <= 0) this.kill(i);
    }
  }

  clear() { this.n = 0; }

  render() {
    const arr = this.mesh.instanceMatrix.array;
    const ca = this.mesh.instanceColor.array;
    for (let i = 0; i < this.n; i++) {
      const ang = Math.atan2(this.vx[i], this.vz[i]);
      _p.set(this.x[i], this.y, this.z[i] + this.len[i] * 0.5);
      _e.set(0, ang, 0);
      _q.setFromEuler(_e);
      _s.set(this.wid[i], this.wid[i], this.len[i]);
      _m.compose(_p, _q, _s);
      _m.toArray(arr, i * 16);
      ca[i * 3] = this.col[i * 3]; ca[i * 3 + 1] = this.col[i * 3 + 1]; ca[i * 3 + 2] = this.col[i * 3 + 2];
    }
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- Point particles
const POINT_VS = /* glsl */`
attribute float aSize;
attribute vec4 aColor;
uniform float uScale;
uniform float uFogNear, uFogFar;
varying vec4 vColor;
varying float vFog;
void main() {
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uScale / -mv.z, 0.0, 256.0);
  vFog = smoothstep(uFogNear, uFogFar, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const POINT_FS_ADD = /* glsl */`
varying vec4 vColor;
varying float vFog;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  float a = smoothstep(1.0, 0.0, r);
  a *= a;
  gl_FragColor = vec4(vColor.rgb * (1.0 - vFog), vColor.a * a);
}`;
const POINT_FS_SMOKE = /* glsl */`
uniform vec3 uFogColor;
varying vec4 vColor;
varying float vFog;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  float a = smoothstep(1.0, 0.2, r);
  // soft puffy shading: lighter on top
  vec3 c = vColor.rgb * (1.05 - d.y * 0.5);
  gl_FragColor = vec4(mix(c, uFogColor, vFog), vColor.a * a * 0.85);
}`;

export class PointFX {
  constructor(scene, max, additive) {
    this.max = max; this.n = 0;
    const F = (k = 1) => new Float32Array(max * k);
    this.p = F(3); this.v = F(3); this.life = F(); this.maxLife = F();
    this.s0 = F(); this.s1 = F(); this.c0 = F(4); this.c1 = F(4); this.grav = F(); this.drag = F();
    this.geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(F(3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(F(), 1).setUsage(THREE.DynamicDrawUsage);
    this.aColor = new THREE.BufferAttribute(F(4), 4).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', this.aPos);
    this.geo.setAttribute('aSize', this.aSize);
    this.geo.setAttribute('aColor', this.aColor);
    this.geo.setDrawRange(0, 0);
    this.uniforms = { uScale: { value: 500 }, uFogNear: { value: 100 }, uFogFar: { value: 400 }, uFogColor: { value: new THREE.Color(0x888888) } };
    this.mat = new THREE.ShaderMaterial({
      vertexShader: POINT_VS,
      fragmentShader: additive ? POINT_FS_ADD : POINT_FS_SMOKE,
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 10 : 9;
    scene.add(this.points);
    this.budget = 1;
  }

  /** o: {x,y,z, vx,vy,vz, life, size, size1, color:[r,g,b,a], color1, grav, drag} */
  emit(x, y, z, vx, vy, vz, life, size, size1, c0, c1, grav = 0, drag = 0) {
    if (this.n >= this.max) return;
    const i = this.n++;
    const p = this.p, v = this.v;
    p[i * 3] = x; p[i * 3 + 1] = y; p[i * 3 + 2] = z;
    v[i * 3] = vx; v[i * 3 + 1] = vy; v[i * 3 + 2] = vz;
    this.life[i] = this.maxLife[i] = life;
    this.s0[i] = size; this.s1[i] = size1;
    for (let k = 0; k < 4; k++) { this.c0[i * 4 + k] = c0[k]; this.c1[i * 4 + k] = (c1 || c0)[k]; }
    this.grav[i] = grav; this.drag[i] = drag;
  }

  copy(i, j) {
    for (let k = 0; k < 3; k++) { this.p[i * 3 + k] = this.p[j * 3 + k]; this.v[i * 3 + k] = this.v[j * 3 + k]; }
    for (let k = 0; k < 4; k++) { this.c0[i * 4 + k] = this.c0[j * 4 + k]; this.c1[i * 4 + k] = this.c1[j * 4 + k]; }
    this.life[i] = this.life[j]; this.maxLife[i] = this.maxLife[j];
    this.s0[i] = this.s0[j]; this.s1[i] = this.s1[j]; this.grav[i] = this.grav[j]; this.drag[i] = this.drag[j];
  }

  update(dt) {
    const p = this.p, v = this.v;
    const ap = this.aPos.array, as = this.aSize.array, ac = this.aColor.array;
    for (let i = this.n - 1; i >= 0; i--) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.copy(i, --this.n); }
    }
    for (let i = 0; i < this.n; i++) {
      const d = Math.max(0, 1 - this.drag[i] * dt);
      v[i * 3] *= d; v[i * 3 + 1] = v[i * 3 + 1] * d - this.grav[i] * dt; v[i * 3 + 2] *= d;
      p[i * 3] += v[i * 3] * dt; p[i * 3 + 1] += v[i * 3 + 1] * dt; p[i * 3 + 2] += v[i * 3 + 2] * dt;
      const t = 1 - this.life[i] / this.maxLife[i];
      ap[i * 3] = p[i * 3]; ap[i * 3 + 1] = p[i * 3 + 1]; ap[i * 3 + 2] = p[i * 3 + 2];
      as[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
      for (let k = 0; k < 3; k++) ac[i * 4 + k] = this.c0[i * 4 + k] + (this.c1[i * 4 + k] - this.c0[i * 4 + k]) * t;
      const a0 = this.c0[i * 4 + 3], a1 = this.c1[i * 4 + 3];
      ac[i * 4 + 3] = (a0 + (a1 - a0) * t) * Math.min(1, (1 - t) * 3);
    }
    this.geo.setDrawRange(0, this.n);
    this.aPos.needsUpdate = this.aSize.needsUpdate = this.aColor.needsUpdate = true;
  }

  clear() { this.n = 0; this.geo.setDrawRange(0, 0); }
}

// ---------------------------------------------------------------- Debris (lit chunks)
export class Debris {
  constructor(scene, max = 700, gore = false) {
    this.max = max; this.n = 0;
    const F = (k = 1) => new Float32Array(max * k);
    this.p = F(3); this.v = F(3); this.r = F(3); this.w = F(3); this.life = F(); this.maxLife = F(); this.size = F(); this.c = F(3);
    this.bounced = new Uint8Array(max);
    const geo = gore ? new THREE.IcosahedronGeometry(0.62, 1) : new THREE.BoxGeometry(1, 1, 1);
    if (gore) geo.scale(1, 0.75, 1.15);
    const mat = new THREE.MeshStandardMaterial({ roughness: gore ? 0.28 : 0.6, metalness: 0.05 });
    this.gore = gore;
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.onSplat = null;
  }

  emit(x, y, z, vx, vy, vz, size, color, life = 1.6) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z;
    this.v[i * 3] = vx; this.v[i * 3 + 1] = vy; this.v[i * 3 + 2] = vz;
    for (let k = 0; k < 3; k++) { this.r[i * 3 + k] = Math.random() * 6; this.w[i * 3 + k] = (Math.random() - 0.5) * 18; }
    this.size[i] = size; this.life[i] = this.maxLife[i] = life * (0.7 + Math.random() * 0.6);
    this.c[i * 3] = color[0]; this.c[i * 3 + 1] = color[1]; this.c[i * 3 + 2] = color[2];
    this.bounced[i] = 0;
  }

  copy(i, j) {
    for (let k = 0; k < 3; k++) {
      this.p[i * 3 + k] = this.p[j * 3 + k]; this.v[i * 3 + k] = this.v[j * 3 + k];
      this.r[i * 3 + k] = this.r[j * 3 + k]; this.w[i * 3 + k] = this.w[j * 3 + k]; this.c[i * 3 + k] = this.c[j * 3 + k];
    }
    this.life[i] = this.life[j]; this.maxLife[i] = this.maxLife[j]; this.size[i] = this.size[j]; this.bounced[i] = this.bounced[j];
  }

  update(dt) {
    for (let i = this.n - 1; i >= 0; i--) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) this.copy(i, --this.n);
    }
    const arr = this.mesh.instanceMatrix.array, ca = this.mesh.instanceColor.array;
    for (let i = 0; i < this.n; i++) {
      const p = this.p, v = this.v;
      v[i * 3 + 1] -= 26 * FXWorld.gravity * dt;
      p[i * 3] += v[i * 3] * dt; p[i * 3 + 1] += v[i * 3 + 1] * dt; p[i * 3 + 2] += v[i * 3 + 2] * dt;
      const s = this.size[i];
      if (p[i * 3 + 1] < s * 0.4 && v[i * 3 + 1] < 0) {
        p[i * 3 + 1] = s * 0.4;
        const k = this.gore ? 0.15 : 0.35;
        v[i * 3 + 1] *= -k; v[i * 3] *= this.gore ? 0.35 : 0.6; v[i * 3 + 2] *= this.gore ? 0.35 : 0.6;
        for (let k = 0; k < 3; k++) this.w[i * 3 + k] *= 0.5;
        if (!this.bounced[i]) { this.bounced[i] = 1; if (this.onSplat) this.onSplat(p[i * 3], p[i * 3 + 2], this.c, i); }
      }
      for (let k = 0; k < 3; k++) this.r[i * 3 + k] += this.w[i * 3 + k] * dt;
      const t = this.life[i] / this.maxLife[i];
      const sc = s * Math.min(1, t * 4);
      _p.set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
      _e.set(this.r[i * 3], this.r[i * 3 + 1], this.r[i * 3 + 2]);
      _q.setFromEuler(_e);
      // gore squashes flat once it has landed
      if (this.gore && this.bounced[i]) _s.set(sc * 1.3, sc * 0.35, sc * 1.3); else _s.set(sc, sc, sc);
      _m.compose(_p, _q, _s);
      _m.toArray(arr, i * 16);
      ca[i * 3] = this.c[i * 3]; ca[i * 3 + 1] = this.c[i * 3 + 1]; ca[i * 3 + 2] = this.c[i * 3 + 2];
    }
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }

  clear() { this.n = 0; this.mesh.count = 0; }
}

// ---------------------------------------------------------------- Shockwave rings
export class Rings {
  constructor(scene, count = 10) {
    this.items = [];
    const geo = new THREE.RingGeometry(0.82, 1, 48);
    geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide, fog: false });
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      m.renderOrder = 8;
      scene.add(m);
      this.items.push({ m, t: 0, dur: 1, r0: 1, r1: 5, c: new THREE.Color() });
    }
    this.i = 0;
  }

  spawn(x, y, z, r0, r1, dur, color, intensity = 2) {
    const it = this.items[this.i++ % this.items.length];
    it.t = 0; it.dur = dur; it.r0 = r0; it.r1 = r1;
    it.m.position.set(x, y, z);
    it.m.visible = true;
    it.m.material.color.setRGB(color[0] * intensity, color[1] * intensity, color[2] * intensity);
  }

  update(dt) {
    for (const it of this.items) {
      if (!it.m.visible) continue;
      it.t += dt;
      const k = it.t / it.dur;
      if (k >= 1) { it.m.visible = false; continue; }
      const e = 1 - Math.pow(1 - k, 3);
      const r = it.r0 + (it.r1 - it.r0) * e;
      it.m.scale.set(r, 1, r);
      it.m.material.opacity = (1 - k) * (1 - k);
    }
  }
}

// ---------------------------------------------------------------- Goo decals on the road
export class Decals {
  constructor(scene, max = 160) {
    this.max = max; this.i = 0;
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const g = cv.getContext('2d');
    // irregular splat
    g.fillStyle = '#fff';
    g.beginPath();
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2, r = 34 + Math.random() * 22;
      const x = 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r;
      k ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.closePath(); g.fill();
    for (let k = 0; k < 7; k++) { g.beginPath(); g.arc(64 + (Math.random() - 0.5) * 110, 64 + (Math.random() - 0.5) * 110, 4 + Math.random() * 8, 0, 7); g.fill(); }
    const tex = new THREE.CanvasTexture(cv);
    const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.25, metalness: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
  }

  add(x, z, size, color) {
    const i = this.i++ % this.max;
    _p.set(x, 0.03 + (i % 9) * 0.0015, z);
    _e.set(0, Math.random() * 6.28, 0); _q.setFromEuler(_e);
    _s.set(size, 1, size);
    _m.compose(_p, _q, _s);
    _m.toArray(this.mesh.instanceMatrix.array, i * 16);
    const ca = this.mesh.instanceColor.array;
    ca[i * 3] = color[0] * 0.75; ca[i * 3 + 1] = color[1] * 0.75; ca[i * 3 + 2] = color[2] * 0.75;
    this.mesh.count = Math.min(this.max, Math.max(this.mesh.count, i + 1));
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }

  clear() { this.i = 0; this.mesh.count = 0; }
}
