// Characters drawn as InstancedMeshes. Models are built from smooth capsules
// and spheres (no blocky boxes); all animation - walk cycle, zombie reach,
// recoil, head wobble, hit flash, corpse pose, glowing eyes, per-instance
// skin/outfit colours and accessories - happens in an injected shader, so a
// horde of 500 zombies is a single draw call.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3();

export const globalTime = { value: 0 };

// Animation part ids:
//  0 static, 1/2 left/right leg, 3/4 left/right arm (swing), 5 gun (recoil + colour),
//  7 recoiling arms (soldier), 8 helmet (zombie accessory 1), 9 head (wobble),
//  10 bloat pustules (zombie accessory 2 = exploder)
// Material ids: 0 vertex colour, 1 skin, 2 shirt, 3 pants, 4 gun, 6 glowing eyes

const SEG = [
  { cap: 2, rad: 7, sw: 9, sh: 6 },   // low
  { cap: 4, rad: 10, sw: 14, sh: 10 }, // high
];

function piece(geo, color, part, mat = 0) {
  geo.deleteAttribute('uv');
  const n = geo.attributes.position.count;
  if (geo.index === null) geo.setIndex([...Array(n).keys()]); // RoundedBoxGeometry is non-indexed
  const c = new THREE.Color(color);
  const col = new Float32Array(n * 3);
  const prt = new Float32Array(n).fill(part);
  const mt = new Float32Array(n).fill(mat);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aPart', new THREE.BufferAttribute(prt, 1));
  geo.setAttribute('aMat', new THREE.BufferAttribute(mt, 1));
  return geo;
}

const at = (g, x, y, z) => { g.translate(x, y, z); return g; };

/** Capsule between two points. */
function limb(S, ax, ay, az, bx, by, bz, r) {
  _d.set(bx - ax, by - ay, bz - az);
  const len = Math.max(0.001, _d.length());
  const g = new THREE.CapsuleGeometry(r, len, S.cap, S.rad);
  _q.setFromUnitVectors(_up, _d.normalize());
  g.applyQuaternion(_q);
  g.translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
  return g;
}
const sph = (S, r, sx = 1, sy = 1, sz = 1) => { const g = new THREE.SphereGeometry(r, S.sw, S.sh); g.scale(sx, sy, sz); return g; };
const cap = (S, r, len, sx = 1, sy = 1, sz = 1) => { const g = new THREE.CapsuleGeometry(r, len, S.cap, S.rad); g.scale(sx, sy, sz); return g; };
const rbox = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 2, r);
const cyl = (S, rt, rb, h) => new THREE.CylinderGeometry(rt, rb, h, S.rad + 2);

