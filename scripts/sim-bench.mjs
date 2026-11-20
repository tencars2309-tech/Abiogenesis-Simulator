#!/usr/bin/env node
/**
 * Sim speed bench: load a saved (usually crowded) world, run N ticks, report
 * ms/tick and a hash of the end state. Two runs of different code on the same
 * save and seed give the same hash only if the change is exact, so a speed-up
 * can be proved not to change behaviour.
 *
 * Usage: node scripts/sim-bench.mjs [--load runs/terrarium-dense5.json] [--ticks 600] [--warm 60]
 *          [--phases 1]   time each phase of step() (adds a little overhead)
 *          [--prof 1]     run under the V8 sampling profiler and print the top self-time functions
 */
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { Session } from "node:inspector/promises";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const options = { load: "runs/terrarium-dense5.json", ticks: 600, warm: 60, phases: 0, prof: 0, micro: 0 };
for (let i = 2; i < process.argv.length; i += 2) {
  const name = process.argv[i].replace(/^--/, "");
  if (!(name in options)) throw new Error(`Unknown option --${name}`);
  options[name] = typeof options[name] === "string" ? process.argv[i + 1] : Number(process.argv[i + 1]);
}

const dir = await mkdtemp(join(tmpdir(), "sim-bench-"));
const outfile = join(dir, "entry.mjs");
let mod;
let bundleLines = [];
try {
  await build({
    stdin: { contents: 'export { AbiogenesisSim } from "./src/abiogenesis/sim";', resolveDir: projectRoot, sourcefile: "entry.ts", loader: "ts" },
    outfile,
    bundle: true,
    platform: "node",
    target: "node20",
    format: "esm",
    logLevel: "warning"
  });
  mod = await import(pathToFileURL(outfile).href);
  bundleLines = readFileSync(outfile, "utf8").split(/\r?\n/);
} finally {
  await rm(dir, { recursive: true, force: true });
}

const saved = JSON.parse(readFileSync(resolve(projectRoot, options.load), "utf8"));
const sim = new mod.AbiogenesisSim(saved.settings ?? {}, saved.randomSeed ?? 1);
sim.rebuildSimulationFromState(saved);

if (options.phases) {
  // Wrap each private phase method so the time inside it is attributed to it.
  const proto = Object.getPrototypeOf(sim);
  const names = ["applyForcing", "updateVents", "maybeUpdateFlowField", "spawnFood", "mergeDenseFoodIntoClouds", "updateFood", "decaySediment", "updateFoodClouds", "updateChemicalHaze", "rebuildSpatialGrids", "updateUpgradeParticles", "updateProtocells", "maybeSpontaneousOrigin", "captureRuntimeState", ...(options.phases > 1 ? ["sampleCellFlow", "cellMetabolicCost", "tryPredation", "tryParasitism", "absorbFood", "absorbFoodClouds", "absorbChemicalHaze", "absorbDeposit", "senseForController", "splitCell", "tryGeneTransfer", "updateColonies", "recordCellDeath", "releaseDetritus", "cellFloorY", "terrainFor", "assimilate"] : [])];
  globalThis.__phase = new Map();
  for (const name of names) {
    const original = proto[name];
    if (typeof original !== "function") continue;
    proto[name] = function (...args) {
      const t0 = performance.now();
      try {
        return original.apply(this, args);
      } finally {
        globalThis.__phase.set(name, (globalThis.__phase.get(name) ?? 0) + performance.now() - t0);
      }
    };
  }
  const env = sim.envFields;
  const envStep = env.step.bind(env);
  env.step = (...args) => {
    const t0 = performance.now();
    envStep(...args);
    globalThis.__phase.set("envFields.step", (globalThis.__phase.get("envFields.step") ?? 0) + performance.now() - t0);
  };
}

