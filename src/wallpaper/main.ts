// Lean wallpaper entry (WP-12): classic environment, real-time sim clock, old
// Canvas2D renderer, IndexedDB persistence. No lab UI, cloud viewer,
// live-control, frame publisher or phone view.
//
// URL params: fps (render cap, default 30), lowPower (default false),
// speed (sim speed multiplier, default from the save or 1), seedCells (cells
// seeded into an empty world, default 8), worker (run the sim in a Web Worker,
// default true; falls back to in-process when the worker cannot start),
// renderer (gl | canvas, default gl).
import "./wallpaper.css";
import { WallpaperPersistence, type PersistResult, type SaveCandidate } from "../runtime/persistence";
import { createWorkerSim, type WorkerHostStats } from "../runtime/simHost";
import { createInProcessSim, type InProcessSimOptions, type WallpaperSimHandle } from "./simHandle";
// --- WP-20 renderer selection hook (begin) ---
import { createWallpaperRenderer, parseRendererKind } from "../render-gl/wallpaperRenderer";
// --- WP-20 renderer selection hook (end) ---
import { installLivelyBridge } from "./lively";
import { applyLook } from "../render-gl/tokens";
import { createLensButton } from "./lensButton";
import { createWatchButton } from "./watchButton";
// --- WP-48 captions hook (begin) ---
import { createCaptionOverlay } from "./captions";
// --- WP-48 captions hook (end) ---
// --- Lab pane hook (begin) ---
import { applyRenderPreferences, createLabPane, readLabPreferences, type LabPreferences } from "./labPane";
import type { AbiogenesisSettings } from "../abiogenesis/state";
// --- Lab pane hook (end) ---

const DEFAULT_FPS = 30;
// Abiogenesis: a new world starts from a single cell at an alkaline vent pore.
// If that lineage dies out, life arises again in the pores (settings.abiogenesisRate).
const DEFAULT_SEED_CELLS = 1;
const AUTOSAVE_INTERVAL_MS = 120_000;
// A save serialized this recently is reused for the pagehide sync copy instead
// of serializing the world again during teardown.
const RECENT_SAVE_REUSE_MS = 3_000;

type WallpaperConfig = {
  fps: number;
  lowPower: boolean;
  speed: number | null;
  seedCells: number;
  worker: boolean;
  daylight: "clock" | "sim" | "off";
  /** World layout: the terrarium vent field (default) or the classic open seabed (?environment=classic). */
  environment: "terrarium" | "classic";
  /** ?fresh=1 starts a new world from the founder cell instead of loading the saved one. */
  fresh: boolean;
};

type FrameCost = {
  /** Main-thread ms per rendered frame in the sim handle (in-process: sim steps; worker: decode + interpolation). */
  simMs: number;
  /** Main-thread ms per rendered frame in the Canvas2D renderer. */
  renderMs: number;
};

type WallpaperDebugHandle = {
  readonly elapsedTicks: number;
  readonly protocells: number;
  readonly renderFps: number;
  readonly renderedFrames: number;
  readonly loadedFrom: string;
  readonly backend: string;
  readonly lastSave: PersistResult | null;
  readonly simBackend: WallpaperSimHandle["kind"];
  readonly frameCost: FrameCost;
  readonly workerStats: WorkerHostStats | null;
  saveNow(): Promise<PersistResult>;
  settings(): AbiogenesisSettings | null;
};

const labPreferences = readLabPreferences();
const config = readConfig(new URLSearchParams(window.location.search), labPreferences);
// The lab pane's remembered look first, then any ?glow=... overrides on top (Lively's properties arrive later and win).
if (labPreferences.look) applyLook(labPreferences.look);
applyLookParams(new URLSearchParams(window.location.search));
// The lab pane's remembered render scale, lens size and tier limits (?detailLimit= etc. still win).
applyRenderPreferences(labPreferences, new URLSearchParams(window.location.search));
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
// Magnifier: lens icon in the top-right corner, M toggles (WebGL renderer only).
if (renderer.kind === "gl") createLensButton(canvas);
// Watch mode: fullscreen with the controls hidden; corner icon or F, Escape leaves.
createWatchButton();
// --- WP-48 captions hook (begin) ---
// Documentary captions (default on; ?captions=0 disables), deep-time readout bottom right
// (default on; ?readout=0 hides), the name now and then (?title=0 hides),
// ?demoMoments=1 (dev) queues sample captions.
const overlayParams = new URLSearchParams(window.location.search);
const overlayOptions = {
  captions: parseBoolean(overlayParams.get("captions"), true),
  readout: parseBoolean(overlayParams.get("readout"), true),
  title: parseBoolean(overlayParams.get("title"), true),
  demo: parseBoolean(overlayParams.get("demoMoments"), false)
};
let captionOverlay = createCaptionOverlay(overlayOptions);
/** Lively toggles: rebuild the overlay with the new options. */
function setOverlayOptions(change: Partial<typeof overlayOptions>): void {
  Object.assign(overlayOptions, change);
  captionOverlay?.dispose();
  captionOverlay = createCaptionOverlay(overlayOptions);
}
// --- WP-48 captions hook (end) ---

