// Boot: load font, build the game, run the frame loop.

import { UI } from './ui.js';
import { Audio } from './audio.js';
import { Save } from './save.js';

const errBox = document.getElementById('load-error');
function fatal(msg) {
  errBox.textContent = msg;
  document.querySelector('#loading .spinner')?.remove();
}

function hasWebGL2() {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}

async function boot() {
  if (!hasWebGL2()) { fatal('Your browser or device does not support WebGL 2, which this game needs. Try an up-to-date Chrome, Edge, Firefox or Safari.'); return; }
  try { await Promise.race([document.fonts.load('40px "Lilita One"'), new Promise((r) => setTimeout(r, 2500))]); } catch {}

  const { Game } = await import('./game.js');
  const ui = new UI();
  let game;
  try {
    game = new Game(document.getElementById('gl'), document.getElementById('overlay'), ui);
  } catch (e) {
    console.error(e);
    fatal('Could not start the 3D renderer: ' + e.message);
    return;
  }
  ui.bind(game);
  game.setupMenuSquad();
  game.warmup();
  window.__game = game; // handy for debugging from the console

  let last = performance.now();
  const frame = (now) => {
    const dt = (now - last) / 1000;
    last = now;
    try {
      game.update(dt);
      game.render();
    } catch (e) {
      console.error(e);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  const canvas = document.getElementById('gl');
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fatal('Graphics context lost — please reload the page.'); });

  // Give the GPU a couple of frames to compile shaders before showing "tap to start".
  setTimeout(() => ui.loadingReady(() => game.enterMenu()), 350);

  // Keep the save fresh while playing.
  setInterval(() => { Save.data.stats.playTime += 10; Save.saveSoon(); }, 10000);
}

boot();
