// Low-poly characters drawn as InstancedMeshes. All animation (run cycle, arm
// swing, recoil, hit-flash, glowing eyes, gun colour) happens in an injected
// shader, so a crowd of 150 soldiers or 200 enemies costs one draw call.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export const globalTime = { value: 0 };

// Part ids used by the vertex shader:
// 0 body, 1 left leg, 2 right leg, 3 left arm (swing), 4 right arm (swing),
// 5 gun (recoil + colour), 6 eyes (emissive), 7 recoiling arm
function piece(geo, color, part, tx = 0, ty = 0, tz = 0) {
  geo.deleteAttribute('uv');
  if (geo.index === null) throw new Error('expected indexed geometry');
  geo.translate(tx, ty, tz);
  const n = geo.attributes.position.count;
  const c = new THREE.Color(color);
  const col = new Float32Array(n * 3);
  const prt = new Float32Array(n);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; prt[i] = part; }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aPart', new THREE.BufferAttribute(prt, 1));
  return geo;
}

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const sph = (r, ws = 10, hs = 8) => new THREE.SphereGeometry(r, ws, hs);

export function buildSoldierGeometry() {
  const P = [];
  // legs + boots
  for (const [side, part] of [[-1, 1], [1, 2]]) {
    P.push(piece(box(0.17, 0.44, 0.2), 0x26304a, part, 0.1 * side, 0.24, 0));
    P.push(piece(box(0.19, 0.11, 0.27), 0x15161c, part, 0.1 * side, 0.055, -0.035));
  }
  // torso & gear
  const torso = new THREE.CapsuleGeometry(0.2, 0.2, 3, 10); torso.scale(1.12, 1, 0.78);
  P.push(piece(torso, 0x2f7bff, 0, 0, 0.72, 0));
  P.push(piece(box(0.45, 0.28, 0.33), 0x1f3f80, 0, 0, 0.74, 0));        // vest
  P.push(piece(box(0.43, 0.06, 0.31), 0x3b2a1c, 0, 0, 0.52, 0));        // belt
  P.push(piece(box(0.3, 0.3, 0.14), 0x2453b8, 0, 0, 0.76, 0.21));       // backpack
  P.push(piece(box(0.13, 0.09, 0.05), 0xffc23d, 0, 0.11, 0.84, -0.17)); // shoulder badge
  // head, helmet, goggles
  P.push(piece(sph(0.165), 0xf1c27d, 0, 0, 1.07, 0));
  const helm = new THREE.SphereGeometry(0.195, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.55); helm.scale(1, 0.85, 1.05);
  P.push(piece(helm, 0x1d4fc4, 0, 0, 1.1, 0.0));
  P.push(piece(box(0.4, 0.035, 0.42), 0x173f9c, 0, 0, 1.105, 0.0));     // helmet brim
  P.push(piece(box(0.27, 0.065, 0.05), 0x14161a, 0, 0, 1.08, -0.155));  // goggles
  // arms (recoil with gun)
  P.push(piece(box(0.11, 0.11, 0.36), 0x2f7bff, 7, 0.2, 0.8, -0.16));
  const larm = box(0.1, 0.1, 0.36); larm.rotateY(0.55);
  P.push(piece(larm, 0x2f7bff, 7, -0.06, 0.8, -0.28));
  P.push(piece(sph(0.06, 6, 5), 0xf1c27d, 7, 0.06, 0.8, -0.42)); // hand
  // gun (scaled along z by uGunLen, coloured by uGunColor)
  P.push(piece(box(0.075, 0.12, 0.58), 0x333333, 5, 0.07, 0.83, -0.42));
  P.push(piece(box(0.06, 0.15, 0.08), 0x333333, 5, 0.07, 0.72, -0.3)); // grip / mag
  const g = mergeGeometries(P);
  g.computeBoundingSphere();
  return g;
}

export function buildEnemyGeometry() {
  const P = [];
  for (const [side, part] of [[-1, 1], [1, 2]]) {
    P.push(piece(box(0.21, 0.44, 0.23), 0x4a4a4a, part, 0.14 * side, 0.22, 0));
    P.push(piece(box(0.23, 0.1, 0.3), 0x222222, part, 0.14 * side, 0.05, 0.04));
  }
  const torso = sph(0.34, 12, 9); torso.scale(1.15, 1.05, 0.9); torso.rotateX(0.25);
  P.push(piece(torso, 0xdedede, 0, 0, 0.8, 0.04));
  P.push(piece(box(0.5, 0.12, 0.4), 0x5a3c28, 0, 0, 0.5, 0.02)); // shorts belt
  const belly = sph(0.22, 10, 8); belly.scale(1, 0.9, 0.6);
  P.push(piece(belly, 0xf4f4f4, 0, 0, 0.74, 0.25));
  // head
  const head = sph(0.27, 12, 10); head.scale(1, 0.95, 1);
  P.push(piece(head, 0xeaeaea, 0, 0, 1.22, 0.1));
  P.push(piece(box(0.22, 0.05, 0.03), 0x2a0808, 0, 0, 1.1, 0.36));       // mouth
  for (const s of [-1, 1]) {
    P.push(piece(sph(0.062, 8, 6), 0xffffff, 6, 0.1 * s, 1.27, 0.33));   // glowing eyes
    const horn = new THREE.ConeGeometry(0.06, 0.2, 6); horn.rotateZ(-0.5 * s);
    P.push(piece(horn, 0xfff3d6, 0, 0.17 * s, 1.47, 0.06));
  }
  // arms reaching forward (zombie pose)
  for (const [s, part] of [[-1, 3], [1, 4]]) {
    P.push(piece(box(0.13, 0.13, 0.52), 0xcfcfcf, part, 0.34 * s, 0.98, 0.24));
    P.push(piece(sph(0.09, 7, 6), 0xbdbdbd, part, 0.34 * s, 0.98, 0.52));
  }
  const g = mergeGeometries(P);
  g.computeBoundingSphere();
  return g;
}

