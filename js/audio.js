// ---------------------------------------------------------------------------
// Procedural audio engine.
//
// Every sound effect is *synthesised* (no audio files) using the layering model
// game sound designers use for weapons: transient / crack / body / sub / mechanics
// / tail.  Each recipe is rendered once into an AudioBuffer with an
// OfflineAudioContext (several randomised variations per sound), so runtime cost
// is just a BufferSource per voice.  At playback we add pitch + pan jitter, a
// convolution-reverb send, voice limiting and a master bus compressor.
//
// Music is an adaptive procedural sequencer (menu / run / boss intensity).
// ---------------------------------------------------------------------------

const SR = 44100;

// ---------- DSP helpers (work on any BaseAudioContext) ----------

let NOISE = null;
function noiseData() {
  if (NOISE) return NOISE;
  const len = SR * 3;
  const white = new Float32Array(len);
  const pink = new Float32Array(len);
  const brown = new Float32Array(len);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    white[i] = w;
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    pink[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
    last = (last + 0.02 * w) / 1.02;
    brown[i] = last * 3.5;
  }
  NOISE = { white, pink, brown };
  return NOISE;
}

function noiseSrc(c, color = 'white') {
  const d = noiseData()[color];
  const buf = c.createBuffer(1, d.length, c.sampleRate);
  buf.copyToChannel(d, 0);
  const s = c.createBufferSource();
  s.buffer = buf;
  return s;
}

function curve(amount) {
  const n = 1024, k = amount;
  const cv = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    cv[i] = Math.tanh(x * k) / Math.tanh(k);
  }
  return cv;
}

/** Percussive envelope on a gain param: fast attack then exponential decay. */
function env(g, t, a, peak, d, hold = 0) {
  g.setValueAtTime(0.00001, t);
  g.linearRampToValueAtTime(peak, t + Math.max(0.0005, a));
  if (hold > 0) g.setValueAtTime(peak, t + a + hold);
  g.setTargetAtTime(0.00001, t + a + hold, Math.max(0.002, d / 4.5));
}

/** Filtered noise layer. */
function nz(c, out, o) {
  const t = o.t || 0;
  const src = noiseSrc(c, o.color || 'white');
  let node = src;
  if (o.type !== 'none') {
    const f = c.createBiquadFilter();
    f.type = o.type || 'bandpass';
    f.frequency.setValueAtTime(o.f || 1000, t);
    if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + (o.sweep || o.d || 0.1));
    f.Q.value = o.q ?? 0.8;
    node.connect(f); node = f;
  }
  if (o.f3type) {
    const f = c.createBiquadFilter();
    f.type = o.f3type; f.frequency.value = o.f3; f.Q.value = 0.7;
    node.connect(f); node = f;
  }
  if (o.drive) {
    const ws = c.createWaveShaper(); ws.curve = curve(o.drive); ws.oversample = '2x';
    node.connect(ws); node = ws;
  }
  const g = c.createGain();
  env(g.gain, t, o.a ?? 0.001, o.gain ?? 1, o.d ?? 0.1, o.hold || 0);
  node.connect(g);
  if (o.pan) {
    const p = c.createStereoPanner(); p.pan.value = o.pan; g.connect(p); p.connect(out);
  } else g.connect(out);
  const len = (o.a ?? 0.001) + (o.hold || 0) + (o.d ?? 0.1) * 1.6 + 0.05;
  // random start offset so every layer is decorrelated
  src.start(t, Math.random() * Math.max(0, 2.9 - len), len);
  return g;
}

/** Oscillator layer with optional pitch sweep. */
function tone(c, out, o) {
  const t = o.t || 0;
  const osc = c.createOscillator();
  osc.type = o.type || 'sine';
  osc.frequency.setValueAtTime(o.f, t);
  if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t + (o.sweep || o.d || 0.1));
  if (o.detune) osc.detune.value = o.detune;
  let node = osc;
  if (o.lp) {
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(o.lp, t);
    if (o.lp2) f.frequency.exponentialRampToValueAtTime(o.lp2, t + (o.lpSweep || o.d || 0.1));
    f.Q.value = o.lpq ?? 0.7;
    node.connect(f); node = f;
  }
  if (o.drive) {
    const ws = c.createWaveShaper(); ws.curve = curve(o.drive);
    node.connect(ws); node = ws;
  }
  const g = c.createGain();
  env(g.gain, t, o.a ?? 0.002, o.gain ?? 1, o.d ?? 0.2, o.hold || 0);
  node.connect(g);
  if (o.pan) { const p = c.createStereoPanner(); p.pan.value = o.pan; g.connect(p); p.connect(out); }
  else g.connect(out);
  osc.start(t);
  osc.stop(t + (o.a ?? 0.002) + (o.hold || 0) + (o.d ?? 0.2) * 1.6 + 0.05);
  return g;
}

const bell = (c, out, t, f, gain = 0.3, d = 0.5, pan = 0) => {
  tone(c, out, { t, f, gain, d, pan });
  tone(c, out, { t, f: f * 2.005, gain: gain * 0.35, d: d * 0.6, pan });
  tone(c, out, { t, f: f * 3.01, gain: gain * 0.12, d: d * 0.35, pan });
};

const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);

// ---------- Weapon synthesis ----------

