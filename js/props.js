// Procedural scenery library. Every prop is built from primitives, coloured
// with vertex colours and merged into one geometry, so each kind can be drawn
// as a single InstancedMesh. Optional `glow` geometry (windows, lamps, lava)
// is drawn unlit and brightens at night.
//
// Builders return { geo, glow?, r } with the origin on the ground; r is the
// footprint radius used to keep props apart and off the road.

import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const _c = new THREE.Color();

function C(geo, hex) {
  if (geo.index) geo = geo.toNonIndexed();
  if (geo.attributes.uv) geo.deleteAttribute('uv');
  if (geo.attributes.uv1) geo.deleteAttribute('uv1');
  _c.set(hex);
  const n = geo.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = _c.r; a[i * 3 + 1] = _c.g; a[i * 3 + 2] = _c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}
const T = (g, x, y, z) => { g.translate(x, y, z); return g; };
const R = (g, x = 0, y = 0, z = 0) => { if (x) g.rotateX(x); if (y) g.rotateY(y); if (z) g.rotateZ(z); return g; };
const S = (g, x, y = x, z = x) => { g.scale(x, y, z); return g; };
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const rbox = (w, h, d, r = 0.08) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
const cyl = (rt, rb, h, s = 12) => new THREE.CylinderGeometry(rt, rb, h, s);
const sph = (r, w = 12, h = 8) => new THREE.SphereGeometry(r, w, h);
const cone = (r, h, s = 12) => new THREE.ConeGeometry(r, h, s);
const tor = (r, t, rs = 8, ts = 16) => new THREE.TorusGeometry(r, t, rs, ts);
const M = (list) => mergeGeometries(list.filter(Boolean));

/** Triangular prism roof: axis along x, base on y=0, apex at y=height. */
function gable(len, depth, height) {
  const r = depth / 1.732;
  const g = new THREE.CylinderGeometry(r, r, len, 3, 1);
  g.rotateZ(Math.PI / 2); g.rotateX(-Math.PI / 2);
  const sy = height / (1.5 * r);
  g.scale(1, sy, 1);
  g.translate(0, 0.5 * r * sy, 0);
  return g;
}

