# Handoff: terrarium, restored foundations, burrowing, visuals, sim speed, evolution v3 and v4

Updated 2026-11-20 (fourth session: evolution v4, `docs/EVOLUTION_V4_PLAN.md`; see the PROGRESS entries dated 2026-11-19 and 2026-11-20). **Next task: `docs/FOOD_WEB_HANDOFF.md`** (why chemistry and light specialists never arise: the food web is upside down; the owner wants an overhaul). Read this first, then `docs/PROGRESS.md` (the last five entries are this branch, with measurements). `docs/REVIEW_HANDOFF.md` is an older review brief for the work before this branch; its invariants still apply.

## State of the tree

- Branch `feat/terrarium-terrain`, cut from `main` at `190d0c0`, pushed to `origin` (2026-11-25, `c640cf0`). Do not commit or push without being asked. The next-round brief (`docs/NEXT_ROUND_BRIEF.md`) and its outcomes are in the last PROGRESS entry.
- `dist-lively/abyss-lively.zip` and `dist-wallpaper/index.html` are **current** (rebuilt 2026-11-20 after the plasmid retune). The wallpaper the owner runs in Lively is still an old build. `.claude/launch.json` has a "wallpaper" config that serves `dist-wallpaper` on port 8791 for the browser pane (a `file://` URL does not load there).

## What the owner asked for, in order

1. "The environment is totally flat." They want variance that creates niches: different energy sources, overhangs, vents that alter flow, surfaces cells can eventually stick to. "A little terrarium" to watch one cell evolve into many species. Theme: abiogenesis at hydrothermal vents.
2. "Don't just add cell attachment to surfaces. Everything is a trait cells can evolve; there's big jumps and fine tuning small ones. The ability to attach is one feature that would be a jump."
3. After the population cap was lowered to keep real time: "Go check the original version of this project. I had a clever rendering solution for scaling, I want that back." Also: "There was a lab pane I had integrated that allowed changes to the sim on the fly", "the original has a lot of great foundational stuff worth keeping", "current deep sea visuals look kind of shitty; it should both form an environment and look aesthetically cool", and "ideally cells eventually evolve burying ability and there is hydrothermal vent/flow source from there as well".
4. Second session: "continue the work and get the next version completed" (no new design direction).
5. Then: review the original evolution system and categorise every feature (done: `docs/EVOLUTION_REVIEW.md`). The owner's verdict: the gene-list genome is "the weakest point and most frustrating"; "the old system better replicated some of the emergent properties of evolution I was trying to capture. Like miniscule alterations turning the weak fillopodia into swimmers through selection". Keep carnivory growing out of feeding (able to fade), keep the controller as it is, and "no gene transfer in this one at least for now". Evolution v3 implements this.
6. Fourth session: brainstorm on evolution and taxonomy, then "love all these ideas draft up implementation plan" (`docs/EVOLUTION_V4_PLAN.md`). Owner decisions: v4 in terrain worlds only; visible virus bursts; names both Latin and common (a lab choice); fossils in the terrarium only. Then "go ahead and start v4"; lessons from test runs folded in as they came. After the 300k-tick runs showed plasmids sweeping every world: "Yes, retune" so they persist only where they pay, then "Test a middle spread" (default became 0.001). Asked "Why are we adding fossils for a protocell abiogenesis simulator?"; agreed to replace fossils with "Banded stromatolites".

"The original" is commit `b31e2b8` ("Checkpoint before abyss upscale"); `c451919` is an older backup. Read from them with `git show b31e2b8:<path>`.

## Rules that came out of this

- **Cell abilities are evolved, never built in.** A new ability is a gene: absent in founders, gained as a jump (de novo or duplication), tuned by point mutation, with an upkeep cost. Environment features can be added directly.
- **Do not cap or delete an owner feature to solve a problem.** Make it a live control in the lab pane and say what it costs. Check how the original did it first.
- **Classic flow is frozen** by `tests/golden-flow.ts`. New worlds are new environment variants; `src/world/classicGeometry.ts` is not edited.
- New subsystems do not draw from the main sim random stream. Same seed gives the same run, and save then load continues identically.
- **Speed work is exact.** Prove it with `node scripts/sim-bench.mjs --ticks 400`: the state hash must not change. Anything not exact is a behaviour change and needs the owner's say.
- **Never `delete` a field of a cell** (assign `undefined`), and create cells through the three factories, which end in `shapeProtocell`. Mixed object shapes cost about 40% of sim speed.
- **Never index an object by a string that came from a save or a message** in hot code (`TABLE[settings.x]`); use a `Map` or compare with `===`.
- **Evolution is gradual (v3).** Traits are the heredity; new abilities arrive weak through the jump menu and grow by small steps. Do not reintroduce a gene list or abilities that appear fully formed. After any change to a cell's heritable traits call `deriveTraits` (bio/heredity.ts).

