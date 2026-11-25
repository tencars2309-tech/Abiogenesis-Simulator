# Next-round brief (review of 2026-11-23)

For the orchestrator. This is the outcome of a focused review of `feat/terrarium-terrain` (HEAD `32fa3c2` plus the uncommitted changes of 2026-11-21). Read `docs/HANDOFF.md` first; its rules all still apply.

**What was reviewed:** the ecology and heredity rules behind the open "no lasting specialists" problem, and the uncommitted diff (about 420 lines). Evidence came from the code, `docs/EVOLUTION_REVIEW.md`, `docs/PROGRESS.md` and existing run logs in `runs/eco` and `runs/arms`. No new evolution runs were made.

**What was not reviewed:** the renderer, the worker and save format, Lively packaging, and most of `sim.ts`. Treat those as unreviewed, not as clean.

**Baseline:** `npx tsc --noEmit` clean; `node scripts/run-core-tests.mjs` 89 of 89 pass (golden flow and v4-off hash included).

Each finding is marked **verified** (traced in the code or shown by an existing run) or **suspected**.

## Work packages, in priority order

### NR-1. Fix the shape of the specialist trade-off (the main ecology problem)

**Finding (verified by the formula):** the "specialist advantage" in `deriveTraits` (`src/abiogenesis/bio/heredity.ts:726-734`) rewards mixed feeders, not specialists, at the default 0.35.

Each pathway is multiplied by `1 − λ × (sum of the others)`. Take a place where grazing and a chemistry each pay about the same at full strength, G:

| Cell | Income |
|---|---|
| Pure grazer (graze 1) | 1.0 G |
| Pure specialist (chemistry 1) | 1.0 G |
| Both at full strength | (1 − λ) + (1 − λ) = **1.3 G** at λ 0.35 |

A cell with everything out-earns either specialist wherever λ < 0.5. Enzyme upkeep doesn't change that: `ENZYME_UPKEEP × strength²` is about 3% of a grazer's income. This matches what the runs show: every chemistry or light cell keeps grazing, and worlds drift to mixed feeders.

Turning λ up doesn't fix it, because the penalty lands on the wrong party. A weak new pathway (0.1) on a full grazer works at `0.1 × (1 − λ)`: 65% at λ 0.35, 30% at 0.7, nothing at 1.0. The incumbent grazing loses only `λ × 0.1`. So a higher λ protects specialists that already exist but closes the gradual road to them. The invasion test agrees: injected specialists hold or spread, yet none arise unaided.

**Change:** replace the cross-penalty with a shared budget. A cell's feeding machinery is one pool; each pathway works at its share of it:

```
total = graze + chemolith + photo + osmotroph + engulf
scale = total <= 1 ? 1 : 1 / total^a          // a = "specialization" setting, new default 1.0-1.3
effective_k = strength_k × scale
```

Why this shape:
- A weak new pathway works at nearly full value (0.1 on a grazer gives 0.091 at a = 1). The cost is spread over everything the cell does, so the newcomer isn't crushed.
- At a = 1, adding a pathway is neutral where the two resources pay the same, and pays only where the new resource is richer. That is the selection gradient the owner asked for.
- At a > 1 a full generalist earns less than a specialist (a = 1.3: 0.81 G against 1.0 G), so mixed feeding is a transitional state, not the end state.
- Grazing can then be traded away by small steps, because losing grazing strength raises every other pathway's share.

It is biologically grounded: a cell's protein budget is finite, and expressing one enzyme system displaces others.

Keep as they are: `grazeEfficiency`'s engulfing costs, the symbiont rule (a kept symbiont works at full strength, outside the budget, which is the real advantage of endosymbiosis), and the plasmid and switching hooks. Check that switching (`expression`) still makes sense under a budget: a regulator that turns a pathway down should free budget for the others.

**Constraints:** behaviour change, so the owner decides the default. The v4-off test pins `specialization: 0.35` and its hash must not change, so add the budget as a new mode (for example a setting `tradeoffShape: "budget"`, terrain default) and leave the old formula reachable.

**Test plan** (`scripts/ecology-probe.mjs terrarium 150000 10000 <seed>`, 4 seeds, food 0.35, viruses on):
1. Old rule at 0.35 (control), budget at a = 1.0, budget at a = 1.3.
2. Success: at 150k ticks at least one seed in two holds 5% or more of cells whose grazing strength is below 0.5 and that earn most of their income from one chemistry or light; particles fall below 80% of income; no population collapse.
3. Rerun the invasion test (`runs/tmp/invasion-probe.mjs`) to confirm specialists still hold once present.

### NR-2. Give specialists a place where grazing doesn't pay (suspected; do after NR-1)

A dead cell returns about 60% of its energy as food particles where it dies, so particulate food follows cells into every habitat. Run K showed this: cutting vent food 80% cut grazer income only a third. A light-feeder on the sunlit shelf is surrounded by the remains of its neighbours, so grazing never stops paying there.

