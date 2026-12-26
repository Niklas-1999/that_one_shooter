// Persistent save system (localStorage) with versioning, migration, a backup
// slot, default-merging (old saves survive new fields) and export/import codes.
//
// Progress is per level: which levels are unlocked, stars (0-3) and records.
// Nothing carries over *into* a level - every level starts from scratch.

const KEY = 'thatOneShooter.save';
const BACKUP_KEY = 'thatOneShooter.save.bak';
const VERSION = 2;
export const MAX_LEVEL = 100;

function defaults() {
  return {
    v: VERSION,
    unlocked: 1,               // highest playable level
    last: 1,                   // last level played / focused on the map
    stars: [],                 // stars[n] = 0..3
    records: {},               // records[n] = { kills, combo, time }
    settings: { sfx: 0.85, music: 0.5, quality: 'auto', shake: true, haptics: true },
    stats: { kills: 0, bosses: 0, runs: 0, wins: 0, playTime: 0, maxSquad: 0, bestCombo: 0, fails: 0 },
    tutorial: { defense: false, run: false, drive: false, move: false },
    created: Date.now(),
    updated: Date.now(),
  };
}

/** Recursively fill missing / wrongly-typed keys from defaults. */
function merge(def, data) {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return def;
  const out = {};
  for (const k of Object.keys(def)) {
    const d = def[k];
    const v = data[k];
    if (Array.isArray(d)) out[k] = Array.isArray(v) ? v : d;
    else if (typeof d === 'object' && d !== null) {
      // free-form maps (records) keep their own keys
      out[k] = Object.keys(d).length === 0 ? (typeof v === 'object' && v && !Array.isArray(v) ? v : {}) : merge(d, v);
    } else if (typeof v === typeof d && (typeof v !== 'number' || Number.isFinite(v))) out[k] = v;
    else out[k] = d;
  }
  return out;
}

function storageOK() {
  try {
    const t = '__tos_test__';
    localStorage.setItem(t, '1');
    localStorage.removeItem(t);
    return true;
  } catch { return false; }
}

function migrate(data) {
  if (!data || typeof data !== 'object') return data;
  if ((data.v || 1) < 2) {
    // v1 had coins + permanent upgrades and an endless level counter.
    const reached = Math.max(1, Math.min(MAX_LEVEL, Math.floor(data.level || 1)));
    const stars = [];
    for (let i = 1; i < reached; i++) stars[i] = 1;
    data = {
      unlocked: reached, last: reached, stars,
      settings: data.settings,
      stats: { kills: data.stats?.kills || 0, bosses: data.stats?.bosses || 0, runs: data.stats?.runs || 0, wins: data.stats?.wins || 0, playTime: data.stats?.playTime || 0, maxSquad: data.stats?.maxSquad || 0 },
      created: data.created,
    };
  }
  data.v = VERSION;
  return data;
}

function sanitize(d) {
  d.unlocked = Math.max(1, Math.min(MAX_LEVEL, Math.floor(d.unlocked)));
  d.last = Math.max(1, Math.min(d.unlocked, Math.floor(d.last)));
  d.stars = d.stars.map((s) => (Number.isFinite(s) ? Math.max(0, Math.min(3, Math.floor(s))) : 0));
  return d;
}

class SaveSystem {
  constructor() {
    this.available = storageOK();
    this.data = this.load();
    this._timer = 0;
  }

  load() {
    if (!this.available) return defaults();
    for (const key of [KEY, BACKUP_KEY]) {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        return sanitize(merge(defaults(), migrate(JSON.parse(raw))));
      } catch (e) {
        console.warn('[save] corrupt slot', key, e);
      }
    }
    return defaults();
  }

  /** Write immediately. */
  save() {
    this.data.updated = Date.now();
    if (!this.available) return false;
    try {
      const json = JSON.stringify(this.data);
      const prev = localStorage.getItem(KEY);
      if (prev) localStorage.setItem(BACKUP_KEY, prev);
      localStorage.setItem(KEY, json);
      return true;
    } catch (e) {
      console.warn('[save] failed', e);
      return false;
    }
  }

  /** Coalesce many small changes into one write. */
  saveSoon() {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.save(), 400);
  }

  stars(n) { return this.data.stars[n] || 0; }

  totalStars() { return this.data.stars.reduce((a, s) => a + (s || 0), 0); }

  /** Record a won level; returns { newStars, unlockedNext }. */
  completeLevel(n, stars, rec) {
    const d = this.data;
    const before = d.stars[n] || 0;
    d.stars[n] = Math.max(before, stars);
    const r = d.records[n] || { kills: 0, combo: 0, time: 0 };
    d.records[n] = { kills: Math.max(r.kills, rec.kills || 0), combo: Math.max(r.combo, rec.combo || 0), time: r.time ? Math.min(r.time, rec.time || r.time) : (rec.time || 0) };
    const unlockedNext = n === d.unlocked && n < MAX_LEVEL;
    if (unlockedNext) d.unlocked = n + 1;
    d.last = Math.min(MAX_LEVEL, unlockedNext ? n + 1 : n);
    this.save();
    return { newStars: Math.max(0, stars - before), unlockedNext };
  }

  reset() {
    const settings = this.data.settings;
    this.data = defaults();
    this.data.settings = settings; // keep audio / graphics preferences
    this.save();
    try { localStorage.removeItem(BACKUP_KEY); } catch {}
  }

  exportCode() {
    const json = JSON.stringify(this.data);
    return 'TOS2:' + btoa(unescape(encodeURIComponent(json)));
  }

  importCode(code) {
    try {
      code = code.trim();
      if (!/^TOS[12]:/.test(code)) throw new Error('bad prefix');
      const json = decodeURIComponent(escape(atob(code.slice(5))));
      this.data = sanitize(merge(defaults(), migrate(JSON.parse(json))));
      this.save();
      return true;
    } catch (e) {
      console.warn('[save] import failed', e);
      return false;
    }
  }
}

export const Save = new SaveSystem();

// Never lose progress when the tab is hidden / closed.
window.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') Save.save(); });
window.addEventListener('pagehide', () => Save.save());
