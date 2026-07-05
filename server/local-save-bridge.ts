import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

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
      if (!existsSync(latestSavePath)) {
        sendJson(response, 404, { ok: false, error: "No local Abiogenesis save found.", save: saveInfo() });
        return;
      }

      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      response.end(readFileSync(latestSavePath, "utf8"));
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
  if (!parsed.worldState && !parsed.state) throw new Error("Save body must contain worldState.");
  return parsed;
}

function clearSaves(): void {
  if (!existsSync(dataDir)) return;
  for (const name of readdirSync(dataDir)) {
    if (name === "latest_save.json" || /^autosave_[1-3]\.json$/.test(name)) {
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
