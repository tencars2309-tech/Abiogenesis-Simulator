// What does one unit of each feeding pathway earn, and where? Loads a world, runs it with the
// per-cell income hook (sim.incomeByCell), then for every cell divides its income from each source
// by the effective strength it worked that source at (cell.enzymes). Medians per habitat for
// cells that carry the pathway (effective strength >= 0.05). Diagnostics only.
// usage: node runs/tmp/payoff-probe.mjs <save.json> [ticks]
import { build } from "esbuild";
import { readFileSync, unlinkSync } from "node:fs";
import { pathToFileURL } from "node:url";
const root = process.cwd();
const outfile = `${root}/runs/payoff-probe-${process.pid}.mjs`;
await build({ stdin: { contents: 'export { AbiogenesisSim } from "./src/abiogenesis/sim";', resolveDir: root, sourcefile: "p.ts", loader: "ts" }, outfile, bundle: true, platform: "node", format: "esm", logLevel: "error" });
const { AbiogenesisSim } = await import(pathToFileURL(outfile).href);
unlinkSync(outfile);
const [file, ticksArg = "5000"] = process.argv.slice(2);
const saved = JSON.parse(readFileSync(file, "utf8"));
const sim = new AbiogenesisSim(saved.settings ?? {}, saved.randomSeed ?? 1);
sim.rebuildSimulationFromState(saved);
const W = sim.settings.worldWidth;
const HABITATS = ["shelf", "cave", "mound", "trench", "terrace"];
const habitatOf = (x) => { const f = x / W; return f < 0.2 ? 0 : f < 0.32 ? 1 : f < 0.58 ? 2 : f < 0.72 ? 3 : 4; };
const ticks = Number(ticksArg);
// Effective strength over the window: average of start and end (pathways change only at birth).
const start = new Map(sim.state.protocells.map((c) => [c.id, c.enzymes.slice()]));
sim.incomeByCell = new Map();
const lived = new Map();
for (let t = 0; t < ticks; t += 1) {
  sim.step(1);
  if (t % 50 === 0) for (const c of sim.state.protocells) { const r = lived.get(c.id) ?? { n: 0, h: [0, 0, 0, 0, 0] }; r.n += 1; r.h[habitatOf(c.x)] += 1; r.enz = c.enzymes; lived.set(c.id, r); }
}
// slot: income row index -> enzyme index
const SLOTS = [["graze", 0, 0], ["chemo", 1, 1], ["photo", 2, 2], ["osmo", 3, 4]];
const per = HABITATS.map(() => SLOTS.map(() => []));
for (const [id, row] of sim.incomeByCell) {
  const life = lived.get(id);
  if (!life || life.n < 10) continue; // at least 500 ticks alive in the window
  const h = life.h.indexOf(Math.max(...life.h));
  const ticksAlive = life.n * 50;
  for (let s = 0; s < SLOTS.length; s += 1) {
    const [, slot, k] = SLOTS[s];
    const e = life.enz?.[k] ?? 0;
    if (e < 0.05) continue;
    per[h][s].push((1000 * row[slot]) / (e * ticksAlive));
  }
}
const med = (xs) => { if (!xs.length) return "-"; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)].toFixed(2); };
const top = (xs) => { if (!xs.length) return "-"; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length * 0.9)].toFixed(2); };
console.log(`${file}: income per unit of effective strength per 1000 ticks (median / 90th percentile, cells carrying it)`);
for (let h = 0; h < HABITATS.length; h += 1) {
  console.log(`  ${HABITATS[h].padEnd(8)} ` + SLOTS.map(([n], s) => `${n} ${med(per[h][s])} / ${top(per[h][s])} (n ${per[h][s].length})`).join(" | "));
}