function gunshot(c, out, r, p) {
  const v = (x, amt = 0.12) => x * (1 + (r() * 2 - 1) * amt);
  // 1. transient: very short bright click
  nz(c, out, { type: 'highpass', f: v(3500), q: 0.7, a: 0.0003, d: 0.006, gain: 0.9 * (p.click ?? 1) });
  // 2. crack: band-passed, overdriven noise burst
  nz(c, out, { type: 'bandpass', f: v(p.crackF), q: p.crackQ ?? 0.9, a: 0.0005, d: v(p.crackD), gain: p.crackG ?? 1, drive: p.drive ?? 2.5 });
  if (p.crack2) nz(c, out, { type: 'bandpass', f: v(p.crack2), q: 1.2, a: 0.0003, d: 0.02, gain: 0.5 });
  // 3. body: low-passed noise thump
  nz(c, out, { type: 'lowpass', f: v(p.bodyF), f2: v(p.bodyF * 0.4), q: 0.9, a: 0.001, d: v(p.bodyD), gain: p.bodyG ?? 0.9, color: 'pink', drive: 1.6 });
  // 4. sub: pitched sine drop (the "punch")
  tone(c, out, { type: 'sine', f: v(p.subF0, 0.08), f2: p.subF1, sweep: p.subD * 0.8, a: 0.001, d: v(p.subD), gain: p.subG ?? 0.9, drive: 1.3 });
  // 5. mechanics: action / slide / pump clacks
  for (const m of p.mech || []) {
    const t = m.t * (1 + (r() - 0.5) * 0.08);
    nz(c, out, { t, type: 'bandpass', f: v(m.f || 3800), q: m.q || 6, a: 0.0005, d: m.d || 0.018, gain: m.g || 0.22 });
    if (m.knock) tone(c, out, { t, f: v(m.knock), a: 0.001, d: 0.03, gain: m.g * 0.8 });
  }
  // 6. tail: outdoor rumble + slap-back echo, slightly wide
  nz(c, out, { t: 0.004, type: 'lowpass', f: v(p.tailF ?? 900), f2: 200, sweep: p.tailD, q: 0.5, a: 0.012, d: v(p.tailD), gain: p.tailG, color: 'brown', pan: -0.35 });
  nz(c, out, { t: 0.016, type: 'lowpass', f: v(p.tailF ?? 900), f2: 180, sweep: p.tailD, q: 0.5, a: 0.015, d: v(p.tailD * 0.9), gain: p.tailG * 0.85, color: 'brown', pan: 0.35 });
  if (p.echo) {
    nz(c, out, { t: v(p.echo, 0.1), type: 'bandpass', f: v(p.crackF * 0.6), q: 0.7, a: 0.004, d: p.crackD * 2.2, gain: 0.14, pan: r() > 0.5 ? 0.5 : -0.5 });
  }
}

