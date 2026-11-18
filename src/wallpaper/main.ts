// Lean wallpaper entry (WP-12): classic environment, real-time sim clock, old
// Canvas2D renderer, IndexedDB persistence. No lab UI, cloud viewer,
// live-control, frame publisher or phone view.
//
// URL params: fps (render cap, default 30), lowPower (default false),
// speed (sim speed multiplier, default from the save or 1), seedCells (cells
// seeded into an empty world, default 8), renderer (gl | canvas, default gl).
import "./wallpaper.css";
import { WallpaperPersistence, type PersistResult, type SaveCandidate } from "../runtime/persistence";
import { createInProcessSim, type WallpaperSimHandle } from "./simHandle";
// --- WP-20 renderer selection hook (begin) ---
import { createWallpaperRenderer, parseRendererKind } from "../render-gl/wallpaperRenderer";
// --- WP-20 renderer selection hook (end) ---

const DEFAULT_FPS = 30;
const DEFAULT_SEED_CELLS = 8;
const AUTOSAVE_INTERVAL_MS = 120_000;
// A save serialized this recently is reused for the pagehide sync copy instead
// of serializing the world again during teardown.
const RECENT_SAVE_REUSE_MS = 3_000;

type WallpaperConfig = {
  fps: number;
  lowPower: boolean;
  speed: number | null;
  seedCells: number;
};

type WallpaperDebugHandle = {
  readonly elapsedTicks: number;
  readonly protocells: number;
  readonly renderFps: number;
  readonly renderedFrames: number;
  readonly loadedFrom: string;
  readonly backend: string;
  readonly lastSave: PersistResult | null;
  saveNow(): Promise<PersistResult>;
};

const config = readConfig(new URLSearchParams(window.location.search));
const canvasElement = document.querySelector<HTMLCanvasElement>("#world");
if (!canvasElement) throw new Error("Missing #world canvas.");
// --- WP-20 renderer selection hook (begin) ---
// WebGL2 by default; Canvas2D with ?renderer=canvas or when WebGL2 is unavailable/fails.
// A GL->Canvas2D fallback swaps the canvas element, so read it back from the renderer.
const renderer = createWallpaperRenderer(canvasElement, {
  kind: parseRendererKind(new URLSearchParams(window.location.search).get("renderer")),
  lowPower: config.lowPower
});
const canvas = renderer.canvas;
// --- WP-20 renderer selection hook (end) ---

void start().catch((error) => console.error("[Abiogenesis wallpaper] Startup failed.", error));

async function start(): Promise<void> {
  const initialSize = getWorldSize();
  const sim = createInProcessSim({
    settings: { environmentVariant: "classic", worldWidth: initialSize.width, worldHeight: initialSize.height },
    speedOverride: config.speed,
    saveName: "Abiogenesis Wallpaper"
  });
  const persistence = await WallpaperPersistence.open();
  const loaded = await restoreWorld(sim, await persistence.loadCandidates());

  sim.applyCommand({ type: "setEnvironmentVariant", value: "classic" });
  applyWorldSize(sim);
  if (sim.protocellCount === 0 && config.seedCells > 0) {
    sim.applyCommand({ type: "seedProtocells", count: config.seedCells });
  }

  const saver = createSaver(sim, persistence);
  // One-time import: copying the lab save into the wallpaper store makes it non-empty.
  if (loaded?.medium === "legacy") void saver.save("legacy import");

  const loop = createLoop(sim);
  window.addEventListener("resize", () => {
    renderer.resize();
    applyWorldSize(sim);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      loop.pause();
      void saver.save("visibility hidden");
    } else {
      loop.resume();
    }
  });
  document.addEventListener("freeze", () => void saver.save("freeze"));
  window.addEventListener("pagehide", () => saver.saveOnUnload());
  window.setInterval(() => {
    if (loop.running) void saver.save("interval");
  }, AUTOSAVE_INTERVAL_MS);

  const loadedFrom = loaded ? `${loaded.medium}:${loaded.slot}` : "fresh";
  console.info("[Abiogenesis wallpaper] Started.", {
    loadedFrom,
    backend: persistence.backend,
    elapsedTicks: Math.floor(sim.elapsedTicks),
    cells: sim.protocellCount,
    config
  });

  // Inspection hook for scripts/shot.mjs-style headless checks (CDP Runtime.evaluate).
  const debugHandle: WallpaperDebugHandle = {
    get elapsedTicks() {
      return sim.elapsedTicks;
    },
    get protocells() {
      return sim.protocellCount;
    },
    get renderFps() {
      return loop.renderFps;
    },
    get renderedFrames() {
      return loop.renderedFrames;
    },
    loadedFrom,
    backend: persistence.backend,
    get lastSave() {
      return saver.lastResult;
    },
    saveNow: () => saver.save("manual", true)
  };
  (window as unknown as { __abiogenesisWallpaper: WallpaperDebugHandle }).__abiogenesisWallpaper = debugHandle;

  if (document.visibilityState !== "hidden") loop.resume();
}

