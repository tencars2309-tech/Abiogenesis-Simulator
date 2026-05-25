import "./styles.css";
import {
  AbiogenesisSim,
  AppendWallpaperStatsLog,
  Autosave,
  ClearCurrentSimulation,
  ClearSavedSimulation,
  HasSave,
  LoadSimulation,
  SaveSimulation,
  type AbiogenesisRenderSnapshot
} from "./abiogenesis";
import { Renderer } from "./renderer";
import { Simulation } from "./simulation";
import { LabUI } from "./ui";
import type { UpgradeType } from "./types";

const ENABLE_SNAPSHOT_DEBUG = false;
const ENABLE_SNAPSHOT_RENDER_DEBUG = false;
const ENABLE_REFACTORED_SIM_INSET_DEBUG = false;
const REFACTORED_SIM_DEBUG_SEED_CELLS = 8;
const WALLPAPER_DEFAULT_FPS = 30;
const NORMAL_AUTOSAVE_INTERVAL_MS = 60_000;
const WALLPAPER_AUTOSAVE_INTERVAL_MS = 15_000;
const LIFECYCLE_AUTOSAVE_MIN_INTERVAL_MS = 1_000;
const WALLPAPER_STATS_LOG_MAX_ENTRIES = 1440;

const urlParams = new URLSearchParams(window.location.search);
const wallpaperMode = parseBooleanParam(urlParams.get("wallpaper"), false);
const wallpaperHudEnabled =
  wallpaperMode && parseBooleanParam(urlParams.get("hud") ?? urlParams.get("wallpaperHud"), true);
const wallpaperLowPower =
  wallpaperMode && parseBooleanParam(urlParams.get("lowPower") ?? urlParams.get("wallpaperLowPower"), false);
const wallpaperFps = parseNumberParam(urlParams.get("fps") ?? urlParams.get("wallpaperFps"), WALLPAPER_DEFAULT_FPS, 1, 60);
const wallpaperSeedCells = Math.floor(parseNumberParam(urlParams.get("seedCells"), 8, 0, 250));
const wallpaperStatsLogIntervalMs = parseNumberParam(urlParams.get("logIntervalMs"), 60_000, 10_000, 600_000);
const cloudViewerMode = parseBooleanParam(urlParams.get("cloud") ?? urlParams.get("cloudViewer"), false);
const cloudSnapshotEndpoint = urlParams.get("cloudSnapshot") ?? "/api/render-snapshot";
const cloudSnapshotIntervalMs = parseNumberParam(urlParams.get("cloudIntervalMs"), wallpaperMode ? 1000 : 1500, 250, 30_000);

const canvas = document.querySelector<HTMLCanvasElement>("#world");
if (!canvas) throw new Error("Missing #world canvas.");
const worldCanvas = canvas;
document.body.classList.add("is-collapsed");
if (wallpaperMode) {
  document.body.classList.add("wallpaper-mode");
  document.body.classList.toggle("wallpaper-hud-enabled", wallpaperHudEnabled);
  document.body.classList.toggle("wallpaper-low-power", wallpaperLowPower);
}

const simulation = new Simulation();
const renderer = new Renderer(worldCanvas);
const initialCanvasRect = worldCanvas.getBoundingClientRect();
const refactoredSim = new AbiogenesisSim({
  worldWidth: Math.max(1, Math.round(initialCanvasRect.width || worldCanvas.clientWidth || window.innerWidth)),
  worldHeight: Math.max(1, Math.round(initialCanvasRect.height || worldCanvas.clientHeight || window.innerHeight))
});
const startupLoadResult = HasSave() ? LoadSimulation(refactoredSim) : null;
if (startupLoadResult?.ok) {
  console.info("[Abiogenesis save]", startupLoadResult.message);
} else if (startupLoadResult) {
  console.warn("[Abiogenesis save]", startupLoadResult.message);
}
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
let simStepAccumulator = 0;
let lastSimStepsThisFrame = 0;
let latestCloudSnapshot: AbiogenesisRenderSnapshot | null = null;
let lastCloudSnapshotFetchAt = Number.NEGATIVE_INFINITY;
let cloudSnapshotInFlight = false;
let cloudSnapshotWarningShown = false;
type AbiogenesisUiStats = ReturnType<Renderer["getAbiogenesisStats"]>;

function parseBooleanParam(value: string | null, fallback: boolean): boolean {
  if (value === null) return fallback;
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}

function parseNumberParam(value: string | null, fallback: number, min: number, max: number): number {
  const parsed = value === null ? Number.NaN : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function isSelectedSimulationPaused(): boolean {
  return refactoredSim.settings.paused;
}

function toggleSelectedSimulationPause(): boolean {
  refactoredSim.applyCommand({ type: "setPaused", value: !refactoredSim.settings.paused });
  return refactoredSim.settings.paused;
}

function applyRefactoredWorldSize(): void {
  const rect = worldCanvas.getBoundingClientRect();
  refactoredSim.applyCommand({
    type: "setWorldSize",
    width: Math.max(1, Math.round(rect.width || worldCanvas.clientWidth || window.innerWidth)),
    height: Math.max(1, Math.round(rect.height || worldCanvas.clientHeight || window.innerHeight))
  });
}

function refactoredStatsForUi(): AbiogenesisUiStats {
  const stats = refactoredSim.getStats();
  const state = refactoredSim.state;
  const rendererStats = renderer.getAbiogenesisStats();
  const depositedFood = stats.depositedFoodAmount;
  let activeFoodParticles = 0;
  let totalEnergy = 0;
  let lowEnergyCells = 0;
  let totalSinkRate = 0;
  let totalFoodProgress = 0;
  let predatorEnergyTotal = 0;

  for (const particle of state.chemicalParticles) {
    if (!particle.settled) activeFoodParticles += 1;
  }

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
    speciesRecords: Object.values(state.species)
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
      })),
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
  loadSimulation: () => loadLatestSimulation(),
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
  if (!cloudViewerMode && refactoredSim.state.protocells.length === 0 && wallpaperSeedCells > 0) {
    refactoredSim.applyCommand({ type: "seedProtocells", count: wallpaperSeedCells });
  }
  console.info("[Abiogenesis wallpaper] Wallpaper mode enabled.", {
    fps: wallpaperFps,
    hud: wallpaperHudEnabled,
    lowPower: wallpaperLowPower,
    seedCells: wallpaperSeedCells,
    cloudViewer: cloudViewerMode,
    cloudSnapshotEndpoint: cloudViewerMode ? cloudSnapshotEndpoint : undefined
  });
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
const BASE_SIM_TICKS_PER_SECOND = 60;
let simulationYearsElapsed = 0;
resetDeepTimeFromSimulation();

