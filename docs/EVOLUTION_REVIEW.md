# Evolution and cell features: original vs current

Written 2026-11-18 as the groundwork for the evolution and ecology update. All numbers are from the code; line references are to the commit or file named.

## What was reviewed

| Version | Where | What it is |
|---|---|---|
| **Original** | `c451919` (July backup) and `b31e2b8` (owner checkpoint, 17 Nov) | One design. Between the two, `features.ts`, `taxonomy.ts` and `state.ts` are identical; `sim.ts` gained a seeded RNG, safer loading and same-tick death fixes, and **no evolution rule changed**. |
| "SPITsmith" files in `b31e2b8` | `*-SPITsmith.ts`, now in `archive/spitsmith/` | **Not a separate design.** `SPITsmith` is this PC's name; they are OneDrive conflict copies. Their only evolution difference is one line (an orientation fallback that avoids a random draw). Their newer `state`/`taxonomy` code (save determinism, species-archive compaction) was ported in during the upscale. |
| Legacy grid sim | `src/simulation.ts` in `b31e2b8` (removed in WP-72) | An older, simpler model: 12-value genome (photosynthesis, nutrient uptake, speed, chemotaxis, dormancy...), budding, age death, six preset "species". Never connected to the vent world. |
| **Current** | working tree on `feat/terrarium-terrain` | The genome rewrite (WP-40 onward) plus terrarium traits. |

## The two designs in one paragraph each

**Original: the phenotype is the genome.** A cell is its traits. Every division nudges size, the 16-point membrane (which drives about 12 physical and economic parameters through `computeMorphology`), buoyancy and colour. Discrete abilities arrive through an **evolutionary jump** (0.008 per daughter) that picks from a weighted menu, and through **level ladders** that climb and decay a little every division. The movement trait carries its own heritable mutation rate, so evolvability itself evolves. Costs fold into the division threshold, so every expensive trait slows reproduction. There is no sensing, no behaviour, no chemistry and no population cap; density is limited only by food.

**Current: genes express a phenotype.** A cell carries an ordered list of up to 32 genes of 15 kinds. Point mutations tune values, duplication and de novo creation add genes (the "jumps"), deletion and silencing remove them. A gene is expressed into the same phenotype fields the original used (`features.movement`, `cellWall`...), so the renderer and predation code still speak the original's language. On top sit a metabolism with five pathways reading chemistry fields, a small neural controller, colonies, symbiosis, gene transfer, holdfast and burrowing, a crowding cost, and spontaneous origins at pores.

## Original system (`b31e2b8`)

### Machinery

- **Inherited state:** `baseSize`, `buoyancy`, `membrane` (16 radii), `colorGenome`, `features` {movement, carnivorous, cellWall, lyticBreach}, `parasiteLevel`, `parasiteResistance`. Morphology is recomputed from membrane and size.
- **Division:** at `energy >= maxEnergy`, where `maxEnergy = max(100, 100 × predator × shape multipliers + 25/wall or breach level + 18/parasite level + 8/resistance level)`. Each daughter gets a fixed 50 energy, so everything above 100 is the price of the traits.
- **Every division:**
  - size ±5–10%
  - membrane: 1–4 points ±0.03–0.08, neighbours follow
  - colour drift
- **With probability 0.18 (`baseMutationRate`):**
  - buoyancy ±0.03
  - all movement parameters: flagellum angle and force, adding (0.018+) or removing (0.012+) a flagellum, interval, heading drift, jitter, tumble chance and strength, the rhythm pattern, and **the trait's own mutation rate** (0.01–0.16)
  - cost-efficiency drift on predator, wall and breach
- **Jump, 0.008 per daughter, weighted menu (`features.ts:70`):**

  | Pick | Weight |
  |---|---|
  | movement (gain, or +1 flagellum) | 0.8 |
  | rhythmic beating (needs ≥2 flagella) | 0.18 |
  | parasitism +1 level | 0.006 |
  | carnivory **toggle** (gain, or lose it) | 0.002 |

