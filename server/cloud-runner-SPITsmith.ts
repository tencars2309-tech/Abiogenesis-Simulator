import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { AbiogenesisSim, type AbiogenesisCommand, type AbiogenesisRenderSnapshot, type AbiogenesisState } from "../src/abiogenesis";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const projectRoot = resolve(__dirname, "..");
const distDir = resolve(process.env.STATIC_DIR ?? join(projectRoot, "dist"));
const dataDir = resolve(process.env.DATA_DIR ?? join(projectRoot, "abiogenesis-cloud-state"));
const latestSavePath = join(dataDir, "latest_save.json");
const statsLogPath = join(dataDir, "stats.jsonl");
const autosavePaths = [1, 2, 3].map((slot) => join(dataDir, `autosave_${slot}.json`));
const port = Number(process.env.PORT ?? 8787);
const ticksPerSecond = clampNumber(Number(process.env.CLOUD_TICKS_PER_SECOND ?? 20), 1, 120);
const snapshotCacheMs = clampNumber(Number(process.env.CLOUD_SNAPSHOT_CACHE_MS ?? 900), 100, 10_000);
const autosaveMs = clampNumber(Number(process.env.CLOUD_AUTOSAVE_MS ?? 60_000), 5_000, 3_600_000);
const statsLogMs = clampNumber(Number(process.env.CLOUD_STATS_LOG_MS ?? 60_000), 5_000, 3_600_000);
const maxStatsLogBytes = Math.floor(
  clampNumber(Number(process.env.CLOUD_MAX_STATS_LOG_BYTES ?? 5_000_000), 100_000, 100_000_000)
);
const seedCells = Math.floor(clampNumber(Number(process.env.CLOUD_SEED_CELLS ?? 8), 0, 250));
const adminToken = process.env.CLOUD_ADMIN_TOKEN ?? "";
const startedAt = new Date();
let autosaveIndex = 0;
let cachedSnapshotJson = "";
let cachedSnapshotAt = Number.NEGATIVE_INFINITY;

mkdirSync(dataDir, { recursive: true });

const sim = new AbiogenesisSim({
  worldWidth: Math.floor(clampNumber(Number(process.env.CLOUD_WORLD_WIDTH ?? 1600), 320, 10_000)),
  worldHeight: Math.floor(clampNumber(Number(process.env.CLOUD_WORLD_HEIGHT ?? 900), 240, 10_000))
});

loadLatestSave();
sim.applyCommand({ type: "setPaused", value: false });
if (sim.state.protocells.length === 0 && seedCells > 0) {
  sim.applyCommand({ type: "seedProtocells", count: seedCells });
}
const startupSaveResult = saveLatest("startup");
if (!startupSaveResult.ok) {
  console.error("[Abiogenesis cloud] Startup save failed.", startupSaveResult.error);
}

setInterval(() => {
  try {
    sim.step(1);
  } catch (error) {
    console.error("[Abiogenesis cloud] Simulation tick failed.", error);
  }
}, 1000 / ticksPerSecond);

setInterval(() => saveLatest("autosave"), autosaveMs);
setInterval(() => {
  try {
    appendStatsLog();
  } catch (error) {
    console.error("[Abiogenesis cloud] Stats log write failed; simulation is continuing.", error);
  }
}, statsLogMs);

const server = createServer(async (request, response) => {
  try {
    setCommonHeaders(response);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return;
    }

    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
    if (url.pathname === "/api/health") {
      sendJson(response, 200, {
        ok: true,
        mode: "abiogenesis-cloud-runner",
        startedAt: startedAt.toISOString(),
        uptimeSeconds: Math.floor(process.uptime()),
        ticksPerSecond,
        autosaveMs,
        statsLogMs,
        dataDir,
        save: saveInfo(),
        snapshot: summary()
      });
      return;
    }

    if (url.pathname === "/api/render-snapshot") {
      sendJsonText(response, 200, renderSnapshotJson());
      return;
    }

    if (url.pathname === "/api/save") {
      if (!requireAdmin(request, response)) return;
      const result = saveLatest("manual");
      sendJson(response, result.ok ? 200 : 500, result);
      return;
    }

    if (url.pathname === "/api/command") {
      if (!requireAdmin(request, response)) return;
      const command = (await readJsonBody(request)) as AbiogenesisCommand;
      sim.applyCommand(command);
      cachedSnapshotAt = Number.NEGATIVE_INFINITY;
      sendJson(response, 200, { ok: true, command, snapshot: summary() });
      return;
    }

    if (url.pathname === "/api/reset") {
      if (!requireAdmin(request, response)) return;
      sim.clearCurrentSimulation();
      if (seedCells > 0) sim.applyCommand({ type: "seedProtocells", count: seedCells });
      cachedSnapshotAt = Number.NEGATIVE_INFINITY;
      const result = saveLatest("reset");
      sendJson(response, 200, { ok: true, save: result, snapshot: summary() });
      return;
    }

    serveStatic(url.pathname, response);
  } catch (error) {
    console.error("[Abiogenesis cloud] Request failed.", error);
    sendJson(response, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
  }
});

