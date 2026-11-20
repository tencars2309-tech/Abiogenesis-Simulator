# Review handoff: Abyss upscale

You are reviewing work that one agent did in a single long session. Your read should be independent: check the claims below against the code, don't take them on trust.

## What this project is

The **Abiogenesis simulator** is a live desktop wallpaper (installed through Lively Wallpaper on Windows) showing single-cell life evolving around deep-sea hydrothermal vents. The owner had two goals for this round:

1. **Look.** A dark, toned-down bioluminescent abyss, built on the original "classic" vents and flow (the best version of the old wallpaper, but visually bland). Owner's visual targets: glow 38, saturation 100, trails 83, cell size 50%, water depth tint 26, vent warmth 36.
2. **Biology.** Real evolutionary and ecological pressures (metabolism, predation, parasitism, symbiosis, environment chemistry), producing emergent complexity that resembles real early evolution. It should be fun to watch, not scripted. The environment has to support complex ecology in a small space.

The design and job breakdown are in `docs/UPSCALE_PLAN.md`; its status table at the top says what was built. The working log in `docs/PROGRESS.md` has measurements, deviations and standing rules. **Read both first.**

## Scope

- Branch `main`, commits `b31e2b8..21eb925` (53 commits after the checkpoint, about 23k lines added and 5.5k removed across src/tests/scripts). `b31e2b8` is the owner's pre-upscale checkpoint, so diff against it.
- `190d0c0` is a merge of an old July backup from GitHub. It resolves entirely to the Abyss side: its tree is identical to `21eb925`. See its commit message, and check that resolution too.
- Stack: Vite 6, TypeScript strict, raw WebGL2 (`src/render-gl`), a Web Worker sim, and a single self-contained IIFE HTML page for Lively (`file://` blocks module scripts).

### Map

| Area | Files |
|---|---|
| Sim core | `src/abiogenesis/sim.ts` (6.8k lines; most of the logic), `state.ts`, `features.ts` (predation odds), `flowCache.ts` (flow perf), `milestones.ts`, `metrics.ts` |
| Biology | `src/abiogenesis/bio/genome.ts` (genes, mutation, expression), `controller.ts` (behaviour net), `metabolism.ts` (5 guilds) |
| Environment | `src/abiogenesis/env/fields.ts` (T/R/O/C fields + light), `forcing.ts` (day/night, vent drift, marine snow), `habitat.ts` (pores, sediment, mats) |
| Shared geometry | `src/world/classicGeometry.ts` |
| Runtime | `src/runtime/simWorker.ts`, `simHost.ts`, `snapshotCodec.ts` + `extensions/`, `simClock.ts`, `persistence.ts`, `rng.ts` |
| Renderer | `src/render-gl/` (`glRenderer`, `frameGraph`, `frameInputs`, `tokens` = look knobs, `layers/*`) |
| Wallpaper shell | `src/wallpaper/main.ts`, `lively.ts`, `captions.ts`; `lively/*.json`; `scripts/build-wallpaper.mjs`, `scripts/pack-lively.mjs` |
| Harnesses | `scripts/evolve.mjs` (headless evolution, `--smoke`), `scripts/shot.mjs` (headless Chrome screenshots/timing) |
| Tests | `tests/core-tests.ts` (registers all), `golden-flow.ts`, `env-fields.ts`, `codec.ts` |

## Invariants: don't break these

1. **Classic flow physics is frozen.** It is pinned by `tests/golden-flow.ts` (a hash over 3,000 ticks). Golden settings turn off biology, forcing and habitat. Flow performance work was required to be bit-exact.
2. **Random-stream discipline.** Food and vents share the main sim stream. New subsystems (forcing, pores, biology extras) must use their own seeded streams, or vent behaviour shifts.
3. **Determinism and resume.** The same seed must give the same run, and save→load must continue identically.
4. **Bookkeeping.** `founders + spontaneousOrigins + births/2 − deaths = population` at every metrics interval (checked by `evolve.mjs`).

## Running the checks (Windows, PowerShell or Git Bash)

```
npx tsc --noEmit
node scripts/run-core-tests.mjs            # 30 tests, about 1 min
node scripts/evolve.mjs --smoke            # 3,000-tick headless evolution
npx vite build
npm run build:wallpaper                    # dist-wallpaper/index.html (file://)
npm run pack:lively                        # dist-lively/abyss-lively.zip
```
All of these passed at `21eb925` and `190d0c0`.

To watch it:
- **Dev:** `npm run dev`, then open `/wallpaper.html?seedCells=160&readout=1`.
- **Built page:** open `dist-wallpaper/index.html?seedCells=160&readout=1` directly.
- **Look parameters:** `&glow= &saturation= &trails= &calmZone=` (0–100), `&captions=0`, `&daylight=sim|clock|off`.
- **Headless:** `node scripts/shot.mjs --url <url> --sizes 1920x1080 --at 60 --timing 10 --out runs/shots/x`. A hidden browser pane stalls requestAnimationFrame, so use headless Chrome for timing.
- **Long evolution:** `node scripts/evolve.mjs --seed 1 --ticks 60000 --every 6000 --out runs/x --quiet`. That takes about 35 minutes; it writes `metrics.jsonl`.

