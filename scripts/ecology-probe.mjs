#!/usr/bin/env node
// Ecology probe: who lives where and on what. Prints one block every <every> ticks:
//   population, species, generation; ways of life (cells whose pathway is established,
//   >= 0.25: chemosynthesis, light, dissolved carbon; predators = engulf >= 0.2);
//   energy income by source over the last interval (sim.income, after assimilation);
//   where cells are (tenths of the width; water column top/middle/bottom; buried);
//   chemistry (mean O and C) and food stock.
// usage: node scripts/ecology-probe.mjs [variant] [ticks] [every] [seed] [founders]
//   EP_SETTINGS='{"key":value}' overrides sim settings; EP_SAVE=<file> writes the final world.
import { build } from "esbuild";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [variant = "terrarium", ticksArg = "60000", everyArg = "6000", seedArg = "1", foundersArg = "12"] = process.argv.slice(2);
const ticks = Number(ticksArg), every = Number(everyArg), seed = Number(seedArg), founders = Number(foundersArg);
const outfile = join(root, "runs", `ecology-probe-${process.pid}.mjs`);
await build({
  stdin: { contents: 'export { AbiogenesisSim, INCOME_NAMES } from "./src/abiogenesis/sim"; export { ENV_O, ENV_C } from "./src/abiogenesis/env/fields";', resolveDir: root, sourcefile: "p.ts", loader: "ts" },
  outfile,
  bundle: true,
  platform: "node",
  format: "esm",
  logLevel: "error"
});
const { AbiogenesisSim, INCOME_NAMES, ENV_O, ENV_C } = await import(pathToFileURL(outfile).href);
const extra = process.env.EP_SETTINGS ? JSON.parse(process.env.EP_SETTINGS) : {};
const W = 1280, H = 720;
const sim = new AbiogenesisSim({ environmentVariant: variant, worldWidth: W, worldHeight: H, dayNightMode: "off", ...extra }, seed);
sim.applyCommand({ type: "seedProtocells", count: founders });

