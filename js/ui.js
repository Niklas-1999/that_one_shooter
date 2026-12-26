// DOM user interface: HUD, level intro, world map wiring, results, pause,
// settings and save import/export.

import { WEAPONS } from './config.js';
import { MODE_INFO } from './regions.js';
import { fmt } from './utils.js';
import { Save } from './save.js';
import { Audio } from './audio.js';
import { MapView, MODE_ICONS } from './map.js';

export const ICONS = {
  pause: `<svg viewBox="0 0 32 32"><rect x="8" y="7" width="6" height="18" rx="2" fill="#fff"/><rect x="18" y="7" width="6" height="18" rx="2" fill="#fff"/></svg>`,
  gear: `<svg viewBox="0 0 32 32"><path fill="#fff" d="M18.6 3l.7 3.4a10 10 0 0 1 2.6 1.5l3.3-1.1 2.6 4.5-2.6 2.3a10 10 0 0 1 0 3l2.6 2.3-2.6 4.5-3.3-1.1a10 10 0 0 1-2.6 1.5L18.6 29h-5.2l-.7-3.4a10 10 0 0 1-2.6-1.5l-3.3 1.1-2.6-4.5 2.6-2.3a10 10 0 0 1 0-3L4.2 13l2.6-4.5 3.3 1.1a10 10 0 0 1 2.6-1.5L13.4 3zM16 11.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z"/></svg>`,
  skull: MODE_ICONS.skull,
  shield: MODE_ICONS.shield,
  star: MODE_ICONS.star,
  flag: `<svg viewBox="0 0 32 32"><path d="M8 4v25" stroke="#fff" stroke-width="3" stroke-linecap="round"/><path d="M9 5h16l-4 5 4 5H9z" fill="#fff"/></svg>`,
  wrench: `<svg viewBox="0 0 32 32"><path fill="#fff" d="M27 9.5a7 7 0 0 1-9.4 6.6L8.4 25.3a2.6 2.6 0 0 1-3.7-3.7l9.2-9.2A7 7 0 0 1 22.5 3l-4 4 1 4.5 4.5 1z"/></svg>`,
  nitro: `<svg viewBox="0 0 32 32"><path d="M18 2L7 18h7l-2 12 13-17h-7z" fill="#5cd2ff" stroke="#fff" stroke-width="1.5"/></svg>`,
  gun: `<svg viewBox="0 0 48 48"><rect x="4" y="18" width="32" height="9" rx="2" fill="currentColor"/><rect x="34" y="20" width="10" height="4" fill="currentColor"/><path d="M10 27h7l-3 14H7z" fill="currentColor"/><rect x="19" y="27" width="5" height="9" fill="currentColor"/></svg>`,
  hand: `<svg viewBox="0 0 64 64"><path fill="#fff" stroke="#1b1f3a" stroke-width="3" d="M26 30V10a4 4 0 0 1 8 0v16l3-1a4 4 0 0 1 4 3l1-.5a4 4 0 0 1 5 3l1-.3a4 4 0 0 1 5 4V46c0 8-6 14-14 14h-4c-5 0-9-3-11-7l-8-14a4 4 0 0 1 6-5l4 4z"/></svg>`,
};

const $ = (id) => document.getElementById(id);
const WEAPON_COLORS = ['#c9d2e0', '#ffd27a', '#9be36b', '#ff9a4d', '#ff6b6b', '#5cf3ff', '#ff5cf0'];
const TIPS = {
  defense: ['Upgrades only come down the side lanes: dash over, shoot, dash back.', 'Explosive barrels roll with the horde. Wait until it bunches up, then pop them.', 'Gates count up while you shoot them. A red gate turns blue if you hit it enough.', 'Repair crates rebuild the barricade, even after it breaks.'],
  boss: ['Grow the squad early: the boss soaks up a lot of lead.', 'Turret crates add automatic guns to the barricade.', 'The whole horde dies with the boss. Focus it when it gets close.'],
  run: ['Shoot gates to raise their numbers before you walk through.', 'Gold crates hold better guns. Crack them early.', 'The power field multiplies your squad. Pour bullets into it.'],
  drive: ['Jump the ramps! Landing sends out a shockwave.', 'Nitro makes you unstoppable, even brutes go flying.', 'Below walking speed, zombies grab the truck and claw at it. Keep moving!', 'Wrecks and barriers hurt. Weave around them or jump over them.'],
};

