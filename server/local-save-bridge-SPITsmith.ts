import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { AbiogenesisSim } from "../src/abiogenesis/sim";

const port = Number(process.env.LOCAL_SAVE_PORT ?? 8791);
const host = process.env.LOCAL_SAVE_HOST ?? "127.0.0.1";
const defaultDataDir = process.env.LOCALAPPDATA
  ? join(process.env.LOCALAPPDATA, "AbiogenesisWallpaper", "saves")
  : join(homedir(), ".abiogenesis-wallpaper", "saves");
const dataDir = resolve(process.env.LOCAL_SAVE_DIR ?? defaultDataDir);
const latestSavePath = join(dataDir, "latest_save.json");
const autosavePaths = [1, 2, 3].map((slot) => join(dataDir, `autosave_${slot}.json`));
const namedSaveFilePattern = /^save_[a-z0-9_-]+\.json$/;
const maxBodyBytes = Math.floor(clampNumber(Number(process.env.LOCAL_SAVE_MAX_BODY_BYTES ?? 25_000_000), 1_000_000, 100_000_000));

let autosaveIndex = 0;

type LocalSaveFile = Partial<{
  saveVersion: unknown;
  worldState: unknown;
  state: unknown;
  simName: string;
  createdAt: string;
  savedAt: string;
  summary: {
    cells?: number;
    foodParticles?: number;
    foodClouds?: number;
    lineages?: number;
  };
}>;

mkdirSync(dataDir, { recursive: true });

const server = createServer(async (request, response) => {
  try {
    setCommonHeaders(response);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return;
    }

    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? `${host}:${port}`}`);

    if (request.method === "GET" && url.pathname === "/api/local-save/health") {
      sendJson(response, 200, {
        ok: true,
        mode: "abiogenesis-local-save-bridge",
        dataDir,
        maxBodyBytes,
        save: saveInfo()
      });
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/local-save/latest") {
      const recovered = readNewestLocalSave();
      if (!recovered) {
        const storedFiles = localRecoveryFilePaths();
        sendJson(response, storedFiles.length > 0 ? 422 : 404, {
          ok: false,
          error: storedFiles.length > 0
            ? "Local Abiogenesis save files were found, but none were readable and compatible. They were preserved."
            : "No local Abiogenesis save found.",
          save: saveInfo()
        });
        return;
      }

      response.setHeader("X-Abiogenesis-Save-Source", recovered.sourceName);
      if (recovered.savedAt) response.setHeader("X-Abiogenesis-Save-Saved-At", recovered.savedAt);
      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      response.end(recovered.json);
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/local-save/saves") {
      sendJson(response, 200, { ok: true, saves: listNamedSaves() });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/local-save/saves") {
      const json = await readTextBody(request);
      const parsed = validateSaveJson(json);
      const name = normalizeSaveName(url.searchParams.get("name") ?? parsed.simName);
      const savePath = createNamedSavePath(name);
      writeFileAtomically(savePath, json);
      writeFileAtomically(latestSavePath, json);
      sendJson(response, 200, { ok: true, save: summarizeNamedSave(savePath) });
      return;
    }

    if (request.method === "GET" && url.pathname.startsWith("/api/local-save/saves/")) {
      const id = decodeURIComponent(url.pathname.slice("/api/local-save/saves/".length));
      const savePath = namedSavePathForId(id);
      if (!savePath || !existsSync(savePath)) {
        sendJson(response, 404, { ok: false, error: "Named Abiogenesis save not found." });
        return;
      }

      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      response.end(readFileSync(savePath, "utf8"));
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/local-save/save") {
      const json = await readTextBody(request);
      validateSaveJson(json);
      writeFileAtomically(latestSavePath, json);
      writeFileAtomically(autosavePaths[autosaveIndex], json);
      autosaveIndex = (autosaveIndex + 1) % autosavePaths.length;
      sendJson(response, 200, { ok: true, save: saveInfo() });
      return;
    }

    if (request.method === "DELETE" && url.pathname === "/api/local-save/save") {
      clearSaves();
      sendJson(response, 200, { ok: true, save: saveInfo() });
      return;
    }

    sendJson(response, 404, { ok: false, error: "Unknown Abiogenesis local save endpoint." });
  } catch (error) {
    console.error("[Abiogenesis local save] Request failed.", error);
    sendJson(response, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
  }
});

server.listen(port, host, () => {
  console.info(`[Abiogenesis local save] Listening on http://${host}:${port}.`);
  console.info(`[Abiogenesis local save] Saving to ${latestSavePath}.`);
});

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

