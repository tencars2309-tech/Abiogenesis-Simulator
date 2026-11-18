import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const entryPoint = resolve(projectRoot, "server/live-control-bridge.ts");
const contents = readFileSync(entryPoint, "utf8").replace(
  'from "../src/abiogenesis"',
  'from "./src/abiogenesis/index.ts"'
);

await build({
  stdin: {
    contents,
    loader: "ts",
    resolveDir: projectRoot,
    sourcefile: "server/live-control-bridge.ts"
  },
  outfile: resolve(projectRoot, "server-dist/live-control-bridge.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  sourcemap: false,
  logLevel: "info"
});
