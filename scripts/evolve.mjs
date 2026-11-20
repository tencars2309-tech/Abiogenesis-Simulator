#!/usr/bin/env node
/**
 * Headless evolution harness (WP-03, docs/UPSCALE_PLAN.md section 6.2).
 *
 * Runs AbiogenesisSim in Node with no rendering, as fast as it can step, in the
 * classic environment with DEFAULT_SETTINGS, and records evolution metrics.
 *
 * Usage:
 *   node scripts/evolve.mjs --seed <n> --ticks <N> [--out runs/<name>] [--every K] [--cells 12] [--quiet]
 *   node scripts/evolve.mjs --smoke [--out runs/<name>]
 *
 *   --seed    simulation PRNG seed (uint32, default 1)
 *   --ticks   ticks to simulate (default 100000); each tick is sim.step(1)
 *   --every   metrics interval K in ticks (default 1000)
 *   --cells   founder protocells seeded at tick 0 (default 12)
 *   --variant environment variant: classic (default) or terrarium (solid vent-field terrain)
 *   --out     output directory (default runs/<timestamp>-seed<n>; runs/ is gitignored)
 *   --quiet   no progress lines
 *   --smoke   CI gate: 3,000 ticks, seed 1, 12 cells, no files unless --out is given.
 *             Fails (exit 1) on any NaN/Infinity in the state, a broken death
 *             bookkeeping invariant, or a crash. Extinction is reported, not failed.
 *
 * The run stops early if the population reaches 0: nothing re-seeds the tank,
 * so every later interval would be identical.
 *
 * Bookkeeping invariant checked at every interval (and asserted in --smoke):
 *   founders + spontaneous origins + divisions - deaths === population
 *   sum(deathsByCause) === deaths
 * `births` counts daughters (two per division) and the parent is retired, not
 * killed, so the invariant uses divisions = births / 2.
 *
 * Outputs in <out>/:
 *   metrics.jsonl     one JSON object per line, written at tick 0 and every K ticks
 *                     (plus the final tick if it is not a multiple of K)
 *   final_save.json   sim.getSerializableSnapshot() at the end (loadable save state)
 *   summary.json      run parameters, final metrics, peaks/minima and timing
 *
 * metrics.jsonl line schema (EvolutionMetrics from src/abiogenesis/metrics.ts plus harness fields).
 * "MV" means { "mean": number, "variance": number } over living cells (population variance).
 *   tick                  number   sim.state.elapsedTicks
 *   population            number   living protocells
 *   speciesAlive          number   distinct speciesId among living cells
 *   speciesExtinct        number   species records flagged extinct
 *   speciesTotal          number   species records archived
 *   births                number   cumulative daughters (2 per division)
 *   divisions             number   cumulative divisions (births / 2)
 *   deaths                number   cumulative deaths
 *   deathsByCause         object   cumulative deaths per cause: starvation, movementCost,
 *                                  predatorExhaustion, predation, driftedOff (absent = 0)
 *   deathsUnattributed    number   deaths not in deathsByCause (only for old saves; 0 here)
 *   baseSize              MV       heritable base size
 *   buoyancy              MV
 *   flagellaCount         MV       flagella per cell (0 without movement)
 *   movementFraction      number   share of cells with flagella
 *   carnivoryFraction     number   share of carnivorous cells
 *   wallLevel             MV       cell-wall level (0 when absent)
 *   wallFraction          number   share of cells with a wall
 *   breachLevel           MV       lytic-breach level
 *   parasiteLevel         MV
 *   parasiteFraction      number   share of cells with parasiteLevel > 0
 *   parasiteResistance    MV
 *   energy                MV
 *   generationMax         number
 *   generationMedian      number
 *   foodParticles         number   free chemical (food) particles
 *   foodClouds            number
 *   depositsTotal         number   sum of settled deposit amounts
 *   chemicalHazeEnergy    number   total haze energy
 *   predationEvents       number   cumulative
 *   evolutionaryJumpEvents number  cumulative
 *   interval              object   deltas since the previous line:
 *                                  { ticks, births, divisions, deaths, deathsByCause }
 *   msPerTick             number   wall-clock ms per sim tick averaged over the interval
 *                                  (excludes metrics/IO time)
 *   bookkeepingOk         boolean  the invariant above holds at this line
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { performance } from "node:perf_hooks";
import { build } from "esbuild";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));

function parseArgs(argv) {
  const options = { seed: 1, ticks: 100_000, every: 1000, cells: 12, out: undefined, smoke: false, quiet: false, variant: "classic" };
  const integerFlags = new Set(["seed", "ticks", "every", "cells"]);
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--smoke") options.smoke = true;
    else if (arg === "--quiet") options.quiet = true;
    else if (arg.startsWith("--")) {
      const [rawName, inlineValue] = arg.slice(2).split("=", 2);
      const value = inlineValue ?? argv[++index];
      if (value === undefined) throw new Error(`Missing value for --${rawName}`);
      if (rawName === "out") options.out = value;
      else if (rawName === "variant") options.variant = value;
      else if (integerFlags.has(rawName)) {
        const number = Number(value);
        if (!Number.isInteger(number) || number < 0) throw new Error(`--${rawName} must be a non-negative integer, got ${value}`);
        options[rawName] = number;
      } else throw new Error(`Unknown option --${rawName}`);
    } else throw new Error(`Unexpected argument ${arg}`);
  }
  if (options.smoke) {
    options.seed = 1;
    // 3,000 ticks keeps the gate fast. Since WP-13 flow is cheap, but by tick 20,000
    // the seed-1 world holds ~4,000 cells and per-cell updates dominate (~20 ms/tick),
    // so a 20,000-tick gate would still take minutes. See WP-14 in docs/UPSCALE_PLAN.md.
    options.ticks = 3_000;
    options.every = Math.min(options.every, 500);
    options.cells = 12;
  }
  if (options.every < 1) throw new Error("--every must be at least 1");
  return options;
}

async function loadSimModules() {
  const temporaryDirectory = await mkdtemp(join(tmpdir(), "abiogenesis-evolve-"));
  const outputFile = join(temporaryDirectory, "evolve-entry.mjs");
  try {
    await build({
      stdin: {
        contents: [
          'export { AbiogenesisSim } from "./src/abiogenesis/sim";',
          'export { computeEvolutionMetrics } from "./src/abiogenesis/metrics";'
        ].join("\n"),
        resolveDir: projectRoot,
        sourcefile: "evolve-entry.ts",
        loader: "ts"
      },
      outfile: outputFile,
      bundle: true,
      platform: "node",
      target: "node20",
      format: "esm",
      sourcemap: "inline",
      logLevel: "warning"
    });
    return await import(`${pathToFileURL(outputFile).href}?run=${Date.now()}`);
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

/** Returns the path of the first non-finite number in the tree, or null. */
function findNonFinite(value, path = "state") {
  const stack = [[value, path]];
  while (stack.length) {
    const [node, nodePath] = stack.pop();
    if (typeof node === "number") {
      if (!Number.isFinite(node)) return `${nodePath} = ${node}`;
    } else if (Array.isArray(node)) {
      for (let index = 0; index < node.length; index += 1) {
        const item = node[index];
        if (typeof item === "number") {
          if (!Number.isFinite(item)) return `${nodePath}[${index}] = ${item}`;
        } else if (item && typeof item === "object") stack.push([item, `${nodePath}[${index}]`]);
      }
    } else if (node && typeof node === "object") {
      for (const key of Object.keys(node)) stack.push([node[key], `${nodePath}.${key}`]);
    }
  }
  return null;
}