- **Level ladders (per division):**

  | Trait | Arises | Up | Down | Max |
  |---|---|---|---|---|
  | carnivory level | jump | 0.0133 | 0.04 | 5 |
  | cell wall (prey only) | 0.002 | 0.06 | 0.06 | 5 |
  | lytic breach (predators only) | 0.002 | 0.02 | 0.06 | 5 |
  | parasite level | jump | 0.025 | 0.04 | 3 |
  | parasite resistance | 0.002 | 0.05 | 0.05 | 3 |

  Most ladders drift down, so high levels persist only under selection.
- **Exclusions:**
  - carnivore ⇒ no wall, no parasitism
  - breach only on carnivores
  - movement can shrink to one flagellum but never vanish
- **Speciation:** a daughter founds a species when it gains movement, carnivory, rhythm or parasitism, or when its weighted trait distance from the species prototype exceeds 1.5 (after 3 generations, with a parent species that peaked at 6 or more cells). Names are a colour word plus a role (Hunters, Siphoners, Rhythm Swimmers, Twitchers, Bottom Grazers...).
- **Selection:** starvation, movement cost, predation, drifting off screen. No cap, no age, no crowding cost.
- **Origin:** none; the world is seeded (default 8 founders).
- **Lab:** upgrade particles (Movement, Rhythm, Predator, Parasite, Shell, Jaw) that a cell claims on contact, plus seed buttons. They only force what evolution can also produce.

### Features by category (original)

| Group | Feature | How it evolves | What it does |
|---|---|---|---|
| Body | size | continuous, every division | reach, drag, sinking, swim penalty; predators must be bigger |
| Body | membrane shape → morphology | continuous, every division | feeding efficiency 0.72–1.45, capture radius, drag, stability, contact reach, swim/turn efficiency, division ×0.96–1.36, upkeep ×0.96–1.32: a real feed-vs-cost trade-off |
| Body | buoyancy | continuous (p 0.18) | sink rate 0.035–0.21: water column vs seabed deposits |
| Body | colour genome | continuous, neutral | lineages drift visibly; a gained jump forces a ×4 shift |
| Movement | flagella (count, angle, force) | jump to gain, then continuous; ±1 flagellum as small steps | real thrust vectors with torque, pulses every 30–600 ticks |
| Movement | beat style (interval, drift, jitter, tumble) | continuous (p 0.18) | swimming character; "Twitchers" vs "Swimmers" |
| Movement | rhythmic beating + pattern | jump (needs ≥2 flagella); pattern continuous | one flagellum per beat following an evolved sequence: cheaper, can steer |
| Evolvability | movement mutation rate | continuous | evolvability evolves |
| Predation | carnivory 1–5 | rare toggle jump; level ladder | obligate predator; eats smaller cells, and lower-level carnivores |
| Predation | lytic breach 1–5 | levelled ladder | eats walls up to its level |
| Defence | cell wall 1–5 | levelled ladder | immune to predators with lower breach |
| Parasitism | parasite 1–3 | jump; level ladder | drains the best nearby host, 65% efficiency, still feeds |
| Defence | parasite resistance 1–3 | levelled ladder | graded drain reduction |
| Sensing, behaviour, colony, metabolism | none | none | movement is a random walk; one food currency |

### Ecology (original)

- **Energy input:** emitters only:
  - 8 pulsing vents with eruptions
  - 9 secondary emitters
  - 13 bottom seeps
  - optional marine snow
- **Food forms:**
  - floaty and dense particles (12 energy each)
  - clouds, formed only above 3,000 particles
  - chemical haze
  - a never-decaying floor deposit
- **The one real niche axis is vertical:** buoyant cells ride the plumes, sinking cells graze deposits.
- **Habitat zones** shape food flow; cells feel them only through the current.
- **Two inconsistencies:**
  - Cloud energy enters at face value while particles count ×12, so merging food into clouds cuts its worth about 12×.
  - Haze uptake removes only a quarter of what the cell gains.

## Current system (working tree)

### Machinery

- **Genome:** ordered genes, at most 32.
  - **Essential**, never lost or copied: body [size, buoyancy], membrane [16], mutator [rate ×0.2–4], receptor [16-bit id].
  - **Optional:** flagellum, motor, enzyme, wall, breach, parasite, resistance, adhesion, detox, burrow, controller.
  - **Founder genome:** the four essentials plus a graze enzyme at efficiency 1.
