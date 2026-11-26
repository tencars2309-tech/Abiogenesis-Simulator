# Handoff: the food web is upside down (why specialists never arise)

Written 2026-11-25 for the next model taking this on. This is the project's central open problem in evolution and ecology. The owner expects it to need a real overhaul of the sim, not another tuning pass. Read `docs/HANDOFF.md` first: its rules all apply. The last two entries in `docs/PROGRESS.md` hold the measurements summarised here.

## The problem in one paragraph

The owner wants the terrarium to show what happened on Earth: one protocell at an alkaline vent gives rise to many ways of life. Some cells make food from vent chemistry, some from light, some eat what others make, some hunt. In every run so far, worlds end as grazers with a few mixed feeders and predators. Lasting chemistry or light specialists never form. Across a dozen rounds of tuning, specialists made up at most 0.5% of cells, and food particles stayed at 76-95% of all income.

## Diagnosis: what the sim is missing

**1. Vents hand out food; real vents hand out chemistry.** Vents, emitters and seeps spawn food particles, clouds and haze (`spawnFood`, `src/abiogenesis/sim.ts:1960`; `createVentFoodParticle` :2343, `createEmitterFoodParticle` :2287, `createBottomSeepFoodParticle` :2168). Grazers eat that directly, so grazing is effectively the primary production. On real vents, organic matter exists only because organisms fixed it from H2, H2S, CO2 and Fe. Producers come first and consumers live off them. Here, making your own food competes against an unlimited free lunch, and it loses.

**2. The founder is a grazer, which runs against the theme.** Founders start with pathways `[1, 0, 0, 0, 0]` (grazing only; `createFounderCell`, sim.ts:6345; `ENZYME`, `bio/heredity.ts:47`). Spontaneous origins start the same way. The alkaline-vent origin hypothesis the project is themed on (Lane, Martin, "Lost City") has the first cells as H2/CO2 autotrophs, with heterotrophy arriving later.

