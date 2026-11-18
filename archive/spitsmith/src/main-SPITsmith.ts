import {
  AbiogenesisSim,
  AppendWallpaperStatsLog,
  Autosave,
  ClearCurrentSimulation,
  ClearSavedSimulation,
  CreateSaveJson,
  HasSave,
  LoadSimulation,
  LoadSimulationFromJson,
  ParseSaveFile,
  ReadNewestBrowserSave,
  SaveSimulation,
  StoreBrowserSaveJson,
  type AbiogenesisCommand,
  type EnvironmentVariantId,
  type AbiogenesisRenderSnapshot
} from "./abiogenesis";
import {
  advanceFixedStepClock,
  createFixedStepClock,
  resetFixedStepClock
} from "./abiogenesis/fixedStepClock";
import { Renderer } from "./renderer";
import { Simulation } from "./simulation";
import { LabUI, type SaveGameActionResult, type SaveGameListResult, type SavedSimulationSummary } from "./ui";
import type { UpgradeType } from "./types";

const ENABLE_SNAPSHOT_DEBUG = false;
const ENABLE_SNAPSHOT_RENDER_DEBUG = false;
const ENABLE_REFACTORED_SIM_INSET_DEBUG = false;
const REFACTORED_SIM_DEBUG_SEED_CELLS = 8;
const WALLPAPER_DEFAULT_FPS = 30;
const BASE_SIM_TICKS_PER_SECOND = 60;
const MAX_SIM_FRAME_DELTA_MS = 250;
const MAX_SIM_CATCH_UP_STEPS_PER_CALLBACK = 60;
const NORMAL_AUTOSAVE_INTERVAL_MS = 60_000;
const WALLPAPER_AUTOSAVE_INTERVAL_MS = 15_000;
const LIFECYCLE_AUTOSAVE_MIN_INTERVAL_MS = 1_000;
const WALLPAPER_STATS_LOG_MAX_ENTRIES = 1440;
const LOCAL_SAVE_BRIDGE_ENDPOINT = "http://127.0.0.1:8791";
const DEFAULT_LIVE_BRIDGE_ENDPOINT = "http://127.0.0.1:8792";
const DEFAULT_LIVE_SNAPSHOT_PUBLISH_INTERVAL_MS = 1000;
const DEFAULT_LIVE_COMMAND_POLL_INTERVAL_MS = 350;
const DEFAULT_LIVE_MAX_PROTOCELLS = 220;
const DEFAULT_LIVE_MAX_FOOD_PARTICLES = 120;
const WALLPAPER_DEFAULT_ENVIRONMENT: EnvironmentVariantId = "cavernVentMap";

type LocalSaveMode = "off" | "auto" | "on";

const urlParams = new URLSearchParams(window.location.search);
const wallpaperMode = parseBooleanParam(urlParams.get("wallpaper"), false);
const requestedEnvironmentVariant = parseEnvironmentVariantParam(
  urlParams.get("environment") ?? urlParams.get("env") ?? urlParams.get("variant")
);
const phoneViewMode = wallpaperMode && parseBooleanParam(urlParams.get("phoneView") ?? urlParams.get("phone"), false);
const frameViewerMode = wallpaperMode && parseBooleanParam(urlParams.get("frameViewer") ?? urlParams.get("liveFrameViewer"), false);
const framePublisherMode = parseBooleanParam(urlParams.get("framePublisher") ?? urlParams.get("liveFramePublisher"), false);
const browserRecordingMode = framePublisherMode && parseBooleanParam(urlParams.get("browserRecording"), false);
const phoneLandscapeMode = parseBooleanParam(
  urlParams.get("phoneLandscape"),
  wallpaperMode && (phoneViewMode || frameViewerMode)
);
const wallpaperHudEnabled =
  wallpaperMode && parseBooleanParam(urlParams.get("hud") ?? urlParams.get("wallpaperHud"), true);
const wallpaperLowPower =
  wallpaperMode && parseBooleanParam(urlParams.get("lowPower") ?? urlParams.get("wallpaperLowPower"), false);
const wallpaperFps = parseNumberParam(urlParams.get("fps") ?? urlParams.get("wallpaperFps"), WALLPAPER_DEFAULT_FPS, 1, 60);
const wallpaperSeedCells = Math.floor(parseNumberParam(urlParams.get("seedCells"), 8, 0, 250));
const wallpaperTimerLoop = wallpaperMode && parseBooleanParam(urlParams.get("timerLoop") ?? urlParams.get("forceTimerLoop"), false);
const wallpaperStatsLogIntervalMs = parseNumberParam(urlParams.get("logIntervalMs"), 60_000, 10_000, 600_000);
const localSaveMode = parseLocalSaveMode(urlParams.get("localSave") ?? urlParams.get("pcSave"));
const localSaveExplicitlyEnabled = localSaveMode === "on";
const localSaveEndpoint = normalizeEndpoint(urlParams.get("localSaveEndpoint") ?? defaultLocalSaveEndpoint());
const cloudViewerParam = urlParams.get("cloud") ?? urlParams.get("cloudViewer");
const cloudViewerAutoDefault =
  !localSaveExplicitlyEnabled && (cloudViewerParam === null || cloudViewerParam.trim().toLowerCase() === "auto");
let cloudViewerMode = cloudViewerAutoDefault ? shouldDefaultToCloudViewer() : parseBooleanParam(cloudViewerParam, false);
let localSaveEnabled = !cloudViewerMode && localSaveMode !== "off";
const cloudSnapshotEndpoint = urlParams.get("cloudSnapshot") ?? "/api/render-snapshot";
const cloudSnapshotIntervalMs = parseNumberParam(urlParams.get("cloudIntervalMs"), wallpaperMode ? 1000 : 1500, 250, 30_000);
const cloudEntityScale = parseNumberParam(
  urlParams.get("cloudEntityScale") ?? urlParams.get("entityScale"),
  cloudViewerMode && wallpaperMode ? 2.75 : 1,
  0.5,
  8
);
const liveControlMode = (urlParams.get("liveControl") ?? "").trim().toLowerCase();
const liveBridgeEndpoint = normalizeEndpoint(urlParams.get("liveBridgeEndpoint") ?? DEFAULT_LIVE_BRIDGE_ENDPOINT);
const liveControlHostEnabled = liveControlMode === "host" && !cloudViewerMode;
const liveSnapshotPublishIntervalMs = parseNumberParam(
  urlParams.get("liveSnapshotMs"),
  DEFAULT_LIVE_SNAPSHOT_PUBLISH_INTERVAL_MS,
  100,
  10_000
);
const liveCommandPollIntervalMs = parseNumberParam(
  urlParams.get("liveCommandMs"),
  DEFAULT_LIVE_COMMAND_POLL_INTERVAL_MS,
  100,
  10_000
);
const liveMaxProtocells = Math.floor(
  parseNumberParam(urlParams.get("liveMaxCells") ?? urlParams.get("liveMaxProtocells"), DEFAULT_LIVE_MAX_PROTOCELLS, 50, 10_000)
);
const liveMaxFoodParticles = Math.floor(
  parseNumberParam(urlParams.get("liveMaxFood") ?? urlParams.get("liveMaxFoodParticles"), DEFAULT_LIVE_MAX_FOOD_PARTICLES, 100, 25_000)
);
const liveIncludeFlow = parseBooleanParam(urlParams.get("liveFlow"), false);
const liveIncludeHaze = parseBooleanParam(urlParams.get("liveHaze"), false);
const liveIncludeSpecies = parseBooleanParam(urlParams.get("liveSpecies"), false);
const liveIncludeDeposits = parseBooleanParam(urlParams.get("liveDeposits"), false);
const liveIncludeEmitters = parseBooleanParam(urlParams.get("liveEmitters"), false);
const liveCompactSnapshots = parseBooleanParam(urlParams.get("liveCompact"), true);
const liveFrameEndpoint = urlParams.get("frameEndpoint") ?? "/api/live/frame";
const liveFrameViewerIntervalMs = parseNumberParam(urlParams.get("frameIntervalMs"), 250, 100, 10_000);
const liveFramePublishIntervalMs = parseNumberParam(urlParams.get("framePublishMs"), 250, 33, 10_000);
const liveFramePublishWidth = Math.floor(parseNumberParam(urlParams.get("frameWidth"), 640, 160, 1920));
const liveFramePublishHeight = Math.floor(parseNumberParam(urlParams.get("frameHeight"), Math.round(liveFramePublishWidth * 9 / 16), 90, 1080));
const liveFramePublishQuality = parseNumberParam(urlParams.get("frameQuality"), 0.58, 0.1, 0.95);
const liveFramePublishMimeType = normalizeFrameMimeType(urlParams.get("frameMime") ?? urlParams.get("frameType"));
const liveFramePublishSource = normalizeFrameSource(urlParams.get("frameSource") ?? urlParams.get("frameCapture"));
const liveFramePublisherId = normalizeLiveFramePublisherId(urlParams.get("framePublisherId") ?? createLiveFramePublisherId());
const liveFramePublisherPrimary = parseBooleanParam(urlParams.get("framePrimary") ?? urlParams.get("primaryFramePublisher"), false);

const canvas = document.querySelector<HTMLCanvasElement>("#world");
if (!canvas) throw new Error("Missing #world canvas.");
const worldCanvas = canvas;
document.body.classList.add("is-collapsed");
document.body.classList.toggle("phone-landscape-mode", phoneLandscapeMode);
if (wallpaperMode) {
  document.body.classList.add("wallpaper-mode");
  document.body.classList.toggle("wallpaper-hud-enabled", wallpaperHudEnabled);
  document.body.classList.toggle("wallpaper-low-power", wallpaperLowPower);
  document.body.classList.toggle("phone-view-mode", phoneViewMode);
  document.body.classList.toggle("frame-viewer-mode", frameViewerMode);
}

