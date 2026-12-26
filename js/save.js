// Persistent save system (localStorage) with versioning, a backup slot,
// default-merging (so old saves survive new fields), and export/import codes.

const KEY = 'thatOneShooter.save';
const BACKUP_KEY = 'thatOneShooter.save.bak';
const VERSION = 1;

function defaults() {
  return {
    v: VERSION,
    coins: 0,
    level: 1,
    best: 1,
    upgrades: { squad: 0, power: 0, rate: 0, income: 0, armory: 0 },
    settings: { sfx: 0.85, music: 0.5, quality: 'auto', shake: true, haptics: true },
    stats: { kills: 0, bosses: 0, runs: 0, wins: 0, coinsEarned: 0, playTime: 0, maxSquad: 0 },
    tutorialDone: false,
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
    if (typeof d === 'object' && d !== null && !Array.isArray(d)) out[k] = merge(d, v);
    else if (typeof v === typeof d && (typeof v !== 'number' || Number.isFinite(v))) out[k] = v;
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
  // Placeholder for future save versions.
  if (!data || typeof data !== 'object') return data;
  data.v = VERSION;
  return data;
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
        const parsed = migrate(JSON.parse(raw));
        const d = merge(defaults(), parsed);
        d.level = Math.max(1, Math.floor(d.level));
        d.best = Math.max(d.best, d.level);
        d.coins = Math.max(0, Math.floor(d.coins));
        return d;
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

  reset() {
    const settings = this.data.settings;
    this.data = defaults();
    this.data.settings = settings; // keep audio / graphics preferences
    this.save();
    try { localStorage.removeItem(BACKUP_KEY); } catch {}
  }

  exportCode() {
    const json = JSON.stringify(this.data);
    return 'TOS1:' + btoa(unescape(encodeURIComponent(json)));
  }

  importCode(code) {
    try {
      code = code.trim();
      if (!code.startsWith('TOS1:')) throw new Error('bad prefix');
      const json = decodeURIComponent(escape(atob(code.slice(5))));
      const d = merge(defaults(), migrate(JSON.parse(json)));
      this.data = d;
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
