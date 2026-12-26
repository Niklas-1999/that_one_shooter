# That One Shooter — Design Notes

## The genre

This is the "gate shooter" or "hallway shooter" made popular by mobile ads, which hybrid-casual studios then turned into real games. These are the patterns the research turned up:

| Pattern | How it shows up in the genre | How we use it |
|---|---|---|
| **Auto-fire, one-finger control** | The squad shoots on its own. The player only drags left and right. | Drag anywhere (touch or mouse), or use A/D and the arrow keys |
| **Number gates** | Gates come in pairs (blue for good, red for bad) and carry a stat. Shooting a gate *raises its value*, so a bad gate can be turned into a good one. | Gates for `+N soldiers`, `xN soldiers`, `DAMAGE %`, `FIRE RATE %` and `RANGE %`. Progress is driven by damage, so better guns fill gates faster. |
| **Weapon crates** | A crate with an HP number. Break it to get a better gun. If you don't break it, it rams the squad. | 7 weapon tiers, from Pistol up to Rail Cannon |
| **Multiplier fields** | A full-width field whose multiplier climbs as you shoot it. Big multipliers also upgrade your weapon. | The *Power Field* runs from x1.0 to x3.0, with each step costing more. Every whole multiplier grants another weapon tier. |
| **Hordes & bosses** | A crowd runs at the squad, and each enemy that touches it takes soldiers with it. A boss guards the end of the level. | Grunts, Runners, Brutes (which eat several soldiers), explosive barrels and a Boss |
| **Ending multiplier wall** | Blocks labeled `x1.2 … x5` with growing HP. How far you shoot through them sets the coin bonus. | A bonus wall after the boss |
| **Meta progression** | Coins buy permanent upgrades, so every run feeds the next. | Squad, Firepower, Fire Rate, Income and Armory upgrades, all saved in `localStorage` |
| **Juice** | Hit-flash, screen shake, gibs, chunky outlined numbers, and loud layered audio | Instanced flash shader, trauma-based shake, debris, bloom and synthesized audio |

Our research sources:
- Hybrid-casual structure (a simple core plus meta layers, sinks before sources): Unity glossary, GameAnalytics, PocketGamer.biz and Department of Play
- Gate-shooter mechanics (shooting gates raises their number, weapon gates, balance pitfalls): KORRIDOR coverage and open-source clones
- Game feel (hit-stop of about 60–120 ms, squared-trauma shake, flash plus particles plus sound together): the *Juice it or lose it* GDC talk, the Mega Cat juice guide
- Weapon sound design (transient, body, sub, mechanical and tail layers, plus a reverb tail): Splice, Krotos and other game-audio write-ups

## Technical overview

- **Three.js** is vendored in `vendor/`, so there's no build step. The game runs straight from GitHub Pages.
- **Characters** are merged low-poly geometry drawn as one `InstancedMesh` per faction. The run cycle (legs and arms), recoil, hit-flash and glowing eyes are all done in an injected vertex/fragment shader, so the whole crowd costs one draw call.
- **Rendering** uses ACES tone mapping, half-resolution bloom, PCF shadows that follow the squad (texel-snapped), and a PMREM environment map built from the procedural sky. The water and sky shaders include clouds. There are 5 biome palettes.
- **Quality presets** are Auto, Low, Medium and High. Auto lowers the resolution and effects when the FPS drops.
- **Audio** is all synthesized with Web Audio:
  - Sound effects are rendered once into buffers with an `OfflineAudioContext`, with several randomized variations each.
  - At playback they get pitch and pan jitter, a convolution reverb send, voice limiting and a master compressor.
  - The music is an adaptive procedural sequencer with three intensity levels: menu, run and boss.
- **Saving** uses `localStorage` with versioning, a backup slot, defaults merged in on load, export/import codes and a reset option.

## Balancing

Balance was tuned with a headless simulation: a greedy AI player that always picks the best gate and buys the cheapest upgrade, played through levels 1–50. The goals were:
- Gate values grow geometrically and every gate has a hard cap. That prevents the "897 soldiers on level 1" snowball the genre is known for.
- Enemy HP (`hpScale` in `js/config.js`) is fitted to the power curve from meta upgrades. Each level is beatable with the upgrades a player can afford by then, but holding back too long makes it hard.
- The bonus wall multiplies only the level reward, and failing a run still pays out part of the reward based on progress. Every run moves the player forward.
