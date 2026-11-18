# Abyss Upscale — Implementation Plan

**Owner:** project owner · **Drafted:** 2026-11-17 · **Branch:** `plan/abyss-upscale`
**Implementer:** Claude Opus 5.5 (lead) + optional swarm workers
**Status:** ready for implementation

---

## Status (2026-11-17): implemented

Every job below has landed on `plan/abyss-upscale`. Details, measurements and deviations are in `docs/PROGRESS.md`.

| Job | Status | Notes |
|---|---|---|
| WP-00..05 baseline | done | build fixed, seeded RNG, real-time clock, harnesses, golden flow test |
| WP-10 shared geometry | done | `src/world/classicGeometry.ts` |
| WP-11 sim worker + codec | done | extensions: `bio`, `env`, `habitat`, `events`, `milestones` |
| WP-12 lean wallpaper | done | single `file://` page, IndexedDB |
| WP-13 flow perf | done | 11.8 → 3.98 ms/tick, bit-exact |
| WP-14 cell perf | done | exact wins + cheaper cell physics (crowded 24 → 18 ms) |
| WP-20 WebGL2 renderer | done | GPU ~3 ms at 1440p with all layers |
| WP-30 env fields | done | T, R, O, C, light |
| WP-31 habitat | done | pores, sediment, mats |
| WP-32 forcing | done | day/night, vent drift, marine snow, volcanic recovery, epochs |
| WP-40 genome | done | |
| WP-41 controller | done | |
| WP-42 metabolism | done | |
| WP-43 interactions | done | |
| WP-44 population | done | spontaneous origins, crowding soft cap. Save compaction not done: saves ~1-2 MB, fine for IndexedDB |
| WP-45 colonies | done | |
| WP-46 endosymbiosis | done | |
| WP-47 toxins | not done | optional |
| WP-48 milestones + captions | done | |
| WP-50..56 render layers | done | |
| WP-60 Lively | done | `npm run pack:lively`, `--seed-save` |
| WP-70 tuning | first pass | size/division trade-off, predator specialisation, floating plankton, anaerobic chemolith oxidant. Stable over 60k ticks. Open: grazing is still 94-99% (niches don't separate), and carnivory creeps up. Next round needs multi-hour runs |
| WP-71 soak | partial | 30 min headless: 119 fps steady, p95 8.5 ms, heap 12 → 24.5 MB with growth. A true 72 h soak needs the real machine |
| WP-72 dead code | done | −4,650 lines |
| WP-73 lab on GL | not done | optional |

## 0. Read this first (for the implementing agent)

You are turning the "Living Wallpaper Lab" abiogenesis simulator into a desktop wallpaper that is (a) visually stunning and (b) a serious, emergent ecology/evolution simulation. Three tracks run mostly in parallel: **Engine**, **World & Biology**, **Renderer**. Read sections 1–4 before touching code. Every job in section 8 lists the files it owns, its dependencies and its acceptance checks.

**Hard invariants — never violate these:**

1. **Classic flow physics is frozen.** The owner considers the original `classic` environment's flow behaviour the best part of the project. Do not change the flow-field computation, `DEFAULT_VENTS`, `DEFAULT_EMITTER_SPECS`, `DEFAULT_BOTTOM_SEEP_SPECS`, `DEFAULT_HABITAT_ZONES`, `TERRAIN_FEATURES`, or the flow/vent/food values in `DEFAULT_SETTINGS` (`src/abiogenesis/sim.ts`). A golden test (job WP-05) pins this. New physics is layered *on top* (new fields, new forces from the cell's own controller), never by editing flow.
2. **Art is drawn from sim geometry, never the reverse.** No painted background images. Every visible structure (floor, chimneys, pores, mats) comes from the one shared geometry module (WP-10), so visuals and physics can never drift apart. This is why the image-map variants failed.
3. **No scripted evolutionary outcomes.** The sim defines chemistry, physics, costs and inheritance only. Predators, colonies, phototrophs, the oxygen crisis and symbiosis must emerge or not happen. You may *detect* and *narrate* milestones; you may not *cause* them. (Seed buttons in lab mode are fine; they are the owner's hand, not the sim's.)
4. **Deterministic given a seed.** All randomness goes through the seeded PRNG passed as an argument. No `Math.random` in sim code. (Today `sim.ts:5475` swaps the global `Math.random`; WP-01 removes that.)
5. **Wallpaper first.** The lab UI keeps working on the old Canvas2D renderer until the new renderer is good enough to replace it. Don't break lab mode, but don't invest in it.

---

## 1. Locked decisions

| Topic | Decision |
|---|---|
| Base environment | `classic` (procedural, sim-geometry-driven). The image-map variants (`cavernVentMap`, `strataVentMap`, …) are retired from the wallpaper. |
| Visual direction | "Toned-down bioluminescent abyss". The owner's numeric targets are in section 5. |
| Physics | Classic flow frozen (invariant 1). Biology and environment chemistry are rebuilt on top of it. |
| Biology realism | Realistic rules with stylised visuals. The only "game" layer is documentary-style milestone captions. |
| Renderer tech | Raw WebGL2 with a thin internal helper. No PixiJS: the frame graph is mostly full-screen passes plus instanced quads, and we need tight control of feedback/trail buffers. Canvas2D fallback = the old renderer. |
| Sim threading | Sim runs in a Web Worker, stepped by real time through the existing `fixedStepClock.ts`. Snapshots cross as packed typed arrays. |
| Wallpaper host | Lively Wallpaper. A self-contained `dist/` that Lively opens directly (no server needed), plus `LivelyProperties.json` for in-Lively settings. |
| **Assumed** hardware | 2560×1440 @ 60 Hz desktop, plus a low-power profile for laptops/battery. *Owner to confirm; budgets in section 7 scale from this.* |
| **Assumed** save migration | Existing worlds migrate best-effort (legacy traits → genes). Always back up the save file first. |
| **Assumed** execution | Swarm in two waves (section 9), single Opus session for the three "design-heavy" jobs (WP-20, WP-40, WP-70). |

---

## 2. Where the code is today (facts, verified 2026-11-17)

- **Stack:** Vite 6, TypeScript 5.8 strict, Canvas2D. No runtime dependencies.
- **Build is broken.** `npx tsc --noEmit` reports 23 errors in `src/abiogenesis/sim.ts`, so `npm run build` fails. `sim.ts` was upgraded (seeded RNG, `runtime` state, `preyConsumedTotal`), but the matching type additions only exist in `src/abiogenesis/state-SPITsmith.ts`, not in `state.ts`. Dev mode runs because Vite strips types without checking them.
- **Tests:** `node scripts/run-core-tests.mjs` (esbuild bundles `tests/core-tests.ts`). 5 tests pass. Then a save round-trip `deepStrictEqual` test fails and the suite aborts.
- **`-SPITsmith` files** are a parallel partial fork (`main`, `renderer`, `ui`, `save`, `state`, `taxonomy`, `features`, `cloud-runner`, …). They are inside `src/`, so `tsc` checks them and they add their own errors.
- **Classic is locked out of wallpaper mode.** `main.ts:37` sets the wallpaper default to `cavernVentMap`. `main.ts:1395` swaps `classic` for that map when you click "Launch Wallpaper Mode".
- **Speed depends on monitor refresh rate.** `main.ts:1647` `runRefactoredSimulationSteps()` adds `simulationSpeedMultiplier` once per requestAnimationFrame frame, so 144 Hz runs the sim 2.4× faster than 60 Hz. `fixedStepClock.ts` exists and has a passing test for refresh-rate independence, but nothing uses it.
- **The owner's save has `simulationSpeedMultiplier: 0.5`.** Everything else matches `DEFAULT_SETTINGS`.
- **Classic geometry is duplicated.**
  - Floor shape: `sim.ts:4759 substrateSurfaceY()` and `renderer.ts:8067 computeSubstrateSurfaceY()`.
  - Vents: `sim.ts:177 DEFAULT_VENTS` (x, baseY, height, radius, lean, openings, …).
  - Terrain features: `sim.ts:188 TERRAIN_FEATURES`.
