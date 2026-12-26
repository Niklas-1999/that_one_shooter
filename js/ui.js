// DOM user interface: HUD, menus, upgrade shop, settings, results screens.

import { UPGRADES, WEAPONS, upgradeCost } from './config.js';
import { fmt } from './utils.js';
import { Save } from './save.js';
import { Audio } from './audio.js';

export const ICONS = {
  coin: `<svg viewBox="0 0 32 32"><circle cx="16" cy="17.5" r="13" fill="#b86f00"/><circle cx="16" cy="15.5" r="13" fill="#ffc928"/><circle cx="16" cy="15.5" r="9.5" fill="none" stroke="#e29a00" stroke-width="2.2"/><path d="M13.5 10.5h5l-1 10h-3z" fill="#e29a00"/><ellipse cx="11" cy="10" rx="3" ry="2" fill="#fff" opacity=".7"/></svg>`,
  pause: `<svg viewBox="0 0 32 32"><rect x="8" y="7" width="6" height="18" rx="2" fill="#fff"/><rect x="18" y="7" width="6" height="18" rx="2" fill="#fff"/></svg>`,
  gear: `<svg viewBox="0 0 32 32"><path fill="#fff" d="M18.6 3l.7 3.4a10 10 0 0 1 2.6 1.5l3.3-1.1 2.6 4.5-2.6 2.3a10 10 0 0 1 0 3l2.6 2.3-2.6 4.5-3.3-1.1a10 10 0 0 1-2.6 1.5L18.6 29h-5.2l-.7-3.4a10 10 0 0 1-2.6-1.5l-3.3 1.1-2.6-4.5 2.6-2.3a10 10 0 0 1 0-3L4.2 13l2.6-4.5 3.3 1.1a10 10 0 0 1 2.6-1.5L13.4 3zM16 11.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z"/></svg>`,
  skull: `<svg viewBox="0 0 32 32"><path fill="#fff" d="M16 3C9 3 5 7.5 5 13.5c0 3.6 1.7 6 4 7.4V26h3v-3h2.5v3h3v-3H20v3h3v-5.1c2.3-1.4 4-3.8 4-7.4C27 7.5 23 3 16 3z"/><circle cx="11.5" cy="14" r="3" fill="#c21f3a"/><circle cx="20.5" cy="14" r="3" fill="#c21f3a"/></svg>`,
  squad: `<svg viewBox="0 0 48 48"><circle cx="24" cy="12" r="6" fill="#fff"/><rect x="17" y="19" width="14" height="16" rx="5" fill="#fff"/><circle cx="11" cy="17" r="4.5" fill="#cfe6ff"/><rect x="5.5" y="22.5" width="11" height="13" rx="4" fill="#cfe6ff"/><circle cx="37" cy="17" r="4.5" fill="#cfe6ff"/><rect x="31.5" y="22.5" width="11" height="13" rx="4" fill="#cfe6ff"/></svg>`,
  power: `<svg viewBox="0 0 48 48"><path d="M19 42V20c0-8 5-14 5-14s5 6 5 14v22z" fill="#fff"/><rect x="17" y="36" width="14" height="6" rx="2" fill="#ffd56b"/></svg>`,
  rate: `<svg viewBox="0 0 48 48"><path d="M28 4L10 27h11l-3 17 20-25H26z" fill="#fff"/></svg>`,
  income: `<svg viewBox="0 0 48 48"><ellipse cx="24" cy="36" rx="14" ry="5" fill="#ffd56b"/><ellipse cx="24" cy="30" rx="14" ry="5" fill="#fff"/><ellipse cx="24" cy="24" rx="14" ry="5" fill="#ffd56b"/><ellipse cx="24" cy="18" rx="14" ry="5" fill="#fff"/><path d="M24 4l3 6 6 1-4.5 4 1 6-5.5-3-5.5 3 1-6L15 11l6-1z" fill="#fff6c8"/></svg>`,
  armory: `<svg viewBox="0 0 48 48"><rect x="4" y="18" width="32" height="9" rx="2" fill="#fff"/><rect x="34" y="20" width="10" height="4" fill="#fff"/><path d="M10 27h7l-3 14H7z" fill="#fff"/><rect x="19" y="27" width="5" height="9" fill="#ffd56b"/><rect x="8" y="14" width="10" height="4" rx="1" fill="#ffd56b"/></svg>`,
  gun: `<svg viewBox="0 0 48 48"><rect x="4" y="18" width="32" height="9" rx="2" fill="currentColor"/><rect x="34" y="20" width="10" height="4" fill="currentColor"/><path d="M10 27h7l-3 14H7z" fill="currentColor"/><rect x="19" y="27" width="5" height="9" fill="currentColor"/></svg>`,
  hand: `<svg viewBox="0 0 64 64"><path fill="#fff" stroke="#1b1f3a" stroke-width="3" d="M26 30V10a4 4 0 0 1 8 0v16l3-1a4 4 0 0 1 4 3l1-.5a4 4 0 0 1 5 3l1-.3a4 4 0 0 1 5 4V46c0 8-6 14-14 14h-4c-5 0-9-3-11-7l-8-14a4 4 0 0 1 6-5l4 4z"/></svg>`,
};

