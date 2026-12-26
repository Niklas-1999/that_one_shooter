// The world map: a tall scrolling campaign path through 10 themed regions,
// 100 level nodes with stars, mode badges and locks, plus the level card.

import { REGIONS, MODE_INFO, levelInfo, LEVELS } from './regions.js';
import { Save } from './save.js';
import { Audio } from './audio.js';

const NODE_GAP = 112;      // px between nodes
const HEADER = 150;        // px region banner
const SEC_H = HEADER + NODE_GAP * 10 + 40;
const FOOT = 150;          // px of ground below level 1, so the PLAY button never covers it

export const MODE_ICONS = {
  shield: `<svg viewBox="0 0 32 32"><path d="M16 3l11 4v8c0 7-5 12-11 14C10 27 5 22 5 15V7z" fill="#fff"/><path d="M16 7l7 2.6V15c0 4.6-3 8-7 9.6z" fill="#9fc8ff"/></svg>`,
  run: `<svg viewBox="0 0 32 32"><circle cx="19" cy="6" r="3.2" fill="#fff"/><path d="M12 12l6-2 4 5 4 1-1 2.6-5.4-1.4-2-2.2-1.6 5 4 3.6V31h-3v-5.4l-4.2-3.4-2 4.6-5.8 1.6-.8-2.8 4.4-1.4 3.4-8-2.4 1-2 4-2.6-1.2 2.6-5.4z" fill="#fff"/></svg>`,
  car: `<svg viewBox="0 0 32 32"><path d="M5 18l3-7c.5-1.2 1.6-2 3-2h10c1.4 0 2.5.8 3 2l3 7v7h-3v-2H8v2H5z" fill="#fff"/><path d="M9.5 12h13l2 5h-17z" fill="#7fb6ff"/><circle cx="10" cy="20.5" r="2" fill="#1b1f3a"/><circle cx="22" cy="20.5" r="2" fill="#1b1f3a"/><path d="M3 18h4v2H3zM25 18h4v2h-4z" fill="#ffd23f"/></svg>`,
  skull: `<svg viewBox="0 0 32 32"><path fill="#fff" d="M16 3C9 3 5 7.5 5 13.5c0 3.6 1.7 6 4 7.4V26h3v-3h2.5v3h3v-3H20v3h3v-5.1c2.3-1.4 4-3.8 4-7.4C27 7.5 23 3 16 3z"/><circle cx="11.5" cy="14" r="3" fill="#c21f3a"/><circle cx="20.5" cy="14" r="3" fill="#c21f3a"/></svg>`,
  lock: `<svg viewBox="0 0 32 32"><rect x="7" y="14" width="18" height="14" rx="3" fill="#cfd6ea"/><path d="M11 14v-3a5 5 0 0 1 10 0v3" fill="none" stroke="#cfd6ea" stroke-width="3.2"/><circle cx="16" cy="21" r="2.2" fill="#4a5578"/></svg>`,
  star: `<svg viewBox="0 0 32 32"><path d="M16 2.5l4.1 8.6 9.4 1.2-6.9 6.5 1.8 9.3L16 23.5l-8.4 4.6 1.8-9.3-6.9-6.5 9.4-1.2z" fill="currentColor" stroke="#1b1f3a" stroke-width="2.2" stroke-linejoin="round"/></svg>`,
};

