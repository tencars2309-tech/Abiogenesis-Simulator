# Next-level plan: a wallpaper that is also a real evolution and ecology simulator

Written 2026-12-04 for an orchestrator running several workers. Read `docs/HANDOFF.md` first (its rules bind every package here), then `docs/FOOD_WEB_HANDOFF.md`.

The plan is split into packages that one worker can finish and prove. Each package lists the files it owns, what it depends on, and how to tell it is done. Two workers must never edit the same file at the same time; the ownership table near the end says who may touch what.

## Starting state

- Branch `feat/terrarium-terrain`. The first round of the food-web overhaul is in the working tree, **uncommitted** (10 modified files, plus `scripts/founder-probe.mjs`). It adds two lab settings, both off by default and pinned off in `tests/v4-off.ts`:
  - `producerFirst`: founders are weak chemical feeders that cannot graze; vent and snow food drop to a twentieth; chemosynthesis is reductant-limited (`PRODUCER` in `sim.ts`); cells against rock read the water they touch (`sampleWater`, `uptakeWater` in `env/fields.ts`).
  - `carbonCurrency`: a cell needs carbon as well as energy to divide (`CARBON` in `sim.ts`, `Protocell.carbon`).
- 93 core tests pass, including the golden flow and the v4-off hash.
- Measured so far (one founder, logs in `runs/fw/`): worlds now run on chemistry alone. Producer-first without carbon reached 1,789 cells by 50k ticks with 98.7% of income from chemosynthesis. With carbon, seed 1 reached 579 cells by 60k ticks; seeds 2 and 3 start at a pore that only gets reductant in pulses and grow slowly (15 and 81 cells by 70-80k ticks).
- Not yet shown: grazers, predators or light-feeders holding 5% in a producer-first world. Mean chemosynthesis strength stays near the founder's 0.3 after 18-25 generations, which suggests reductant supply, not enzyme strength, limits income. Package A1 picks this up.
- `src/abiogenesis/sim.ts` is 7,780 lines and almost every package below would touch it. Phase 0 exists to fix that.

## Rules for every package

1. `npx tsc --noEmit` and `node scripts/run-core-tests.mjs` pass before and after.
2. Never update the golden flow file or the v4-off hash `977908ea...`. A new setting is gated, off by default, and pinned off in `tests/v4-off.ts`.
3. New subsystems draw from their own random stream, saved with the world. Same seed gives the same run; save then load continues identically.
4. Speed work is exact: `node scripts/sim-bench.mjs --ticks 400` must print the same state hash. Anything not exact is a behaviour change and waits for the owner.
5. Cells are created only through the factories ending in `shapeProtocell`; never `delete` a cell field; call `deriveTraits` after any heritable change.
6. Abilities evolve from weak beginnings through the jump menu. Nothing is built in without the owner's say.
7. Don't cap or delete an owner feature; make it a lab control.
8. Don't commit or push unless the orchestrator's instructions from the owner say so. Long-run logs and saves go under `runs/` (gitignored).
9. Each finished package adds a dated entry to `docs/PROGRESS.md` with the numbers that prove it.

## Phase 0: foundations (one worker, in order, before anything else)

### F1. Land food-web round 1
- Finish the 150k-tick runs in `runs/fw/`, record them in PROGRESS, and commit the working tree once the owner agrees.
- Done when: the tree is clean and the runs are written up.

### F2. Trajectory hashes for worlds with everything on
- Today only two trajectories are pinned (classic flow; terrarium with v4 off). A refactor could change a default terrarium world and no test would notice.
- Add `tests/trajectory.ts`: three pinned runs of 3,000 ticks each (default terrarium; producer-first with carbon; a world loaded from a mid-run save), hashing position, energy, pathways, species and every random-stream state.
- These hashes, unlike the two frozen ones, may be updated by a package that changes behaviour on purpose, and that package must say so in PROGRESS.
- Owns: `tests/trajectory.ts`, one line in `tests/core-tests.ts`.

