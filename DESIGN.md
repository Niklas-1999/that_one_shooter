# That One Shooter: Design Notes

## The genre

The game builds on the horde shooter that mobile ads made famous: a tiny squad at the bottom of a portrait screen, a huge crowd of zombies coming down a lane, and number gates or crates off to the side. Hybrid-casual studios later turned these ads into real games. The patterns we found and how this game uses them:

| Pattern | In the genre | How we use it |
|---|---|---|
| **One-finger control, auto-fire** | The squad fires on its own. The player only slides left and right. | Drag anywhere (touch or mouse), or A/D and the arrow keys. |
| **Stand and hold** | The squad barely moves. The tension comes from the horde getting closer and closer. | *Hold the Line*: the squad stands behind a barricade. Zombies chew through the barricade, and then through soldiers. |
| **Shoot or upgrade** | Upgrades sit in side lanes. Shooting them means you stop shooting the horde for a moment. | Crates and gates ride conveyors down two side lanes. Soldiers fire straight ahead, so you have to stand in a lane to break a crate. Its upgrade then drops onto the conveyor, and you have to be in that lane again when it arrives. Every upgrade costs you time away from the horde. |
| **Number gates** | Gates come in pairs (good and bad). Shooting a gate raises its value, so a bad gate can be turned good. | `+N` / `xN` soldiers, `DMG %` and `RATE %` gates in Gate Run and Hold the Line. |
| **Weapon crates** | A crate shows its HP. Break it to get a better gun. | 7 weapon tiers, from Pistol up to Rail Cannon. Past the top tier, each crate gives +30% damage instead. |
| **Hordes and bosses** | Hundreds of bodies on screen. A giant shows up at the end. | Instanced crowds of up to 600 zombies on High quality and five zombie types. *Every* level ends in a boss fight, and every world ends with a giant in Boss Siege. |
| **Satisfying mowing** | Hit flash, knockback, ragdolls, gore, combo counters and loud audio. | Knockback impulses, ragdoll corpses that settle and sink, blood decals, exploders that chain, a combo counter and chime, hit-stop and trauma shake, layered impact sounds. No banners that cover the action. |
| **Variety between levels** | Ads keep changing the setting and the mode. | 10 themed worlds and 4 modes in a fixed rhythm (see below). |

What we left out on purpose: meta progression. Nothing carries from one level to the next. Every level starts with one soldier and a pistol, so each level is a complete arc from weak to powerful, which is the arc the ads sell.

Sources from the earlier research rounds:
- Hybrid-casual structure (a simple core loop with meta layers on top): write-ups by Unity, GameAnalytics, PocketGamer.biz and Department of Play.
- Gate-shooter mechanics (shooting gates raises their number, weapon gates, balance pitfalls): genre coverage and open-source clones.
- Game feel (hit-stop of about 60–120 ms, trauma-squared screen shake, flash, particles and sound landing together): the *Juice it or lose it* GDC talk and the Mega Cat juice guide.
- Weapon sound design (transient, body, sub, mechanical and tail layers plus a reverb send): Splice, Krotos and other game-audio articles.

## Modes

Every world has 10 levels in a fixed rhythm: `Hold · Hold · Run · Hold · Drive · Hold · Run · Hold · Drive · Boss`.

| Mode | File | Core loop | Stars |
|---|---|---|---|
| Hold the Line | `js/modes/defense.js` | Waves stream down the middle lane, and a boss closes the final wave. Items ride conveyors in alternating side lanes. You lose when the barricade breaks and the squad is eaten. | Barricade left (80% for 3★, 40% for 2★) |
| Gate Run | `js/modes/run.js` | Run forward through gates, crates, power fields, waves and brutes, then fight a boss, then shoot through the bonus wall. | Bonus multiplier reached (x3 for 3★, x2 for 2★) |
| Road Rage | `js/modes/drive.js` | Drive a truck: ram the horde, jump ramps over roadblocks, dodge wrecks, collect nitro, repairs and guns. Before the finish, a boss standoff: the turret fires, nitro fills, and a full tank rams the boss. | Truck HP left (70 for 3★, 35 for 2★) |
| Boss Siege | `js/modes/defense.js` | Hold the Line with a boss in the last wave. Killing the boss kills the whole horde. | As for Hold the Line |

`js/game.js` holds everything the modes share: crowds, bullets, collisions, gore, combo, camera and win/fail. Each mode plugs in through a small interface: `setup`, `update`, `moveEnemy`, `camera`, `progress`, `stars`, plus optional hooks such as `aim`, `gunPos`, `onEnemyKilled` and `extraTargets`.

## Worlds