- **Mutation per daughter (`genome.ts:78-86`, scaled by the mutator gene and the lab sliders):**

  | Kind | Rate | Size |
  |---|---|---|
  | point mutation, per gene | 0.12 | size ×(1±6%), buoyancy ±0.03, enzyme efficiency ±0.05, wall/parasite/resistance ±0.35 level, adhesion ±0.08, burrow ±0.07, controller weights ±0.25 at 15% each |
  | pathway switch (inside an enzyme mutation) | 0.06 | new pathway, efficiency capped 0.15–0.25 |
  | **duplication** (a jump) | 0.012 | copy of a random non-essential gene, plus one point mutation |
  | **de novo** (a jump) | 0.0025 | a weak new gene, picked from the menu below |
  | deletion | 0.012 | — |
  | silencing toggle | 0.004 | — |

  The de novo menu (`genome.ts:349`):

  | New gene | Share |
  |---|---|
  | flagellum | 30% |
  | enzyme (random pathway, 0.08–0.2) | 22% |
  | wall | 14% |
  | resistance | 10% |
  | parasite | 6% |
  | adhesion (already a holdfast) | 5% |
  | controller | 5% |
  | burrow (already a burrower) | 4% |
  | detox | 4% |

- **Other gene flow:**
  - horizontal gene transfer: 1/30,000 per cell-tick, from the nearest touching cell
  - endosymbiosis: on engulfment, the host keeps the prey's most novel pathway at 80%, up to 3 symbionts
- **Costs:**
  - upkeep: allometric (size^2.25) plus a per-gene charge, plus enzymes at 3.5e-4·efficiency², plus each feature's upkeep
  - division threshold: ×(size/3.7)²
  - crowding: multiplies upkeep by `1 + 1.5·(N/2500)^4`
  - buried cells use their own mud crowding
- **Division:** at `energy >= maxEnergy`. The trait surcharge is spent and daughters get about 50 each (as in the original).
- **Speciation:** unchanged from the original. It still uses the original trait vector, which has no enzymes, holdfast, burrow, controller, wall or symbionts.
- **Milestones and eras:** swimmers, predators, armour, brains, parasites, chemosynthesis, light, holdfasts, burrowers, colonies, symbionts, oxygen, predator–prey cycles, epidemics, mass extinction, radiation.
- **Selection:**
  - starvation
  - movement cost
  - predation (graded odds now, not 0/1)
  - drift-off
  - oxygen toxicity
  - crowding
- **Origin:** spontaneous origins at alkaline pores (1/4,000 per tick); one seeded founder.

### Features by category (current)