// Silhouettes scattered over each region's band.
const DECOR = {
  factory: `<svg viewBox="0 0 64 48"><path d="M2 46V22l12 8v-8l12 8v-8l12 8V8h6v22h6V4h6v42z" fill="currentColor"/></svg>`,
  house: `<svg viewBox="0 0 64 48"><path d="M8 46V24L32 6l24 18v22H38V32H26v14z" fill="currentColor"/></svg>`,
  palm: `<svg viewBox="0 0 64 64"><path d="M31 62c1-14 0-26-3-36l3-1c3 10 4 22 3 37z" fill="currentColor"/><path d="M30 24C22 14 10 14 4 20c8-2 16 0 24 6zM32 24c6-10 18-12 26-6-8-1-16 1-24 8zM31 24c-2-9 2-17 10-20-5 5-7 12-8 20zM30 25c-8 2-14 8-14 16 3-7 8-11 15-14z" fill="currentColor"/></svg>`,
  cactus: `<svg viewBox="0 0 48 64"><path d="M20 62V10a4 4 0 0 1 8 0v52zM28 34h6V20a3 3 0 0 1 6 0v18a4 4 0 0 1-4 4h-8zM20 40h-6a4 4 0 0 1-4-4V24a3 3 0 0 1 6 0v10h4z" fill="currentColor"/></svg>`,
  pine: `<svg viewBox="0 0 48 64"><path d="M24 2L8 26h8L4 42h12L2 56h44L32 42h12L32 26h8zM21 56h6v8h-6z" fill="currentColor"/></svg>`,
  tower: `<svg viewBox="0 0 64 64"><path d="M6 64V24h12v40zM22 64V6h14v58zM40 64V16h10v-6h4v6h4v48z" fill="currentColor"/></svg>`,
  hospital: `<svg viewBox="0 0 64 48"><path d="M4 46V14h56v32z" fill="currentColor"/><path d="M27 18h10v8h8v10h-8v8H27v-8h-8V26h8z" fill="rgba(255,255,255,.35)"/></svg>`,
  snow: `<svg viewBox="0 0 64 48"><path d="M2 46C2 26 16 14 32 14s30 12 30 32z" fill="currentColor"/><path d="M24 46V34a8 8 0 0 1 16 0v12z" fill="rgba(0,0,0,.25)"/></svg>`,
  volcano: `<svg viewBox="0 0 64 48"><path d="M2 46L24 12h16l22 34z" fill="currentColor"/><path d="M26 12l4 8 4-6 4 6 2-8z" fill="#ff7a2a"/></svg>`,
  planet: `<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="16" fill="currentColor"/><ellipse cx="32" cy="32" rx="30" ry="8" fill="none" stroke="currentColor" stroke-width="3" transform="rotate(-18 32 32)"/></svg>`,
};

const $ = (id) => document.getElementById(id);

export class MapView {
  constructor(onPlay) {
    this.onPlay = onPlay;
    this.root = $('map');
    this.scroll = $('map-scroll');
    this.inner = $('map-inner');
    this.card = $('level-card');
    this.nodes = [];
    this.built = false;
    window.addEventListener('resize', () => { if (this.built && !this.root.classList.contains('hidden')) this.layout(); });
    $('card-close').addEventListener('click', (e) => { e.stopPropagation(); Audio.play('ui_click'); this.closeCard(); });
    this.card.addEventListener('click', (e) => { if (e.target === this.card) this.closeCard(); });
    $('card-play').addEventListener('click', (e) => {
      e.stopPropagation(); Audio.unlock(); Audio.play('ui_click');
      const n = this.selected;
      this.closeCard();
      this.onPlay(n);
    });
  }