server.listen(port, "0.0.0.0", () => {
  console.info(`[Abiogenesis cloud] Listening on port ${port}.`);
  console.info(`[Abiogenesis cloud] Wallpaper URL: /?wallpaper=true&cloud=true&hud=false`);
  console.info(`[Abiogenesis cloud] Saving to ${latestSavePath}.`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    console.info(`[Abiogenesis cloud] Received ${signal}; saving before shutdown.`);
    saveLatest(signal);
    process.exit(0);
  });
}

function renderSnapshotJson(): string {
  const now = Date.now();
  if (cachedSnapshotJson && now - cachedSnapshotAt < snapshotCacheMs) return cachedSnapshotJson;
  cachedSnapshotJson = JSON.stringify(toSerializableRenderSnapshot(sim.getRenderSnapshot()));
  cachedSnapshotAt = now;
  return cachedSnapshotJson;
}

function toSerializableRenderSnapshot(snapshot: AbiogenesisRenderSnapshot): AbiogenesisRenderSnapshot {
  return {
    ...snapshot,
    flowField: snapshot.flowField
      ? {
          width: snapshot.flowField.width,
          height: snapshot.flowField.height,
          vx: Array.from(snapshot.flowField.vx),
          vy: Array.from(snapshot.flowField.vy)
        }
      : undefined,
    chemicalHaze: snapshot.chemicalHaze
      ? {
          width: snapshot.chemicalHaze.width,
          height: snapshot.chemicalHaze.height,
          energy: Array.from(snapshot.chemicalHaze.energy)
        }
      : undefined,
    stats: sim.getStats()
  };
}

function saveLatest(reason: string): { ok: boolean; reason: string; path: string; bytes?: number; error?: string } {
  try {
    const save = createCloudSaveFile();
    const json = JSON.stringify(save);
    writeFileAtomically(latestSavePath, json);
    writeFileAtomically(autosavePaths[autosaveIndex], json);
    autosaveIndex = (autosaveIndex + 1) % autosavePaths.length;
    return { ok: true, reason, path: latestSavePath, bytes: json.length };
  } catch (error) {
    console.error("[Abiogenesis cloud] Save failed.", error);
    return { ok: false, reason, path: latestSavePath, error: error instanceof Error ? error.message : String(error) };
  }
}

function loadLatestSave(): void {
  if (!existsSync(latestSavePath)) return;
  try {
    const parsed = JSON.parse(readFileSync(latestSavePath, "utf8")) as { worldState?: Partial<AbiogenesisState>; state?: Partial<AbiogenesisState> };
    const worldState = parsed.worldState ?? parsed.state;
    if (!worldState) throw new Error("Save file did not contain worldState.");
    sim.rebuildSimulationFromState(worldState);
    console.info(`[Abiogenesis cloud] Loaded save from ${latestSavePath}.`);
  } catch (error) {
    console.error("[Abiogenesis cloud] Could not load save; starting fresh.", error);
  }
}

function createCloudSaveFile(): object {
  const worldState = serializableWorldState();
  const species = Object.values(worldState.species ?? {});
  const now = new Date().toISOString();
  return {
    saveVersion: 1,
    simName: "Abiogenesis Cloud",
    createdAt: startedAt.toISOString(),
    savedAt: now,
    simTime: worldState.elapsedTicks,
    worldSeed: `mulberry32:${worldState.randomSeed}`,
    camera: { x: 0, y: 0, zoom: 1 },
    environment: {
      variant: worldState.settings.environmentVariant,
      parameters: worldState.settings
    },
    terrain: {
      backgroundIdentifier: worldState.settings.backgroundImagePath,
      backgroundScale: worldState.settings.backgroundImageScale,
      variant: worldState.settings.environmentVariant
    },
    summary: summary(),
    lineageData: species.map((record) => ({
      id: record.id,
      parentSpeciesId: record.parentSpeciesId,
      color: record.color,
      firstSeenTimeYears: record.firstSeenTimeYears,
      name: record.name
    })),
    worldState
  };
}