Measure before changing anything: per habitat (shelf, smoker mound, trench, alkaline terrace), the share of grazing income that comes from recycled particles against fresh vent food. If recycling dominates away from the vents, the lever is `foodDissolveRate` for detritus specifically (dead matter dissolving to carbon faster than vent particles do). That would also raise dissolved carbon, the one pathway the invasion test found does not pay anywhere.

### NR-3. Escape by speed has a cliff (verified in code; consistent with 2 of 6 runs)

`escapeFactor` (`src/abiogenesis/sim.ts:3965-3972`, added in the uncommitted diff):

```ts
const edge = predatorSpeed > 0 ? preySpeed / predatorSpeed - 1 : 1;
```

A predator with no flagella has speed 0, so any prey with a single weak flagellum gets the full escape (60% of attacks at the default). The first filopodium, the commonest jump on the menu (weight 0.8), is therefore worth most of a top-level defence at once. That breaks the rule that abilities start weak.

`runs/arms/new-s1.log` and `new-s4.log` show it: predator speed 0.00, "fast" defence in 100% of prey, predators stuck at 10-17. The old rules in the same seed gave 34-76 predators (`old-s1.log`). `new-s6.log` shows the race working when predators do swim (3.15 against 3.47).

**Change:** measure the prey's edge against a floor, not against zero: `edge = preySpeed / max(predatorSpeed, REFERENCE_SPRINT) − 1`, with `REFERENCE_SPRINT` near the sprint of a typical one-flagellum founder-size swimmer (compute it with `sprintOf`). A weak swimmer then gets a weak escape from a sessile predator. Add a unit test for the non-swimming predator.

### NR-4. Log and measure the arms-race rules

The uncommitted diff adds three behaviour changes that appear in no doc:
- `evasionStrength` 0.6 (escape by speed);
- `wallDrag` 0.15 (walls slow swimming, in every world including classic);
- `lyticBreachLevelUpChance` 0.02 to 0.06, with saves at exactly 0.02 silently moved to 0.06.

`runs/arms/` has six "new" and three "old" logs but `docs/PROGRESS.md` and `docs/HANDOFF.md` say nothing. Write the PROGRESS entry with those numbers after NR-3, including the fact that three worlds ended at 700-880 cells at 120k ticks against a cap of 2,500 (`new-s3`, `new-s4`, `new-s6`; `old-s3` is identical to `new-s3`, so it isn't caused by the new rules). Find out why those worlds are small.

### NR-5. Commit the work

`feat/terrarium-terrain` has one commit; everything since 2026-11-20 is uncommitted and the branch is not on GitHub. The folder is on OneDrive, which has already produced conflict copies of source files once (the "SPITsmith" files). Ask the owner for a commit and a push before the next round starts.

### NR-6. Second review pass (when there is budget)

Not covered here, in order of value:
1. Sim core determinism and save/resume across the v3 and v4 fields (`sim.ts`, `save.ts`).
2. Worker, snapshot codec and persistence, including data loss on reload.
3. Lively: properties against handlers, and a real test in Lively (still never done; the lab pane's mouse and keyboard forwarding is unknown).
4. Renderer: GPU resource leaks and lost-context recovery for an all-day wallpaper.

## Smaller findings

| Where | Kind | Finding |
|---|---|---|
| `heredity.ts:750-754` (`deriveTraits`) | risk, verified | `delete cell.features.cellWall`, `.carnivorous`, `.lyticBreach` run on every trait change. The handoff bans `delete` on cells for speed; `features` is a sub-object read in the predation and movement loops, so the same shape problem may apply. Measure with `scripts/sim-bench.mjs` after switching to `undefined` assignment (check every `in`/truthiness test on those fields first). |
| `sim.ts` `normalizeLoadedSettings` | design, verified | Settings equal to an old default (`abiogenesisRate === 1/4000`, `lyticBreachLevelUpChance === 0.02`) are rewritten on load. An owner who chose those values in the lab loses them. Acceptable, but say so in the lab hint or version the settings instead. |
| `features.ts` `areFamily` | fine, verified | Family check is correct for the stated rule (shared ancestor within 8 generations; founders and pre-fix saves have none and are treated as unrelated). Cost is 64 comparisons at worst and only for predator-on-predator candidates. |
| `sim.ts` `seedProtocells(spot)` | fine, verified | The random start arrives as a command argument, so a run is still reproducible from its commands; the classic path draws the same number of values from the main stream with or without `spot`. |

## Do not touch

- `tests/golden-flow.ts` and its hash; `src/world/classicGeometry.ts`.
- The v4-off hash `977908ea...` (pin new settings off in `tests/v4-off.ts`, as the uncommitted diff does).
- Owner rules in `docs/HANDOFF.md`: abilities evolve from weak beginnings; no owner feature is capped or deleted to solve a problem (make it a lab control); speed work is exact; new systems use their own random streams.