const RECIPES = {
  gun_pistol: { dur: 0.8, vars: 4, fn: (c, o, r) => gunshot(c, o, r, {
    crackF: 2100, crackD: 0.05, bodyF: 1300, bodyD: 0.09, subF0: 175, subF1: 55, subD: 0.09, subG: 0.85,
    tailD: 0.42, tailG: 0.24, echo: 0.11, drive: 2.6,
    mech: [{ t: 0.045, f: 4200, g: 0.12 }, { t: 0.063, f: 3100, g: 0.1, knock: 900 }] }) },
  gun_smg: { dur: 0.55, vars: 5, fn: (c, o, r) => gunshot(c, o, r, {
    crackF: 2700, crackD: 0.032, bodyF: 1600, bodyD: 0.055, subF0: 210, subF1: 70, subD: 0.05, subG: 0.6,
    tailD: 0.28, tailG: 0.16, echo: 0.085, drive: 2.2, click: 0.8,
    mech: [{ t: 0.028, f: 4800, g: 0.08 }] }) },
  gun_rifle: { dur: 1.1, vars: 4, fn: (c, o, r) => gunshot(c, o, r, {
    crackF: 1650, crackD: 0.07, crack2: 4600, bodyF: 950, bodyD: 0.13, subF0: 145, subF1: 42, subD: 0.14, subG: 1.1,
    tailD: 0.78, tailG: 0.32, tailF: 1100, echo: 0.14, drive: 3.4,
    mech: [{ t: 0.05, f: 3600, g: 0.12 }, { t: 0.072, f: 2600, g: 0.1, knock: 700 }] }) },
  gun_shotgun: { dur: 1.4, vars: 3, fn: (c, o, r) => gunshot(c, o, r, {
    crackF: 1250, crackD: 0.1, crackG: 1.1, bodyF: 700, bodyD: 0.24, bodyG: 1.0, subF0: 100, subF1: 34, subD: 0.28, subG: 1.3,
    tailD: 1.1, tailG: 0.42, tailF: 800, echo: 0.19, drive: 4,
    mech: [ // pump: rack back, then forward
      { t: 0.30, f: 2200, q: 3, d: 0.035, g: 0.32, knock: 260 },
      { t: 0.43, f: 1700, q: 3, d: 0.045, g: 0.38, knock: 200 },
    ] }) },
  gun_minigun: { dur: 0.4, vars: 5, fn: (c, o, r) => gunshot(c, o, r, {
    crackF: 2350, crackD: 0.028, bodyF: 1250, bodyD: 0.045, subF0: 190, subF1: 62, subD: 0.04, subG: 0.75,
    tailD: 0.22, tailG: 0.12, drive: 2.8, click: 0.7 }) },
  gun_plasma: { dur: 0.9, vars: 4, fn: (c, o, r) => {
    const f = 1500 * (0.9 + r() * 0.2);
    tone(c, o, { type: 'sawtooth', f, f2: 180, sweep: 0.16, lp: 6000, lp2: 600, a: 0.001, d: 0.2, gain: 0.35 });
    tone(c, o, { type: 'square', f: f * 0.502, f2: 90, sweep: 0.18, lp: 3000, lp2: 300, a: 0.001, d: 0.22, gain: 0.22, detune: 9 });
    tone(c, o, { type: 'sine', f: 220, f2: 50, sweep: 0.12, a: 0.001, d: 0.15, gain: 0.8 });
    nz(c, o, { type: 'bandpass', f: 5000, f2: 900, q: 2, a: 0.001, d: 0.12, gain: 0.35 });
    nz(c, o, { t: 0.01, type: 'lowpass', f: 1400, f2: 300, a: 0.02, d: 0.5, gain: 0.15, color: 'pink', pan: 0.4 });
    nz(c, o, { t: 0.02, type: 'lowpass', f: 1400, f2: 300, a: 0.02, d: 0.45, gain: 0.13, color: 'pink', pan: -0.4 });
  } },
  gun_rail: { dur: 1.6, vars: 3, fn: (c, o, r) => {
    tone(c, o, { type: 'sine', f: 500, f2: 3200, sweep: 0.06, a: 0.03, d: 0.03, gain: 0.18 });
    nz(c, o, { t: 0.06, type: 'highpass', f: 2500, a: 0.0005, d: 0.06, gain: 1.0, drive: 3 });
    tone(c, o, { t: 0.06, type: 'sawtooth', f: 2400 * (0.95 + r() * 0.1), f2: 120, sweep: 0.3, lp: 9000, lp2: 400, a: 0.001, d: 0.35, gain: 0.32 });
    tone(c, o, { t: 0.06, type: 'sine', f: 120, f2: 30, sweep: 0.3, a: 0.001, d: 0.4, gain: 1.1, drive: 1.5 });
    nz(c, o, { t: 0.07, type: 'lowpass', f: 2000, f2: 200, sweep: 0.9, a: 0.02, d: 1.0, gain: 0.3, color: 'brown', pan: -0.5 });
    nz(c, o, { t: 0.09, type: 'lowpass', f: 2000, f2: 200, sweep: 0.9, a: 0.02, d: 0.9, gain: 0.28, color: 'brown', pan: 0.5 });
    for (let i = 0; i < 3; i++) bell(c, o, 0.08 + i * 0.03, 2600 + i * 700, 0.05, 0.5, i - 1);
  } },

  // ---------- impacts ----------
  hit_flesh: { norm: 0.8, dur: 0.25, vars: 6, fn: (c, o, r) => {
    nz(c, o, { type: 'bandpass', f: 520 + r() * 400, q: 1.6, a: 0.001, d: 0.06, gain: 0.9, color: 'pink' });
    tone(c, o, { f: 240 + r() * 60, f2: 100, sweep: 0.05, d: 0.06, gain: 0.5 });
    nz(c, o, { type: 'highpass', f: 3000, a: 0.0005, d: 0.012, gain: 0.25 });
  } },
  hit_metal: { norm: 0.75, dur: 0.6, vars: 4, fn: (c, o, r) => {
    const f = 1500 + r() * 900;
    [1, 1.52, 2.33, 3.17].forEach((m, i) => tone(c, o, { f: f * m, a: 0.0005, d: 0.25 / (i + 1) + 0.05, gain: 0.22 / (i + 1) }));
    nz(c, o, { type: 'bandpass', f: 4200, q: 1.5, a: 0.0005, d: 0.02, gain: 0.5 });
    tone(c, o, { f: 320, f2: 140, d: 0.05, gain: 0.3 });
  } },
  gate_hit: { norm: 0.75, dur: 0.4, vars: 1, fn: (c, o) => {
    tone(c, o, { f: 1046.5, a: 0.001, d: 0.18, gain: 0.45 });
    tone(c, o, { f: 2093 * 1.003, a: 0.001, d: 0.1, gain: 0.18 });
    tone(c, o, { type: 'triangle', f: 3139, a: 0.001, d: 0.05, gain: 0.08 });
    nz(c, o, { type: 'highpass', f: 6000, a: 0.0005, d: 0.012, gain: 0.18 });
  } },
  gate_step: { norm: 0.7, dur: 0.35, vars: 1, fn: (c, o) => {
    tone(c, o, { type: 'triangle', f: 880, f2: 1760, sweep: 0.06, a: 0.002, d: 0.14, gain: 0.35 });
    tone(c, o, { f: 2637, t: 0.04, d: 0.12, gain: 0.15 });
  } },
  gate_flip: { dur: 1.2, vars: 1, fn: (c, o) => {
    [72, 76, 79, 84, 88].forEach((m, i) => bell(c, o, i * 0.035, midi(m), 0.22, 0.55, (i - 2) * 0.25));
    nz(c, o, { type: 'highpass', f: 7000, a: 0.05, d: 0.4, gain: 0.08 });
  } },
  gate_good: { dur: 1.3, vars: 2, fn: (c, o, r) => {
    nz(c, o, { type: 'bandpass', f: 350, f2: 3800, sweep: 0.3, q: 1.4, a: 0.12, d: 0.22, gain: 0.55 });
    const root = 72 + (r() > 0.5 ? 0 : 2);
    [0, 4, 7, 12].forEach((s, i) => bell(c, o, 0.08 + i * 0.055, midi(root + s), 0.26, 0.6, (i - 1.5) * 0.3));
    tone(c, o, { t: 0.08, type: 'sine', f: midi(root - 24), d: 0.4, gain: 0.25 });
  } },
  gate_bad: { dur: 1.1, vars: 2, fn: (c, o) => {
    nz(c, o, { type: 'bandpass', f: 2800, f2: 300, sweep: 0.35, q: 1.2, a: 0.08, d: 0.25, gain: 0.5 });
    tone(c, o, { t: 0.05, type: 'sawtooth', f: 330, f2: 105, sweep: 0.45, lp: 1600, a: 0.01, d: 0.45, gain: 0.3 });
    tone(c, o, { t: 0.05, type: 'sawtooth', f: 337, f2: 108, sweep: 0.45, lp: 1600, a: 0.01, d: 0.45, gain: 0.26 });
    tone(c, o, { t: 0.05, f: 90, f2: 45, d: 0.3, gain: 0.5 });
  } },
  field_hit: { norm: 0.6, dur: 0.3, vars: 1, fn: (c, o) => {
    tone(c, o, { type: 'square', f: 1318.5, lp: 3500, a: 0.001, d: 0.08, gain: 0.18 });
    tone(c, o, { f: 1318.5 * 2, a: 0.001, d: 0.06, gain: 0.12 });
    nz(c, o, { type: 'highpass', f: 5000, d: 0.01, gain: 0.12 });
  } },
  field_level: { dur: 1.2, vars: 1, fn: (c, o) => {
    [57, 64, 69, 76].forEach((m, i) => tone(c, o, { type: 'sawtooth', f: midi(m), lp: 400, lp2: 6000, lpSweep: 0.25, a: 0.01, d: 0.6, gain: 0.14, detune: (i - 1.5) * 8, pan: (i - 1.5) * 0.3 }));
    nz(c, o, { type: 'bandpass', f: 500, f2: 6000, sweep: 0.25, q: 1, a: 0.2, d: 0.2, gain: 0.25 });
    tone(c, o, { f: 110, f2: 55, d: 0.3, gain: 0.5 });
  } },

  // ---------- deaths ----------
  enemy_die: { dur: 0.55, vars: 6, fn: (c, o, r) => {
    nz(c, o, { type: 'lowpass', f: 2600, f2: 380, sweep: 0.12, q: 1.2, a: 0.001, d: 0.14, gain: 0.9, color: 'pink', drive: 1.5 });
    tone(c, o, { f: 140 + r() * 30, f2: 45, sweep: 0.12, d: 0.12, gain: 0.8 });
    tone(c, o, { f: 600 + r() * 300, f2: 210, sweep: 0.05, d: 0.05, gain: 0.3 });
    nz(c, o, { t: 0.02, type: 'bandpass', f: 900 + r() * 300, q: 4, a: 0.002, d: 0.08, gain: 0.4 });
  } },
  brute_die: { dur: 1.2, vars: 2, fn: (c, o, r) => {
    nz(c, o, { type: 'lowpass', f: 1800, f2: 200, sweep: 0.35, q: 1, a: 0.002, d: 0.35, gain: 1.0, color: 'pink', drive: 2 });
    tone(c, o, { f: 95, f2: 30, sweep: 0.35, d: 0.38, gain: 1.1, drive: 1.4 });
    tone(c, o, { type: 'sawtooth', f: 160, f2: 60, sweep: 0.4, lp: 700, d: 0.4, gain: 0.25 });
    for (let i = 0; i < 8; i++) nz(c, o, { t: 0.06 + r() * 0.5, type: 'bandpass', f: 1500 + r() * 2500, q: 3, d: 0.02, gain: 0.08 + r() * 0.1 });
  } },
  soldier_die: { dur: 0.45, vars: 3, fn: (c, o, r) => {
    nz(c, o, { type: 'bandpass', f: 420, q: 1, a: 0.001, d: 0.1, gain: 0.7, color: 'pink' });
    tone(c, o, { f: 210, f2: 80, sweep: 0.1, d: 0.12, gain: 0.6 });
    tone(c, o, { f: 2400 + r() * 400, d: 0.08, gain: 0.08 });
    tone(c, o, { f: 3700 + r() * 400, d: 0.05, gain: 0.05 });
    tone(c, o, { type: 'sawtooth', f: 190, f2: 120, sweep: 0.12, lp: 900, a: 0.01, d: 0.12, gain: 0.12 });
  } },
  soldier_add: { dur: 0.25, vars: 3, fn: (c, o, r) => {
    const f = 420 + r() * 80;
    tone(c, o, { f, f2: f * 2, sweep: 0.05, a: 0.002, d: 0.09, gain: 0.6 });
    tone(c, o, { type: 'triangle', f: f * 4, a: 0.001, d: 0.04, gain: 0.12 });
  } },

  // ---------- objects ----------
  crate_break: { dur: 1.0, vars: 2, fn: (c, o, r) => {
    for (let i = 0; i < 7; i++) nz(c, o, { t: i * 0.012 + r() * 0.01, type: 'bandpass', f: 1100 + r() * 1900, q: 2, d: 0.03 + r() * 0.04, gain: 0.45 + r() * 0.4 });
    tone(c, o, { f: 130, f2: 48, sweep: 0.14, d: 0.16, gain: 0.9 });
    for (let i = 0; i < 12; i++) nz(c, o, { t: 0.08 + r() * 0.6, type: 'bandpass', f: 2400 + r() * 3000, q: 4, d: 0.012, gain: 0.04 + r() * 0.15 });
    [1, 1.5, 2.4].forEach((m, i) => tone(c, o, { f: 1400 * m, d: 0.25 / (i + 1), gain: 0.08 }));
  } },
  explosion: { dur: 2.6, vars: 3, fn: (c, o, r) => {
    nz(c, o, { type: 'highpass', f: 900, a: 0.0005, d: 0.025, gain: 1.0, drive: 2 });
    nz(c, o, { type: 'lowpass', f: 3200, f2: 220, sweep: 0.7, q: 0.8, a: 0.002, d: 0.9, gain: 1.2, color: 'pink', drive: 3 });
    nz(c, o, { type: 'lowpass', f: 900, f2: 120, sweep: 1.2, q: 0.6, a: 0.01, d: 1.4, gain: 0.8, color: 'brown', pan: -0.4 });
    nz(c, o, { type: 'lowpass', f: 900, f2: 120, sweep: 1.2, q: 0.6, a: 0.02, d: 1.3, gain: 0.75, color: 'brown', pan: 0.4 });
    tone(c, o, { f: 85, f2: 24, sweep: 0.6, a: 0.002, d: 0.9, gain: 1.4, drive: 1.6 });
    for (let i = 0; i < 34; i++) {
      const t = 0.05 + Math.pow(r(), 1.8) * 1.6;
      nz(c, o, { t, type: 'bandpass', f: 2000 + r() * 3500, q: 3, d: 0.01, gain: (0.25 + r() * 0.25) * (1 - t / 1.8), pan: r() * 1.6 - 0.8 });
    }
  } },
  weapon_up: { dur: 1.4, vars: 1, fn: (c, o) => {
    tone(c, o, { type: 'sawtooth', f: 220, f2: 880, sweep: 0.35, lp: 500, lp2: 7000, lpSweep: 0.35, a: 0.02, d: 0.35, hold: 0.1, gain: 0.22, pan: -0.25 });
    tone(c, o, { type: 'square', f: 330, f2: 1320, sweep: 0.35, lp: 500, lp2: 6000, lpSweep: 0.35, a: 0.02, d: 0.35, hold: 0.1, gain: 0.12, pan: 0.25 });
    nz(c, o, { type: 'bandpass', f: 400, f2: 6000, sweep: 0.35, q: 1, a: 0.3, d: 0.1, gain: 0.25 });
    // "cha-chk" reload
    nz(c, o, { t: 0.42, type: 'bandpass', f: 2600, q: 3, d: 0.03, gain: 0.6 });
    tone(c, o, { t: 0.42, f: 900, d: 0.02, gain: 0.25 });
    nz(c, o, { t: 0.56, type: 'bandpass', f: 1800, q: 3, d: 0.04, gain: 0.7 });
    tone(c, o, { t: 0.56, f: 190, d: 0.05, gain: 0.5 });
    [88, 95, 100].forEach((m, i) => bell(c, o, 0.45 + i * 0.05, midi(m), 0.1, 0.6, (i - 1) * 0.4));
  } },
  boss_roar: { dur: 2.2, vars: 2, fn: (c, o, r) => {
    const g = c.createGain(); g.gain.value = 1;
    const lfo = c.createOscillator(); lfo.frequency.value = 23 + r() * 6;
    const lfoG = c.createGain(); lfoG.gain.value = 0.45; lfo.connect(lfoG); lfoG.connect(g.gain);
    lfo.start(0); lfo.stop(2.2);
    const f1 = c.createBiquadFilter(); f1.type = 'bandpass'; f1.Q.value = 2.5;
    f1.frequency.setValueAtTime(420, 0); f1.frequency.linearRampToValueAtTime(820, 0.5); f1.frequency.linearRampToValueAtTime(380, 1.6);
    const f2 = c.createBiquadFilter(); f2.type = 'bandpass'; f2.Q.value = 3;
    f2.frequency.setValueAtTime(1100, 0); f2.frequency.linearRampToValueAtTime(1500, 0.5); f2.frequency.linearRampToValueAtTime(900, 1.6);
    const pre = c.createGain(); pre.gain.value = 1;
    pre.connect(f1); pre.connect(f2); f1.connect(g); f2.connect(g); g.connect(o);
    const lowDirect = c.createBiquadFilter(); lowDirect.type = 'lowpass'; lowDirect.frequency.value = 300; pre.connect(lowDirect); lowDirect.connect(g);
    tone(c, pre, { type: 'sawtooth', f: 72, f2: 52, sweep: 1.6, a: 0.25, hold: 0.6, d: 0.7, gain: 0.8, drive: 2.5 });
    tone(c, pre, { type: 'sawtooth', f: 75.5, f2: 54, sweep: 1.6, a: 0.25, hold: 0.6, d: 0.7, gain: 0.7, drive: 2.5 });
    tone(c, pre, { type: 'square', f: 36, f2: 27, sweep: 1.6, a: 0.25, hold: 0.6, d: 0.7, gain: 0.5 });
    nz(c, o, { type: 'bandpass', f: 900, q: 0.7, a: 0.3, hold: 0.5, d: 0.8, gain: 0.22, color: 'pink' });
  } },
  boss_stomp: { dur: 0.9, vars: 2, fn: (c, o, r) => {
    tone(c, o, { f: 62, f2: 27, sweep: 0.3, a: 0.002, d: 0.35, gain: 1.2, drive: 1.4 });
    nz(c, o, { type: 'lowpass', f: 450, q: 0.7, a: 0.002, d: 0.3, gain: 0.8, color: 'brown' });
    for (let i = 0; i < 6; i++) nz(c, o, { t: 0.03 + r() * 0.3, type: 'bandpass', f: 1500 + r() * 2000, q: 3, d: 0.015, gain: 0.08 });
  } },
  boss_die: { dur: 3.2, vars: 1, fn: (c, o, r) => {
    RECIPES.explosion.fn(c, o, r);
    tone(c, o, { t: 0.1, type: 'sawtooth', f: 90, f2: 25, sweep: 2, lp: 900, lp2: 150, lpSweep: 2, a: 0.05, d: 1.6, gain: 0.5, drive: 2 });
    tone(c, o, { t: 0.4, f: 50, f2: 22, sweep: 1.5, d: 1.5, gain: 0.8 });
  } },
  coin: { norm: 0.75, dur: 0.5, vars: 2, fn: (c, o, r) => {
    const up = r() > 0.5 ? 1 : 1.06;
    tone(c, o, { f: 1975.5 * up, a: 0.001, d: 0.07, gain: 0.28 });
    tone(c, o, { type: 'triangle', f: 1975.5 * up, a: 0.001, d: 0.05, gain: 0.1 });
    tone(c, o, { t: 0.065, f: 2637 * up, a: 0.001, d: 0.32, gain: 0.3 });
    tone(c, o, { t: 0.065, f: 5274 * up, a: 0.001, d: 0.1, gain: 0.05 });
  } },
  bonus_block: { dur: 0.35, vars: 1, fn: (c, o) => {
    tone(c, o, { f: 300, f2: 220, sweep: 0.06, d: 0.09, gain: 0.7 });
    tone(c, o, { type: 'triangle', f: 600, d: 0.05, gain: 0.25 });
    nz(c, o, { type: 'bandpass', f: 1500, q: 3, d: 0.03, gain: 0.5 });
  } },

  // ---------- UI / stingers ----------
  ui_click: { norm: 0.6, dur: 0.12, vars: 1, fn: (c, o) => {
    tone(c, o, { f: 1300, f2: 650, sweep: 0.03, d: 0.035, gain: 0.35 });
    nz(c, o, { type: 'highpass', f: 4000, d: 0.008, gain: 0.25 });
  } },
  ui_buy: { dur: 1.0, vars: 1, fn: (c, o) => {
    RECIPES.coin.fn(c, o, () => 0);
    [76, 79, 84, 88].forEach((m, i) => bell(c, o, 0.1 + i * 0.06, midi(m), 0.18, 0.5, (i - 1.5) * 0.3));
    tone(c, o, { t: 0.1, f: midi(52), d: 0.3, gain: 0.25 });
  } },
  ui_error: { norm: 0.6, dur: 0.35, vars: 1, fn: (c, o) => {
    tone(c, o, { type: 'square', f: 185, lp: 1200, d: 0.07, gain: 0.25 });
    tone(c, o, { t: 0.11, type: 'square', f: 165, lp: 1200, d: 0.09, gain: 0.25 });
  } },
  ui_whoosh: { norm: 0.5, dur: 0.5, vars: 2, fn: (c, o) => {
    nz(c, o, { type: 'bandpass', f: 280, f2: 2600, sweep: 0.25, q: 1.3, a: 0.12, d: 0.2, gain: 0.4 });
  } },
  level_start: { dur: 1.2, vars: 1, fn: (c, o) => {
    nz(c, o, { type: 'bandpass', f: 200, f2: 4000, sweep: 0.4, q: 1, a: 0.35, d: 0.05, gain: 0.35 });
    tone(c, o, { t: 0.4, f: 110, f2: 40, sweep: 0.3, d: 0.4, gain: 1.0, drive: 1.5 });
    nz(c, o, { t: 0.4, type: 'lowpass', f: 2500, f2: 300, d: 0.5, gain: 0.5, color: 'pink' });
    [69, 76, 81].forEach((m, i) => tone(c, o, { t: 0.4, type: 'sawtooth', f: midi(m), lp: 3000, lp2: 600, lpSweep: 0.6, d: 0.6, gain: 0.1, pan: (i - 1) * 0.4 }));
  } },
  level_win: { dur: 3.0, vars: 1, fn: (c, o) => {
    [72, 76, 79, 84].forEach((m, i) => {
      tone(c, o, { t: i * 0.12, type: 'square', f: midi(m), lp: 3500, d: 0.18, gain: 0.12 });
      bell(c, o, i * 0.12, midi(m), 0.2, 0.4);
    });
    [60, 64, 67, 72, 76].forEach((m, i) => {
      tone(c, o, { t: 0.5, type: 'sawtooth', f: midi(m), lp: 2500, a: 0.05, hold: 0.6, d: 1.2, gain: 0.07, detune: 6, pan: (i - 2) * 0.3 });
      tone(c, o, { t: 0.5, type: 'sawtooth', f: midi(m), lp: 2500, a: 0.05, hold: 0.6, d: 1.2, gain: 0.07, detune: -6, pan: -(i - 2) * 0.3 });
    });
    [96, 100, 103, 108].forEach((m, i) => bell(c, o, 0.55 + i * 0.07, midi(m), 0.06, 0.8, (i - 1.5) * 0.4));
    tone(c, o, { t: 0.5, f: midi(36), a: 0.01, hold: 0.5, d: 1.0, gain: 0.4 });
  } },
  level_fail: { dur: 2.4, vars: 1, fn: (c, o) => {
    [67, 63, 60].forEach((m, i) => tone(c, o, { t: i * 0.22, type: 'triangle', f: midi(m), lp: 2000, d: 0.35, gain: 0.3 }));
    [48, 51, 55].forEach((m) => tone(c, o, { t: 0.66, type: 'sawtooth', f: midi(m), lp: 900, lp2: 200, lpSweep: 1.4, a: 0.05, hold: 0.3, d: 1.2, gain: 0.1 }));
    tone(c, o, { t: 0.66, f: midi(36), d: 1.2, gain: 0.45 });
  } },
};