void start().catch((error) => console.error("[Abiogenesis wallpaper] Startup failed.", error));

async function start(): Promise<void> {
  const initialSize = getWorldSize();
  const [sim, persistence] = await Promise.all([
    createSim({
      settings: { environmentVariant: config.environment, worldWidth: initialSize.width, worldHeight: initialSize.height },
      speedOverride: config.speed,
      saveName: "Abiogenesis Wallpaper"
    }),
    WallpaperPersistence.open()
  ]);
  const loaded = config.fresh ? null : await restoreWorld(sim, await persistence.loadCandidates());

  sim.applyCommand({ type: "setEnvironmentVariant", value: config.environment });
  applyWorldSize(sim);
  if (sim.protocellCount === 0 && config.seedCells > 0) {
    // A random spot, so each new world starts at a different alkaline pore.
    sim.applyCommand({ type: "seedProtocells", count: config.seedCells, spot: Math.random() });
  }

  const saver = createSaver(sim, persistence);
  // One-time import: copying the lab save into the wallpaper store makes it non-empty.
  if (loaded?.medium === "legacy") void saver.save("legacy import");

  const loop = createLoop(sim);

  // --- WP-60 Lively bridge (begin) ---
  // Daylight follows the real clock by default (?daylight=sim|off overrides);
  // Lively's Customize panel can change look, speed, fps, daylight and overlays live.
  sim.applyCommand({ type: "setDayNightMode", value: config.daylight });
  installLivelyBridge({
    look: (look) => applyLook(look),
    simSpeed: (speed) => sim.applyCommand({ type: "setSimulationSpeed", value: speed }),
    fps: (fps) => {
      config.fps = fps;
    },
    dayNight: (mode) => sim.applyCommand({ type: "setDayNightMode", value: mode }),
    captions: (enabled) => setOverlayOptions({ captions: enabled }),
    readout: (enabled) => setOverlayOptions({ readout: enabled }),
    lowPower: (enabled) => {
      config.lowPower = enabled;
    },
    paused: (paused) => {
      if (paused) {
        loop.pause();
        void saver.save("lively paused");
      } else if (document.visibilityState !== "hidden") {
        loop.resume();
      }
    }
  });
  // --- WP-60 Lively bridge (end) ---
  // --- Lab pane hook (begin) ---
  // Live controls over the running world (src/wallpaper/labPane.ts). Hidden "Lab" button in
  // the top-left corner, L toggles, Escape closes, ?lab=1 opens it at start (?lab=0 keeps it shut).
  const labParams = new URLSearchParams(window.location.search);
  createLabPane({
    sim,
    open: labParams.has("lab") ? parseBoolean(labParams.get("lab"), true) : null,
    speedLocked: config.speed !== null,
    canvasRenderer: renderer.kind === "canvas",
    renderInfo: () => renderer.info(),
    perf: () => {
      const worker = "stats" in sim ? (sim as WallpaperSimHandle & { stats: WorkerHostStats }).stats.worker : null;
      return { fps: loop.renderFps, renderMs: loop.frameCost.renderMs, tickMs: worker?.tickMs ?? null, ticksPerSecond: worker?.ticksPerSecond ?? null };
    }
  });
  // --- Lab pane hook (end) ---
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
    simBackend: sim.kind,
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
    simBackend: sim.kind,
    get frameCost() {
      return loop.frameCost;
    },
    get workerStats() {
      return "stats" in sim ? (sim as WallpaperSimHandle & { stats: WorkerHostStats }).stats : null;
    },
    saveNow: () => saver.save("manual", true),
    // --- Lab pane hook (begin) --- read-only: the settings the sim last reported
    settings: () => sim.getRenderSnapshot().settings ?? null
    // --- Lab pane hook (end) ---
  };
  (window as unknown as { __abiogenesisWallpaper: WallpaperDebugHandle }).__abiogenesisWallpaper = debugHandle;

  if (document.visibilityState !== "hidden") loop.resume();
  else sim.setActive(false);
}

async function createSim(options: InProcessSimOptions): Promise<WallpaperSimHandle> {
  if (config.worker) {
    try {
      return await createWorkerSim({ ...options, snapshotHz: Math.min(30, config.fps) });
    } catch (error) {
      console.warn("[Abiogenesis wallpaper] Sim worker unavailable; running the sim on the main thread.", error);
    }
  }
  return createInProcessSim(options);
}

async function restoreWorld(sim: WallpaperSimHandle, candidates: SaveCandidate[]): Promise<SaveCandidate | null> {
  for (const candidate of candidates) {
    if (await sim.load(candidate.json, `${candidate.medium} ${candidate.slot} slot`)) return candidate;
  }
  return null;
}