// ------------------------------------------------------------------ soldier
export function buildSoldierGeometry(detail = 1) {
  const S = SEG[detail];
  const JACKET = 0x2f74ff, VEST = 0x1f3a7a, PANTS = 0x28324c, BOOT = 0x17181d, SKIN = 0xf1c27d;
  const HELM = 0x2457c9, BELT = 0x3b2a1c, DARK = 0x14161a, GLOVE = 0x2a2a30;
  const P = [];
  for (const [s, part] of [[-1, 1], [1, 2]]) {
    P.push(piece(limb(S, 0.1 * s, 0.5, 0, 0.1 * s, 0.15, 0.0, 0.08), PANTS, part));
    P.push(piece(at(sph(S, 0.1, 0.85, 0.6, 1.35), 0.1 * s, 0.07, -0.04), BOOT, part));
  }
  P.push(piece(at(sph(S, 0.17, 1.05, 0.55, 0.8), 0, 0.52, 0), PANTS, 0));
  P.push(piece(at(cyl(S, 0.178, 0.178, 0.06).scale(1, 1, 0.8), 0, 0.56, 0), BELT, 0));
  P.push(piece(at(cap(S, 0.165, 0.2, 1.1, 1, 0.78), 0, 0.78, 0), JACKET, 0));
  P.push(piece(at(cap(S, 0.178, 0.12, 1.1, 1, 0.84), 0, 0.8, 0), VEST, 0));
  for (const s of [-1, 1]) P.push(piece(at(rbox(0.09, 0.09, 0.06, 0.02), 0.08 * s, 0.62, -0.13), VEST, 0)); // pouches
  P.push(piece(at(rbox(0.28, 0.32, 0.14, 0.045), 0, 0.82, 0.17), 0x223f80, 0));               // backpack
  P.push(piece(at(cyl(S, 0.06, 0.065, 0.1), 0, 0.97, 0), SKIN, 0));                            // neck
  P.push(piece(at(sph(S, 0.15), 0, 1.08, 0), SKIN, 0));                                        // head
  const helm = new THREE.SphereGeometry(0.17, S.sw, S.sh, 0, Math.PI * 2, 0, Math.PI * 0.56); helm.scale(1, 0.92, 1.06);
  P.push(piece(at(helm, 0, 1.1, 0), HELM, 0));
  P.push(piece(at(cyl(S, 0.19, 0.19, 0.025), 0, 1.105, -0.005), 0x1c46a8, 0));                 // brim
  const vis = cap(S, 0.032, 0.17); vis.rotateZ(Math.PI / 2);
  P.push(piece(at(vis, 0, 1.105, -0.128), DARK, 0));                                            // goggles
  // arms holding the gun (recoil together with it)
  P.push(piece(limb(S, 0.2, 0.9, 0.0, 0.17, 0.8, -0.2, 0.06), JACKET, 7));
  P.push(piece(limb(S, 0.17, 0.8, -0.2, 0.09, 0.82, -0.35, 0.052), JACKET, 7));
  P.push(piece(at(sph(S, 0.05), 0.08, 0.82, -0.37), GLOVE, 7));
  P.push(piece(limb(S, -0.2, 0.9, 0.0, -0.14, 0.82, -0.25, 0.06), JACKET, 7));
  P.push(piece(limb(S, -0.14, 0.82, -0.25, 0.04, 0.84, -0.5, 0.052), JACKET, 7));
  P.push(piece(at(sph(S, 0.05), 0.05, 0.84, -0.52), GLOVE, 7));
  // gun (length scaled by uGunLen, coloured by uGunColor)
  P.push(piece(at(rbox(0.075, 0.12, 0.5, 0.025), 0.07, 0.87, -0.45), 0x333333, 5, 4));
  P.push(piece(at(rbox(0.06, 0.1, 0.16, 0.02), 0.07, 0.85, -0.14), 0x333333, 5, 4));
  const barrel = cyl(S, 0.022, 0.022, 0.24); barrel.rotateX(Math.PI / 2);
  P.push(piece(at(barrel, 0.07, 0.895, -0.78), 0x222222, 5, 4));
  const mag = rbox(0.05, 0.15, 0.07, 0.015); mag.rotateX(0.25);
  P.push(piece(at(mag, 0.07, 0.77, -0.44), 0x333333, 5, 4));
  P.push(piece(at(rbox(0.045, 0.11, 0.05, 0.015), 0.07, 0.79, -0.29), 0x333333, 5, 4));
  const g = mergeGeometries(P);
  g.computeBoundingSphere();
  return g;
}