| Group | Feature | How it evolves | What it does | Drawn |
|---|---|---|---|---|
| Body | size, buoyancy, membrane | continuous (point) | as in the original, plus size-scaled upkeep, division and chemistry income | yes |
| Body | mutator | continuous | scales every mutation rate | no |
| Body | receptor | continuous (bit flips) | lock that parasite keys must match within 4 bits | no |
| Movement | flagella | **jump** (de novo, then duplication up to 6), force tuned | thrust pulses, gated by the controller | yes |
| Movement | motor: beat style, rhythmic pattern | **lab only**: no de novo path, so natural swimmers all use default beat settings | rhythm, interval, tumble | rhythm flag |
| Metabolism | graze | founder default; tuned | eats particles, clouds, haze, deposits; 2% leaks as dissolved carbon | guild hue |
| Metabolism | chemolith | **jump** (de novo or duplicate + switch), tuned | R + oxidant at the redox interface, ambient oxidant 0.08 | guild hue |
| Metabolism | photo | jump, tuned | light → energy, releases O and C | guild hue |
| Metabolism | osmotroph | jump, tuned | dissolved carbon | guild hue |
| Metabolism | thermal optimum (per enzyme) | continuous | income falls away from the vent temperature it suits | no |
| Predation | engulf → carnivory 1–5 | jump (usually a switched graze copy), level = efficiency × 5 | graded odds by size ratio and wall gap; 55% digested, rest detritus; costs grazing (penalty 1.5) | spiky rim, magenta |
| Predation | lytic breach | **lab only**: no de novo path | offsets wall level | dense tier only |
| Defence | cell wall 0–5 | jump, then levels by point mutation | lowers predation odds; ≥3 levels over breach = immune | double rim |
| Defence | parasite resistance 0–3 | jump, then levels | graded drain reduction | no |
| Defence | detox | jump, tuned | O tolerance; **never pays** (O stays far below tolerance) | no |
| Parasitism | parasite 0–3 + key | jump, then levels; key bit flips | drains a matching host | specks; no tether |
| Behaviour | controller (14→6→5 recurrent net) | **jump**, then weights tuned | senses food, light, threat, prey, energy, contact, depth, flow, chemistry; drives thrust, turning, buoyancy, holdfast release, strike | indirectly (beat) |
| Social | kin adhesion / colonies | continuous; bond at ≥0.25 | colonies up to 32, energy sharing at ≥0.6, √n size against predators | bridges |
| Environment | holdfast | **jump** (works at once), tuned | clings to walls and ceilings in a current up to its grip | stalk |
| Environment | burrow | **jump** (works at once), tuned | sinks into sediment, refuge, buried feeding | silt-tinted |
| Environment | mats | emergent from anchored cells | raise the seabed (up to 60 px) | crust |
| Symbiosis | symbionts | event only (engulfment) | adds a pathway at 80% | tinted dots |

### Ecology (current)

- **Energy sources:**
  - **Original food system, kept:** vent, emitter and seep particles; clouds; haze; deposits.
  - **New food:** marine snow (seasonal), detritus from dead cells.
  - **Chemistry fields:**
    - T and R come from vents and seeps
    - O comes only from the surface and sides
    - C comes from leaks, lysis, photosynthesis and decay
  - **Light:** day/night cycle, with shade under ledges and a faint glow at smoker mouths.
- **Terrarium places:** sunlit shelf, cliff cave, smoker mound, anoxic trench with cold seep, alkaline terrace, two sediment vents, pores as refuges.

| Niche | Exists | Reachable by evolution today |
|---|---|---|
| grazing | everywhere | yes: founders, 94–99% of cells |
| predation | everywhere | yes, too easily (see weaknesses) |
| chemosynthesis | vent plumes | in principle; enzyme means stay 0.002–0.008 |
| photosynthesis | shelf, smoker mouths | barely: light is low, and the shelf was not reached from one founder in 24k ticks |
| osmotrophy | wherever C collects | unmeasured; C has no built-in source |
| oxygen tolerance | — | dormant: O never rises (no phototrophs) |
| holdfast on walls in current | rock faces | yes (seen: 93–184 holdfasts) |
| burrowing | sediment | persists once seeded; not seen to arise |

## Side by side

| Group | Original | Current | Change |
|---|---|---|---|
| Body shape → economics | membrane drives 12 coupled parameters | same | kept |
| Size, buoyancy | continuous | continuous, plus allometric costs | richer |
| Movement origin | jump (weight 0.8 of jumps) | de novo flagellum | kept |
| Beat style (interval, tumble, drift) | evolves | **frozen at defaults** (no natural motor gene) | **lost** |
| Rhythmic beating | jump | **lab only** | **lost** |
| Evolvable evolvability | per-trait mutation rate | genome-wide mutator gene | kept, generalised |
| Feeding | one currency, shape-tuned | five pathways on chemistry fields | new; mostly unused |
| Carnivory | rare toggle (1.6e-5 per daughter), reversible, levels drift down | falls out of an enzyme switch; about half of switched graze copies are instant level-1 predators | **much easier**; carnivory creep |
| Lytic breach | levelled ladder | **lab only** | **lost** |
| Cell wall, resistance, parasitism | levelled ladders that decay | levels by ±0.35 point steps; no built-in decay (only deletion) | changed: no downward drift |
| Arms-race exclusions | carnivore ⇒ no wall, no parasite | same, enforced at expression | kept |
| Behaviour | none (random walk) | neural controller | new |
| Colonies, symbiosis, HGT | none | yes | new |
| Terrain traits | none | holdfast, burrow, mats | new |
| Speciation | trait distance + innovations | the same vector, blind to all new traits | **stale** |
| Population limit | food only | crowding cost, soft cap 2,500 | new |
| Origin of life | seeded | spontaneous at pores | new |
| Lab upgrades | particles and seed buttons | still there, written back into genes | kept |