If you work in a git worktree: worktrees are cut from whatever you choose. Link `node_modules` from the main checkout (`cmd /c mklink /J node_modules <main>\node_modules`) rather than reinstalling.

## What to review, in priority order

### 1. Sim correctness (`sim.ts` and `bio/`, `env/`)
- Random-stream discipline: any draw from the main stream in new code that runs when biology, forcing or habitat is on. The golden test does **not** cover those paths; only the determinism tests do.
- Resume fidelity: fields added to state or cells must be saved, loaded and coded. Look for anything initialised lazily, which would make load diverge from an uninterrupted run.
- Energy and mass accounting in `metabolism.ts` and the env-field uptake/deposit paths. The newest change, `21eb925`, lets chemolith run on an unlimited "ambient oxidant" pool (sulfate/CO₂): R is consumed, and free O only in proportion to its share. Is that sound?
- Graded predation in `features.ts`: size ratio, wall gap, colony size. Also look at parasite key matching, HGT, endosymbiosis and colonies for edge cases (division of colony members, death while bonded, symbiont inheritance).
- NaN/Infinity sources: divisions by size, energy, R+O+k, and normalisation in controller inputs.

### 2. Does the biology deliver what the owner asked for?
This is the main judgement call. Evidence is in `docs/PROGRESS.md` (WP-70 entries) and `runs/final-seed{1,2,3}/metrics.jsonl` (60k ticks, if present locally).

Known weaknesses, all **unresolved**:
- **No niche separation.** Grazers are 94–99% of cells; the chemolith, photo and osmotroph enzymes stay under 0.03. The oxidant fix made no measurable difference in 30k ticks. The suspected limit is mutation supply (new pathways need duplication followed by a pathway switch) and time (about 40 median generations by 30k ticks).
- **Carnivory creep.** The carnivory trait reaches 26–49% while population falls (one seed went from 2,554 to 772 cells). Is a predator overshoot or collapse coming in longer runs?
- **Genome bloat.** Genomes grow from 5 to 7–8 genes, and higher in older runs.
- **Oxygen stays at Archean levels.** No oxygenation event can happen without phototrophs.

Useful outputs are concrete, mechanistic proposals: which constant or rule to change, why it's biologically justified, and how to test it with `evolve.mjs`. Stronger still is an A/B you actually ran. Keep it fun and emergent; nothing scripted.

### 3. Performance and real-time behaviour
- Classic flow went from 11.8 to 3.98 ms per tick (bit-exact). The 30-minute headless soak ran at 119 fps with p95 8.5 ms, and the heap grew from 12 to 24.5 MB alongside population growth (only two samples).
- **Open question:** `evolve.mjs` reports about 18–25 ms per tick at around 2,000 cells, but the wallpaper targets 60 ticks/s, about 16.7 ms each. `src/runtime/simClock.ts` caps catch-up steps, so in crowded worlds the worker probably runs below real time. That means deep time runs slower than "1 Myr per minute". Confirm it, measure it in the worker, and decide whether it matters (and whether the soft cap of 2,500 is too high).

### 4. Worker, codec and persistence (`src/runtime/`)
- Codec version 2, with extension sections (bio, env, habitat, events, milestones). Check bounds and versions, and how old saves are handled.
- Reload restores the worker's last posted save, which can be 5–60 s old. Is that acceptable for a wallpaper, and is there a cheap way to save on hide/unload?
- `persistence.ts`: IndexedDB plus localStorage, legacy import, and the baked `--seed-save` world.

### 5. Renderer (`src/render-gl/`)
- Does the look match the owner's targets (see `tokens.ts`, `applyLook`)? Look for GL resource leaks, context-loss handling, and the low-power path.
- A known nit: the vent glow quad can show a faint rectangular edge.

### 6. Packaging
Lively has only been tested in headless Chrome, not in real Lively. Check `lively/LivelyProperties.json` against the handlers in `src/wallpaper/lively.ts` and `main.ts`.

### 7. Test gaps
The biology paths are covered mainly by targeted unit tests plus the smoke run. There is no long-run regression check (for example, "population persists and at least 2 guilds exist at 30k ticks"). Recommend which tests are worth adding.

## Not done (by design or out of time)
- WP-47 secretions/toxins (optional).
- WP-73 moving the lab UI onto the GL renderer (optional; the lab still runs the sim in-process).
- A true 72-hour soak, and multi-hour tuning runs.

## Ground rules for the review
- **Report, don't rewrite.** Give findings with `file:line`, a severity (bug / risk / design / nit), a concrete failure scenario, and a suggested fix. Separate verified findings (you ran or traced it) from suspicions.
- If you do change code, do it on a branch, keep the golden test and every check passing, and record the change in `docs/PROGRESS.md`.
- Don't commit large binaries. Background PNGs live in the gitignored `archive/backgrounds/`.
