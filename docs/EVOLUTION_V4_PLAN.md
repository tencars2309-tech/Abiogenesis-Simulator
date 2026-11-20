# Evolution v4: implementation plan (draft, 2026-11-19)

Status (2026-11-20): 1a, 1b, 1c (genetics), 3a, 3b (ranks and names, plus a Species list in the lab) 3c (lineage chart), 2a (viruses), 2b (plasmids, retuned after the 300k-tick runs to persist only where they pay; spread default 0.001) and 4 (as banded stromatolites instead of fossils, owner decision 2026-11-20) are built and tested. Not yet: 1d (pleiotropy design doc). As-built details and numbers are in docs/PROGRESS.md.

v3 (gradual phenotype heredity, `src/abiogenesis/bio/heredity.ts`) stays the base. v4 adds
four groups of things on top of it:

- **genetics:** dormant genes, gene duplication, evolvable step size, switching on demand,
  and later shared genes
- **ecology agents:** viruses that hit the commonest type, plasmids
- **taxonomy:** ranked groups, two-part names, a lineage chart
- **record:** fossils

## 0. Ground rules (apply to every piece)

| Rule | What it means for v4 |
|---|---|
| Abilities are evolved, never built in | Every new trait appears weak by a jump or a small step and is built up by selection. Viruses and plasmids are agents in the world; whether cells can resist or carry them evolves. |
| Gradual evolution | New traits use the small-step and jump machinery; `deriveTraits` runs after every trait change. |
| Own random stream | All new random draws come from a new **evolution stream** (seeded from the sim seed, saved in the snapshot), never the main `random()`. With every v4 setting off, a seeded run must be identical to v3. A new test, `tests/v4-off.ts`, pins this with a trajectory hash. |
| Classic flow frozen | `tests/golden-flow.ts` is biology-free and unaffected. Defaults: v4 on in terrain worlds, off in classic (the same pattern as `foodDissolveRate()`). |
| Never cap or delete owner features | Each piece gets a live lab control, including an off switch. |
| Exact speed work, Map in hot code, never `delete` cell fields | As before. Budget: the whole of v4 adds at most +10% ms/tick at 2,000 cells (`scripts/sim-bench.mjs`). |
| Saves | New cell and species fields are optional. Old saves load (snapshot codec migration tests). |

## 1. Genetics

### 1a. Dormant genes + gene duplication (first: this is the fix for "new pathways get lost")

Today a jump adds a pathway at 0.05–0.15. It steps ±0.05 at 18% per division and is deleted
below 0.01. A 3% edge rarely survives that.

New model, which follows how real enzyme families arose:

1. **Duplication.** A pathway jump copies an existing expressed pathway (the source is
   picked by strength). The copy keeps 30–70% of the source's strength and is retargeted to
   a missing reaction (existing pick weights, engulfing still rare). Its temperature optimum
   is the local water (as now).
2. **Born silent.** The copy starts **dormant**: no enzyme, no upkeep, no specialist cost,
   not deleted at 0.01. It drifts neutrally (strength and temperature optimum keep stepping,
   at 1.5× the expressed step size).
3. **Awakening.** On each division a dormant gene switches on with probability
   `awakenRate` (default 0.01). An expressed gene goes silent with probability
   `silenceRate` (default 0.004). Once on, it is an ordinary pathway: costs, specialist
   trade-off and selection all apply.
4. **Decay.** A dormant gene loses 0.2% strength per division and is gone below 0.01
   (pseudogene decay). Nothing piles up for free.

Data:
- `Protocell.dormant?: number[]`: dormant strength per pathway, 0 = none. A separate array
  keeps `pathways` meaning "expressed", so metabolism, taxonomy and every reader stay
  untouched.
- `Protocell.dormantTemp?: number[]`.

Files: `bio/heredity.ts` (mutateHeritable, applyJump, copyHeritable, deriveTraits),
`state.ts`, `liveSettings.ts`, snapshot codec.

Lab, Evolution group:
- "Gene duplication" (on/off)
- "Waking dormant genes" (0–0.05)
- "Silencing genes" (0–0.02)

Tests:
- a dormant gene costs nothing and does nothing
- it wakes at the set rate
- it decays
- duplication copies strength
- off = v3

Probe: add dormant counts per pathway to `scripts/ecology-probe.mjs`.