export class UI {
  constructor() {
    this.game = null;
    this._prog = -1; this._boss = -2; this._barr = -1; this._hp = -1; this._ni = -1; this._combo = -1; this._kills = -1;
    document.querySelectorAll('[data-icon]').forEach((el) => { el.innerHTML = ICONS[el.dataset.icon] || ''; });
    this.map = new MapView((n) => { this.map.hide(); this.game.startLevel(n); });
  }

  bind(game) {
    this.game = game;
    const click = (id, fn) => $(id).addEventListener('click', (e) => { e.stopPropagation(); Audio.unlock(); Audio.play('ui_click'); fn(); });
    click('btn-pause', () => this.game.pause());
    click('btn-resume', () => this.game.resume());
    click('btn-quit', () => this.game.quitToMap());
    click('btn-pause-settings', () => this.openSettings());
    click('btn-settings', () => this.openSettings());
    click('btn-settings-close', () => this.closeSettings());
    click('btn-next', () => { this.hideAll(); const r = this.game.result; this.game.toMap({ from: r?.level, unlocked: r?.unlocked ? r.level + 1 : 0 }); });
    click('btn-replay', () => { this.hideAll(); this.game.retry(); });
    click('btn-retry', () => { this.hideAll(); this.game.retry(); });
    click('btn-fail-map', () => { this.hideAll(); this.game.toMap({ focus: this.game.levelNum }); });
    click('btn-continue', () => this.map.openCard(Math.min(Save.data.unlocked, 100)));
    click('btn-export', () => this.exportSave());
    click('btn-import', () => this.importSave());
    click('btn-reset', () => this.confirm('Reset all progress?', 'Unlocked levels and stars will be lost. Settings are kept.', () => {
      Save.reset(); this.closeSettings(); this.game.toMap();
    }));
    click('btn-confirm-no', () => $('confirm').classList.add('hidden'));

    const s = Save.data.settings;
    const sfx = $('set-sfx'), mus = $('set-music');
    sfx.value = Math.round(s.sfx * 100); mus.value = Math.round(s.music * 100);
    sfx.addEventListener('input', () => { s.sfx = sfx.value / 100; Audio.setVolumes(s.sfx, s.music); Save.saveSoon(); });
    sfx.addEventListener('change', () => Audio.play('gun_rifle', { vol: 0.5 }));
    mus.addEventListener('input', () => { s.music = mus.value / 100; Audio.setVolumes(s.sfx, s.music); Save.saveSoon(); });
    document.querySelectorAll('#set-quality button').forEach((b) => b.addEventListener('click', () => {
      Audio.play('ui_click');
      s.quality = b.dataset.q; Save.saveSoon();
      this.game.autoQuality = null;
      this.game.resScale = 1;
      this.game.applySettings();
      this.syncSettings();
    }));
    for (const key of ['shake', 'haptics']) {
      const el = $('set-' + key);
      el.addEventListener('click', () => { Audio.play('ui_click'); s[key] = !s[key]; Save.saveSoon(); this.syncSettings(); });
    }
    this.syncSettings();
  }

  hideAll() {
    for (const id of ['win', 'fail', 'pause', 'settings', 'confirm', 'level-card']) $(id).classList.add('hidden');
  }

  // ---------------------------------------------------------------- loading
  loadingReady(onStart) {
    const l = $('loading');
    l.classList.add('ready');
    const go = () => {
      l.removeEventListener('pointerdown', go);
      window.removeEventListener('keydown', go);
      Audio.unlock();
      l.classList.add('fade');
      setTimeout(() => l.remove(), 500);
      onStart();
    };
    l.addEventListener('pointerdown', go);
    window.addEventListener('keydown', go);
  }