- **v4 is terrain-only and settings-gated.** Each v4 setting resolves: a number in settings, else the terrain default, else 0 (classic). With every v4 setting 0, a terrarium run equals pre-v4 exactly (`tests/v4-off.ts`, hash `977908ea...`): never update that hash. v4 genetics draw from `state.evolution.rng`, viruses from their own stream.

## What exists now

### Evolution v4 (fourth session; plan and status in `docs/EVOLUTION_V4_PLAN.md`, numbers in PROGRESS)
- **Genetics** (`bio/heredity.ts`, `V4`): new pathways arrive as silent duplicates; dormant genes (free, drift, decay, wake); silencing; evolvable mutation step size; switching on demand (a regulator that re-weights pathway expression every 30 ticks by what each would earn here).
- **Taxonomy** (`taxonomyV4.ts`): families by way of life, genera founded by an innovation once its species reaches 20 cells, convergence flagged, rolling species prototypes, two-part Latin names with common names (lab "Names": both/latin/common). Lab Species list (top 10).
- **Lineage chart** (`lineage.ts`, `wallpaper/lineageChart.ts`): Muller plot of the top 16 species, sampled every 600 ticks and thinned to 240 samples.
- **Viruses** (`bio/virus.ts`): up to 8 strains matched to cell receptors by bit distance, latent period, burst (lime ring and virions, event 8), mutant strains, new strains on the commonest receptor. Lab group "Viruses".
- **Plasmids**: one heritable plasmid carrying a chemistry pathway, crossing to a touching cell (gold thread, event 9). Retuned 2026-11-20: rarer crossings (spread 0.001), 4% loss per daughter, real pilus upkeep, donor pays 3% energy per crossing. They now come and go in pockets where their chemistry pays (carriers sit where it earns ~7.5x more) instead of sweeping.
- **Banded stromatolites** (replaces fossils; `env/habitat.ts`, setting `matBands`): mat layers record the majority species that laid each down; the terrain shader tints each layer a dark shade of that species' colour. Mats grow slowly (at most 0.0003 px/tick), so real worlds show thin layers for hours before bands read.
- 300k-tick runs: full-v4 worlds as stable as v4-off; most diverse world 77% grazers with mixed feeders and switchers; viruses kill in outbreaks; 17-35 genera with real convergences.

### Terrarium world (variant `terrarium`, the wallpaper default)
- `src/world/terrariumGeometry.ts`: floor height function, five overhanging rock bodies, nine vents of two kinds (five black smokers, four alkaline towers), sediment depth, all rasterised into a signed distance field. `src/world/worldGeometry.ts` dispatches by variant.
- Places: sunlit shelf and cliff cave (left), smoker mound (centre), half-roofed trench with a cold seep, alkaline terrace under a flange (right). Life starts only at alkaline pores. A new world seeds one cell (`?seedCells=N`, capped at 250, overrides; `?fresh=1` ignores the save; `?environment=classic` gives the old world).

### Evolution v3 (`src/abiogenesis/bio/heredity.ts`; details and measurements in `docs/EVOLUTION_REVIEW.md`, last section)
- The original heredity is back: size and membrane drift every division; buoyancy, movement (force, count, interval, drift, tumble, rhythm, its own mutation rate), feeding pathways, holdfast, burrow and detox take small steps; the original wall/breach/parasite/resistance ladders; a weighted jump menu for weak new abilities. `bio/genome.ts` only migrates gene-list saves.
- Carnivory = floor(engulf x 5); engulf starts below the threshold and can fade. Gene transfer is off by default. Species and names know the new traits.
- A backup of the tree before v3 is in `runs/backup-pre-evolution-v3/` (ignored by git).