// ------------------------------------------------------------------ zombie
export function buildZombieGeometry(detail = 1) {
  const S = SEG[detail];
  const W = 0xffffff; // tinted in the shader
  const P = [];
  for (const [s, part] of [[-1, 1], [1, 2]]) {
    P.push(piece(limb(S, 0.13 * s, 0.52, 0, 0.13 * s, 0.15, 0.03, 0.088), W, part, 3));
    P.push(piece(at(sph(S, 0.1, 0.9, 0.6, 1.4), 0.13 * s, 0.07, 0.06), 0x2a2622, part));
  }
  P.push(piece(at(sph(S, 0.2, 1.1, 0.62, 0.85), 0, 0.55, 0), W, 0, 3));
  const torso = cap(S, 0.2, 0.24, 1.18, 1, 0.86); torso.rotateX(0.32);
  P.push(piece(at(torso, 0, 0.86, 0.06), W, 0, 2));
  P.push(piece(at(sph(S, 0.14, 1, 0.85, 0.7), 0, 0.7, 0.17), 0xe8e8e8, 0, 1));                // torn shirt: belly
  P.push(piece(at(sph(S, 0.07, 1.4, 0.5, 0.6), 0.1, 0.93, 0.25), 0x8a2020, 0));               // wound
  P.push(piece(limb(S, 0, 1.0, 0.1, 0, 1.12, 0.15, 0.072), W, 0, 1));                         // neck
  // head (wobbles)
  P.push(piece(at(sph(S, 0.19, 1, 1.04, 1), 0, 1.24, 0.18), W, 9, 1));
  P.push(piece(at(sph(S, 0.13, 1.05, 0.6, 0.95), 0, 1.12, 0.24), 0xd4d4d4, 9, 1));          // jaw
  P.push(piece(at(sph(S, 0.085, 1.25, 0.55, 0.5), 0, 1.15, 0.32), 0x380a0a, 9));            // mouth
  P.push(piece(limb(S, -0.1, 1.33, 0.31, 0.1, 1.33, 0.31, 0.035), 0xcacaca, 9, 1));          // brow
  for (const s of [-1, 1]) P.push(piece(at(sph(S, 0.045), 0.075 * s, 1.27, 0.335), 0xffffff, 9, 6)); // eyes
  for (const [x, y, z, r] of [[0, 1.42, 0.12, 0.075], [0.08, 1.4, 0.07, 0.06], [-0.075, 1.405, 0.09, 0.065], [0.02, 1.37, 0.0, 0.08]]) {
    P.push(piece(at(sph(S, r), x, y, z), 0x2a221c, 9));                                        // scruffy hair
  }
  // helmet accessory (armored zombies)
  const helm = new THREE.SphereGeometry(0.218, S.sw, S.sh, 0, Math.PI * 2, 0, Math.PI * 0.56); helm.scale(1, 0.9, 1.06);
  P.push(piece(at(helm, 0, 1.27, 0.17), 0x3a4048, 8));
  P.push(piece(at(cyl(S, 0.235, 0.235, 0.03), 0, 1.27, 0.18), 0x2a2e34, 8));
  // bloat pustules (exploders)
  for (const [x, y, z, r] of [[0.12, 0.95, 0.2, 0.1], [-0.13, 0.85, 0.2, 0.09], [0.05, 0.75, 0.24, 0.08], [0.22, 1.02, 0.05, 0.08], [-0.2, 1.0, 0.08, 0.085], [0, 1.05, -0.1, 0.11]]) {
    P.push(piece(at(sph(S, r), x, y, z), 0xffb070, 10, 1));
  }
  // arms reaching forward
  for (const [s, part] of [[-1, 3], [1, 4]]) {
    P.push(piece(limb(S, 0.27 * s, 1.02, 0.08, 0.31 * s, 0.97, 0.36, 0.074), W, part, 2));
    P.push(piece(limb(S, 0.31 * s, 0.97, 0.36, 0.27 * s, 0.97, 0.62, 0.063), W, part, 1));
    P.push(piece(at(sph(S, 0.075, 1, 0.8, 1.25), 0.27 * s, 0.97, 0.68), 0xe0e0e0, part, 1));
  }
  const g = mergeGeometries(P);
  g.computeBoundingSphere();
  return g;
}