const VERT_HEAD = /* glsl */`
#include <common>
attribute float aPart;
attribute vec4 aAnim;   // x phase, y anim speed, z flash, w recoil / attack
uniform float uTime;
uniform float uHip;
uniform float uShoulder;
uniform float uGunLen;
varying float vPart;
varying float vFlash;
mat3 rotX(float a){ float c = cos(a), s = sin(a); return mat3(1.0,0.0,0.0, 0.0,c,s, 0.0,-s,c); }
`;

const VERT_BEGIN = /* glsl */`
vec3 transformed = vec3(position);
float ph = aAnim.x + uTime * aAnim.y;
float amp = clamp(aAnim.y / 9.0, 0.0, 1.0);
vPart = aPart;
vFlash = aAnim.z;
if (aPart > 0.5 && aPart < 2.5) {
  float side = aPart < 1.5 ? 1.0 : -1.0;
  vec3 p = transformed - vec3(0.0, uHip, 0.0);
  p = rotX(sin(ph) * 0.85 * amp * side) * p;
  transformed = p + vec3(0.0, uHip, 0.0);
}
if (aPart > 2.5 && aPart < 4.5) {
  float side = aPart < 3.5 ? 1.0 : -1.0;
  vec3 p = transformed - vec3(0.0, uShoulder, 0.0);
  float a = sin(ph * 0.5 + side * 1.4) * 0.18 + sin(ph) * 0.25 * amp * side - aAnim.w * 0.9;
  p = rotX(a) * p;
  transformed = p + vec3(0.0, uShoulder, 0.0);
}
if (aPart > 4.5 && aPart < 5.5) {
  transformed.z = -0.15 + (transformed.z + 0.15) * uGunLen;
}
if ((aPart > 4.5 && aPart < 5.5) || aPart > 6.5) {
  transformed.z += aAnim.w * 0.11;
  transformed.y += aAnim.w * 0.03;
}
transformed.y += abs(cos(ph)) * 0.07 * amp;
`;

const FRAG_HEAD = /* glsl */`
#include <common>
uniform vec3 uEye;
uniform vec3 uGunColor;
uniform float uGunGlow;
varying float vPart;
varying float vFlash;
`;

const FRAG_EMISSIVE = /* glsl */`
#include <emissivemap_fragment>
if (vPart > 5.5 && vPart < 6.5) { diffuseColor.rgb = uEye * 0.25; totalEmissiveRadiance += uEye * 2.4; }
if (vPart > 4.5 && vPart < 5.5) { diffuseColor.rgb = uGunColor; totalEmissiveRadiance += uGunColor * uGunGlow * 2.0; }
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), vFlash * 0.5);
totalEmissiveRadiance += vec3(1.0, 0.95, 0.9) * vFlash * 0.6;
`;

export class Crowd {
  /**
   * @param {THREE.Scene} scene
   * @param {THREE.BufferGeometry} geometry
   * @param {{max:number, hip:number, shoulder:number, name:string, colors?:boolean, eye?:number, roughness?:number}} o
   */
  constructor(scene, geometry, o) {
    this.max = o.max;
    this.n = 0;
    this.uniforms = {
      uTime: globalTime,
      uHip: { value: o.hip },
      uShoulder: { value: o.shoulder },
      uGunLen: { value: 1 },
      uEye: { value: new THREE.Color(o.eye ?? 0xffe14d).multiplyScalar(1.0) },
      uGunColor: { value: new THREE.Color(0x333333) },
      uGunGlow: { value: 0 },
    };
    const U = this.uniforms;
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: o.roughness ?? 0.5, metalness: 0.05, envMapIntensity: 0.8 });
    this.mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', VERT_HEAD).replace('#include <begin_vertex>', VERT_BEGIN);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', FRAG_HEAD).replace('#include <emissivemap_fragment>', FRAG_EMISSIVE);
    };
    this.mat.customProgramCacheKey = () => 'crowd-' + o.name;

    this.depth = new THREE.MeshDepthMaterial();
    this.depth.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', VERT_HEAD).replace('#include <begin_vertex>', VERT_BEGIN);
    };
    this.depth.customProgramCacheKey = () => 'crowd-depth-' + o.name;

    this.anim = new THREE.InstancedBufferAttribute(new Float32Array(o.max * 4), 4);
    this.anim.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aAnim', this.anim);

    this.mesh = new THREE.InstancedMesh(geometry, this.mat, o.max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.customDepthMaterial = this.depth;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    if (o.colors) {
      this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(o.max * 3).fill(1), 3);
      this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
    scene.add(this.mesh);
  }

  begin() { this.n = 0; }

  push(x, y, z, rotY, scale, phase, speed, flash, w, color, tiltX = 0, tiltZ = 0) {
    if (this.n >= this.max) return;
    const i = this.n++;
    _p.set(x, y, z);
    _e.set(tiltX, rotY, tiltZ, 'YXZ');
    _q.setFromEuler(_e);
    _s.set(scale, scale, scale);
    _m.compose(_p, _q, _s);
    _m.toArray(this.mesh.instanceMatrix.array, i * 16);
    const a = this.anim.array;
    a[i * 4] = phase; a[i * 4 + 1] = speed; a[i * 4 + 2] = flash; a[i * 4 + 3] = w;
    if (color && this.mesh.instanceColor) {
      const c = this.mesh.instanceColor.array;
      c[i * 3] = color[0]; c[i * 3 + 1] = color[1]; c[i * 3 + 2] = color[2];
    }
  }

  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.anim.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