- **Snapshot contract** (`state.ts:512 AbiogenesisRenderSnapshot`):
  - vents, foodEmitters, bottomSeeps, foodParticles, foodClouds, deposits, protocells, upgradeParticles, habitatZones, chemicalHaze, flowField, stats, settings, species, historyEvents.
  - Protocells carry a 16-point `membrane`, `morphology`, `colorGenome`, `features` (movement/flagella, carnivorous, cellWall, lyticBreach), `parasiteLevel`, `lineageId`, `speciesId`.
  - `getRenderSnapshot()` (`sim.ts:570`) returns live references.
- **Sim tick order** (`sim.ts:546–568`):
  1. vents
  2. flow field (refreshed every 3 ticks)
  3. food spawn
  4. food clouds
  5. food physics
  6. clouds
  7. chemical haze
  8. spatial-grid rebuild
  9. upgrades
  10. protocells
  11. species stats
- **Current biology:**
  - No real genome.
  - Size and membrane mutate on every birth (not gated by mutation rate).
  - Features are added by rare "jumps" (0.8% of births), weighted toward movement.
  - Movement can never be lost (`features.ts:205–213, 414`).
  - Flagella fire in fixed directions with no sensing.
  - Predation is contact-only, and `predationSuccessChance` only returns 0 or 1 (`features.ts:280`).
  - Carnivory effectively appears only when seeded from the lab.
  - Dead cells return nothing to the environment.
  - Nothing re-seeds an extinct tank.
  - Deposits never decay.
  - A volcanic event permanently raises `oceanSwell` (`sim.ts:2341`).
  - Bookkeeping bug: the save shows 6,042 births and only 229 deaths with about 300 alive, so some removals (probably off-screen drift) aren't counted.
- **Performance hot spots:**
  - Per tick:
    - `withSeededRandom` allocates per call and swaps global `Math.random` (`sim.ts:5445–5482`).
    - `sampleHabitatZones` and `estimateVentLift` loop over every zone/vent for every particle.
    - The flow update makes about 8,400 objects every 3 ticks.
    - `ensureEnergyFields` and `ensureTaxonomyState` run on every cell every tick.
  - Per frame:
    - The renderer builds several gradients and colour strings per cell.
    - The renderer mutates sim state (`ensureProtocellShape`, `renderer.ts:4046`).
- **Autosave** deep-clones the world via JSON and writes about 4 `localStorage` keys every 15 s. It will hit the storage quota as the species list grows.
- **Dead weight:**
  - `renderer.ts` lines ~1331–4120 are a dead copy of the old sim.
  - `src/simulation.ts` is a legacy sim that is instantiated but never ticks.
  - `public/backgrounds/` is 219 MB of candidate images, all copied into `dist/`.
  - A 54 MB `cloudflared.exe`, Chrome profile folders and ~30 logs sit in the repo root.
- **Git:** one commit ("Initial commit", 2026-05-25) plus about 4,000 uncommitted lines in the working tree. Back these up before any change (WP-00).

---

## 3. Target architecture

```
src/
  world/
    classicGeometry.ts      # WP-10: single source of truth — floor, vents, chimney profiles, pores, surfaces
  abiogenesis/              # existing sim (flow physics frozen)
    sim.ts                  # orchestrates; imports geometry, env, bio
    env/
      fields.ts             # WP-30: chemistry grids (T, R, O, C) + light model, advected by existing flow
      habitat.ts            # WP-31: pores, attachment surfaces, sediment, mats/stromatolites
      forcing.ts            # WP-32: day/night, vent activity drift, marine snow, epochs
    bio/
      genome.ts             # WP-40: genome, mutation operators, expression → phenotype
      controller.ts         # WP-41: sense → act network
      metabolism.ts         # WP-42: enzymes, resource uptake, excretion, O2 toxicity
      interactions.ts       # WP-43: predation, parasites/receptors, HGT, lysis
      population.ts         # WP-44: abiogenesis trickle, carrying capacity, pruning
      transitions.ts        # WP-45/46: colonies, endosymbiosis (phase B)
    milestones.ts           # WP-48: detect emergent firsts, eras
  runtime/
    rng.ts                  # WP-01: non-allocating seeded PRNG passed explicitly
    simWorker.ts            # WP-11: worker entry, fixed-step clock
    simHost.ts              # WP-11: main-thread proxy
    snapshotCodec.ts        # WP-11: packed SoA typed-array snapshot
    persistence.ts          # WP-12: IndexedDB single rotating slot + export
  render-gl/
    gl.ts                   # WP-20: tiny WebGL2 helper (programs, buffers, FBO ping-pong)
    frameGraph.ts           # WP-20: pass ordering, render targets, resize/DPR
    tokens.ts               # WP-20: visual tokens (section 5) — every look knob lives here
    layers/
      background.ts         # WP-50
      structures.ts         # WP-51 (floor, chimneys, pores, sediment, mats)
      chemistry.ts          # WP-52 (field haze, plume dye advection, heat shimmer)
      particles.ts          # WP-54 (food, detritus, marine snow)
      cells.ts              # WP-53
      post.ts               # WP-55 (trails, bloom, grade, vignette)
      moments.ts            # WP-56
  wallpaper/
    main.ts                 # WP-12: lean entry — no LabUI, cloud, live-control
    captions.ts             # WP-48 (DOM overlay)
    lively.ts               # WP-60: Lively property + playback hooks
wallpaper.html              # WP-12
scripts/
  evolve.mjs                # WP-03: headless fast-forward + metrics
  shot.mjs                  # WP-04: headless Chrome screenshots + frame timing
tests/
  core-tests.ts             # existing; add new suites alongside
```

**Data flow.** The worker steps the sim at real-time speed and posts a packed snapshot at the render rate (≤ 30 Hz). `simHost` keeps the last two snapshots. The renderer interpolates positions between them, so motion stays smooth at 60 fps even with a 30 Hz sim.

**Snapshot additions** (WP-11 owns the codec; feature jobs add fields through it):
- env field textures (T, R, O, C as quantized `Uint8Array` grids)
- per-cell phenotype render data (metabolic guild weights, symbiont count, adhesion group, controller "thrust" for the flagella beat)
- habitat state (mat heightmap, pore occupancy)
- event stream (births, deaths with cause, predations, speciations, milestones) for the moments layer.