## Problems to address in the update

**Evolution**

1. **Grazers never stop dominating.** New enzymes start weak (0.08–0.2), are split over five pathways, cost efficiency², and start with random thermal optima. Mutation supply and early payoff are both too low for chemosynthesis or light to take hold.
2. **Carnivory is too cheap to evolve and does not reverse.** A graze copy switched to engulf lands at 0.15–0.25, about half the time already a predator. The original's rare toggle and downward-drifting levels are gone. Runs show carnivory at 26–49% while populations fall.
3. **Lost diversity of motion.** Beat style, rhythm and breach have no natural path; every evolved swimmer moves the same way.
4. **No decay pressure on levels.** The original's down-biased ladders made high walls and high predator levels cost something to hold; now a level only goes when its gene is deleted.
5. **Genome size drifts up** (equilibrium about 19 genes by mutation balance alone), and the jump slider raises gains without raising losses.
6. **Taxonomy cannot see the new biology.** A chemolithotroph, a holdfast or a burrower is not a species unless its body also differs; spontaneous origins all join the founder species. Names have no metabolic roles.
7. **Detox is a pure cost** in a world whose oxygen never rises.

**Ecology**

8. **One food currency still feeds almost everything.** Particles are plentiful and grazing has no chemistry cost, so the chemistry pathways compete against free food.
9. **The light niche is nearly empty**: shelf light about 0.15, little reaches the shelf, and nothing carries cells there from the alkaline terrace where life starts.
10. **Dissolved carbon has no source of its own**, so osmotrophy depends on leaks.
11. **The energy-accounting oddities from the original are still there**: cloud energy at face value against ×12 for particles, and haze uptake removing a quarter of what is gained.
12. **Dead settings**: the original's ladder chances (`predatorLevelUpChance`, `cellWall*`, `lyticBreach*`, `parasite*LevelUp/Down`, cost-efficiency steps), `divisionEnergyCost`, `foodToDivide`, `passiveEnergyDecay` and others are declared and never read (no lab control uses them).

**Not drawn yet:** parasite tethers and predator strike cues, resistance, detox, levels beyond a flag, and breach outside the dense tier.

## Decisions for the update

These are the choices that shape the next step. Each has a default I would suggest, but they are yours to make.

1. **How jumps should feel.** Keep the gene machinery (duplication, de novo, transfer) but restore the original's **weighted menu and ladders as the jump layer**, e.g. de novo motor and breach genes, and levels that drift down unless selected. *Suggested: yes.*
2. **Carnivory.** Make the switch to engulf land below the predator threshold, so a lineage must climb to predation, or restore a rare, reversible jump. *Suggested: land below threshold, with a level decay.*
3. **Metabolic niches.** Pick a mechanism to let chemistry and light take hold:
   - (a) make grazing depend on food that is actually scarce away from vents;
   - (b) let new enzymes start nearer their local optimum (thermal optimum matched to where the cell lives);
   - (c) raise chemolith and photo yields in their places;
   - (d) a mix.

   *Suggested: (a) + (b), tested with long evolve runs, nothing scripted.*
4. **Taxonomy.** Add metabolism, holdfast, burrow, wall and controller to the species vector and give metabolic roles names (Chemotrophs, Sun-eaters...). *Suggested: yes.*
5. **Energy accounting.** Fix the cloud ×12 and haze ¼ inconsistencies. This changes how much food the world holds, so it shifts every balance. *Suggested: yes, first, before tuning anything else.*
6. **Dead settings.** Delete them, or wire them to the new ladders from decision 1. *Suggested: wire the ones the ladders need, delete the rest.*

## Evolution v3: as built (2026-11-18)

