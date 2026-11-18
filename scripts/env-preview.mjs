#!/usr/bin/env node
/**
 * Environment field preview (WP-30 dev tool).
 *
 * Runs the classic world headless for N ticks and writes one PPM heatmap per
 * field (T, R, O, C, light) to runs/env-preview/, plus a stats line per field.
 * Rock (seabed) is drawn dark grey; vent mouths are marked white.
 *
 *   node scripts/env-preview.mjs [--ticks 1000] [--seed 1] [--scale 4] [--cells 0] [--out runs/env-preview]
 *
 * PPM (P6) needs no dependencies; most image viewers (and VS Code extensions,
 * GIMP, IrfanView) open it.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));

function parseArgs(argv) {
  const options = { ticks: 1000, seed: 1, scale: 4, cells: 0, out: join(projectRoot, "runs", "env-preview") };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const name = arg.replace(/^--/, "");
    if (!(name in options) || !arg.startsWith("--")) throw new Error(`Unknown argument ${arg}`);
    const value = argv[++index];
    options[name] = name === "out" ? resolve(value) : Number(value);
  }
  return options;
}

async function loadModules() {
  const directory = await mkdtemp(join(tmpdir(), "abiogenesis-env-preview-"));
  const outfile = join(directory, "entry.mjs");
  try {
    await build({
      stdin: {
        contents: [
          'export { AbiogenesisSim } from "./src/abiogenesis/sim";',
          'export { ENV_T, ENV_R, ENV_O, ENV_C } from "./src/abiogenesis/env/fields";',
          'export { CLASSIC_VENTS } from "./src/world/classicGeometry";'
        ].join("\n"),
        resolveDir: projectRoot,
        sourcefile: "env-preview-entry.ts",
        loader: "ts"
      },
      outfile,
      bundle: true,
      platform: "node",
      target: "node20",
      format: "esm",
      logLevel: "warning"
    });
    return await import(`${pathToFileURL(outfile).href}?run=${Date.now()}`);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

// Perceptual-ish ramp: black -> deep blue -> teal -> yellow -> white.
const RAMP = [
  [0, [0, 0, 0]],
  [0.25, [20, 30, 110]],
  [0.5, [20, 150, 150]],
  [0.75, [240, 210, 40]],
  [1, [255, 255, 255]]
];

function ramp(t) {
  const v = Math.max(0, Math.min(1, t));
  for (let index = 1; index < RAMP.length; index += 1) {
    const [t1, c1] = RAMP[index];
    if (v <= t1) {
      const [t0, c0] = RAMP[index - 1];
      const f = (v - t0) / (t1 - t0);
      return [0, 1, 2].map((k) => Math.round(c0[k] + (c1[k] - c0[k]) * f));
    }
  }
  return RAMP[RAMP.length - 1][1];
}

function heatmap(values, width, height, solid, scale, max, marks) {
  const imageWidth = width * scale;
  const imageHeight = height * scale;
  const header = Buffer.from(`P6\n${imageWidth} ${imageHeight}\n255\n`, "ascii");
  const pixels = Buffer.alloc(imageWidth * imageHeight * 3);
  for (let y = 0; y < imageHeight; y += 1) {
    for (let x = 0; x < imageWidth; x += 1) {
      const index = Math.floor(y / scale) * width + Math.floor(x / scale);
      const color = solid[index] ? [45, 40, 38] : ramp(max > 0 ? values[index] / max : 0);
      const offset = (y * imageWidth + x) * 3;
      pixels[offset] = color[0];
      pixels[offset + 1] = color[1];
      pixels[offset + 2] = color[2];
    }
  }
  for (const [gx, gy] of marks) {
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const x = Math.round(gx * scale) + dx;
        const y = Math.round(gy * scale) + dy;
        if (x < 0 || y < 0 || x >= imageWidth || y >= imageHeight) continue;
        pixels.fill(255, (y * imageWidth + x) * 3, (y * imageWidth + x) * 3 + 3);
      }
    }
  }
  return Buffer.concat([header, pixels]);
}

function stats(values, solid) {
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let count = 0;
  for (let index = 0; index < values.length; index += 1) {
    if (solid[index]) continue;
    const value = values[index];
    if (value < min) min = value;
    if (value > max) max = value;
    sum += value;
    count += 1;
  }
  return { min, max, mean: sum / Math.max(1, count), total: sum };
}

const options = parseArgs(process.argv.slice(2));
const { AbiogenesisSim, ENV_T, ENV_R, ENV_O, ENV_C, CLASSIC_VENTS } = await loadModules();
const sim = new AbiogenesisSim({ environmentVariant: "classic" }, options.seed);
if (options.cells > 0) sim.applyCommand({ type: "seedProtocells", count: options.cells });
const startedAt = performance.now();
for (let tick = 0; tick < options.ticks; tick += 1) sim.step(1);
const elapsed = performance.now() - startedAt;

const env = sim.envFields;
const { width, height, worldWidth, worldHeight, solid } = env;
const marks = sim.state.vents.map((vent) => {
  const lean = CLASSIC_VENTS[vent.id - 1]?.lean ?? 0;
  return [((vent.x + lean * worldWidth) / worldWidth) * (width - 1), (vent.y / worldHeight) * (height - 1)];
});
const light = new Float32Array(width * height);
for (let j = 0; j < height; j += 1) {
  for (let i = 0; i < width; i += 1) light[j * width + i] = env.light((i / (width - 1)) * worldWidth, (j / (height - 1)) * worldHeight);
}

await mkdir(options.out, { recursive: true });
const layers = [
  ["T", env.grids[ENV_T]],
  ["R", env.grids[ENV_R]],
  ["O", env.grids[ENV_O]],
  ["C", env.grids[ENV_C]],
  ["L", light]
];
console.log(`env-preview: seed ${options.seed}, ${options.ticks} ticks in ${(elapsed / 1000).toFixed(1)} s, grid ${width}x${height}`);
for (const [name, values] of layers) {
  const s = stats(values, solid);
  const file = join(options.out, `${name}.ppm`);
  await writeFile(file, heatmap(values, width, height, solid, options.scale, s.max, marks));
  console.log(
    `  ${name}: min ${s.min.toFixed(4)} mean ${s.mean.toFixed(4)} max ${s.max.toFixed(4)} stock ${s.total.toFixed(2)} -> ${file}`
  );
}
