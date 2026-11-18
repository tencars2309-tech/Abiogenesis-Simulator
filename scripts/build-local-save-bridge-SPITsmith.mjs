import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const entryPoint = resolve(projectRoot, "server/local-save-bridge.ts");

await build({
  stdin: {
    contents: readFileSync(entryPoint, "utf8"),
    loader: "ts",
    resolveDir: dirname(entryPoint),
    sourcefile: entryPoint
  },
  outfile: resolve(projectRoot, "server-dist/local-save-bridge.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  sourcemap: false,
  logLevel: "info"
});