for (let tick = 0; tick < options.warm; tick += 1) sim.step(1);
if (options.micro) {
  // Time single helpers in isolation over the current cells (diagnostic; does not step the world).
  const cells = sim.state.protocells;
  const out = { vx: 0, vy: 0 };
  const time = (label, fn) => {
    const reps = 20;
    const t0 = performance.now();
    for (let r = 0; r < reps; r += 1) for (const cell of cells) fn(cell);
    console.log(`  micro ${label.padEnd(22)} ${(((performance.now() - t0) / (reps * cells.length)) * 1000).toFixed(3)} us/call`);
  };
  console.log(`  habitat zones ${sim.state.habitatZones.length}, flow field ${sim.state.flowField.width}x${sim.state.flowField.height}`);
  time("sampleCellFlow", (c) => sim.sampleCellFlow(c.x, c.y, out));
  time("sampleFlow", (c) => sim.sampleFlow(c.x, c.y, out));
  time("sampleCellFlow again", (c) => sim.sampleCellFlow(c.x, c.y, out));
  time("sampleFlow", (c) => sim.sampleFlow(c.x, c.y, out));
  time("cellSwellGridFor", () => sim.cellSwellGridFor());
  time("terrainFor", () => sim.terrainFor());
  const terrain = sim.terrainFor();
  const probe = { d: 0, nx: 0, ny: -1 };
  if (terrain) time("terrain.shapeFlow", (c) => terrain.shapeFlow(c.x, c.y, out, probe));
  time("cellMetabolicCost", (c) => sim.cellMetabolicCost(c));
  time("cellFloorY", (c) => sim.cellFloorY(c.x));
  process.exit(0);
}
if (globalThis.__phase) globalThis.__phase.clear();

let session;
if (options.prof) {
  session = new Session();
  session.connect();
  await session.post("Profiler.enable");
  await session.post("Profiler.setSamplingInterval", { interval: 200 });
  await session.post("Profiler.start");
}
const startCells = sim.state.protocells.length;
const started = performance.now();
for (let tick = 0; tick < options.ticks; tick += 1) sim.step(1);
const elapsed = performance.now() - started;

const hash = createHash("sha256");
for (const cell of sim.state.protocells) hash.update(`${cell.id}:${cell.x}:${cell.y}:${cell.vx}:${cell.vy}:${cell.energy};`);
for (const particle of sim.state.chemicalParticles) hash.update(`${particle.id}:${particle.x}:${particle.y};`);
hash.update(JSON.stringify(sim.state.deathsByCause ?? {}));
hash.update(String(sim.state.randomState));

console.log(`sim-bench: ${options.load}, ${options.ticks} ticks, cells ${startCells} -> ${sim.state.protocells.length}, food ${sim.state.chemicalParticles.length}`);
console.log(`  ${(elapsed / options.ticks).toFixed(2)} ms/tick`);
console.log(`  state hash ${hash.digest("hex").slice(0, 16)}`);
if (globalThis.__phase) {
  const rows = [...globalThis.__phase.entries()].sort((a, b) => b[1] - a[1]);
  for (const [name, ms] of rows) console.log(`  ${name.padEnd(26)} ${(ms / options.ticks).toFixed(2)} ms/tick`);
}
if (session) {
  const { profile } = await session.post("Profiler.stop");
  const self = new Map();
  const byId = new Map(profile.nodes.map((node) => [node.id, node]));
  const dtByNode = new Map();
  for (let i = 0; i < profile.samples.length; i += 1) dtByNode.set(profile.samples[i], (dtByNode.get(profile.samples[i]) ?? 0) + (profile.timeDeltas[i] ?? 0));
  let total = 0;
  for (const [id, dt] of dtByNode) {
    const frame = byId.get(id).callFrame;
    const key = `${frame.functionName || "(anon)"} ${frame.url.split("/").pop()}:${frame.lineNumber + 1}`;
    self.set(key, (self.get(key) ?? 0) + dt);
    total += dt;
  }
  console.log("  top self time:");
  for (const [key, dt] of [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(`    ${((dt / total) * 100).toFixed(1).padStart(5)}%  ${key}`);
  // Line-level ticks inside the bundle (hot lines anywhere), with the line's text.
  const lineTicks = new Map();
  let tickTotal = 0;
  for (const node of profile.nodes) {
    if (!node.callFrame.url.endsWith("entry.mjs")) continue;
    for (const { line, ticks } of node.positionTicks ?? []) {
      lineTicks.set(line, (lineTicks.get(line) ?? 0) + ticks);
      tickTotal += ticks;
    }
  }
  console.log("  hot lines:");
  for (const [line, ticks] of [...lineTicks.entries()].sort((a, b) => b[1] - a[1]).slice(0, options.prof > 1 ? options.prof : 40)) {
    console.log(`    ${((ticks / tickTotal) * 100).toFixed(1).padStart(5)}%  ${String(line).padStart(5)}  ${(bundleLines[line - 1] ?? "").trim().slice(0, 110)}`);
  }
}