// voice limiting: max simultaneous + minimum gap (seconds)
const LIMITS = {
  gun: { max: 10, gap: 0.035 },
  hit_flesh: { max: 5, gap: 0.03 },
  hit_metal: { max: 4, gap: 0.05 },
  gate_hit: { max: 4, gap: 0.05 },
  field_hit: { max: 4, gap: 0.05 },
  enemy_die: { max: 7, gap: 0.03 },
  soldier_die: { max: 5, gap: 0.04 },
  soldier_add: { max: 6, gap: 0.03 },
  coin: { max: 4, gap: 0.05 },
  bonus_block: { max: 3, gap: 0.04 },
  boss_stomp: { max: 2, gap: 0.2 },
  explosion: { max: 4, gap: 0.06 },
};

// ---------- Music ----------

class Music {
  constructor(engine) {
    this.e = engine;
    const c = engine.ctx;
    this.c = c;
    this.bpm = 114;
    this.step = 0;
    this.nextTime = 0;
    this.mode = 'off';
    this.out = c.createGain(); this.out.gain.value = 1; this.out.connect(engine.musicBus);
    // instrument buses
    this.padBus = c.createGain(); this.padBus.gain.value = 0.0;
    this.bassBus = c.createGain(); this.bassBus.gain.value = 0.0;
    this.drumBus = c.createGain(); this.drumBus.gain.value = 0.0;
    this.arpBus = c.createGain(); this.arpBus.gain.value = 0.0;
    this.duck = c.createGain(); this.duck.gain.value = 1; // sidechain
    this.padBus.connect(this.duck); this.bassBus.connect(this.duck);
    this.duck.connect(this.out); this.drumBus.connect(this.out);
    // arp through a dotted-8th ping-pong-ish delay
    const dl = c.createDelay(1); dl.delayTime.value = (60 / this.bpm) * 0.75;
    const fb = c.createGain(); fb.gain.value = 0.32;
    const dlf = c.createBiquadFilter(); dlf.type = 'lowpass'; dlf.frequency.value = 2800;
    const dlPan = c.createStereoPanner(); dlPan.pan.value = 0.45;
    this.arpBus.connect(this.out);
    this.arpBus.connect(dl); dl.connect(dlf); dlf.connect(fb); fb.connect(dl); dlf.connect(dlPan); dlPan.connect(this.out);
    // reverb sends
    this.padBus.connect(engine.reverbIn);
    this.arpBus.connect(engine.reverbIn);
    const clapSend = c.createGain(); clapSend.gain.value = 0.25; this.clapSend = clapSend; clapSend.connect(engine.reverbIn);
    // noise for drums
    const nd = noiseData().white;
    this.noise = c.createBuffer(1, nd.length, c.sampleRate); this.noise.copyToChannel(nd, 0);
    // progression (A minor): Am F C G | Am F G E
    this.prog = [
      [57, 60, 64], [53, 57, 60], [55, 60, 64], [55, 59, 62],
      [57, 60, 64], [53, 57, 60], [55, 59, 62], [56, 59, 64],
    ];
    this.roots = [45, 41, 48, 43, 45, 41, 43, 40];
    this.timer = null;
  }