// ------------------------------------------------------------------ shader
const VERT_HEAD = /* glsl */`
#include <common>
attribute float aPart;
attribute float aMat;
attribute vec4 aAnim;   // x phase, y anim speed (<= -0.5: corpse pose), z flash, w recoil / attack
#ifdef ZOMBIE
attribute vec4 aSkin;   // rgb skin + accessory id
attribute vec3 aCloth;  // shirt colour
#endif
uniform float uTime;
uniform float uHip;
uniform float uShoulder;
uniform float uGunLen;
varying vec3 vTint;
varying float vMat;
varying float vFlash;
varying float vGlow;
mat3 rotX(float a){ float c = cos(a), s = sin(a); return mat3(1.0,0.0,0.0, 0.0,c,s, 0.0,-s,c); }
mat3 rotZ(float a){ float c = cos(a), s = sin(a); return mat3(c,s,0.0, -s,c,0.0, 0.0,0.0,1.0); }
vec3 animate(vec3 pos, inout vec3 nrm) {
  vec3 p = pos;
  float dead = step(aAnim.y, -0.5);
  float spd = max(aAnim.y, 0.0);
  float ph = aAnim.x + uTime * spd;
  float amp = clamp(spd / 9.0, 0.0, 1.0);
  vMat = aMat; vFlash = aAnim.z; vGlow = 0.0; vTint = vec3(1.0);
#ifdef ZOMBIE
  float acc = aSkin.w;
  if (aMat > 0.5 && aMat < 1.5) vTint = aSkin.rgb;
  else if (aMat > 1.5 && aMat < 2.5) vTint = aCloth;
  else if (aMat > 2.5 && aMat < 3.5) vTint = mix(vec3(0.17, 0.19, 0.25), aCloth * 0.5, 0.35);
  if (aPart > 7.5 && aPart < 8.5 && abs(acc - 1.0) > 0.1) p = vec3(0.0, 1.0, 0.1);
  if (aPart > 9.5 && abs(acc - 2.0) > 0.1) p = vec3(0.0, 0.8, 0.1);
  if (abs(acc - 2.0) < 0.1 && aMat > 0.5 && aMat < 1.5) vGlow = 0.35 + 0.65 * max(0.0, sin(uTime * 6.0 + aAnim.x));
#endif
  if (aPart > 0.5 && aPart < 2.5) {
    float side = aPart < 1.5 ? 1.0 : -1.0;
    float a = mix(sin(ph) * 0.85 * amp * side, side * 0.3, dead);
    mat3 R = rotZ(dead * side * -0.22) * rotX(a);
    p = R * (p - vec3(0.0, uHip, 0.0)) + vec3(0.0, uHip, 0.0);
    nrm = R * nrm;
  }
  if (aPart > 2.5 && aPart < 4.5) {
    float side = aPart < 3.5 ? 1.0 : -1.0;
    float a = sin(ph * 0.5 + side * 1.4) * 0.18 + sin(ph) * 0.22 * amp * side - aAnim.w * 0.9;
    a = mix(a, -2.0 - side * 0.25, dead);
    mat3 R = rotX(a);
    p = R * (p - vec3(0.0, uShoulder, 0.0)) + vec3(0.0, uShoulder, 0.0);
    nrm = R * nrm;
  }
  if (aPart > 8.5 && aPart < 9.5) {
    vec3 piv = vec3(0.0, uShoulder + 0.12, 0.1);
    mat3 R = rotZ(sin(ph * 0.5 + aAnim.x) * 0.2 * (1.0 - dead) + dead * 0.4) * rotX(sin(uTime * 1.7 + aAnim.x) * 0.12 * (1.0 - dead));
    p = R * (p - piv) + piv;
    nrm = R * nrm;
  }
  if (aPart > 4.5 && aPart < 5.5) p.z = -0.15 + (p.z + 0.15) * uGunLen;
  if ((aPart > 4.5 && aPart < 5.5) || (aPart > 6.5 && aPart < 7.5)) { p.z += aAnim.w * 0.11; p.y += aAnim.w * 0.03; }
  p.y += abs(cos(ph)) * 0.07 * amp;
  return p;
}
`;

const VERT_NORMAL = /* glsl */`
vec3 objectNormal = vec3(normal);
vec3 animPos = animate(position, objectNormal);
#ifdef USE_TANGENT
vec3 objectTangent = vec3(tangent.xyz);
#endif
`;

const FRAG_HEAD = /* glsl */`
#include <common>
uniform vec3 uEye;
uniform vec3 uGunColor;
uniform float uGunGlow;
uniform vec3 uRim;
uniform vec3 uGlowColor;
varying vec3 vTint;
varying float vMat;
varying float vFlash;
varying float vGlow;
`;

const FRAG_COLOR = /* glsl */`
#include <color_fragment>
diffuseColor.rgb *= vTint;
if (vMat > 3.5 && vMat < 4.5) diffuseColor.rgb = uGunColor;
`;

const FRAG_EMISSIVE = /* glsl */`
#include <emissivemap_fragment>
if (vMat > 5.5 && vMat < 6.5) { diffuseColor.rgb = uEye * 0.25; totalEmissiveRadiance += uEye * 2.4; }
if (vMat > 3.5 && vMat < 4.5) totalEmissiveRadiance += uGunColor * uGunGlow * 2.0;
totalEmissiveRadiance += uGlowColor * vGlow;
float rimK = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
totalEmissiveRadiance += uRim * rimK * 0.55 * (0.35 + diffuseColor.rgb);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), vFlash * 0.5);
totalEmissiveRadiance += vec3(1.0, 0.95, 0.9) * vFlash * 0.6;
`;