async function restoreWorld(sim: WallpaperSimHandle, candidates: SaveCandidate[]): Promise<SaveCandidate | null> {
  for (const candidate of candidates) {
    if (sim.load(candidate.json, `${candidate.medium} ${candidate.slot} slot`)) return candidate;
  }
  return null;
}

function createLoop(sim: WallpaperSimHandle) {
  const renderInterval = 1000 / config.fps;
  let running = false;
  let frameRequest = 0;
  let lastRenderAt = 0;
  let renderedFrames = 0;
  let fpsWindowStart = 0;
  let fpsWindowFrames = 0;
  let renderFps = 0;

  const frame = (now: number): void => {
    frameRequest = 0;
    if (!running) return;
    try {
      sim.step(now);
      // 1 ms of slack absorbs requestAnimationFrame jitter, so a 30 fps cap on a 60 Hz
      // display renders every other frame instead of flickering between 20 and 30 fps.
      if (lastRenderAt === 0 || now - lastRenderAt >= renderInterval - 1) {
        // Advance on a fixed cadence; resync only after a stall so timing error doesn't accumulate.
        lastRenderAt = lastRenderAt === 0 || now - lastRenderAt > renderInterval * 2 ? now : lastRenderAt + renderInterval;
        renderer.renderAbiogenesisSnapshot(sim.getRenderSnapshot(), {
          drawInteractiveOverlays: false,
          useLiveReferences: true,
          lowPowerMode: config.lowPower
        });
        renderedFrames += 1;
        fpsWindowFrames += 1;
        if (now - fpsWindowStart >= 1000) {
          renderFps = (fpsWindowFrames * 1000) / (now - fpsWindowStart);
          fpsWindowStart = now;
          fpsWindowFrames = 0;
        }
      }
    } catch (error) {
      console.error("[Abiogenesis wallpaper] Frame failed.", error);
    }
    frameRequest = requestAnimationFrame(frame);
  };

  return {
    get running() {
      return running;
    },
    get renderFps() {
      return renderFps;
    },
    get renderedFrames() {
      return renderedFrames;
    },
    resume(): void {
      if (running) return;
      running = true;
      const now = performance.now();
      sim.resetClock(now);
      lastRenderAt = 0;
      fpsWindowStart = now;
      fpsWindowFrames = 0;
      frameRequest = requestAnimationFrame(frame);
    },
    pause(): void {
      running = false;
      if (frameRequest) cancelAnimationFrame(frameRequest);
      frameRequest = 0;
    }
  };
}