function resetDeepTimeFromSimulation(): void {
  simulationYearsElapsed = (refactoredSim.state.elapsedTicks / BASE_SIM_TICKS_PER_SECOND) * YEARS_PER_SECOND;
}

function saveCurrentSimulation(reason: "manual" | "hotkey"): void {
  const result = SaveSimulation(refactoredSim);
  if (result.ok) console.info(`[Abiogenesis save] ${reason}: ${result.message}`, { bytes: result.bytes });
  else console.error(`[Abiogenesis save] ${reason}: ${result.message}`, result.error);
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

function loadLatestSimulation(): void {
  const result = LoadSimulation(refactoredSim);
  if (!result.ok) {
    console.warn("[Abiogenesis save]", result.message, result.error);
    return;
  }

  simStepAccumulator = 0;
  resetDeepTimeFromSimulation();
  renderer.unpinSpyglass();
  ui.syncSpyglassCard();
  ui.update(simulation.stats, null);
  console.info("[Abiogenesis save]", result.message, { bytes: result.bytes });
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
  applyRefactoredWorldSize();
  simStepAccumulator = 0;
  lastSimStepsThisFrame = 0;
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

  const params = new URLSearchParams(window.location.search);
  params.set("wallpaper", "true");
  params.set("fps", params.get("fps") ?? "30");
  params.set("lowPower", params.get("lowPower") ?? "true");
  params.set("hud", params.get("hud") ?? "false");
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
  return `+${speed < 1 ? String(speed) : speed.toFixed(1)} Myr / min`;
}

function updateDeepTimeClock(simStepsElapsed: number): void {
  simulationYearsElapsed += (simStepsElapsed / BASE_SIM_TICKS_PER_SECOND) * YEARS_PER_SECOND;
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
  const stats = cloudViewerMode && latestCloudSnapshot?.stats ? latestCloudSnapshot.stats : refactoredSim.getStats();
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
  const stats = refactoredSim.getStats();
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

function runRefactoredSimulationSteps(): number {
  if (refactoredSim.settings.paused) {
    lastSimStepsThisFrame = 0;
    return 0;
  }

  simStepAccumulator += refactoredSim.settings.simulationSpeedMultiplier;
  const maxSteps = Math.max(1, Math.floor(refactoredSim.settings.maxSimStepsPerFrame));
  let stepsThisFrame = 0;

  while (simStepAccumulator >= 1 && stepsThisFrame < maxSteps) {
    refactoredSim.step(1);
    simStepAccumulator -= 1;
    stepsThisFrame += 1;
  }

  if (stepsThisFrame >= maxSteps && simStepAccumulator > maxSteps) {
    simStepAccumulator = maxSteps;
  }

  lastSimStepsThisFrame = stepsThisFrame;
  return stepsThisFrame;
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
    const simSteps = cloudViewerMode ? 0 : runRefactoredSimulationSteps();
    if (!cloudViewerMode) updateDeepTimeClock(simSteps);
    const wallpaperRenderInterval = 1000 / wallpaperFps;
    const shouldRender =
      !wallpaperMode || lastWallpaperRenderAt === 0 || now - lastWallpaperRenderAt >= wallpaperRenderInterval;
    if (shouldRender) {
      lastWallpaperRenderAt = now;
      const snapshot = cloudViewerMode ? latestCloudSnapshot : refactoredSim.getRenderSnapshot();
      if (snapshot && cloudViewerMode) updateDeepTimeClockFromCloud(snapshot);
      if (!snapshot) {
        requestAnimationFrame(loop);
        return;
      }
      renderer.renderAbiogenesisSnapshot(snapshot, {
        drawInteractiveOverlays: !wallpaperMode,
        useLiveReferences: !cloudViewerMode,
        lowPowerMode: wallpaperLowPower
      });
    }
    updateWallpaperHud(now);
    appendWallpaperStatsLog(now);
  } catch (error) {
    console.error("[Abiogenesis] Refactored sim render failed.", error);
  }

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
      loadLatestSimulation();
      return;
    }
  }

  if (event.key === "Escape") {
    renderer.unpinSpyglass();
    ui.syncSpyglassCard();
  }
});

window.setInterval(
  () => autosaveCurrentSimulation(wallpaperMode ? "wallpaper interval" : "interval"),
  wallpaperMode ? WALLPAPER_AUTOSAVE_INTERVAL_MS : NORMAL_AUTOSAVE_INTERVAL_MS
);

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") persistWallpaperState("visibility hidden");
});

document.addEventListener("freeze", () => persistWallpaperState("page freeze"));
window.addEventListener("pagehide", () => persistWallpaperState("pagehide"));
window.addEventListener("beforeunload", () => persistWallpaperState("beforeunload"));

installSnapshotRenderDebug();
installRefactoredSimInsetDebug();
requestAnimationFrame(loop);