### F3. Split `sim.ts` into modules, exactly
- Goal: no file over about 1,500 lines, so lanes can own files.
- Suggested split (free functions taking the sim as context, same order of operations, same random draws):
  - `sim/settings.ts` (defaults, normalising)
  - `sim/food.ts` (spawning, particles, clouds, haze, deposits, dissolving)
  - `sim/feeding.ts` (absorb functions, metabolism step, carbon)
  - `sim/predation.ts` (predation, scavenging, parasitism, endosymbiosis, escape)
  - `sim/division.ts` (canDivide, splitCell, inherited cell, colonies, spontaneous origin, founders)
  - `sim/load.ts` (normalising saved state)
  - `sim/events.ts`
  - `sim.ts` keeps the class, the tick order and the cell loop.
- Done when: F2 hashes, the golden flow, the v4-off hash and the sim-bench hash are all unchanged, and ms/tick in sim-bench is within 3% of before.
- Risk: moving hot code out of the class can slow V8. Measure after each move, not at the end.

## Phase 1: four lanes in parallel

### Lane A: ecology (owns `bio/`, `sim/feeding.ts`, `sim/food.ts`, `sim/predation.ts`, `env/fields.ts`)

**A1. Finish the food web.** Size: large.
- Target is the success test in `FOOD_WEB_HANDOFF.md`: several seeds, one founder, 150k-300k ticks; at least three ways of life each holding 5% for 50k ticks; grazers living mainly on what producers make; predators a minority; no collapse.
- Known open questions, in order:
  1. Why chemosynthesis strength does not rise (check whether uptake is capped by reductant in the cell's grid node; if so, strength should buy a larger share, as it does between real competitors).
  2. Whether grazing arises and holds on detritus and leaked carbon (count cells with grazing above 0, their income source with `recycle-probe`).
  3. Whether light-feeders settle the shelf now that nothing out-earns them there.
  4. Slow starts at reductant-poor pores (measure first; the owner has said start-up speed does not matter).
  5. Predator booms (re-measure, as the handoff says).
- Each tuning change is one constant with a measured reason in its comment.
- Owner decision at the end: whether producer-first becomes the terrain default.

**A2. Cross-feeding substrates.** Size: large. Depends on A1.
- Make chemistry data-driven: a table of reactions (substrate in, product out, energy yield, where the substrate comes from). Start with three or four: hydrogen and sulfide as separate reductants, methane as a product that another lineage can eat, iron or nitrogen as a nutrient that limits growth without giving energy.
- The fields grid grows from four fixed fields to N. Pathways stay a fixed-length number array per cell (hidden-class rule), longer than today's five.
- Touches the save format (pathway arrays of length 5 must load), the snapshot codec (field bytes), taxonomy families and the lab pane. Coordinate with Lane C for the migration test and Lane D for the codec.
- Done when: a 300k-tick world shows at least one lineage living mainly on another lineage's product, and all old saves load.

**A3. Oxygen event.** Size: small. Depends on A1.
- Once light-feeders persist, measure whether oxygen builds up and whether detox evolves in response. Tune `photoOxygen` and decay only if oxygen never moves. Add the event to the chronicle (D1).

**A4. Geography.** Size: medium. Optional; owner decision.
- A larger, separate sunlit habitat with limited dispersal from the vents (handoff direction D). This is a new terrain variant, not an edit to the existing terrarium art.

### Lane B: experiment harness (owns `scripts/`, new `src/experiment/`; reads sim state, never changes it)

**B1. Batch runner.** Size: medium.
- `node scripts/experiment.mjs <config.json>`: settings, seeds, ticks, sample interval, optional parameter sweep, number of parallel processes.
- Output per run under `runs/exp/<name>/seed-<n>/`: `config.json`, `timeseries.csv`, `final.json`; plus one `summary.md` per experiment.
- Move the measurements now duplicated across the probes into one library (`scripts/lib/metrics.mjs`): ways of life, income by source, true specialists, where cells are, carbon. The existing probes become thin wrappers so their output does not change.

**B2. Standard outputs.** Size: medium. Depends on B1.
- Phylogeny as Newick from species records (parent, tick founded, tick extinct, peak population).
- Diversity per sample: richness, Shannon index, evenness; trophic shares; income shares.
- A documented CSV schema in `docs/EXPERIMENTS.md`.

**B3. Validation suite.** Size: large. Depends on B1; best after A1.
- Scripted scenarios with a pass band, run by `npm run validate` (too slow for the core tests):
  1. Predator and prey: oscillations with the predator lagging the prey.
  2. One resource, two competitors: one is excluded.
  3. Two resources, two specialists: both persist.
  4. Neutral marker: fixation time scales with population size.
  5. Mutation and selection: a trait with a known optimum converges to it.
- Each writes a small chart and a verdict to `runs/validate/`. A failure is a finding to report, not something to tune away quietly.

**B4. Replay the tape.** Size: small. Depends on B1.
- Fork one save into K runs that differ only in their random-stream states (a new sim command, `reseed`). Report which ways of life and innovations recur across forks.

### Lane C: year-long robustness (owns `save.ts`, `runtime/persistence.ts`, `taxonomy*.ts`, `lineage.ts`, `sim/load.ts`)

A year at 60 ticks a second is about 1.9 billion ticks. Nothing has been run past 300k.

**C1. Soak tool and audit.** Size: medium.
- `scripts/soak.mjs`: run tens of millions of ticks headless, logging heap, save size, ms/tick and record counts every 100k ticks. Fail when any of them keeps growing.
- Audit everything that only ever grows: species and genus records, history events, lineage samples, counters and ids, mat layers, field budget totals (single-precision sums lose accuracy as they grow), virus strains.
- Done when: a written list of what grows, how fast, and when it would hurt.

**C2. Bounded records.** Size: medium. Depends on C1; coordinate with B2.
- Compact long-extinct minor species into their ancestors while keeping the tree's shape for Newick export. Thin old history in tiers (keep milestones, drop routine events).
- Pruning draws no random numbers and must not change a run: prove with the F2 hashes.

**C3. Save safety.** Size: medium.
- Fixture saves from each era (gene-list, v3, v4, food web) in `tests/fixtures/`, each loaded by a test.
- Atomic writes, a rotating set of backups, and recovery from a corrupt save (build on the existing save-recovery tests).

**C4. Soak run.** Size: small, long wall-clock. Depends on C2.
- One run of at least 50 million ticks with pruning on. Flat memory, flat save size, no slowdown.

### Lane D: wallpaper experience (owns `src/wallpaper/`, `src/render-gl/`, `src/runtime/snapshotCodec.ts`, `src/runtime/extensions/`; reads snapshots only, so drawing cannot change a run)

**D1. Chronicle.** Size: large.
- A bounded store of milestones (first predator, first mat, a new way of life, extinctions, outbreaks, oxygen rising), fed by the events the sim already records.
- A "while you were away" summary on return, a timeline in the lab pane, and era names.
- Needs a codec extension for events; depends on C2 for how old history is thinned.

**D2. Follow mode.** Size: small.
- Pin the magnifier to a cell or a lineage. When the cell dies, follow a daughter or the nearest relative.

**D3. Time-lapse.** Size: medium.
- Keep a ring of thinned snapshots (dense for the recent past, sparse further back, as the lineage chart does) within a fixed storage budget, and a replay control.

**D4. Idle catch-up.** Size: medium. Owner decision on CPU use.
- Run the sim faster when the desktop is covered or the machine is idle, within a CPU budget set in the lab pane, and never on battery by default. More generations matter as much as more cells.

**D5. Sharing and light interaction.** Size: small.
- Export and import a world file. Optional disturbances from the lab pane (a nutrient drop, a vent going quiet), each recorded in the chronicle and drawing from its own random stream.

**D6. Visual nits.** Size: small. The list is item 7 under "Known problems" in `HANDOFF.md`.

## Phase 2: performance (after Phase 1's ecology work lands; needs a freeze on Lane A files)

Today: real time up to about 2,000-2,300 cells, roughly 11 ms/tick at 1,772 cells. Ceilings below are estimates.

**E1. Baseline.** Size: small. Per-phase timings on three reference saves (sparse, dense, packed pools), written to `docs/PERF.md`. Every later package reports against it.

**E2. Cells as typed arrays.** Size: very large. Expected ceiling 5,000-8,000 cells.
- Numeric cell state moves to parallel typed arrays indexed by slot; rare, variable-size state (membrane, movement trait, controller, symbionts) stays in side objects.
- Must be exact (sim-bench hash and F2 hashes unchanged). Do it in slices, one group of fields per merge, measuring each.
- This touches every sim module, so no other sim package runs alongside it.

**E3. Sim rate separate from frame rate.** Size: medium. Owner decision (behaviour change).
- Step the sim at 20-30 ticks a second and draw interpolated positions at 60. A lab control, off by default.

**E4. WebAssembly spike.** Size: medium. Expected ceiling if it pays: 15,000-30,000 cells.
- Port only the two self-contained numeric kernels first: the chemistry fields (diffusion, advection) and the flow field. Measure.
- Maths functions may not round the same way as in JavaScript, so results may not be bit-identical. If they aren't, this is a behaviour change: stop and ask the owner before going further.

**E5. GPU.** Research note only: what a WebGPU sim would cost and what it would give up (runs identical across machines). No code.

## Phase 3: genetics and major transitions (after A1; owner decisions first)

- **G1. Pleiotropy.** Design note first (item 1d of the v4 plan).
- **G2. Recombination.** The owner said "no gene transfer for now"; ask before starting.
- **G3. Division of labour in colonies.** Members of a colony specialise (feeding, reproduction). The step toward multicellular life. Design note first.

## Who owns what

| Area | Owner | Others |
|---|---|---|
| `src/abiogenesis/bio/`, `sim/feeding.ts`, `sim/food.ts`, `sim/predation.ts`, `env/fields.ts` | Lane A | read only |
| `sim/division.ts`, `sim.ts` (class and cell loop) | Lane A; Lane E in Phase 2 | changes go through the owner lane |
| `scripts/`, `src/experiment/`, `docs/EXPERIMENTS.md` | Lane B | others may add a probe file of their own |
| `save.ts`, `runtime/persistence.ts`, `taxonomy.ts`, `taxonomyV4.ts`, `lineage.ts`, `sim/load.ts` | Lane C | Lane A asks C for save-format changes |
| `src/wallpaper/`, `src/render-gl/`, `runtime/snapshotCodec.ts`, `runtime/extensions/` | Lane D | Lane A asks D for codec changes |
| `state.ts`, `liveSettings.ts`, `tests/v4-off.ts`, `tests/core-tests.ts` | shared | additive edits only (a new field, setting or test line), merged one at a time |
| `docs/PROGRESS.md` | shared | append only |

## Order and dependencies

```
F1 -> F2 -> F3
            |-> A1 -> A2, A3, (A4)
            |-> B1 -> B2 -> B4;  B1 + A1 -> B3
            |-> C1 -> C2 -> C4;  C3
            |-> D2, D3, D5, D6;  C2 -> D1;  D4
A1 landed -> E1 -> E2 -> E3, E4;  E5 any time
A1 landed -> G1, G2, G3
```

Merge order when several finish together: C before D (D1 reads C2's records), A before B3 (validation measures the final ecology), everything before E2.

## Decisions the owner must make

1. Commit the food-web working tree (F1).
2. Producer-first as the terrain default, once A1 passes.
3. A new terrain variant with a separate sunlit habitat (A4).
4. CPU budget for idle catch-up (D4).
5. Sim at 20-30 ticks a second with interpolation (E3).
6. Giving up bit-identical runs for WebAssembly speed, if E4 needs it.
7. Recombination (G2).

## What "next level" looks like when this is done

- A fresh world grows from one chemical feeder into producers, grazers, hunters and cross-feeders, and the validation suite shows it obeys textbook ecology.
- Any result can be reproduced from a config file, with a phylogeny and time series to show for it.
- The wallpaper runs for a year without growing, remembers what happened, and can tell you about it.
- It holds several times more cells at real time, and evolves while you are away.
