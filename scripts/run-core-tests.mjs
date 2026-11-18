import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const temporaryDirectory = await mkdtemp(join(tmpdir(), "abiogenesis-tests-"));
const outputFile = join(temporaryDirectory, "core-tests.mjs");

try {
  await build({
    entryPoints: [join(projectRoot, "tests", "core-tests.ts")],
    outfile: outputFile,
    bundle: true,
    platform: "node",
    target: "node20",
    format: "esm",
    sourcemap: "inline",
    define: {
      __ABIogenesis_SOAK__: JSON.stringify(process.argv.includes("--soak"))
    }
  });
  await import(`${pathToFileURL(outputFile).href}?run=${Date.now()}`);
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}