Owner's direction after reading this review: the gene-list system was the weakest, most frustrating part; bring back the original's gradualism ("minuscule alterations turning the weak filopodia into swimmers through selection"); carnivory should keep growing out of feeding and be able to fade; keep the behaviour controller as it is; no gene transfer for now.

**What changed** (`src/abiogenesis/bio/heredity.ts`):

- **The cell is its genome again.** Daughters copy the parent's traits and mutate them. The gene list is gone. `bio/genome.ts` only reads gene lists from saves of the WP-40 period, and those cells keep exactly the traits they had.
- **Original operators restored:**
  - size ±5–10% and membrane drift at every division; buoyancy ±0.03 at 18%
  - the whole original movement mutation, at 18%: force ±0.02, count, angle, interval, drift, jitter, tumbling, rhythm pattern, and the trait's own mutation rate
  - the wall, breach, parasite and resistance ladders, with their original chances; those settings were dead and are live again
  - the cost-efficiency drift
- **Jump menu.** Each entry's chance per daughter = `evolutionaryJumpRate` × weight × mutator.

  | Ability | Weight | Notes |
  |---|---|---|
  | movement | 0.8 | the original rate: a first weak flagellum, a filopodium, or one more flagellum |
  | rhythmic beating | 0.18 | the original rate |
  | parasitism | 0.006 | the original rate |
  | new feeding pathway | 0.1 | starts at 0.05–0.15 |
  | holdfast | 0.0156 | the rate it had as a new gene |
  | burrow | 0.0125 | the rate it had as a new gene |
  | detox | 0.0125 | the rate it had as a new gene |
  | controller | 0.0156 | the rate it had as a new gene |

- **Continuous traits.** Feeding pathways (step ±0.05), holdfast, kin adhesion, burrow and detox take small steps at 18% once present. They are lost when they drift below 0.01.
- **Carnivory** = floor(engulf × 5). Engulfing appears below the 0.2 threshold, climbs or fades by small steps, and a lineage that drops below 0.2 goes back to grazing (and loses its breach). The grazing penalty is now 1.5 × engulf², so a weak engulfing pathway costs a grazer little.
- **Controller:** unchanged in behaviour: weights nudged on 12% of divisions, lost on 0.3%.
- **Gene transfer** is off by default (`horizontalTransferRate` 0; saves at the old default load with it off). The lab can turn it on; it now copies one ability from a neighbour.
- **Species:**
  - the vector adds chemosynthesis, light, dissolved carbon, holdfast, burrower and controller
  - an established new pathway (0.25 or more), a holdfast or a burrower founds a species
  - new names: Sun-eaters, Chemotrophs, Absorbers, Burrowers, Holdfasts
- **Drawing:** flagellum length, width, wave and brightness follow its evolved force. A weak one is a short, straight, faint spike; a strong one is a long, beating whip. Beat speed follows the evolved interval.

**Measured** (30,000 ticks, 12 founders, 1280×720, seed 1; `scripts/emergence-probe.mjs`; logs in `runs/tmp/em-*.log`):

| Run | Movers | Mean flagellum force | Flagella per mover | Rhythmic cells | Other |
|---|---|---|---|---|---|
| original code (`b31e2b8`), classic | 13% → 55% | 0.10 → 0.14 | 1.2–1.4 | 0–5 | — |
| v3, classic, gene transfer off | 16% → 82% | 0.135 → 0.16 → 0.144 | 1.0 → 1.2 | 1–4 | — |
| v3, terrarium | 1% → 71% | ≈0.10–0.11 | 1.0 → 1.4 | 0–8 | burrowers arose unaided: 31 at 6,000 → 790 (27% of cells) at 30,000 |
| v3, classic, gene transfer **on** (before switching it off) | 95% | — | 2.6 | up to 101 | why it is off |

- Species formation by trait drift matches the original (both about 35 species from about 200 cells in 3,000 ticks; the original produced as many).
- **Not yet arising: predators.** None in any run (same as the original, where a predator needed a 1-in-60,000 jump). Mean engulfing stays at 0.001. Chemosynthesis creeps up (mean 0.008 in classic). This is the next tuning question, together with the ecology work.

## Ecology update: as built (2026-11-19)

