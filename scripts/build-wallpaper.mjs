// Builds the self-contained wallpaper (WP-12): dist-wallpaper/index.html.
//
// Chrome-family browsers (Lively's WebView2 included) refuse <script type="module">
// on file:// pages, so the wallpaper is bundled by esbuild as a minified IIFE and
// inlined, with its CSS, into a single HTML file that opens straight from disk.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const outDir = join(projectRoot, "dist-wallpaper");
const outFile = join(outDir, "index.html");

const result = await build({
  entryPoints: [join(projectRoot, "src", "wallpaper", "main.ts")],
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

const html = template
  .replace(devComment, "")
  .replace(moduleScript, () => `\n    <style>${safeCss}</style>`)
  .replace(/<\/body>/i, () => `  <script>${safeJs}</script>\n  </body>`);

await mkdir(outDir, { recursive: true });
await writeFile(outFile, html, "utf8");
console.log(`Wrote ${outFile} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KiB)`);