### Evolved traits
- **Holdfast** (`adhesionSurface`, `HOLDFAST_GRIP` 0.3) and **Burrower** (`burrow`, `BURROW_MIN` 0.2). Thresholds live in `src/abiogenesis/bio/traitThresholds.ts` so the renderer can share them.
- **Now drawn** (second session): `src/world/cellPose.ts` classifies each cell as free, buried or attached from position, size and genes only (no sim state, so drawing cannot change a run). Snapshot sections `bio.pose`, `bio.anchor`; renderer flags `CellFlag.buried`, `CellFlag.attached`. Buried cells are dark and silt-tinted with their glow smothered (all three tiers). Attached cells get a short tapered stalk with a flared foot on the rock (bridge program, stalk mode; detailed tier only). Knobs: `CELL_POSE` in `src/render-gl/tokens.ts`. At true size the stalk is only about 2 px; it reads on lone cells and disappears inside crowded pools.

### Restored from the original
- **Population level of detail** in `src/render-gl/layers/cells.ts` (detailed to 1,200, simple discs to 4,000, then dense points). URL `detailLimit`, `simpleLimit`.
- **Lab pane** on the wallpaper page (`src/wallpaper/labPane.ts`: corner "Lab" button, `L`, `?lab=1`). Since the second session it **remembers environment, daylight and look** on this computer (its localStorage record, `prefs`); `main.ts` uses them where the URL names no value. Lively's Customize properties still win when Lively sends them.

### Ecology update (third session)
- Energy is conserved between food stores; drifting food dissolves into carbon (terrarium); new pathways tuned to local water; more pathway supply; stronger chemosynthesis; weak engulfers scavenge (the road to predators); engulfing costs grazing; equal-level predation; specialist advantage. Lab: "Food dissolving", "Weak engulfing", "Specialist advantage". Details and all measurements: `docs/EVOLUTION_REVIEW.md`, last section. Measure with `node scripts/ecology-probe.mjs terrarium <ticks> <every> <seed>`.
- Open: lasting specialists do not form yet (particles are 82-89% of income); next lever is vent food supply, the owner's call.

