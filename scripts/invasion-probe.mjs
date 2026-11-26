// Invasion test: are chemistry specialists actually fitter than grazers once they exist?
// Runs a terrarium world, then turns every 10th cell into a given feeding style (enzymes tuned
// to the local water) and follows how many cells keep that style.
// usage: node runs/tmp/invasion-probe.mjs <variant> [warmup] [follow] [seed]
//   variant: chemoSpec | chemoMix | photoSpec | osmoSpec | osmoMix;  EP_SETTINGS as in ecology-probe.
import { build } from "esbuild";
import { pathToFileURL } from "node:url";
const root = process.cwd();
const outfile = `${root}/runs/invasion-probe-${process.pid}.mjs`;
await build({ stdin: { contents: 'export { AbiogenesisSim, INCOME_NAMES } from "./src/abiogenesis/sim"; export { ENV_T } from "./src/abiogenesis/env/fields"; export { deriveTraits } from "./src/abiogenesis/bio/heredity";', resolveDir: root, sourcefile: "i.ts", loader: "ts" }, outfile, bundle: true, platform: "node", format: "esm", logLevel: "error" });
const { AbiogenesisSim, INCOME_NAMES, ENV_T, deriveTraits } = await import(pathToFileURL(outfile).href);
const [variant = "chemoSpec", warmArg = "20000", followArg = "40000", seedArg = "1"] = process.argv.slice(2);
const VARIANTS = {
  chemoSpec: { pathways: [0, 1, 0, 0, 0], k: 1 },
  chemoMix: { pathways: [1, 0.5, 0, 0, 0], k: 1 },
  photoSpec: { pathways: [0, 0, 1, 0, 0], k: 2 },
  osmoSpec: { pathways: [0, 0, 0, 0, 1], k: 4 },
  osmoMix: { pathways: [1, 0, 0, 0, 0.5], k: 4 }
};
const v = VARIANTS[variant];
const settings = process.env.EP_SETTINGS ? JSON.parse(process.env.EP_SETTINGS) : {};
const sim = new AbiogenesisSim({ environmentVariant: "terrarium", worldWidth: 1280, worldHeight: 720, dayNightMode: "off", ...settings }, Number(seedArg));
sim.applyCommand({ type: "seedProtocells", count: 12 });
for (let t = 0; t < Number(warmArg); t++) sim.step(1);
const limits = { founderSize: 3.7, minSize: 2.25, maxSize: 7.4, membranePoints: 16 };
let injected = 0;
sim.state.protocells.forEach((c, i) => {
  if (i % 10 !== 0) return;
  c.pathways = v.pathways.slice();
  c.enzymeTemp = c.enzymeTemp.slice();
  c.enzymeTemp[v.k] = sim.envFields.sample(ENV_T, c.x, c.y);
  deriveTraits(c, sim.settings, limits);
  injected++;
});
const count = () => {
  const cells = sim.state.protocells;
  const style = cells.filter((c) => (c.pathways?.[v.k] ?? 0) >= 0.25);
  const meanPw = (k) => style.length ? (style.reduce((a, c) => a + c.pathways[k], 0) / style.length).toFixed(2) : "-";
  return `pop ${cells.length} ${variant} ${style.length} (${((100 * style.length) / Math.max(1, cells.length)).toFixed(1)}%) their graze ${meanPw(0)} own ${meanPw(v.k)}`;
};
console.log(`injected ${injected} | ${count()}`);
let last = Array.from(sim.income);
for (let t = 1; t <= Number(followArg); t++) {
  sim.step(1);
  if (t % 5000 === 0) {
    const inc = Array.from(sim.income), d = inc.map((x, i) => x - last[i]); last = inc;
    const g = d.slice(0, 9).reduce((a, b) => a + b, 0);
    const shares = INCOME_NAMES.map((n, i) => [n, d[i]]).filter(([n, x]) => n !== "oxygen" && x > 0.005 * g).map(([n, x]) => `${n} ${((100 * x) / g).toFixed(1)}%`).join(" ");
    console.log(`+${t} ${count()} | ${shares}`);
  }
}
(await import("node:fs")).unlinkSync(outfile);