const simulation = new Simulation();
const renderer = new Renderer(worldCanvas);
const initialCanvasSize = getWorldCanvasSize();
const refactoredSim = new AbiogenesisSim({
  worldWidth: initialCanvasSize.width,
  worldHeight: initialCanvasSize.height
});
const startupBrowserSave = ReadNewestBrowserSave();
const startupLoadResult = startupBrowserSave ? LoadSimulation(refactoredSim) : null;
if (startupLoadResult?.ok) {
  console.info("[Abiogenesis save]", startupLoadResult.message);
} else if (startupLoadResult) {
  console.warn("[Abiogenesis save]", startupLoadResult.message);
}
const startupEnvironmentVariant = requestedEnvironmentVariant ?? (wallpaperMode ? WALLPAPER_DEFAULT_ENVIRONMENT : null);
if (startupEnvironmentVariant) {
  refactoredSim.applyCommand({ type: "setEnvironmentVariant", value: startupEnvironmentVariant });
}
applyRefactoredWorldSize();
let snapshotDebugRenderer: Renderer | null = null;
let snapshotDebugCanvas: HTMLCanvasElement | null = null;
let snapshotDebugLabel: HTMLDivElement | null = null;
let refactoredDebugSim: AbiogenesisSim | null = null;
let refactoredDebugRenderer: Renderer | null = null;
let refactoredDebugCanvas: HTMLCanvasElement | null = null;
let refactoredDebugLabel: HTMLDivElement | null = null;
const deepTimeValue = document.querySelector<HTMLElement>("#deepTimeValue");
const deepTimeRate = document.querySelector<HTMLElement>("#deepTimeRate");
const wallpaperHudTicks = document.querySelector<HTMLElement>("#wallpaperHudTicks");
const wallpaperHudPopulation = document.querySelector<HTMLElement>("#wallpaperHudPopulation");
const wallpaperHudSpecies = document.querySelector<HTMLElement>("#wallpaperHudSpecies");
const wallpaperHudRuntime = document.querySelector<HTMLElement>("#wallpaperHudRuntime");
let lastSimStepsThisFrame = 0;
const simulationClock = createFixedStepClock(performance.now());
let latestCloudSnapshot: AbiogenesisRenderSnapshot | null = null;
let lastCloudSnapshotFetchAt = Number.NEGATIVE_INFINITY;
let cloudSnapshotInFlight = false;
let cloudSnapshotWarningShown = false;
let localSaveBridgeWarningShown = false;
let localSaveBridgeAvailable = false;
let liveSnapshotPublishInFlight = false;
let liveCommandPollInFlight = false;
let liveControlWarningShown = false;
let liveFramePublishInFlight = false;
let liveFrameWarningShown = false;
let liveFramePublisherRenderer: Renderer | null = null;
let liveFramePublisherCanvas: HTMLCanvasElement | null = null;
let liveRecordingPollInFlight = false;
let liveRecordingInProgress = false;
let liveRecordingWarningShown = false;
let lastLiveSnapshotPublishAt = Number.NEGATIVE_INFINITY;
let lastLiveCommandPollAt = Number.NEGATIVE_INFINITY;
let lastLiveFramePublishAt = Number.NEGATIVE_INFINITY;
let lastLiveRecordingPollAt = Number.NEGATIVE_INFINITY;
let lastLiveRecordingRequestId: number | null = readLiveRecordingCursor();
let lastLiveCommandId: number | null = readLiveCommandCursor();
type AbiogenesisUiStats = ReturnType<Renderer["getAbiogenesisStats"]>;
type UiSpeciesRecord = {
  id: string;
  name: string;
  population: number;
  currentFraction: number;
  peakPopulation: number;
  features: string[];
  parentSpeciesId?: string;
  extinct: boolean;
};
type LiveCommandEnvelope = { id: number; queuedAt?: string; command: AbiogenesisCommand };
type LiveCommandResponse = { ok: boolean; latestId: number; commands: LiveCommandEnvelope[] };
type LiveRecordingEnvelope = { id: number; queuedAt?: string; durationMs: number; fps: number };
type LiveRecordingResponse = { ok: boolean; latestId: number; recordings: LiveRecordingEnvelope[] };
let cachedUiSpeciesState = refactoredSim.state;
let cachedUiSpeciesKey = "";
let cachedUiSpeciesRecords: UiSpeciesRecord[] = [];

function parseBooleanParam(value: string | null, fallback: boolean): boolean {
  if (value === null) return fallback;
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}

function parseLocalSaveMode(value: string | null): LocalSaveMode {
  if (value === null) return "auto";
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return "on";
  if (["0", "false", "no", "off"].includes(normalized)) return "off";
  if (normalized === "auto") return "auto";
  return "auto";
}

