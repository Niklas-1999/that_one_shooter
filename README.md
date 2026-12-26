# That One Shooter

A 3D zombie-horde shooter for the browser, in the style of the shooters you see in mobile ads. Hold the line as a huge horde shambles at your barricade, dash into the side lanes to shoot supply crates that grow your squad and upgrade your guns, sprint through gate runs, and plow through the dead in an armored pickup truck.

**100 levels across 10 worlds**, from the Rust Yards to a moonbase. Every level starts from scratch: one soldier and a pistol. Everything else you earn inside the level.

**Play:** https://niklas-1999.github.io/that_one_shooter/

## Controls

| | |
|---|---|
| Move | Drag anywhere (touch or mouse), or **A / D**, or **← / →** |
| Shoot | Automatic |
| Pause | **Esc** / **P**, or the pause button |

## Game modes

Each world has 10 levels with a fixed rhythm: `Hold · Hold · Run · Hold · Drive · Hold · Run · Hold · Drive · Boss`.

- **Hold the Line.** Your squad stands behind a sandbag barricade and can only slide left and right. Your soldiers fire straight ahead, so where you stand is how you aim. The horde streams down the middle, drifting from side to side. Supply crates and number gates ride conveyors down the two side lanes. Shoot a crate open and its upgrade drops onto the conveyor, and you only get it if you're standing in that lane when it arrives. The same goes for gates. Upgrades include soldiers, better guns, fire rate, damage, barricade repairs, auto-turrets and airstrikes. Survive every wave, then kill the boss at the end. Stars depend on how much of the barricade is left.
- **Gate Run.** The classic forward runner. Shoot gates to raise their numbers and walk through the better one, crack weapon crates, overcharge the power field, beat the boss, then shoot through the bonus wall. Stars depend on the bonus multiplier.
- **Road Rage.** Drive an armored pickup up a zombie-choked highway. Plow through the horde, since every kill charges your nitro. Jump ramps over roadblocks; landing sends out a shockwave. Dodge wrecks and pick up repairs, nitro and turret upgrades. At the end of the road a boss blocks the finish line: hold it off with the turret, and when your nitro is full, ram it. Stars depend on how much truck is left.
- **Boss Siege.** Hold the Line with a giant boss in the last wave. When the boss falls, the whole horde falls with it.

Difficulty and length ramp up across the campaign. Level 1 takes about a minute. By world 10, Hold the Line levels run 10 waves and five to six minutes against hordes of thousands.

## Worlds

| # | World | Setting | Weather / feature |
|---|---|---|---|
| 1 | Rust Yards | Industrial zone: containers, cranes, smokestacks | Dust |
| 2 | Maple Heights | Suburbs: houses, hedges, picket fences | Falling leaves |
| 3 | Sunny Shores | Beach resort on a boardwalk, with the ocean beside you | Surf |
| 4 | Dustbowl | Desert highway: mesas, cacti, gas stations | Dust storms |
| 5 | Darkwood | Haunted pine forest and cabins | Fireflies |
| 6 | Neon Downtown | Skyscrapers, buses, traffic lights | Rain at night |
| 7 | St. Mercy | Hospital quarantine zone: tents, ambulances | Spores |
| 8 | Frostbite Base | Arctic outpost: radar domes, ice, snowmen | Snow |
| 9 | Hellfire Caldera | Volcanic wastes: lava cracks, basalt pillars | Embers |
| 10 | Moonbase Omega | Lunar colony: domes, solar panels, rovers | Low gravity, a planet in the sky |

Inside a world, every level gets its own time of day (day, dusk, night or overcast), lighting, sky tint and scenery layout.

## Progress & saving

Progress saves automatically in the browser's `localStorage`: unlocked levels, stars, best kills and combos per level, settings and lifetime stats. Under **Settings** you can export a save code and import it on another device, or reset your progress. Saves from the first version are migrated automatically.

## Running locally

There's no build step, but ES modules don't load from `file://`, so serve the folder with any static file server:

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

## Hosting on GitHub Pages

In the repo, go to **Settings → Pages → Build and deployment**, choose **Deploy from a branch**, then pick `main` and `/ (root)`.

## Code layout

| File | What it does |
|---|---|
| `js/game.js` | Engine shared by all modes: renderer, squad, firing and collisions, zombies, ragdolls, gore, combos, camera and level flow |
| `js/modes/defense.js` | Hold the Line and Boss Siege |
| `js/modes/run.js` | Gate Run |
| `js/modes/drive.js` | Road Rage |
| `js/modes/common.js` | The balancing power model shared by all modes |
| `js/regions.js` | The 10 worlds, the level schedule and time-of-day lighting |
| `js/world.js`, `js/props.js` | Sky, ground, road, weather and the instanced scenery for each world |
| `js/characters.js` | Smooth instanced soldiers and zombies, animated in the vertex shader |
| `js/objects.js`, `js/vehicle.js` | Gates, crates, barricade, ramps, obstacles, pickups and the truck |
| `js/map.js`, `js/ui.js` | World map, level cards, HUD and menus |
| `js/audio.js` | Synthesized sound effects and adaptive music |
| `js/save.js` | Versioned save system |

## Tech

Three.js r188 is vendored in `vendor/`. All sound effects and the music are synthesized at runtime with the Web Audio API, so there are no audio files. See [DESIGN.md](DESIGN.md) for the genre research, balancing model and technical notes.

## Credits

- [three.js](https://threejs.org) — MIT License (`vendor/three/LICENSE`)
- [Lilita One](https://fonts.google.com/specimen/Lilita+One) font — SIL Open Font License (`assets/fonts/`)