Success: in terrarium runs, chemistry, light or carbon-feeding lineages reach "established"
(≥0.25) in at least 2 of 3 seeds by 100k ticks. Judge against the invasion test results
(`runs/tmp/invasion-probe.mjs`).

### 1b. Evolvable step size

- `Protocell.stepScale?: number` (default 1, range 0.25–3).
- On each division, with probability p: `stepScale *= exp(±0.15)`, using the self-adaptation
  rule from evolution strategies.
- It multiplies every `STEP.*` size and the movement-trait steps.
- No direct cost: big steps are punished by the damage they do.
- Shown in the lab readout as the population median.
- Lab: "Evolvable mutation size" (on/off).
- Tests: a stepScale of 1 reproduces v3 steps; a stepScale of 2 doubles them; it is inherited.

### 1c. Switching on demand (selective omnivory, emergent)

- A cell with two or more expressed pathways can carry a **regulator** trait
  `switching ∈ [0,1]`. It appears by a jump (weight like holdfast) and climbs by small steps.
- Runtime state (not inherited): `expression[k] ∈ [0,1]`. Every 30 ticks the cell compares
  the last 30 ticks' income per pathway and moves expression toward the best payer by
  `switching × 0.25`. The other pathways are turned down, but never below 0.1 (it keeps a
  little of each).
- Effective enzymes = pathways × expression. The specialist cost is computed on the
  **expressed** profile, so a good switcher escapes most of the trade-off, but:
  - upkeep `0.0004 × switching`
  - a lag: it is always a step behind a moving gradient
- The result: switchers win in variable places (vent edges, light gradient); fixed
  specialists win in steady places. This is the "omnivory is selective" behaviour the owner
  asked for, arrived at by selection rather than by a written rule.
- Cost to speed: one pass per cell every 30 ticks (staggered by id).
- Files: `bio/heredity.ts` (trait, jump), `sim.ts` (income per pathway per cell: a small
  Float32Array keyed by cell slot, plus the update pass), `bio/metabolism.ts` (reads
  expression).
- Probe: count switchers and mean `switching`. Lab: "Switching on demand" (on/off).

### 1d. Shared genes (pleiotropy): design first, build later

This replaces hand-written trade-offs with a few hidden genes that each push several traits
at once. It is the most realistic option, but it touches every trait and risks what already
works. The deliverable is a design doc, `docs/PLEIOTROPY_DESIGN.md`: candidate genes
(growth tempo, membrane investment, metabolic set point), the trait map, migration of the
specialist rule, and a test plan. Build only after the owner approves it.

## 2. Ecology agents

### 2a. Viruses that hit the commonest type ("kill the winner")

- **Receptor:** a new heritable trait, `receptor: [a, b]` in [0,1]². Every cell has one
  (founders start at a random point from the evolution stream). It drifts by small steps,
  like membrane shape: it costs nothing to change, but changing it lowers uptake a little
  (`1 − 0.15·|Δ from the receptor's feeding optimum|`, a fixed point per world), so escaping
  viruses has a price.
- **Viruses:** up to 8 strains, each a coarse density field on the env grid (with the
  existing diffusion and decay helpers, no particles), with a host-range centre in receptor
  space and a width.
  - Infection chance per cell per tick = `virusRate × density × match(receptor, strain)`.
  - An infected cell stops dividing. After a latent period (300 ticks) it bursts: its energy
    goes to detritus and the strain's density is deposited at its position.
  - Bursts mutate the host-range centre slightly (evolution stream), so viruses chase
    receptors: an arms race.
- **Origin:** a strain arises at a low rate (`virusOrigin`) centred on the commonest
  receptor cluster: viruses find the winner. A strain goes extinct when its total density
  < ε.
- **Resistance** evolves: receptors drift away; it is never granted.
- **Visuals:** a burst event (ring and spark through the existing event pipeline) and an
  optional faint shimmer of the strongest strain (render layer, off by default).
- Files:
  - new `bio/virus.ts` (strains, fields, infection, bursts)
  - hooks in `sim.ts` (per-cell infection check through the existing cell loop, burst on
    death)
  - `state.ts`
  - snapshot codec
  - `env/fields.ts` (8 extra layers or a separate small grid)
- Lab, a new Viruses group:
  - "Viruses" (on/off)
  - "Virus infectiousness"
  - "New virus strains"
  - "Latent period"