function serializableWorldState(): AbiogenesisState {
  const state = sim.state;
  return JSON.parse(
    JSON.stringify({
      ...state,
      settings: { ...state.settings },
      stats: sim.getStats(),
      flowField: {
        width: state.flowField.width,
        height: state.flowField.height,
        vx: Array.from(state.flowField.vx),
        vy: Array.from(state.flowField.vy)
      },
      chemicalHaze: {
        width: state.chemicalHaze.width,
        height: state.chemicalHaze.height,
        energy: Array.from(state.chemicalHaze.energy)
      }
    })
  ) as AbiogenesisState;
}

function summary(): object {
  const stats = sim.getStats();
  return {
    ticks: Math.floor(sim.state.elapsedTicks),
    cells: stats.protocellCount,
    activeSpecies: stats.activeSpeciesCount,
    extinctSpecies: stats.extinctSpeciesCount,
    foodParticles: stats.foodParticleCount,
    foodClouds: stats.foodCloudCount,
    predators: stats.carnivorousCellCount,
    parasites: stats.parasiteCellCount,
    births: stats.births,
    deaths: stats.deaths
  };
}

function appendStatsLog(): void {
  const stats = sim.getStats();
  const entry = {
    savedAt: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    elapsedTicks: Math.floor(sim.state.elapsedTicks),
    population: stats.protocellCount,
    speciesCount: stats.activeSpeciesCount,
    foodParticles: stats.foodParticleCount,
    predators: stats.carnivorousCellCount,
    parasites: stats.parasiteCellCount,
    births: stats.births,
    deaths: stats.deaths
  };
  const line = `${JSON.stringify(entry)}\n`;
  rotateStatsLogIfNeeded(Buffer.byteLength(line));
  appendFileSync(statsLogPath, line);
}

function rotateStatsLogIfNeeded(incomingBytes: number): void {
  if (!existsSync(statsLogPath) || statSync(statsLogPath).size + incomingBytes <= maxStatsLogBytes) return;

  const previousStatsLogPath = `${statsLogPath}.1`;
  if (existsSync(previousStatsLogPath)) unlinkSync(previousStatsLogPath);
  renameSync(statsLogPath, previousStatsLogPath);
}

function saveInfo(): object {
  if (!existsSync(latestSavePath)) {
    return {
      exists: false,
      path: latestSavePath
    };
  }

  const stats = statSync(latestSavePath);
  return {
    exists: true,
    path: latestSavePath,
    bytes: stats.size,
    modifiedAt: stats.mtime.toISOString()
  };
}

function serveStatic(pathname: string, response: ServerResponse): void {
  const decodedPath = decodeURIComponent(pathname.split("?")[0] ?? "/");
  const relativePath = decodedPath === "/" ? "index.html" : decodedPath.replace(/^\/+/, "");
  const candidate = normalize(join(distDir, relativePath));
  const filePath = candidate.startsWith(distDir) && existsSync(candidate) && statSync(candidate).isFile()
    ? candidate
    : join(distDir, "index.html");
  const content = readFileSync(filePath);
  response.writeHead(200, { "Content-Type": mimeType(filePath), "Cache-Control": filePath.endsWith("index.html") ? "no-store" : "public, max-age=3600" });
  response.end(content);
}

function requireAdmin(request: IncomingMessage, response: ServerResponse): boolean {
  if (!adminToken) {
    sendJson(response, 403, { ok: false, error: "CLOUD_ADMIN_TOKEN is not configured; admin endpoints are disabled." });
    return false;
  }
  const authorization = request.headers.authorization ?? "";
  if (authorization !== `Bearer ${adminToken}`) {
    sendJson(response, 401, { ok: false, error: "Missing or invalid admin token." });
    return false;
  }
  return true;
}

function readJsonBody(request: IncomingMessage): Promise<unknown> {
  return new Promise((resolveBody, rejectBody) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        request.destroy();
        rejectBody(new Error("Request body too large."));
      }
    });
    request.on("end", () => {
      try {
        resolveBody(body ? JSON.parse(body) : {});
      } catch (error) {
        rejectBody(error);
      }
    });
    request.on("error", rejectBody);
  });
}

function setCommonHeaders(response: ServerResponse): void {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  sendJsonText(response, status, JSON.stringify(value));
}

function sendJsonText(response: ServerResponse, status: number, json: string): void {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(json);
}

function writeFileAtomically(filePath: string, contents: string): void {
  const tempPath = `${filePath}.${process.pid}.tmp`;
  writeFileSync(tempPath, contents);
  renameSync(tempPath, filePath);
}

function mimeType(filePath: string): string {
  switch (extname(filePath).toLowerCase()) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".js":
      return "text/javascript; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    case ".svg":
      return "image/svg+xml";
    default:
      return "application/octet-stream";
  }
}

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}
