// Deterministic level layout generator. A level is a list of "events" placed
// along the bridge (negative z is forward), followed by a boss arena.

import { ROAD_HALF, ENEMY_TYPES, hpScale, gateStepCost } from './config.js';
import { mulberry32 } from './utils.js';

const SPACING = 27;

function gatePair(r, L, seg) {
  const RH = ROAD_HALF;
  // early levels: mostly soldier gates; later more variety
  const kinds = seg === 0 ? ['add'] : L <= 1 ? ['add', 'add', 'add', 'rate'] : L < 3 ? ['add', 'add', 'add', 'dmg', 'rate', 'range'] : ['add', 'add', 'add', 'mul', 'dmg', 'rate', 'rate', 'range', 'dmg', 'add'];
  const k0 = Math.min(3, Math.floor(L * 0.2 + seg * 0.15));
  const goodVal = (k) => {
    if (k === 'add') return r.int(2, 3 + k0);
    if (k === 'mul') return r.pick([1.5, 1.5, 2]);
    if (k === 'dmg') return r.pick([10, 15, 20, 25]);
    if (k === 'rate') return r.pick([10, 15, 20]);
    return r.pick([15, 20, 25]);
  };
  const badVal = (k) => {
    if (k === 'add') return -r.int(2, 4 + k0 + Math.floor(L / 6));
    if (k === 'mul') return 0.5;
    return -r.pick([10, 15, 20, 25]);
  };
  let a = r.pick(kinds);
  let b = r.pick(kinds);
  if (a === 'mul' && b === 'mul') b = 'add';
  const roll = r();
  let va, vb;
  if (seg !== 0 && roll < 0.45) { va = goodVal(a); vb = badVal(b); }            // good vs bad (shoot the bad one up!)
  else if (roll < 0.82 || seg === 0) { va = goodVal(a); vb = goodVal(b); } // a real choice
  else { va = badVal(a); vb = badVal(b); }                          // both bad: must invest bullets
  if (r() < 0.5) { [va, vb] = [vb, va]; [a, b] = [b, a]; }
  const cost = gateStepCost(L);
  // how far shooting can push a gate
  const maxFor = (k, v) => k === 'add' ? Math.max(v, 0) + 4 + Math.floor(k0 / 2) : k === 'mul' ? Math.max(v, 1) + 0.5 : Math.max(v, 0) + 25;
  return [
    { type: 'gate', kind: a, value: va, max: maxFor(a, va), x: -RH / 2, w: RH, cost },
    { type: 'gate', kind: b, value: vb, max: maxFor(b, vb), x: RH / 2, w: RH, cost },
  ];
}

function wave(r, L, seg, size) {
  const S = hpScale(L);
  const out = [];
  const count = Math.min(70, Math.round(size));
  const cols = Math.min(8, Math.max(3, Math.round(Math.sqrt(count) * 1.4)));
  const cx = r.range(-ROAD_HALF * 0.35, ROAD_HALF * 0.35);
  const sp = 1.05;
  for (let i = 0; i < count; i++) {
    const c = i % cols, row = Math.floor(i / cols);
    let type = 'grunt';
    if (L >= 3 && r() < 0.18 + Math.min(0.15, L * 0.01)) type = 'runner';
    const x = Math.max(-ROAD_HALF + 0.5, Math.min(ROAD_HALF - 0.5, cx + (c - (cols - 1) / 2) * sp + r.range(-0.25, 0.25)));
    out.push({ type: 'enemy', etype: type, x, dz: -row * sp + r.range(-0.3, 0.3), hp: Math.max(1, Math.round(ENEMY_TYPES[type].hp * S)) });
  }
  return out;
}

export function generateLevel(L) {
  const r = mulberry32(L * 7919 + 13);
  const S = hpScale(L);
  const events = [];
  let z = -34;
  const segs = 10 + Math.min(10, Math.floor(L / 2));
  // A hand-shaped rhythm: build up power, test it, repeat.
  const rhythm = ['gates', 'wave', 'crate', 'gates', 'wave', 'field', 'gates', 'wave', 'brute', 'gates', 'crate', 'wave', 'gates', 'barrels', 'field', 'gates', 'wave', 'brute', 'gates', 'wave'];
  let fieldCount = 0;
  for (let s = 0; s < segs; s++) {
    let kind = rhythm[s % rhythm.length];
    if (kind === 'brute' && L < 2) kind = 'wave';
    if (kind === 'barrels' && L < 2) kind = 'crate';
    if (kind === 'field' && fieldCount >= 2) kind = 'gates';
    const push = (e, dz = 0) => events.push({ ...e, z: z + dz + (e.dz || 0) });
    switch (kind) {
      case 'gates':
        for (const g of gatePair(r, L, s)) push(g);
        break;
      case 'wave': {
        const size = (L <= 2 ? 3 : 6) + L * 1.4 + s * 1.15 + r.range(0, 3);
        for (const e of wave(r, L, s, size)) push(e);
        break;
      }
      case 'brute': {
        const n = 1 + Math.floor(L / 6) + (s > 10 ? 1 : 0);
        for (let i = 0; i < n; i++) {
          push({ type: 'enemy', etype: 'brute', x: (n === 1 ? r.range(-1.5, 1.5) : -2.6 + (5.2 * i) / (n - 1)), dz: -i * 1.5, hp: Math.round(ENEMY_TYPES.brute.hp * S * (1 + s * 0.04)) });
        }
        for (const e of wave(r, L, s, 3 + L * 0.6)) push(e, -4);
        break;
      }
      case 'crate': {
        const side = r() < 0.5 ? -1 : 1;
        push({ type: 'crate', kind: 'weapon', x: side * r.range(1.2, 3.2), hp: Math.round((11 + s * 2.4) * S) });
        if (r() < 0.55) push({ type: 'crate', kind: 'squad', x: -side * r.range(1.5, 3.2), hp: Math.round((7 + s * 1.6) * S), amount: r.int(3, 6 + Math.floor(L / 2)) }, -2);
        break;
      }
      case 'barrels': {
        for (const e of wave(r, L, s, 8 + L * 1.4)) push(e, -2);
        const n = 2 + (L > 6 ? 1 : 0);
        for (let i = 0; i < n; i++) push({ type: 'crate', kind: 'barrel', x: r.range(-3.6, 3.6), hp: Math.max(2, Math.round(3 * S)) }, 3 + i * 0.7);
        break;
      }
      case 'field':
        fieldCount++;
        push({ type: 'field', cost: gateStepCost(L) * 2.5 });
        break;
    }
    z -= SPACING + r.range(-3, 3);
  }
  const bossZ = z - 30; // boss arena starts ~23 units after the last event
  const bossHp = Math.round(ENEMY_TYPES.boss.hp * S * (1 + 0.07 * L));
  return { events, bossZ, bossHp, S, length: -bossZ };
}

/** Bonus wall after the boss: x1.2 ... x5.0 */
export function bonusWall(L, S) {
  const out = [];
  const values = [1.2, 1.4, 1.6, 1.8, 2.0, 2.3, 2.6, 3.0, 3.5, 4.0, 5.0];
  for (let i = 0; i < values.length; i++) out.push({ value: values[i], hp: Math.round(14 * S * Math.pow(1.6, i)), idx: i });
  return out;
}