  setMode(mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    const t = this.c.currentTime;
    const lv = {
      off:  { pad: 0, bass: 0, drum: 0, arp: 0 },
      menu: { pad: 0.55, bass: 0.35, drum: 0.0, arp: 0.4 },
      run:  { pad: 0.42, bass: 0.62, drum: 0.75, arp: 0.42 },
      boss: { pad: 0.4, bass: 0.75, drum: 0.9, arp: 0.5 },
    }[mode];
    const ramp = (bus, v) => { bus.gain.cancelScheduledValues(t); bus.gain.setValueAtTime(bus.gain.value, t); bus.gain.linearRampToValueAtTime(v, t + 1.2); };
    ramp(this.padBus, lv.pad); ramp(this.bassBus, lv.bass); ramp(this.drumBus, lv.drum); ramp(this.arpBus, lv.arp);
    if (mode !== 'off' && !this.timer) this.start();
  }

  start() {
    this.nextTime = this.c.currentTime + 0.1;
    this.timer = setInterval(() => this.tick(), 25);
  }

  tick() {
    if (this.c.state !== 'running') return;
    const spb = 60 / this.bpm / 4; // 16th
    if (this.nextTime < this.c.currentTime - 0.2) this.nextTime = this.c.currentTime + 0.05; // recover after stall
    while (this.nextTime < this.c.currentTime + 0.12) {
      this.schedule(this.step, this.nextTime, spb);
      this.nextTime += spb;
      this.step++;
    }
  }