function createLoop(sim: WallpaperSimHandle) {
  let running = false;
  let frameRequest = 0;
  let lastRenderAt = 0;
  let renderedFrames = 0;
  let fpsWindowStart = 0;
  let fpsWindowFrames = 0;
  let renderFps = 0;
  // Frame cost moving averages (exponential, ~1 s at 30 fps).
  const frameCost: FrameCost = { simMs: 0, renderMs: 0 };
  let simMsSinceRender = 0;

  const frame = (now: number): void => {
    frameRequest = 0;
    if (!running) return;
    try {
      const stepStartedAt = performance.now();
      sim.step(now);
      simMsSinceRender += performance.now() - stepStartedAt;
      const renderInterval = 1000 / config.fps; // live: Lively can change the cap
      // 1 ms of slack absorbs requestAnimationFrame jitter, so a 30 fps cap on a 60 Hz
      // display renders every other frame instead of flickering between 20 and 30 fps.
      if (lastRenderAt === 0 || now - lastRenderAt >= renderInterval - 1) {
        // Advance on a fixed cadence; resync only after a stall so timing error doesn't accumulate.
        lastRenderAt = lastRenderAt === 0 || now - lastRenderAt > renderInterval * 2 ? now : lastRenderAt + renderInterval;
        const snapshotStartedAt = performance.now();
        const snapshot = sim.getRenderSnapshot();
        const renderStartedAt = performance.now();
        renderer.renderAbiogenesisSnapshot(snapshot, {
          drawInteractiveOverlays: false,
          useLiveReferences: true,
          lowPowerMode: config.lowPower
        });
        const renderMs = performance.now() - renderStartedAt;
        // --- WP-48 captions hook (begin) --- (returns immediately except at <= 2 Hz)
        captionOverlay?.observe(snapshot, sim.protocellCount);
        // --- WP-48 captions hook (end) ---
        const simMs = simMsSinceRender + (renderStartedAt - snapshotStartedAt);
        simMsSinceRender = 0;
        frameCost.simMs = renderedFrames === 0 ? simMs : frameCost.simMs * 0.97 + simMs * 0.03;
        frameCost.renderMs = renderedFrames === 0 ? renderMs : frameCost.renderMs * 0.97 + renderMs * 0.03;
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
    get frameCost(): FrameCost {
      return { simMs: frameCost.simMs, renderMs: frameCost.renderMs };
    },
    resume(): void {
      if (running) return;
      running = true;
      const now = performance.now();
      sim.setActive(true);
      sim.resetClock(now);
      lastRenderAt = 0;
      fpsWindowStart = now;
      fpsWindowFrames = 0;
      frameRequest = requestAnimationFrame(frame);
    },
    pause(): void {
      running = false;
      sim.setActive(false);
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
    /**
     * pagehide: synchronous localStorage copy plus a best-effort async IndexedDB
     * save. With the worker, serializeNow() is the worker's latest posted save
     * (refreshed periodically and on pause), which may be older than the world.
     */
    saveOnUnload(): void {
      try {
        const recent = recentJson && performance.now() - recentJson.at < RECENT_SAVE_REUSE_MS && recentJson.ticks === sim.elapsedTicks ? recentJson : null;
        const fresh = recent !== null;
        const cached = recent ?? sim.serializeNow();
        if (!cached) return;
        // Never let an older cached copy (newer savedAt) shadow a newer stored save.
        if (!fresh && lastResult?.ok && cached.ticks <= lastSavedTicks) return;
        const json = cached.json;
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

/** URL parameters first, then what the lab pane remembered, then the defaults. */
function readConfig(params: URLSearchParams, prefs: LabPreferences): WallpaperConfig {
  const speed = parseNumber(params.get("speed"), Number.NaN, 0.25, 25);
  return {
    fps: parseNumber(params.get("fps"), DEFAULT_FPS, 1, 60),
    lowPower: parseBoolean(params.get("lowPower"), false),
    speed: Number.isFinite(speed) ? speed : null,
    seedCells: Math.floor(parseNumber(params.get("seedCells"), DEFAULT_SEED_CELLS, 0, 250)),
    worker: parseBoolean(params.get("worker"), true),
    daylight: params.has("daylight") ? parseDaylight(params.get("daylight")) : prefs.daylight ?? "clock",
    environment: params.has("environment")
      ? (params.get("environment") ?? "").trim().toLowerCase() === "classic" ? "classic" : "terrarium"
      : prefs.environment ?? "terrarium",
    fresh: parseBoolean(params.get("fresh"), false)
  };
}

function parseDaylight(value: string | null): "clock" | "sim" | "off" {
  const normalized = (value ?? "").trim().toLowerCase();
  return normalized === "sim" || normalized === "off" ? normalized : "clock";
}

/** Optional look overrides for testing outside Lively: ?glow=38&saturation=100&trails=83&calmZone=1 (0..100). */
function applyLookParams(params: URLSearchParams): void {
  if (!["glow", "saturation", "trails", "calmZone"].some((key) => params.has(key))) return;
  const percent = (key: string, fallback: number): number => parseNumber(params.get(key), fallback, 0, 100) / 100;
  applyLook({
    glow: percent("glow", 38),
    saturation: percent("saturation", 100),
    trails: percent("trails", 83),
    calmZone: parseBoolean(params.get("calmZone"), true)
  });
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