function createSaver(sim: WallpaperSimHandle, persistence: WallpaperPersistence) {
  let inFlight = false;
  let lastSavedTicks = Number.NaN;
  let lastResult: PersistResult | null = null;
  let recentJson: { json: string; at: number; ticks: number } | null = null;
  let recentJsonTimer = 0;

  const remember = (json: string, ticks: number): void => {
    recentJson = { json, at: performance.now(), ticks };
    window.clearTimeout(recentJsonTimer);
    recentJsonTimer = window.setTimeout(() => (recentJson = null), RECENT_SAVE_REUSE_MS);
  };

  return {
    get lastResult() {
      return lastResult;
    },
    async save(reason: string, force = false): Promise<PersistResult> {
      if (inFlight) return { ok: false, medium: null, bytes: 0, error: new Error("Save already in progress.") };
      if (!force && sim.elapsedTicks === lastSavedTicks) {
        return lastResult ?? { ok: true, medium: null, bytes: 0 };
      }
      inFlight = true;
      try {
        const ticks = sim.elapsedTicks;
        const json = await sim.serialize();
        remember(json, ticks);
        const result = await persistence.save(json, reason);
        if (result.ok) lastSavedTicks = ticks;
        lastResult = result;
        if (result.ok) console.info(`[Abiogenesis wallpaper] Saved (${reason}) to ${result.medium}.`, { bytes: result.bytes });
        else console.warn(`[Abiogenesis wallpaper] Save (${reason}) failed.`, result.error);
        return result;
      } catch (error) {
        console.warn(`[Abiogenesis wallpaper] Save (${reason}) failed.`, error);
        lastResult = { ok: false, medium: null, bytes: 0, error };
        return lastResult;
      } finally {
        inFlight = false;
      }
    },
    /** pagehide: synchronous localStorage copy plus a best-effort async IndexedDB save. */
    saveOnUnload(): void {
      try {
        const recent = recentJson && performance.now() - recentJson.at < RECENT_SAVE_REUSE_MS && recentJson.ticks === sim.elapsedTicks ? recentJson : null;
        const fresh = recent !== null;
        const json = recent ? recent.json : sim.serializeNow();
        if (!json) return;
        const syncResult = persistence.saveSync(json, "pagehide");
        if (!syncResult.ok) console.warn("[Abiogenesis wallpaper] pagehide sync save skipped.", syncResult.error);
        // A recent save of this same world state is already written or in flight.
        if (!fresh) void persistence.save(json, "pagehide");
      } catch (error) {
        console.warn("[Abiogenesis wallpaper] pagehide save failed.", error);
      }
    }
  };
}

function applyWorldSize(sim: WallpaperSimHandle): void {
  const size = getWorldSize();
  sim.applyCommand({ type: "setWorldSize", width: size.width, height: size.height });
}

// Same measurement as src/main.ts getWorldCanvasSize(): the canvas box, or the
// viewport when the canvas has not been laid out yet.
function getWorldSize(): { width: number; height: number } {
  const rect = canvas.getBoundingClientRect();
  const measuredWidth = Math.round(rect.width || canvas.clientWidth || 0);
  const measuredHeight = Math.round(rect.height || canvas.clientHeight || 0);
  const viewportWidth = Math.max(1, Math.round(window.innerWidth || measuredWidth || 1));
  const viewportHeight = Math.max(1, Math.round(window.innerHeight || measuredHeight || 1));
  const useViewportSize = measuredWidth < 32 || measuredHeight < 32;
  return {
    width: useViewportSize ? viewportWidth : measuredWidth || viewportWidth,
    height: useViewportSize ? viewportHeight : measuredHeight || viewportHeight
  };
}

function readConfig(params: URLSearchParams): WallpaperConfig {
  const speed = parseNumber(params.get("speed"), Number.NaN, 0.25, 25);
  return {
    fps: parseNumber(params.get("fps"), DEFAULT_FPS, 1, 60),
    lowPower: parseBoolean(params.get("lowPower"), false),
    speed: Number.isFinite(speed) ? speed : null,
    seedCells: Math.floor(parseNumber(params.get("seedCells"), DEFAULT_SEED_CELLS, 0, 250))
  };
}

function parseBoolean(value: string | null, fallback: boolean): boolean {
  if (value === null) return fallback;
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on", ""].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}

function parseNumber(value: string | null, fallback: number, min: number, max: number): number {
  const parsed = value === null || value.trim() === "" ? Number.NaN : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}
