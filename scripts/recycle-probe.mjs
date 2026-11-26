// NR-2: where does grazing income come from, per habitat? Splits each cell's grazing income into
// food particles from dead cells (detritus, releaseDetritus), from vents/emitters/seeps (fresh),
// marine snow (spawned near the surface), and clouds, haze and the seabed deposit (mixed origin).
// Habitats by x (share of the width): shelf < 0.2, cave < 0.32, mound < 0.58, trench < 0.72,
// terrace beyond. Diagnostics only: wraps private methods, never changes the run.
// usage: node runs/tmp/recycle-probe.mjs <save.json> [ticks] [every]
import { build } from "esbuild";
import { readFileSync, unlinkSync } from "node:fs";
import { pathToFileURL } from "node:url";
const root = process.cwd();
const outfile = `${root}/runs/recycle-probe-${process.pid}.mjs`;
await build({ stdin: { contents: 'export { AbiogenesisSim } from "./src/abiogenesis/sim";', resolveDir: root, sourcefile: "r.ts", loader: "ts" }, outfile, bundle: true, platform: "node", format: "esm", logLevel: "error" });
const { AbiogenesisSim } = await import(pathToFileURL(outfile).href);
unlinkSync(outfile);
const [file, ticksArg = "20000", everyArg = "5000"] = process.argv.slice(2);
const saved = JSON.parse(readFileSync(file, "utf8"));
const sim = new AbiogenesisSim(saved.settings ?? {}, saved.randomSeed ?? 1);
sim.rebuildSimulationFromState(saved);
const W = sim.settings.worldWidth, H = sim.settings.worldHeight;
const HABITATS = ["shelf", "cave", "mound", "trench", "terrace"];
const habitatOf = (x) => { const f = x / W; return f < 0.2 ? 0 : f < 0.32 ? 1 : f < 0.58 ? 2 : f < 0.72 ? 3 : 4; };
const SOURCES = ["detritus", "fresh", "snow", "cloud", "haze", "deposit"];
const SRC = { detritus: 0, fresh: 1, snow: 2, cloud: 3, haze: 4, deposit: 5 };

// Origin of every particle, by id.
const origin = new Map();
for (const p of sim.state.chemicalParticles) origin.set(p.id, SRC.fresh); // unknown at load: counted as fresh
const proto = Object.getPrototypeOf(sim);
const counters = sim.state.counters;
const releaseDetritus = proto.releaseDetritus;
proto.releaseDetritus = function (...args) {
  const first = counters.nextChemicalParticleId;
  const r = releaseDetritus.apply(this, args);
  for (let id = first; id < counters.nextChemicalParticleId; id += 1) origin.set(id, SRC.detritus);
  return r;
};

let byId = new Map();
const table = HABITATS.map(() => new Float64Array(SOURCES.length));
const wrapGain = (name, src) => {
  const original = proto[name];
  proto[name] = function (cell, ...rest) {
    const before = cell.energy;
    const r = original.call(this, cell, ...rest);
    const gained = cell.energy - before;
    if (gained > 0) table[habitatOf(cell.x)][src] += gained;
    return r;
  };
};
wrapGain("absorbFoodClouds", SRC.cloud);
wrapGain("absorbChemicalHaze", SRC.haze);
wrapGain("absorbDeposit", SRC.deposit);
const absorbFood = proto.absorbFood;
proto.absorbFood = function (cell, eaten) {
  const size = eaten.size, before = cell.energy;
  const r = absorbFood.call(this, cell, eaten);
  const gained = cell.energy - before;
  if (gained > 0 && eaten.size > size) {
    const ids = [...eaten].slice(size);
    let total = 0;
    const parts = ids.map((id) => { const p = byId.get(id); const e = p ? p.energy : 0; total += e; return [id, e]; });
    const row = table[habitatOf(cell.x)];
    for (const [id, e] of parts) {
      let src = origin.get(id);
      if (src === undefined) src = SRC.fresh;
      row[src] += total > 0 ? (gained * e) / total : gained / parts.length;
    }
  }
  return r;
};

function report(t) {
  const lines = [`t +${t} pop ${sim.state.protocells.length}`];
  for (let h = 0; h < HABITATS.length; h += 1) {
    const row = table[h];
    const sum = row.reduce((a, b) => a + b, 0);
    const particles = row[SRC.detritus] + row[SRC.fresh] + row[SRC.snow];
    const cells = sim.state.protocells.filter((c) => habitatOf(c.x) === h).length;
    lines.push(`  ${HABITATS[h].padEnd(8)} cells ${String(cells).padStart(4)} grazing ${sum.toFixed(0).padStart(7)} | ` +
      SOURCES.map((s, i) => `${s} ${((100 * row[i]) / Math.max(1e-9, sum)).toFixed(1)}%`).join(" ") +
      ` | of particles: detritus ${((100 * row[SRC.detritus]) / Math.max(1e-9, particles)).toFixed(1)}%`);
    row.fill(0);
  }
  console.log(lines.join("\n"));
}

const ticks = Number(ticksArg), every = Number(everyArg);
for (let t = 1; t <= ticks; t += 1) {
  byId = new Map();
  for (const p of sim.state.chemicalParticles) byId.set(p.id, p);
  const next = counters.nextChemicalParticleId;
  sim.step(1);
  // Particles made this tick outside releaseDetritus: marine snow near the surface, else fresh.
  for (const p of sim.state.chemicalParticles) {
    if (p.id < next || origin.has(p.id)) continue;
    origin.set(p.id, p.y < 0.12 * H ? SRC.snow : SRC.fresh);
  }
  if (t % 500 === 0) { const alive = new Set(sim.state.chemicalParticles.map((p) => p.id)); for (const id of origin.keys()) if (!alive.has(id)) origin.delete(id); }
  if (t % every === 0) report(t);
}
