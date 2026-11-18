import { timingSafeEqual } from "node:crypto";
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
const phonePreviewToken = process.env.PHONE_PREVIEW_TOKEN?.trim() ?? "";
const phonePreviewCookieName = "abiogenesis_phone_preview";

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

export default defineConfig({
  base: "./",
  plugins: [
    {
      name: "abiogenesis-phone-preview-auth",
      configureServer(server) {
        installPhonePreviewAuthMiddleware(server.middlewares);
      },
      configurePreviewServer(server) {
        installPhonePreviewAuthMiddleware(server.middlewares);
      }
    },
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
    port: process.env.PORT ? Number(process.env.PORT) : undefined,
    strictPort: Boolean(process.env.PORT),
    allowedHosts: [".trycloudflare.com"],
    watch: {
      ignored: ["**/.phone-preview/**"]
    },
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

function installPhonePreviewAuthMiddleware(middlewares: ViteDevServer["middlewares"]): void {
  if (!phonePreviewToken) return;

  middlewares.use((request, response, next) => {
    const requestUrl = new URL(request.url ?? "/", "http://127.0.0.1");
    const queryToken = requestUrl.searchParams.get("phonePreview") ?? "";
    const headerToken = firstHeaderValue(request.headers["x-abiogenesis-preview-token"]);
    const cookieToken = readCookie(request.headers.cookie, phonePreviewCookieName);

    if (matchesPhonePreviewToken(queryToken)) {
      requestUrl.searchParams.delete("phonePreview");
      const secureCookie = firstHeaderValue(request.headers["x-forwarded-proto"]).toLowerCase() === "https";
      const cookieParts = [
        `${phonePreviewCookieName}=${encodeURIComponent(phonePreviewToken)}`,
        "Path=/",
        "HttpOnly",
        "SameSite=Strict",
        "Max-Age=604800"
      ];
      if (secureCookie) cookieParts.push("Secure");

      response.writeHead(303, {
        Location: `${requestUrl.pathname}${requestUrl.search}` || "/",
        "Set-Cookie": cookieParts.join("; "),
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer"
      });
      response.end();
      return;
    }

    if (matchesPhonePreviewToken(headerToken) || matchesPhonePreviewToken(cookieToken)) {
      response.setHeader("Referrer-Policy", "no-referrer");
      if (requestUrl.pathname === "/__phone-preview/health") {
        sendJson(response, 200, { ok: true, mode: "abiogenesis-phone-preview" });
        return;
      }
      next();
      return;
    }

    response.writeHead(401, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff"
    });
    response.end(`<!doctype html>
<html lang="en">
  <head><meta name="viewport" content="width=device-width"><title>Phone preview link required</title></head>
  <body style="margin:0;background:#06121a;color:#d8f3f5;font:16px/1.5 system-ui;padding:2rem">
    <main style="max-width:36rem;margin:auto"><h1>Phone preview link required</h1>
    <p>This tunnel is running, but this request did not include the private preview link. Ask Codex for the current phone preview URL.</p></main>
  </body>
</html>`);
  });
}

function matchesPhonePreviewToken(candidate: string): boolean {
  if (!phonePreviewToken || !candidate) return false;
  const expected = Buffer.from(phonePreviewToken);
  const received = Buffer.from(candidate);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

function firstHeaderValue(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function readCookie(cookieHeader: string | undefined, name: string): string {
  if (!cookieHeader) return "";
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return "";
    }
  }
  return "";
}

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
      const recovered = readNewestViteLocalSave();
      if (!recovered) {
        const storedFiles = viteLocalRecoveryFilePaths();
        sendJson(response, storedFiles.length > 0 ? 422 : 404, {
          ok: false,
          error: storedFiles.length > 0
            ? "Local Abiogenesis save files were found, but none were readable and compatible. They were preserved."
            : "No local Abiogenesis save found.",
          save: localSaveInfo()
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
  const arrayFields = [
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
  ] as const;
  for (const field of arrayFields) {
    const value = worldState[field];
    if (value === undefined) continue;
    if (!Array.isArray(value)) {
      throw new Error(`Save body worldState field ${field} must be an array.`);
    }
    if (value.some((entry) => !isRecord(entry) || Array.isArray(entry))) {
      throw new Error(`Save body worldState field ${field} contains a malformed entry.`);
    }
  }

  if (Array.isArray(worldState.protocells)) {
    for (const cell of worldState.protocells) {
      const raw = cell as Record<string, unknown>;
      const hasCoreFields = ["id", "x", "y", "energy", "lineageId"].every((field) => field in raw);
      if (!hasCoreFields || !Array.isArray(raw.membrane) || !isRecord(raw.features) || Array.isArray(raw.features)) {
        throw new Error("Save body worldState contains a malformed protocell.");
      }
    }
  }

  for (const field of ["foodEmitters", "bottomSeeps"] as const) {
    const entries = worldState[field];
    if (Array.isArray(entries) && entries.some((entry) => typeof (entry as Record<string, unknown>).id !== "string")) {
      throw new Error(`Save body worldState field ${field} contains an entry without an id.`);
    }
  }
  if (
    Array.isArray(worldState.upgradeParticles) &&
    worldState.upgradeParticles.some((entry) => !isLocalUpgradeType((entry as Record<string, unknown>).type))
  ) {
    throw new Error("Save body worldState contains an upgrade particle with an invalid type.");
  }
  if (
    Array.isArray(worldState.habitatZones) &&
    worldState.habitatZones.some((entry) => {
      const raw = entry as Record<string, unknown>;
      return typeof raw.id !== "string" || !isLocalHabitatZoneKind(raw.kind);
    })
  ) {
    throw new Error("Save body worldState contains a malformed habitat zone.");
  }
  if (
    Array.isArray(worldState.historyEvents) &&
    worldState.historyEvents.some((entry) => {
      const raw = entry as Record<string, unknown>;
      return typeof raw.id !== "string" || !isLocalHistoryEventType(raw.type);
    })
  ) {
    throw new Error("Save body worldState contains a malformed history event.");
  }
  if (isRecord(worldState.species) && !Array.isArray(worldState.species)) {
    for (const [id, species] of Object.entries(worldState.species)) {
      if (!id || !isRecord(species) || Array.isArray(species)) {
        throw new Error("Save body worldState contains a malformed species record.");
      }
    }
  }
  if (isRecord(worldState.flowField)) {
    if (worldState.flowField.vx !== undefined && !Array.isArray(worldState.flowField.vx)) {
      throw new Error("Save body worldState flowField.vx must be an array.");
    }
    if (worldState.flowField.vy !== undefined && !Array.isArray(worldState.flowField.vy)) {
      throw new Error("Save body worldState flowField.vy must be an array.");
    }
  }
  if (
    isRecord(worldState.chemicalHaze) &&
    worldState.chemicalHaze.energy !== undefined &&
    !Array.isArray(worldState.chemicalHaze.energy)
  ) {
    throw new Error("Save body worldState chemicalHaze.energy must be an array.");
  }
  return parsed;
}

function readNewestViteLocalSave(): { json: string; sourceName: string; savedAt?: string } | null {
  const candidates: Array<{
    json: string;
    sourceName: string;
    savedAt?: string;
    orderMs: number;
    priority: number;
  }> = [];

  for (const [priority, filePath] of viteLocalRecoveryFilePaths().entries()) {
    try {
      const json = readFileSync(filePath, "utf8");
      const parsed = validateSaveJson(json);
      const savedAt = comparableLocalSaveTimestamp(parsed.savedAt) ?? comparableLocalSaveTimestamp(parsed.createdAt);
      candidates.push({
        json,
        sourceName: filePath.slice(localSaveDataDir.length + 1),
        savedAt: savedAt?.value,
        orderMs: savedAt?.milliseconds ?? statSync(filePath).mtimeMs,
        priority
      });
    } catch (error) {
      console.warn(`[Abiogenesis local save] Preserving unreadable Vite recovery candidate ${filePath}.`, error);
    }
  }

  candidates.sort((left, right) => right.orderMs - left.orderMs || left.priority - right.priority);
  return candidates[0] ?? null;
}

function viteLocalRecoveryFilePaths(): string[] {
  const committedPaths = [latestLocalSavePath, ...localAutosavePaths].filter((filePath) => existsSync(filePath));
  if (!existsSync(localSaveDataDir)) return committedPaths;
  const stagedNames = readdirSync(localSaveDataDir)
    .filter((name) => /^(latest_save\.json|autosave_[1-3]\.json)(?:\.\d+)?\.tmp$/.test(name))
    .sort((left, right) => localRecoveryFilePriority(left) - localRecoveryFilePriority(right));
  return [...committedPaths, ...stagedNames.map((name) => join(localSaveDataDir, name))];
}

function localRecoveryFilePriority(name: string): number {
  if (name === "latest_save.json" || name.startsWith("latest_save.json.")) return 0;
  const slot = /^autosave_([1-3])\.json/.exec(name)?.[1];
  return slot ? Number(slot) : 4;
}

function comparableLocalSaveTimestamp(value: unknown): { value: string; milliseconds: number } | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const milliseconds = Date.parse(value);
  return Number.isFinite(milliseconds) ? { value, milliseconds } : null;
}

function clearLocalSaves(): void {
  if (!existsSync(localSaveDataDir)) return;
  for (const name of readdirSync(localSaveDataDir)) {
    if (
      name === "latest_save.json" ||
      /^autosave_[1-3]\.json$/.test(name) ||
      /^(latest_save\.json|autosave_[1-3]\.json)(?:\.\d+)?\.tmp$/.test(name)
    ) {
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

function isLocalUpgradeType(value: unknown): boolean {
  return value === "movement" || value === "rhythmicBeating" || value === "carnivorous" || value === "cellWall" || value === "lyticBreach" || value === "parasitism";
}

function isLocalHabitatZoneKind(value: unknown): boolean {
  return value === "ventCore" || value === "plumeEdge" || value === "basin" || value === "shelter" || value === "channel" || value === "eddy" || value === "openWater";
}

function isLocalHistoryEventType(value: unknown): boolean {
  return value === "species_origin" || value === "innovation_acquired" || value === "species_dominant" || value === "species_extinct" || value === "population_boom" || value === "population_crash" || value === "first_predation" || value === "predation_milestone" || value === "mass_extinction";
}

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}