function parseNumberParam(value: string | null, fallback: number, min: number, max: number): number {
  const parsed = value === null ? Number.NaN : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function parseEnvironmentVariantParam(value: string | null): EnvironmentVariantId | null {
  const normalized = (value ?? "").trim();
  if (
    normalized === "classic" ||
    normalized === "deepSeaVentVisuals" ||
    normalized === "imageBackground" ||
    normalized === "basinVentMap" ||
    normalized === "ecologyVentMap" ||
    normalized === "cavernVentMap" ||
    normalized === "strataVentMap"
  ) {
    return normalized;
  }
  return null;
}

function normalizeEndpoint(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

function normalizeFrameMimeType(value: string | null): "image/webp" | "image/jpeg" | "image/png" {
  const normalized = (value ?? "").trim().toLowerCase();
  if (normalized === "jpg" || normalized === "jpeg" || normalized === "image/jpg" || normalized === "image/jpeg") return "image/jpeg";
  if (normalized === "png" || normalized === "image/png") return "image/png";
  return "image/webp";
}

function normalizeFrameSource(value: string | null): "render" | "canvas" {
  const normalized = (value ?? "").trim().toLowerCase();
  return normalized === "canvas" || normalized === "screen" || normalized === "bitmap" ? "canvas" : "render";
}

function createLiveFramePublisherId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `publisher-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeLiveFramePublisherId(value: string): string {
  const normalized = value.trim().replace(/[^a-zA-Z0-9_.:-]/g, "").slice(0, 96);
  return normalized || createLiveFramePublisherId();
}

function liveCommandCursorStorageKey(): string {
  return `abiogenesis.live_command_cursor:${liveBridgeEndpoint}`;
}

function liveRecordingCursorStorageKey(): string {
  return `abiogenesis.live_recording_cursor:${liveBridgeEndpoint}`;
}

function readLiveCommandCursor(): number | null {
  try {
    const raw = window.sessionStorage.getItem(liveCommandCursorStorageKey());
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  } catch {
    return null;
  }
}

function readLiveRecordingCursor(): number | null {
  try {
    const raw = window.sessionStorage.getItem(liveRecordingCursorStorageKey());
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeLiveCommandCursor(id: number): void {
  try {
    window.sessionStorage.setItem(liveCommandCursorStorageKey(), String(id));
  } catch {
    // Session storage is best-effort; command polling still works without it.
  }
}

function writeLiveRecordingCursor(id: number): void {
  try {
    window.sessionStorage.setItem(liveRecordingCursorStorageKey(), String(id));
  } catch {
    // Session storage is best-effort; recording polling still works without it.
  }
}

function shouldDefaultToCloudViewer(): boolean {
  return wallpaperMode && shouldUseHostedCloudViewer();
}

function defaultLocalSaveEndpoint(): string {
  const protocol = window.location.protocol;
  if ((protocol === "http:" || protocol === "https:") && isLocalHostname(window.location.hostname)) return "";
  return LOCAL_SAVE_BRIDGE_ENDPOINT;
}

function shouldUseHostedCloudViewer(): boolean {
  const protocol = window.location.protocol;
  if (protocol !== "http:" && protocol !== "https:") return false;
  return !isLocalHostname(window.location.hostname);
}

function isLocalHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return (
    normalized === "" ||
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "[::1]" ||
    normalized === "::1" ||
    normalized.endsWith(".localhost")
  );
}

function isSelectedSimulationPaused(): boolean {
  return refactoredSim.settings.paused;
}

function toggleSelectedSimulationPause(): boolean {
  refactoredSim.applyCommand({ type: "setPaused", value: !refactoredSim.settings.paused });
  return refactoredSim.settings.paused;
}

function applyRefactoredWorldSize(): void {
  const size = getWorldCanvasSize();
  refactoredSim.applyCommand({
    type: "setWorldSize",
    width: size.width,
    height: size.height
  });
}

function getWorldCanvasSize(): { width: number; height: number } {
  const rect = worldCanvas.getBoundingClientRect();
  const measuredWidth = Math.round(rect.width || worldCanvas.clientWidth || 0);
  const measuredHeight = Math.round(rect.height || worldCanvas.clientHeight || 0);
  const viewportWidth = Math.max(1, Math.round(window.innerWidth || measuredWidth || 1));
  const viewportHeight = Math.max(1, Math.round(window.innerHeight || measuredHeight || 1));
  const useViewportSize = measuredWidth < 32 || measuredHeight < 32;

  return {
    width: useViewportSize ? viewportWidth : measuredWidth || viewportWidth,
    height: useViewportSize ? viewportHeight : measuredHeight || viewportHeight
  };
}

function refactoredStatsForUi(): AbiogenesisUiStats {
  const stats = refactoredSim.state.stats;
  const state = refactoredSim.state;
  const rendererStats = renderer.getRenderLimits();
  const depositedFood = stats.depositedFoodAmount;
  const activeFoodParticles = Math.max(0, stats.foodParticleCount - stats.settledFoodCount);
  let totalEnergy = 0;
  let lowEnergyCells = 0;
  let totalSinkRate = 0;
  let totalFoodProgress = 0;
  let predatorEnergyTotal = 0;

  for (const cell of state.protocells) {
    totalEnergy += cell.energy;
    totalFoodProgress += cell.foodEatenSinceDivision ?? cell.foodCount ?? 0;
    if (cell.energy < 20) lowEnergyCells += 1;
    if (cell.features.carnivorous) predatorEnergyTotal += cell.energy;
    totalSinkRate += cell.morphology.sinkRate;
  }

  const population = state.protocells.length;
  const maxPulse = state.vents.reduce((max, vent) => Math.max(max, vent.pulseStrength), 0);

  return {
    protocells: stats.protocellCount,
    activeFoodParticles,
    settledFoodParticles: stats.settledFoodCount,
    floatyFoodParticles: stats.floatyFoodCount,
    denseFoodParticles: stats.denseFoodCount,
    visibleFoodParticles: stats.visibleRenderedFoodParticles,
    foodClouds: stats.foodCloudCount,
    foodCloudEnergy: stats.totalFoodCloudEnergy,
    foodCloudModeActive: stats.foodCloudModeActive,
    chemicalHazeEnergy: stats.chemicalHazeEnergy,
    bottomSeepCount: stats.bottomSeepCount,
    chemicalHazeEnabled: refactoredSim.settings.chemicalHazeEnabled,
    chemicalHazeOpacity: refactoredSim.settings.chemicalHazeRenderOpacity,
    bottomSeepsEnabled: refactoredSim.settings.bottomSeepsEnabled,
    bottomSeepOutput: refactoredSim.settings.bottomSeepOutput,
    environmentVariant: refactoredSim.settings.environmentVariant,
    backgroundImageScale: refactoredSim.settings.backgroundImageScale,
    depositedFood,
    totalFood: stats.foodParticleCount + stats.totalFoodCloudEnergy + depositedFood + stats.chemicalHazeEnergy,
    replications: Math.floor(stats.births / 2),
    cellDeaths: stats.deaths,
    averageCellEnergy: population > 0 ? totalEnergy / population : 0,
    lowEnergyCells,
    averageFoodEatenSinceDivision: population > 0 ? totalFoodProgress / population : 0,
    averagePredatorEnergy: stats.carnivorousCellCount > 0 ? predatorEnergyTotal / stats.carnivorousCellCount : 0,
    averageMovementEnergyCost: stats.averageMovementEnergyCost,
    parasiteCells: stats.parasiteCellCount,
    parasitePercent: stats.parasiteCellPercent,
    averageParasiteLevel: stats.averageParasiteLevel,
    parasiteResistantCells: stats.parasiteResistantCellCount,
    averageParasiteResistance: stats.averageParasiteResistance,
    activeSpeciesCount: stats.activeSpeciesCount,
    extinctSpeciesCount: stats.extinctSpeciesCount,
    dominantSpeciesName: stats.dominantSpeciesName,
    habitatZoneCount: stats.habitatZoneCount,
    recentHistoryEvents: state.historyEvents.slice(-8).map((event) => `${event.title}: ${event.description}`),
    speciesRecords: speciesRecordsForUi(),
    oceanSwell: refactoredSim.settings.oceanSwell,
    bottomCurrentStrength: refactoredSim.settings.bottomCurrentStrength,
    eddyStrength: refactoredSim.settings.eddyStrength,
    foodFlowCoupling: refactoredSim.settings.foodFlowCoupling,
    cellFlowCoupling: refactoredSim.settings.cellFlowCoupling,
    volcanicEvent: Math.min(1, maxPulse / 2),
    ventOutput: refactoredSim.settings.ventOutput,
    offscreenFoodInflow: refactoredSim.settings.offscreenFoodInflow,
    denseFoodFraction: refactoredSim.settings.denseFoodFraction,
    foodCloudsEnabled: refactoredSim.settings.foodCloudsEnabled,
    foodCloudActivationParticleCount: refactoredSim.settings.foodCloudActivationParticleCount,
    visibleFoodParticleBudget: refactoredSim.settings.visibleFoodParticleBudget,
    upgradeParticles: stats.upgradeParticleCount,
    evolutionaryJumpRate: refactoredSim.settings.evolutionaryJumpRate,
    baseMutationRate: refactoredSim.settings.baseMutationRate,
    simulationSpeedMultiplier: refactoredSim.settings.simulationSpeedMultiplier,
    maxSimStepsPerFrame: refactoredSim.settings.maxSimStepsPerFrame,
    simStepsLastFrame: lastSimStepsThisFrame,
    averageBuoyancy: stats.averageBuoyancy,
    minBuoyancy: stats.minBuoyancy,
    maxBuoyancy: stats.maxBuoyancy,
    averageSinkRate: population > 0 ? totalSinkRate / population : 0,
    movementCells: stats.movementCellCount,
    movementPercent: stats.movementCellPercent,
    rhythmicMovementCells: stats.rhythmicMovementCellCount,
    averageFlagellaCount: stats.averageFlagellaCount,
    averageMovementForce: stats.averageMovementForce,
    averageMovementInterval: stats.averageMovementInterval,
    carnivorousCells: stats.carnivorousCellCount,
    carnivorousPercent: stats.carnivorousCellPercent,
    predationEvents: stats.predationEvents,
    featureGainEvents: stats.featureGainEvents,
    featureLossEvents: stats.featureLossEvents,
    evolutionaryJumpEvents: stats.evolutionaryJumpEvents,
    detailedRenderLimit: rendererStats.detailedRenderLimit,
    simpleRenderLimit: rendererStats.simpleRenderLimit
  };
}

function speciesRecordsForUi(): UiSpeciesRecord[] {
  const state = refactoredSim.state;
  const refreshInterval = Math.max(1, state.settings.speciesStatsUpdateInterval);
  const key = `${state.counters.nextSpeciesIndex}:${Math.floor(state.elapsedTicks / refreshInterval)}`;
  if (cachedUiSpeciesState === state && cachedUiSpeciesKey === key) return cachedUiSpeciesRecords;

  cachedUiSpeciesState = state;
  cachedUiSpeciesKey = key;
  cachedUiSpeciesRecords = Object.values(state.species)
    .sort((a, b) => b.population - a.population || b.peakPopulation - a.peakPopulation)
    .slice(0, 12)
    .map((species) => ({
      id: species.id,
      name: species.name,
      population: species.population,
      currentFraction: species.currentFraction,
      peakPopulation: species.peakPopulation,
      features: species.features,
      parentSpeciesId: species.parentSpeciesId,
      extinct: species.extinct
    }));
  return cachedUiSpeciesRecords;
}

const ui = new LabUI(simulation, {
  isPaused: isSelectedSimulationPaused,
  togglePause: toggleSelectedSimulationPause,
  pulseVents: () => refactoredSim.applyCommand({ type: "pulseVents" }),
  triggerVolcanicEvent: () => refactoredSim.applyCommand({ type: "triggerVolcanicEvent" }),
  increaseVentActivity: () => refactoredSim.applyCommand({ type: "setVentOutput", value: refactoredSim.settings.ventOutput + 0.16 }),
  decreaseVentActivity: () => refactoredSim.applyCommand({ type: "setVentOutput", value: refactoredSim.settings.ventOutput - 0.16 }),
  setOceanSwell: (value) => refactoredSim.applyCommand({ type: "setOceanSwell", value }),
  setBottomCurrentStrength: (value) => refactoredSim.applyCommand({ type: "setBottomCurrentStrength", value }),
  setEddyStrength: (value) => refactoredSim.applyCommand({ type: "setEddyStrength", value }),
  setFoodFlowCoupling: (value) => refactoredSim.applyCommand({ type: "setFoodFlowCoupling", value }),
  setCellFlowCoupling: (value) => refactoredSim.applyCommand({ type: "setCellFlowCoupling", value }),
  setVentOutput: (value) => refactoredSim.applyCommand({ type: "setVentOutput", value }),
  setOffscreenFoodInflow: (value) => refactoredSim.applyCommand({ type: "setOffscreenFoodInflow", value }),
  setDenseFoodFraction: (value) => refactoredSim.applyCommand({ type: "setDenseFoodFraction", value }),
  setFoodCloudsEnabled: (value) => refactoredSim.applyCommand({ type: "setFoodCloudsEnabled", value }),
  setFoodCloudActivationParticleCount: (value) => refactoredSim.applyCommand({ type: "setFoodCloudActivationParticleCount", value }),
  setVisibleFoodParticleBudget: (value) => refactoredSim.applyCommand({ type: "setVisibleFoodParticleBudget", value }),
  setChemicalHazeEnabled: (value) => refactoredSim.applyCommand({ type: "setChemicalHazeEnabled", value }),
  setChemicalHazeOpacity: (value) => refactoredSim.applyCommand({ type: "setChemicalHazeOpacity", value }),
  setBottomSeepsEnabled: (value) => refactoredSim.applyCommand({ type: "setBottomSeepsEnabled", value }),
  setBottomSeepOutput: (value) => refactoredSim.applyCommand({ type: "setBottomSeepOutput", value }),
  setEnvironmentVariant: (value) => refactoredSim.applyCommand({ type: "setEnvironmentVariant", value }),
  setBackgroundImagePath: (value) => refactoredSim.applyCommand({ type: "setBackgroundImagePath", value }),
  setBackgroundImageScale: (value) => refactoredSim.applyCommand({ type: "setBackgroundImageScale", value }),
  setEvolutionaryJumpRate: (value) => refactoredSim.applyCommand({ type: "setInnovationRate", value }),
  setBaseMutationRate: (value) => refactoredSim.applyCommand({ type: "setMutationRate", value }),
  setSimulationSpeed: (value) => refactoredSim.applyCommand({ type: "setSimulationSpeed", value }),
  setDetailedProtocellRenderLimit: (value) => renderer.setDetailedProtocellRenderLimit(value),
  setSimpleProtocellRenderLimit: (value) => renderer.setSimpleProtocellRenderLimit(value),
  toggleMagnifier: () => renderer.toggleMagnifier(),
  toggleSpyglass: () => renderer.toggleSpyglass(),
  getSpyglassSnapshot: () => renderer.getSpyglassSnapshot(),
  unpinSpyglass: () => renderer.unpinSpyglass(),
  toggleFlowDebug: () => renderer.toggleFlowDebug(),
  toggleChemicalParticles: () => renderer.toggleChemicalParticles(),
  seedProtocells: (count) => refactoredSim.applyCommand({ type: "seedProtocells", count }),
  seedCarnivoryTrait: () => refactoredSim.applyCommand({ type: "seedCarnivory" }),
  seedRhythmicMovementTrait: () => refactoredSim.applyCommand({ type: "seedRhythmicMovement" }),
  seedCellWallTrait: () => refactoredSim.applyCommand({ type: "seedCellWall" }),
  seedLyticBreachTrait: () => refactoredSim.applyCommand({ type: "seedLyticBreach" }),
  seedParasitismTrait: () => refactoredSim.applyCommand({ type: "seedParasitism" }),
  saveSimulation: () => saveCurrentSimulation("manual"),
  loadSimulation: () => void loadLatestSimulation(),
  saveNamedSimulation: (name) => saveNamedSimulation(name),
  loadSavedSimulation: (id) => loadSavedSimulation(id),
  listSavedSimulations: () => listSavedSimulations(),
  resetSimulation: () => resetSimulationFromScratch(),
  enterWallpaperMode: () => enterWallpaperModeFromUi(),
  clearProtocells: () => refactoredSim.applyCommand({ type: "clearProtocells" }),
  clearChemicalParticles: () => refactoredSim.applyCommand({ type: "clearFood" }),
  getAbiogenesisStats: refactoredStatsForUi
});

if (wallpaperMode) {
  refactoredSim.applyCommand({ type: "setPaused", value: false });
  requestPersistentBrowserStorage();
  if (wallpaperLowPower) {
    renderer.setDetailedProtocellRenderLimit(420);
    renderer.setSimpleProtocellRenderLimit(1800);
  }
  if (phoneViewMode) {
    renderer.setDetailedProtocellRenderLimit(20);
    renderer.setSimpleProtocellRenderLimit(80);
  }
  if (!cloudViewerMode && refactoredSim.state.protocells.length === 0 && wallpaperSeedCells > 0) {
    refactoredSim.applyCommand({ type: "seedProtocells", count: wallpaperSeedCells });
  }
  console.info("[Abiogenesis wallpaper] Wallpaper mode enabled.", {
    fps: wallpaperFps,
    hud: wallpaperHudEnabled,
    lowPower: wallpaperLowPower,
    seedCells: wallpaperSeedCells,
    environment: refactoredSim.settings.environmentVariant,
    cloudViewer: cloudViewerMode,
    cloudSnapshotEndpoint: cloudViewerMode ? cloudSnapshotEndpoint : undefined,
    localSave: localSaveEnabled,
    localSaveEndpoint: localSaveEnabled ? localSaveEndpoint : undefined
  });
}

if (liveControlHostEnabled) {
  console.info("[Abiogenesis live control] Host mode enabled.", {
    liveBridgeEndpoint,
    liveSnapshotPublishIntervalMs,
    liveCommandPollIntervalMs,
    liveMaxProtocells,
    liveMaxFoodParticles,
    liveIncludeFlow,
    liveIncludeHaze,
    liveIncludeSpecies
  });
} else if (liveControlMode === "host" && cloudViewerMode) {
  console.warn("[Abiogenesis live control] Host mode is disabled because this tab is running as a cloud viewer.");
}

let frame = 0;
let lastSnapshotDebugAt = 0;
let lastWallpaperRenderAt = 0;
let lastWallpaperHudAt = 0;
let lastWallpaperStatsLogAt = 0;
let lastAutosaveAt = 0;
const wallpaperStartedAt = performance.now();
const START_YEARS_BEFORE_PRESENT = 3_500_000_000;
const YEARS_PER_MINUTE = 1_000_000;
const YEARS_PER_SECOND = YEARS_PER_MINUTE / 60;
let simulationYearsElapsed = 0;
resetDeepTimeFromSimulation();

function resetDeepTimeFromSimulation(): void {
  simulationYearsElapsed = (refactoredSim.state.elapsedTicks / BASE_SIM_TICKS_PER_SECOND) * YEARS_PER_SECOND;
}

function resetSimulationClock(now = performance.now()): void {
  resetFixedStepClock(simulationClock, now);
  lastSimStepsThisFrame = 0;
}

function saveCurrentSimulation(reason: "manual" | "hotkey"): void {
  const result = SaveSimulation(refactoredSim);
  if (result.ok) console.info(`[Abiogenesis save] ${reason}: ${result.message}`, { bytes: result.bytes });
  else console.error(`[Abiogenesis save] ${reason}: ${result.message}`, result.error);
  void saveLocalBridgeSimulation(reason);
}

async function saveNamedSimulation(requestedName?: string): Promise<SaveGameActionResult> {
  if (!localSaveEnabled || cloudViewerMode) {
    return { ok: false, message: "PC save files are unavailable in this mode." };
  }

  const name = normalizeSaveGameName(requestedName) ?? autoSaveGameName();
  const browserResult = SaveSimulation(refactoredSim, name);
  if (!browserResult.ok) {
    console.warn("[Abiogenesis save] Browser fallback save failed before named PC save.", browserResult.error);
  }

  try {
    const json = CreateSaveJson(refactoredSim, name);
    const query = new URLSearchParams({ name });
    const response = await fetch(localSaveUrl(`/api/local-save/saves?${query.toString()}`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: json
    });
    if (!response.ok) throw new Error(`Local save bridge returned ${response.status}.`);

    localSaveBridgeAvailable = true;
    localSaveBridgeWarningShown = false;
    const payload = (await response.json()) as { save?: SavedSimulationSummary };
    return {
      ok: true,
      save: payload.save,
      message: payload.save ? `Saved ${payload.save.name}.` : `Saved ${name}.`
    };
  } catch (error) {
    localSaveBridgeAvailable = false;
    console.warn("[Abiogenesis local save] Could not create named save.", { endpoint: localSaveEndpoint, error });
    return { ok: false, message: "Could not create the PC save file." };
  }
}

async function loadSavedSimulation(id: string): Promise<SaveGameActionResult> {
  if (!localSaveEnabled || cloudViewerMode) {
    return { ok: false, message: "PC save files are unavailable in this mode." };
  }

  const saveId = id.trim();
  if (!saveId) return { ok: false, message: "No save was selected." };

  try {
    const response = await fetch(localSaveUrl(`/api/local-save/saves/${encodeURIComponent(saveId)}`), { cache: "no-store" });
    if (!response.ok) throw new Error(`Local save bridge returned ${response.status}.`);

    localSaveBridgeAvailable = true;
    localSaveBridgeWarningShown = false;
    const json = await response.text();
    const result = LoadSimulationFromJson(refactoredSim, json, "named PC save");
    if (!result.ok) return { ok: false, message: result.message };

    syncAfterLoadedSimulation();
    const browserResult = SaveSimulation(refactoredSim);
    if (!browserResult.ok) console.warn("[Abiogenesis save] Could not update browser latest after opening save.", browserResult.error);
    void saveLocalBridgeSimulation("opened named save");
    return { ok: true, message: "Opened saved game." };
  } catch (error) {
    localSaveBridgeAvailable = false;
    console.warn("[Abiogenesis local save] Could not open named save.", { endpoint: localSaveEndpoint, id: saveId, error });
    return { ok: false, message: "Could not open that PC save file." };
  }
}

async function listSavedSimulations(): Promise<SaveGameListResult> {
  if (!localSaveEnabled || cloudViewerMode) {
    return { ok: false, saves: [], message: "PC save files are unavailable in this mode." };
  }

  try {
    const response = await fetch(localSaveUrl("/api/local-save/saves"), { cache: "no-store" });
    if (!response.ok) throw new Error(`Local save bridge returned ${response.status}.`);

    localSaveBridgeAvailable = true;
    localSaveBridgeWarningShown = false;
    const payload = (await response.json()) as { saves?: SavedSimulationSummary[] };
    return { ok: true, saves: Array.isArray(payload.saves) ? payload.saves : [] };
  } catch (error) {
    localSaveBridgeAvailable = false;
    console.warn("[Abiogenesis local save] Could not list named saves.", { endpoint: localSaveEndpoint, error });
    return { ok: false, saves: [], message: "Could not read PC save files." };
  }
}

function autosaveCurrentSimulation(reason: string, force = false): void {
  if (cloudViewerMode) return;
  const now = performance.now();
  const minInterval = force ? LIFECYCLE_AUTOSAVE_MIN_INTERVAL_MS : wallpaperMode ? WALLPAPER_AUTOSAVE_INTERVAL_MS * 0.5 : NORMAL_AUTOSAVE_INTERVAL_MS * 0.5;
  if (now - lastAutosaveAt < minInterval) return;

  lastAutosaveAt = now;
  const result = Autosave(refactoredSim, wallpaperMode ? "Abiogenesis Wallpaper" : "Abiogenesis");
  if (result.ok) console.info(`[Abiogenesis save] ${reason}: ${result.message}`, { bytes: result.bytes });
  else console.warn(`[Abiogenesis save] ${reason}: ${result.message}`, result.error);
  void saveLocalBridgeSimulation(reason);
}

function normalizeSaveGameName(value?: string): string | null {
  const normalized = (value ?? "").trim().replace(/\s+/g, " ");
  return normalized ? normalized.slice(0, 80) : null;
}

function autoSaveGameName(): string {
  const stats = refactoredSim.state.stats;
  const cells = Number.isFinite(stats.protocellCount) ? stats.protocellCount : refactoredSim.state.protocells.length;
  const ticks = Math.floor(refactoredSim.state.elapsedTicks).toLocaleString();
  const savedAt = new Date().toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
  return `Abiogenesis ${cells} cells tick ${ticks} - ${savedAt}`;
}

function persistWallpaperState(reason: string): void {
  if (cloudViewerMode) return;
  autosaveCurrentSimulation(reason, true);
  if (!wallpaperMode) return;

  lastWallpaperStatsLogAt = Number.NEGATIVE_INFINITY;
  appendWallpaperStatsLog(performance.now());
}

function requestPersistentBrowserStorage(): void {
  if (!wallpaperMode || cloudViewerMode || !navigator.storage?.persist) return;

  navigator.storage
    .persist()
    .then((granted) => {
      console.info(`[Abiogenesis wallpaper] Persistent browser storage ${granted ? "granted" : "not granted"}.`);
    })
    .catch((error) => {
      console.warn("[Abiogenesis wallpaper] Persistent browser storage request failed.", error);
    });
}

async function loadLatestSimulation(): Promise<void> {
  if (await loadLocalBridgeSimulation("manual load")) return;

  const result = LoadSimulation(refactoredSim);
  if (!result.ok) {
    console.warn("[Abiogenesis save]", result.message, result.error);
    return;
  }

  syncAfterLoadedSimulation();
  console.info("[Abiogenesis save]", result.message, { bytes: result.bytes });
}

async function loadStartupLocalBridgeSimulation(): Promise<void> {
  await loadLocalBridgeSimulation("startup", true);
}

async function loadLocalBridgeSimulation(reason: string, quietMissing = false): Promise<boolean> {
  if (!localSaveEnabled) return false;

  try {
    const response = await fetch(localSaveUrl("/api/local-save/latest"), { cache: "no-store" });
    localSaveBridgeAvailable = true;
    localSaveBridgeWarningShown = false;

    if (response.status === 404) {
      if (!quietMissing) console.info("[Abiogenesis local save] No PC save found; using browser save or fresh world.");
      return false;
    }
    if (response.status === 422) {
      const payload = await response.json().catch(() => null) as { error?: unknown } | null;
      console.warn(
        "[Abiogenesis local save] PC save files were found, but none could rebuild; preserving them and retaining browser state.",
        typeof payload?.error === "string" ? payload.error : undefined
      );
      return false;
    }
    if (!response.ok) throw new Error(`Local save bridge returned ${response.status}.`);

    const json = await response.text();
    const browserStoragePresent = HasSave();
    const browserSave = ReadNewestBrowserSave();
    const localSavedAtMs = readSaveTimestampMs(json);
    try {
      ParseSaveFile(json);
    } catch (error) {
      console.warn("[Abiogenesis local save] PC snapshot is unreadable or incompatible; preserving it and keeping browser recovery state.", error);
      const browserResult = LoadSimulation(refactoredSim);
      if (!browserResult.ok) return false;
      syncAfterLoadedSimulation();
      return true;
    }

    if (
      browserSave &&
      browserSave.savedAtMs !== undefined &&
      localSavedAtMs !== undefined &&
      browserSave.savedAtMs > localSavedAtMs
    ) {
      const browserResult = LoadSimulation(refactoredSim);
      if (!browserResult.ok) {
        console.warn("[Abiogenesis save] Browser recovery candidates could not be rebuilt; trying the PC save.", browserResult.error);
      } else {
        const loadedBrowserSavedAtMs = readTimestampMs(browserResult.savedAt);
        if (loadedBrowserSavedAtMs !== undefined && loadedBrowserSavedAtMs > localSavedAtMs) {
          syncAfterLoadedSimulation();
          console.info(`[Abiogenesis save] ${reason}: kept the newer browser snapshot.`, {
            key: browserResult.key,
            savedAt: browserResult.savedAt,
            pcSavedAt: new Date(localSavedAtMs).toISOString()
          });
          await saveLocalBridgeSimulation("synced newer browser snapshot");
          return true;
        }
      }
    }

    const result = LoadSimulationFromJson(refactoredSim, json, "local PC save");
    if (!result.ok) {
      console.warn("[Abiogenesis local save]", result.message, result.error);
      return false;
    }

    syncAfterLoadedSimulation();
    const pcClearlyNewer = Boolean(
      browserSave &&
      localSavedAtMs !== undefined &&
      browserSave.savedAtMs !== undefined &&
      localSavedAtMs > browserSave.savedAtMs
    );
    const sameSnapshot = Boolean(
      browserSave &&
      localSavedAtMs !== undefined &&
      browserSave.savedAtMs === localSavedAtMs &&
      browserSave.json === json
    );
    if (!browserStoragePresent || pcClearlyNewer || sameSnapshot) {
      const browserSyncResult = StoreBrowserSaveJson(json, "local PC save");
      if (!browserSyncResult.ok) {
        console.warn("[Abiogenesis save] Loaded the PC save, but could not refresh browser recovery storage.", browserSyncResult.error);
      }
    } else {
      console.info("[Abiogenesis save] Loaded the PC save without replacing an incomparable or divergent browser recovery snapshot.");
    }
    console.info(`[Abiogenesis local save] ${reason}: ${result.message}`, { bytes: result.bytes });
    return true;
  } catch (error) {
    warnLocalSaveBridgeUnavailable("Could not load the PC save. Is the local save bridge running?", error);
    return false;
  }
}

function readSaveTimestampMs(json: string): number | undefined {
  try {
    const parsed = JSON.parse(json) as { savedAt?: unknown; createdAt?: unknown };
    return readTimestampMs(parsed.savedAt) ?? readTimestampMs(parsed.createdAt);
  } catch {
    return undefined;
  }
}

function readTimestampMs(value: unknown): number | undefined {
  if (typeof value !== "string" || value.trim() === "") return undefined;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : undefined;
}

function syncAfterLoadedSimulation(): void {
  resetSimulationClock();
  resetDeepTimeFromSimulation();
  renderer.unpinSpyglass();
  ui.syncSpyglassCard();
  ui.update(simulation.stats, null);
}

async function saveLocalBridgeSimulation(reason: string): Promise<void> {
  if (!localSaveEnabled || cloudViewerMode) return;

  try {
    const json = CreateSaveJson(refactoredSim, wallpaperMode ? "Abiogenesis Wallpaper" : "Abiogenesis");
    const response = await fetch(localSaveUrl("/api/local-save/save"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: json
    });
    if (!response.ok) throw new Error(`Local save bridge returned ${response.status}.`);

    localSaveBridgeAvailable = true;
    localSaveBridgeWarningShown = false;
    const payload = (await response.json()) as { save?: { bytes?: number; modifiedAt?: string; path?: string } };
    console.info(`[Abiogenesis local save] ${reason}: saved to PC.`, payload.save);
  } catch (error) {
    warnLocalSaveBridgeUnavailable("Could not save to the PC. Is the local save bridge running?", error);
  }
}

async function clearLocalBridgeSave(): Promise<void> {
  if (!localSaveEnabled) return;

  try {
    const response = await fetch(localSaveUrl("/api/local-save/save"), { method: "DELETE" });
    if (!response.ok) throw new Error(`Local save bridge returned ${response.status}.`);
    localSaveBridgeAvailable = true;
    localSaveBridgeWarningShown = false;
    console.info("[Abiogenesis local save] Cleared PC saves.");
  } catch (error) {
    warnLocalSaveBridgeUnavailable("Could not clear the PC save.", error);
  }
}

function localSaveUrl(path: string): string {
  return `${localSaveEndpoint}${path}`;
}

function warnLocalSaveBridgeUnavailable(message: string, error: unknown): void {
  if (localSaveBridgeWarningShown) return;
  if (localSaveMode === "auto" && !localSaveBridgeAvailable) {
    localSaveBridgeWarningShown = true;
    return;
  }
  localSaveBridgeWarningShown = true;
  localSaveBridgeAvailable = false;
  console.warn(`[Abiogenesis local save] ${message}`, {
    endpoint: localSaveEndpoint,
    error
  });
}

function liveBridgeUrl(path: string): string {
  return `${liveBridgeEndpoint}${path}`;
}

function pollLiveCommands(now: number): void {
  if (!liveControlHostEnabled || liveCommandPollInFlight || now - lastLiveCommandPollAt < liveCommandPollIntervalMs) return;

  liveCommandPollInFlight = true;
  lastLiveCommandPollAt = now;
  const after = lastLiveCommandId ?? -1;

  fetch(liveBridgeUrl(`/api/live/commands?after=${encodeURIComponent(String(after))}`), { cache: "no-store" })
    .then((response) => {
      if (!response.ok) throw new Error(`Live command poll failed: ${response.status}`);
      return response.json() as Promise<LiveCommandResponse>;
    })
    .then((payload) => {
      if (!payload.ok || !Array.isArray(payload.commands)) throw new Error("Live command poll returned an invalid response.");

      if (lastLiveCommandId !== null && payload.latestId < lastLiveCommandId) {
        lastLiveCommandId = Math.max(0, payload.latestId);
        writeLiveCommandCursor(lastLiveCommandId);
        liveControlWarningShown = false;
        return;
      }

      if (lastLiveCommandId === null && payload.commands.length === 0) {
        lastLiveCommandId = Math.max(0, payload.latestId);
        writeLiveCommandCursor(lastLiveCommandId);
        liveControlWarningShown = false;
        return;
      }

      let appliedAny = false;
      for (const envelope of payload.commands) {
        if (!Number.isFinite(envelope.id)) continue;
        applyLiveCommand(envelope.command);
        lastLiveCommandId = Math.max(lastLiveCommandId ?? 0, envelope.id);
        writeLiveCommandCursor(lastLiveCommandId);
        appliedAny = true;
        console.info("[Abiogenesis live control] Applied command.", envelope);
      }

      if (appliedAny && !wallpaperMode) {
        ui.update(simulation.stats, null);
      }
      liveControlWarningShown = false;
    })
    .catch((error) => warnLiveControlBridgeUnavailable("Could not poll live-control commands. Is the bridge running?", error))
    .finally(() => {
      liveCommandPollInFlight = false;
    });
}

function applyLiveCommand(command: AbiogenesisCommand): void {
  refactoredSim.applyCommand(command);
  if (command.type === "setWorldSize") {
    renderer.resize();
  }
}

function publishLiveSnapshot(snapshot: AbiogenesisRenderSnapshot, now: number): void {
  if (!liveControlHostEnabled || liveSnapshotPublishInFlight || now - lastLiveSnapshotPublishAt < liveSnapshotPublishIntervalMs) return;

  liveSnapshotPublishInFlight = true;
  lastLiveSnapshotPublishAt = now;
  const body = JSON.stringify(toSerializableRenderSnapshot(snapshot));

  fetch(liveBridgeUrl("/api/live/snapshot"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body
  })
    .then((response) => {
      if (!response.ok) throw new Error(`Live snapshot publish failed: ${response.status}`);
      liveControlWarningShown = false;
    })
    .catch((error) => warnLiveControlBridgeUnavailable("Could not publish live snapshots. Is the bridge running?", error))
    .finally(() => {
      liveSnapshotPublishInFlight = false;
    });
}

function publishLiveFrame(snapshot: AbiogenesisRenderSnapshot, now: number): void {
  if (!framePublisherMode || liveFramePublishInFlight || now - lastLiveFramePublishAt < liveFramePublishIntervalMs) return;

  const publisher = ensureLiveFramePublisherRenderer();
  if (!publisher) return;

  liveFramePublishInFlight = true;
  lastLiveFramePublishAt = now;

  try {
    if (liveFramePublishSource === "canvas") {
      const context = publisher.canvas.getContext("2d");
      if (!context) throw new Error("Could not create frame publisher canvas context.");
      context.drawImage(worldCanvas, 0, 0, publisher.canvas.width, publisher.canvas.height);
    } else {
      publisher.renderer.renderAbiogenesisSnapshot(snapshot, {
        drawInteractiveOverlays: false,
        useLiveReferences: false,
        entityScale: 1,
        lowPowerMode: false
      });
    }
  } catch (error) {
    liveFramePublishInFlight = false;
    warnLiveFrameUnavailable("Could not render live image frame.", error);
    return;
  }

  publisher.canvas.toBlob(
    (blob) => {
      if (!blob) {
        liveFramePublishInFlight = false;
        warnLiveFrameUnavailable("Could not encode live image frame.", new Error("Canvas toBlob returned null."));
        return;
      }

      const headers: Record<string, string> = {
        "Content-Type": blob.type || liveFramePublishMimeType,
        "X-Abiogenesis-Publisher-Id": liveFramePublisherId
      };
      if (liveFramePublisherPrimary) headers["X-Abiogenesis-Primary-Publisher"] = "true";

      fetch(liveBridgeUrl("/api/live/frame"), {
        method: "POST",
        headers,
        body: blob
      })
        .then((response) => {
          if (!response.ok) throw new Error(`Live frame publish failed: ${response.status}`);
          liveFrameWarningShown = false;
        })
        .catch((error) => warnLiveFrameUnavailable("Could not publish live image frame. Is the bridge running?", error))
        .finally(() => {
          liveFramePublishInFlight = false;
        });
    },
    liveFramePublishMimeType,
    liveFramePublishQuality
  );
}

function pollLiveRecordingRequests(now: number): void {
  if (!browserRecordingMode || liveRecordingPollInFlight || liveRecordingInProgress || now - lastLiveRecordingPollAt < 500) return;

  liveRecordingPollInFlight = true;
  lastLiveRecordingPollAt = now;
  const after = lastLiveRecordingRequestId ?? -1;

  fetch(liveBridgeUrl(`/api/live/recordings?after=${encodeURIComponent(String(after))}`), { cache: "no-store" })
    .then((response) => {
      if (!response.ok) throw new Error(`Live recording request poll failed: ${response.status}`);
      return response.json() as Promise<LiveRecordingResponse>;
    })
    .then((payload) => {
      if (!payload.ok || !Array.isArray(payload.recordings)) throw new Error("Live recording poll returned an invalid response.");

      if (lastLiveRecordingRequestId === null && payload.recordings.length === 0) {
        lastLiveRecordingRequestId = Math.max(0, payload.latestId);
        writeLiveRecordingCursor(lastLiveRecordingRequestId);
        return;
      }

      const request = payload.recordings.find((recording) => Number.isFinite(recording.id));
      if (!request) {
        lastLiveRecordingRequestId = Math.max(lastLiveRecordingRequestId ?? 0, payload.latestId);
        writeLiveRecordingCursor(lastLiveRecordingRequestId);
        return;
      }

      lastLiveRecordingRequestId = Math.max(lastLiveRecordingRequestId ?? 0, request.id);
      writeLiveRecordingCursor(lastLiveRecordingRequestId);
      void recordLiveClip(request);
      liveRecordingWarningShown = false;
    })
    .catch((error) => warnLiveRecordingUnavailable("Could not poll live recording requests. Is the bridge running?", error))
    .finally(() => {
      liveRecordingPollInFlight = false;
    });
}

async function recordLiveClip(request: LiveRecordingEnvelope): Promise<void> {
  if (liveRecordingInProgress) return;
  if (!("MediaRecorder" in window) || typeof worldCanvas.captureStream !== "function") {
    warnLiveRecordingUnavailable("This browser cannot record canvas streams.", new Error("MediaRecorder or canvas.captureStream is unavailable."));
    return;
  }

  liveRecordingInProgress = true;
  const durationMs = Math.floor(Math.min(300_000, Math.max(1_000, request.durationMs)));
  const fps = Math.floor(Math.min(60, Math.max(1, request.fps || 24)));
  let stream: MediaStream | null = null;
  let stopTimer: number | null = null;

  try {
    stream = worldCanvas.captureStream(fps);
    const mimeType = chooseRecordingMimeType();
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const chunks: Blob[] = [];

    recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    });

    const stopped = new Promise<void>((resolveRecord, rejectRecord) => {
      recorder.addEventListener("stop", () => resolveRecord(), { once: true });
      recorder.addEventListener("error", () => rejectRecord(new Error("MediaRecorder failed.")), { once: true });
    });

    recorder.start(1000);
    stopTimer = window.setTimeout(() => {
      if (recorder.state !== "inactive") recorder.stop();
    }, durationMs);

    await stopped;

    const clipType = recorder.mimeType || mimeType || "video/webm";
    const clip = new Blob(chunks, { type: clipType });
    await uploadLiveClip(clip, request.id, durationMs);
    liveRecordingWarningShown = false;
  } catch (error) {
    warnLiveRecordingUnavailable("Could not record live clip.", error);
  } finally {
    if (stopTimer !== null) window.clearTimeout(stopTimer);
    for (const track of stream?.getTracks() ?? []) track.stop();
    liveRecordingInProgress = false;
  }
}

function chooseRecordingMimeType(): string {
  const candidates = [
    "video/mp4;codecs=avc1.42E01E",
    "video/mp4",
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm"
  ];
  const mediaRecorder = window.MediaRecorder as typeof MediaRecorder | undefined;
  return candidates.find((candidate) => mediaRecorder?.isTypeSupported(candidate)) ?? "";
}

async function uploadLiveClip(clip: Blob, recordingId: number, durationMs: number): Promise<void> {
  const response = await fetch(liveBridgeUrl("/api/live/clip"), {
    method: "POST",
    headers: {
      "Content-Type": clip.type || "video/webm",
      "X-Abiogenesis-Recording-Id": String(recordingId),
      "X-Abiogenesis-Duration-Ms": String(durationMs)
    },
    body: clip
  });
  if (!response.ok) throw new Error(`Live clip upload failed: ${response.status}`);
}

function ensureLiveFramePublisherRenderer(): { canvas: HTMLCanvasElement; renderer: Renderer } | null {
  if (liveFramePublisherCanvas && liveFramePublisherRenderer) {
    return { canvas: liveFramePublisherCanvas, renderer: liveFramePublisherRenderer };
  }

  const publisherCanvas = document.createElement("canvas");
  publisherCanvas.setAttribute("aria-hidden", "true");
  publisherCanvas.className = "live-frame-publisher-canvas";
  Object.assign(publisherCanvas.style, {
    position: "fixed",
    left: "-10000px",
    top: "0",
    width: `${liveFramePublishWidth}px`,
    height: `${liveFramePublishHeight}px`,
    opacity: "0",
    pointerEvents: "none"
  });
  document.body.appendChild(publisherCanvas);

  liveFramePublisherCanvas = publisherCanvas;
  liveFramePublisherRenderer = new Renderer(publisherCanvas);
  liveFramePublisherRenderer.resize();
  return { canvas: liveFramePublisherCanvas, renderer: liveFramePublisherRenderer };
}

function toSerializableRenderSnapshot(snapshot: AbiogenesisRenderSnapshot): AbiogenesisRenderSnapshot {
  const protocells = selectLiveProtocells(snapshot.protocells).map((protocell) =>
    liveCompactSnapshots ? compactLiveProtocell(protocell) : protocell
  );
  const foodParticles = limitArrayEvenly(snapshot.foodParticles, liveMaxFoodParticles).map((particle) =>
    liveCompactSnapshots ? compactLiveFoodParticle(particle) : particle
  );

  return {
    ...snapshot,
    foodEmitters: liveIncludeEmitters ? snapshot.foodEmitters : [],
    bottomSeeps: liveIncludeEmitters ? snapshot.bottomSeeps : [],
    protocells,
    foodParticles,
    deposits: liveIncludeDeposits ? snapshot.deposits : [],
    flowField: liveIncludeFlow && snapshot.flowField
      ? {
          width: snapshot.flowField.width,
          height: snapshot.flowField.height,
          vx: Array.from(snapshot.flowField.vx),
          vy: Array.from(snapshot.flowField.vy)
        }
      : undefined,
    chemicalHaze: liveIncludeHaze && snapshot.chemicalHaze
      ? {
          width: snapshot.chemicalHaze.width,
          height: snapshot.chemicalHaze.height,
          energy: Array.from(snapshot.chemicalHaze.energy)
        }
      : undefined,
    species: liveIncludeSpecies ? snapshot.species : undefined,
    historyEvents: undefined,
    stats: snapshot.stats ?? refactoredSim.state.stats
  };
}

function selectLiveProtocells(protocells: AbiogenesisRenderSnapshot["protocells"]): AbiogenesisRenderSnapshot["protocells"] {
  if (protocells.length <= liveMaxProtocells) return protocells;

  const selected = new Map<number, AbiogenesisRenderSnapshot["protocells"][number]>();
  const featuredLimit = Math.min(Math.ceil(liveMaxProtocells * 0.62), protocells.length);
  const byVisibility = [...protocells].sort((left, right) => liveProtocellVisibilityScore(right) - liveProtocellVisibilityScore(left));

  for (const protocell of byVisibility.slice(0, featuredLimit)) {
    selected.set(protocell.id, protocell);
  }

  const remaining = protocells.filter((protocell) => !selected.has(protocell.id));
  const fillers = limitArrayEvenly(remaining, Math.max(0, liveMaxProtocells - selected.size));
  for (const protocell of fillers) selected.set(protocell.id, protocell);

  return [...selected.values()].sort((left, right) => left.id - right.id);
}

function liveProtocellVisibilityScore(protocell: AbiogenesisRenderSnapshot["protocells"][number]): number {
  const energyProgress = clamp01(protocell.energy / Math.max(1, protocell.maxEnergy));
  const movement = protocell.features.movement;
  const traitBonus =
    (movement ? 9 : 0) +
    (movement?.rhythmicBeating ? 5 : 0) +
    (protocell.features.carnivorous ? 12 : 0) +
    ((protocell.parasiteLevel ?? 0) > 0 ? 9 : 0) +
    ((protocell.features.cellWall?.level ?? 0) + (protocell.features.lyticBreach?.level ?? 0)) * 2.5;

  return protocell.size * 8 + energyProgress * 7 + Math.log1p(Math.max(0, protocell.generation)) * 2 + traitBonus;
}

function compactLiveProtocell(
  protocell: AbiogenesisRenderSnapshot["protocells"][number]
): AbiogenesisRenderSnapshot["protocells"][number] {
  const movement = protocell.features.movement;

  return {
    id: protocell.id,
    x: roundForLive(protocell.x, 1),
    y: roundForLive(protocell.y, 1),
    vx: roundForLive(protocell.vx, 3),
    vy: roundForLive(protocell.vy, 3),
    orientation: roundForLive(protocell.orientation, 3),
    angularVelocity: roundForLive(protocell.angularVelocity, 3),
    size: roundForLive(protocell.size, 2),
    baseSize: roundForLive(protocell.baseSize, 2),
    buoyancy: roundForLive(protocell.buoyancy, 3),
    energy: roundForLive(protocell.energy, 1),
    maxEnergy: roundForLive(protocell.maxEnergy, 1),
    energyUnitsConsumed: roundForLive(protocell.energyUnitsConsumed, 1),
    foodCount: Math.floor(protocell.foodCount),
    foodEatenSinceDivision: roundForLive(protocell.foodEatenSinceDivision, 2),
    generation: protocell.generation,
    lineageId: protocell.lineageId,
    speciesId: protocell.speciesId,
    colorGenome: {
      r: Math.round(protocell.colorGenome.r),
      g: Math.round(protocell.colorGenome.g),
      b: Math.round(protocell.colorGenome.b)
    },
    parasiteLevel: Math.max(0, Math.floor(protocell.parasiteLevel ?? 0)),
    parasiteResistance: Math.max(0, Math.floor(protocell.parasiteResistance ?? 0)),
    membrane: [],
    morphology: compactLiveMorphology(protocell.morphology),
    features: {
      movement: movement
        ? {
            flagella: limitArrayEvenly(movement.flagella, 2).map((flagellum) => ({
              angle: roundForLive(flagellum.angle, 3),
              force: roundForLive(flagellum.force, 3)
            })),
            interval: roundForLive(movement.interval, 1),
            cooldown: roundForLive(movement.cooldown, 1),
            mutationRate: roundForLive(movement.mutationRate, 5),
            impulseFlash: roundForLive(movement.impulseFlash, 3),
            rhythmicBeating: movement.rhythmicBeating ? { enabled: true } : undefined,
            pulseMode: movement.pulseMode,
            pulsePattern: movement.pulsePattern.length > 0 ? [roundForLive(movement.pulsePattern[movement.patternIndex] ?? 1, 3)] : [1],
            patternIndex: 0,
            headingDrift: roundForLive(movement.headingDrift, 4),
            pulseJitter: roundForLive(movement.pulseJitter, 4),
            tumbleChance: roundForLive(movement.tumbleChance, 4),
            headingOffset: roundForLive(movement.headingOffset, 3),
            tumbleStrength: roundForLive(movement.tumbleStrength, 3)
          }
        : undefined,
      carnivorous: protocell.features.carnivorous
        ? {
            enabled: true,
            level: positiveLiveLevel(protocell.features.carnivorous.level),
            costMultiplier: roundForLive(protocell.features.carnivorous.costMultiplier, 3)
          }
        : undefined,
      cellWall: protocell.features.cellWall
        ? {
            level: positiveLiveLevel(protocell.features.cellWall.level),
            costMultiplier: roundForLive(protocell.features.cellWall.costMultiplier, 3)
          }
        : undefined,
      lyticBreach: protocell.features.lyticBreach
        ? {
            level: positiveLiveLevel(protocell.features.lyticBreach.level),
            costMultiplier: roundForLive(protocell.features.lyticBreach.costMultiplier, 3)
          }
        : undefined
    }
  };
}

function compactLiveMorphology(
  morphology: AbiogenesisRenderSnapshot["protocells"][number]["morphology"]
): AbiogenesisRenderSnapshot["protocells"][number]["morphology"] {
  return {
    roughness: roundForLive(morphology.roughness, 3),
    compactness: roundForLive(morphology.compactness, 3),
    elongation: roundForLive(morphology.elongation, 3),
    asymmetry: roundForLive(morphology.asymmetry, 3),
    spikiness: roundForLive(morphology.spikiness, 3),
    surfaceArea: roundForLive(morphology.surfaceArea, 3),
    drag: roundForLive(morphology.drag, 3),
    stability: roundForLive(morphology.stability, 3),
    captureRadius: roundForLive(morphology.captureRadius, 2),
    sinkRate: roundForLive(morphology.sinkRate, 4),
    flowCoupling: roundForLive(morphology.flowCoupling, 4),
    feedingEfficiency: roundForLive(morphology.feedingEfficiency, 3),
    divisionCostMultiplier: roundForLive(morphology.divisionCostMultiplier, 3),
    maintenanceMultiplier: roundForLive(morphology.maintenanceMultiplier, 3),
    swimmingEfficiency: roundForLive(morphology.swimmingEfficiency, 3),
    turningEfficiency: roundForLive(morphology.turningEfficiency, 3),
    contactFactor: roundForLive(morphology.contactFactor, 3)
  };
}

function compactLiveFoodParticle(
  particle: AbiogenesisRenderSnapshot["foodParticles"][number]
): AbiogenesisRenderSnapshot["foodParticles"][number] {
  return {
    id: particle.id,
    x: roundForLive(particle.x, 1),
    y: roundForLive(particle.y, 1),
    vx: roundForLive(particle.vx, 3),
    vy: roundForLive(particle.vy, 3),
    age: Math.round(particle.age),
    energy: roundForLive(particle.energy, 2),
    size: roundForLive(particle.size, 2),
    kind: particle.kind,
    buoyancy: roundForLive(particle.buoyancy, 3),
    settlingSpeed: roundForLive(particle.settlingSpeed, 3),
    flowCoupling: roundForLive(particle.flowCoupling, 3),
    settled: particle.settled
  };
}

function limitArrayEvenly<T>(items: T[], maxItems: number): T[] {
  if (maxItems <= 0) return [];
  if (items.length <= maxItems) return items;
  const limit = Math.max(1, Math.floor(maxItems));
  if (limit === 1) return [items[0]];

  const result: T[] = [];
  const step = (items.length - 1) / (limit - 1);
  for (let index = 0; index < limit; index += 1) {
    result.push(items[Math.round(index * step)]);
  }
  return result;
}

function roundForLive(value: number, digits: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function positiveLiveLevel(value: number): number {
  return Math.max(1, Math.floor(Number.isFinite(value) ? value : 1));
}

function warnLiveControlBridgeUnavailable(message: string, error: unknown): void {
  if (liveControlWarningShown) return;
  liveControlWarningShown = true;
  console.warn(`[Abiogenesis live control] ${message}`, {
    endpoint: liveBridgeEndpoint,
    error
  });
}

function warnLiveFrameUnavailable(message: string, error: unknown): void {
  if (liveFrameWarningShown) return;
  liveFrameWarningShown = true;
  console.warn(`[Abiogenesis live frame] ${message}`, {
    endpoint: liveBridgeEndpoint,
    error
  });
}

function warnLiveRecordingUnavailable(message: string, error: unknown): void {
  if (liveRecordingWarningShown) return;
  liveRecordingWarningShown = true;
  console.warn(`[Abiogenesis live recording] ${message}`, {
    endpoint: liveBridgeEndpoint,
    error
  });
}

function resetSimulationFromScratch(): void {
  const confirmed = window.confirm(
    "Reset Abiogenesis from scratch? This clears the live world, species history, food, cells, and saved snapshots."
  );
  if (!confirmed) return;

  ClearCurrentSimulation(refactoredSim);
  const clearSaveResult = ClearSavedSimulation();
  if (clearSaveResult.ok) console.info("[Abiogenesis save]", clearSaveResult.message);
  else console.error("[Abiogenesis save]", clearSaveResult.message, clearSaveResult.error);
  void clearLocalBridgeSave();
  applyRefactoredWorldSize();
  resetSimulationClock();
  resetDeepTimeFromSimulation();
  renderer.unpinSpyglass();
  ui.syncSpyglassCard();
  ui.update(simulation.stats, null);
  console.info("[Abiogenesis] Simulation reset from scratch.");
}

function enterWallpaperModeFromUi(): void {
  const result = SaveSimulation(refactoredSim, "Abiogenesis Wallpaper");
  if (result.ok) console.info("[Abiogenesis save] wallpaper launch:", result.message, { bytes: result.bytes });
  else console.warn("[Abiogenesis save] Wallpaper launch save failed; continuing anyway.", result.error);
  void saveLocalBridgeSimulation("wallpaper launch");

  const params = new URLSearchParams(window.location.search);
  params.set("wallpaper", "true");
  params.set("fps", params.get("fps") ?? "30");
  params.set("lowPower", params.get("lowPower") ?? "true");
  params.set("hud", params.get("hud") ?? "false");
  if (!params.has("environment") && !params.has("env") && !params.has("variant")) {
    const launchEnvironment =
      refactoredSim.settings.environmentVariant === "classic"
        ? WALLPAPER_DEFAULT_ENVIRONMENT
        : refactoredSim.settings.environmentVariant;
    params.set("environment", launchEnvironment);
  }
  if (localSaveExplicitlyEnabled && !params.has("localSave")) {
    params.set("localSave", "true");
  }
  if (!localSaveExplicitlyEnabled && !params.has("cloud") && !params.has("cloudViewer") && shouldUseHostedCloudViewer()) {
    params.set("cloud", "auto");
  }
  window.location.assign(`${window.location.pathname}?${params.toString()}${window.location.hash}`);
}

function insetWidth(): number {
  return Math.round(Math.min(360, Math.max(240, window.innerWidth * 0.24)));
}

function insetHeight(width: number): number {
  return Math.round(width * 0.5625);
}

function insetTop(slot: number): number {
  const width = insetWidth();
  return 14 + slot * (insetHeight(width) + 34);
}

function installSnapshotRenderDebug(): void {
  if (!ENABLE_SNAPSHOT_RENDER_DEBUG) return;

  snapshotDebugCanvas = document.createElement("canvas");
  snapshotDebugCanvas.setAttribute("aria-hidden", "true");
  snapshotDebugCanvas.id = "snapshotRenderDebug";
  document.body.appendChild(snapshotDebugCanvas);
  snapshotDebugRenderer = new Renderer(snapshotDebugCanvas);

  snapshotDebugLabel = document.createElement("div");
  snapshotDebugLabel.textContent = "Snapshot Render Debug";
  document.body.appendChild(snapshotDebugLabel);
  styleSnapshotRenderDebug();
}

function styleSnapshotRenderDebug(): void {
  if (!snapshotDebugCanvas) return;

  const width = insetWidth();
  const height = insetHeight(width);
  Object.assign(snapshotDebugCanvas.style, {
    position: "fixed",
    right: "14px",
    top: `${insetTop(0)}px`,
    width: `${width}px`,
    height: `${height}px`,
    border: "1px solid rgba(205, 255, 246, 0.42)",
    borderRadius: "6px",
    boxShadow: "0 10px 34px rgba(0, 10, 18, 0.38)",
    opacity: "0.92",
    pointerEvents: "none",
    zIndex: "1200"
  });

  if (!snapshotDebugLabel) return;
  Object.assign(snapshotDebugLabel.style, {
    position: "fixed",
    right: "22px",
    top: `${insetTop(0) + height + 6}px`,
    color: "rgba(224, 255, 249, 0.86)",
    font: "10px/1.3 ui-monospace, SFMono-Regular, Consolas, monospace",
    letterSpacing: "0.04em",
    textTransform: "uppercase",
    pointerEvents: "none",
    textShadow: "0 1px 8px rgba(0, 12, 18, 0.8)",
    zIndex: "1201"
  });
}

function updateSnapshotDebugLabel(snapshot: AbiogenesisRenderSnapshot): void {
  if (!snapshotDebugLabel) return;
  snapshotDebugLabel.textContent = `Snapshot Render Debug - ${snapshot.protocells.length} cells - ${snapshot.foodParticles.length} food`;
}

function installRefactoredSimInsetDebug(): void {
  if (!ENABLE_REFACTORED_SIM_INSET_DEBUG) return;

  refactoredDebugCanvas = document.createElement("canvas");
  refactoredDebugCanvas.setAttribute("aria-hidden", "true");
  refactoredDebugCanvas.id = "refactoredSimInsetDebug";
  document.body.appendChild(refactoredDebugCanvas);

  refactoredDebugLabel = document.createElement("div");
  refactoredDebugLabel.textContent = "Refactored Sim Debug";
  document.body.appendChild(refactoredDebugLabel);
  styleRefactoredSimInsetDebug();

  const width = insetWidth();
  const height = insetHeight(width);
  refactoredDebugSim = new AbiogenesisSim({
    worldWidth: width,
    worldHeight: height,
    ventOutput: 5,
    offscreenFoodInflow: 1.5,
    denseFoodFraction: 0.3
  });
  refactoredDebugSim.applyCommand({ type: "pulseVents" });
  if (REFACTORED_SIM_DEBUG_SEED_CELLS > 0) {
    refactoredDebugSim.applyCommand({ type: "seedProtocells", count: REFACTORED_SIM_DEBUG_SEED_CELLS });
  }

  refactoredDebugRenderer = new Renderer(refactoredDebugCanvas, { useCanvasClientSize: true });
}

function styleRefactoredSimInsetDebug(): void {
  if (!refactoredDebugCanvas) return;

  const width = insetWidth();
  const height = insetHeight(width);
  const slot = ENABLE_SNAPSHOT_RENDER_DEBUG ? 1 : 0;
  Object.assign(refactoredDebugCanvas.style, {
    position: "fixed",
    right: "14px",
    top: `${insetTop(slot)}px`,
    width: `${width}px`,
    height: `${height}px`,
    border: "1px solid rgba(255, 195, 128, 0.42)",
    borderRadius: "6px",
    boxShadow: "0 10px 34px rgba(0, 10, 18, 0.38)",
    opacity: "0.92",
    pointerEvents: "none",
    zIndex: "1210"
  });

  if (!refactoredDebugLabel) return;
  Object.assign(refactoredDebugLabel.style, {
    position: "fixed",
    right: "22px",
    top: `${insetTop(slot) + height + 6}px`,
    color: "rgba(255, 226, 190, 0.9)",
    font: "10px/1.3 ui-monospace, SFMono-Regular, Consolas, monospace",
    letterSpacing: "0.04em",
    textTransform: "uppercase",
    pointerEvents: "none",
    textShadow: "0 1px 8px rgba(0, 12, 18, 0.8)",
    zIndex: "1211"
  });
}

function updateRefactoredDebugLabel(snapshot: AbiogenesisRenderSnapshot): void {
  if (!refactoredDebugLabel) return;
  refactoredDebugLabel.textContent = `Refactored Sim Debug - ${snapshot.protocells.length} cells - ${snapshot.foodParticles.length} food`;
}

function formatYearsBeforePresent(yearsBeforePresent: number): string {
  const years = Math.max(0, yearsBeforePresent);
  if (years >= 1_000_000_000) return `${(years / 1_000_000_000).toFixed(2)} Ga before present`;
  if (years >= 1_000_000) return `${(years / 1_000_000).toFixed(1)} Ma before present`;
  return `${Math.round(years).toLocaleString()} years before present`;
}

function formatDeepTimeRate(speed: number): string {
  const configuredRate = `+${speed < 1 ? String(speed) : speed.toFixed(1)} Myr / min`;
  return simulationClock.measuredTicksPerSecond > 0
    ? `${configuredRate} · ${Math.round(simulationClock.measuredTicksPerSecond).toLocaleString()} ticks/s`
    : configuredRate;
}

function updateDeepTimeClock(): void {
  simulationYearsElapsed = (refactoredSim.state.elapsedTicks / BASE_SIM_TICKS_PER_SECOND) * YEARS_PER_SECOND;
  if (!deepTimeValue) return;

  const yearsBeforePresent = START_YEARS_BEFORE_PRESENT - simulationYearsElapsed;
  deepTimeValue.textContent = formatYearsBeforePresent(yearsBeforePresent);
  if (deepTimeRate) {
    deepTimeRate.textContent = formatDeepTimeRate(refactoredSim.settings.simulationSpeedMultiplier);
  }
}

function updateDeepTimeClockFromCloud(snapshot: AbiogenesisRenderSnapshot): void {
  simulationYearsElapsed = ((snapshot.time ?? 0) / BASE_SIM_TICKS_PER_SECOND) * YEARS_PER_SECOND;
  if (!deepTimeValue) return;

  const yearsBeforePresent = START_YEARS_BEFORE_PRESENT - simulationYearsElapsed;
  deepTimeValue.textContent = formatYearsBeforePresent(yearsBeforePresent);
  if (deepTimeRate) deepTimeRate.textContent = "cloud";
}

function updateWallpaperHud(now: number): void {
  if (!wallpaperMode || !wallpaperHudEnabled || now - lastWallpaperHudAt < 750) return;
  lastWallpaperHudAt = now;
  const stats = cloudViewerMode && latestCloudSnapshot?.stats ? latestCloudSnapshot.stats : refactoredSim.state.stats;
  const ticks = cloudViewerMode ? latestCloudSnapshot?.time ?? 0 : refactoredSim.state.elapsedTicks;
  const runtimeSeconds = Math.max(0, Math.floor((now - wallpaperStartedAt) / 1000));
  if (wallpaperHudTicks) wallpaperHudTicks.textContent = `tick ${Math.floor(ticks).toLocaleString()}`;
  if (wallpaperHudPopulation) wallpaperHudPopulation.textContent = `${stats.protocellCount.toLocaleString()} cells`;
  if (wallpaperHudSpecies) wallpaperHudSpecies.textContent = `${stats.activeSpeciesCount.toLocaleString()} species`;
  if (wallpaperHudRuntime) wallpaperHudRuntime.textContent = formatRuntime(runtimeSeconds);
}

function appendWallpaperStatsLog(now: number): void {
  if (cloudViewerMode) return;
  if (!wallpaperMode || now - lastWallpaperStatsLogAt < wallpaperStatsLogIntervalMs) return;
  lastWallpaperStatsLogAt = now;
  const stats = refactoredSim.state.stats;
  const result = AppendWallpaperStatsLog(
    {
      savedAt: new Date().toISOString(),
      runtimeSeconds: Math.max(0, Math.floor((now - wallpaperStartedAt) / 1000)),
      elapsedTicks: Math.floor(refactoredSim.state.elapsedTicks),
      population: stats.protocellCount,
      speciesCount: stats.activeSpeciesCount,
      foodParticles: stats.foodParticleCount,
      predators: stats.carnivorousCellCount,
      parasites: stats.parasiteCellCount,
      births: stats.births,
      deaths: stats.deaths
    },
    WALLPAPER_STATS_LOG_MAX_ENTRIES
  );
  if (!result.ok) console.warn("[Abiogenesis wallpaper]", result.message, result.error);
}

function formatRuntime(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function dropUpgradeAtClient(type: UpgradeType, clientX: number, clientY: number): void {
  const point = canvasPointFromClient(clientX, clientY);
  const x = point.x;
  const y = point.y;
  refactoredSim.applyCommand({ type: "dropUpgrade", upgradeType: type, x, y });
}

function isUpgradeType(value: string): value is UpgradeType {
  return value === "movement" || value === "rhythmicBeating" || value === "carnivorous" || value === "cellWall" || value === "lyticBreach" || value === "parasitism";
}

function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

function canvasPointFromClient(clientX: number, clientY: number): { x: number; y: number } {
  const rect = worldCanvas.getBoundingClientRect();
  return {
    x: ((clientX - rect.left) / Math.max(1, rect.width)) * refactoredSim.settings.worldWidth,
    y: ((clientY - rect.top) / Math.max(1, rect.height)) * refactoredSim.settings.worldHeight
  };
}

function runRefactoredSimulationSteps(now: number): number {
  if (refactoredSim.settings.paused) {
    resetSimulationClock(now);
    return 0;
  }

  const result = advanceFixedStepClock(simulationClock, {
    now,
    ticksPerSecond: BASE_SIM_TICKS_PER_SECOND,
    speedMultiplier: refactoredSim.settings.simulationSpeedMultiplier,
    maxSteps: refactoredSim.settings.maxSimStepsPerFrame,
    maxCatchUpSteps: MAX_SIM_CATCH_UP_STEPS_PER_CALLBACK,
    maxFrameDeltaMs: MAX_SIM_FRAME_DELTA_MS,
    runStep: () => refactoredSim.step(1)
  });
  lastSimStepsThisFrame = result.steps;
  return result.steps;
}

function fetchCloudSnapshot(now: number): void {
  if (!cloudViewerMode || cloudSnapshotInFlight || now - lastCloudSnapshotFetchAt < cloudSnapshotIntervalMs) return;

  cloudSnapshotInFlight = true;
  lastCloudSnapshotFetchAt = now;
  fetch(cloudSnapshotEndpoint, { cache: "no-store" })
    .then((response) => {
      if (!response.ok) throw new Error(`Cloud snapshot request failed: ${response.status}`);
      return response.json() as Promise<AbiogenesisRenderSnapshot>;
    })
    .then((snapshot) => {
      latestCloudSnapshot = snapshot;
      cloudSnapshotWarningShown = false;
    })
    .catch((error) => {
      if (cloudViewerAutoDefault && !latestCloudSnapshot) {
        cloudViewerMode = false;
        localSaveEnabled = localSaveMode !== "off";
        console.warn(
          "[Abiogenesis cloud] Auto cloud viewer could not reach /api/render-snapshot; falling back to browser-local wallpaper mode.",
          error
        );
        void loadStartupLocalBridgeSimulation();
        if (refactoredSim.state.protocells.length === 0 && wallpaperSeedCells > 0) {
          refactoredSim.applyCommand({ type: "seedProtocells", count: wallpaperSeedCells });
        }
        requestPersistentBrowserStorage();
        return;
      }

      if (!cloudSnapshotWarningShown) {
        cloudSnapshotWarningShown = true;
        console.warn("[Abiogenesis cloud] Could not fetch cloud snapshot.", error);
      }
    })
    .finally(() => {
      cloudSnapshotInFlight = false;
    });
}

function loop(now: number): void {
  const currentFrame = frame++;
  try {
    fetchCloudSnapshot(now);
    pollLiveCommands(now);
    pollLiveRecordingRequests(now);
    const simSteps = cloudViewerMode ? 0 : runRefactoredSimulationSteps(now);
    if (!cloudViewerMode) updateDeepTimeClock();
    const wallpaperRenderInterval = 1000 / wallpaperFps;
    const shouldRender =
      !wallpaperMode || lastWallpaperRenderAt === 0 || now - lastWallpaperRenderAt >= wallpaperRenderInterval;
    if (shouldRender) {
      lastWallpaperRenderAt = now;
      const snapshot = cloudViewerMode ? latestCloudSnapshot : refactoredSim.getRenderSnapshot();
      if (snapshot && cloudViewerMode) updateDeepTimeClockFromCloud(snapshot);
      if (!snapshot) {
        return;
      }
      renderer.renderAbiogenesisSnapshot(snapshot, {
        drawInteractiveOverlays: !wallpaperMode,
        useLiveReferences: !cloudViewerMode,
        entityScale: cloudViewerMode ? cloudEntityScale : 1,
        lowPowerMode: wallpaperLowPower || phoneViewMode,
        simpleEntityMode: phoneViewMode
      });
      publishLiveSnapshot(snapshot, now);
      publishLiveFrame(snapshot, now);
    }
    updateWallpaperHud(now);
    appendWallpaperStatsLog(now);

    if ((ENABLE_SNAPSHOT_DEBUG || ENABLE_SNAPSHOT_RENDER_DEBUG) && now - lastSnapshotDebugAt >= 2000) {
      lastSnapshotDebugAt = now;
      const result = renderer.validateCurrentSnapshot();
      if (!result.ok) {
        console.warn("[Abiogenesis snapshot debug] Snapshot validation warnings:", result.warnings, result.counts);
      } else {
        console.debug("[Abiogenesis snapshot debug] Snapshot counts match:", result.counts);
      }
    }

    if (ENABLE_SNAPSHOT_RENDER_DEBUG && snapshotDebugRenderer) {
      const snapshot = renderer.getCurrentAbiogenesisSnapshot();
      snapshotDebugRenderer.renderAbiogenesisSnapshot(snapshot);
      updateSnapshotDebugLabel(snapshot);
    }

    if (ENABLE_REFACTORED_SIM_INSET_DEBUG && refactoredDebugSim && refactoredDebugRenderer) {
      refactoredDebugSim.step(1);
      const snapshot = refactoredDebugSim.getSnapshot();
      refactoredDebugRenderer.renderAbiogenesisSnapshot(snapshot, { entityScale: 2.8, debugEntityMarkers: true });
      updateRefactoredDebugLabel(snapshot);
    }

    if (!wallpaperMode && (currentFrame % 8 === 0 || refactoredSim.settings.paused)) {
      ui.update(simulation.stats, null);
    }
  } catch (error) {
    console.error("[Abiogenesis] Main simulation loop failed; continuing on the next frame.", error);
  } finally {
    scheduleMainLoop();
  }
}

function scheduleMainLoop(): void {
  if (wallpaperTimerLoop) {
    window.setTimeout(() => loop(performance.now()), Math.max(1, 1000 / wallpaperFps));
    return;
  }
  requestAnimationFrame(loop);
}

window.addEventListener("resize", () => {
  renderer.resize();
  applyRefactoredWorldSize();
  snapshotDebugRenderer?.resize();
  refactoredDebugRenderer?.resize();
  styleSnapshotRenderDebug();
  styleRefactoredSimInsetDebug();
});
worldCanvas.addEventListener("pointermove", (event) => {
  if (wallpaperMode) return;
  const point = canvasPointFromClient(event.clientX, event.clientY);
  renderer.setMagnifierPosition(point.x, point.y);
  renderer.setSpyglassPosition(point.x, point.y);
  ui.syncSpyglassCard();
});
worldCanvas.addEventListener("click", (event) => {
  const upgrade = ui.consumeSelectedUpgrade();
  if (upgrade) {
    dropUpgradeAtClient(upgrade, event.clientX, event.clientY);
    return;
  }

  if (renderer.isSpyglassEnabled()) {
    const point = canvasPointFromClient(event.clientX, event.clientY);
    renderer.setSpyglassPosition(point.x, point.y);
    renderer.pinHoveredProtocell();
    ui.syncSpyglassCard();
    return;
  }

  if (renderer.isMagnifierEnabled()) {
    const point = canvasPointFromClient(event.clientX, event.clientY);
    renderer.setMagnifierPosition(point.x, point.y);
    return;
  }

  if (document.body.classList.contains("wallpaper-mode")) {
    refactoredSim.applyCommand({ type: "pulseVents" });
    return;
  }
});
worldCanvas.addEventListener("contextmenu", (event) => {
  event.preventDefault();
  if (wallpaperMode) return;
  const point = canvasPointFromClient(event.clientX, event.clientY);
  if (!renderer.isSpyglassEnabled()) {
    ui.syncSpyglassToggle(renderer.setSpyglassEnabled(true));
  }
  renderer.setSpyglassPosition(point.x, point.y);
  if (!renderer.pinHoveredProtocell()) {
    renderer.unpinSpyglass();
  }
  ui.syncSpyglassCard();
});
worldCanvas.addEventListener("dragover", (event) => {
  if (event.dataTransfer?.types.includes("application/x-abiogenesis-upgrade")) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }
});
worldCanvas.addEventListener("drop", (event) => {
  const type = event.dataTransfer?.getData("application/x-abiogenesis-upgrade") ?? "";
  if (!isUpgradeType(type)) return;

  event.preventDefault();
  dropUpgradeAtClient(type, event.clientX, event.clientY);
});
window.addEventListener("keydown", (event) => {
  if (wallpaperMode && event.key === "Escape") {
    event.preventDefault();
    document.body.classList.add("wallpaper-mode");
    document.body.classList.toggle("wallpaper-hud-enabled", wallpaperHudEnabled);
    document.body.classList.toggle("wallpaper-low-power", wallpaperLowPower);
    return;
  }

  if (!isEditableTarget(event.target) && !event.ctrlKey && !event.metaKey && !event.altKey) {
    const key = event.key.toLowerCase();
    if (key === "s") {
      event.preventDefault();
      saveCurrentSimulation("hotkey");
      return;
    }
    if (key === "l") {
      event.preventDefault();
      void loadLatestSimulation();
      return;
    }
  }

  if (event.key === "Escape") {
    renderer.unpinSpyglass();
    ui.syncSpyglassCard();
  }
});

window.setInterval(
  () => {
    if (frameViewerMode) return;
    autosaveCurrentSimulation(wallpaperMode ? "wallpaper interval" : "interval");
  },
  wallpaperMode ? WALLPAPER_AUTOSAVE_INTERVAL_MS : NORMAL_AUTOSAVE_INTERVAL_MS
);

document.addEventListener("visibilitychange", () => {
  if (frameViewerMode) return;
  if (document.visibilityState === "hidden") persistWallpaperState("visibility hidden");
});

document.addEventListener("freeze", () => {
  if (!frameViewerMode) persistWallpaperState("page freeze");
});
window.addEventListener("pagehide", () => {
  if (!frameViewerMode) persistWallpaperState("pagehide");
});
window.addEventListener("beforeunload", () => {
  if (!frameViewerMode) persistWallpaperState("beforeunload");
});

installSnapshotRenderDebug();
installRefactoredSimInsetDebug();
(window as Window & { __abiogenesisMarkReady?: () => void }).__abiogenesisMarkReady?.();
void startAbiogenesis();

async function startAbiogenesis(): Promise<void> {
  if (frameViewerMode) {
    startLiveFrameViewer();
    return;
  }

  await loadStartupLocalBridgeSimulation();
  if (startupEnvironmentVariant) {
    refactoredSim.applyCommand({ type: "setEnvironmentVariant", value: startupEnvironmentVariant });
    applyRefactoredWorldSize();
  }
  scheduleMainLoop();
}

function startLiveFrameViewer(): void {
  worldCanvas.style.display = "none";

  const image = document.createElement("img");
  image.className = "live-frame-viewer";
  image.alt = "Live Abiogenesis frame";
  image.decoding = "async";
  image.draggable = false;
  document.body.appendChild(image);

  let warned = false;
  const refresh = () => {
    const separator = liveFrameEndpoint.includes("?") ? "&" : "?";
    image.src = `${liveFrameEndpoint}${separator}t=${Date.now()}`;
  };

  image.addEventListener("error", () => {
    if (warned) return;
    warned = true;
    console.warn("[Abiogenesis live frame] Could not load frame image.", { endpoint: liveFrameEndpoint });
  });
  image.addEventListener("load", () => {
    warned = false;
  });

  refresh();
  window.setInterval(refresh, liveFrameViewerIntervalMs);
}