/** Smooth noisy blob (rocks, bushes, foliage). */
function blob(r, detail, amp, seed, sy = 1) {
  let g = new THREE.IcosahedronGeometry(r, detail);
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = Math.sin(x * 3.1 + seed) * Math.cos(y * 2.7 + seed * 1.3) * Math.sin(z * 3.7 + seed * 0.7);
    const k = 1 + n * amp;
    p.setXYZ(i, x * k, y * k * sy, z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** Window quads on the 4 sides of a box. */
function windows(w, h, d, floors, cols, y0, fh, color, ww = 0.55, wh = 0.6, rng = Math.random, lit = 0.6) {
  const out = [];
  for (let f = 0; f < floors; f++) {
    for (const side of [0, 1, 2, 3]) {
      const span = side % 2 === 0 ? w : d;
      const n = Math.max(1, Math.round(cols * span / w));
      for (let c = 0; c < n; c++) {
        if (rng() > lit) continue;
        const q = new THREE.PlaneGeometry(span / n * ww, fh * wh);
        const off = -span / 2 + (c + 0.5) * span / n;
        const y = y0 + f * fh + fh * 0.5;
        if (side === 0) T(q, off, y, d / 2 + 0.02);
        else if (side === 1) T(R(q, 0, Math.PI / 2), w / 2 + 0.02, y, off);
        else if (side === 2) T(R(q, 0, Math.PI), off, y, -d / 2 - 0.02);
        else T(R(q, 0, -Math.PI / 2), -w / 2 - 0.02, y, off);
        const tint = 0.75 + rng() * 0.5;
        out.push(C(q, new THREE.Color(color).multiplyScalar(tint)));
      }
    }
  }
  return out.length ? M(out) : null;
}

function rngFor(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ------------------------------------------------------------------ shared pieces
function wheel(r, w) { const g = cyl(r, r, w, 14); R(g, 0, 0, Math.PI / 2); return g; }

function carGeo(body = 0xffffff, wrecked = false, rng = Math.random) {
  const P = [];
  P.push(C(T(rbox(1.9, 0.7, 4.2, 0.25), 0, 0.62, 0), body));
  P.push(C(T(rbox(1.7, 0.62, 2.2, 0.28), 0, 1.22, 0.25), body));
  P.push(C(T(rbox(1.72, 0.5, 2.0, 0.22), 0, 1.24, 0.25), 0x1a2230)); // glass
  for (const sx of [-1, 1]) for (const sz of [-1.35, 1.35]) P.push(C(T(wheel(0.36, 0.28), sx * 0.88, 0.36, sz), 0x141414));
  P.push(C(T(rbox(1.92, 0.18, 0.2, 0.06), 0, 0.42, 2.12), 0x3a3a3a));
  P.push(C(T(rbox(1.92, 0.18, 0.2, 0.06), 0, 0.42, -2.12), 0x3a3a3a));
  if (wrecked) {
    // soot + crumpled hood
    P.push(C(T(R(rbox(1.6, 0.25, 1.2, 0.1), 0.35, 0, 0.1), 0, 1.0, -1.5), 0x2a2a2a));
    for (let i = 0; i < 3; i++) P.push(C(T(blob(0.35, 1, 0.3, i + rng() * 9), (rng() - 0.5) * 1.4, 1.0, (rng() - 0.5) * 3), 0x262422));
  }
  const glow = M([C(T(box(0.35, 0.16, 0.05), -0.6, 0.72, -2.13), 0xfff2c0), C(T(box(0.35, 0.16, 0.05), 0.6, 0.72, -2.13), 0xfff2c0),
    C(T(box(0.3, 0.14, 0.05), -0.65, 0.72, 2.13), 0xff2020), C(T(box(0.3, 0.14, 0.05), 0.65, 0.72, 2.13), 0xff2020)]);
  return { geo: M(P), glow: wrecked ? null : glow, r: 2.4 };
}

function pineGeo(leaf = 0x2f7a4a, snow = false) {
  const P = [C(T(cyl(0.14, 0.2, 1.2, 8), 0, 0.6, 0), 0x5a3e2a)];
  for (let i = 0; i < 4; i++) {
    const r = 1.25 - i * 0.26, y = 1.0 + i * 0.72;
    P.push(C(T(cone(r, 1.3, 12), 0, y + 0.65, 0), new THREE.Color(leaf).multiplyScalar(0.85 + i * 0.08)));
    if (snow) P.push(C(T(cone(r * 0.72, 0.55, 12), 0, y + 1.08, 0), 0xf4f8ff));
  }
  return { geo: M(P), r: 1.2 };
}

function mountainGeo(color, snowCap = 0, seed = 1) {
  let g = new THREE.ConeGeometry(1, 1, 18, 6);
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const p = g.attributes.position;
  const cols = new Float32Array(p.count * 3);
  const base = new THREE.Color(color), snow = new THREE.Color(0xf6f9ff);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(z, x);
    const k = 1 + 0.18 * Math.sin(a * 3 + seed) + 0.1 * Math.sin(a * 7 + seed * 2) * (0.5 - y);
    p.setXYZ(i, x * k, y + 0.5, z * k);
    const h = y + 0.5;
    const c = snowCap && h > 1 - snowCap ? snow : base.clone().multiplyScalar(0.8 + h * 0.35);
    cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ builders
export const PROPS = {
  // ---------- industrial
  barrels: () => {
    const P = [];
    const cols = [0x2a6ab0, 0xc8402a, 0x3a8a3a];
    [[0, 0], [0.75, 0.2], [0.3, -0.7]].forEach(([x, z], i) => {
      P.push(C(T(cyl(0.34, 0.34, 0.95, 14), x, 0.475, z), cols[i]));
      P.push(C(T(cyl(0.355, 0.355, 0.06, 14), x, 0.3, z), 0x2a2a2a));
      P.push(C(T(cyl(0.355, 0.355, 0.06, 14), x, 0.7, z), 0x2a2a2a));
    });
    return { geo: M(P), r: 1.0 };
  },
  pallets: () => {
    const P = [];
    for (let k = 0; k < 3; k++) {
      for (let i = 0; i < 5; i++) P.push(C(T(box(1.2, 0.05, 0.16), 0, 0.14 + k * 0.17, -0.5 + i * 0.25), 0xb08a5a));
      for (const x of [-0.5, 0, 0.5]) P.push(C(T(box(0.12, 0.1, 1.15), x, 0.06 + k * 0.17, 0), 0x8a6a40));
    }
    P.push(C(T(rbox(1.0, 0.6, 1.0, 0.05), 0, 0.82, 0), 0xc9b48a));
    return { geo: M(P), r: 0.9 };
  },
  cones: () => {
    const P = [];
    for (const [x, z] of [[0, 0], [0.8, 0.4], [-0.5, 0.7]]) {
      P.push(C(T(box(0.5, 0.05, 0.5), x, 0.025, z), 0x222222));
      P.push(C(T(cone(0.18, 0.62, 14), x, 0.36, z), 0xff6a1a));
      P.push(C(T(cyl(0.1, 0.13, 0.1, 14), x, 0.42, z), 0xffffff));
    }
    return { geo: M(P), r: 0.9 };
  },
  wreck: (rng) => carGeo([0x6a5a4a, 0x4a5560, 0x7a3a2a, 0x5a6a50][Math.floor(rng() * 4)], true, rng),
  car: (rng) => carGeo(0xffffff, false, rng),
  lamp: () => {
    const P = [C(T(cyl(0.08, 0.12, 4.6, 10), 0, 2.3, 0), 0x3a3e46), C(T(rbox(1.4, 0.1, 0.12, 0.04), -0.65, 4.55, 0), 0x3a3e46), C(T(rbox(0.5, 0.14, 0.3, 0.06), -1.25, 4.5, 0), 0x2e3238)];
    return { geo: M(P), glow: C(T(box(0.4, 0.04, 0.22), -1.25, 4.42, 0), 0xffffff), r: 0.5, lamp: true };
  },
  fence: () => {
    const P = [];
    for (let i = 0; i < 4; i++) P.push(C(T(cyl(0.05, 0.05, 1.8, 8), -2.4 + i * 1.6, 0.9, 0), 0x7a7e86));
    for (const y of [0.25, 0.9, 1.6]) P.push(C(T(R(cyl(0.025, 0.025, 4.8, 6), 0, 0, Math.PI / 2), 0, y, 0), 0x8a8e96));
    for (let i = 0; i < 12; i++) P.push(C(T(R(box(0.02, 1.6, 0.02), 0, 0, 0.6), -2.2 + i * 0.4, 0.95, 0), 0x9a9ea6));
    return { geo: M(P), r: 2.5 };
  },
  forklift: () => {
    const P = [C(T(rbox(1.2, 0.9, 1.8, 0.15), 0, 0.75, 0), 0xf2b220), C(T(rbox(1.1, 0.12, 1.0, 0.05), 0, 2.0, 0.2), 0x2a2a2a)];
    for (const x of [-0.5, 0.5]) { P.push(C(T(box(0.08, 1.7, 0.08), x, 1.15, 0.65), 0x2a2a2a)); P.push(C(T(box(0.08, 1.6, 0.08), x, 1.2, -0.95), 0x3a3a3a)); P.push(C(T(box(0.14, 0.06, 1.1), x * 0.7, 0.12, -1.5), 0x5a5a5a)); }
    for (const x of [-0.55, 0.55]) for (const z of [-0.55, 0.6]) P.push(C(T(wheel(0.3, 0.25), x, 0.3, z), 0x141414));
    return { geo: M(P), r: 1.4 };
  },
  container: (rng) => {
    const cols = [0xc84a2a, 0x2a6aa8, 0x3a8a4a, 0xd8a020, 0x8a8a8a, 0x6a3a7a];
    const P = [];
    const stack = 1 + Math.floor(rng() * 3);
    for (let k = 0; k < stack; k++) {
      const c = cols[Math.floor(rng() * cols.length)];
      const ry = (rng() - 0.5) * 0.15;
      const g = box(2.5, 2.6, 6.1);
      P.push(C(T(R(g, 0, ry), 0, 1.3 + k * 2.62, 0), c));
      for (let i = 0; i < 9; i++) P.push(C(T(R(box(2.56, 2.3, 0.08), 0, ry), 0, 1.3 + k * 2.62, -2.8 + i * 0.7), new THREE.Color(c).multiplyScalar(0.8)));
    }
    return { geo: M(P), r: 3.4 };
  },
  warehouse: (rng) => {
    const w = 14 + rng() * 8, d = 12 + rng() * 10, h = 6 + rng() * 3;
    const P = [C(T(box(w, h, d), 0, h / 2, 0), 0xb8b0a0)];
    const roof = new THREE.CylinderGeometry(d / 2, d / 2, w, 16, 1, false, 0, Math.PI); R(roof, 0, 0, Math.PI / 2); S(roof, 1, 0.35, 1);
    P.push(C(T(roof, 0, h, 0), 0x8a5a3a));
    for (let i = 0; i < 3; i++) P.push(C(T(box(3.2, 4, 0.1), -w / 3 + i * w / 3, 2, d / 2 + 0.05), 0x5a6a7a));
    P.push(C(T(box(w + 0.1, 0.4, d + 0.1), 0, h - 0.4, 0), 0x8a8478));
    const glow = windows(w, h, d, 1, 6, h - 2.4, 1.6, 0xffd890, 0.6, 0.5, rng, 0.5);
    return { geo: M(P), glow, r: Math.max(w, d) / 2 + 1 };
  },
  tank: () => {
    const P = [C(T(cyl(3, 3, 6, 20), 0, 3, 0), 0xd8d8d0), C(T(S(sph(3, 20, 10), 1, 0.35, 1), 0, 6, 0), 0xc8c8c0)];
    for (let i = 0; i < 3; i++) P.push(C(T(cyl(3.03, 3.03, 0.15, 20), 0, 1.5 + i * 1.6, 0), 0x9a9a92));
    P.push(C(T(R(box(0.12, 7, 0.12), 0, 0, 0), 3.1, 3.5, 0), 0x6a6a6a));
    return { geo: M(P), r: 3.4 };
  },
  pipes: () => {
    const P = [];
    for (let i = 0; i < 3; i++) P.push(C(T(R(cyl(0.35 - i * 0.05, 0.35 - i * 0.05, 14, 12), Math.PI / 2), i * 0.9 - 0.9, 1.6 + i * 0.3, 0), [0x9aa2aa, 0xc8a030, 0x7a8a9a][i]));
    for (const z of [-6, 0, 6]) { P.push(C(T(box(3.2, 0.2, 0.3), 0, 2.4, z), 0x5a5a5a)); for (const x of [-1.5, 1.5]) P.push(C(T(box(0.2, 2.4, 0.2), x, 1.2, z), 0x5a5a5a)); }
    return { geo: M(P), r: 7 };
  },
  chimney: (rng) => {
    const h = 30 + rng() * 25;
    const P = [C(T(cyl(1.8, 2.6, h, 16), 0, h / 2, 0), 0x9a6a5a)];
    for (let i = 0; i < 3; i++) P.push(C(T(cyl(1.85 + i * 0.05, 1.85 + i * 0.05, 2, 16), 0, h - 2 - i * 5, 0), i % 2 ? 0xffffff : 0xd8302a));
    const glow = C(T(cyl(0.3, 0.3, 0.6, 8), 0, h + 0.3, 0), 0xff3030);
    return { geo: M(P), glow, r: 3, smoke: h };
  },
  factory: (rng) => {
    const w = 30 + rng() * 20, h = 12 + rng() * 10, d = 20;
    const P = [C(T(box(w, h, d), 0, h / 2, 0), 0x8a7e72)];
    for (let i = 0; i < 4; i++) { const g = new THREE.CylinderGeometry(0, 4, 4, 4, 1); R(g, 0, Math.PI / 4); P.push(C(T(S(g, 1, 1, 1.4), -w / 2 + 4 + i * (w - 8) / 3, h + 2, 0), 0x6a5e52)); }
    P.push(C(T(cyl(1.2, 1.6, 18, 12), w / 3, h + 9, 4), 0x7a6a5e));
    const glow = windows(w, h, d, 2, 8, 2, 4.5, 0xffc870, 0.5, 0.5, rng, 0.45);
    return { geo: M(P), glow, r: w / 2, smoke: h + 18 };
  },
  crane: () => {
    const P = [];
    for (let i = 0; i < 10; i++) P.push(C(T(box(1.4, 3.6, 1.4), 0, 1.8 + i * 3.6, 0), i % 2 ? 0xf0b020 : 0xd89a10));
    P.push(C(T(box(26, 1.2, 1.2), 6, 37, 0), 0xf0b020), C(T(box(4, 2.2, 2.2), -6, 37, 0), 0x6a6a6a), C(T(box(1.6, 1.8, 1.6), 0, 39, 0), 0x3a5a8a));
    P.push(C(T(cyl(0.04, 0.04, 14, 4), 14, 30, 0), 0x2a2a2a), C(T(rbox(1.5, 1.5, 3, 0.1), 14, 22.5, 0), 0x2a6aa8));
    return { geo: M(P), glow: C(T(sph(0.4, 8, 6), 19, 37.8, 0), 0xff3030), r: 4 };
  },
  // ---------- suburbs
  hedge: (rng) => ({ geo: M([C(T(S(blob(1, 2, 0.12, rng() * 9), 1.6, 0.6, 0.6), 0, 0.6, 0), 0x3f8a3a)]), r: 1.6 }),
  mailbox: () => ({ geo: M([C(T(box(0.1, 1.0, 0.1), 0, 0.5, 0), 0x6a4a30), C(T(rbox(0.3, 0.3, 0.5, 0.12), 0, 1.1, 0), 0x2a5ad8), C(T(box(0.04, 0.2, 0.12), 0.17, 1.25, 0.1), 0xe83030)]), r: 0.4 }),
  picket: () => {
    const P = [];
    for (let i = 0; i < 10; i++) { P.push(C(T(box(0.12, 0.9, 0.05), -2.25 + i * 0.5, 0.45, 0), 0xf8f8f8)); P.push(C(T(R(box(0.085, 0.085, 0.05), 0, 0, Math.PI / 4), -2.25 + i * 0.5, 0.92, 0), 0xf8f8f8)); }
    for (const y of [0.3, 0.7]) P.push(C(T(box(5, 0.08, 0.04), 0, y, -0.04), 0xeeeeee));
    return { geo: M(P), r: 2.5 };
  },
  roundtree: (rng) => {
    const P = [C(T(cyl(0.18, 0.26, 2.0, 8), 0, 1.0, 0), 0x6a4a30)];
    const leaf = [0x4f9a3a, 0x5aa840, 0x3f8a3a, 0x7aa83a][Math.floor(rng() * 4)];
    P.push(C(T(blob(1.5, 2, 0.15, rng() * 9), 0, 2.9, 0), leaf));
    P.push(C(T(blob(1.0, 1, 0.15, rng() * 9), 0.9, 2.5, 0.3), new THREE.Color(leaf).multiplyScalar(0.9)));
    P.push(C(T(blob(1.0, 1, 0.15, rng() * 9), -0.8, 2.6, -0.4), new THREE.Color(leaf).multiplyScalar(1.08)));
    return { geo: M(P), r: 1.8 };
  },
  hydrant: () => ({ geo: M([C(T(cyl(0.16, 0.2, 0.6, 10), 0, 0.3, 0), 0xe83030), C(T(sph(0.17, 10, 6), 0, 0.62, 0), 0xe83030), C(T(R(cyl(0.07, 0.07, 0.5, 8), 0, 0, Math.PI / 2), 0, 0.45, 0), 0xd82020)]), r: 0.4 }),
  house: (rng) => {
    const w = 7 + rng() * 3, d = 6 + rng() * 2, h = 3.2 + (rng() < 0.4 ? 2.8 : 0);
    const wall = [0xf4ead8, 0xd8e6f0, 0xf0d8c8, 0xe0f0d8, 0xf8f0b8][Math.floor(rng() * 5)];
    const roofC = [0x8a3a2a, 0x3a3e4a, 0x5a3a2a, 0x2a4a6a][Math.floor(rng() * 4)];
    const P = [C(T(box(w, h, d), 0, h / 2, 0), wall)];
    P.push(C(T(gable(w + 0.6, d + 0.8, d * 0.42), 0, h, 0), roofC));
    P.push(C(T(box(1.1, 2.0, 0.1), w * 0.2, 1.0, d / 2 + 0.05), 0x7a4a2a));
    P.push(C(T(box(0.7, 1.4, 0.7), -w * 0.3, h + d * 0.4, -d * 0.15), 0x9a5a4a));
    const glow = windows(w, h, d, h > 4 ? 2 : 1, 3, 0.6, 2.6, 0xffe0a0, 0.45, 0.45, rng, 0.85);
    return { geo: M(P), glow, r: Math.max(w, d) / 2 + 1.2 };
  },
  hills: (rng) => ({ geo: S(mountainGeo(0x5f9a4a, 0, rng() * 9), 50 + rng() * 40, 18 + rng() * 14, 50 + rng() * 40), r: 60 }),
  watertower: () => {
    const P = [C(T(S(sph(4, 16, 10), 1, 0.7, 1), 0, 18, 0), 0xd8dce4)];
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.78; P.push(C(T(R(cyl(0.25, 0.25, 16, 6), 0, 0, 0), Math.cos(a) * 2.5, 8, Math.sin(a) * 2.5), 0x9aa0aa)); }
    return { geo: M(P), r: 4 };
  },
  // ---------- beach
  umbrella: (rng) => {
    const c = [0xff5a5a, 0x2ea0ff, 0xffc02e, 0x2ee0a0][Math.floor(rng() * 4)];
    const top = new THREE.ConeGeometry(1.4, 0.55, 12, 1, true);
    return { geo: M([C(T(cyl(0.04, 0.04, 2.3, 6), 0, 1.15, 0), 0xf0f0f0), C(T(top, 0, 2.3, 0), c), C(T(R(box(0.7, 0.04, 1.6), 0, 0.4, 0), 0.9, 0.2, 0.4), 0xffffff)]), r: 1.4 };
  },
  palm: (rng) => {
    const P = [];
    const lean = (rng() - 0.5) * 0.5;
    for (let i = 0; i < 6; i++) P.push(C(T(cyl(0.16 - i * 0.012, 0.19 - i * 0.012, 0.75, 9), i * i * 0.035 * Math.sign(lean || 1), 0.37 + i * 0.72, 0), i % 2 ? 0x9a7048 : 0x8a6038));
    const top = 4.4, tx = 25 * 0.035 * Math.sign(lean || 1);
    for (let k = 0; k < 8; k++) {
      const leaf = S(sph(1, 10, 6), 0.32, 0.06, 1.25);
      T(leaf, 0, 0, 1.1); R(leaf, 0.5 + rng() * 0.25, (k / 8) * Math.PI * 2 + rng() * 0.3);
      P.push(C(T(leaf, tx, top, 0), k % 2 ? 0x3aa04a : 0x2f8a40));
    }
    P.push(C(T(sph(0.18, 8, 6), tx + 0.2, top - 0.25, 0.1), 0x6a4a2a), C(T(sph(0.18, 8, 6), tx - 0.15, top - 0.3, -0.1), 0x6a4a2a));
    return { geo: M(P), r: 1.3 };
  },
  chair: () => ({ geo: M([C(T(R(box(0.6, 0.05, 1.5), 0, 0, 0), 0, 0.35, 0), 0x2ea0ff), C(T(R(box(0.6, 0.05, 0.8), -0.7, 0, 0), 0, 0.62, -0.95), 0x2ea0ff), C(T(box(0.6, 0.3, 0.05), 0, 0.17, 0.7), 0xffffff), C(T(box(0.6, 0.3, 0.05), 0, 0.17, -0.7), 0xffffff)]), r: 1 }),
  surfboard: (rng) => ({ geo: M([C(T(R(S(sph(1, 12, 6), 0.32, 0.06, 1.15), -1.2, 0, 0.15), 0, 1.0, 0), [0xff6a2a, 0x2ad0ff, 0xffe02a][Math.floor(rng() * 3)])]), r: 0.6 }),
  rock: (rng) => ({ geo: M([C(T(blob(0.9, 1, 0.25, rng() * 9, 0.7), 0, 0.3, 0), 0x9a948a), C(T(blob(0.5, 1, 0.25, rng() * 9, 0.7), 0.8, 0.15, 0.3), 0x8a847a)]), r: 1.2 }),
  lifebuoy: () => ({ geo: M([C(T(cyl(0.06, 0.06, 1.6, 6), 0, 0.8, 0), 0xf0f0f0), C(T(tor(0.32, 0.09, 8, 16), 0, 1.3, 0.08), 0xff3a2a)]), r: 0.5 }),
  hut: (rng) => {
    const c = [0x2ea0d8, 0xff8a5a, 0xf0d040, 0x5ad08a][Math.floor(rng() * 4)];
    const P = [C(T(box(3, 2.4, 2.6), 0, 1.2, 0), 0xf8f0e0)];
    for (let i = 0; i < 5; i++) P.push(C(T(box(0.3, 2.42, 2.62), -1.2 + i * 0.6, 1.2, 0), c));
    P.push(C(T(gable(3.4, 3.0, 1.1), 0, 2.4, 0), 0xc8a060));
    return { geo: M(P), r: 2.2 };
  },
  lifeguard: () => {
    const P = [];
    for (const x of [-0.8, 0.8]) for (const z of [-0.8, 0.8]) P.push(C(T(cyl(0.08, 0.1, 2.5, 6), x, 1.25, z), 0xf0f0f0));
    P.push(C(T(box(2.2, 1.4, 2.2), 0, 3.2, 0), 0xff3a2a), C(T(box(2.6, 0.12, 2.6), 0, 4.0, 0), 0xffffff), C(T(box(2.4, 0.1, 2.4), 0, 2.5, 0), 0xc8a070));
    return { geo: M(P), r: 1.8 };
  },
  hotel: (rng) => {
    const w = 18 + rng() * 10, h = 20 + rng() * 22, d = 12;
    const c = [0xf4f0e8, 0xf0e0d0, 0xe0eef4][Math.floor(rng() * 3)];
    const P = [C(T(box(w, h, d), 0, h / 2, 0), c)];
    for (let f = 0; f < h / 3.2 - 1; f++) P.push(C(T(box(w + 0.6, 0.15, d + 0.8), 0, 3.2 + f * 3.2, 0), 0xffffff));
    const glow = windows(w, h, d, Math.floor(h / 3.2) - 1, 8, 1, 3.2, 0xfff0c0, 0.6, 0.55, rng, 0.55);
    return { geo: M(P), glow, r: w / 2 + 1 };
  },
  // ---------- desert
  cactus: (rng) => {
    const h = 2.2 + rng() * 1.8, P = [];
    const cap = (r, l) => new THREE.CapsuleGeometry(r, l, 4, 10);
    P.push(C(T(cap(0.3, h), 0, h / 2 + 0.3, 0), 0x4a8a3a));
    for (const s of [-1, 1]) {
      if (rng() < 0.25) continue;
      const y = h * (0.35 + rng() * 0.3), l = 0.6 + rng() * 0.6;
      P.push(C(T(R(cap(0.2, 0.6), 0, 0, Math.PI / 2), s * 0.55, y, 0), 0x4a8a3a));
      P.push(C(T(cap(0.2, l), s * 0.85, y + l / 2 + 0.1, 0), 0x55963f));
    }
    return { geo: M(P), r: 1.1 };
  },
  bush: (rng) => ({ geo: M([C(T(S(blob(0.6, 1, 0.3, rng() * 9), 1, 0.7, 1), 0, 0.35, 0), 0x8a8a4a), C(T(S(blob(0.4, 1, 0.3, rng() * 9), 1, 0.7, 1), 0.5, 0.25, 0.2), 0x7a7a3a)]), r: 0.8 }),
  skull: () => ({ geo: M([C(T(S(sph(0.35, 12, 8), 1, 0.85, 1.2), 0, 0.3, 0), 0xf0e8d8), C(T(R(new THREE.CapsuleGeometry(0.05, 0.9, 3, 6), 0, 0, 0.6), 0.5, 0.4, -0.1), 0xe8e0d0), C(T(R(new THREE.CapsuleGeometry(0.05, 0.9, 3, 6), 0, 0, -0.6), -0.5, 0.4, -0.1), 0xe8e0d0)]), r: 0.7 }),
  sign: () => ({ geo: M([C(T(box(0.1, 2.2, 0.1), 0, 1.1, 0), 0x6a6a6a), C(T(R(box(0.9, 0.9, 0.05), 0, 0, Math.PI / 4), 0, 2.2, 0.06), 0xf0c020), C(T(R(box(0.6, 0.6, 0.06), 0, 0, Math.PI / 4), 0, 2.2, 0.07), 0x2a2a2a)]), r: 0.5 }),
  mesa_small: (rng) => {
    const P = [];
    let r = 4 + rng() * 3, y = 0;
    for (let i = 0; i < 3; i++) { const h = 1.5 + rng() * 2; P.push(C(T(cyl(r * 0.92, r, h, 9), 0, y + h / 2, 0), [0xc8743a, 0xd88a4a, 0xb8643a][i])); y += h; r *= 0.88; }
    return { geo: M(P), r: 7 };
  },
  gasstation: () => {
    const P = [C(T(box(8, 0.4, 5), 0, 4.2, 0), 0xf0f0f0), C(T(box(8.1, 0.3, 5.1), 0, 3.9, 0), 0xe83030)];
    for (const x of [-3, 3]) P.push(C(T(cyl(0.2, 0.2, 4, 8), x, 2, 0), 0xe0e0e0));
    for (const x of [-1.2, 1.2]) P.push(C(T(rbox(0.7, 1.5, 0.5, 0.1), x, 0.75, 0), 0xe83030));
    P.push(C(T(box(6, 3.2, 4), 0, 1.6, -6), 0xe8dcc8));
    return { geo: M(P), glow: C(T(box(7.6, 0.08, 4.6), 0, 3.73, 0), 0xffffff), r: 6 };
  },
  billboard: (rng) => {
    const c = [0xff5a3a, 0x3a8aff, 0xf0c020][Math.floor(rng() * 3)];
    return { geo: M([C(T(box(0.4, 6, 0.4), -3, 3, 0), 0x5a5a5a), C(T(box(0.4, 6, 0.4), 3, 3, 0), 0x5a5a5a), C(T(box(8, 3.5, 0.3), 0, 7, 0), 0xf0f0f0), C(T(box(7.4, 2.9, 0.1), 0, 7, 0.16), c)]), glow: C(T(box(7.6, 0.1, 0.1), 0, 8.9, 0.4), 0xffffff), r: 4.2 };
  },
  mesa: (rng) => {
    const P = [];
    let r = 25 + rng() * 25, y = 0;
    const cols = [0xc8743a, 0xd88a4a, 0xb8643a, 0xe09a5a];
    for (let i = 0; i < 4; i++) { const h = 6 + rng() * 8; P.push(C(T(cyl(r * 0.9, r, h, 12), 0, y + h / 2, 0), cols[i])); y += h; r *= 0.9; }
    return { geo: M(P), r: 50 };
  },
  butte: (rng) => {
    const h = 30 + rng() * 25;
    return { geo: M([C(T(cyl(6, 9, h, 10), 0, h / 2, 0), 0xc8743a), C(T(cyl(14, 18, 6, 10), 0, 3, 0), 0xb8643a)]), r: 18 };
  },
  // ---------- forest
  pine: (rng) => pineGeo([0x2f6a40, 0x2a5e3a, 0x3a7a4a][Math.floor(rng() * 3)]),
  snowpine: () => pineGeo(0x2f6a4a, true),
  log: () => ({ geo: M([C(T(R(cyl(0.35, 0.35, 3.2, 12), 0, 0, Math.PI / 2), 0, 0.35, 0), 0x6a4a30), C(T(R(cyl(0.3, 0.3, 3.22, 12), 0, 0, Math.PI / 2), 0, 0.35, 0), 0xb08a5a)]), r: 1.6 }),
  mushroom: () => {
    const P = [];
    for (const [x, z, s] of [[0, 0, 1], [0.5, 0.3, 0.6], [-0.4, 0.4, 0.75]]) {
      P.push(C(T(cyl(0.08 * s, 0.11 * s, 0.5 * s, 8), x, 0.25 * s, z), 0xf0e8d8));
      P.push(C(T(S(sph(0.3 * s, 12, 6, ), 1, 0.55, 1), x, 0.52 * s, z), 0xe83a3a));
    }
    return { geo: M(P), glow: M([[0.1, 0.62, 0.15], [-0.12, 0.6, -0.1]].map(([x, y, z]) => C(T(sph(0.05, 6, 4), x, y, z), 0xfff0c0))), r: 0.7 };
  },
  stump: () => ({ geo: M([C(T(cyl(0.45, 0.6, 0.6, 12), 0, 0.3, 0), 0x6a4a30), C(T(cyl(0.44, 0.44, 0.02, 12), 0, 0.61, 0), 0xc8a070)]), r: 0.7 }),
  cabin: (rng) => {
    const P = [];
    for (let i = 0; i < 7; i++) { P.push(C(T(R(cyl(0.22, 0.22, 6, 8), 0, 0, Math.PI / 2), 0, 0.22 + i * 0.42, 2), 0x7a5232)); P.push(C(T(R(cyl(0.22, 0.22, 6, 8), 0, 0, Math.PI / 2), 0, 0.22 + i * 0.42, -2), 0x7a5232)); P.push(C(T(R(cyl(0.22, 0.22, 4.4, 8), Math.PI / 2), 2.8, 0.22 + i * 0.42, 0), 0x6a4628)); P.push(C(T(R(cyl(0.22, 0.22, 4.4, 8), Math.PI / 2), -2.8, 0.22 + i * 0.42, 0), 0x6a4628)); }
    P.push(C(T(gable(6.8, 5.2, 1.9), 0, 2.9, 0), 0x3a2a1e));
    return { geo: M(P), glow: windows(5.6, 3, 4, 1, 2, 0.7, 2.0, 0xffb860, 0.4, 0.5, rng, 0.9), r: 4 };
  },
  forestmountain: (rng) => ({ geo: S(mountainGeo(0x2f4a3a, 0.15, rng() * 9), 55 + rng() * 40, 40 + rng() * 30, 55 + rng() * 40), r: 70 }),
  // ---------- downtown
  trafficlight: () => ({ geo: M([C(T(cyl(0.08, 0.1, 4, 8), 0, 2, 0), 0x2a2e34), C(T(box(3, 0.12, 0.12), -1.5, 4, 0), 0x2a2e34), C(T(rbox(0.4, 1.1, 0.35, 0.08), -2.8, 3.5, 0), 0x1a1c20)]),
    glow: M([C(T(sph(0.11, 8, 6), -2.8, 3.85, -0.18), 0xff2a2a), C(T(sph(0.11, 8, 6), -2.8, 3.5, -0.18), 0x3a3a10), C(T(sph(0.11, 8, 6), -2.8, 3.15, -0.18), 0x103a10)]), r: 0.5 }),
  bus: () => {
    const P = [C(T(rbox(2.5, 2.6, 10, 0.3), 0, 1.65, 0), 0xf0c020), C(T(box(2.52, 0.9, 9.4), 0, 2.15, 0), 0x1a2230), C(T(box(2.54, 0.2, 10.02), 0, 0.9, 0), 0x2a2a2a)];
    for (const x of [-1.1, 1.1]) for (const z of [-3.5, 3.2]) P.push(C(T(wheel(0.5, 0.35), x, 0.5, z), 0x141414));
    return { geo: M(P), r: 5 };
  },
  barrier: () => {
    const sh = new THREE.Shape(); sh.moveTo(-0.6, 0); sh.lineTo(0.6, 0); sh.lineTo(0.25, 0.3); sh.lineTo(0.15, 0.85); sh.lineTo(-0.15, 0.85); sh.lineTo(-0.25, 0.3); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: 3, bevelEnabled: false }); g.translate(0, 0, -1.5);
    return { geo: M([C(g, 0xd8d4cc), C(T(box(0.32, 0.12, 3.01), 0, 0.6, 0), 0xe83030)]), r: 1.6 };
  },
  building: (rng) => {
    const w = 10 + rng() * 6, d = 10 + rng() * 6, h = 12 + rng() * 16;
    const c = [0x8a8e9a, 0xb8a890, 0x9a7a6a, 0x6a7a8a, 0xc8c0b0][Math.floor(rng() * 5)];
    const P = [C(T(box(w, h, d), 0, h / 2, 0), c), C(T(box(w + 0.4, 0.6, d + 0.4), 0, h, 0), new THREE.Color(c).multiplyScalar(0.8)), C(T(box(w + 0.2, 3, d + 0.2), 0, 1.5, 0), 0x3a3e46)];
    P.push(C(T(box(2, 1.6, 2), w / 4, h + 1, -d / 4), 0x6a6a6a));
    const glow = windows(w, h, d, Math.floor((h - 3) / 3), 5, 3, 3, 0xffe6a8, 0.55, 0.55, rng, 0.5);
    return { geo: M(P), glow, r: Math.max(w, d) / 2 + 1 };
  },
  skyscraper: (rng) => {
    const w = 14 + rng() * 10, d = 14 + rng() * 10, h = 45 + rng() * 70;
    const c = [0x5a6a80, 0x3a4a60, 0x7a8698, 0x4a5a6a, 0x8a96a8][Math.floor(rng() * 5)];
    const P = [C(T(box(w, h, d), 0, h / 2, 0), c), C(T(box(w * 0.7, h * 0.15, d * 0.7), 0, h + h * 0.075, 0), new THREE.Color(c).multiplyScalar(0.9))];
    P.push(C(T(cyl(0.2, 0.3, 10, 6), 0, h * 1.15 + 5, 0), 0x9a9a9a));
    const glow = M([windows(w, h, d, Math.floor(h / 4) - 1, 6, 2, 4, 0xbfe0ff, 0.6, 0.5, rng, 0.42), C(T(sph(0.5, 8, 6), 0, h * 1.15 + 10, 0), 0xff2020)].filter(Boolean));
    return { geo: M(P), glow, r: Math.max(w, d) / 2 + 2 };
  },
  // ---------- hospital
  hazbarrel: () => {
    const P = [];
    for (const [x, z] of [[0, 0], [0.75, 0.1], [0.35, 0.7]]) { P.push(C(T(cyl(0.34, 0.34, 0.95, 14), x, 0.475, z), 0xf0c020)); P.push(C(T(cyl(0.355, 0.355, 0.12, 14), x, 0.5, z), 0x1a1a1a)); }
    return { geo: M(P), glow: C(T(sph(0.2, 8, 6), 0.75, 0.97, 0.1), 0x8aff4a), r: 1 };
  },
  tent: () => {
    const g = R(gable(5, 4.2, 2.6), 0, Math.PI / 2);
    return { geo: M([C(g, 0xf0f0ec), C(T(box(1, 1, 0.05), 0, 1.4, 2.52), 0xe83030), C(T(box(0.3, 1.6, 0.06), 0, 1.4, 2.54), 0xffffff), C(T(box(1.2, 0.3, 0.06), 0, 1.6, 2.54), 0xffffff)]), r: 2.8 };
  },
  ambulance: () => {
    const P = [C(T(rbox(2.2, 2.4, 4.2, 0.2), 0, 1.6, 0.6), 0xf8f8f8), C(T(rbox(2.1, 1.5, 1.8, 0.2), 0, 1.15, -2.2), 0xf8f8f8), C(T(box(2.12, 0.7, 1.0), 0, 1.6, -2.3), 0x1a2230), C(T(box(2.22, 0.3, 4.22), 0, 1.0, 0.6), 0xe83030)];
    for (const x of [-0.95, 0.95]) for (const z of [-2, 1.8]) P.push(C(T(wheel(0.42, 0.3), x, 0.42, z), 0x141414));
    return { geo: M(P), glow: M([C(T(box(0.5, 0.2, 0.3), -0.6, 2.9, -0.8), 0xff2020), C(T(box(0.5, 0.2, 0.3), 0.6, 2.9, -0.8), 0x2060ff)]), r: 3 };
  },
  hospital: (rng) => {
    const w = 24 + rng() * 10, d = 14, h = 14 + rng() * 10;
    const P = [C(T(box(w, h, d), 0, h / 2, 0), 0xf2f4f2), C(T(box(w + 0.4, 0.6, d + 0.4), 0, h, 0), 0xc8d0d0), C(T(box(8, 4, 3), 0, 2, d / 2 + 1.5), 0xe8ecec)];
    P.push(C(T(box(3, 0.9, 0.2), 0, h - 3, d / 2 + 0.12), 0xe83030), C(T(box(0.9, 3, 0.2), 0, h - 3, d / 2 + 0.12), 0xe83030));
    const glow = M([windows(w, h, d, Math.floor(h / 3.5) - 1, 9, 2, 3.5, 0xd8f4ff, 0.55, 0.45, rng, 0.55), C(T(box(3.1, 1, 0.1), 0, h - 3, d / 2 + 0.25), 0xff3030), C(T(box(1, 3.1, 0.1), 0, h - 3, d / 2 + 0.25), 0xff3030)].filter(Boolean));
    return { geo: M(P), glow, r: w / 2 + 1 };
  },
  // ---------- arctic
  ice: (rng) => ({ geo: M([0, 1, 2].map((i) => C(T(R(S(new THREE.OctahedronGeometry(0.6 + rng() * 0.5, 0), 0.6, 1.6 + rng(), 0.6), (rng() - 0.5) * 0.5, rng() * 3, (rng() - 0.5) * 0.6), (rng() - 0.5) * 1.2, 0.6, (rng() - 0.5) * 1.2), i % 2 ? 0xbfe6ff : 0x9ad4f8))), r: 1.2 }),
  crates: () => ({ geo: M([C(T(rbox(1, 1, 1, 0.06), 0, 0.5, 0), 0x6a7a4a), C(T(rbox(1, 1, 1, 0.06), 1.05, 0.5, 0.1), 0x5a6a3a), C(T(rbox(1, 1, 1, 0.06), 0.5, 1.5, 0.05), 0x6a7a4a), C(T(box(1.02, 0.2, 1.02), 0, 0.5, 0), 0xf4f8ff)]), r: 1.2 }),
  snowman: () => ({ geo: M([C(T(sph(0.55, 12, 8), 0, 0.5, 0), 0xf8fbff), C(T(sph(0.4, 12, 8), 0, 1.25, 0), 0xf8fbff), C(T(sph(0.28, 12, 8), 0, 1.8, 0), 0xf8fbff), C(T(R(cone(0.06, 0.3, 8), Math.PI / 2), 0, 1.8, 0.35), 0xff7a1a), C(T(cyl(0.22, 0.22, 0.3, 10), 0, 2.15, 0), 0x1a1a1a)]), r: 0.7 }),
  quonset: () => {
    const g = new THREE.CylinderGeometry(3, 3, 10, 16, 1, false, 0, Math.PI); R(g, Math.PI / 2, 0, Math.PI / 2);
    return { geo: M([C(T(g, 0, 0, 0), 0x8a9a7a), C(T(box(6.02, 0.5, 10.02), 0, 0.25, 0), 0x6a7a5a), C(T(S(sph(3, 16, 8, ), 1, 0.25, 1.8), 0, 2.9, 0), 0xf4f8ff)]), glow: C(T(box(1.4, 0.8, 0.1), 0, 1.6, 5.02), 0xffd890), r: 5.5 };
  },
  radar: () => {
    const dish = new THREE.SphereGeometry(3, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.3); R(dish, -0.9);
    return { geo: M([C(T(cyl(0.4, 0.8, 6, 10), 0, 3, 0), 0xc8ccd0), C(T(dish, 0, 7.5, 0), 0xf0f2f4), C(T(R(cyl(0.08, 0.08, 2.4, 6), -0.9), 0, 7.9, 0.9), 0x8a8e94)]), glow: C(T(sph(0.25, 8, 6), 0, 9.4, 1.6), 0xff3030), r: 3 };
  },
  fueltank: () => ({ geo: M([C(T(R(new THREE.CapsuleGeometry(1.5, 5, 6, 14), 0, 0, Math.PI / 2), 0, 2.2, 0), 0xe8e8e0), C(T(box(0.4, 0.7, 2.4), -2, 0.35, 0), 0x5a5a5a), C(T(box(0.4, 0.7, 2.4), 2, 0.35, 0), 0x5a5a5a), C(T(box(5, 0.5, 0.2), 0, 2.2, 1.52), 0xe83030)]), r: 4 }),
  snowmountain: (rng) => ({ geo: S(mountainGeo(0x7a8a9a, 0.45, rng() * 9), 60 + rng() * 50, 55 + rng() * 40, 60 + rng() * 50), r: 80 }),
  // ---------- volcano
  lavarock: (rng) => ({ geo: M([C(T(blob(0.9, 1, 0.3, rng() * 9, 0.8), 0, 0.4, 0), 0x2a2220), C(T(blob(0.5, 1, 0.3, rng() * 9, 0.8), 0.9, 0.2, 0.3), 0x3a2a26)]), glow: C(T(S(sph(0.25, 6, 4), 1.6, 0.2, 1), 0.3, 0.05, 0.9), 0xff6a10), r: 1.3 }),
  deadtree: (rng) => {
    const P = [C(T(cyl(0.12, 0.22, 3, 6), 0, 1.5, 0), 0x2a2220)];
    for (let i = 0; i < 4; i++) { const g = cyl(0.04, 0.09, 1.4, 5); T(g, 0, 0.7, 0); R(g, 0, i * 1.6 + rng(), 0.7 + rng() * 0.4); P.push(C(T(g, 0, 1.6 + i * 0.35, 0), 0x2a2220)); }
    return { geo: M(P), r: 1 };
  },
  bones: () => ({ geo: M([C(T(S(sph(0.3, 10, 8), 1, 0.85, 1.15), 0, 0.25, 0), 0xe8e0d0), ...[0, 1, 2, 3].map((i) => C(T(R(new THREE.CapsuleGeometry(0.04, 0.7, 3, 6), Math.PI / 2, i * 0.8, 0), 0.4 + i * 0.1, 0.05, i * 0.2 - 0.3), 0xd8d0c0))]), r: 0.7 }),
  spike: (rng) => ({ geo: M([0, 1, 2].map((i) => C(T(R(cone(0.35 + rng() * 0.2, 2 + rng() * 2.5, 6), (rng() - 0.5) * 0.4, 0, (rng() - 0.5) * 0.4), (i - 1) * 0.6, 1.1, (rng() - 0.5) * 0.6), 0x1a1618))), r: 1 }),
  pillar: (rng) => { const h = 8 + rng() * 14; return { geo: M([C(T(cyl(1.2, 2.2, h, 7), 0, h / 2, 0), 0x2a2220), C(T(blob(1.8, 1, 0.3, rng() * 9), 0, h, 0), 0x3a2a26)]), r: 2.4 }; },
  lavapool: () => ({ geo: M([C(T(S(new THREE.TorusGeometry(3, 0.6, 6, 18), 1, 1, 0.5), 0, 0.1, 0).rotateX(Math.PI / 2), 0x2a2220)]), glow: C(T(R(new THREE.CircleGeometry(3, 20), -Math.PI / 2), 0, 0.12, 0), 0xff6a10), r: 3.8, alwaysGlow: true }),
  volcano: (rng) => {
    const s = 70 + rng() * 50;
    const g = S(mountainGeo(0x2a2020, 0, rng() * 9), s, s * 0.55, s);
    const glow = C(T(R(new THREE.CircleGeometry(s * 0.16, 16), -Math.PI / 2), 0, s * 0.55 - 1, 0), 0xff5a10);
    return { geo: g, glow, r: s, alwaysGlow: true, smoke: s * 0.55 };
  },
  // ---------- space
  moonrock: (rng) => ({ geo: M([C(T(blob(0.8, 1, 0.3, rng() * 9, 0.7), 0, 0.3, 0), 0x8a8a90), C(T(blob(0.45, 1, 0.3, rng() * 9, 0.7), 0.8, 0.15, 0.2), 0x7a7a80)]), r: 1.1 }),
  antenna: () => ({ geo: M([C(T(cyl(0.06, 0.1, 5, 6), 0, 2.5, 0), 0xc8ccd4), C(T(R(new THREE.SphereGeometry(0.9, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.35), -0.7), 0, 4.2, 0.2), 0xf0f2f6), C(T(box(0.8, 0.5, 0.8), 0, 0.25, 0), 0x6a6e78)]), glow: C(T(sph(0.12, 8, 6), 0, 5.1, 0), 0xff2a2a), r: 0.8 }),
  solar: () => {
    const P = [C(T(cyl(0.08, 0.08, 1.4, 6), 0, 0.7, 0), 0x9a9ea6)];
    P.push(C(T(R(box(3.2, 0.06, 1.8), -0.5), 0, 1.5, 0), 0x1a2a5a));
    for (let i = 0; i < 4; i++) P.push(C(T(R(box(0.04, 0.07, 1.82), -0.5), -1.2 + i * 0.8, 1.5, 0), 0xc8ccd4));
    return { geo: M(P), r: 1.8 };
  },
  crater: () => ({ geo: M([C(T(S(new THREE.TorusGeometry(2.4, 0.5, 6, 20), 1, 1, 0.45).rotateX(Math.PI / 2), 0, 0.05, 0), 0x7a7a80)]), r: 3 }),
  dome: (rng) => {
    const r = 4 + rng() * 3;
    const g = new THREE.SphereGeometry(r, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    const ribs = [];
    for (let i = 0; i < 6; i++) { const t = new THREE.TorusGeometry(r + 0.05, 0.08, 4, 24, Math.PI); R(t, 0, i * Math.PI / 6); ribs.push(C(t, 0xc8ccd4)); }
    return { geo: M([C(g, 0x9ab4d8), C(T(cyl(r + 0.3, r + 0.4, 0.6, 20), 0, 0.3, 0), 0x6a6e78), ...ribs]), glow: windows(r * 1.2, 1.2, r * 1.2, 1, 3, 0.7, 1.2, 0xbfe8ff, 0.5, 0.6, rng, 0.9), r: r + 0.6 };
  },
  module: (rng) => {
    const P = [C(T(R(new THREE.CapsuleGeometry(1.6, 5, 6, 14), 0, 0, Math.PI / 2), 0, 1.8, 0), 0xe8eaee), C(T(box(1.6, 1.4, 1.6), 0, 0.7, 0), 0x8a8e96)];
    for (let i = 0; i < 3; i++) P.push(C(T(R(cyl(1.65, 1.65, 0.2, 14), 0, 0, Math.PI / 2), -2 + i * 2, 1.8, 0), 0x9aa0aa));
    const glow = M([-1.5, 0, 1.5].map((x) => C(T(box(0.8, 0.4, 0.05), x, 2.0, 1.62), 0xbfe8ff)));
    return { geo: M(P), glow, r: 4.5 };
  },
  rover: () => {
    const P = [C(T(rbox(2.2, 0.6, 3, 0.2), 0, 1.0, 0), 0xe8e8ec), C(T(rbox(1.6, 0.8, 1.2, 0.2), 0, 1.6, -0.6), 0xd8dce4)];
    for (const x of [-1.2, 1.2]) for (const z of [-1, 0, 1]) P.push(C(T(wheel(0.42, 0.3), x, 0.42, z), 0x3a3a3e));
    P.push(C(T(cyl(0.04, 0.04, 1.4, 6), 0.7, 2.2, 0.8), 0x9a9ea6));
    return { geo: M(P), glow: C(T(box(1.2, 0.3, 0.05), 0, 1.65, -1.22), 0xbfe8ff), r: 1.8 };
  },
  craterrim: (rng) => ({ geo: S(mountainGeo(0x6a6a70, 0, rng() * 9), 60 + rng() * 60, 10 + rng() * 14, 60 + rng() * 60), r: 70 }),
};

/** Build a prop kind; seeded so variants are deterministic. */
export function buildProp(kind, seed = 1) {
  const fn = PROPS[kind];
  if (!fn) throw new Error('unknown prop ' + kind);
  return fn(rngFor(seed));
}