// Plasmid carriers by pathway, median strength and transfer, and how fed carriers are vs the rest.
function plasmidLine(cells) {
  const carriers = cells.filter((c) => c.plasmidPathway !== undefined);
  if (carriers.length === 0) return "0";
  const by = { 1: 0, 2: 0, 4: 0 };
  for (const c of carriers) by[c.plasmidPathway] = (by[c.plasmidPathway] ?? 0) + 1;
  const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] ?? 0; };
  const fed = (xs) => (xs.length ? xs.reduce((a, c) => a + c.energy / c.maxEnergy, 0) / xs.length : 0);
  const rest = cells.filter((c) => c.plasmidPathway === undefined);
  return `${carriers.length} [chemo ${by[1]} photo ${by[2]} osmo ${by[4]}; str ${med(carriers.map((c) => c.plasmidStrength)).toFixed(2)} xfer ${med(carriers.map((c) => c.plasmidTransfer)).toFixed(2)}; fed ${fed(carriers).toFixed(2)} vs ${fed(rest).toFixed(2)}]`;
}
const pct = (a, n) => `${((100 * a) / Math.max(1, n)).toFixed(0)}%`;
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
let lastIncome = Array.from(sim.income);
let lastFixed = 0;
// NR-1 success test: per-cell income over each interval (sim.incomeByCell, diagnostics only).
sim.incomeByCell = new Map();
// A true specialist: grazing strength below 0.5 and more than half its own income over the last
// interval from one chemistry (chemosynthesis, light or dissolved carbon). Only cells with income.
function trueSpecialists(cells, byCell) {
  const out = { chemo: 0, photo: 0, osmo: 0 };
  for (const c of cells) {
    if (((c.pathways ?? [1])[0] ?? 0) >= 0.5) continue;
    const row = byCell.get(c.id);
    if (!row) continue;
    const total = row[0] + row[1] + row[2] + row[3] + row[4];
    if (!(total > 0)) continue;
    if (row[1] > 0.5 * total) out.chemo += 1;
    else if (row[2] > 0.5 * total) out.photo += 1;
    else if (row[3] > 0.5 * total) out.osmo += 1;
  }
  return out;
}
const t0 = performance.now();
for (let t = 1; t <= ticks; t += 1) {
  sim.step(1);
  if (t % every !== 0) continue;
  const cells = sim.state.protocells;
  const n = cells.length;
  const pw = (c, k) => (c.pathways ?? [1, 0, 0, 0, 0])[k] ?? 0;
  const chemo = cells.filter((c) => pw(c, 1) >= 0.25).length;
  const photo = cells.filter((c) => pw(c, 2) >= 0.25).length;
  const osmo = cells.filter((c) => pw(c, 4) >= 0.25).length;
  const engulfers = cells.filter((c) => pw(c, 3) >= 0.1).length;
  const pred = cells.filter((c) => c.features.carnivorous).length;
  const grazersOnly = cells.filter((c) => pw(c, 1) < 0.25 && pw(c, 2) < 0.25 && pw(c, 4) < 0.25 && !c.features.carnivorous).length;
  // Specialists vs mixed feeders: a pathway is "strong" at 0.25 (engulfing at the predator line, 0.2).
  const spec = { graze: 0, chemo: 0, photo: 0, osmo: 0, hunt: 0 };
  let mixed = 0;
  for (const c of cells) {
    const strong = [];
    if (pw(c, 0) >= 0.25) strong.push("graze");
    if (pw(c, 1) >= 0.25) strong.push("chemo");
    if (pw(c, 2) >= 0.25) strong.push("photo");
    if (pw(c, 4) >= 0.25) strong.push("osmo");
    if (pw(c, 3) >= 0.2) strong.push("hunt");
    if (strong.length === 1) spec[strong[0]] += 1;
    else if (strong.length > 1) mixed += 1;
  }
  const species = Object.values(sim.state.species).filter((s) => !s.extinct && s.population > 0).length;
  const gen = n ? Math.max(...cells.map((c) => c.generation)) : 0;
  const tenths = new Array(10).fill(0);
  let top = 0, middle = 0, bottom = 0, buried = 0;
  for (const c of cells) {
    tenths[Math.max(0, Math.min(9, Math.floor((c.x / W) * 10)))] += 1;
    if (c.y < H / 3) top += 1;
    else if (c.y < (2 * H) / 3) middle += 1;
    else bottom += 1;
    if ((c.burrow ?? 0) >= 0.2) buried += 1;
  }
  const truly = trueSpecialists(cells, sim.incomeByCell);
  sim.incomeByCell = new Map();
  const lowGraze = cells.filter((c) => ((c.pathways ?? [1])[0] ?? 0) < 0.5).length;
  const income = Array.from(sim.income);
  const delta = income.map((v, i) => v - lastIncome[i]);
  lastIncome = income;
  const gained = delta.slice(0, 9).reduce((a, b) => a + b, 0);
  const incomeText = INCOME_NAMES.map((name, i) => [name, delta[i]])
    .filter(([name, v]) => v > 0.005 * Math.max(1, gained) || name === "oxygen" && v > 0)
    .map(([name, v]) => `${name} ${name === "oxygen" ? "-" : ""}${((100 * v) / Math.max(1e-9, gained)).toFixed(1)}%`)
    .join(" ");
  const env = sim.envFields;
  const meanO = env ? env.meanIn(ENV_O, 0, 0, W, H) : 0;
  const meanC = env ? env.meanIn(ENV_C, 0, 0, W, H) : 0;
  const food = sim.state.chemicalParticles.length;
  const cloudEnergy = sim.state.foodClouds.reduce((a, c) => a + c.energy, 0);
  const depositAmount = sim.state.depositCells.reduce((a, d) => a + d.amount, 0);
  console.log(
    `t ${String(t).padStart(6)} pop ${String(n).padStart(4)} sp ${String(species).padStart(3)} gen ${String(gen).padStart(3)} | graze-only ${pct(grazersOnly, n)} chemo ${chemo} photo ${photo} osmo ${osmo} engulf>=.1 ${engulfers} pred ${pred} | means chemo ${mean(cells.map((c) => pw(c, 1))).toFixed(3)} photo ${mean(cells.map((c) => pw(c, 2))).toFixed(3)} osmo ${mean(cells.map((c) => pw(c, 4))).toFixed(3)} engulf ${mean(cells.map((c) => pw(c, 3))).toFixed(3)} | ${((performance.now() - t0) / t).toFixed(1)}ms`
  );
  // Evolution v4: silent pathways per kind and the median step size.
  const dormantCount = [0, 0, 0, 0, 0];
  for (const c of cells) if (c.dormant) c.dormant.forEach((v, k) => { if (v > 0) dormantCount[k] += 1; });
  const scales = cells.map((c) => c.stepScale ?? 1).sort((a, b) => a - b);
  const medianScale = scales.length ? scales[Math.floor(scales.length / 2)] : 1;
  console.log(
    `         specialists graze ${spec.graze} chemo ${spec.chemo} photo ${spec.photo} osmo ${spec.osmo} hunt ${spec.hunt} | mixed ${mixed} | dormant graze ${dormantCount[0]} chemo ${dormantCount[1]} photo ${dormantCount[2]} osmo ${dormantCount[4]} | step ${medianScale.toFixed(2)} | switchers ${cells.filter((c) => (c.switching ?? 0) > 0).length} | viruses ${(sim.state.viruses?.strains ?? []).filter(Boolean).length} infected ${cells.filter((c) => c.virusTimer !== undefined).length} killed ${sim.state.deathsByCause?.virus ?? 0} receptors ${new Set(cells.map((c) => c.receptor)).size} | plasmids ${plasmidLine(cells)} (transfers ${sim.state.plasmidTransfers ?? 0})`
  );
  console.log(
    `         true specialists (graze < 0.5, > half own income from one chemistry) chemo ${truly.chemo} photo ${truly.photo} osmo ${truly.osmo} = ${pct(truly.chemo + truly.photo + truly.osmo, n)} | graze < 0.5: ${lowGraze}
` +
    `         income ${gained.toFixed(0)}: ${incomeText} | x ${tenths.join(" ")} | top ${top} mid ${middle} bottom ${bottom} burrowers ${buried} | O ${meanO.toFixed(4)} C ${meanC.toFixed(4)} | food ${food} clouds ${cloudEnergy.toFixed(0)} deposit ${depositAmount.toFixed(0)}`
  );
  // Food web overhaul: carbon currency (only printed when cells carry carbon).
  if (cells.some((c) => c.carbon !== undefined)) {
    const short = cells.filter((c) => c.energy >= c.maxEnergy * 0.98).length;
    const noGraze = cells.filter((c) => pw(c, 0) <= 0).length;
    console.log(`         carbon: fixed ${(sim.carbonFixed - lastFixed).toFixed(0)} | full of energy, waiting for carbon ${short} | cells that cannot graze ${noGraze} (${pct(noGraze, n)})`);
    lastFixed = sim.carbonFixed;
  }
}
if (process.env.EP_SAVE) writeFileSync(process.env.EP_SAVE, JSON.stringify(sim.getSerializableSnapshot()));
try {
  (await import("node:fs")).unlinkSync(outfile);
} catch {}