function sumCauses(byCause) {
  let total = 0;
  for (const value of Object.values(byCause ?? {})) total += value;
  return total;
}

function diffCauses(current, previous) {
  const delta = {};
  for (const [cause, value] of Object.entries(current)) {
    const change = value - (previous[cause] ?? 0);
    if (change) delta[cause] = change;
  }
  return delta;
}

function timestamp() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

function round(value, digits = 4) {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const writeFiles = !options.smoke || options.out !== undefined;
  const outDir = writeFiles ? resolve(projectRoot, options.out ?? join("runs", `${timestamp()}-seed${options.seed}`)) : null;
  const log = (message) => {
    if (!options.quiet) console.log(message);
  };

  const { AbiogenesisSim, computeEvolutionMetrics } = await loadSimModules();
  const sim = new AbiogenesisSim({ environmentVariant: options.variant }, options.seed);
  sim.applyCommand({ type: "seedProtocells", count: options.cells });
  const founders = sim.state.protocells.length;

  const metricsPath = outDir ? join(outDir, "metrics.jsonl") : null;
  if (outDir) {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(metricsPath, "");
  }

  const failures = [];
  let previous = { tick: sim.state.elapsedTicks, births: 0, divisions: 0, deaths: 0, deathsByCause: {} };
  let intervalStepMs = 0;
  let totalStepMs = 0;
  let peakPopulation = { value: founders, tick: 0 };
  let minPopulationAfterWarmup = null;
  let extinctAtTick = null;
  let lastMetrics = null;
  const warmupTicks = Math.min(10_000, Math.floor(options.ticks / 10));

  const record = () => {
    const metrics = computeEvolutionMetrics(sim.state);
    if (sim.envFields) {
      // WP-42: world-mean chemistry (field ids: 0 T, 1 R, 2 O, 3 C).
      const W = sim.settings.worldWidth;
      const H = sim.settings.worldHeight;
      metrics.envMean = { T: sim.envFields.meanIn(0, 0, 0, W, H), R: sim.envFields.meanIn(1, 0, 0, W, H), O: sim.envFields.meanIn(2, 0, 0, W, H), C: sim.envFields.meanIn(3, 0, 0, W, H) };
    }
    metrics.milestones = Object.keys(sim.state.milestones?.reached ?? {});
    const intervalTicks = metrics.tick - previous.tick;
    const bookkeepingOk =
      founders + (sim.state.spontaneousOrigins ?? 0) + metrics.divisions - metrics.deaths === metrics.population &&
      sumCauses(metrics.deathsByCause) === metrics.deaths &&
      metrics.births % 2 === 0;
    const line = {
      ...metrics,
      interval: {
        ticks: intervalTicks,
        births: metrics.births - previous.births,
        divisions: metrics.divisions - previous.divisions,
        deaths: metrics.deaths - previous.deaths,
        deathsByCause: diffCauses(metrics.deathsByCause, previous.deathsByCause)
      },
      msPerTick: intervalTicks > 0 ? round(intervalStepMs / intervalTicks) : 0,
      bookkeepingOk
    };
    if (!bookkeepingOk) {
      failures.push(
        `bookkeeping invariant broken at tick ${metrics.tick}: founders ${founders} + origins ${sim.state.spontaneousOrigins ?? 0} + divisions ${metrics.divisions} - deaths ${metrics.deaths} = ` +
          `${founders + metrics.divisions - metrics.deaths}, population ${metrics.population}, sum(deathsByCause) ${sumCauses(metrics.deathsByCause)}`
      );
    }
    const nonFinite = findNonFinite(sim.state);
    if (nonFinite) failures.push(`non-finite number at tick ${metrics.tick}: ${nonFinite}`);
    const metricsNonFinite = findNonFinite(line, "metrics");
    if (metricsNonFinite) failures.push(`non-finite metric at tick ${metrics.tick}: ${metricsNonFinite}`);

    if (metricsPath) appendFileSync(metricsPath, `${JSON.stringify(line)}\n`);
    if (metrics.population > peakPopulation.value) peakPopulation = { value: metrics.population, tick: metrics.tick };
    if (metrics.tick >= warmupTicks && (minPopulationAfterWarmup === null || metrics.population < minPopulationAfterWarmup.value)) {
      minPopulationAfterWarmup = { value: metrics.population, tick: metrics.tick };
    }
    previous = metrics;
    intervalStepMs = 0;
    lastMetrics = line;
    return line;
  };

  log(
    `evolve: seed ${options.seed}, ${options.ticks.toLocaleString()} ticks, ${founders} founders, every ${options.every}` +
      (outDir ? `, out ${outDir}` : " (smoke: no files)")
  );
  record();

  const wallStart = performance.now();
  const progressEvery = Math.max(options.every, Math.ceil(options.ticks / 10 / options.every) * options.every);
  try {
    for (let tick = 1; tick <= options.ticks; tick += 1) {
      const stepStart = performance.now();
      sim.step(1);
      const stepMs = performance.now() - stepStart;
      intervalStepMs += stepMs;
      totalStepMs += stepMs;

      const population = sim.state.protocells.length;
      if (tick % options.every === 0 || tick === options.ticks || population === 0) {
        const line = record();
        if (tick % progressEvery === 0 || tick === options.ticks || population === 0) {
          log(
            `  tick ${line.tick.toLocaleString().padStart(9)}  pop ${String(line.population).padStart(5)}  species ${String(line.speciesAlive).padStart(3)}` +
              `  births ${line.births}  deaths ${line.deaths}  gen max ${line.generationMax}  ${line.msPerTick} ms/tick`
          );
        }
        if (failures.some((failure) => failure.startsWith("non-finite"))) break;
        if (population === 0) {
          extinctAtTick = line.tick;
          break;
        }
      }
    }
  } catch (error) {
    failures.push(`crash at tick ${sim.state.elapsedTicks}: ${error?.stack ?? error}`);
  }
  const wallMs = performance.now() - wallStart;
  const ticksRun = sim.state.elapsedTicks;

  const summary = {
    seed: options.seed,
    ticksRequested: options.ticks,
    ticksRun,
    every: options.every,
    founders,
    environment: sim.settings.environmentVariant,
    world: { width: sim.settings.worldWidth, height: sim.settings.worldHeight },
    extinctAtTick,
    peakPopulation,
    minPopulationAfterWarmup: minPopulationAfterWarmup && { ...minPopulationAfterWarmup, warmupTicks },
    timing: {
      wallSeconds: round(wallMs / 1000, 2),
      stepSeconds: round(totalStepMs / 1000, 2),
      msPerTick: ticksRun > 0 ? round(totalStepMs / ticksRun) : 0,
      ticksPerSecond: totalStepMs > 0 ? Math.round((ticksRun * 1000) / totalStepMs) : 0
    },
    failures,
    final: lastMetrics,
    node: process.version
  };

  if (outDir) {
    writeFileSync(join(outDir, "final_save.json"), JSON.stringify(sim.getSerializableSnapshot()));
    writeFileSync(join(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
  }

  const final = lastMetrics;
  console.log(
    `evolve: ${ticksRun.toLocaleString()} ticks in ${summary.timing.wallSeconds}s (${summary.timing.msPerTick} ms/tick, ${summary.timing.ticksPerSecond} ticks/s). ` +
      `Final pop ${final.population}, species alive ${final.speciesAlive}/${final.speciesTotal}, births ${final.births}, deaths ${final.deaths} ` +
      `${JSON.stringify(final.deathsByCause)}, peak pop ${peakPopulation.value} @ ${peakPopulation.tick}.`
  );
  if (extinctAtTick !== null) {
    console.log(`evolve: EXTINCTION - the population reached 0 at tick ${extinctAtTick} and nothing re-seeds the tank; the run stopped there.`);
  }
  if (outDir) console.log(`evolve: wrote ${outDir}`);

  if (failures.length) {
    for (const failure of failures) console.error(`evolve: FAIL ${failure}`);
    process.exitCode = 1;
  } else if (options.smoke) {
    console.log("evolve: smoke OK (no NaN/Infinity, death bookkeeping invariant holds at every interval)");
  }
}

main().catch((error) => {
  console.error(error?.stack ?? error);
  process.exitCode = 1;
});