---

## 4. World & biology design

### 4.1 The environment *is* the ecology — "a Winogradsky column inside a black smoker"

Complex ecology in a small space comes from **steep, overlapping gradients plus physical structure**. A real Winogradsky column is a jar of mud that self-organises into coloured bands of different microbes. We get the same effect on one screen by overlapping two vertical chemistries:

- **reductants welling up** from the vents
- **oxidants and light coming down** from above.

Where they meet is the most productive band, and it is a different place for every metabolism. The chemistry fields are also the main source of visual richness (section 5), so the look and the ecology are the same thing.

**Fields** (grids at the flow-field resolution, classic = 120×70; semi-Lagrangian advection by the *existing* flow field plus diffusion; all values normalised 0–1):

| Field | Sources | Sinks | Ecological role | Visual |
|---|---|---|---|---|
| **T** temperature | vent mouths (scaled by `vent.activity`), seeps | relaxes to ambient | thermal niches; enzyme optimum genes | heat shimmer (refraction) near mouths; ember tint |
| **R** reductant (H₂S/H₂/CH₄ bundle) | vents, seeps, anoxic sediment | chemolithotroph uptake; abiotic oxidation by O | energy donor | faint sulfur-amber haze rising in plumes |
| **O** oxidant (O₂/sulfate proxy) | top boundary (ocean mixing, small at start: "Archean"), phototroph byproduct | chemolithotroph and aerobic uptake; reaction with R | electron acceptor; **toxic** without a detox gene | cool blue wash from above, strengthening over deep time |
| **C** dissolved organic carbon | excretion, cell lysis, sediment decay | heterotroph uptake; slow decay | food for heterotrophs, the base of cross-feeding | faint green murk where life is dense |
| **L** light | top boundary, `exp(-k·depth)`, day/night cycle | self-shading by local cell density (cheap: column density from the spatial grid) | phototrophy niche at the top | the faint god rays, modulated by the real light field |

Existing food particles become **detritus/particulate food** (marine-snow-like plus vent-spewed organics). Floor `depositCells` become **organic sediment**: it decays into C, and anoxic sediment releases R. Nothing is deleted from the existing food system; it is re-labelled and wired into the cycle.

**Structure** (all derived from `classicGeometry.ts`):

- **Chimney micropores.** Real vent chimneys are porous mineral sponges, and the leading origin-of-life hypothesis (alkaline vents) places early life inside them. Each chimney gets N pore sites along its walls, generated deterministically from the geometry and seed.
  - A cell in a pore is shielded from flow and from predators bigger than the pore.
  - It sees the gradients more slowly (diffusion only).
  - Pores are *refugia*, and refugia keep diversity alive.
- **Attachment surfaces.** The floor polyline and chimney walls. Cells with an expressed adhesion gene can stick.
- **Mats → stromatolites.** Attached cells form a biofilm grid along surfaces. Mats trap sediment and accrete a persistent heightmap. Over days and weeks, life visibly builds rock, which is real niche construction.
  - The heightmap affects collision with the floor.
  - Flow is frozen (invariant 1), so it does not touch the flow field.
- **Lee and plume zones** already emerge from the frozen flow: high-shear plumes, calmer pockets behind chimneys, the stagnant central basin. Fields plus flow give the mosaic for free.

**Temporal forcing** (`forcing.ts`):
- **Day/night light cycle.** Optionally synced to the local clock. A wallpaper that dims at night looks great.
- **Vent activity drift.** Each vent's long-term activity wanders over deep time; vents can go nearly dormant and revive. Positions never move (invariant 1).
- **Marine snow pulses.** Detritus falls from the top in seasonal pulses.
- **Volcanic events** stay as they are, but `oceanSwell` must relax back afterwards (fixes the permanent ratchet).
- **Epoch scheduler.** Very slow drifts in the top-boundary O supply and in ambient T across "eras" (hours to days of wall time).

### 4.2 Genome → phenotype (WP-40)

A genome is an ordered list of genes. **Gene types:**

| Gene | Expresses as | Cost |
|---|---|---|
| structural | baseSize, buoyancy, membrane harmonics (replaces the per-birth membrane random walk), wall thickness | volume and surface terms |
| enzyme(kind, efficiency, tempOptimum) | uptake rate for one resource pathway | maintenance ∝ efficiency² |
| motility | flagella count, force, placement | per-flagellum upkeep plus per-impulse energy |
| controller weights | weights for the sense → act network (WP-41) | small per-weight upkeep (cost of "brains") |
| receptor (16-bit) | surface identity: parasite matching, kin recognition, adhesion compatibility | none |
| adhesion | stickiness to surfaces and/or kin | small |
| detox | O tolerance | upkeep |
| secretion(kind) | excrete C, or a toxin (later phase) | proportional to rate |
| mutationRate | per-locus mutation probability (evolvable, bounded) | error catastrophe above a threshold |