  // ---------------------------------------------------------------- map
  showMap(opts) {
    this.hideAll();
    this.hideHud();
    $('intro').classList.add('hidden');
    $('toasts').innerHTML = '';
    $('continue-num').textContent = Math.min(100, Save.data.unlocked);
    this.map.show(opts);
  }

  // ---------------------------------------------------------------- level intro
  showIntro(info) {
    this.map.hide();
    const M = MODE_INFO[info.mode];
    $('in-region').textContent = `${info.region.name}`;
    $('in-level').textContent = 'LEVEL ' + info.n;
    $('in-mode').innerHTML = `<span class="cm-ico">${MODE_ICONS[M.icon]}</span>${M.name}`;
    const el = $('intro');
    el.classList.remove('hidden', 'go');
    void el.offsetWidth;
    el.classList.add('go');
    clearTimeout(this._introT);
    this._introT = setTimeout(() => el.classList.add('hidden'), 2300);
  }

  // ---------------------------------------------------------------- HUD
  showHud(mode) {
    $('hud').classList.remove('hidden');
    $('hud').dataset.mode = mode;
    for (const id of ['boss-bar', 'bonus-badge', 'combo', 'barricade-bar', 'vehicle-bars', 'hud-wave', 'hint']) $(id).classList.add('hidden');
    $('barricade-bar').classList.toggle('hidden', mode !== 'defense' && mode !== 'boss');
    $('vehicle-bars').classList.toggle('hidden', mode !== 'drive');
    $('hud-wave').classList.toggle('hidden', mode !== 'defense' && mode !== 'boss');
    $('stat-squad').classList.toggle('hidden', mode === 'drive');
    $('progress-ico').innerHTML = mode === 'run' || mode === 'boss' ? ICONS.skull : ICONS.flag;
    this._prog = -1; this._boss = -2; this._barr = -1; this._hp = -1; this._ni = -1; this._combo = -1; this._kills = -1;
  }

  hideHud() { $('hud').classList.add('hidden'); this.hint(false); }

  setLevelTitle(info) { $('hud-level').textContent = `${info.ri + 1}-${info.idx + 1}  ${info.region.name.toUpperCase()}`; }

  setKills(n) {
    if (n === this._kills) return;
    this._kills = n;
    $('kill-num').textContent = fmt(n);
  }

  setCombo(n) {
    const el = $('combo');
    if (n < 5) { if (this._combo >= 5) el.classList.add('hidden'); this._combo = n; return; }
    if (this._combo < 5) el.classList.remove('hidden');
    this._combo = n;
    $('combo-num').textContent = 'x' + n;
    el.style.setProperty('--ch', Math.min(1, n / 150));
    const num = $('combo-num');
    num.classList.remove('bump'); void num.offsetWidth; num.classList.add('bump');
    const f = $('combo-fill');
    f.style.transition = 'none'; f.style.width = '100%';
    void f.offsetWidth;
    f.style.transition = 'width 1.6s linear'; f.style.width = '0%';
  }

  comboEnd(n) { this.toast(n + ' KILLS', 'combo ended', '#ffe066', true); }

  setProgress(f) {
    const v = Math.round(f * 200) / 200;
    if (v === this._prog) return;
    this._prog = v;
    $('progress-fill').style.width = (v * 100).toFixed(1) + '%';
  }

  wave(label) {
    const el = $('hud-wave');
    el.textContent = label;
    el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
  }