**3. Energy is the only currency.** A cell needs nothing but `energy`, so whichever source pays most per tick wins everywhere. Real cells also need carbon (and N, P, Fe). The real advantage of chemosynthesis and photosynthesis is fixing your own carbon, which matters most where organic carbon is scarce. When different places are limited by different resources, different specialists win in each (Tilman's resource-ratio theory). A single currency can't produce that partitioning. Note that chemosynthesis in the sim creates no organic carbon: `metabolize` (`bio/metabolism.ts:146`) only consumes R and O. Producer biomass reaches consumers only as particles when a producer dies (`releaseDetritus`, sim.ts:3699). Light leaks a little carbon (`photoCarbon` 0.01).

**4. The places where grazing doesn't pay are tiny and leaky.** In reality, light-feeders got the whole sunlit ocean, far from any vent. Here the sunlit shelf holds 20-140 cells beside the food streams. It is probably refilled by grazers drifting in faster than selection can act (not tested).

**5. Scale.** About 2,500 cells and about 150 generations in 150k ticks. Small, slow advantages are lost to drift. This makes 1-4 worse but does not explain them.

## Evidence (all measured; logs under `runs/`)

| What was tried or measured | Result | Where |
|---|---|---|
| Shape of the specialist trade-off (old cross-penalty vs shared budget at a = 1.0 and 1.3), 4 seeds x 150k | True specialists peaked at 0.0-0.5% under every rule (target 5%) | `runs/eco/NR1-*`, PROGRESS 2026-11-25 |
| Invasion test: inject 10% specialists | They hold or spread: light 13-21%, chemosynthesis 2-5%. They are fit once present but never arise | `runs/eco/inv/`, `scripts/invasion-probe.mjs` |
| Less vent food (run K: 0.6 / 0.35 / 0.2) | No specialists; cutting vent food 80% cut grazer income only a third | `docs/EVOLUTION_REVIEW.md`, "Vent food and the invasion test" |
| Recycled detritus as a hidden subsidy (NR-2) | Not the cause: dead cells supply 3-8% of grazing on the mound and terrace, 19-36% in the trench. Fresh vent food dominates | `runs/recycle/`, `scripts/recycle-probe.mjs` |
| Income per unit of pathway strength per 1,000 ticks (median, 90th percentile) | Grazing 3-20 (45-150) where food streams run, 0-3 on the shelf; chemosynthesis a steady 2-5; light about 6.5 on the shelf, under 1 elsewhere; dissolved carbon 1-7. Base metabolism is about 2.5 | `scripts/payoff-probe.mjs` |
| Division bias against non-grazers? | None: `canDivide` (sim.ts:3841) needs only full energy. `foodEatenSinceDivision` drives the drawn size, not division | code |

The key number: a full-strength chemistry specialist earns about twice its upkeep. A grazer in a vent food stream earns several to fifty times its upkeep. No trade-off shape can overturn that.

## Directions, from cheapest to deepest

None of these has been tried. Each needs the owner's say before it becomes a default (see "Owner decisions").

**A. Producer-first world (cheapest test of the diagnosis).**
- Founders and spontaneous origins start as weak chemolithotrophs: H2 at the alkaline pores is the `R` field, which is high on the terrace, about 1.36 in the flange pool.
- Vent food drops to a trickle (`foodSupply` about 0.05; the lab control is "Vent food"). It stands in for scarce abiotic organics.
- Grazing has to arise through the jump menu (`JUMP_WEIGHTS`, heredity.ts:134; the "pathway" jump), feeding on producer detritus and leaked carbon.
- Producers should leak some organic matter (dissolved C, or exudate particles) so that heterotrophs have something to evolve onto.
- Calibrate `METABOLISM.chemolithRate` and the yields (metabolism.ts:27) so a weak founder at a pore survives and grows.
- If producers alone can't support a world, that points to B.

**B. A second currency: carbon.** This is the real overhaul.
- Cells need biomass carbon as well as energy to divide.
- Autotrophs fix carbon from CO2 (abundant) at an energy cost; heterotrophs get it cheaply from food.
- Vent "food" becomes a small abiotic organic supply that early life can deplete.
- Producers then win wherever organic carbon is scarce, and grazers win where producers are dense. That is real niche partitioning.
- Costs: a new per-cell field (it must go through `shapeProtocell` and the three factories; see the HANDOFF rules on cell shape), save format and migration, codec if it is drawn, and probes. The `C` environment field (`ENV_C`, env/fields.ts:84) already exists and could carry dissolved organics.

**C. More than one limiting nutrient** (for example a nitrogen or iron field). Habitats limited by different things favour different specialists. Do this only after B.

**D. Geography.** Make the lit habitat large and separate from the vent food streams (or let dispersal into it be limited), so light-feeders have room where grazing fails entirely.

**E. Scale.** More cells or faster generations. This is a sim-speed question (HANDOFF, "Sim speed"), and every speed change must be exact.

## Constraints (from HANDOFF; do not break)

- **Abilities evolve, never built in.** New abilities arrive weak through the jump menu and grow by small steps. Swapping which pathway founders carry (A) changes what is innate, so ask the owner first.
- **Don't cap or delete an owner feature** to solve a problem; make it a lab control.
- **Classic flow is frozen** (`tests/golden-flow.ts`; don't edit `src/world/classicGeometry.ts`). New behaviour goes behind settings or a new mode. The terrain default is the owner's call.
- **v4-off hash `977908ea...` must not change.** Pin any new setting off in `tests/v4-off.ts`, as earlier rounds did.
- **New subsystems use their own random streams.** Same seed gives the same run, and save then load continues identically.
- **Speed work is exact** (`node scripts/sim-bench.mjs --ticks 400`: the state hash must not change).
- **Cells:** never `delete` a cell field; create cells only through the factories ending in `shapeProtocell`; never index an object by a string from a save in hot code. Call `deriveTraits` after any heritable change.
- **This is a wallpaper.** A fresh world starts from one cell and must look alive within minutes. A producer-first world that grows slowly needs an answer for that (seeding, rates).

## Owner decisions to get before building

1. Can founders start as chemical feeders instead of grazers (A)? This fits the alkaline-vent theme, but it changes the innate ability.
2. Is a second currency (B) acceptable? It is the biggest change: new cell state, saves and probes.
3. Should the producer-first world be a new mode (a lab choice), or the terrain default once it works?
4. How slow can a fresh world be to show visible life?

## Tools that already exist

```
npx tsc --noEmit
node scripts/run-core-tests.mjs                          # 90 tests, ~2 min (golden flow + v4-off hash)
node scripts/ecology-probe.mjs terrarium 150000 10000 <seed> [founders]
    # EP_SETTINGS='{"k":v}', EP_SAVE=<file>; prints "true specialists" (grazing < 0.5,
    # > half of own income from one chemistry), income by source, ways of life, where cells are
node scripts/payoff-probe.mjs <save.json> [ticks]      # income per unit of each pathway, per habitat
node scripts/recycle-probe.mjs <save.json> [ticks] [every]   # grazing income: detritus / vent / snow / clouds
node scripts/invasion-probe.mjs <chemoSpec|photoSpec|osmoSpec|...> [warmup] [follow] [seed]
node scripts/nr1-summary.mjs runs/eco/<logs>           # one line per run: lows, predators, specialists, particle share
node runs/tmp/strategies.mjs <seed> <ticks> <every>     # predator-prey defences
                                                        # (caveat: "fast" is wrong when predators have speed 0)
node scripts/sim-bench.mjs --ticks 400                  # speed and exact state hash
```

The probes in `scripts/` are tracked by git. Everything under `runs/` (logs, saved worlds, `runs/tmp/strategies.mjs`) is gitignored and exists only on the owner's machine.

`sim.incomeByCell` (diagnostics only; set it to a `Map` and it collects each cell's income as [grazing, chemolith, photo, osmotroph, prey]) is proven not to change a run. Saved 150k-tick worlds for each rule are in `runs/eco/NR1-*.json`, and 300k-tick worlds are in `runs/eco/Q-full-s*.json`.

## Suggested success test

Several seeds, from one founder, 150k-300k ticks, terrarium:
- At least three ways of life (producers on chemistry or light, grazers, predators), each holding 5% or more of cells for 50k ticks or longer.
- Producers supply a large share of the energy entering the food web, and grazers live mainly on biotic food (detritus and exudate), not abiotic vent food.
- No population collapse; predators stay a minority.
- All abilities still evolve from weak beginnings.

## Also open (related, not this task)

- **Predator booms.** Since the 2026-11-21 changes (the kin rule and the arms-race rules), predators peak at 36-189 and worlds fall to 230-1,400 cells before recovering, against 5-13 predators and lows of 850-1,290 before. A/B showed the NR-3 escape fix is not the cause. A food web rebuilt from producers changes all of this anyway, so re-measure it afterwards.
- **Pathway budget.** It exists as a lab setting (`pathwayBudget`, off by default). It is harmless but was not shown to help. Revisit it once the food web is fixed, because the trade-off shape matters only where payoffs are close.
