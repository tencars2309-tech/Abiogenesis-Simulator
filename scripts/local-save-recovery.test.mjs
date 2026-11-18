import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const mode = process.argv[2] === "vite" ? "vite" : "bridge";
const testRoot = await mkdtemp(join(tmpdir(), "abiogenesis-local-save-recovery-"));
const dataDir = join(testRoot, "saves");
const port = await reservePort();
const endpoint = `http://127.0.0.1:${port}`;
let childOutput = "";

const childArgs = mode === "vite"
  ? [join(projectRoot, "node_modules", "vite", "bin", "vite.js"), "--host", "127.0.0.1", "--port", String(port), "--strictPort"]
  : [join(projectRoot, "server-dist", "local-save-bridge.mjs")];
const child = spawn(process.execPath, childArgs, {
  cwd: projectRoot,
  env: {
    ...process.env,
    LOCAL_SAVE_DIR: dataDir,
    LOCAL_SAVE_PORT: String(port),
    LOCAL_SAVE_HOST: "127.0.0.1",
    PHONE_PREVIEW_TOKEN: ""
  },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true
});
child.stdout.on("data", (chunk) => { childOutput += chunk; });
child.stderr.on("data", (chunk) => { childOutput += chunk; });

try {
  await waitForBridge();

  await resetDataDir();
  await write("latest_save.json", "{broken");
  await write("autosave_1.json", saveJson("older", "2026-01-01T00:00:00.000Z"));
  await write("autosave_2.json", saveJson("newest", "2026-01-03T00:00:00.000Z"));
  let response = await fetch(`${endpoint}/api/local-save/latest`, { cache: "no-store" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-abiogenesis-save-source"), "autosave_2.json");
  assert.equal(JSON.parse(await response.text()).worldState.marker, "newest");
  assert.equal(await readFile(join(dataDir, "latest_save.json"), "utf8"), "{broken", "corrupt latest must be preserved");

  await resetDataDir();
  const unrebuildable = JSON.stringify({
    saveVersion: 1,
    savedAt: "2026-01-06T00:00:00.000Z",
    worldState: { version: 1, marker: "unrebuildable" }
  });
  await write("latest_save.json", unrebuildable);
  await write("autosave_1.json", saveJson("loadable-fallback", "2026-01-05T00:00:00.000Z"));
  response = await fetch(`${endpoint}/api/local-save/latest`, { cache: "no-store" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-abiogenesis-save-source"), "autosave_1.json");
  assert.equal(JSON.parse(await response.text()).worldState.marker, "loadable-fallback");
  assert.equal(await readFile(join(dataDir, "latest_save.json"), "utf8"), unrebuildable, "unrebuildable latest must be preserved");

  await resetDataDir();
  const malformedCellSave = JSON.stringify({
    saveVersion: 1,
    savedAt: "2026-01-07T00:00:00.000Z",
    worldState: {
      version: 1,
      settings: {},
      counters: {},
      species: {},
      protocells: [{ id: 1, x: 10, y: 10, energy: 40, lineageId: 1 }]
    }
  });
  await write("latest_save.json", malformedCellSave);
  await write("autosave_1.json", saveJson("malformed-cell-fallback", "2026-01-06T00:00:00.000Z"));
  response = await fetch(`${endpoint}/api/local-save/latest`, { cache: "no-store" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-abiogenesis-save-source"), "autosave_1.json");
  assert.equal(JSON.parse(await response.text()).worldState.marker, "malformed-cell-fallback");
  assert.equal(await readFile(join(dataDir, "latest_save.json"), "utf8"), malformedCellSave, "malformed latest must be preserved");

  await resetDataDir();
  await write("latest_save.json", saveJson("committed", "2026-01-02T00:00:00.000Z"));
  await write("latest_save.json.4242.tmp", saveJson("staged", "2026-01-04T00:00:00.000Z"));
  response = await fetch(`${endpoint}/api/local-save/latest`, { cache: "no-store" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-abiogenesis-save-source"), "latest_save.json.4242.tmp");
  assert.equal(JSON.parse(await response.text()).worldState.marker, "staged");
  assert.notEqual(await readFile(join(dataDir, "latest_save.json.4242.tmp"), "utf8"), "", "staging file must remain recoverable");

  await resetDataDir();
  await write("latest_save.json", saveJson("created-older", "2026-01-01T00:00:00.000Z", "createdAt"));
  await write("autosave_3.json", saveJson("created-newer", "2026-01-05T00:00:00.000Z", "createdAt"));
  response = await fetch(`${endpoint}/api/local-save/latest`, { cache: "no-store" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-abiogenesis-save-source"), "autosave_3.json");
  assert.equal(JSON.parse(await response.text()).worldState.marker, "created-newer");

  await resetDataDir();
  await write("latest_save.json", "{broken-latest");
  await write("autosave_1.json", JSON.stringify({ saveVersion: 99, worldState: { marker: "incompatible" } }));
  response = await fetch(`${endpoint}/api/local-save/latest`, { cache: "no-store" });
  assert.equal(response.status, 422);
  assert.equal(await readFile(join(dataDir, "latest_save.json"), "utf8"), "{broken-latest");
  assert.match(await readFile(join(dataDir, "autosave_1.json"), "utf8"), /"saveVersion":99/);

  await resetDataDir();
  await write("latest_save.json", saveJson("clear-committed", "2026-01-01T00:00:00.000Z"));
  await write("autosave_1.json.9999.tmp", saveJson("clear-staged", "2026-01-02T00:00:00.000Z"));
  response = await fetch(`${endpoint}/api/local-save/save`, { method: "DELETE" });
  assert.equal(response.status, 200);
  response = await fetch(`${endpoint}/api/local-save/latest`, { cache: "no-store" });
  assert.equal(response.status, 404, "explicit clear must also remove staged recovery files");

  await resetDataDir();
  response = await fetch(`${endpoint}/api/local-save/latest`, { cache: "no-store" });
  assert.equal(response.status, 404);

  console.log(`${mode === "vite" ? "Vite local save middleware" : "local save bridge"} recovery tests passed`);
} finally {
  child.kill();
  await Promise.race([once(child, "exit"), new Promise((resolve) => setTimeout(resolve, 2_000))]);
  const resolvedTempRoot = `${tmpdir()}${sep}`.toLowerCase();
  if (!testRoot.toLowerCase().startsWith(resolvedTempRoot)) {
    throw new Error(`Refusing to clean non-temporary test path: ${testRoot}`);
  }
  await rm(testRoot, { recursive: true, force: true });
}

function saveJson(marker, timestamp, timestampField = "savedAt") {
  return JSON.stringify({
    saveVersion: 1,
    [timestampField]: timestamp,
    worldState: { marker }
  });
}

async function write(name, contents) {
  const path = join(dataDir, name);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, contents, "utf8");
}

async function resetDataDir() {
  await rm(dataDir, { recursive: true, force: true });
  await mkdir(dataDir, { recursive: true });
}

async function waitForBridge() {
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Local save bridge exited early.\n${childOutput}`);
    try {
      const response = await fetch(`${endpoint}/api/local-save/health`, { cache: "no-store" });
      if (response.ok) return;
    } catch {
      // The bridge may still be binding its port.
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Timed out waiting for local save bridge.\n${childOutput}`);
}

async function reservePort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Could not reserve a local test port.");
  const selectedPort = address.port;
  server.close();
  await once(server, "close");
  return selectedPort;
}