  barricade(f) {
    const v = Math.round(f * 200) / 200;
    if (v === this._barr) return;
    const hit = v < this._barr;
    this._barr = v;
    const el = $('barricade-fill');
    el.style.width = (v * 100).toFixed(1) + '%';
    el.parentElement.parentElement.classList.toggle('low', v < 0.35);
    if (hit) { const b = $('barricade-bar'); b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit'); }
  }

  vehicle(hp, nitro = 0, boosting = false) {
    if (hp === null) { $('vehicle-bars').classList.add('hidden'); return; }
    const h = Math.round(hp * 200) / 200, n = Math.round(nitro * 100) / 100;
    if (h !== this._hp) { this._hp = h; $('veh-hp').style.width = (h * 100).toFixed(1) + '%'; $('vehicle-bars').classList.toggle('low', h < 0.3); }
    if (n !== this._ni) { this._ni = n; $('veh-nitro').style.width = (n * 100).toFixed(1) + '%'; }
    $('vehicle-bars').classList.toggle('boost', boosting);
  }

  flashDamage() {
    const el = $('damage-flash');
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  }

  setWeapon(w, tier) {
    $('weapon-name').textContent = w.name;
    const chip = $('weapon-chip');
    chip.style.setProperty('--wc', WEAPON_COLORS[tier]);
    $('weapon-tier').innerHTML = WEAPONS.map((_, i) => `<i class="${i <= tier ? 'on' : ''}"></i>`).join('');
    chip.classList.remove('bump'); void chip.offsetWidth; chip.classList.add('bump');
  }

  setStats(s) {
    const f = (v) => 'x' + v.toFixed(2).replace(/0$/, '').replace(/\.0$/, '');
    $('st-dmg').textContent = f(s.dmg);
    $('st-rate').textContent = f(s.rate);
    const sq = typeof s.squad === 'number' ? fmt(s.squad) : s.squad;
    const el = $('st-squad');
    if (el.textContent !== String(sq)) { el.textContent = sq; const p = el.parentElement; p.classList.remove('bump'); void p.offsetWidth; p.classList.add('bump'); }
  }

  bossBar(f, name = 'BOSS') {
    const el = $('boss-bar');
    if (f === null || f === undefined) { if (this._boss !== -2) el.classList.add('hidden'); this._boss = -2; return; }
    if (this._boss === -2) { el.classList.remove('hidden'); $('boss-name').textContent = name; }
    const v = Math.round(f * 300) / 300;
    if (v === this._boss) return;
    this._boss = v;
    $('boss-fill').style.width = (v * 100).toFixed(1) + '%';
  }

  setBonus(v) {
    const el = $('bonus-badge');
    if (v === null || v === undefined) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    el.textContent = 'x' + v.toFixed(1);
    el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
  }

  hint(text, dur = 0) {
    const el = $('hint');
    clearTimeout(this._hintT);
    if (!text) { el.classList.add('hidden'); return; }
    el.querySelector('.hint-text').textContent = text;
    el.querySelector('.hand').classList.toggle('hidden', !/DRAG/.test(text));
    el.classList.remove('hidden');
    if (dur) this._hintT = setTimeout(() => el.classList.add('hidden'), dur * 1000);
  }

  toast(title, sub, color = '#fff', small = false) {
    const box = $('toasts');
    while (box.children.length > 2) box.firstChild.remove();
    const t = document.createElement('div');
    t.className = 'toast' + (small ? ' small' : '');
    t.style.setProperty('--tc', color);
    t.innerHTML = `<div class="t-title">${title}</div>${sub ? `<div class="t-sub">${sub}</div>` : ''}`;
    box.appendChild(t);
    setTimeout(() => t.remove(), 2200);
  }

  // ---------------------------------------------------------------- results
  rowsHtml(rows) { return rows.map(([k, v], i) => `<div class="row${i === 0 ? ' hl' : ''}"><span>${k}</span><b>${v}</b></div>`).join(''); }

  showWin(r) {
    this.hideHud();
    $('win').classList.remove('hidden');
    $('win-level').textContent = `LEVEL ${r.level} · ${MODE_INFO[r.mode].name}`;
    const rows = [...(r.rows || []), ['Zombies killed', fmt(r.kills)], ['Best combo', fmt(r.combo)], ['Time', formatTime(r.time)]];
    $('win-rows').innerHTML = this.rowsHtml(rows);
    const box = $('win-stars');
    box.innerHTML = [0, 1, 2].map(() => `<i>${ICONS.star}</i>`).join('');
    [...box.children].forEach((s, i) => {
      if (i >= r.stars) return;
      setTimeout(() => { s.classList.add('on'); Audio.play('star', { vol: 0.75, rate: 1 + i * 0.12, jitter: 0, rev: 0.4 }); }, 450 + i * 380);
    });
  }

  showFail(r) {
    this.hideHud();
    $('fail').classList.remove('hidden');
    $('fail-title').textContent = r.reason || 'DEFEATED';
    $('fail-level').textContent = `LEVEL ${r.level} · ${MODE_INFO[r.mode].name}`;
    $('fail-progress').style.width = '0%';
    requestAnimationFrame(() => { $('fail-progress').style.width = Math.round(r.progress * 100) + '%'; });
    $('fail-progress-text').textContent = Math.round(r.progress * 100) + '%';
    $('fail-rows').innerHTML = this.rowsHtml([['Zombies killed', fmt(r.kills)], ['Best combo', fmt(r.combo)]]);
    const tips = TIPS[r.mode] || TIPS.defense;
    $('fail-tip').textContent = 'Tip: ' + tips[Math.floor(Math.random() * tips.length)];
  }

  showPause(show) { $('pause').classList.toggle('hidden', !show); }

  // ---------------------------------------------------------------- settings
  openSettings() {
    $('settings').classList.remove('hidden');
    this.syncSettings();
    const st = Save.data.stats;
    $('stats-box').innerHTML = [
      ['Levels unlocked', Save.data.unlocked], ['Stars', Save.totalStars() + ' / 300'], ['Zombies killed', fmt(st.kills)],
      ['Bosses defeated', fmt(st.bosses)], ['Best combo', fmt(st.bestCombo)], ['Biggest squad', fmt(st.maxSquad)],
      ['Levels won', fmt(st.wins)], ['Play time', formatTime(st.playTime, true)],
    ].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
    $('save-code').value = '';
    $('save-status').textContent = Save.available ? 'Progress is saved automatically on this device.' : 'Storage is unavailable (private mode?) — progress will not persist.';
  }

  closeSettings() {
    $('settings').classList.add('hidden');
    if (this.game.state === 'map') this.map.refresh();
  }

  syncSettings() {
    const s = Save.data.settings;
    document.querySelectorAll('#set-quality button').forEach((b) => b.classList.toggle('on', b.dataset.q === s.quality));
    $('set-shake').classList.toggle('on', s.shake);
    $('set-haptics').classList.toggle('on', s.haptics);
    $('quality-now').textContent = s.quality === 'auto' ? `(using ${this.game?.quality || '…'})` : '';
  }

  async exportSave() {
    Save.save();
    const code = Save.exportCode();
    const ta = $('save-code');
    ta.value = code;
    ta.select();
    try { await navigator.clipboard.writeText(code); $('save-status').textContent = 'Save code copied to clipboard.'; }
    catch { $('save-status').textContent = 'Copy the code above to back up your progress.'; }
  }

  importSave() {
    const code = $('save-code').value;
    if (!code.trim()) { $('save-status').textContent = 'Paste a save code into the box first.'; return; }
    if (Save.importCode(code)) {
      $('save-status').textContent = 'Save imported!';
      this.game.applySettings();
      this.syncSettings();
      if (this.game.state === 'map') this.game.toMap();
      this.openSettings();
    } else {
      Audio.play('ui_error');
      $('save-status').textContent = 'That code is not valid.';
    }
  }

  confirm(title, text, yes) {
    $('confirm-title').textContent = title;
    $('confirm-text').textContent = text;
    $('confirm').classList.remove('hidden');
    const btn = $('btn-confirm-yes');
    const nb = btn.cloneNode(true);
    btn.replaceWith(nb);
    nb.addEventListener('click', () => { Audio.play('ui_click'); $('confirm').classList.add('hidden'); yes(); });
  }
}

function formatTime(sec, long = false) {
  sec = Math.round(sec || 0);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (long && h) return `${h}h ${m}m`;
  return `${Math.floor(sec / 60)}:${String(s).padStart(2, '0')}`;
}