| # | World | Setting | Weather |
|---|---|---|---|
| 1 | Rust Yards | Industrial zone | Dust |
| 2 | Maple Heights | Suburbs | Falling leaves |
| 3 | Sunny Shores | Beach resort | Clear |
| 4 | Dustbowl | Desert highway | Dust |
| 5 | Darkwood | Haunted forest | Fireflies |
| 6 | Neon Downtown | City center | Rain |
| 7 | St. Mercy | Hospital quarantine zone | Spores |
| 8 | Frostbite Base | Arctic outpost | Snow |
| 9 | Hellfire Caldera | Volcanic wastes | Embers |
| 10 | Moonbase Omega | Lunar colony | None |

Each world sets its sky, fog, ground and road, three layers of props, zombie outfits and music key in `js/regions.js`. Within a world, every level also picks its own time of day and layout seed.

## Balance: the power model

Since every level starts from zero, the difficulty can't be fitted to meta upgrades. Instead, `js/modes/common.js` simulates a *virtual player* (`Expect`). Each time the level offers an upgrade, the virtual player collects a share of it (40%, since crates must be broken and then caught) after a short delay. That gives an expected squad power `E` (soldiers × weapon DPS × damage × rate) at every moment of the level.

- **Hold the Line** sizes the horde flow and boss HP from `pEff`, a geometric blend of `E` and the real squad's power `A`:
  - When the player is ahead (`A ≥ E`), the weight on `A` grows from 0.72 to about 0.86 over the campaign. Strong squads face bigger hordes, but upgrades still pay off.
  - When the player is behind, the weight on `A` is 0.65, so the horde eases off toward the real squad. Missed upgrades hurt, but the level never spirals into a hopeless loss.
  - Crate and gate HP use `A` alone, because they have to be breakable in the few seconds the conveyor gives you.
  - Every level opens with a grace period: horde flow and barricade damage build up from about half strength over 30–60 s, and only walkers and runners come at first.
- **Gate Run** builds the whole level up front from `E`, and tags every event with the `E` it was sized for. When an event spawns, it is scaled by `(A/E)^0.4`, clamped to 0.5–1.3. A squad that is behind gets thinner waves rather than only softer zombies, because every zombie that reaches the squad costs a soldier.
- **Road Rage** scales density and damage with the level, and reacts to the player through nitro and pickups.
- **Squad cap:** the squad is capped at 260 soldiers. Each soldier past the cap becomes +1% damage. The virtual player follows the same rule, and squad crates are sized from the capped squad, so late levels can't run away.

Every level has a `ramp` from 0 to about 0.9 (`1 − e^(−(n−1)/40)`). The ramp drives:
- horde pressure;
- crate cost;
- the zombie mix (runners from level 3, exploders from 6, armored from 8, brutes from 4);
- level length: Hold the Line grows from 3 to 10 waves, Gate Run from 8 to 28 segments, and Road Rage from 520 to about 2700 m.

Lengths come out at about 1 minute for level 1 and 5–6 minutes for late Hold the Line levels.

### How it was tested

A headless Chromium steps the game at a fixed 60 Hz without rendering. A bot plays it:
- in Hold the Line, it guards the horde front and grabs lane items when things are calm;
- in Gate Run, it takes the better gate and crates when safe;
- in Road Rage, it scores lanes by zombies, ramps, pickups and obstacles.

The bot runs at two skill levels (reaction times of 0.25 s and 0.42 s) across all 100 levels. The tuning targets:
- early levels are easy ★3 wins;
- mid-campaign levels mix ★2 and ★3;
- late Hold the Line and boss levels give ★1–2 for a strong player and can be lost by a weak one;
- level 100 is the hardest level in the game.

## Technical overview

- **No build step.** Three.js is vendored in `vendor/` and loaded through an import map, so the game runs straight from GitHub Pages.
- **Characters** are smooth, rounded low-poly meshes drawn as one `InstancedMesh` per crowd. Walk and run cycles, the corpse pose, ragdoll tilt, recoil, hit flash and glowing eyes are all done in an injected shader, so a horde of hundreds costs one draw call.
- **Rendering** uses ACES tone mapping, UnrealBloom, PCF shadows, and a PMREM environment map built from the procedural sky. There are Low, Medium and High quality presets (Auto picks one), which change the horde size, number of corpses, particles and resolution.
- **Audio** is all synthesized with Web Audio:
  - Sound effects are rendered once into buffers with an `OfflineAudioContext`, in randomized variations.
  - At playback they get pitch and pan jitter, a reverb send, voice limits and a master compressor.
  - The procedural music changes key and tempo per world, has defense, boss and drive intensities, and ducks under big moments.
  - The truck engine is a seamless loop whose pitch follows speed.
- **Saving** uses `localStorage`: unlocked levels, stars, best stats and settings, with versioning, a backup slot, export/import codes and a reset option.