**Mutation operators** (rates are per division, scaled by the cell's own mutationRate gene):
- point mutation (Gaussian on numeric values, bit flip on receptors)
- **gene duplication**: a copy that can then diverge; the main source of novelty
- deletion
- regulatory toggle (a gene silenced or expressed)

**Horizontal gene transfer** happens on contact at a low rate (WP-43).

**Allometric costs:**
- maintenance ∝ volume^0.75
- uptake ∝ surface area × enzyme efficiency
- drag and buoyancy come from the existing morphology (`computeMorphology`, `sim.ts:4648`), so the frozen physics still governs movement.

**Division** happens when energy ≥ the threshold set by size plus the controller's divide output. Daughters split energy (not a fixed 50). Membrane shape comes from structural genes, not a fresh random walk.

**Legacy migration:** existing protocells map to genomes:
- size → structural
- flagella → motility genes
- carnivorous → enzyme(engulf)
- wall/breach → structural/enzyme
- parasite fields → receptor-matched parasite state

**Removed:** the "feature jump" system and its weights (`features.ts`). Gaining or losing movement becomes ordinary gene duplication and deletion, so movement *can* be lost.

### 4.3 Controller (WP-41)

A fixed-topology tiny recurrent network: about 10 inputs → 6 hidden (tanh, one recurrent self-weight each) → 5 outputs. It is evaluated every 4 ticks per cell, from a flat `Float32Array` of weights with no allocation.

- **Inputs:**
  - local R, O, C, T, L
  - their gradient along the body axis (front − back)
  - own energy fraction
  - nearest-neighbour bigger/smaller density (spatial grid)
  - contact flag
  - a 1-step memory
- **Outputs:**
  - thrust (gates existing flagella impulses)
  - turn
  - divide bias
  - adhere on/off
  - engulf on/off

Chemotaxis, fleeing, hunting and settling all become things that can evolve. Initial founders have near-zero weights: they drift as they do now and must evolve sensing.

### 4.4 Metabolism (WP-42)

Energy pathways are **enzyme genes that every lineage could in principle evolve**. All kinds exist in the gene "vocabulary" from the start, but founders carry only weak versions. No pathway is unlocked by script.

| Guild | Reaction (abstracted) | Inputs | Byproducts |
|---|---|---|---|
| Chemolithotroph | R + O → energy | needs **both**, so lives at the redox interface | small C |
| Heterotroph | C (or detritus/prey) → energy | C, particles | R (anaerobic) or nothing (aerobic, needs O) |
| Phototroph | L → energy | light | **O**, C |
| Engulfer (predation) | prey biomass → energy | contact plus size ratio | C (sloppy feeding) |

- **Oxygen toxicity:** O above a threshold damages cells without detox, with cost ∝ (O − tolerance).
- **The oxygen-crisis story:** if phototrophs evolve and spread, they raise O. Old anaerobes crash while detox-plus-aerobic lineages radiate. This is a real Great-Oxidation-Event analogue, and it is *not scripted*.
- **Temperature:** enzyme efficiency is multiplied by a Gaussian of (T − tempOptimum), which gives thermal niches around the vents.

### 4.5 Interactions (WP-43)

- **Predation:**
  - Engulf succeeds if the engulf output is on, predator size ≥ 1.4× prey size (tunable), and the wall check passes.
  - Success probability is continuous (fixes the 0/1 bug).
  - Pursuit emerges from the controller.
  - Prey biomass transfers at about 30% efficiency; the rest goes to the C field (a real trophic-efficiency order of magnitude).
- **Parasites:**
  - A parasitic lineage infects hosts whose receptor matches its own within a Hamming distance.
  - Host fitness drops; parasites spread on contact.
  - Common hosts get hit hardest, so negative frequency-dependent selection maintains diversity (Red Queen).
- **HGT:** on contact, a small probability of copying one gene from a neighbour.
- **Death:** cells lyse into C plus a detritus particle. Every death is counted with a cause (`starved | eaten | lysed | toxic | offscreen | old`); this fixes the births/deaths bookkeeping.

### 4.6 Population robustness (WP-44)

- **Abiogenesis trickle (on-theme, not a cheat).** Protocells form spontaneously in vent pores at a tiny rate, independent of population, with a minimal random genome. When life is booming they are outcompeted and invisible; if the tank goes extinct, life re-originates. That is scientifically framed and keeps the wallpaper alive forever.
- **Carrying capacity** comes from resource flux only. There is no hard cap except a performance safety ceiling (`maxCells`, default 2,500) that raises upkeep smoothly near the ceiling rather than culling.
- **Species pruning.** Extinct species older than N ticks collapse into a compact phylogeny record; relationship maps are capped.
- **Saves:**
  - compact binary-ish JSON
  - quantized fields
  - no flow field (it is recomputed)
  - target under 2 MB.

### 4.7 Phase-B transitions (WP-45, WP-46)

- **Multicellularity.** If adhesion-to-kin is on, daughters stay attached and form a colony (a cluster with shared spring physics).
  - Colonies sink faster (existing buoyancy physics) and resist engulfment (size); this is the snowflake-yeast pressure.
  - Optional energy sharing within a colony lets division of labour evolve (e.g., some members stop dividing). Detect it; don't force it.
- **Endosymbiosis.** When an engulfer eats a prey cell, with a tiny probability the prey survives as an internal symbiont (the probability rises if the prey has detox or phototroph genes and the predator has low digestion efficiency). The host gains a fraction of the symbiont's metabolism permanently, and the symbiont is inherited at division. A once-in-weeks event, rendered with visible organelles.

### 4.8 Milestones, eras and captions (WP-48)

These are detected from phenotypes and population thresholds, never caused:
- first obligate engulfer
- first sustained predator–prey cycle (cross-correlation in population series)
- first phototroph guild above 5%
- O-field mean crossing thresholds (the "oxygen crisis" announcement)
- first colony of ≥ 8 cells
- first endosymbiont
- first mat or stromatolite above a height
- mass-extinction events (≥ 50% drop over a window)
- speciation bursts

**Captions:**
- DOM overlay with a documentary tone, lower-left, fading in and out.
- Example: "First predators · lineage 4,412 · 3.21 Ga".
- Logged to the history.

**Eras:** the deep-time clock gets era names from the milestones actually reached in this world.

---

## 5. Visual design spec — "toned-down bioluminescent abyss"

The owner tuned a 2D sketch to these values. They are the target; implement them as named tokens in `src/render-gl/tokens.ts`, mapped to the derived values below (sketch canvas was 1360×766; scale sizes by world width).

| Owner knob | Value | Derived target |
|---|---|---|
| Glow | **38** | cell halo radius = r × 2.36, additive halo peak alpha ≈ 0.084; membrane stroke alpha ≈ 0.66; bloom intensity ≈ 0.38 on the 0–1 token scale |
| Colour saturation | **100** | full palette with a 1.4× saturation boost around the luminance mean (sketch formula `m + (c − m)·s·1.4`) |
| Trails | **83** | entity trail buffer keeps ~68% per 1/60 s (sketch faded with background alpha `1 − 0.83·0.82 ≈ 0.32` per frame). Make it frame-rate independent: `retain = 0.68^(dt·60)`. Trails apply to entities (cells, particles) only, never to background or structures. |
| Cell size | **50%** | render cells at their **true sim size** (do not enlarge). Small cells are deliberate: more room for ecology in a small space. Fine detail comes from shader quality and DPR, not size. |
| Water depth tint | **26** | top ≈ `#0a1722`, 60% depth ≈ `#030c14`, bottom `#020509`; god-ray alpha ≈ 0.007 (barely there; L-field modulated) |
| Vent warmth | **36** | ember glow `rgb(230,140,80)`, radius ≈ 5% of world width, alpha ≈ 0.17 pulsing ±20% with `vent.activity`; chimney rim light alpha ≈ 0.125 |

**Colour language:** cell hue comes from **metabolic guild** so ecology reads at a glance. Lineage varies lightness and hue within ±15°.

| Guild | Colour |
|---|---|
| chemolithotroph | amber/gold |
| phototroph | green |
| heterotroph | cyan/teal |
| engulfer | magenta/red |
| mixotroph | blended weights |

Symbionts show as tinted organelles. Food and detritus are dim teal-green motes (alpha ≈ 0.19). Marine snow is cool grey-blue at two depths.

**Mood rules:**
- **Dark, quiet and alive.** Brightness comes only from life, vents and chemistry.
- **No UI chrome** except the optional corner readout and captions.
- **Calm zone.** The left 18% of the screen (desktop icons) gets −30% particle density and −20% bloom. This is a tunable token.

**Layer order (frame graph):**
1. background water gradient and god rays (L-field)
2. far parallax chimney silhouettes (procedural from seed, two depths, slight drift)
3. chemistry haze (T/R/O/C textures) and plume dye advection (flow-field texture)
4. marine snow (far layer)
5. structures: floor, sediment, mats/stromatolites, chimneys with ember mouths, pores, heat-shimmer refraction pass on the region above vents
6. particles (food, detritus)
7. cells (instanced SDF quads)
8. marine snow (near layer)
9. entity trail feedback composite
10. bloom (quarter-res, 2-pass)
11. colour grade and vignette
12. DOM HUD/captions

**Cell rendering** (instanced quad, fragment SDF):
- **Membrane:** the 16-point membrane uploaded per instance as 16 radii; the shader interpolates angularly (periodic Catmull-Rom).
- **Fill and rim:** translucent fill at 35% luminance, rim at the token alpha.
- **Interior:**
  - nucleus at 0.26 r
  - 3 organelle dots orbiting slowly
  - symbionts as larger tinted dots.
- **Flagella:** drawn as short instanced line strips; beat amplitude driven by controller thrust and `impulseFlash`.
- **Trait markers:**
  - walls: double rim
  - engulfers: spiky rim modulation
  - parasites: dark specks
  - colonies: soft membrane bridges between attached members.
- **LOD:** below 3 px radius, skip the interior and use a halo and rim only.

**Moments** (WP-56, all subtle, all read from the event stream):
- division ripple ring
- predation: flash plus a burst of C motes
- speciation: brief bloom pulse on the founder
- milestone: slow global light swell
- volcanic event: low-frequency screen shake ≤ 3 px plus a chemistry surge
- optional camera drift (default **off**; token)

---

## 6. Verification strategy

1. **Golden flow test (WP-05).** Fixed seed and classic environment; step 3,000 ticks with biology disabled; hash the flow field and vent states; compare to a stored hash. Any change to flow physics fails CI.
2. **Headless evolution harness (WP-03).**
   - Command: `node scripts/evolve.mjs --seed S --ticks N --out runs/<name>`.
   - Runs the sim in Node with no rendering at maximum speed.
   - Every K ticks it writes a JSONL of:
     - population
     - guild fractions
     - species count and turnover
     - mean and variance of each gene class
     - genome length distribution
     - births and deaths by cause
     - mean O, R and C
     - milestone hits.
   - Writes a save at the end.
   - Biology jobs must attach harness results to their PR/READY note.
3. **Emergence gates** (loose at first, calibrated in WP-70; run over 5 seeds):
   - **Persistence:** no permanent extinction over 2M ticks, thanks to the trickle.
   - **Coexistence:** at least 3 guilds at ≥ 5% for ≥ 50% of the run, after warm-up.
   - **Adaptation:**
     - the mean chemotaxis input weight on R or C becomes nonzero and correlates with feeding success
     - movement is gained *and* lost in some lineages.
   - **Arms race:** in seeds where engulfers arise, predator–prey populations cross-correlate at a lag (oscillation present).
   - **No scripting:** grep-able rule. No code path sets a gene or phenotype except expression, mutation, HGT, symbiosis or the founder generator.
4. **Visual checks (WP-04).**
   - Command: `node scripts/shot.mjs --url <wallpaper url> --sizes 1920x1080,2560x1440 --at 5s,30s`.
   - Uses Chrome `--headless=new --screenshot` with no npm dependency, and stores PNGs in `runs/shots/`.
   - Every renderer job attaches before/after screenshots.
   - A frame-timing mode reports p50/p95 frame time over 20 s using CDP or in-page `performance` marks.
5. **Soak (WP-71).** 72 hours in Lively:
   - heap stable within ±10%
   - no frame-time drift
   - saves under 2 MB
   - restarts restore state.

---

## 7. Performance budgets (2560×1440 @ 60 Hz; low-power profile in parentheses)

| Budget | Target |
|---|---|
| GPU frame | ≤ 4 ms (≤ 8 ms at DPR 1, 30 fps) |
| Main-thread CPU per frame | ≤ 2 ms (snapshot decode, interpolation, uniform upload) |
| Worker sim tick @ 2,000 cells | ≤ 3 ms average; env fields ≤ 1 ms; controller ≤ 0.6 ms (every 4th tick) |
| Sim rate | 60 ticks/s at speed 1× (owner-adjustable 0.25–4×); matches how the original felt on a 60 Hz display |
| Allocation | zero per-tick allocations in hot loops (typed arrays, pooled entities) |
| Memory | steady-state heap ≤ 150 MB; no growth over 72 h |
| Background throttling | when Lively reports pause or the page is hidden: stop rendering; the sim either pauses (default) or keeps going at a low tick rate (token) |

---

## 8. Jobs

**Format:**
- **Size:** S/M/L.
- **Model:** `opus` = design-heavy (needs the lead); `sonnet` = well-specified.
- **After:** dependencies, machine-readable.
- **Files:** what the job owns. Jobs in the same wave own disjoint files.
- Every job ends green on: `npx tsc --noEmit`, `node scripts/run-core-tests.mjs`, `npx vite build`. Once WP-03 lands, also `node scripts/evolve.mjs --smoke`.

### Phase 0 — Baseline (sequential, small)

**WP-00 Checkpoint and hygiene** · S · sonnet · After: none
- **Files:** `.gitignore`, repo root, `archive/`.
- **Steps:**
  1. Back up `%LOCALAPPDATA%\AbiogenesisWallpaper\saves\` to `archive/saves-backup-<date>/`, which is gitignored.
  2. Commit the current working tree as-is: "Checkpoint before abyss upscale".
  3. Move the `*-SPITsmith*` files to `archive/spitsmith/`, outside `src`, so `tsc` ignores them. Move everything else, and **delete nothing**.
  4. Move the unused `public/backgrounds/**` candidates to `archive/backgrounds/` (outside `public`).
  5. Gitignore `cloudflared.exe`, `*.log`, `.codex-*`, `.phone-preview`, `archive/saves-*`, `runs/`.
- **Accept:** `dist/` drops from about 139 MB to a few MB. The archive is intact.

**WP-01 Fix the build and RNG** · M · sonnet · After: WP-00
- **Files:** `src/abiogenesis/state.ts`, `src/abiogenesis/sim.ts` (RNG plumbing only), `src/runtime/rng.ts`, `tests/core-tests.ts` (the failing case).
- **Steps:**
  1. Port the missing type fields from `archive/spitsmith/state-SPITsmith.ts` (`randomSeed`, `randomState`, `runtime: AbiogenesisRuntimeState`, `preyConsumedTotal`, `eatenByTotal`, `compacted`).
  2. Replace `withSeededRandom` and the global `Math.random` swap with an explicit non-allocating PRNG object (mulberry32 or sfc32) threaded through call sites.
  3. Fix the failing save round-trip test.
- **Done (2026-11-17, `99469b5`).** As built, the RNG is a module-scoped seeded source (`src/runtime/rng.ts`, `random()` / `withRandomSource()`), not an argument threaded through 88 call sites. Same seeded sequence, no global mutation, no per-call allocation. New sim code should still prefer passing `rng` explicitly. The newer `taxonomy.ts` from the SPITsmith fork was adopted because the tests and `sim.ts` already depended on it.
- **Accept:** `tsc` has 0 errors, all core tests pass, `npm run build` succeeds, and the same seed gives an identical state after 1,000 ticks (new test).

**WP-02 Classic wallpaper and real-time stepping** · S · sonnet · After: WP-00
- **Files:** `src/main.ts`.
- **Steps:**
  1. Set `WALLPAPER_DEFAULT_ENVIRONMENT = "classic"`.
  2. Remove the classic → cavern swap at `main.ts:1395`.
  3. Drive `runRefactoredSimulationSteps` with `advanceFixedStepClock` (60 ticks/s × speed multiplier; the existing `BASE_SIM_TICKS_PER_SECOND`).
  4. Fix the render fps cap to `last += interval`.
  5. Stop per-frame DOM writes for hidden elements.
  6. ~~Migrate saved `simulationSpeedMultiplier: 0.5` → 1.~~ Dropped: speed is the owner's slider choice, so it isn't changed silently.
- **Accept:** tick rate is within 5% at 60 and 144 Hz (manual or harness check), and wallpaper mode opens classic.

**WP-03 Headless evolution harness** · M · sonnet · After: WP-01
- **Files:** `scripts/evolve.mjs`, `src/abiogenesis/metrics.ts`.
- **Spec:** section 6.2. Includes `--smoke` (20k ticks, asserts no NaN, population > 0) for CI. Also fixes death bookkeeping: every removal path increments `deaths` with a cause.
- **Accept:** births − deaths = alive − founders (an invariant test). The JSONL schema is documented at the top of the script.

**WP-04 Screenshot and frame-timing harness** · S · sonnet · After: WP-02
- **Files:** `scripts/shot.mjs`.
- **Spec:** section 6.4. Locate Chrome via the standard Windows paths; no npm dependency.
- **Accept:** it produces PNGs at two sizes plus a timing JSON.

**WP-05 Golden flow test** · S · sonnet · After: WP-01
- **Files:** `tests/golden-flow.ts` (imported and registered by `tests/core-tests.ts`), `tests/golden/flow-classic.json`.
- **Spec:** section 6.1. The test must be bypassable *only* by an explicit `--update-golden` flag, with a comment pointing at invariant 1.
- **Accept:** it passes on the current code and fails if any `DEFAULT_VENTS` value is perturbed (a self-check test).

### Phase 1 — Foundations (parallel wave 1)

**WP-10 Shared classic geometry** · M · sonnet · After: WP-01
- **Files:** `src/world/classicGeometry.ts`, `sim.ts` (imports only), `renderer.ts` (imports only).
- **Spec:**
  - Move into it: floor function (`substrateSurfaceY`), `DEFAULT_VENTS`, `TERRAIN_FEATURES`, chimney profiles (base/top/lean/openings → polygon), attachment-surface polylines, and pore-site generation (seeded).
  - Both the sim and the old renderer import it, and the duplicate in `renderer.ts:8067` is deleted.
  - Pure functions only; no DOM.
- **Accept:** the golden flow test is unchanged, and the old renderer shows pixel-identical floor and chimneys (screenshot diff tolerance ≤ 0.5%).

**WP-11 Sim worker, host and snapshot codec** · L · opus · After: WP-01, WP-02
- **Files:** `src/runtime/simWorker.ts`, `simHost.ts`, `snapshotCodec.ts`.
- **Spec:**
  - The worker owns `AbiogenesisSim` plus the fixed-step clock.
  - Commands go through `postMessage` (reuse the `AbiogenesisCommand` union).
  - The snapshot is packed structure-of-arrays typed arrays (positions, velocities, radii, 16 membrane radii, guild weights, flags), transferred rather than copied, at ≤ 30 Hz.
  - The host interpolates.
  - Versioned codec with an extension mechanism so later jobs add fields without touching each other's code.
- **Accept:**
  - Main-thread time per frame ≤ 2 ms at 2,000 cells.
  - Lab mode still works through the host (the old renderer gets a decoded legacy-shaped snapshot via an adapter).

**WP-12 Lean wallpaper entry and persistence** · M · sonnet · After: WP-02
- **Files:** `wallpaper.html`, `src/wallpaper/main.ts`, `src/runtime/persistence.ts`, `vite.config.ts` (multi-page input, `base: "./"`).
- **Spec:**
  - No LabUI, cloud, live-control or frame publisher.
  - IndexedDB single slot plus one backup slot, saved every 2 minutes and on pause/hide/unload.
  - One-time import of the existing `localStorage` save or the local-save-bridge file.
  - Until WP-20 lands, it renders with the old renderer.
- **Accept:**
  - `dist/wallpaper.html` opened via `file://` runs with no server.
  - State survives a reload.

**WP-13 Flow and food hot paths, bit-exact** · L · opus · After: WP-01, WP-05 · **FIRST job of Phase 1 (owner priority)**
- **Files:** `sim.ts` (flow and food functions only), new `src/abiogenesis/flowCache.ts`.
- **Measured baseline (2026-11-17, classic, 1280×720, no cells, ~1,500 food particles):** 11.8 ms/tick total.
  - `updateFlowField`: 8.0 ms/tick averaged. It runs every 3 ticks, so about 24 ms per update for 8,400 grid points (~3 µs per point).
  - `updateFood`: 2.8 ms/tick.
  - Everything else: ~1 ms.
  - At 60 ticks/s this is ~70% of a core on the main thread, which is why classic renders at single-digit fps.
- **The rule: same math, computed less often.** Every value must come from the identical floating-point expression in the identical order, just evaluated once instead of per point or per tick. The golden test (WP-05) must stay byte-identical. Interpolated lookup grids that *approximate* the math are not allowed: they would change the flow the owner loves.
- **Hoist per update (per vent / per frame):**
  - `ventSpec`, `effectiveActivity`, `ventFlowScale`, `ventMouthX`, `plumeRiseFraction`
  - `swellPhase`, eddy `phase`/`pulse`
  - the `Math.sin(frame * …)` terms that depend only on frame
- **Hoist per row / per column:**
  - every term of `updateFlowField` and `ambientCurrent` that depends only on `ny` (or `y`) or only on `nx` (or `x`), e.g. `bottomFactor`, `swellWave`, `crossCurrent`, `Math.sin(frame*0.009 + y*0.012)`.
  - For each vent, the row-only values `rise`, `t`, the `continue` test and `(1 - t) ** (...)`.
- **Precompute static per-point geometry once per world size** (in `flowCache.ts`, rebuilt on resize):
  - For every flow point, the list of `TERRAIN_FEATURES` with `influence ≥ 0.015`, with its `localX`, `localY`, `influence` and the type-specific static exp (wake, basin, channel, pocket).
  - The same for `EDDY_ZONES` (`localX`, `localY`, `distanceSq ≤ 3.8`, `influence`).
  - Only the time-varying factors (eddy-type spin, `pulse`) are computed per update.
- **Food path:** bucket `DEFAULT_HABITAT_ZONES`, `EDDY_ZONES` (for `addDirectSwellFlow`) and vents (for `estimateVentLift`) into a coarse spatial grid of candidate lists. A particle tests only zones whose radius can reach it; the per-zone math is unchanged and runs in the same order, so results are bit-identical.
- **Non-allocating:** the `FlowSample` returns in hot loops become out-parameters or scratch objects. `createEmitterFlowInfluences` reuses its array.
- **Also:**
  - `ensure*` checks run on load only.
  - Reuse arrays instead of per-tick `filter`.
  - Cap history and relationship maps.
- **Accept:**
  - Golden flow test passes with `--soak` (all 3,000 ticks, byte-identical).
  - Profile (the same harness used for the baseline) shows `updateFlowField` ≤ 1.5 ms/tick averaged and `updateFood` ≤ 1.2 ms/tick.
  - Total ≤ 4 ms/tick with no cells.
  - Once it's fast, raise the everyday golden run from 500 back to 3,000 ticks.
- **Done (2026-11-17).**
  - **As built:**
    - `src/abiogenesis/flowCache.ts` holds the static terrain/eddy operation lists and the `CircleBuckets` helper.
    - `updateFlowField` hoists per update/row/column/vent and pre-filters vents and emitters per row.
    - Habitat zones and the `addDirectSwellFlow` eddies use circle buckets.
    - `addDirectSwellFlow` memoizes its frame-only terms.
    - Vent lift is prepared once per `updateFood`.
  - **Verification:**
    - The golden test passes for all 3,000 ticks, byte-identical (everyday suite now runs the full 3,000).
    - An A/B harness against the previous commit compared the **entire world state** with cells across classic (two sizes, with a volcanic event), deep-sea, strata and cavern. All identical.
  - **Results:**
    - Classic, no cells: 11.8 → **3.98 ms/tick**.
    - Flow: 8.0 → **1.37 ms**. Met.
    - Food: 2.8 → **1.78 ms**. Missed the 1.2 target. What remains is mostly `substrateSurfaceY` (10 `exp` + 4 trig per call) and per-particle trig, which can't be cached exactly.
    - Golden test: 51 s → 15 s.

**WP-14 Protocell hot path** · M · opus · After: WP-13 · (new, found while profiling WP-13)
- A crowded world (seed 1 at tick 20k, 4,010 cells) costs 22 ms/tick, and `updateProtocells` is 15 ms of it (~3.8 µs per cell).
- **Hot spots:**
  - each cell's `sampleFlow` (swell, habitat, floor, same as food)
  - `ensureEnergyFields`, which runs and allocates on every cell every tick (6.9%)
  - `absorbFood`, `absorbDeposit`, `cellMetabolicCost`.
- **Bit-exact first:**
  - Run `ensure*` on load only.
  - Reuse scratch objects.
  - Share per-tick contexts.
- **Then, separately and with owner sign-off,** consider a smooth population soft cap (WP-44) so the wallpaper can't drift into a 4,000-cell world that costs most of a core.
- **Accept:** A/B identical to the previous commit; crowded-world tick ≤ 10 ms.
- **Closed early (2026-11-17).** Two exact wins landed:
  - canonical colour genomes are no longer re-allocated each tick
  - the protocell flow sample reuses a scratch object.
  - Crowded tick went 22.2 → 21.1 ms, A/B identical.
  - The remaining cost is inherent to the current cell model (per-cell swell/habitat/floor sampling, feeding queries). WP-40 rewrites that model anyway, so the ≤ 10 ms target moves to **WP-40/WP-44**: typed per-cell data in the new genome core plus the smooth population ceiling.
  - Gotcha found: `ensureBodyOrientation(cell)` draws a random number on every call via its default argument, even when not needed. Removing that draw changes the random stream; WP-40 may do so deliberately, since biology isn't pinned by the golden test.

### Phase 2 — Cores (single Opus lead; can overlap with the end of Phase 1)

**WP-20 WebGL2 renderer skeleton** · L · opus · After: WP-10, WP-11
- **Files:** `src/render-gl/gl.ts`, `frameGraph.ts`, `tokens.ts`, `layers/*.ts` (stubs), `src/wallpaper/main.ts` (swap renderer).
- **Spec:**
  - `RenderLayer { init(ctx); resize(w,h,dpr); update(frame: FrameInputs); draw(pass); dispose() }`.
  - Render targets: scene HDR (RGBA16F if available, else RGBA8 with tonemap), entity layer, trail ping-pong, bloom chain.
  - DPR cap token (default 1.5; 1.0 in low power).
  - Re-reads DPR on `matchMedia` change.
  - Context-loss handling.
  - Canvas2D fallback when WebGL2 is unavailable.
  - Each layer stub draws something minimal so the pipeline is verifiable.
  - Tokens file holds every section 5 value.
- **Accept:**
  - Wallpaper renders through the new pipeline with placeholder layers.
  - Frame timing ≤ 2 ms GPU on empty layers.
  - Shot harness works.

**WP-30 Environment fields** · L · opus · After: WP-10, WP-13
- **Files:** `src/abiogenesis/env/fields.ts`, `sim.ts` (wiring the fields into the tick after the flow step).
- **Spec:** section 4.1 fields. Semi-Lagrangian advection on the existing flow grid, plus diffusion, sources and sinks. Public API `sample(field, x, y)`, `gradient(...)`, `deposit(field, x, y, amount)`, `uptake(...)`. Quantized save. Snapshot export through the codec.
- **Accept:**
  - Mass balance: R emitted − consumed − reacted ≈ Δstock within 1% (test).
  - ≤ 1 ms per tick.
  - Golden flow unchanged.

**WP-40 Genome core and costs** · L · opus · After: WP-01, WP-03
- **Files:** `src/abiogenesis/bio/genome.ts`, `src/abiogenesis/bio/expression.ts`, `features.ts` (retire the jump system), `state.ts` (genome types), save migration in `save.ts`.
- **Spec:** section 4.2 in full, including legacy migration and allometric costs. The controller and metabolism stay stubbed behind interfaces so WP-41 and WP-42 can run in parallel.
- **Accept:**
  - Harness 500k ticks × 3 seeds: population persists; gene-class variance is nonzero and changing; duplication and deletion both occur.
  - Migration test: the owner's backed-up save loads with no NaN.

### Phase 3 — Layers and biology stages (parallel wave 2)

Biology jobs (path-disjoint; all After: WP-40, WP-30):

**WP-41 Controller** · M · sonnet · Files: `bio/controller.ts`, cell-update call site in `sim.ts` (one function)
- Section 4.3. **Accept:** with R gradients present, harness shows the mean |R-gradient weight| rises above founders' level in 3/5 seeds within 1M ticks.

**WP-42 Metabolism and O toxicity** · M · opus · Files: `bio/metabolism.ts`
- Section 4.4. **Accept:** guild fractions are logged; at least 2 guilds coexist in 3/5 seeds; mass is conserved across the cell ↔ field exchange.

**WP-43 Interactions** · M · sonnet · Files: `bio/interactions.ts`
- Section 4.5. Replaces contact predation and parasite code paths in `sim.ts` with calls into this module. **Accept:** death causes are logged; predation probability is continuous; parasite receptor matching is tested.

**WP-44 Population robustness and saves** · M · sonnet · Files: `bio/population.ts`, `save.ts` (compaction)
- Section 4.6. **Accept:** a forced extinction re-originates life within 20k ticks; save < 2 MB at 2,000 cells.

**WP-31 Habitat structures** · M · sonnet · After: WP-10, WP-30 · Files: `env/habitat.ts`
- Section 4.1 structure. Pores, surfaces, sediment, mats and stromatolite heightmap (collision only).

**WP-32 Temporal forcing** · S · sonnet · After: WP-30 · Files: `env/forcing.ts`
- Section 4.1. Includes the `oceanSwell` relaxation fix.

Renderer layers (path-disjoint, all After: WP-20; each attaches shots + timing):

**WP-50 Background and water** · M · sonnet · Files: `layers/background.ts`
- Gradient tokens, L-field god rays, two parallax silhouette depths, two marine-snow depths (GPU particles sampling a flow texture).

**WP-51 Structures** · L · opus · After: WP-20, WP-31 · Files: `layers/structures.ts`
- Floor and chimneys from geometry, procedural mineral texture (noise in shader), ember mouths pulsing with `vent.activity`, heat-shimmer refraction above mouths, sediment, mats and stromatolites, glowing occupied pores.

**WP-52 Chemistry and plumes** · M · opus · After: WP-20, WP-30 · Files: `layers/chemistry.ts`
- Field textures → tinted haze (amber R, blue O, green C, ember T). Dye advection on GPU driven by the flow-field texture so plumes curl. Section 5 alphas.

**WP-53 Cells** · L · opus · Files: `layers/cells.ts`
- Section 5 cell rendering, including LOD and guild colours. Needs the guild weights from WP-42; until then it uses the legacy colour.

**WP-54 Particles** · S · sonnet · Files: `layers/particles.ts`

**WP-55 Post** · M · sonnet · Files: `layers/post.ts`
- Trails (frame-rate-independent retain from tokens), bloom, grade, vignette, calm-zone mask.

**WP-56 Moments** · M · sonnet · After: WP-20, WP-43 · Files: `layers/moments.ts`

Narrative and packaging:

**WP-48 Milestones and captions** · M · sonnet · After: WP-42, WP-43 · Files: `milestones.ts`, `src/wallpaper/captions.ts`

**WP-60 Lively package** · S · sonnet · After: WP-12, WP-20 · Files: `src/wallpaper/lively.ts`, `lively/LivelyInfo.json`, `lively/LivelyProperties.json`, `scripts/pack-lively.mjs`
- Properties: glow, saturation, trails, calm zone, captions on/off, corner readout on/off, sim speed, low-power, day/night sync.
- Hooks `livelyPropertyListener` and `livelyWallpaperPlaybackChanged`.
- Zip output.
- README section.

### Phase 4 — Phase-B biology (after Phase 3 is green)

- **WP-45 Colonies and division of labour** · L · opus · After: WP-41, WP-43 · Files: `bio/transitions.ts` (colony part)
- **WP-46 Endosymbiosis** · M · opus · After: WP-43, WP-42 · Files: `bio/transitions.ts` (symbiosis part; coordinate with WP-45: run sequentially)
- **WP-47 Secretions and toxins** (optional) · M · sonnet

### Phase 5 — Tuning and hardening

- **WP-70 Art and ecology tuning** · L · opus (single session, with eyes on screenshots) · After: all Phase 3
  - Calibrate the emergence gates, colours and alphas against the owner's targets.
  - Run long harness runs.
  - Write `docs/TUNING_LOG.md`.
- **WP-71 72-hour soak** · S · sonnet · After: WP-70
- **WP-72 Retire dead code** · M · sonnet · After: WP-70
  - Remove the embedded sim in `renderer.ts`, `src/simulation.ts` and its slider UI, and the image-map variants (archived, not deleted).
- **WP-73 Lab mode on the GL renderer** (optional) · M

---

## 9. Execution with the swarm

The owner's swarm harness (see the `ctc-swarm` skill) is wired to the Court Minds repo. To use it here, add a lane for this repo with:

- **Repo:** `C:\Users\tenca\OneDrive\Desktop\wallpaper-simulator`, base branch `plan/abyss-upscale` (or a dedicated `upscale/main`).
- **Gate** (in order):
  1. `npx tsc --noEmit`
  2. `node scripts/run-core-tests.mjs` (WP-05 registers the golden flow test in this runner, so it runs here)
  3. `npx vite build`
  4. `node scripts/evolve.mjs --smoke`
- **Artifacts:** renderer jobs attach `runs/shots/*.png` and timing JSON; biology jobs attach harness JSONL summaries.
- **Path-disjointness:** the "Files" list per job is the ownership map. `sim.ts` is the hot spot, so jobs that must touch it touch *one named function or call site*, and the merge order is WP-01 → WP-13 → WP-30 → WP-40 → (WP-41, WP-42, WP-43 in any order).

**Waves:**

| Wave | Jobs | Who |
|---|---|---|
| 0 | WP-00 → (WP-01 ‖ WP-02) → (WP-03 ‖ WP-04 ‖ WP-05) | swarm, small |
| 1a | **WP-13 first** (flow and food hot paths), then **WP-11** (sim worker) | Opus; owner priority |
| 1b | WP-10, WP-12 | swarm; WP-10 touches `sim.ts` imports, so merge it after WP-13 |
| Cores | WP-20, WP-30, WP-40 | **single Opus lead**, sequentially or as 3 focused sessions |
| 2 | WP-41–44, WP-31, WP-32, WP-50–56, WP-48, WP-60 | swarm, about 14 parallel jobs |
| B | WP-45 → WP-46 | Opus |
| Tune | WP-70 → WP-71, WP-72 | **single Opus lead** |

**Without the swarm:** run the same order sequentially in one Opus session, with a commit per job.

---

## 10. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Biology changes alter how flow "feels" | Golden flow test; biology only adds forces through flagella and controller, never flow. |
| Evolution plateaus (the classic open-endedness problem) | Coevolution (predators, parasites), environmental forcing, niche construction (O, mats), duplication-driven genome growth, and the abiogenesis trickle. Measure turnover in the harness. |
| Too few generations to see anything | 60 ticks/s at 1×; owner speed control; the optional cloud runner keeps evolving 24/7 (existing `server/cloud-runner.ts`; later phase). |
| Small cells (owner's 50% choice) look like noise | Shader detail with DPR-aware LOD; the trails and halo make motion legible; guild colours make the ecology readable. |
| Worker plus codec is a big refactor | An adapter keeps the old renderer and lab mode working throughout; the codec is versioned and extensible. |
| Swarm merge conflicts in `sim.ts` | One-function-per-job ownership and explicit merge order (section 9). |
| Lively webview quirks (`file://`, storage) | `base: "./"`, IndexedDB with a `localStorage` fallback, tested via a `file://` load in WP-12. |
| Save-format churn | Save version bumps with migrators and a test per migration; the owner's original save is backed up in WP-00. |

---

## 11. Open questions for the owner (defaults in effect until answered)

1. **Monitor:** resolution, refresh rate, number of screens, laptop or desktop? (Default: 2560×1440 @ 60, single screen.)
2. **On-screen info:** corner readout plus captions on by default? (Default: captions on, readout off, both toggleable in Lively.)
3. **Night behaviour:** sync the light cycle to the real clock? (Default: on.)
4. **Existing world:** migrate the current world or start a fresh "epoch 1"? (Default: migrate, with a backup.)
5. **Cloud "always evolving"** mode: in scope for v1? (Default: later.)
6. **Calm zone** for desktop icons: left side, or wherever the icons actually are? (Default: left 18%.)
