#!/usr/bin/env node
// Founder probe (food web overhaul): follows the first cell of a producer-first world and prints
// where it is, the water it sits in (reductant R, temperature T) and what it earns.
// usage: node scripts/founder-probe.mjs [seed] [ticks] [every]   (EP_SETTINGS='{"k":v}' overrides)
import { build } from "esbuild";
import { unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [seedArg = "1", ticksArg = "6000", everyArg = "500"] = process.argv.slice(2);
const outfile = join(root, "runs", `founder-probe-${process.pid}.mjs`);
await build({ stdin: { contents: 'export { AbiogenesisSim } from "./src/abiogenesis/sim"; export { ENV_R, ENV_T, ENV_C } from "./src/abiogenesis/env/fields";', resolveDir: root, sourcefile: "p.ts", loader: "ts" }, outfile, bundle: true, platform: "node", format: "esm", logLevel: "error" });
const { AbiogenesisSim, ENV_R, ENV_T, ENV_C } = await import(pathToFileURL(outfile).href);
const extra = process.env.EP_SETTINGS ? JSON.parse(process.env.EP_SETTINGS) : {};
const sim = new AbiogenesisSim({ environmentVariant: "terrarium", worldWidth: 1280, worldHeight: 720, dayNightMode: "off", producerFirst: 1, carbonCurrency: 1, ...extra }, Number(seedArg));
sim.applyCommand({ type: "seedProtocells", count: 1 });
sim.incomeByCell = new Map();
let last = 0;
for (let t = 0; t <= Number(ticksArg); t += 1) {
  if (t % Number(everyArg) === 0) {
    const c = sim.state.protocells[0];
    if (!c) { console.log(`t ${t}: no cells`); break; }
    const env = sim.envFields;
    const row = sim.incomeByCell.get(c.id);
    const earned = row ? row[1] : 0;
    console.log(`t ${String(t).padStart(6)} n ${sim.state.protocells.length} x ${c.x.toFixed(0)} y ${c.y.toFixed(0)} buoy ${c.buoyancy.toFixed(2)} R ${env.sample(ENV_R, c.x, c.y).toFixed(3)} water ${env.sampleWater(ENV_R, c.x, c.y).toFixed(3)} T ${env.sample(ENV_T, c.x, c.y).toFixed(3)} opt ${c.enzymeTemp[1].toFixed(3)} C ${env.sample(ENV_C, c.x, c.y).toFixed(4)} energy ${c.energy.toFixed(1)}/${c.maxEnergy} carbon ${(c.carbon ?? 0).toFixed(1)} earned ${(earned - last).toFixed(2)}`);
    last = earned;
  }
  sim.step(1);
}
try { unlinkSync(outfile); } catch {}
