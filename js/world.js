// The environment of a level: procedural sky (gradient, sun/moon, clouds,
// stars, planets), themed ground and road textures, instanced scenery chunks
// (recycled as the camera moves), optional ocean, weather particles, burning
// wrecks and smoke columns. Everything is driven by the region + level seed.

import * as THREE from 'three';
import { buildProp } from './props.js';
import { atmosphere } from './regions.js';
import { mulberry32 } from './utils.js';

const CHUNK_L = 60;
const N_CHUNKS = 9;
const GROUND_TILE = 16;
const ROAD_TILE = 20;

const NOISE_GLSL = /* glsl */`
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), f.x), mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), f.x), f.y); }
float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ v += a*vnoise(p); p = p*2.03 + 1.7; a *= 0.5; } return v; }
`;

function skyMaterial(uniforms) {
  return new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uTop, uHorizon, uSun, uSunDir, uFog, uPlanetDir;
      uniform float uTime, uCloud, uNight, uPlanet;
      varying vec3 vDir;
      ${NOISE_GLSL}
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.36));
        col = mix(col, uFog, smoothstep(0.03, -0.1, h));
        vec3 sdir = normalize(uSunDir);
        float sd = max(dot(d, sdir), 0.0);
        float moon = uNight * step(0.5, uNight);
        col += uSun * (pow(sd, 1400.0) * (9.0 - moon * 6.0) + pow(sd, 64.0) * 0.45 * (1.0 - moon * 0.7) + pow(sd, 5.0) * 0.16 * (1.0 - uNight * 0.6));
        if (h > -0.02) {
          vec2 uv = d.xz / (max(h, 0.0) + 0.16);
          float n = fbm(uv * 0.8 + vec2(uTime * 0.008, uTime * 0.003));
          float n2 = fbm(uv * 2.1 - vec2(uTime * 0.01, 0.0));
          float cl = smoothstep(0.48, 0.86, n * 0.8 + n2 * 0.3) * uCloud * smoothstep(-0.02, 0.28, h);
          vec3 lit = mix(uHorizon, vec3(1.0), 0.6 - uNight * 0.45) + uSun * pow(sd, 6.0) * 0.5;
          vec3 shade = mix(uHorizon, uTop, 0.4) * 0.85;
          vec3 cc = mix(shade, lit, smoothstep(0.4, 0.9, n2 + 0.3));
          col = mix(col, cc, clamp(cl, 0.0, 1.0) * 0.85);
          if (uNight > 0.0) {
            vec2 g = floor(d.xz / (max(h, 0.0) + 0.3) * 140.0);
            float s = step(0.9965, hash(g)) * (0.6 + 0.4 * sin(uTime * 2.0 + hash(g + 3.0) * 40.0));
            col += vec3(s) * uNight * smoothstep(0.02, 0.4, h) * (1.0 - clamp(cl, 0.0, 1.0)) * 1.6;
          }
        }
        if (uPlanet > 0.0) {
          vec3 pd = normalize(uPlanetDir);
          float cosA = dot(d, pd);
          float rad = 0.16;
          float cosR = cos(rad);
          if (cosA > cosR) {
            vec3 t1 = normalize(cross(pd, vec3(0.0, 1.0, 0.0)));
            vec3 t2 = cross(t1, pd);
            vec2 q = vec2(dot(d, t1), dot(d, t2)) / sin(rad);
            float r2 = dot(q, q);
            vec3 nrm = normalize(t1 * q.x + t2 * q.y + pd * sqrt(max(0.0, 1.0 - r2)) * -1.0);
            float land = smoothstep(0.52, 0.56, fbm(q * 3.0 + 4.0));
            vec3 pc = mix(vec3(0.08, 0.28, 0.75), vec3(0.2, 0.55, 0.25), land);
            pc = mix(pc, vec3(1.0), smoothstep(0.55, 0.7, fbm(q * 5.0 + uTime * 0.01)) * 0.8);
            float lit = clamp(dot(-nrm, sdir) * 1.2 + 0.15, 0.0, 1.0);
            col = mix(col, pc * lit * 1.3, smoothstep(1.0, 0.96, r2));
          }
          col += vec3(0.3, 0.55, 1.0) * smoothstep(cosR - 0.03, cosR, cosA) * smoothstep(cosR + 0.004, cosR, cosA) * 0.8;
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

function waterMaterial(uniforms) {
  return new THREE.ShaderMaterial({
    uniforms, fog: false,
    vertexShader: /* glsl */`
      varying vec3 vWorld;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uDeep, uShallow, uTop, uHorizon, uSun, uSunDir, uFog;
      uniform float uTime, uFogNear, uFogFar, uShore;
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
        float shore = clamp((uShore - vWorld.x) / 14.0, 0.0, 1.0);
        vec3 base = mix(uShallow * 1.15, uDeep, 0.25 + shore * 0.6);
        base += uShallow * 0.25 * clamp(g.x + g.y, 0.0, 1.0);
        vec3 col = mix(base, sky, clamp(fres * 0.7 + 0.04, 0.0, 0.85));
        vec3 sdir = normalize(uSunDir);
        float sr = max(dot(r, sdir), 0.0);
        col += uSun * (pow(sr, 400.0) * 1.0 + pow(sr, 28.0) * 0.05);
        float foam = smoothstep(0.0, 1.0, 1.0 - shore * 6.0) * (0.55 + 0.45 * sin(vWorld.z * 0.4 + uTime * 1.5 + vnoise(p) * 4.0));
        col = mix(col, vec3(0.95, 0.98, 1.0), clamp(foam, 0.0, 1.0) * 0.7);
        col = mix(col, uFog, smoothstep(uFogNear, uFogFar, dist));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

// ---------------------------------------------------------------- textures
function canvas(w, h) { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return [cv, cv.getContext('2d')]; }
const hex = (c) => '#' + new THREE.Color(c).getHexString();

function speckle(g, w, h, n, light = 0.07, dark = 0.12, size = 2, rng = Math.random) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = rng() > 0.5 ? `rgba(255,255,255,${rng() * light})` : `rgba(0,0,0,${rng() * dark})`;
    const s = size * (0.5 + rng());
    g.fillRect(rng() * w, rng() * h, s, s);
  }
}

function blotches(g, w, h, n, color, alpha, rmin, rmax, rng = Math.random) {
  for (let i = 0; i < n; i++) {
    const x = rng() * w, y = rng() * h, r = rmin + rng() * (rmax - rmin);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, color.replace('A', alpha)); gr.addColorStop(1, color.replace('A', 0));
    g.fillStyle = gr;
    // draw wrapped so the tile stays seamless
    for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) { g.save(); g.translate(ox, oy); g.fillRect(x - r, y - r, r * 2, r * 2); g.restore(); }
  }
}

function groundTexture(gd, aniso) {
  const S = 512;
  const [cv, g] = canvas(S, S);
  const rng = mulberry32(7);
  g.fillStyle = hex(gd.color); g.fillRect(0, 0, S, S);
  const c2 = new THREE.Color(gd.color2);
  const c2s = `rgba(${c2.r * 255 | 0},${c2.g * 255 | 0},${c2.b * 255 | 0},A)`;
  let emissive = null;
  switch (gd.pattern) {
    case 'concrete':
      blotches(g, S, S, 30, c2s, 0.5, 20, 80, rng);
      speckle(g, S, S, 9000, 0.06, 0.1, 2, rng);
      g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 3;
      for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * S / 4, 0); g.lineTo(i * S / 4, S); g.moveTo(0, i * S / 4); g.lineTo(S, i * S / 4); g.stroke(); }
      blotches(g, S, S, 6, 'rgba(20,15,10,A)', 0.18, 15, 45, rng);
      break;
    case 'grass': case 'forest':
      blotches(g, S, S, 40, c2s, 0.6, 20, 70, rng);
      for (let i = 0; i < 14000; i++) {
        const l = rng();
        g.strokeStyle = l > 0.6 ? 'rgba(220,255,170,0.10)' : 'rgba(0,30,0,0.12)';
        const x = rng() * S, y = rng() * S;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rng() - 0.5) * 3, y - 3 - rng() * 4); g.stroke();
      }
      if (gd.pattern === 'forest') for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${120 + rng() * 60 | 0},${70 + rng() * 40 | 0},30,${0.25 + rng() * 0.3})`; g.beginPath(); g.ellipse(rng() * S, rng() * S, 2 + rng() * 3, 1 + rng() * 2, rng() * 3, 0, 7); g.fill(); }
      break;
    case 'sand': case 'dunes':
      blotches(g, S, S, 30, c2s, 0.55, 30, 100, rng);
      g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 2;
      for (let y = 0; y < S; y += 9) { g.beginPath(); for (let x = 0; x <= S; x += 8) g.lineTo(x, y + Math.sin(x * 0.05 + y) * 3); g.stroke(); }
      speckle(g, S, S, 7000, 0.1, 0.08, 1.5, rng);
      break;
    case 'tiles':
      speckle(g, S, S, 6000, 0.06, 0.1, 2, rng);
      g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 2;
      for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(i * S / 8, 0); g.lineTo(i * S / 8, S); g.moveTo(0, i * S / 8); g.lineTo(S, i * S / 8); g.stroke(); }
      blotches(g, S, S, 10, c2s, 0.5, 20, 60, rng);
      break;
    case 'snow':
      blotches(g, S, S, 30, c2s, 0.6, 30, 90, rng);
      speckle(g, S, S, 5000, 0.4, 0.05, 1.5, rng);
      break;
    case 'lava': {
      blotches(g, S, S, 40, c2s, 0.7, 20, 70, rng);
      speckle(g, S, S, 8000, 0.05, 0.2, 2, rng);
      const [ecv, eg] = canvas(S, S);
      eg.fillStyle = '#000'; eg.fillRect(0, 0, S, S);
      const cracks = (ctx, col, w) => {
        ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round';
        const r2 = mulberry32(3);
        for (let i = 0; i < 14; i++) {
          let x = r2() * S, y = r2() * S;
          ctx.beginPath(); ctx.moveTo(x, y);
          for (let k = 0; k < 8; k++) { x += (r2() - 0.5) * 70; y += (r2() - 0.5) * 70; ctx.lineTo(x, y); }
          ctx.stroke();
        }
      };
      cracks(g, 'rgba(20,8,4,0.9)', 7);
      cracks(eg, '#ff5a10', 3);
      cracks(g, '#ff7a20', 2.5);
      emissive = new THREE.CanvasTexture(ecv);
      break;
    }
    case 'craters':
      blotches(g, S, S, 30, c2s, 0.6, 20, 80, rng);
      speckle(g, S, S, 9000, 0.08, 0.12, 2, rng);
      for (let i = 0; i < 18; i++) {
        const x = rng() * S, y = rng() * S, r = 6 + rng() * 26;
        g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = r * 0.2;
        g.beginPath(); g.arc(x, y, r, Math.PI * 0.9, Math.PI * 1.9); g.stroke();
        g.strokeStyle = 'rgba(0,0,0,0.15)'; g.beginPath(); g.arc(x, y, r, -0.1, Math.PI * 0.9); g.stroke();
      }
      break;
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  for (const tx of [t, emissive]) {
    if (!tx) continue;
    tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
    tx.anisotropy = aniso;
  }
  if (emissive) emissive.colorSpace = THREE.SRGBColorSpace;
  return { map: t, emissive };
}

function roadTexture(rd, half, aniso) {
  const W = 512, H = 640;
  const [cv, g] = canvas(W, H);
  const rng = mulberry32(11);
  const total = half * 2 + 1.6;
  const px = (x) => ((x + total / 2) / total) * W;
  g.fillStyle = hex(rd.color); g.fillRect(0, 0, W, H);
  let emissive = null;
  const line = rd.line != null ? hex(rd.line) : null;
  switch (rd.style) {
    case 'asphalt':
      speckle(g, W, H, 11000, 0.06, 0.14, 2, rng);
      for (const x of [-half * 0.5, half * 0.5]) { const gr = g.createLinearGradient(px(x) - 30, 0, px(x) + 30, 0); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.08)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(px(x) - 30, 0, 60, H); }
      for (let i = 0; i < 5; i++) { g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1.5; g.beginPath(); let x = rng() * W, y = rng() * H; g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (rng() - 0.5) * 40; y += rng() * 30; g.lineTo(x, y); } g.stroke(); }
      if (line) {
        g.fillStyle = line; g.globalAlpha = 0.9;
        for (const s of [-1, 1]) g.fillRect(px(s * (half - 0.2)) - 5, 0, 10, H);
        g.globalAlpha = 0.8;
        for (let k = 0; k < 4; k++) g.fillRect(px(0) - 5, k * 160 + 30, 10, 90);
        g.globalAlpha = 1;
      }
      break;
    case 'boardwalk':
      for (let y = 0; y < H; y += 32) {
        const c = new THREE.Color(rd.color).multiplyScalar(0.85 + rng() * 0.3);
        g.fillStyle = hex(c); g.fillRect(0, y, W, 30);
        g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, y + 30, W, 2);
        for (let i = 0; i < 60; i++) { g.fillStyle = 'rgba(80,50,20,0.15)'; g.fillRect(rng() * W, y + rng() * 30, 20 + rng() * 40, 1); }
      }
      for (const x of [px(-half), px(half)]) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x - 4, 0, 8, H); }
      break;
    case 'dirt':
      speckle(g, W, H, 9000, 0.08, 0.16, 3, rng);
      for (const x of [-half * 0.45, half * 0.45]) { g.fillStyle = 'rgba(40,25,10,0.25)'; g.fillRect(px(x) - 26, 0, 52, H); }
      for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${90 + rng() * 40 | 0},${80 + rng() * 30 | 0},${70},0.5)`; g.beginPath(); g.ellipse(rng() * W, rng() * H, 3 + rng() * 6, 2 + rng() * 4, 0, 0, 7); g.fill(); }
      for (const s of [-1, 1]) { const gr = g.createLinearGradient(px(s * half) - s * 40, 0, px(s * half), 0); gr.addColorStop(0, 'rgba(60,90,40,0)'); gr.addColorStop(1, 'rgba(60,90,40,0.6)'); g.fillStyle = gr; g.fillRect(Math.min(px(s * half), px(s * half) - s * 40), 0, 40, H); }
      break;
    case 'snow':
      speckle(g, W, H, 6000, 0.25, 0.05, 2, rng);
      for (const x of [-half * 0.5, half * 0.5]) { for (const d of [-14, 14]) { g.fillStyle = 'rgba(70,90,120,0.22)'; g.fillRect(px(x) + d - 7, 0, 14, H); } }
      if (line) { g.fillStyle = line; g.globalAlpha = 0.85; for (let k = 0; k < 8; k++) for (const s of [-1, 1]) g.fillRect(px(s * (half - 0.1)) - 5, k * 80, 10, 40); g.globalAlpha = 1; }
      break;
    case 'basalt': {
      speckle(g, W, H, 9000, 0.04, 0.2, 2, rng);
      const [ecv, eg] = canvas(W, H);
      eg.fillStyle = '#000'; eg.fillRect(0, 0, W, H);
      for (let y = 0; y < H; y += 80) for (let x = (y / 80) % 2 ? 0 : -60; x < W; x += 120) {
        g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 4; g.strokeRect(x, y, 120, 80);
        eg.strokeStyle = '#ff5a10'; eg.lineWidth = 2; eg.strokeRect(x, y, 120, 80);
      }
      if (line) for (const s of [-1, 1]) { eg.fillStyle = line; eg.fillRect(px(s * (half - 0.2)) - 4, 0, 8, H); }
      emissive = new THREE.CanvasTexture(ecv);
      break;
    }
    case 'metal': {
      g.fillStyle = hex(rd.color); g.fillRect(0, 0, W, H);
      for (let y = 0; y < H; y += 64) for (let x = 0; x < W; x += 64) {
        g.fillStyle = `rgba(255,255,255,${0.03 + rng() * 0.05})`; g.fillRect(x + 2, y + 2, 60, 60);
        g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x, y, 64, 2); g.fillRect(x, y, 2, 64);
        g.fillStyle = 'rgba(255,255,255,0.25)'; for (const [a, b] of [[6, 6], [56, 6], [6, 56], [56, 56]]) g.fillRect(x + a, y + b, 3, 3);
      }
      const [ecv, eg] = canvas(W, H);
      eg.fillStyle = '#000'; eg.fillRect(0, 0, W, H);
      if (line) for (const s of [-1, 1]) { eg.fillStyle = line; for (let k = 0; k < 10; k++) eg.fillRect(px(s * (half - 0.2)) - 4, k * 64 + 10, 8, 40); }
      emissive = new THREE.CanvasTexture(ecv);
      break;
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  for (const tx of [t, emissive]) {
    if (!tx) continue;
    tx.wrapS = THREE.ClampToEdgeWrapping; tx.wrapT = THREE.RepeatWrapping; tx.anisotropy = aniso;
  }
  if (emissive) emissive.colorSpace = THREE.SRGBColorSpace;
  return { map: t, emissive, width: total };
}

// ---------------------------------------------------------------- weather
const WEATHER = {
  snow:      { n: 1, vel: [0.4, -1.6, 0], size: 0.16, color: [1, 1, 1, 0.9], add: false, sway: 0.8 },
  rain:      { n: 1.3, vel: [0.6, -22, 0], size: 0.5, color: [0.7, 0.8, 1, 0.45], add: false, sway: 0, streak: 1 },
  dust:      { n: 0.5, vel: [1.8, -0.1, 0.4], size: 0.12, color: [1, 0.9, 0.7, 0.35], add: false, sway: 0.6 },
  embers:    { n: 0.7, vel: [0.3, 1.6, 0], size: 0.14, color: [4, 1.4, 0.3, 1], add: true, sway: 1.2 },
  fireflies: { n: 0.35, vel: [0, 0.1, 0], size: 0.16, color: [2.2, 3.2, 0.8, 1], add: true, sway: 1.5, blink: 1 },
  spores:    { n: 0.45, vel: [0.2, 0.25, 0], size: 0.13, color: [1.2, 2.2, 0.8, 0.8], add: true, sway: 1.0, blink: 1 },
  leaves:    { n: 0.25, vel: [0.8, -1.1, 0], size: 0.2, color: [0.95, 0.55, 0.2, 0.95], add: false, sway: 1.4 },
};

class Weather {
  constructor(scene, max = 2400) {
    this.max = max;
    const seeds = new Float32Array(max * 4);
    for (let i = 0; i < max * 4; i++) seeds[i] = Math.random();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    geo.setDrawRange(0, 0);
    this.u = {
      uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(70, 30, 90) },
      uVel: { value: new THREE.Vector3() }, uSize: { value: 0.1 }, uScale: { value: 500 }, uColor: { value: new THREE.Vector4(1, 1, 1, 1) },
      uSway: { value: 0 }, uStreak: { value: 0 }, uBlink: { value: 0 },
    };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false,
      vertexShader: /* glsl */`
        attribute vec4 aSeed;
        uniform float uTime, uSize, uScale, uSway, uBlink;
        uniform vec3 uCam, uBox, uVel;
        varying float vA;
        void main(){
          vec3 p = aSeed.xyz * uBox + uVel * uTime * (0.7 + aSeed.w * 0.6);
          p.x += sin(uTime * (0.7 + aSeed.w) + aSeed.y * 30.0) * uSway;
          p.z += cos(uTime * (0.6 + aSeed.x) + aSeed.z * 30.0) * uSway * 0.6;
          vec3 c = uCam + vec3(0.0, 2.0, -uBox.z * 0.35);
          p = mod(p - c + uBox * 0.5, uBox) - uBox * 0.5 + c;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp(uSize * uScale / -mv.z, 0.0, 64.0);
          vA = mix(1.0, 0.5 + 0.5 * sin(uTime * 3.0 + aSeed.w * 40.0), uBlink) * smoothstep(80.0, 20.0, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        uniform vec4 uColor;
        uniform float uStreak;
        varying float vA;
        void main(){
          vec2 d = gl_PointCoord - 0.5;
          float a = mix(smoothstep(0.5, 0.1, length(d)), smoothstep(0.08, 0.0, abs(d.x)) * smoothstep(0.5, 0.2, abs(d.y)), uStreak);
          gl_FragColor = vec4(uColor.rgb, uColor.a * a * vA);
        }`,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 11;
    this.geo = geo;
    scene.add(this.points);
    this.density = 1;
  }

  set(type, quality = 1) {
    const w = WEATHER[type];
    if (!w) { this.points.visible = false; return; }
    this.points.visible = true;
    const n = Math.floor(Math.min(this.max, 1800 * w.n * quality));
    this.geo.setDrawRange(0, n);
    this.u.uVel.value.set(...w.vel);
    this.u.uSize.value = w.size;
    this.u.uColor.value.set(...w.color);
    this.u.uSway.value = w.sway;
    this.u.uStreak.value = w.streak || 0;
    this.u.uBlink.value = w.blink || 0;
    this.mat.blending = w.add ? THREE.AdditiveBlending : THREE.NormalBlending;
    this.mat.needsUpdate = true;
    this.type = type;
  }

  update(dt, camera) {
    this.u.uTime.value += dt;
    this.u.uCam.value.copy(camera.position);
  }
}

// ---------------------------------------------------------------- world
export class World {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.time = 0;
    this.maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const C = () => new THREE.Color();
    this.su = {
      uTop: { value: C() }, uHorizon: { value: C() }, uSun: { value: C() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uFog: { value: C() }, uTime: { value: 0 }, uCloud: { value: 1 }, uNight: { value: 0 },
      uPlanet: { value: 0 }, uPlanetDir: { value: new THREE.Vector3(-0.5, 0.35, -1) },
    };
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), skyMaterial(this.su));
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    scene.add(this.sky);

    // lights
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1.2);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.5);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = -18; sc.right = 18; sc.top = 26; sc.bottom = -26; sc.near = 1; sc.far = 90;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.mapSize.set(1024, 1024);
    scene.add(this.sun, this.sun.target);
    this.shadowDir = new THREE.Vector3(0.38, 1, 0.42).normalize();
    scene.fog = new THREE.Fog(0xffffff, 60, 260);

    // ground
    this.groundMat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
    const gg = new THREE.PlaneGeometry(1800, 1800, 1, 1); gg.rotateX(-Math.PI / 2);
    const uv = gg.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1800 / GROUND_TILE, uv.getY(i) * 1800 / GROUND_TILE);
    this.ground = new THREE.Mesh(gg, this.groundMat);
    this.ground.receiveShadow = true;
    this.ground.renderOrder = -2;
    scene.add(this.ground);

    // road strip
    this.roadMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    this.road = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.roadMat);
    this.road.receiveShadow = true;
    this.road.renderOrder = -1;
    scene.add(this.road);
    this.curbMat = new THREE.MeshStandardMaterial({ color: 0xcfcfcf, roughness: 0.7 });
    this.curbs = [];
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.16, 1), this.curbMat);
      m.receiveShadow = true;
      m.userData.side = s;
      scene.add(m); this.curbs.push(m);
    }

    // ocean (beach regions)
    this.wu = {
      uDeep: { value: C() }, uShallow: { value: C() }, uTop: this.su.uTop, uHorizon: this.su.uHorizon, uSun: this.su.uSun,
      uSunDir: this.su.uSunDir, uFog: this.su.uFog, uTime: this.su.uTime, uFogNear: { value: 60 }, uFogFar: { value: 260 }, uShore: { value: -30 },
    };
    const wg = new THREE.PlaneGeometry(1400, 1800, 1, 1); wg.rotateX(-Math.PI / 2);
    this.water = new THREE.Mesh(wg, waterMaterial(this.wu));
    this.water.frustumCulled = false;
    this.water.visible = false;
    scene.add(this.water);

    this.weather = new Weather(scene);

    // scenery
    this.propMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.04, envMapIntensity: 0.6 });
    this.glowMats = {
      lamp: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
      win: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
      always: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    };
    this.kinds = [];
    this.chunks = new Array(N_CHUNKS).fill(null).map(() => ({ k: null, items: [], fires: [], smokers: [] }));
    this.fires = [];
    this.smokers = [];
    this.fx = null;
    this.quality = 'high';
    this.layout = { roadHalf: 5.2, mode: 'run', seed: 1 };
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3();
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.fireT = 0;
  }

  /** Configure everything for one level. */
  setLevel(info, layout) {
    const region = info.region;
    this.region = region;
    this.info = info;
    this.layout = layout;
    const A = atmosphere(region, info.tod, info.seed);
    this.atmos = A;
    // sky + fog + light
    this.su.uTop.value.copy(A.top); this.su.uHorizon.value.copy(A.horizon); this.su.uSun.value.copy(A.sun);
    this.su.uSunDir.value.copy(A.sunDir); this.su.uFog.value.copy(A.fog);
    this.su.uCloud.value = A.cloud; this.su.uNight.value = A.night;
    this.su.uPlanet.value = region.planet ? 1 : 0;
    this.scene.fog.color.copy(A.fog); this.scene.fog.near = A.fogNear; this.scene.fog.far = A.fogFar;
    this.hemi.color.copy(A.hemiSky); this.hemi.groundColor.copy(A.hemiGround); this.hemi.intensity = A.hemiI;
    this.sun.color.copy(A.sun); this.sun.intensity = A.sunI;
    this.shadowDir.copy(A.sunDir); this.shadowDir.y = Math.max(0.55, this.shadowDir.y); this.shadowDir.normalize();
    this.wu.uFogNear.value = A.fogNear; this.wu.uFogFar.value = A.fogFar * 1.3;

    // ground + road textures
    for (const t of [this.groundMat.map, this.groundMat.emissiveMap, this.roadMat.map, this.roadMat.emissiveMap]) t?.dispose();
    const gt = groundTexture(region.ground, this.maxAniso);
    this.groundMat.map = gt.map;
    this.groundMat.emissiveMap = gt.emissive;
    this.groundMat.emissive.set(gt.emissive ? 0xffffff : 0x000000);
    this.groundMat.emissiveIntensity = gt.emissive ? 1.6 : 0;
    this.groundMat.roughness = region.ground.pattern === 'snow' ? 0.7 : 0.92;
    this.groundMat.needsUpdate = true;
    const rt = roadTexture(region.road, layout.roadHalf, this.maxAniso);
    this.roadMat.map = rt.map;
    this.roadMat.emissiveMap = rt.emissive;
    this.roadMat.emissive.set(rt.emissive ? 0xffffff : 0x000000);
    this.roadMat.emissiveIntensity = rt.emissive ? 1.8 : 0;
    this.roadMat.needsUpdate = true;
    this.roadW = rt.width;
    const roadLen = 900;
    this.road.geometry.dispose();
    const rg = new THREE.PlaneGeometry(rt.width, roadLen); rg.rotateX(-Math.PI / 2);
    const ruv = rg.attributes.uv;
    for (let i = 0; i < ruv.count; i++) ruv.setY(i, ruv.getY(i) * roadLen / ROAD_TILE);
    this.road.geometry = rg;
    this.road.position.y = 0.012;
    const curbs = ['asphalt', 'snow', 'metal', 'basalt'].includes(region.road.style);
    this.curbMat.color.set(region.road.style === 'basalt' ? 0x3a2a26 : region.road.style === 'metal' ? 0x8a92a0 : 0xd0d0cc);
    for (const c of this.curbs) {
      c.visible = curbs;
      c.scale.set(1, 1, roadLen);
      c.position.set(c.userData.side * (rt.width / 2 + 0.1), 0.08, 0);
    }

    // ocean
    this.water.visible = !!region.water;
    if (region.water) {
      this.wu.uDeep.value.set(region.water.deep);
      this.wu.uShallow.value.set(region.water.shallow);
      this.wu.uShore.value = region.water.x;
      this.water.position.set(region.water.x - 700, 0.06, 0);
    }

    // weather
    this.weatherType = region.weather === 'rain' && A.tod !== 'night' && A.tod !== 'overcast' ? 'none' : region.weather;
    if (region.id === 'arctic' && A.tod === 'day' && info.idx % 3 === 0) this.weatherType = 'none';
    this.weather.set(this.weatherType, this.q?.fx ?? 1);

    // glow strengths
    const lampK = A.lamps ? 1.0 : 0.12;
    this.glowMats.lamp.color.setRGB(region.lamp[0] * lampK, region.lamp[1] * lampK, region.lamp[2] * lampK);
    const winK = 0.25 + A.night * 1.6;
    this.glowMats.win.color.setRGB(winK, winK, winK);
    this.glowMats.always.color.setRGB(2.2, 2.2, 2.2);

    this.buildKinds();
    for (const c of this.chunks) c.k = null;
    this.chunkSig = '';

    // environment map for glossy reflections (rendered from the sky only)
    const envScene = new THREE.Scene();
    const envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMaterial(this.su));
    envScene.add(envSky);
    if (this.envRT) this.envRT.dispose();
    this.envRT = this.pmrem.fromScene(envScene, 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.35 + (1 - A.night) * 0.45;
    envSky.geometry.dispose(); envSky.material.dispose();
  }

  /** (Re)build the instanced meshes for every prop kind of the region. */
  buildKinds() {
    for (const k of this.kinds) {
      this.scene.remove(k.mesh); k.mesh.geometry.dispose(); k.mesh.dispose();
      if (k.glow) { this.scene.remove(k.glow); k.glow.geometry.dispose(); k.glow.dispose(); }
    }
    this.kinds = [];
    this.kindIndex = {};
    const reg = this.region;
    const zones = { near: reg.near, mid: reg.mid, far: reg.far };
    const seen = new Set();
    const cap = N_CHUNKS * 30;
    for (const zone of Object.keys(zones)) {
      for (const [kind] of zones[zone]) {
        if (seen.has(kind)) continue;
        seen.add(kind);
        const variants = zone === 'near' ? 2 : 3;
        const list = [];
        for (let v = 0; v < variants; v++) {
          const p = buildProp(kind, this.info.seed * 31 + v * 977 + kind.length);
          const mesh = new THREE.InstancedMesh(p.geo, this.propMat, cap);
          mesh.count = 0;
          mesh.frustumCulled = false;
          mesh.receiveShadow = zone !== 'far';
          mesh.castShadow = false;
          this.scene.add(mesh);
          let glow = null;
          if (p.glow) {
            glow = new THREE.InstancedMesh(p.glow, p.alwaysGlow ? this.glowMats.always : p.lamp ? this.glowMats.lamp : this.glowMats.win, cap);
            glow.count = 0;
            glow.frustumCulled = false;
            this.scene.add(glow);
          }
          const entry = { kind, mesh, glow, r: p.r, smoke: p.smoke || 0, n: 0 };
          this.kinds.push(entry);
          list.push(entry);
        }
        this.kindIndex[kind] = list;
      }
    }
  }

  setQuality(q, preset) {
    this.quality = q;
    this.q = preset;
    const size = q === 'high' ? 2048 : 1024;
    this.sun.castShadow = q !== 'low';
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    }
    if (this.weatherType) this.weather.set(this.weatherType, preset?.fx ?? 1);
  }

  /** Deterministic scenery placements for chunk k. */
  planChunk(k) {
    const reg = this.region;
    const L = this.layout;
    const r = mulberry32(this.info.seed * 1013 + k * 7349 + 5);
    const z0 = -k * CHUNK_L;
    const items = [], fires = [], smokers = [];
    const placed = [];
    const pick = (list) => {
      let tot = 0; for (const [, w] of list) tot += w;
      let x = r() * tot;
      for (const [kind, w] of list) { x -= w; if (x <= 0) return kind; }
      return list[0][0];
    };
    const H = L.roadHalf + 0.9;
    const zones = [
      ['near', reg.near, 12, H + 0.8, H + 11],
      ['mid', reg.mid, 8, H + 12, H + 50],
      ['far', reg.far, 4, H + 70, H + 260],
    ];
    const waterX = reg.water ? reg.water.x : -1e9;
    for (const [zone, list, count, x0, x1] of zones) {
      for (let i = 0; i < count; i++) {
        const kind = pick(list);
        const vars = this.kindIndex[kind];
        const e = vars[Math.floor(r() * vars.length)];
        let side = r() < 0.5 ? -1 : 1;
        if (reg.oneSided && zone !== 'near') side = 1;
        let ok = false, x = 0, z = 0;
        for (let tries = 0; tries < 6 && !ok; tries++) {
          x = side * (x0 + e.r + r() * Math.max(1, x1 - x0 - e.r));
          z = z0 - r() * CHUNK_L;
          if (L.arena && z > L.arena.zMin - e.r && z < L.arena.zMax + e.r && Math.abs(x) < L.arena.half + e.r) continue;
          if (x - e.r < waterX + 4) continue;
          ok = true;
          for (const p of placed) { if ((p.x - x) ** 2 + (p.z - z) ** 2 < (p.r + e.r) ** 2) { ok = false; break; } }
        }
        if (!ok) continue;
        placed.push({ x, z, r: e.r });
        const s = zone === 'far' ? 0.8 + r() * 0.5 : 0.85 + r() * 0.3;
        const ry = zone === 'near' && (kind === 'fence' || kind === 'picket' || kind === 'hedge' || kind === 'barrier') ? Math.PI / 2 + (r() - 0.5) * 0.2 : r() * Math.PI * 2;
        items.push({ e, x, z, s, ry });
        if (e.smoke && zone !== 'near') smokers.push({ x, y: e.smoke * s, z, s: zone === 'far' ? 3 : 1.5 });
        if (zone !== 'far' && r() < (reg.fires || 0) * 0.35 && (kind === 'wreck' || kind === 'car' || kind === 'barrels' || kind === 'bus' || kind === 'ambulance' || kind === 'tent' || kind === 'hut' || kind === 'house' || kind === 'deadtree' || kind === 'cabin' || kind === 'pallets')) {
          fires.push({ x, y: kind === 'house' || kind === 'cabin' ? 3 : 1, z, s: kind === 'house' || kind === 'cabin' ? 2 : 1 });
        }
      }
    }
    return { items, fires, smokers };
  }

  rebuildInstances() {
    for (const k of this.kinds) k.n = 0;
    this.fires = []; this.smokers = [];
    const m = this._m;
    for (const c of this.chunks) {
      if (c.k === null) continue;
      for (const it of c.items) {
        const e = it.e;
        if (e.n >= e.mesh.instanceMatrix.count) continue;
        this._v.set(it.x, 0, it.z); this._e.set(0, it.ry, 0); this._q.setFromEuler(this._e); this._s.set(it.s, it.s, it.s);
        m.compose(this._v, this._q, this._s);
        e.mesh.setMatrixAt(e.n, m);
        if (e.glow) e.glow.setMatrixAt(e.n, m);
        e.n++;
      }
      this.fires.push(...c.fires);
      this.smokers.push(...c.smokers);
    }
    for (const k of this.kinds) {
      k.mesh.count = k.n; k.mesh.instanceMatrix.needsUpdate = true;
      if (k.glow) { k.glow.count = k.n; k.glow.instanceMatrix.needsUpdate = true; }
    }
  }

  update(dt, camera, focusX, focusZ) {
    this.time += dt;
    this.su.uTime.value = this.time;
    this.sky.position.copy(camera.position);
    const cz = camera.position.z;
    this.ground.position.set(0, 0, Math.round(cz / GROUND_TILE) * GROUND_TILE);
    this.road.position.z = Math.round((cz - 300) / ROAD_TILE) * ROAD_TILE;
    for (const c of this.curbs) c.position.z = this.road.position.z;
    if (this.water.visible) this.water.position.z = Math.round(cz / 50) * 50;
    this.weather.update(dt, camera);

    // shadows follow the action, snapped to texels to avoid shimmering
    const tz = focusZ - 9;
    this.sun.target.position.set(focusX * 0.5, 0, tz);
    this.sun.position.set(focusX * 0.5 + this.shadowDir.x * 45, this.shadowDir.y * 45, tz + this.shadowDir.z * 45);
    const texel = (this.sun.shadow.camera.right - this.sun.shadow.camera.left) / this.sun.shadow.mapSize.x;
    for (const v of [this.sun.position, this.sun.target.position]) { v.x = Math.round(v.x / texel) * texel; v.z = Math.round(v.z / texel) * texel; }

    // recycle scenery chunks
    const kc = Math.floor(-cz / CHUNK_L);
    const want = new Set();
    for (let k = kc - 1; k < kc - 1 + N_CHUNKS; k++) want.add(k);
    const free = [];
    let changed = false;
    this.chunks.forEach((c) => { if (c.k === null || !want.has(c.k)) free.push(c); else want.delete(c.k); });
    for (const k of want) {
      const c = free.pop(); if (!c) break;
      Object.assign(c, this.planChunk(k), { k });
      changed = true;
    }
    if (changed) this.rebuildInstances();

    // burning wrecks and smoke columns
    if (this.fx) {
      this.fireT += dt;
      const q = this.q?.fx ?? 1;
      const rate = 1 / (26 * q);
      while (this.fireT > rate) {
        this.fireT -= rate;
        for (const f of this.fires) {
          if (Math.abs(f.z - cz) > 140 || Math.random() > 0.55) continue;
          const s = f.s;
          this.fx.add.emit(f.x + (Math.random() - 0.5) * 0.8 * s, f.y + Math.random() * 0.3, f.z + (Math.random() - 0.5) * 0.8 * s, (Math.random() - 0.5) * 0.5, 2 + Math.random() * 2, (Math.random() - 0.5) * 0.5, 0.5 + Math.random() * 0.4, 0.9 * s, 0.3 * s, [4, 1.7, 0.4, 1], [1.5, 0.3, 0.05, 0], -0.5, 0.5);
          if (Math.random() < 0.35) this.fx.smoke.emit(f.x, f.y + 1.2 * s, f.z, 0.3, 1.6 + Math.random(), 0, 2.4 + Math.random(), 1.0 * s, 3.4 * s, [0.12, 0.11, 0.11, 0.55], [0.2, 0.2, 0.21, 0], -0.2, 0.2);
        }
        for (const sm of this.smokers) {
          if (Math.abs(sm.z - cz) > 380 || Math.random() > 0.25) continue;
          const s = sm.s;
          this.fx.smoke.emit(sm.x + (Math.random() - 0.5) * s, sm.y, sm.z, 0.8 * s, 1.2 * s, 0, 5 + Math.random() * 3, 2.5 * s, 9 * s, [0.35, 0.34, 0.34, 0.5], [0.5, 0.5, 0.52, 0], -0.05, 0.05);
        }
      }
    }
  }
}
