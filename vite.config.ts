import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { defineConfig, type ViteDevServer } from "vite";

const localSaveDataDir = resolve(
  process.env.LOCAL_SAVE_DIR ??
    (process.env.LOCALAPPDATA
      ? join(process.env.LOCALAPPDATA, "AbiogenesisWallpaper", "saves")
      : join(homedir(), ".abiogenesis-wallpaper", "saves"))
);
const latestLocalSavePath = join(localSaveDataDir, "latest_save.json");
const localAutosavePaths = [1, 2, 3].map((slot) => join(localSaveDataDir, `autosave_${slot}.json`));
const namedSaveFilePattern = /^save_[a-z0-9_-]+\.json$/;
const localSaveMaxBodyBytes = Math.floor(
  clampNumber(Number(process.env.LOCAL_SAVE_MAX_BODY_BYTES ?? 25_000_000), 1_000_000, 100_000_000)
);

let localAutosaveIndex = 0;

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

export default defineConfig({
  base: "./",
  plugins: [
    {
      name: "abiogenesis-local-save-middleware",
      configureServer(server) {
        installLocalSaveMiddleware(server.middlewares);
      },
      configurePreviewServer(server) {
        installLocalSaveMiddleware(server.middlewares);
      }
    },
    {
      name: "abiogenesis-live-readonly-proxy-guard",
      configureServer(server) {
        const readOnlyLivePaths = new Set([
          "/api/live/health",
          "/api/live/snapshot",
          "/api/live/frame",
          "/api/live/frame/info",
          "/api/live/clip",
          "/api/live/clip/info"
        ]);

        server.middlewares.use((request, response, next) => {
          const pathname = (request.url ?? "").split("?")[0];
          if (readOnlyLivePaths.has(pathname) && request.method !== "GET" && request.method !== "HEAD") {
            response.statusCode = 404;
            response.end("Not found");
            return;
          }
          next();
        });
      }
    }
  ],
  server: {
    allowedHosts: [".trycloudflare.com"],
    proxy: {
      "/api/live/health": {
        target: "http://127.0.0.1:8792",
        changeOrigin: true
      },
      "/api/live/snapshot": {
        target: "http://127.0.0.1:8792",
        changeOrigin: true
      },
      "/api/live/frame": {
        target: "http://127.0.0.1:8792",
        changeOrigin: true
      },
      "/api/live/frame/info": {
        target: "http://127.0.0.1:8792",
        changeOrigin: true
      },
      "/api/live/clip": {
        target: "http://127.0.0.1:8792",
        changeOrigin: true
      },
      "/api/live/clip/info": {
        target: "http://127.0.0.1:8792",
        changeOrigin: true
      }
    }
  }
});

function installLocalSaveMiddleware(middlewares: ViteDevServer["middlewares"]): void {
  middlewares.use((request, response, next) => {
    void handleLocalSaveRequest(request, response, next);
  });
}

async function handleLocalSaveRequest(
  request: IncomingMessage,
  response: ServerResponse,
  next: (error?: unknown) => void
): Promise<void> {
  const pathname = (request.url ?? "").split("?")[0];
  if (!pathname.startsWith("/api/local-save/")) {
    next();
    return;
  }

  try {
    setCommonHeaders(response);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return;
    }

    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (request.method === "GET" && url.pathname === "/api/local-save/health") {
      sendJson(response, 200, {
        ok: true,
        mode: "abiogenesis-vite-local-save",
        dataDir: localSaveDataDir,
        maxBodyBytes: localSaveMaxBodyBytes,
        save: localSaveInfo()
      });
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/local-save/latest") {
      if (!existsSync(latestLocalSavePath)) {
        sendJson(response, 404, { ok: false, error: "No local Abiogenesis save found.", save: localSaveInfo() });
        return;
      }

      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      response.end(readFileSync(latestLocalSavePath, "utf8"));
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
      writeFileAtomically(latestLocalSavePath, json);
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
      writeFileAtomically(latestLocalSavePath, json);
      writeFileAtomically(localAutosavePaths[localAutosaveIndex], json);
      localAutosaveIndex = (localAutosaveIndex + 1) % localAutosavePaths.length;
      sendJson(response, 200, { ok: true, save: localSaveInfo() });
      return;
    }

    if (request.method === "DELETE" && url.pathname === "/api/local-save/save") {
      clearLocalSaves();
      sendJson(response, 200, { ok: true, save: localSaveInfo() });
      return;
    }

    sendJson(response, 404, { ok: false, error: "Unknown Abiogenesis local save endpoint." });
  } catch (error) {
    console.error("[Abiogenesis local save] Vite middleware request failed.", error);
    sendJson(response, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
  }
}

function localSaveInfo(): object {
  if (!existsSync(latestLocalSavePath)) {
    return {
      exists: false,
      path: latestLocalSavePath
    };
  }

  const stats = statSync(latestLocalSavePath);
  return {
    exists: true,
    path: latestLocalSavePath,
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

function clearLocalSaves(): void {
  if (!existsSync(localSaveDataDir)) return;
  for (const name of readdirSync(localSaveDataDir)) {
    if (name === "latest_save.json" || /^autosave_[1-3]\.json$/.test(name)) {
      unlinkSync(join(localSaveDataDir, name));
    }
  }
}

function readTextBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolveBody, rejectBody) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > localSaveMaxBodyBytes) {
        request.destroy();
        rejectBody(new Error(`Request body is larger than ${localSaveMaxBodyBytes} bytes.`));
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
  if (!existsSync(localSaveDataDir)) return [];
  return readdirSync(localSaveDataDir)
    .filter((name) => namedSaveFilePattern.test(name))
    .map((name) => summarizeNamedSave(join(localSaveDataDir, name)))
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
      id: filePath.slice(localSaveDataDir.length + 1, -".json".length),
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
  return join(localSaveDataDir, `${id}.json`);
}

function namedSavePathForId(id: string): string | null {
  const normalized = id.trim();
  if (!/^save_[a-z0-9_-]{1,140}$/.test(normalized)) return null;
  return join(localSaveDataDir, `${normalized}.json`);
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