function validateSaveJson(json: string): LocalSaveFile {
  const parsed = JSON.parse(json) as LocalSaveFile;
  if (!parsed || typeof parsed !== "object") throw new Error("Save body must be a JSON object.");
  if (parsed.saveVersion !== 1) throw new Error("Save body has an unsupported saveVersion.");
  const worldState = parsed.worldState ?? parsed.state;
  if (!isRecord(worldState) || Array.isArray(worldState)) throw new Error("Save body must contain an object worldState.");
  if (worldState.version !== undefined && worldState.version !== 1) {
    throw new Error(`Save body has an unsupported worldState version: ${String(worldState.version)}.`);
  }
  if (worldState.version === 1) {
    for (const field of ["settings", "counters", "protocells", "species"] as const) {
      if (!(field in worldState)) throw new Error(`Save body worldState version 1 is missing ${field}.`);
    }
  }
  for (const field of ["settings", "stats", "counters", "runtime", "flowField", "chemicalHaze", "species"] as const) {
    const value = worldState[field];
    if (value !== undefined && (!isRecord(value) || Array.isArray(value))) {
      throw new Error(`Save body worldState field ${field} must be an object.`);
    }
  }
  for (const field of [
    "vents",
    "foodEmitters",
    "bottomSeeps",
    "chemicalParticles",
    "foodClouds",
    "depositCells",
    "protocells",
    "upgradeParticles",
    "habitatZones",
    "historyEvents"
  ] as const) {
    const value = worldState[field];
    if (value !== undefined && !Array.isArray(value)) {
      throw new Error(`Save body worldState field ${field} must be an array.`);
    }
  }
  return parsed;
}

function readNewestLocalSave(): {
  json: string;
  sourceName: string;
  savedAt?: string;
} | null {
  const candidates: Array<{
    json: string;
    sourceName: string;
    savedAt?: string;
    orderMs: number;
    priority: number;
    worldState: Record<string, unknown>;
  }> = [];

  for (const [priority, filePath] of localRecoveryFilePaths().entries()) {
    try {
      const json = readFileSync(filePath, "utf8");
      const parsed = validateSaveJson(json);
      const worldState = (parsed.worldState ?? parsed.state) as Record<string, unknown>;
      const savedAt = comparableSaveTimestamp(parsed.savedAt) ?? comparableSaveTimestamp(parsed.createdAt);
      candidates.push({
        json,
        sourceName: filePath.slice(dataDir.length + 1),
        savedAt: savedAt?.value,
        orderMs: savedAt?.milliseconds ?? statSync(filePath).mtimeMs,
        priority,
        worldState
      });
    } catch (error) {
      console.warn(`[Abiogenesis local save] Preserving unreadable recovery candidate ${filePath}.`, error);
    }
  }

  candidates.sort((left, right) => right.orderMs - left.orderMs || left.priority - right.priority);
  if (candidates.length === 0) return null;

  const validationSim = new AbiogenesisSim();
  for (const candidate of candidates) {
    try {
      validationSim.RebuildSimulationFromState(candidate.worldState);
      return candidate;
    } catch (error) {
      console.warn(`[Abiogenesis local save] Preserving recovery candidate ${candidate.sourceName} because it could not rebuild.`, error);
    }
  }
  return null;
}

function localRecoveryFilePaths(): string[] {
  const committedPaths = [latestSavePath, ...autosavePaths].filter((filePath) => existsSync(filePath));
  if (!existsSync(dataDir)) return committedPaths;

  const stagedNames = readdirSync(dataDir)
    .filter((name) => /^(latest_save\.json|autosave_[1-3]\.json)(?:\.\d+)?\.tmp$/.test(name))
    .sort((left, right) => recoveryFilePriority(left) - recoveryFilePriority(right));
  return [...committedPaths, ...stagedNames.map((name) => join(dataDir, name))];
}

