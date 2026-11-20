#!/usr/bin/env node
// Emergence probe (evolution v3): how movement, feeding pathways, predators, walls, holdfasts and
// burrowers arise and strengthen over a run. Prints one line every <every> ticks.
// usage: node scripts/emergence-probe.mjs <projectRoot> <srcRoot> [variant] [ticks] [every] [seed]
//   srcRoot = the project root, or an extracted old tree (git archive b31e2b8 src | tar -x -C <dir>) for A/B
//   EM_SETTINGS='{"horizontalTransferRate":0}' overrides sim settings
import { build } from "esbuild";
import { pathToFileURL } from "node:url";
const [root, srcRoot, variant = "classic", ticksArg = "30000", everyArg = "3000", seedArg = "1"] = process.argv.slice(2);
const ticks = Number(ticksArg), every = Number(everyArg), seed = Number(seedArg);
const outfile = `${root}/runs/emergence-${Math.abs(srcRoot.length * 31 + variant.length)}-${seed}-${variant}.mjs`;
await build({ stdin: { contents: 'export { AbiogenesisSim } from "./src/abiogenesis/sim";', resolveDir: srcRoot, sourcefile: "e.ts", loader: "ts" }, outfile, bundle: true, platform: "node", format: "esm", logLevel: "error" });
const { AbiogenesisSim } = await import(pathToFileURL(outfile).href);
const extra = process.env.EM_SETTINGS ? JSON.parse(process.env.EM_SETTINGS) : {};
const sim = new AbiogenesisSim({ environmentVariant: variant, worldWidth: 1280, worldHeight: 720, dayNightMode: "off", ...extra }, seed);
sim.applyCommand({ type: "seedProtocells", count: 12 });
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const t0 = performance.now();
for (let t = 1; t <= ticks; t++) {
  sim.step(1);
  if (t % every !== 0) continue;
  const cells = sim.state.protocells;
  const n = Math.max(1, cells.length);
  const movers = cells.filter((c) => c.features.movement);
  const force = mean(movers.map((c) => mean(c.features.movement.flagella.map((f) => f.force))));
  const thrust = mean(movers.map((c) => c.features.movement.flagella.reduce((a, f) => a + f.force, 0) * (60 / c.features.movement.interval)));
  const flag = mean(movers.map((c) => c.features.movement.flagella.length));
  const interval = mean(movers.map((c) => c.features.movement.interval));
  const rhythm = movers.filter((c) => c.features.movement.rhythmicBeating?.enabled).length;
  const pred = cells.filter((c) => c.features.carnivorous).length;
  const pw = (k) => mean(cells.map((c) => (c.pathways ?? c.enzymes ?? [1, 0, 0, 0, 0])[k] ?? 0));
  const alive = Object.values(sim.state.species).filter((s) => !s.extinct && s.population > 0).length;
  const walls = cells.filter((c) => c.features.cellWall).length;
  const para = cells.filter((c) => c.parasiteLevel > 0).length;
  const hold = cells.filter((c) => (c.adhesionSurface ?? 0) >= 0.3).length;
  const bur = cells.filter((c) => (c.burrow ?? 0) >= 0.2).length;
  const gen = Math.max(0, ...cells.map((c) => c.generation));
  console.log(
    `t ${String(t).padStart(6)} pop ${String(cells.length).padStart(4)} gen ${String(gen).padStart(3)} sp ${String(alive).padStart(3)} | movers ${((100 * movers.length) / n).toFixed(0).padStart(3)}% force ${force.toFixed(3)} flag ${flag.toFixed(2)} int ${interval.toFixed(0).padStart(3)} thrust/s ${thrust.toFixed(3)} rhythm ${rhythm} | pred ${pred} wall ${walls} para ${para} | engulf ${pw(3).toFixed(3)} chemo ${pw(1).toFixed(3)} photo ${pw(2).toFixed(3)} osmo ${pw(4).toFixed(3)} graze ${pw(0).toFixed(2)} | hold ${hold} bur ${bur} | ${((performance.now() - t0) / t).toFixed(1)}ms`
  );
}
