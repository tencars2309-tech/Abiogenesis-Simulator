import { build } from "esbuild";

await build({
  entryPoints: ["server/cloud-runner.ts"],
  outfile: "server-dist/cloud-runner.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  sourcemap: false,
  logLevel: "info"
});