  schedule(step, t, spb) {
    const bar = Math.floor(step / 16) % 8;
    const s = step % 16;
    const chord = this.prog[bar];
    const root = this.roots[bar];
    const m = this.mode;
    const run = m === 'run' || m === 'boss';
    const boss = m === 'boss';

    if (s === 0) this.pad(t, chord, spb * 16);
    // drums
    if (run) {
      if (s % 4 === 0 || (boss && s === 14)) this.kick(t);
      if (s === 4 || s === 12) this.clap(t);
      if (s % 2 === 1) this.hat(t, s % 4 === 3 ? 0.11 : 0.06, s === 15 ? 0.1 : 0.025);
      if (boss && s % 2 === 0) this.hat(t, 0.035, 0.02);
    }
    // bass
    if (run) {
      const pat = boss ? [1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 1] : [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0];
      if (pat[s]) this.bass(t, root + (s === 6 || s === 14 ? 12 : 0), spb * 1.6);
    } else if (s === 0) this.bass(t, root, spb * 14, true);
    // arp
    const arpEvery = run ? 1 : 2;
    if (s % arpEvery === 0) {
      const seq = [0, 1, 2, 1, 2, 0, 1, 2];
      const idx = (s / arpEvery) % seq.length;
      const oct = (Math.floor(s / 8) % 2 === 1 ? 12 : 0) + (boss ? 12 : 0);
      this.pluck(t, chord[seq[idx]] + 12 + oct, idx % 2 ? -0.3 : 0.3, run ? 0.12 : 0.1);
    }
  }