- Probe: strains alive, infected cells, deaths by virus, Shannon diversity of receptors.
- Tests:
  - a matching cell gets infected and a far one doesn't
  - a burst deposits virus
  - the host range drifts
  - off = v3
- Success: the largest lineage stays under 50% of cells; Shannon effective species rises
  vs run J; no collapse in 3 seeds × 150k.

### 2b. Plasmids

- `Protocell.plasmid?: { pathway: number; strength: number; transfer: number }` (one per
  cell to keep it cheap).
- **Origin:** a jump "mobilizes" one of the cell's expressed pathways onto a plasmid (weak
  transfer).
- **Effect:** the plasmid's pathway counts as `max(own, plasmid)`, like an endosymbiont.
  Upkeep `0.0003 + 0.0006 × transfer`.
- **Spread:** each tick, with probability `transfer × plasmidRate`, it copies to one touching
  cell (cell grid, nearest) that has no plasmid.
- **Loss:** each daughter loses it with probability 0.02 (segregation). Transfer and
  strength step like any trait.
- **Visual:** a thin bridge line between the two cells for ~40 ticks (an event; drawn by the
  structures layer).
- Lab: "Plasmids" (on/off), "Plasmid spread".
- Tests:
  - transfer to a touching cell
  - none without contact
  - segregation loss
  - pathway effect = max
  - off = v3

## 3. Taxonomy

### 3a. Ranked groups, a following prototype, convergence

- **Family = way of life:** the strong feeding set (graze / chemo / photo / osmo / hunt /
  parasite, plus "mixed" or "switcher").
- **Genus = clade** founded by an innovation (a new feeding way, movement, rhythm, holdfast,
  burrow, wall, behaviour network, plasmid). Its descendants stay in it until another
  innovation founds a new genus.
- **Species** = trait divergence inside a genus, as now. The prototype becomes a rolling
  mean of living members (EMA at each stats refresh), so slow drift no longer spawns fake
  species.
- **Convergence:** two genera that reach the same family from different clades are flagged
  "convergent" (history event: "Light-eating evolved again, in …").
- Data: `SpeciesRecord.genusId`, `familyKey`, `convergentWith?`, plus `GenusRecord` (a Map
  in state, saved).
- Files: `taxonomy.ts`, `state.ts`, snapshot codec, `milestones.ts` (events).
- Tests:
  - innovation founds a genus and divergence founds a species
  - the prototype follows members
  - convergence is detected
  - old saves migrate (every old species becomes its own genus)

### 3b. Two-part names

- A generator with no randomness (a hash of the id):
  - **Genus name** from the family root plus an innovation suffix: *Chemo-, Helio-, Sapro-*
    (carbon), *Phago-* (hunter), *Siphono-* (parasite), *Nemato-* … plus *-thrix* (flagellum),
    *-pod* (holdfast), *-oryx* (burrower), *-cystis* (wall) …
  - **Species epithet** from traits: *spinosus, elongatus, rotundus, minor, gigas, profundus*
    (deep), *superficialis, rhythmicus, mobilis* …
