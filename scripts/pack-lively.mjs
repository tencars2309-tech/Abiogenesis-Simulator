#!/usr/bin/env node
// Package the wallpaper for Lively Wallpaper (WP-60).
//
//   node scripts/pack-lively.mjs [--no-build] [--no-thumbnail] [--seed-save <path>]
//
// 1. Builds dist-wallpaper/index.html (npm run build:wallpaper), optionally baking
//    a save file in as the starting world (--seed-save, e.g. your lab save at
//    %LOCALAPPDATA%\AbiogenesisWallpaper\saves\latest_save.json).
// 2. Assembles dist-lively/ with index.html, LivelyInfo.json, LivelyProperties.json
//    and a thumbnail captured from the built page (headless Chrome via shot.mjs).
// 3. Zips it to dist-lively/abyss-lively.zip. In Lively: "+" (Add wallpaper) and
//    drop the zip, or choose the dist-lively folder's index.html.

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

function run(command, commandArgs, label) {
  // No shell: process.execPath may contain spaces ("C:\Program Files\nodejs\node.exe").
  const result = spawnSync(command, commandArgs, { cwd: root, stdio: "inherit" });
  if (result.status !== 0) throw new Error(`${label} failed (exit ${result.status})`);
}

const outDir = join(root, "dist-lively");
const built = join(root, "dist-wallpaper", "index.html");

if (!flag("--no-build")) {
  const seedSave = option("--seed-save");
  const buildArgs = ["scripts/build-wallpaper.mjs"];
  if (seedSave) buildArgs.push("--seed-save", seedSave);
  run(process.execPath, buildArgs, "wallpaper build");
}
if (!existsSync(built)) throw new Error(`Missing ${built}; run without --no-build.`);

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
copyFileSync(built, join(outDir, "index.html"));
copyFileSync(join(root, "lively", "LivelyInfo.json"), join(outDir, "LivelyInfo.json"));
copyFileSync(join(root, "lively", "LivelyProperties.json"), join(outDir, "LivelyProperties.json"));

if (!flag("--no-thumbnail")) {
  const shotDir = join(root, "runs", "shots", "lively-thumbnail");
  rmSync(shotDir, { recursive: true, force: true });
  const url = `${pathToFileURL(join(outDir, "index.html")).href}?seedCells=160&captions=0`;
  try {
    run(process.execPath, ["scripts/shot.mjs", "--url", url, "--sizes", "1280x720", "--at", "20", "--out", shotDir], "thumbnail capture");
    const png = readdirSync(shotDir).find((name) => name.endsWith(".png"));
    if (png) copyFileSync(join(shotDir, png), join(outDir, "thumbnail.png"));
  } catch (error) {
    console.warn(`pack-lively: thumbnail skipped (${error.message}). Lively will show a blank preview.`);
  }
}

const zipPath = join(outDir, "abyss-lively.zip");
const files = ["index.html", "LivelyInfo.json", "LivelyProperties.json", ...(existsSync(join(outDir, "thumbnail.png")) ? ["thumbnail.png"] : [])];
// bsdtar (bundled with Windows 10+) writes zip archives with -a. Call it by its full
// path on Windows: from Git Bash, the GNU tar on PATH reads "C:" as a remote host.
const windowsTar = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\Windows", "System32", "tar.exe") : "";
const tarExe = windowsTar && existsSync(windowsTar) ? windowsTar : "tar";
const zip = spawnSync(tarExe, ["-a", "-c", "-f", zipPath, ...files], { cwd: outDir, stdio: "inherit" });
if (zip.status !== 0) console.warn("pack-lively: could not create the zip; use the dist-lively folder directly.");

console.log(`\nLively package ready:`);
for (const name of readdirSync(outDir)) {
  const size = statSync(join(outDir, name)).size;
  console.log(`  ${join(outDir, name)}  (${(size / 1024).toFixed(1)} KiB)`);
}
console.log(`\nIn Lively: click "+" (Add wallpaper) and drop ${zipPath}`);
