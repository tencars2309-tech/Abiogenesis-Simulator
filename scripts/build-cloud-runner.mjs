import { build } from "esbuild";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));

await build({
  entryPoints: [resolve(projectRoot, "server/cloud-runner.ts")],
  outfile: resolve(projectRoot, "server-dist/cloud-runner.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  sourcemap: false,
  logLevel: "info"
});