function recoveryFilePriority(name: string): number {
  if (name === "latest_save.json" || name.startsWith("latest_save.json.")) return 0;
  const slot = /^autosave_([1-3])\.json/.exec(name)?.[1];
  return slot ? Number(slot) : 4;
}

function comparableSaveTimestamp(value: unknown): { value: string; milliseconds: number } | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const milliseconds = Date.parse(value);
  return Number.isFinite(milliseconds) ? { value, milliseconds } : null;
}

function clearSaves(): void {
  if (!existsSync(dataDir)) return;
  for (const name of readdirSync(dataDir)) {
    if (
      name === "latest_save.json" ||
      /^autosave_[1-3]\.json$/.test(name) ||
      /^(latest_save\.json|autosave_[1-3]\.json)(?:\.\d+)?\.tmp$/.test(name)
    ) {
      unlinkSync(join(dataDir, name));
    }
  }
}

function readTextBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolveBody, rejectBody) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > maxBodyBytes) {
        request.destroy();
        rejectBody(new Error(`Request body is larger than ${maxBodyBytes} bytes.`));
      }
    });
    request.on("end", () => resolveBody(body));
    request.on("error", rejectBody);
  });
}

function setCommonHeaders(response: ServerResponse): void {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "Content-Type");
  response.setHeader("Access-Control-Expose-Headers", "X-Abiogenesis-Save-Source, X-Abiogenesis-Save-Saved-At");
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify(value));
}

function writeFileAtomically(filePath: string, contents: string): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.tmp`;
  writeFileSync(tempPath, contents);
  renameSync(tempPath, filePath);
}

function listNamedSaves(): object[] {
  if (!existsSync(dataDir)) return [];
  return readdirSync(dataDir)
    .filter((name) => namedSaveFilePattern.test(name))
    .map((name) => summarizeNamedSave(join(dataDir, name)))
    .filter((save): save is object => Boolean(save))
    .sort((a, b) => {
      const left = typeof (a as { savedAt?: unknown }).savedAt === "string" ? Date.parse((a as { savedAt: string }).savedAt) : 0;
      const right = typeof (b as { savedAt?: unknown }).savedAt === "string" ? Date.parse((b as { savedAt: string }).savedAt) : 0;
      return right - left;
    });
}

function summarizeNamedSave(filePath: string): object | null {
  try {
    const stats = statSync(filePath);
    const raw = readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as {
      simName?: unknown;
      savedAt?: unknown;
      summary?: unknown;
    };
    const summary = isRecord(parsed.summary) ? parsed.summary : {};
    return {
      id: filePath.slice(dataDir.length + 1, -".json".length),
      name: normalizeSaveName(parsed.simName),
      savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : stats.mtime.toISOString(),
      modifiedAt: stats.mtime.toISOString(),
      bytes: stats.size,
      summary: {
        cells: finiteOptionalNumber(summary.cells),
        foodParticles: finiteOptionalNumber(summary.foodParticles),
        foodClouds: finiteOptionalNumber(summary.foodClouds),
        lineages: finiteOptionalNumber(summary.lineages)
      }
    };
  } catch {
    return null;
  }
}

function createNamedSavePath(saveName: string): string {
  const slug = slugify(saveName).slice(0, 48) || "abiogenesis";
  const id = `save_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}_${slug}`;
  return join(dataDir, `${id}.json`);
}

function namedSavePathForId(id: string): string | null {
  const normalized = id.trim();
  if (!/^save_[a-z0-9_-]{1,140}$/.test(normalized)) return null;
  return join(dataDir, `${normalized}.json`);
}

function normalizeSaveName(value: unknown): string {
  const normalized = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  return normalized ? normalized.slice(0, 80) : "Abiogenesis save";
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function finiteOptionalNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object";
}

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}