- Collisions between unrelated genera get a variant ending.
- By default both are shown: the Latin name, then the common name in brackets ("Amber
  Hunters"). Lab: "Names: Both / Latin / Common".
- Tests: names are deterministic, valid and unique per living genus.

### 3c. Lineage chart (Muller plot) in the lab pane

- **Worker:** every 600 ticks, records the population per living species and its parent
  (ring buffer, 400 samples; older history downsampled 4:1). It is sent through a new
  snapshot extension, `src/runtime/extensions/lineageSnapshot.ts`, at 0.5 Hz and only while
  the lab pane is open.
- **Lab pane:** a canvas section, "Lineages". Bands are nested inside their parent, coloured
  by species colour and grouped by genus. Hovering shows the name, family, population and
  origin. A click marks the species in the world (outline through the renderer, as a
  stretch goal).
- Files: the new extension, `labPane.ts` (new section, its own module
  `src/wallpaper/lineageChart.ts`), `simWorker.ts` (lab-open flag).
- Tests: buffer and downsampling; nesting layout (children within the parent's band); the
  extension round-trips.
- It doubles as the main tool for judging ecology runs. The probe gets a `--muller` export.

## 4. Fossil record (replaced 2026-11-20 by banded stromatolites)

> Owner decision: soft protocells leave no outline fossils, and the lineage chart already records history. Built instead: stromatolite layers that record which species laid each one down, drawn as colour bands (`env/habitat.ts`, setting `matBands`; see PROGRESS 2026-11-20). The original idea is kept below for reference.


- When a species goes extinct, and every 20k ticks for each living species with ≥50 cells,
  a fossil is stamped where a member last died on or in the substrate. The record stores
  position, species, membrane outline (16 points), colour and tick. Up to 300 fossils;
  the oldest fade first.
- **Burial:** fossils sink into the sediment by age (draw depth = age × rate, clamped to the
  terrain's sediment band), so older ones sit lower: layers build up.
- **Render:** a new layer, `render-gl/layers/fossils.ts`: faint instanced outlines in the
  sediment, under cells. Off in classic.
- **Lab:** a "Fossil record" list (newest first, with species name and age); clicking one
  flashes it.
- Files: new `fossils.ts` (sim side, terrarium only), the render layer, a snapshot
  extension field, `labPane.ts`.
- Tests: stamping, the cap, burial depth, save round-trip.

## 5. Order, dependencies, parallel work

```
P0  commit the current ecology work (owner's OK) and finish the vent-food / invasion decision
P1  1a dormant + duplication ──► 1b step size ──► 1c switching       (all bio/heredity.ts: one writer)
P2  3a ranks ──► 3b names ──► 4 fossils                               (taxonomy.ts, new files)
      └──► 3c lineage chart                                          (new extension + labPane)
P3  2a viruses ──► 2b plasmids                                        (new bio/virus.ts, bio/plasmid.ts; small sim.ts hooks)
P4  1d shared-genes design doc (owner review)
P5  long runs (3 seeds × 150k, then 2 × 300k), tuning, docs, wallpaper + Lively rebuild
```

P1, P2 and P3 can run at the same time. They touch different files, except for small hooks
in `sim.ts`, `state.ts`, `liveSettings.ts` and the snapshot codec. Those are merged by one
integrator (the main session) to avoid conflicts. 1c and 2a both touch the per-cell loop in
`sim.ts`, so they land one after the other.

Every piece lands with:
- tests (`node scripts/run-core-tests.mjs`)
- the v4-off identity test
- golden flow passing
- a sim-bench number
- a 3-seed × 60k ecology probe
- a line in `docs/PROGRESS.md`

## 6. How to run it: the swarm or not

**Recommendation: not the ctc-swarm as it stands.** Use one integrator session (this one)
plus 2–3 parallel worktree sessions, one per track (P1 genetics, P2 taxonomy and chart,
P3 viruses), with background runs for the long tests.

Why the swarm doesn't fit this job:
- **Wiring.** It is built for Court Minds: its paths, job format, dispatchers and merge gate
  (C# build, Python test shards, helper cache) are specific to that repo. Pointing it here
  means a new gate (npm tests, golden flow, v4-off identity, sim-bench speed, ecology
  probe), which is more setup than the ~10 pieces of work need.
- **Shared files.** Most pieces converge on two files: `sim.ts` (7,200 lines) and
  `heredity.ts`. A wide swarm would spend its time in merge conflicts. Its own lesson
  applies: "more workers don't help when merge-bound".
- **Correctness comes from long runs and judgement, not tests.** "Tests green" doesn't mean
  the ecology works, and the merge gate can't judge a 150k-tick run. Tuning stays with an
  integrator.
- **Cost.** It would spend both Claude accounts' 5-hour windows for maybe 3 tracks of real
  parallelism.

When the swarm would pay: if v4 grows into a long backlog of independent pieces (more
render layers, lab tools, probes, docs). Then a "lite" lane config for this repo, with that
gate, is worth building. That is a separate small project.

**Prerequisite for any parallel work:** the current tree (ecology update, magnifier, render
scale, terrarium) is uncommitted on `feat/terrarium-terrain`. Worktrees branch from commits,
so it has to be committed first.

## 7. Owner decisions (2026-11-19)

1. **Defaults:** v4 is on in terrain worlds only. Classic biology stays v3 (the
   `foodDissolveRate()` pattern: the setting if given, else on when `terrainFor()`, else off).
2. **Viruses:** visible bursts, on by default (ring and spark on every burst). The faint
   strain shimmer stays an optional extra.
3. **Names:** both by default, e.g. *Chemothrix spinosus* (Amber Chemotrophs). The lab
   toggle offers Both / Latin / Common.
4. **Fossils:** terrarium only. Later (2026-11-20) replaced by banded stromatolites.