  pad(t, chord, dur) {
    const c = this.c;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.6;
    f.frequency.setValueAtTime(700, t); f.frequency.linearRampToValueAtTime(1400, t + dur * 0.5); f.frequency.linearRampToValueAtTime(800, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.09, t + 0.35);
    g.gain.setValueAtTime(0.09, t + dur - 0.1); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.6);
    f.connect(g); g.connect(this.padBus);
    for (const n of chord) for (const dt of [-8, 8]) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = midi(n); o.detune.value = dt;
      o.connect(f); o.start(t); o.stop(t + dur + 0.7);
    }
  }

  bass(t, n, dur, soft) {
    const c = this.c;
    const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = midi(n);
    const o2 = c.createOscillator(); o2.type = 'square'; o2.frequency.value = midi(n - 12);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = soft ? 0.5 : 4;
    f.frequency.setValueAtTime(soft ? 400 : 1600, t); f.frequency.exponentialRampToValueAtTime(soft ? 300 : 180, t + (soft ? dur : 0.16));
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(soft ? 0.18 : 0.26, t + (soft ? 0.2 : 0.005));
    g.gain.setTargetAtTime(0.0001, t + dur * 0.6, soft ? 0.4 : 0.05);
    const g2 = c.createGain(); g2.gain.value = 0.35;
    o.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(this.bassBus);
    o.start(t); o2.start(t); o.stop(t + dur + 1.5); o2.stop(t + dur + 1.5);
  }

  kick(t) {
    const c = this.c;
    const o = c.createOscillator(); o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.85, t + 0.002); g.gain.setTargetAtTime(0.0001, t + 0.02, 0.09);
    o.connect(g); g.connect(this.drumBus); o.start(t); o.stop(t + 0.6);
    const n = c.createBufferSource(); n.buffer = this.noise;
    const hf = c.createBiquadFilter(); hf.type = 'highpass'; hf.frequency.value = 2500;
    const ng = c.createGain(); ng.gain.setValueAtTime(0.25, t); ng.gain.setTargetAtTime(0.0001, t, 0.004);
    n.connect(hf); hf.connect(ng); ng.connect(this.drumBus); n.start(t, Math.random(), 0.05);
    // sidechain duck
    this.duck.gain.cancelScheduledValues(t);
    this.duck.gain.setValueAtTime(0.35, t); this.duck.gain.setTargetAtTime(1, t + 0.02, 0.09);
  }

  clap(t) {
    const c = this.c;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1500; f.Q.value = 0.9;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    for (let i = 0; i < 3; i++) { g.gain.setValueAtTime(0.5, t + i * 0.011); g.gain.setTargetAtTime(0.05, t + i * 0.011 + 0.001, 0.004); }
    g.gain.setValueAtTime(0.45, t + 0.034); g.gain.setTargetAtTime(0.0001, t + 0.035, 0.05);
    const n = c.createBufferSource(); n.buffer = this.noise;
    n.connect(f); f.connect(g); g.connect(this.drumBus); g.connect(this.clapSend);
    n.start(t, Math.random(), 0.4);
  }

  hat(t, vol, len) {
    const c = this.c;
    const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7500;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.setTargetAtTime(0.0001, t, len / 3);
    const p = c.createStereoPanner(); p.pan.value = 0.25;
    const n = c.createBufferSource(); n.buffer = this.noise;
    n.connect(f); f.connect(g); g.connect(p); p.connect(this.drumBus);
    n.start(t, Math.random(), len * 3);
  }

  pluck(t, n, pan, vol) {
    const c = this.c;
    const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = midi(n);
    const o2 = c.createOscillator(); o2.type = 'square'; o2.frequency.value = midi(n); o2.detune.value = 7;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 2;
    f.frequency.setValueAtTime(4200, t); f.frequency.exponentialRampToValueAtTime(700, t + 0.18);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.003); g.gain.setTargetAtTime(0.0001, t + 0.01, 0.07);
    const g2 = c.createGain(); g2.gain.value = 0.25;
    const p = c.createStereoPanner(); p.pan.value = pan;
    o.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(p); p.connect(this.arpBus);
    o.start(t); o2.start(t); o.stop(t + 0.5); o2.stop(t + 0.5);
  }
}

