# Upscale progress log

Working log for `docs/UPSCALE_PLAN.md`. Newest entries at the bottom. Branch: `plan/abyss-upscale`.

## Gates (every job)
1. `npx tsc --noEmit`
2. `node scripts/run-core-tests.mjs` (includes the 3,000-tick golden flow test)
3. `node scripts/evolve.mjs --smoke`
4. `npx vite build`
5. Renderer jobs: `node scripts/shot.mjs ...` screenshots + timing

## Standing rules learned so far
- Classic flow is pinned by `tests/golden/flow-classic.json`. Bit-exact changes only; prove with the A/B harness pattern (old commit exported via `git archive -o x.zip HEAD src`, compare full state).
- **New subsystems must not draw from the main sim random stream.** Food and vents share it, so any extra draw shifts vent behaviour and breaks the golden test. Give new systems (biology, environment fields, forcing) their own seeded streams derived from `randomSeed`.
- Golden runs have biology and forcing off: no cells, no spontaneous origin of life, no vent drift.
- PowerShell: pipe binary through files, not `|` (tar via pipe corrupts).
- The in-app browser pane is usually hidden, so requestAnimationFrame stalls. Use `scripts/shot.mjs` (headless Chrome) for visual and timing checks.

## Log
- 2026-11-17 Phase 0 done: WP-00 `b31e2b8` `419629f`, WP-01 `99469b5`, WP-02 `7172bdc`, WP-03 `eb86cd7`, WP-04 `2148881`, WP-05 `79a3071`.
- 2026-11-17 WP-13 done `74d482f`. Classic 11.8 -> 3.98 ms/tick, wallpaper 3.5 -> 23 fps at 1080p.
- 2026-11-17 WP-14 closed early (small exact wins, 22.2 -> 21.1 ms crowded); remaining target moved to WP-40/44.
- 2026-11-17 WP-10 done: src/world/classicGeometry.ts is the single source for vents, terrain, eddies, floor, chimneys; adds chimneyOutline, floorPolyline, generatePoreSites (own PRNG). sim + old renderer import it. A/B identical.
- 2026-11-17 WP-12 merged (d24bd19): file:// single-page wallpaper, IndexedDB persistence. Limitation: file:// can't see the lab's localhost storage; add a build-time 'bake latest save' option (WP-60).
- 2026-11-17 WP-40 genome core + WP-44 part 1 (spontaneous origins in pores, crowding soft cap 2500). Unseeded carnivory now arises by enzyme duplication + pathway switch within ~10k ticks. Note: graze enzyme loss is neutral until WP-42 wires diet to enzymes. Agent worktrees are cut from main - always tell agents to reset to plan/abyss-upscale first.
- 2026-11-17 WP-43 interactions: graded predation odds (size, level, wall gap), receptor/key-matched parasites (16-bit, tolerance 4), horizontal gene transfer (1/30000 per cell-tick), dead cells lyse into detritus particles. Pending: C-field deposits when WP-30 lands.
- 2026-11-17 WP-41 controller: 14-input/6-hidden recurrent/5-output tanh net in a 'controller' gene (de novo only; founders have none). Senses food gradient, light, threat, prey, energy, contact, depth, upward flow, memory; env-field slots 10-13 are zero until WP-30 merges. Drives thrust gate (cost scales too), steering, buoyancy, predator strike. State persists in saves.
- 2026-11-17 WP-48 part 1: milestone detector (src/abiogenesis/milestones.ts), saved in state.milestones, exposed in snapshot.milestones; eras via currentEra(); deep time 1 Myr per real minute. Captions DOM pending (after WP-11/WP-20 merge into src/wallpaper).
- 2026-11-17 WP-45 colonies: kin adhesion bonds daughters (cap 32), spring cohesion + shared velocity, energy sharing at kin>=0.6, bonds break when stretched or by chance; colony = sqrt(n) bigger target for predators; surface adhesion anchors cells to the floor (mat seed, controller can release).
- 2026-11-17 WP-30 merged: sim.envFields (T,R,O,C at flow-grid res; scatter advection x8 px/tick, open boundaries, rock masked; O only from top exchange, Archean-low). API: sample/gradient/deposit/uptake/light/total/meanIn/budgets/params. Saves exact float32. 0.43 ms/tick. Cells: crowded 24->18.3 ms after cell perf commit 6c2c42f.
- 2026-11-17 WP-42 metabolism (src/abiogenesis/bio/metabolism.ts): continuous diet (graze efficiency x (1-0.6*engulf), predators may also graze), chemolith R+O at redox interface, photo (light -> O + C), osmotroph (C), thermal optima per enzyme (only new chemistries), O toxicity above 0.15+detox (death cause 'oxygen'), grazing leaks C, lysis dissolves C. Controller env senses (R,O,C gradients + T) wired. Long runs wp42-seed{1,2,3}-80k started.
- 2026-11-17 WP-11 merged: sim runs in a Web Worker (Blob URL in the file:// build), packed SoA snapshot codec with extensions (registerSnapshotExtension in src/runtime/snapshotExtensions.ts), host interpolation. Main-thread sim cost 10-12 ms -> <0.5 ms per frame. Trade-off: reload restores the worker's last posted save (5-60 s old). Lab mode still in-process. TODO: env fields + biology (guild/enzymes) as codec extensions for WP-52/53.
- 2026-11-17 WP-20 merged: raw WebGL2 renderer (src/render-gl), default in wallpaper (renderer=canvas fallback). GPU ~2.5 ms at 1440p. Merged look: dark navy, ember vents, marine snow; weaknesses: cells all sink to floor early (string of pearls), floor is a featureless black mass, cells all teal (guild proxy). Codec bio/env extensions committed; renderer still reads the legacy snapshot - plumbing next.
- 2026-11-17 WP-46 endosymbiosis: on successful engulfment, chance endosymbiosisChance(4e-4) x (1+10*prey chemistry) x (0.2+novelty) to keep prey as symbiont (max 3); host gains prey's most novel pathway at 80%, inherited by both daughters; death cause 'symbiosis'. Long runs at 36k ticks: grazing 94-99%, chem/photo traces, O ~0.004 (Archean).
- 2026-11-17 WP-32 forcing (src/abiogenesis/env/forcing.ts, own PRNG): day/night (sim cycle 216k ticks starting at noon | clock | off) -> envFields.params.dayFactor; vent drift OU multiplier on effectiveActivity (vent.drift, codec v2 carries it); marine snow detritus with seasonal pulses; volcanic swell relaxes back; ambient T epoch drift. Golden runs with forcingEnabled:false.
- 2026-11-17 WP-31 habitat (src/abiogenesis/env/habitat.ts): pore refuges (flow x0.15 inside, predators > 1.2x pore radius can't reach), sediment decay -> C (+R when anoxic), mats/stromatolites per 8-px bin from surface-anchored cells (cell floor raised, cap 60 px, erosion). Codec 'habitat.*' (mats, pores, poreOccupancy). Golden: habitatEnabled false.
- 2026-11-17 WP-60 part 1: lively/LivelyInfo.json + LivelyProperties.json (glow, saturation, trails, speed, fps, daylight, calm zone, captions, readout, low power), src/wallpaper/lively.ts bridge (not yet wired into main), scripts/pack-lively.mjs (build, thumbnail, zip), build-wallpaper --seed-save bakes a starting world (persistence offers it when storage is empty). Size tradeoff: division threshold x (size/founder)^2 (divisionSizeExponent) after 80k runs showed a size ratchet to ~7.0 and population collapse.
- 2026-11-17 WP-55/56/48-UI merged: entity-vs-scene bloom split, low-power bloom path, moments layer (division ripple, predation flash, speciation bloom, origin spark, milestone swell, volcanic shake), captions (lower-left right of calm zone, ?captions=0) + readout (?readout=1), milestones codec extension. Known: vent glow quad has faint rectangular edge (structures falloff).
- 2026-11-17 WP-53/54 merged: guild-coloured lit cell bodies (no rings), symbiont dots, thrust-driven flagella, colony MST bridges, warm detritus, MAX-blended settled food, faint food clouds. Dev params debugGuilds/debugCells/debugProbe. TODO: bio.symbiontGuild codec section for symbiont tints in worker mode.
- 2026-11-17 WP-60 part 2: Lively bridge wired in src/wallpaper/main.ts (look via tokens.applyLook + LOOK_STATE cache bust, speed, fps cap live, daylight default 'clock' (?daylight=sim|off), captions/readout toggles rebuild overlay, Lively pause -> loop pause + save). URL look overrides ?glow=&saturation=&trails=&calmZone= for testing. Verified by screenshots.
