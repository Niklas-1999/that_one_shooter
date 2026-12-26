# That One Shooter

A 3D squad-shooter for the browser in the style of the "gate shooter" mobile ads. Lead a squad of soldiers down a bridge across the ocean and shoot through hordes. Pump up gates to grow your squad, crack crates for better guns, overcharge Power Fields, then take down the boss and smash the bonus wall for coins.

**Play:** https://niklas-1999.github.io/that_one_shooter/

## Controls

| | |
|---|---|
| Move | Drag anywhere (touch or mouse), or **A / D**, or **← / →** |
| Shoot | Automatic |
| Pause | **Esc** / **P**, or the pause button |

## What's in a level

- **Gates** come in pairs. Shooting a gate raises its value, so a red gate can be turned blue. Each gate has a cap, shown as MAX.
- **Crates** give a weapon upgrade or more soldiers. Barrels explode.
- The **Power Field** charges from x1 to x3. Each whole multiplier upgrades the weapon. There are seven tiers, from Pistol up to Rail Cannon.
- **Enemies:** grunts, fast runners and armored brutes. Each one takes soldiers with it when it reaches the squad.
- The **Boss** guards the end of the level, and the **bonus wall** (x1.2 – x5) multiplies the level reward.
- Five biomes rotate every four levels.

## Progress & saving

Progress saves automatically in the browser's `localStorage`: coins, level, upgrades, settings and stats. Closing the tab and coming back later continues where you left off. Under **Settings** you can export a save code and import it on another device, or reset your progress.

## Running locally

There's no build step. Serve the folder with any static file server. ES modules don't load from `file://`, so you need a server:

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

## Hosting on GitHub Pages

In the repo, go to **Settings → Pages → Build and deployment**, choose **Deploy from a branch**, then pick `main` and `/ (root)`.

## Tech

Three.js r188 is vendored in `vendor/`. All sound effects and the music are synthesized at runtime with the Web Audio API. There are no audio files. See [DESIGN.md](DESIGN.md) for the genre research and technical notes.

## Credits

- [three.js](https://threejs.org) — MIT License (`vendor/three/LICENSE`)
- [Lilita One](https://fonts.google.com/specimen/Lilita+One) font — SIL Open Font License (`assets/fonts/`)