Owner's go-ahead on the plan: fix the energy bookkeeping first, make grazing local, tune new pathways to where cells live, make light reachable, give predators a gradual road, judge with long runs. Every step was measured with `scripts/ecology-probe.mjs` (who feeds on what, energy income by source from the new diagnostic `sim.income`, where cells live), 3-4 seeds x 60,000 ticks in the terrarium (logs in `runs/eco/`).

**What changed**

| Change | Where | Classic |
|---|---|---|
| Food from a cloud is worth `foodEnergyValue` per unit, like particles and deposit (was 1, a twelfth) | `absorbFoodClouds` | yes |
| What a cell takes from the haze leaves it (was a quarter: energy from nothing) | `absorbChemicalHaze` | yes |
| A particle is worth exactly its energy (was at least 0.5, so 0.24-0.5 particles paid more than they held) | `absorbFood` | yes |
| Drifting food and clouds dissolve into organic carbon, 0.12% per tick (setting `foodDissolveRate`, lab "Food dissolving") | `updateFood`, `updateFoodClouds` | off (it moves classic's random stream; golden test) |
| A new feeding pathway starts tuned to the local water temperature (setting `localPathwayTuning`) | `mutateHeritable(..., localTemperature)` | yes |
| New-pathway jump weight 0.1 -> 0.5; engulfing picked at a fifth of each chemistry's weight | `JUMP_WEIGHTS`, `ENGULF_PICK_WEIGHT` | yes |
| Chemosynthesis yield 0.09 -> 0.25 | `METABOLISM.chemolithRate` | yes |
| Weak engulfing (0.05-0.2) can swallow a much smaller, unwalled neighbour: bigger prey, better odds and a bigger share as engulfing grows (`SCAVENGE`; setting `scavengeRate`, lab "Weak engulfing") | `tryScavenge` | yes |
| Grazing cost of engulfing: 1.5 x engulf^2 plus 2.5 x (engulf - 0.12) beyond 0.12 (a level-1 predator keeps 74% of its grazing, 0.4 almost none) | `grazeEfficiency` | yes |
| Predators may eat same-level predators that are smaller (was lower levels only) | `canPredatorEat` | yes |
| Specialist advantage: each feeding pathway loses 0.35 of its efficiency per unit of the cell's other pathways (setting `specialization`, lab "Specialist advantage"); a kept symbiont brings its prey's full pathway | `deriveTraits`, `tryEndosymbiosis` | yes |

**Why each tuning number** (measured, not guessed):

- *Supply, not payoff, blocked new feeding.* Baseline: no new pathway established in 3 x 60k ticks (means 0.000); a new pathway arose in ~1 of 1,250 births, split four ways. Full-strength payoffs at the places cells live (`runs/tmp/niche-probe.mjs`, grazing 0.0116 per cell per tick): chemosynthesis median 0.0044, ceiling 0.0066 (oxidant-limited); light median 0.002 but up to 0.06 at the surface; carbon median 0.003, top tenth 0.012. Hence more supply (0.5) and stronger chemosynthesis.
- *Predators took over when hunting was free.* With scavenging, predators arose in 3/3 seeds (baseline 1/3), but a level-1 predator kept ~94% of its grazing; with more pathway supply, level-1 predators replaced the grazers in most seeds (one ended 832 of 834 cells predators after a crash). Rarer engulfing alone did not stop it (run G seed 1); the commitment cost did.

**Measured** (60,000 ticks, terrarium, no day/night; `runs/eco/*-s*.log`):

| Run | Predators | Grazing-only cells | New feeding styles at the end |
|---|---|---|---|
| baseline | 1 of 3 seeds | 98-100% | none |
| A energy fix / B + dissolving / C + local tuning | 1 of 3 each | 96-100% | C: 17 chemosynthesis cells in one seed |
| D + scavenging | 3 of 3 (one takeover) | 0-98% | none |
| H all changes up to the grazing cost | 4 of 4; stable minority (1-4%, 7-9% of income from prey) in 3, rising to 33% in 1 | 67-99% | seed 2: 35 chemosynthesis, 13 light, 45 carbon cells; others 1-11 |

Long runs of H (300,000 ticks = about 1.4 wallpaper-hours; `runs/eco/long-s*.log`) found two more problems. Seed 1 cycled healthily (predators 4-25%, prey 16.5% of income, chemistries came and went), but in seeds 2 and 4 nearly every cell became a level-1 "predator" (prey 0.9% of income in seed 4): only lower levels were edible, so level 1 was a shield. Seed 2 also became a world of mixed feeders (hunters using light, carbon and chemosynthesis together), because extra pathways cost nothing. Owner: "in the real world the trade offs to different life styles usually make omnivory a bit more selective and give specialization advantage". Hence equal-level predation and the specialist advantage.

**Final** (150,000 ticks, 4 seeds; `runs/eco/I-*`, `runs/eco/J-*`):

| Run | Population | Predators (engulf >= 0.2) | Prey share of income | New feeding styles |
|---|---|---|---|---|
| I equal-level predation | 1,965-2,161, stable | 2-37 per seed, no takeover | 3-10% (mostly weak engulfers scavenging; up to 498 cells with engulf >= 0.1) | waves: chemosynthesis up to 215 cells, carbon up to 49, light up to 18 |
| J + specialist advantage (final) | 1,857-2,235, stable | 6-21 per seed, no takeover | 8-15% | waves: chemosynthesis 236 (seed 1 at 60k), light 272 (seed 3 at 60k) and 199 (seed 4 at the end) |

What this gives: no takeovers or crashes; a real second trophic level (8-15% of all energy flows through eating other cells); new ways of feeding arise in their places and spread to hundreds of cells, then fade. What it does not yet give: lasting specialists. Light and chemistry cells keep grazing (in J every one is a grazer plus something), and particles stay 82-89% of all income, because vent food is plentiful wherever cells live. The next lever is the food supply itself (less vent particle food, so chemistry is the primary production at vents, as in real vent ecosystems); it shifts every balance, so it is the owner's call. Sim speed unchanged (10.3 ms/tick on `runs/terrarium-dense5.json`).

### Vent food and the invasion test (2026-11-19)

Owner: "Try less vent food next so chemistry becomes the base of the food web?" ... "Yes, try it". New setting `foodSupply` (lab "Vent food") scales only the food that vents, emitters and seeps release (particles, clouds, haze), not their heat, reductant or flow (`ventOutput` drives all of those together).

**Food sweep alone** (run K, 150k ticks x 3 seeds; `runs/eco/K*.log`): at 0.6, 0.35 and 0.2 the world got poorer but no different. Total income fell ~45% at 0.2, the population barely moved (1,484-2,156), grazing stayed 78-97% of income, and no chemistry, light or carbon specialists appeared (pathway means near 0). Two reasons: a dead cell returns ~60% of its energy as food particles, so grazers live largely on recycled food (their income per cell fell only a third when vent food fell 80%); and a jump-born weak pathway has only a ~3% edge, which drift loses.

**Invasion test** (`runs/tmp/invasion-probe.mjs`: 20k ticks, then every 10th cell made a given specialist tuned to the local water, followed 40k ticks; `runs/eco/inv*-*.log`):

| Injected style (10% of cells) | Vent food 1 | 0.35 | 0.2 |
|---|---|---|---|
| Light specialist | 10% -> 23% of cells, 28% of income | 10% -> 20%, 42% of income | 10% -> 31%, 54% of income |
| Chemosynthesis specialist | fades to 0.7-2% | holds at 2.9-4.8% | holds at 4.9-5.9% |
| Chemosynthesis + grazing (0.5) | fades to 0.1% | | slowly falls to 6% |
| Carbon specialist / carbon + grazing | dies out (some lineages re-evolve grazing) | | dies out |

So: light-eating already pays once it exists (the block is the evolutionary path, which is what evolution v4's dormant genes and duplication address); chemosynthesis holds a few percent only when vent food is low; carbon uptake does not pay at today's dissolved-carbon levels (to tune later).

**Decision:** terrain worlds default to `foodSupply` 0.35 (`TERRAIN_FOOD_SUPPLY`; classic keeps 1, golden unaffected). Populations at 0.35 were stable (2,145-2,525). The lab slider still goes 0-2.
