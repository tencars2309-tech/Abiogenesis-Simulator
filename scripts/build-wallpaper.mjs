// Builds the self-contained wallpaper (WP-12, WP-11): dist-wallpaper/index.html.
//
// Chrome-family browsers (Lively's WebView2 included) refuse <script type="module">
// on file:// pages, so the wallpaper is bundled by esbuild as a minified IIFE and
// inlined, with its CSS, into a single HTML file that opens straight from disk.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
// --seed-save <path>: bake a save file in as the world for the first run (when the
// wallpaper's own storage is empty). Lets Lively start from your lab world, which a
// file:// page cannot otherwise read (WP-60).
const seedSaveArg = process.argv.indexOf("--seed-save");
const seedSavePath = seedSaveArg >= 0 ? process.argv[seedSaveArg + 1] : undefined;
const outDir = join(projectRoot, "dist-wallpaper");
const outFile = join(outDir, "index.html");

// The sim worker (WP-11) is bundled on its own and embedded in the page as a
// string: file:// pages cannot load worker scripts from disk, so the host starts
// it from a Blob URL (src/runtime/simHost.ts spawnSimWorker).
const workerResult = await build({
  entryPoints: [join(projectRoot, "src", "runtime", "simWorker.ts")],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2020",
  minify: true,
  legalComments: "none",
  write: false,
  outdir: join(outDir, ".esbuild-worker"),
  logLevel: "warning"
});
const workerJs = workerResult.outputFiles.filter((file) => file.path.endsWith(".js")).map((file) => file.text).join("\n");
if (!workerJs) throw new Error("esbuild produced no sim worker output.");

const result = await build({
  entryPoints: [join(projectRoot, "src", "wallpaper", "main.ts")],
  define: {
    __SIM_WORKER_SOURCE__: JSON.stringify(workerJs),
    // Only reachable in Vite dev (module worker URL); the define silences esbuild's iife warning.
    "import.meta.url": JSON.stringify("")
  },
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2020",
  minify: true,
  legalComments: "none",
  write: false,
  // Only used to name the in-memory outputs; nothing is written here.
  outdir: join(outDir, ".esbuild"),
  logLevel: "warning"
});

const js = result.outputFiles.filter((file) => file.path.endsWith(".js")).map((file) => file.text).join("\n");
const css = result.outputFiles.filter((file) => file.path.endsWith(".css")).map((file) => file.text).join("\n");
if (!js) throw new Error("esbuild produced no JavaScript output.");

const template = await readFile(join(projectRoot, "wallpaper.html"), "utf8");
const moduleScript = /\s*<script\s+type="module"[^>]*><\/script>/i;
const devComment = /\s*<!--[\s\S]*?-->/g;
if (!moduleScript.test(template)) throw new Error("wallpaper.html has no module script tag to replace.");

// "</script" or "<!--" inside the bundle would end or confuse the inline script element.
const safeJs = js.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
const safeCss = css.replace(/<\/(style)/gi, "<\\/$1");

let seedSaveTag = "";
if (seedSavePath) {
  const seedJson = await readFile(resolve(seedSavePath), "utf8");
  JSON.parse(seedJson); // fail fast on a bad file
  seedSaveTag = `\n  <script type="application/json" id="abiogenesis-seed-save">${seedJson.replace(/<\//g, "<\\/")}</script>`;
  console.log(`Baked starting world from ${seedSavePath} (${(Buffer.byteLength(seedJson) / 1024).toFixed(1)} KiB)`);
}

const html = template
  .replace(devComment, "")
  .replace(moduleScript, () => `\n    <style>${safeCss}</style>`)
  .replace(/<\/body>/i, () => `${seedSaveTag}\n  <script>${safeJs}</script>\n  </body>`);

await mkdir(outDir, { recursive: true });
await writeFile(outFile, html, "utf8");
console.log(
  `Wrote ${outFile} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KiB, sim worker ${(Buffer.byteLength(workerJs) / 1024).toFixed(1)} KiB)`
);
