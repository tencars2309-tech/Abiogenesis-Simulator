#!/usr/bin/env node
/**
 * Terrain diagnostics for the terrarium world (headless, no rendering).
 *
 * Runs the sim and reports where cells and food end up relative to the rock,
 * plus the chemistry and light in each named place, so a terrain or flow change
 * can be checked without a screenshot.
 *
 * Usage: node scripts/terrain-probe.mjs [--ticks 3000] [--cells 40] [--seed 1] [--width 1920] [--height 1080]
 *          [--save state.json] [--load state.json] [--spacing 0.22] [--every 2000]
 *   --save / --load  write the final world, or start from a saved one (to time a crowded world quickly)
 *   --spacing        cell-to-cell push strength (0 = off), to measure what it costs
 *   --every          print population by tenth of the width every N ticks
 *   --burrowers      give this many of the cells resting on mud a burrow gene (to test whether the trait persists)
 *   --holdfasts      give this many of the cells closest to rock walls and ceilings an adhesion gene (grip 0.6)
 *   --cap            population soft cap (the wallpaper uses 1300; the sim default is 2500)
 */
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const options = { ticks: 3000, cells: 40, seed: 1, width: 1920, height: 1080, spacing: -1, save: "", load: "", every: 0, cap: 0, burrowers: 0, holdfasts: 0 };
for (let i = 2; i < process.argv.length; i += 2) {
  const name = process.argv[i].replace(/^--/, "");
  if (!(name in options)) throw new Error(`Unknown option --${name}`);
  options[name] = typeof options[name] === "string" ? process.argv[i + 1] : Number(process.argv[i + 1]);
}

