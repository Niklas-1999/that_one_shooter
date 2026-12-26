// The environment: procedural sky (gradient, sun, clouds, stars), shaded water,
// an endless recycled bridge, and instanced scenery (islands, trees, rocks,
// mountains, buoys) that changes with the biome palette.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROAD_HALF } from './config.js';
import { mulberry32 } from './utils.js';

export const WATER_Y = -4.6;
const TILE_L = 40;
const N_TILES = 10;
const CHUNK_L = 60;
const N_CHUNKS = 8;
const DECK_W = ROAD_HALF * 2 + 1.7;

const NOISE_GLSL = /* glsl */`
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), f.x), mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), f.x), f.y); }
float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ v += a*vnoise(p); p = p*2.03 + 1.7; a *= 0.5; } return v; }
`;

function skyMaterial(uniforms) {
  return new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uTop, uHorizon, uSun, uSunDir, uFog;
      uniform float uTime, uCloud, uNight;
      varying vec3 vDir;
      ${NOISE_GLSL}
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.32));
        col = mix(col, uFog, smoothstep(0.03, -0.1, h));
        vec3 sdir = normalize(uSunDir);
        float sd = max(dot(d, sdir), 0.0);
        col += uSun * (pow(sd, 1400.0) * 9.0 + pow(sd, 64.0) * 0.45 + pow(sd, 5.0) * 0.16 * (1.0 - uNight * 0.6));
        if (h > -0.02) {
          vec2 uv = d.xz / (max(h, 0.0) + 0.16);
          float n = fbm(uv * 0.8 + vec2(uTime * 0.008, uTime * 0.003));
          float n2 = fbm(uv * 2.1 - vec2(uTime * 0.01, 0.0));
          float cl = smoothstep(0.48, 0.86, n * 0.8 + n2 * 0.3) * uCloud * smoothstep(-0.02, 0.28, h);
          vec3 lit = mix(uHorizon, vec3(1.0), 0.6 - uNight * 0.45) + uSun * pow(sd, 6.0) * 0.5;
          vec3 shade = mix(uHorizon, uTop, 0.4) * 0.85;
          vec3 cc = mix(shade, lit, smoothstep(0.4, 0.9, n2 + 0.3));
          col = mix(col, cc, cl * 0.85);
          if (uNight > 0.0) {
            vec2 g = floor(d.xz / (max(h, 0.0) + 0.3) * 140.0);
            float s = step(0.9965, hash(g)) * (0.6 + 0.4 * sin(uTime * 2.0 + hash(g + 3.0) * 40.0));
            col += vec3(s) * uNight * smoothstep(0.08, 0.5, h) * (1.0 - cl) * 1.6;
          }
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

function waterMaterial(uniforms) {
  return new THREE.ShaderMaterial({
    uniforms,
    fog: false,
    vertexShader: /* glsl */`
      varying vec3 vWorld;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uDeep, uShallow, uTop, uHorizon, uSun, uSunDir, uFog;
      uniform float uTime, uFogNear, uFogFar, uNight;
      varying vec3 vWorld;
      ${NOISE_GLSL}
      vec2 wave(vec2 p, vec2 dir, float freq, float speed, float amp){ float ph = dot(p, dir) * freq + uTime * speed; return dir * cos(ph) * freq * amp; }
      void main(){
        vec2 p = vWorld.xz;
        vec2 g = wave(p, normalize(vec2(1.0, 0.3)), 0.32, 1.1, 0.22)
               + wave(p, normalize(vec2(-0.6, 1.0)), 0.57, 1.6, 0.12)
               + wave(p, normalize(vec2(0.2, -1.0)), 1.25, 2.3, 0.05)
               + wave(p, normalize(vec2(-1.0, -0.4)), 2.6, 3.0, 0.022);
        g += (vec2(vnoise(p * 1.4 + uTime * 0.35), vnoise(p * 1.4 - uTime * 0.3 + 7.0)) - 0.5) * 0.28;
        vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 toCam = cameraPosition - vWorld;
        float dist = length(toCam.xz);
        vec3 v = normalize(toCam);
        float fres = pow(1.0 - max(dot(n, v), 0.0), 4.0);
        vec3 r = reflect(-v, n);
        vec3 sky = mix(uHorizon, uTop, pow(clamp(r.y, 0.0, 1.0), 0.5));
        float depthT = clamp(dist / 160.0, 0.0, 1.0);
        vec3 base = mix(uShallow, uDeep, 0.35 + depthT * 0.5);
        // subsurface-ish tint on wave crests
        base += uShallow * 0.25 * clamp(g.x + g.y, 0.0, 1.0);
        vec3 col = mix(base, sky, clamp(fres * 0.7 + 0.04, 0.0, 0.85));
        vec3 sdir = normalize(uSunDir);
        float sr = max(dot(r, sdir), 0.0);
        col += uSun * (pow(sr, 400.0) * 1.0 + pow(sr, 28.0) * 0.05);
        // tiny glints
        float gl = step(0.992, vnoise(p * 6.0 + uTime * 1.5)) * pow(sr, 12.0);
        col += uSun * gl * 0.25;
        col = mix(col, uFog, smoothstep(uFogNear, uFogFar, dist));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Give an indexed geometry a flat vertex colour so pieces can be merged. */
function colored(geo, hex) {
  if (geo.index) geo = geo.toNonIndexed();
  geo.deleteAttribute('uv');
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}
const at = (g, x, y, z) => { g.translate(x, y, z); return g; };

function roadTexture(b, maxAniso) {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 1024;
  const g = cv.getContext('2d');
  const base = new THREE.Color(b.road);
  g.fillStyle = '#' + base.getHexString();
  g.fillRect(0, 0, 512, 1024);
  // asphalt speckle
  for (let i = 0; i < 9000; i++) {
    const l = Math.random();
    g.fillStyle = l > 0.5 ? `rgba(255,255,255,${Math.random() * 0.06})` : `rgba(0,0,0,${Math.random() * 0.12})`;
    g.fillRect(Math.random() * 512, Math.random() * 1024, 2, 2);
  }
  // subtle wheel-wear lanes
  for (const x of [130, 200, 312, 382]) {
    const gr = g.createLinearGradient(x - 26, 0, x + 26, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.07)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - 26, 0, 52, 1024);
  }
  const line = '#' + new THREE.Color(b.roadLine).getHexString();
  const px = (x) => ((x + DECK_W / 2) / DECK_W) * 512;
  g.fillStyle = line;
  g.globalAlpha = 0.9;
  for (const s of [-1, 1]) g.fillRect(px(s * (ROAD_HALF - 0.15)) - 5, 0, 10, 1024);
  // centre dashes
  g.globalAlpha = 0.75;
  for (let k = 0; k < 8; k++) g.fillRect(px(0) - 5, k * 128 + 20, 10, 70);
  // thin lane dots
  g.globalAlpha = 0.25;
  for (const s of [-1, 1]) for (let k = 0; k < 16; k++) g.fillRect(px(s * ROAD_HALF / 2) - 3, k * 64 + 10, 6, 26);
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  return t;
}

function buildTileGeometry(b) {
  const P = [];
  const RH = ROAD_HALF;
  // deck body
  P.push(colored(at(new THREE.BoxGeometry(DECK_W, 0.9, TILE_L), 0, -0.46, 0), new THREE.Color(b.road).multiplyScalar(0.7)));
  // side girders
  for (const s of [-1, 1]) P.push(colored(at(new THREE.BoxGeometry(0.5, 0.7, TILE_L), s * (DECK_W / 2 - 0.05), -0.75, 0), b.pillar));
  // striped curbs
  const n = 20;
  for (const s of [-1, 1]) for (let k = 0; k < n; k++) {
    const z = -TILE_L / 2 + (k + 0.5) * (TILE_L / n);
    P.push(colored(at(new THREE.BoxGeometry(0.42, 0.22, TILE_L / n), s * (RH + 0.22), 0.11, z), k % 2 ? b.railAccent : b.rail));
  }
  // barrier walls + rails + posts
  for (const s of [-1, 1]) {
    const x = s * (RH + 0.62);
    P.push(colored(at(new THREE.BoxGeometry(0.28, 0.5, TILE_L), x, 0.25, 0), b.rail));
    const rail = new THREE.CylinderGeometry(0.075, 0.075, TILE_L, 8); rail.rotateX(Math.PI / 2);
    P.push(colored(at(rail, x, 0.95, 0), b.railAccent));
    for (let k = 0; k < 10; k++) P.push(colored(at(new THREE.BoxGeometry(0.1, 0.45, 0.1), x, 0.72, -TILE_L / 2 + k * 4 + 2), b.rail));
    // lamp post
    for (const z of [-TILE_L / 4, TILE_L / 4]) {
      if ((z > 0) !== (s > 0)) continue; // stagger sides
      P.push(colored(at(new THREE.CylinderGeometry(0.07, 0.1, 3.4, 8), x, 1.95, z), 0x30343c));
      P.push(colored(at(new THREE.BoxGeometry(1.3, 0.08, 0.08), x - s * 0.62, 3.62, z), 0x30343c));
      P.push(colored(at(new THREE.BoxGeometry(0.5, 0.12, 0.26), x - s * 1.2, 3.58, z), 0x30343c));
    }
  }
  // pillars into the water
  const ph = -WATER_Y + 1.5;
  for (const s of [-1, 1]) {
    P.push(colored(at(new THREE.CylinderGeometry(0.85, 1.05, ph, 12), s * 3.3, -0.9 - ph / 2, 0), b.pillar));
    P.push(colored(at(new THREE.CylinderGeometry(1.25, 1.25, 0.4, 12), s * 3.3, WATER_Y + 0.1, 0), new THREE.Color(b.pillar).multiplyScalar(0.75)));
  }
  P.push(colored(at(new THREE.BoxGeometry(DECK_W + 0.6, 0.6, 1.8), 0, -1.1, 0), b.pillar));
  return mergeGeometries(P);
}

function buildBulbGeometry() {
  const P = [];
  for (const s of [-1, 1]) for (const z of [-TILE_L / 4, TILE_L / 4]) {
    if ((z > 0) !== (s > 0)) continue;
    const g = new THREE.BoxGeometry(0.4, 0.06, 0.2); g.deleteAttribute('uv');
    P.push(at(g, s * (ROAD_HALF + 0.62) - s * 1.2, 3.51, z));
  }
  return mergeGeometries(P);
}

function treeGeometries(b) {
  const trunk = [], leaves = [];
  const T = (g) => { g.deleteAttribute('uv'); if (g.index) g = g.toNonIndexed(); return g; };
  if (b.palms) {
    // gently curved palm trunk
    for (let i = 0; i < 4; i++) {
      const g = T(new THREE.CylinderGeometry(0.13 - i * 0.015, 0.16 - i * 0.015, 0.8, 7));
      g.translate(i * i * 0.05, 0.4 + i * 0.78, 0);
      trunk.push(g);
    }
    for (let k = 0; k < 7; k++) {
      const g = T(new THREE.BoxGeometry(0.3, 0.05, 1.5));
      g.translate(0, 0, 0.75); g.rotateX(0.45); g.rotateY((k / 7) * Math.PI * 2);
      g.translate(0.45, 3.2, 0);
      leaves.push(g);
    }
    const coco = T(new THREE.IcosahedronGeometry(0.2, 0)); coco.translate(0.45, 3.05, 0); leaves.push(coco);
  } else if (b.night) {
    trunk.push(T(at(new THREE.CylinderGeometry(0.1, 0.14, 1.2, 6), 0, 0.6, 0)));
    const c = T(new THREE.OctahedronGeometry(0.8, 0)); c.scale(0.8, 1.7, 0.8); c.translate(0, 2.1, 0); leaves.push(c);
  } else {
    trunk.push(T(at(new THREE.CylinderGeometry(0.12, 0.17, 1.0, 7), 0, 0.5, 0)));
    for (let i = 0; i < 3; i++) {
      const c = T(new THREE.ConeGeometry(0.95 - i * 0.22, 1.15, 8));
      c.translate(0, 1.25 + i * 0.62, 0);
      leaves.push(c);
    }
  }
  const tg = mergeGeometries(trunk); tg.computeVertexNormals();
  const lg = mergeGeometries(leaves); lg.computeVertexNormals();
  return [tg, lg];
}

export class World {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.time = 0;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();
    const C = () => new THREE.Color();
    this.su = {
      uTop: { value: C() }, uHorizon: { value: C() }, uSun: { value: C() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uFog: { value: C() }, uTime: { value: 0 }, uCloud: { value: 1 }, uNight: { value: 0 },
    };
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), skyMaterial(this.su));
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    scene.add(this.sky);

    this.wu = {
      uDeep: { value: C() }, uShallow: { value: C() }, uTop: this.su.uTop, uHorizon: this.su.uHorizon, uSun: this.su.uSun,
      uSunDir: this.su.uSunDir, uFog: this.su.uFog, uTime: this.su.uTime, uFogNear: { value: 60 }, uFogFar: { value: 260 }, uNight: this.su.uNight,
    };
    const wg = new THREE.PlaneGeometry(1800, 1800, 1, 1); wg.rotateX(-Math.PI / 2);
    this.water = new THREE.Mesh(wg, waterMaterial(this.wu));
    this.water.position.y = WATER_Y;
    this.water.frustumCulled = false;
    scene.add(this.water);

    // lights
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1.2);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.5);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = -15; sc.right = 15; sc.top = 22; sc.bottom = -22; sc.near = 1; sc.far = 80;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.mapSize.set(1024, 1024);
    scene.add(this.sun, this.sun.target);
    this.shadowDir = new THREE.Vector3(0.38, 1, 0.42).normalize();

    scene.fog = new THREE.Fog(0xffffff, 60, 260);

    // bridge tiles
    this.tileMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1 });
    this.roadMat = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.0 });
    this.bulbMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.tiles = [];
    this.tileGeo = null;
    this.bulbGeo = buildBulbGeometry();
    const topGeo = new THREE.PlaneGeometry(DECK_W, TILE_L); topGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < N_TILES; i++) {
      const grp = new THREE.Group();
      const top = new THREE.Mesh(topGeo, this.roadMat); top.receiveShadow = true; top.position.y = 0.001;
      const body = new THREE.Mesh(undefined, this.tileMat); body.receiveShadow = true;
      const bulbs = new THREE.Mesh(this.bulbGeo, this.bulbMat);
      grp.add(top, body, bulbs);
      grp.userData = { k: null, body };
      scene.add(grp);
      this.tiles.push(grp);
    }

    // scenery instancing
    const std = (o = {}) => new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, flatShading: true, ...o });
    const inst = (geo, mat, n, shadow = false) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
      m.frustumCulled = false;
      m.castShadow = false; m.receiveShadow = shadow;
      scene.add(m);
      return m;
    };
    this.per = { island: 3, tree: 34, rock: 16, mountain: 3, buoy: 3 };
    const islandGeo = new THREE.CylinderGeometry(1, 1.25, 1, 10, 1); islandGeo.translate(0, 0.5, 0);
    const islandTopGeo = new THREE.CylinderGeometry(0.88, 1, 0.35, 10, 1); islandTopGeo.translate(0, 0.175, 0);
    const rockGeo = new THREE.IcosahedronGeometry(1, 0);
    const mountainGeo = new THREE.ConeGeometry(1, 1, 7, 1); mountainGeo.translate(0, 0.5, 0);
    const buoyGeo = mergeGeometries([
      colored(at(new THREE.CylinderGeometry(0.35, 0.45, 0.9, 10), 0, 0.2, 0), 0xffffff),
      colored(at(new THREE.CylinderGeometry(0.36, 0.36, 0.25, 10), 0, 0.45, 0), 0xff3344),
      colored(at(new THREE.CylinderGeometry(0.05, 0.05, 0.8, 6), 0, 0.95, 0), 0x333333),
      colored(at(new THREE.SphereGeometry(0.12, 8, 6), 0, 1.4, 0), 0xffee88),
    ]);
    const N = N_CHUNKS;
    this.islandM = inst(islandGeo, std(), this.per.island * N, true);
    this.islandTopM = inst(islandTopGeo, std(), this.per.island * N, true);
    this.rockM = inst(rockGeo, std({ roughness: 0.9 }), this.per.rock * N);
    this.mountainM = inst(mountainGeo, std({ fog: false }), this.per.mountain * N);
    this.buoyM = inst(buoyGeo, std({ vertexColors: true, flatShading: false, roughness: 0.4 }), this.per.buoy * N);
    this.trunkM = null; this.leafM = null;
    this.treeTrunkMat = std();
    this.treeLeafMat = std({ roughness: 0.75 });
    this.chunks = new Array(N).fill(null).map(() => ({ k: null }));
    this.buoys = [];
    this.biome = null;
    this.quality = 'high';
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3();
    this.pmrem = new THREE.PMREMGenerator(renderer);
  }

  setBiome(b) {
    this.biome = b;
    const lin = (hex) => new THREE.Color(hex);
    this.su.uTop.value.copy(lin(b.skyTop));
    this.su.uHorizon.value.copy(lin(b.skyHorizon));
    this.su.uSun.value.copy(lin(b.sun));
    this.su.uSunDir.value.set(...b.sunDir).normalize();
    this.su.uFog.value.copy(lin(b.fog));
    this.su.uCloud.value = b.cloud;
    this.su.uNight.value = b.night;
    this.wu.uDeep.value.copy(lin(b.waterDeep));
    this.wu.uShallow.value.copy(lin(b.waterShallow));
    this.wu.uFogNear.value = b.fogNear; this.wu.uFogFar.value = b.fogFar * 1.6;
    this.scene.fog.color.copy(lin(b.fog));
    this.scene.fog.near = b.fogNear; this.scene.fog.far = b.fogFar;
    this.hemi.color.copy(lin(b.hemiSky)); this.hemi.groundColor.copy(lin(b.hemiGround)); this.hemi.intensity = b.hemiIntensity;
    this.sun.color.copy(lin(b.sun)); this.sun.intensity = b.sunIntensity;
    this.bulbMat.color.setRGB(...b.lamp);

    // road
    if (this.roadMat.map) this.roadMat.map.dispose();
    this.roadMat.map = roadTexture(b, this.maxAniso);
    this.roadMat.needsUpdate = true;
    if (this.tileGeo) this.tileGeo.dispose();
    this.tileGeo = buildTileGeometry(b);
    for (const t of this.tiles) { t.userData.body.geometry = this.tileGeo; t.userData.k = null; }

    // trees
    if (this.trunkM) { this.scene.remove(this.trunkM, this.leafM); this.trunkM.geometry.dispose(); this.leafM.geometry.dispose(); this.trunkM.dispose(); this.leafM.dispose(); }
    const [tg, lg] = treeGeometries(b);
    const n = this.per.tree * N_CHUNKS;
    this.trunkM = new THREE.InstancedMesh(tg, this.treeTrunkMat, n);
    this.leafM = new THREE.InstancedMesh(lg, this.treeLeafMat, n);
    for (const m of [this.trunkM, this.leafM]) {
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
      m.frustumCulled = false; this.scene.add(m);
    }
    this.treeTrunkMat.color.set(b.trunk);
    this.treeLeafMat.emissive.set(b.night ? b.tree : 0x000000);
    this.treeLeafMat.emissiveIntensity = b.night ? 0.6 : 0;
    for (const c of this.chunks) c.k = null;

    // environment map for glossy reflections (rendered from the sky only)
    const envScene = new THREE.Scene();
    const envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMaterial(this.su));
    envScene.add(envSky);
    if (this.envRT) this.envRT.dispose();
    this.envRT = this.pmrem.fromScene(envScene, 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = b.night ? 0.5 : 0.75;
    envSky.geometry.dispose(); envSky.material.dispose();
  }

  setQuality(q) {
    this.quality = q;
    const size = q === 'high' ? 2048 : 1024;
    this.sun.castShadow = q !== 'low';
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    }
  }

  _setInst(mesh, i, x, y, z, sx, sy, sz, ry, color, rx = 0, rz = 0) {
    this._v.set(x, y, z); this._e.set(rx, ry, rz); this._q.setFromEuler(this._e); this._s.set(sx, sy, sz);
    this._m.compose(this._v, this._q, this._s);
    mesh.setMatrixAt(i, this._m);
    if (color) mesh.setColorAt(i, color);
  }

  _hide(mesh, i) { this._m.makeScale(0, 0, 0); mesh.setMatrixAt(i, this._m); }

  buildChunk(slot, k) {
    const b = this.biome;
    const r = mulberry32(k * 9173 + 77);
    const P = this.per;
    const col = new THREE.Color();
    const z0 = -k * CHUNK_L;
    let ti = slot * P.tree, ri = slot * P.rock;
    const tEnd = ti + P.tree, rEnd = ri + P.rock;
    const mesa = b.name === 'Canyon Lagoon';
    for (let i = 0; i < P.island; i++) {
      const idx = slot * P.island + i;
      if (r() < 0.25 && i > 0) { this._hide(this.islandM, idx); this._hide(this.islandTopM, idx); continue; }
      const side = r() < 0.5 ? -1 : 1;
      const rad = 4 + r() * 8;
      const x = side * (ROAD_HALF + 9 + rad + r() * 40);
      const z = z0 - r() * CHUNK_L;
      const h = mesa ? 3 + r() * 9 : 1.0 + r() * 0.9;
      const y = WATER_Y - 0.6;
      col.set(mesa ? b.rock : b.sand).multiplyScalar(0.9 + r() * 0.2);
      this._setInst(this.islandM, idx, x, y, z, rad, h, rad, r() * 6, col);
      col.set(b.ground).multiplyScalar(0.85 + r() * 0.3);
      this._setInst(this.islandTopM, idx, x, y + h, z, rad * 0.97, 1, rad * 0.97, r() * 6, col);
      // trees on the island
      const nt = Math.floor(rad * (mesa ? 0.6 : 1.4));
      for (let t = 0; t < nt && ti < tEnd; t++, ti++) {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * rad * 0.75;
        const s = 0.9 + r() * 1.0;
        col.set(b.tree).multiplyScalar(0.8 + r() * 0.4);
        const tx = x + Math.cos(a) * d, tz = z + Math.sin(a) * d, ty = y + h + 0.3;
        this._setInst(this.trunkM, ti, tx, ty, tz, s, s * (0.9 + r() * 0.4), s, r() * 6, null);
        this.leafM.setMatrixAt(ti, this._m);
        this.leafM.setColorAt(ti, col);
      }
      // rocks around shore
      const nr = 2 + Math.floor(r() * 3);
      for (let q = 0; q < nr && ri < rEnd; q++, ri++) {
        const a = r() * Math.PI * 2, d = rad * (1.05 + r() * 0.35), s = 0.6 + r() * 1.6;
        col.set(b.rock).multiplyScalar(0.8 + r() * 0.4);
        this._setInst(this.rockM, ri, x + Math.cos(a) * d, WATER_Y + s * 0.2, z + Math.sin(a) * d, s, s * 0.8, s, r() * 6, col, r(), r());
      }
    }
    // loose rocks near the bridge
    while (ri < rEnd) {
      if (r() < 0.5) { this._hide(this.rockM, ri++); continue; }
      const side = r() < 0.5 ? -1 : 1, s = 0.4 + r() * 1.2;
      col.set(b.rock).multiplyScalar(0.8 + r() * 0.4);
      this._setInst(this.rockM, ri++, side * (ROAD_HALF + 5 + r() * 25), WATER_Y + s * 0.15, z0 - r() * CHUNK_L, s, s * 0.7, s, r() * 6, col, r(), r());
    }
    while (ti < tEnd) { this._hide(this.trunkM, ti); this._hide(this.leafM, ti); ti++; }
    // distant mountains (fog-tinted)
    const fog = new THREE.Color(b.fog);
    for (let i = 0; i < P.mountain; i++) {
      const idx = slot * P.mountain + i;
      const side = r() < 0.5 ? -1 : 1;
      const w = 70 + r() * 90, h = 30 + r() * 60;
      col.set(b.night ? 0x2a2550 : b.ground).lerp(new THREE.Color(b.rock), 0.4).lerp(fog, 0.45 + r() * 0.2);
      this._setInst(this.mountainM, idx, side * (230 + r() * 160), WATER_Y - 2, z0 - r() * CHUNK_L, w, h, w * (0.8 + r() * 0.4), r() * 6, col);
    }
    // buoys
    for (let i = 0; i < P.buoy; i++) {
      const idx = slot * P.buoy + i;
      const side = r() < 0.5 ? -1 : 1;
      this.buoys[idx] = { x: side * (ROAD_HALF + 4 + r() * 8), z: z0 - r() * CHUNK_L, ph: r() * 6, on: r() < 0.7 };
      if (!this.buoys[idx].on) this._hide(this.buoyM, idx);
    }
    for (const m of [this.islandM, this.islandTopM, this.rockM, this.mountainM, this.trunkM, this.leafM]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  update(dt, camera, focusX, focusZ) {
    this.time += dt;
    this.su.uTime.value = this.time;
    this.sky.position.copy(camera.position);
    this.water.position.x = Math.round(camera.position.x / 50) * 50;
    this.water.position.z = Math.round(camera.position.z / 50) * 50;

    // shadows follow the action
    const tz = focusZ - 8;
    this.sun.target.position.set(focusX * 0.5, 0, tz);
    this.sun.position.set(focusX * 0.5 + this.shadowDir.x * 40, this.shadowDir.y * 40, tz + this.shadowDir.z * 40);
    // snap to shadow texels to avoid shimmering
    const texel = (this.sun.shadow.camera.right - this.sun.shadow.camera.left) / this.sun.shadow.mapSize.x;
    this.sun.position.x = Math.round(this.sun.position.x / texel) * texel;
    this.sun.position.z = Math.round(this.sun.position.z / texel) * texel;
    this.sun.target.position.x = Math.round(this.sun.target.position.x / texel) * texel;
    this.sun.target.position.z = Math.round(this.sun.target.position.z / texel) * texel;

    // recycle bridge tiles
    const kf = Math.floor(-camera.position.z / TILE_L);
    const want = new Set();
    for (let k = kf - 2; k < kf - 2 + N_TILES; k++) want.add(k);
    const free = [];
    for (const t of this.tiles) { if (t.userData.k === null || !want.has(t.userData.k)) free.push(t); else want.delete(t.userData.k); }
    for (const k of want) {
      const t = free.pop(); if (!t) break;
      t.userData.k = k;
      t.position.set(0, 0, -k * TILE_L - TILE_L / 2);
    }

    // recycle scenery chunks
    const kc = Math.floor(-camera.position.z / CHUNK_L);
    const wantC = new Set();
    for (let k = kc - 1; k < kc - 1 + N_CHUNKS; k++) wantC.add(k);
    const freeC = [];
    this.chunks.forEach((c, i) => { if (c.k === null || !wantC.has(c.k)) freeC.push(i); else wantC.delete(c.k); });
    for (const k of wantC) {
      const slot = freeC.pop(); if (slot === undefined) break;
      this.chunks[slot].k = k;
      this.buildChunk(slot, k);
    }

    // bobbing buoys
    for (let i = 0; i < this.buoys.length; i++) {
      const b = this.buoys[i]; if (!b || !b.on) continue;
      const y = WATER_Y + Math.sin(this.time * 1.6 + b.ph) * 0.12;
      this._setInst(this.buoyM, i, b.x, y, b.z, 1, 1, 1, b.ph, null, Math.sin(this.time * 1.3 + b.ph) * 0.12, Math.cos(this.time * 1.1 + b.ph) * 0.12);
    }
    this.buoyM.instanceMatrix.needsUpdate = true;
  }
}