### Magnifier and render scale (third session)
- **Magnifier**: lens icon in the top-right corner (`src/wallpaper/lensButton.ts`), `M` toggles; follows the pointer, a click parks it. Drawn by `src/render-gl/layers/lens.ts` (last pass): food and cells redrawn through a zoomed view, always in full detail, over the magnified scene with the original's glass fill. Knobs: `LENS` in tokens.ts; state `src/render-gl/lensState.ts`.
- **Lab pane "Rendering"** section: Resolution (30-100% of the screen's pixels, live), Full detail up to, Discs up to, Pixel field, Magnifier zoom and size, plus a readout of the tier and drawing size. Remembered on this computer.

### Sim speed (second session; all exact)
- Measured with `scripts/sim-bench.mjs` (`--load <save>`, `--ticks`, `--phases 1|2` per-method timing, `--prof N` sampling profile with hot lines, `--micro 1` single-helper timings).
- Causes found and fixed: a deopt loop from indexing the environment-pack table with a non-internalized variant string; 7+ hidden-class shapes for cells; Map-based neighbour grid and closure calls; key strings built per call.
- Numbers: 1,772 cells 18.4 -> about 10.8 ms/tick; 2,390 cells 14.9 ms/tick; 2,811 cells packed into the alkaline pools 21-22 ms/tick. Real time is 16.7 ms/tick (60 ticks/s), and the worker also encodes snapshots, so a spread-out world now runs at real time up to roughly 2,000-2,300 cells; above that, or when packed, the world runs a little slower than real time (it does not drop work).

## Verified, with numbers (end of second session)

- `npx tsc --noEmit` clean. `node scripts/run-core-tests.mjs`: 41 pass (`tests/perf-exactness.ts`, `tests/heredity.ts`).
- Both smoke runs pass (outcomes changed with v3, as expected: evolution is different now).
- `npx vite build`, `npm run build:wallpaper`, `npm run pack:lively` all succeed; the zip holds index.html, LivelyInfo.json, LivelyProperties.json, thumbnail.png.
- Headless: 1440p frames at p95 8.5 ms (119 fps); lab choices survive a reload (`runs/tmp/labcheck.mjs`); buried and attached looks checked in screenshots of a seeded world (`runs/shots/v2-traits/`, `runs/shots/v2-sparse/`).

## Known problems and what is not done

0. **v4 not built yet:** 1d (pleiotropy, a design doc first). Natural stromatolite bands are too thin to see for hours at the default mat growth; the lab's "Mat growth" (Environment, up to 20x) speeds them: at 15x mats reach 50 px in ~11 wallpaper minutes. Lasting chemistry or light specialists still do not form; chemistry pays too little for plasmids to persist in fresh worlds at the new default.

1. **Sim speed above ~2,300 cells**, and in packed pools. Remaining cost is spread thin (cell loop body, food flow inside the frozen classic flow code, flow field update). Options not tried, all behaviour changes needing the owner: food using the coarse swell grid like cells; updating buried or attached cells every other tick; a lab "sim detail" control.
2. **Predators** now arise in every seed through weak-engulfer scavenging (ecology update) and stay a minority.
3. **Metabolic niches arise but do not last.** Chemosynthesis and light lineages reach hundreds of cells and fade; every one keeps grazing. Next lever: less vent particle food (owner's call).
4. **Deposits are one row per x.** Food resting on a ledge compacts into the seabed deposit below it.
5. **Lab pane:** era appears only once the worker resends it after the pane opens; no species list (needs a codec extension); whether Lively forwards mouse and keyboard to the page is untested.
6. **Not drawn:** predator strike and parasite tether cues from the original.
7. **Visual nits from the visuals rework**, still open: smoker plumes read a little like candle flames at 1x; chimney walls soft under bloom; glowing seams can look like a net; the sunlit shelf is not dramatic; `WATER_LIGHT.shaftAlpha` 0.2 vs the original sketch's 0.007; classic inherits the new chimneys untuned.
8. **Existing save.** The owner's saved classic world is moved into the terrarium on load, not replaced. "New world" in the lab or `?fresh=1` starts from one cell.

## How to check and look

```
npx tsc --noEmit
node scripts/run-core-tests.mjs                     # 87 tests, about 2 min (includes the v4-off hash)
node scripts/ecology-probe.mjs terrarium 150000 10000 1   # ways of life, income, v4 counts; EP_SETTINGS, EP_SAVE
node scripts/evolve.mjs --smoke
node scripts/evolve.mjs --smoke --variant terrarium
node scripts/sim-bench.mjs --ticks 400              # ms/tick and state hash on runs/terrarium-dense5.json
npx vite build
npm run build:wallpaper                             # dist-wallpaper/index.html (opens from file://)
npm run pack:lively                                 # dist-lively/abyss-lively.zip
```

Screenshots and frame timing need headless Chrome (`scripts/shot.mjs`; a hidden browser pane stalls requestAnimationFrame). To look at a particular world, wrap a state as `{"saveVersion":1,"worldState":<state>}` and bake it with `node scripts/build-wallpaper.mjs --seed-save <file>` (then rebuild without it before packing). `scripts/terrain-probe.mjs` makes such states: `--save`, `--load`, `--burrowers N`, `--holdfasts N`.

On OneDrive a file write occasionally fails with "Invalid argument" while another process has the file open; retry.

## Suggested next steps

- Fourth session: show the owner v4 in Lively (zip is current); judge plasmid pockets and stromatolite bands on screen; decide whether "Mat growth" should default higher in terrain worlds; then 1d.

0. Show the owner v3 (install the zip). Then the ecology update: fix the two energy-accounting bugs first (clouds valued 1/12 of particles; haze uptake creating energy), then make predators and non-grazing metabolisms reachable, judged with 30k+ tick runs (`node scripts/emergence-probe.mjs <root> <src> <variant> <ticks> <every> <seed>`, `EM_SETTINGS='{"key":value}'` for overrides).

1. Get the owner's reaction: install `dist-lively/abyss-lively.zip` in Lively, check input forwarding for the lab pane, and look at the visuals at their real resolution.
2. Ask whether to commit the branch.
3. Run a multi-hour evolution (`scripts/evolve.mjs --variant terrarium --ticks 200000`) to see whether holdfasts, burrowers and non-grazing metabolisms arise unaided; tune rates from that.
4. If they want bigger crowds at real time, offer the behaviour-changing speed options above as lab controls.