export class Crowd {
  /**
   * @param {THREE.Scene} scene
   * @param {THREE.BufferGeometry} geometry
   * @param {{max:number, hip:number, shoulder:number, name:string, zombie?:boolean, eye?:number, roughness?:number}} o
   */
  constructor(scene, geometry, o) {
    this.max = o.max;
    this.n = 0;
    this.zombie = !!o.zombie;
    this.uniforms = {
      uTime: globalTime,
      uHip: { value: o.hip },
      uShoulder: { value: o.shoulder },
      uGunLen: { value: 1 },
      uEye: { value: new THREE.Color(o.eye ?? 0xffe14d) },
      uGunColor: { value: new THREE.Color(0x333333) },
      uGunGlow: { value: 0 },
      uRim: { value: new THREE.Color(0x8fb8ff) },
      uGlowColor: { value: new THREE.Color(0.55, 0.2, 0.03) },
    };
    const U = this.uniforms;
    const defines = this.zombie ? { ZOMBIE: '' } : {};
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: o.roughness ?? 0.55, metalness: 0.04, envMapIntensity: 0.8 });
    this.mat.defines = defines;
    this.mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', VERT_HEAD)
        .replace('#include <beginnormal_vertex>', VERT_NORMAL)
        .replace('#include <begin_vertex>', 'vec3 transformed = animPos;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', FRAG_HEAD)
        .replace('#include <color_fragment>', FRAG_COLOR)
        .replace('#include <emissivemap_fragment>', FRAG_EMISSIVE);
    };
    this.mat.customProgramCacheKey = () => 'crowd2-' + o.name;

    this.depth = new THREE.MeshDepthMaterial();
    this.depth.defines = defines;
    this.depth.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', VERT_HEAD)
        .replace('#include <begin_vertex>', 'vec3 nDummy = vec3(0.0, 1.0, 0.0);\nvec3 transformed = animate(position, nDummy);');
    };
    this.depth.customProgramCacheKey = () => 'crowd2-depth-' + o.name;

    const ia = (k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(o.max * k), k); a.setUsage(THREE.DynamicDrawUsage); return a; };
    this.anim = ia(4);
    geometry.setAttribute('aAnim', this.anim);
    if (this.zombie) {
      this.skin = ia(4); this.cloth = ia(3);
      geometry.setAttribute('aSkin', this.skin);
      geometry.setAttribute('aCloth', this.cloth);
    }

    this.mesh = new THREE.InstancedMesh(geometry, this.mat, o.max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.customDepthMaterial = this.depth;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  begin() { this.n = 0; }

  /**
   * Add one instance this frame.
   * speed <= -1 renders the corpse pose; skin = [r,g,b], acc = accessory id.
   */
  push(x, y, z, rotY, scale, phase, speed, flash, w, skin, acc, cloth, tiltX = 0, tiltZ = 0, sx = 1) {
    if (this.n >= this.max) return;
    const i = this.n++;
    _p.set(x, y, z);
    _e.set(tiltX, rotY, tiltZ, 'YXZ');
    _q.setFromEuler(_e);
    _s.set(scale * sx, scale, scale * (sx > 1 ? 1 + (sx - 1) * 0.6 : 1));
    _m.compose(_p, _q, _s);
    _m.toArray(this.mesh.instanceMatrix.array, i * 16);
    const a = this.anim.array;
    a[i * 4] = phase; a[i * 4 + 1] = speed; a[i * 4 + 2] = flash; a[i * 4 + 3] = w;
    if (this.zombie) {
      const s = this.skin.array, c = this.cloth.array;
      s[i * 4] = skin[0]; s[i * 4 + 1] = skin[1]; s[i * 4 + 2] = skin[2]; s[i * 4 + 3] = acc;
      c[i * 3] = cloth[0]; c[i * 3 + 1] = cloth[1]; c[i * 3 + 2] = cloth[2];
    }
  }

  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.anim.needsUpdate = true;
    if (this.zombie) { this.skin.needsUpdate = true; this.cloth.needsUpdate = true; }
  }
}