  build() {
    const inner = this.inner;
    inner.innerHTML = '';
    inner.style.height = SEC_H * REGIONS.length + FOOT + 'px';
    inner.style.background = REGIONS[0].map[1];
    this.sections = [];
    REGIONS.forEach((reg, ri) => {
      const sec = document.createElement('div');
      sec.className = 'map-sec';
      sec.style.bottom = FOOT + ri * SEC_H + 'px';
      sec.style.height = SEC_H + 'px';
      sec.style.background = `linear-gradient(to top, ${reg.map[1]}, ${reg.map[0]} 55%, ${reg.map[0]})`;
      // decorations
      const deco = DECOR[reg.mapIcon] || DECOR.factory;
      let html = '';
      for (let k = 0; k < 9; k++) {
        const left = k % 2 ? 76 + (k * 37 % 18) : 2 + (k * 53 % 16);
        const bottom = 40 + k * (SEC_H - 220) / 9;
        const size = 46 + (k * 29 % 40);
        html += `<div class="deco" style="left:${left}%;bottom:${bottom}px;width:${size}px;height:${size}px">${deco}</div>`;
      }
      sec.innerHTML = html + `<svg class="path"></svg><div class="sec-banner"><div class="sb-num">WORLD ${ri + 1}</div><div class="sb-name">${reg.name}</div><div class="sb-sub">${reg.sub}</div></div>`;
      inner.appendChild(sec);
      this.sections.push(sec);
    });
    this.nodes = [];
    for (let n = 1; n <= LEVELS; n++) {
      const info = levelInfo(n);
      const el = document.createElement('button');
      el.className = 'node';
      el.dataset.mode = info.mode;
      el.innerHTML = `<div class="n-disc"><span class="n-num">${n}</span><span class="n-lock">${MODE_ICONS.lock}</span></div>
        ${info.mode !== 'defense' ? `<div class="n-badge">${MODE_ICONS[MODE_INFO[info.mode].icon]}</div>` : ''}
        <div class="n-stars"><i>${MODE_ICONS.star}</i><i>${MODE_ICONS.star}</i><i>${MODE_ICONS.star}</i></div>`;
      el.addEventListener('click', (e) => { e.stopPropagation(); Audio.unlock(); this.openCard(n); });
      this.sections[info.ri].appendChild(el);
      this.nodes.push(el);
    }
    this.pin = document.createElement('div');
    this.pin.className = 'map-pin';
    this.pin.innerHTML = `<svg viewBox="0 0 40 52"><path d="M20 50C8 34 2 26 2 18a18 18 0 0 1 36 0c0 8-6 16-18 32z" fill="#2a7bff" stroke="#16204a" stroke-width="3"/><circle cx="20" cy="18" r="9" fill="#fff"/><path d="M14 17c0-4 3-6 6-6s6 2 6 6z" fill="#3a5a2a"/></svg>`;
    this.built = true;
  }

  nodePos(n) {
    const info = levelInfo(n);
    const w = this.inner.clientWidth || window.innerWidth;
    const span = Math.min(w * 0.3, 190);
    const t = info.idx;
    const x = w / 2 + Math.sin(t * 1.05 + info.ri * 1.7) * span;
    const y = 70 + t * NODE_GAP; // from section bottom
    return [x, y];
  }

  layout() {
    const w = this.inner.clientWidth || window.innerWidth;
    for (let n = 1; n <= LEVELS; n++) {
      const [x, y] = this.nodePos(n);
      const el = this.nodes[n - 1];
      el.style.left = x + 'px';
      el.style.bottom = y + 'px';
    }
    this.sections.forEach((sec, ri) => {
      const svg = sec.querySelector('svg.path');
      svg.setAttribute('width', w); svg.setAttribute('height', SEC_H);
      svg.setAttribute('viewBox', `0 0 ${w} ${SEC_H}`);
      const pts = [];
      // connect from the previous region's last node and into the next one
      for (let i = -1; i <= 10; i++) {
        const n = ri * 10 + 1 + i;
        if (n < 1 || n > LEVELS) continue;
        const [x, y] = this.nodePos(n);
        const fromBottom = (levelInfo(n).ri - ri) * SEC_H + y;
        pts.push([x, SEC_H - fromBottom]);
      }
      let d = '';
      pts.forEach(([x, y], i) => {
        if (!i) { d += `M${x},${y}`; return; }
        const [px, py] = pts[i - 1];
        const my = (py + y) / 2;
        d += ` C${px},${my} ${x},${my} ${x},${y}`;
      });
      const unlocked = Save.data.unlocked;
      const done = Math.max(0, Math.min(10, unlocked - 1 - ri * 10));
      svg.innerHTML = `<path d="${d}" class="p-shadow"/><path d="${d}" class="p-road"/><path d="${d}" class="p-dash" style="opacity:${done > 0 ? 1 : 0.35}"/>`;
    });
  }

  refresh() {
    const d = Save.data;
    for (let n = 1; n <= LEVELS; n++) {
      const el = this.nodes[n - 1];
      const st = d.stars[n] || 0;
      el.classList.toggle('locked', n > d.unlocked);
      el.classList.toggle('done', st > 0);
      el.classList.toggle('current', n === d.unlocked);
      el.querySelectorAll('.n-stars i').forEach((s, i) => s.classList.toggle('on', i < st));
    }
    const cur = this.nodes[Math.min(LEVELS, d.unlocked) - 1];
    cur.appendChild(this.pin);
    $('map-stars').textContent = `${Save.totalStars()} / ${LEVELS * 3}`;
  }