async function load() {
  const dir = await mkdtemp(join(tmpdir(), "terrain-probe-"));
  const outfile = join(dir, "entry.mjs");
  try {
    await build({
      stdin: {
        contents: [
          'export { AbiogenesisSim } from "./src/abiogenesis/sim";',
          'export { terrariumTerrain } from "./src/world/terrariumGeometry";',
          'export { ENV_T, ENV_R, ENV_O, ENV_C } from "./src/abiogenesis/env/fields";'
        ].join("\n"),
        resolveDir: projectRoot,
        sourcefile: "entry.ts",
        loader: "ts"
      },
      outfile,
      bundle: true,
      platform: "node",
      target: "node20",
      format: "esm",
      logLevel: "warning"
    });
    return await import(pathToFileURL(outfile).href);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const PLACES = [
  { name: "sunlit shelf", x: 0.08, y: 0.42 },
  { name: "open water", x: 0.5, y: 0.2 },
  { name: "cliff cave", x: 0.26, y: 0.6 },
  { name: "cave roof", x: 0.25, y: 0.545 },
  { name: "smoker mouth", x: 0.441, y: 0.41 },
  { name: "mound foot", x: 0.47, y: 0.71 },
  { name: "trench", x: 0.655, y: 0.9 },
  { name: "terrace", x: 0.83, y: 0.63 },
  { name: "flange pool", x: 0.9, y: 0.5 }
];

const { AbiogenesisSim, terrariumTerrain, ENV_T, ENV_R, ENV_O, ENV_C } = await load();
const sim = new AbiogenesisSim({ environmentVariant: "terrarium", worldWidth: options.width, worldHeight: options.height, dayNightMode: "off" }, options.seed);
if (options.load) sim.rebuildSimulationFromState(JSON.parse(readFileSync(options.load, "utf8")));
else sim.applyCommand({ type: "seedProtocells", count: options.cells });
if (options.spacing >= 0) sim.settings.cellSpacingStrength = options.spacing;
if (options.cap > 0) sim.applyCommand({ type: "setPopulationSoftCap", value: options.cap });
const terrain = terrariumTerrain(options.width, options.height);
if (options.burrowers > 0) {
  // The cells already resting closest to muddy seabed, wherever that is.
  const heightAboveMud = (cell) => (terrain.sedimentDepth(cell.x) > 4 ? Math.abs(terrain.floorY(cell.x) - cell.y) : Infinity);
  const chosen = [...sim.state.protocells].sort((a, b) => heightAboveMud(a) - heightAboveMud(b)).slice(0, options.burrowers);
  for (const cell of chosen) {
    cell.burrow = 0.45;
    cell.buoyancy = 0.3;
  }
}

if (options.holdfasts > 0) {
  // Cells nearest rock that is not the seabed below them (walls, chimney sides, ledge undersides).
  const wallDistance = (cell) => {
    const probe = { d: 0, nx: 0, ny: -1 };
    terrain.probe(cell.x, cell.y, probe);
    return probe.ny < -0.5 ? Infinity : Math.abs(probe.d);
  };
  const chosen = [...sim.state.protocells].sort((a, b) => wallDistance(a) - wallDistance(b)).slice(0, options.holdfasts);
  for (const cell of chosen) {
    cell.adhesionSurface = 0.6;
    cell.adhesionKin = Math.max(cell.adhesionKin ?? 0, 0.1);
  }
}

const tenths = () => {
  const counts = new Array(10).fill(0);
  for (const cell of sim.state.protocells) counts[Math.max(0, Math.min(9, Math.floor((cell.x / options.width) * 10)))] += 1;
  return counts.join(" ");
};
const started = performance.now();
let lapStart = started;
for (let tick = 1; tick <= options.ticks; tick += 1) {
  sim.step(1);
  if (options.every > 0 && tick % options.every === 0) {
    const now = performance.now();
    console.log(`  tick ${tick}: ${sim.state.protocells.length} cells [${tenths()}] ${((now - lapStart) / options.every).toFixed(1)} ms/tick`);
    lapStart = now;
  }
}
const msPerTick = (performance.now() - started) / Math.max(1, options.ticks);
if (options.save) writeFileSync(options.save, JSON.stringify(sim.getSerializableSnapshot()));

const cells = sim.state.protocells;
const food = sim.state.chemicalParticles;
const inRock = (items, margin) => items.filter((item) => terrain.distance(item.x, item.y) < margin).length;
const columns = new Array(10).fill(0);
for (const cell of cells) columns[Math.max(0, Math.min(9, Math.floor((cell.x / options.width) * 10)))] += 1;
const holdfasts = cells.filter((cell) => (cell.adhesionSurface ?? 0) >= 0.3);
const onRock = cells.filter((cell) => terrain.distance(cell.x, cell.y) < cell.size * 1.25 + 2).length;
const flow = sim.state.flowField;
let flowInRock = 0;
let rockNodes = 0;
for (let gy = 0; gy < flow.height; gy += 1) {
  for (let gx = 0; gx < flow.width; gx += 1) {
    if (terrain.distance((gx / (flow.width - 1)) * options.width, (gy / (flow.height - 1)) * options.height) >= 0) continue;
    rockNodes += 1;
    flowInRock += Math.hypot(flow.vx[gy * flow.width + gx], flow.vy[gy * flow.width + gx]);
  }
}

console.log(`terrain-probe: ${options.ticks} ticks at ${options.width}x${options.height}, ${msPerTick.toFixed(2)} ms/tick`);
console.log(`cells ${cells.length} (in rock: ${cells.filter((cell) => terrain.distance(cell.x, cell.y) < -1 && !terrain.inSediment(cell.x, cell.y + cell.size)).length}, touching rock: ${onRock}, holdfasts: ${holdfasts.length}, burrowers: ${cells.filter((cell) => (cell.burrow ?? 0) >= 0.2).length}, buried now: ${cells.filter((cell) => cell.y > terrain.floorY(cell.x) + 2 && terrain.sedimentDepth(cell.x) > 0).length})`);
console.log(`cells by tenth of the width: ${columns.join(" ")}`);
const floating = cells.filter((cell) => terrain.distance(cell.x, cell.y) > 40);
const rows = new Array(10).fill(0);
for (const cell of cells) rows[Math.max(0, Math.min(9, Math.floor((cell.y / options.height) * 10)))] += 1;
const mean = (pick) => (cells.length ? cells.reduce((sum, cell) => sum + pick(cell), 0) / cells.length : 0);
console.log(`cells by tenth of the height (top first): ${rows.join(" ")}`);
console.log(`free-floating (more than 40 px from rock): ${floating.length}; mean buoyancy ${mean((cell) => cell.buoyancy).toFixed(2)}; swimmers ${cells.filter((cell) => cell.features.movement).length}`);
const upperColumns = new Array(10).fill(0);
for (const cell of cells) if (cell.y < options.height * 0.35) upperColumns[Math.max(0, Math.min(9, Math.floor((cell.x / options.width) * 10)))] += 1;
console.log(`upper-water cells (top 35%) by tenth of the width: ${upperColumns.join(" ")}`);
const flowAt = (fx, fy) => {
  const field = sim.state.flowField;
  const index = Math.round(fy * (field.height - 1)) * field.width + Math.round(fx * (field.width - 1));
  return `${field.vx[index].toFixed(3)},${field.vy[index].toFixed(3)}`;
};
console.log(`flow (vx,vy) at 20% depth, x = 0.1..0.9: ${[0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9].map((fx) => flowAt(fx, 0.2)).join("  ")}`);
console.log(`flow (vx,vy) at 60% depth, x = 0.3..0.9: ${[0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9].map((fx) => flowAt(fx, 0.6)).join("  ")}`);
console.log(`deaths by cause: ${JSON.stringify(sim.state.deathsByCause ?? {})}; spontaneous origins ${sim.state.spontaneousOrigins ?? 0}`);
console.log(`food ${food.length} (in rock deeper than 2 px: ${inRock(food, -2)}, settled: ${food.filter((particle) => particle.settled).length})`);
console.log(`flow inside rock: ${(flowInRock / Math.max(1, rockNodes)).toExponential(2)} mean speed over ${rockNodes} nodes`);
console.log("place            light   T      R      O       C");
for (const place of PLACES) {
  const x = place.x * options.width;
  const y = place.y * options.height;
  const env = sim.envFields;
  const row = [env.light(x, y), env.sample(ENV_T, x, y), env.sample(ENV_R, x, y), env.sample(ENV_O, x, y), env.sample(ENV_C, x, y)];
  console.log(`${place.name.padEnd(16)} ${row.map((value) => value.toFixed(4).padStart(6)).join(" ")}   d=${terrain.distance(x, y).toFixed(0)}`);
}