// ---------- Engine ----------

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.bank = {};
    this.ready = false;
    this.sfxVol = 0.85;
    this.musicVol = 0.5;
    this.active = {};
    this.lastPlay = {};
    this.voices = 0;
    this.music = null;
    this.pendingMode = 'menu';
  }

  /** Must be called from a user gesture (browser autoplay policy). */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = new AC({ latencyHint: 'interactive' });
    this.ctx = c;
    // master chain: buses -> glue compressor -> limiter -> out
    this.master = c.createGain(); this.master.gain.value = 0.9;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 3.5; comp.attack.value = 0.004; comp.release.value = 0.22;
    const lim = c.createDynamicsCompressor();
    lim.threshold.value = -2; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.08;
    this.master.connect(comp); comp.connect(lim); lim.connect(c.destination);
    this.sfxBus = c.createGain(); this.sfxBus.connect(this.master);
    this.musicBus = c.createGain(); this.musicBus.connect(this.master);
    // convolution reverb (generated impulse response: outdoor-ish, 2.2s)
    this.reverb = c.createConvolver();
    this.reverb.buffer = this.makeIR(2.2);
    this.reverbIn = c.createGain(); this.reverbIn.gain.value = 1;
    const revOut = c.createGain(); revOut.gain.value = 0.55;
    const revHP = c.createBiquadFilter(); revHP.type = 'highpass'; revHP.frequency.value = 180;
    this.reverbIn.connect(revHP); revHP.connect(this.reverb); this.reverb.connect(revOut); revOut.connect(this.master);
    this.applyVolumes();
    this.music = new Music(this);
    this.music.setMode(this.pendingMode);
    this.renderBank();
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.visibilityState === 'hidden') this.ctx.suspend(); else this.ctx.resume();
    });
  }

  makeIR(dur) {
    const c = this.ctx, len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / c.sampleRate;
        const decay = Math.pow(1 - i / len, 2.2) * Math.exp(-t * 2.2);
        // darker as it decays (one-pole low-pass with rising coefficient)
        const k = 0.75 - 0.6 * (i / len);
        lp = lp * (1 - k) + (Math.random() * 2 - 1) * k;
        d[i] = lp * decay;
      }
      // a few discrete early reflections
      for (const [tt, a] of [[0.011, 0.5], [0.023, 0.35], [0.041, 0.3], [0.067, 0.2]]) {
        const i = Math.floor((tt + ch * 0.003) * c.sampleRate);
        if (i < len) d[i] += a * (ch ? -1 : 1);
      }
    }
    return buf;
  }

  async renderBank() {
    const names = Object.keys(RECIPES);
    const jobs = [];
    for (const name of names) {
      const r = RECIPES[name];
      for (let v = 0; v < r.vars; v++) jobs.push([name, v]);
    }
    let seed = 1234;
    const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const batch = 6;
    for (let i = 0; i < jobs.length; i += batch) {
      await Promise.all(jobs.slice(i, i + batch).map(async ([name]) => {
        const rec = RECIPES[name];
        try {
          const oc = new OfflineAudioContext(2, Math.ceil(SR * rec.dur), SR);
          const out = oc.createGain(); out.gain.value = 1; out.connect(oc.destination);
          rec.fn(oc, out, rng);
          const buf = await oc.startRendering();
          // peak-normalise so the per-call volume is the only mix control
          let peak = 0;
          for (let ch = 0; ch < buf.numberOfChannels; ch++) {
            const d = buf.getChannelData(ch);
            for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; }
          }
          const k = peak > 1e-6 ? (rec.norm ?? 0.9) / peak : 1;
          for (let ch = 0; ch < buf.numberOfChannels; ch++) {
            const d = buf.getChannelData(ch);
            for (let i = 0; i < d.length; i++) d[i] *= k;
          }
          (this.bank[name] ||= []).push(buf);
        } catch (e) { console.warn('[audio] render failed', name, e); }
      }));
    }
    this.ready = true;
  }

  applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.sfxBus.gain.setTargetAtTime(this.sfxVol * this.sfxVol * 1.1, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this.musicVol * this.musicVol * 0.9, t, 0.05);
  }

  setVolumes(sfx, music) { this.sfxVol = sfx; this.musicVol = music; this.applyVolumes(); }

  setMusic(mode) {
    this.pendingMode = mode;
    if (this.music) this.music.setMode(mode);
  }

  /**
   * Play a sound from the bank.
   * @param {string} name recipe name
   * @param {{vol?:number, rate?:number, pan?:number, rev?:number, jitter?:number, group?:string}} o
   */
  play(name, o = {}) {
    if (!this.ctx || !this.ready || this.sfxVol <= 0.001) return;
    const vars = this.bank[name];
    if (!vars || !vars.length) return;
    const c = this.ctx;
    const now = c.currentTime;
    const group = o.group || (name.startsWith('gun_') ? 'gun' : name);
    const lim = LIMITS[group];
    const act = (this.active[group] ||= []);
    // purge finished
    for (let i = act.length - 1; i >= 0; i--) if (act[i].end < now) act.splice(i, 1);
    if (lim) {
      if (now - (this.lastPlay[group] || 0) < lim.gap) return;
      if (act.length >= lim.max) {
        const old = act.shift();
        try { old.g.gain.setTargetAtTime(0, now, 0.01); old.src.stop(now + 0.05); } catch {}
      }
    }
    if (this.voices > 56) return;
    this.lastPlay[group] = now;
    const buf = vars[Math.floor(Math.random() * vars.length)];
    const src = c.createBufferSource();
    src.buffer = buf;
    const jitter = o.jitter ?? 0.05;
    src.playbackRate.value = (o.rate || 1) * (1 + (Math.random() * 2 - 1) * jitter);
    const g = c.createGain(); g.gain.value = o.vol ?? 1;
    src.connect(g);
    let node = g;
    if (o.pan) { const p = c.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, o.pan)); g.connect(p); node = p; }
    node.connect(this.sfxBus);
    const rev = o.rev ?? 0.18;
    if (rev > 0) { const s = c.createGain(); s.gain.value = rev; node.connect(s); s.connect(this.reverbIn); }
    const dur = buf.duration / src.playbackRate.value;
    src.start(now + (o.delay || 0));
    this.voices++;
    src.onended = () => { this.voices--; };
    act.push({ src, g, end: now + dur });
  }
}

export const Audio = new AudioEngine();