  show(opts = {}) {
    if (!this.built) this.build();
    this.root.classList.remove('hidden');
    this.layout();
    this.refresh();
    const focus = opts.focus || Save.data.unlocked;
    this.scrollTo(opts.from || focus, false);
    if (opts.from && opts.from !== focus) setTimeout(() => this.scrollTo(focus, true), 350);
    if (opts.unlocked) {
      const el = this.nodes[opts.unlocked - 1];
      if (el) {
        el.classList.add('unlocking');
        setTimeout(() => { Audio.play('unlock', { vol: 0.8, rev: 0.4 }); }, 700);
        setTimeout(() => el.classList.remove('unlocking'), 1800);
      }
      const info = levelInfo(opts.unlocked);
      if (info.idx === 0 && info.ri > 0) setTimeout(() => this.regionToast(info.region, info.ri), 900);
    }
  }

  regionToast(reg, ri) {
    const t = document.createElement('div');
    t.className = 'region-toast';
    t.innerHTML = `<div class="rt-a">NEW WORLD UNLOCKED</div><div class="rt-b">${reg.name}</div><div class="rt-c">World ${ri + 1} · ${reg.sub}</div>`;
    this.root.appendChild(t);
    Audio.play('star', { vol: 0.7, rev: 0.4 });
    setTimeout(() => t.remove(), 3200);
  }

  hide() { this.root.classList.add('hidden'); this.closeCard(); }

  scrollTo(n, smooth) {
    const info = levelInfo(n);
    const [, y] = this.nodePos(n);
    const fromBottom = FOOT + info.ri * SEC_H + y;
    const total = FOOT + SEC_H * REGIONS.length;
    const top = total - fromBottom - this.scroll.clientHeight * 0.55;
    this.scroll.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' });
  }

  openCard(n) {
    const d = Save.data;
    if (n > d.unlocked) {
      Audio.play('ui_error');
      const el = this.nodes[n - 1];
      el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
      return;
    }
    Audio.play('ui_click');
    this.selected = n;
    const info = levelInfo(n);
    const M = MODE_INFO[info.mode];
    const st = d.stars[n] || 0;
    const rec = d.records[n];
    $('card-region').textContent = `${info.region.name} · ${info.region.sub}`;
    $('card-title').textContent = 'LEVEL ' + n;
    $('card-mode').innerHTML = `<span class="cm-ico">${MODE_ICONS[M.icon]}</span>${M.name}`;
    $('card-mode').dataset.mode = info.mode;
    $('card-desc').textContent = M.desc;
    $('card-stars').innerHTML = [0, 1, 2].map((i) => `<i class="${i < st ? 'on' : ''}">${MODE_ICONS.star}</i>`).join('');
    const goals = STAR_GOALS[info.mode];
    $('card-goals').innerHTML = goals.map((g, i) => `<li class="${i < st ? 'ok' : ''}"><i>${MODE_ICONS.star}</i>${g}</li>`).join('');
    $('card-best').textContent = rec ? `Best: ${rec.kills} kills · ${rec.combo} combo` : `Difficulty: ${difficultyWord(n)}`;
    $('card-tod').textContent = TOD_WORD[info.tod] || '';
    this.card.style.setProperty('--c1', info.region.map[0]);
    this.card.style.setProperty('--c2', info.region.map[1]);
    this.card.classList.remove('hidden');
  }

  closeCard() { this.card.classList.add('hidden'); }
}

const STAR_GOALS = {
  defense: ['Survive every wave', 'Barricade above 40%', 'Barricade above 80%'],
  boss: ['Kill the boss', 'Barricade above 40%', 'Barricade above 80%'],
  run: ['Beat the boss', 'Bonus wall x2.0', 'Bonus wall x3.0'],
  drive: ['Reach the finish', 'Truck above 35%', 'Truck above 70%'],
};
const TOD_WORD = { day: '☀ Day', dusk: '◐ Dusk', night: '☾ Night', overcast: '☁ Overcast', space: '✦ Deep space' };
function difficultyWord(n) {
  return n <= 5 ? 'Easy' : n <= 15 ? 'Normal' : n <= 35 ? 'Hard' : n <= 60 ? 'Very hard' : n <= 85 ? 'Brutal' : 'Nightmare';
}