const $ = (id) => document.getElementById(id);
const WEAPON_COLORS = ['#c9d2e0', '#ffd27a', '#9be36b', '#ff9a4d', '#ff6b6b', '#5cf3ff', '#ff5cf0'];

export class UI {
  constructor() {
    this.game = null;
    this.coinShown = -1;
    this.coinTarget = $('hud-coins');
    this._prog = -1;
    this._boss = -2;
    // inject static icons
    document.querySelectorAll('[data-icon]').forEach((el) => { el.innerHTML = ICONS[el.dataset.icon] || ''; });
  }

  bind(game) {
    this.game = game;
    const click = (id, fn) => $(id).addEventListener('click', (e) => { e.stopPropagation(); Audio.unlock(); Audio.play('ui_click'); fn(); });
    click('btn-play', () => { this.hideAll(); this.game.startLevel(); });
    click('btn-pause', () => this.game.pause());
    click('btn-resume', () => this.game.resume());
    click('btn-quit', () => this.game.quitToMenu());
    click('btn-pause-settings', () => this.openSettings());
    click('btn-settings', () => this.openSettings());
    click('btn-settings-close', () => this.closeSettings());
    click('btn-next', () => { this.hideAll(); this.game.next(); });
    click('btn-retry', () => { this.hideAll(); this.game.retry(); });
    click('btn-fail-menu', () => { this.hideAll(); this.game.enterMenu(); });
    click('btn-export', () => this.exportSave());
    click('btn-import', () => this.importSave());
    click('btn-reset', () => this.confirm('Reset all progress?', 'Coins, levels and upgrades will be lost. Settings are kept.', () => {
      Save.reset(); this.closeSettings(); this.game.enterMenu();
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
    for (const id of ['menu', 'win', 'fail', 'pause', 'settings', 'confirm']) $(id).classList.add('hidden');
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

  // ---------------------------------------------------------------- menu
  showMenu() {
    this.hideAll();
    $('hud').classList.add('hidden');
    $('menu').classList.remove('hidden');
    this.renderMenu();
  }

  renderMenu() {
    const d = Save.data;
    $('menu-level').textContent = 'LEVEL ' + d.level;
    $('menu-coins-num').textContent = fmt(d.coins);
    $('menu-best').textContent = 'BEST ' + d.best;
    this.renderUpgrades();
  }

  renderUpgrades() {
    const box = $('upgrades');
    const d = Save.data;
    box.innerHTML = '';
    for (const u of UPGRADES) {
      const lv = d.upgrades[u.id];
      const max = lv >= u.max;
      const cost = upgradeCost(u, lv);
      const afford = d.coins >= cost;
      const card = document.createElement('button');
      card.className = 'up-card' + (max ? ' max' : afford ? ' afford' : ' poor');
      card.innerHTML = `
        <div class="up-ico up-${u.icon}">${ICONS[u.icon]}</div>
        <div class="up-name">${u.name}</div>
        <div class="up-lv">LV ${lv}</div>
        <div class="up-desc">${u.id === 'armory' ? (max ? WEAPONS[3].name : 'Start: ' + WEAPONS[Math.min(lv + 1, 3)].name) : u.desc}</div>
        <div class="up-cost">${max ? 'MAX' : `<span class="coin-ico">${ICONS.coin}</span>${fmt(cost)}`}</div>`;
      card.addEventListener('click', (e) => {
        e.stopPropagation();
        Audio.unlock();
        if (max) { Audio.play('ui_error'); return; }
        if (this.game.buyUpgrade(u.id)) {
          this.renderMenu();
          const el = box.children[UPGRADES.indexOf(u)];
          el.classList.add('pop');
        } else {
          card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
        }
      });
      box.appendChild(card);
    }
  }

  // ---------------------------------------------------------------- HUD
  showHud() {
    this.hideAll();
    $('hud').classList.remove('hidden');
    $('boss-bar').classList.add('hidden');
    $('bonus-badge').classList.add('hidden');
    this._boss = -2;
  }

  setLevel(L, biome) {
    $('hud-level').textContent = 'LEVEL ' + L;
    $('menu-biome').textContent = biome;
  }

  setCoins(n) {
    n = Math.floor(n);
    if (n === this.coinShown) return;
    this.coinShown = n;
    $('coin-num').textContent = fmt(n);
  }

  bumpCoins() {
    const el = this.coinTarget;
    el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
  }

  setProgress(f) {
    const v = Math.round(f * 200) / 200;
    if (v === this._prog) return;
    this._prog = v;
    $('progress-fill').style.width = (v * 100).toFixed(1) + '%';
  }

  setWeapon(w, tier) {
    $('weapon-name').textContent = w.name;
    const chip = $('weapon-chip');
    chip.style.setProperty('--wc', WEAPON_COLORS[tier]);
    $('weapon-tier').innerHTML = WEAPONS.map((_, i) => `<i class="${i <= tier ? 'on' : ''}"></i>`).join('');
    chip.classList.remove('bump'); void chip.offsetWidth; chip.classList.add('bump');
  }

  setStats(s) {
    $('st-dmg').textContent = 'x' + s.dmg.toFixed(2).replace(/0$/, '');
    $('st-rate').textContent = 'x' + s.rate.toFixed(2).replace(/0$/, '');
  }

  bossBar(f) {
    const el = $('boss-bar');
    if (f === null) { el.classList.add('hidden'); this._boss = -2; return; }
    if (this._boss === -2) el.classList.remove('hidden');
    const v = Math.round(f * 300) / 300;
    if (v === this._boss) return;
    this._boss = v;
    $('boss-fill').style.width = (v * 100).toFixed(1) + '%';
  }

  setBonus(v) {
    const el = $('bonus-badge');
    el.classList.remove('hidden');
    el.textContent = 'x' + v.toFixed(1);
    el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
  }

  hint(show) { $('hint').classList.toggle('hidden', !show); }

  toast(title, sub, color = '#fff') {
    const box = $('toasts');
    while (box.children.length > 2) box.firstChild.remove();
    const t = document.createElement('div');
    t.className = 'toast';
    t.style.setProperty('--tc', color);
    t.innerHTML = `<div class="t-title">${title}</div>${sub ? `<div class="t-sub">${sub}</div>` : ''}`;
    box.appendChild(t);
    setTimeout(() => t.remove(), 2200);
  }

  // ---------------------------------------------------------------- results
  showWin(r) {
    $('hud').classList.add('hidden');
    const el = $('win');
    el.classList.remove('hidden');
    $('win-level').textContent = 'LEVEL ' + r.level;
    $('win-base').textContent = fmt(r.base);
    $('win-kills').textContent = fmt(r.kills);
    $('win-mult').textContent = 'x' + r.mult.toFixed(1);
    $('win-income').textContent = 'x' + r.income.toFixed(2).replace(/0$/, '');
    const tot = $('win-total');
    const start = performance.now(), dur = 1100;
    let lastTick = 0;
    const tick = (now) => {
      const k = Math.min(1, (now - start) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      tot.textContent = fmt(Math.round(r.total * e));
      if (now - lastTick > 70 && k < 1) { lastTick = now; Audio.play('coin', { vol: 0.25, rate: 0.9 + k * 0.4, jitter: 0 }); }
      if (k < 1) requestAnimationFrame(tick);
      else { Audio.play('ui_buy', { vol: 0.7 }); tot.classList.add('pop'); }
    };
    tot.classList.remove('pop');
    requestAnimationFrame(tick);
  }

  showFail(r) {
    $('hud').classList.add('hidden');
    $('fail').classList.remove('hidden');
    $('fail-level').textContent = 'LEVEL ' + r.level;
    $('fail-progress').style.width = Math.round(r.progress * 100) + '%';
    $('fail-progress-text').textContent = Math.round(r.progress * 100) + '%';
    $('fail-coins').textContent = fmt(r.coins);
  }

  showPause(show) {
    $('pause').classList.toggle('hidden', !show);
  }

  // ---------------------------------------------------------------- settings
  openSettings() {
    $('settings').classList.remove('hidden');
    this.syncSettings();
    const st = Save.data.stats;
    $('stats-box').innerHTML = [
      ['Best level', Save.data.best], ['Enemies defeated', fmt(st.kills)], ['Bosses defeated', fmt(st.bosses)],
      ['Runs', fmt(st.runs)], ['Coins earned', fmt(st.coinsEarned)], ['Biggest squad', fmt(st.maxSquad)],
    ].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
    $('save-code').value = '';
    $('save-status').textContent = Save.available ? 'Progress is saved automatically on this device.' : 'Storage is unavailable (private mode?) — progress will not persist.';
  }

  closeSettings() {
    $('settings').classList.add('hidden');
    if (this.game.state === 'menu') this.renderMenu();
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
      this.game.enterMenu();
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
