import type { AbiogenesisState, SpeciesRecord } from "./state";
import { AbiogenesisSim } from "./sim";

export const SAVE_VERSION = 1;
export const LATEST_SAVE_KEY = "abiogenesis.latest_save.json";
export const WALLPAPER_STATS_LOG_KEY = "abiogenesis.wallpaper_stats_log.json";
const AUTOSAVE_KEYS = ["abiogenesis.autosave_1.json", "abiogenesis.autosave_2.json", "abiogenesis.autosave_3.json"] as const;
const AUTOSAVE_INDEX_KEY = "abiogenesis.autosave_index";

export type AbiogenesisSaveFile = {
  saveVersion: 1;
  simName: string;
  createdAt: string;
  savedAt: string;
  simTime: number;
  worldSeed: string;
  camera: {
    x: number;
    y: number;
    zoom: number;
  };
  environment: {
    variant: string;
    parameters: AbiogenesisState["settings"];
  };
  terrain: {
    backgroundIdentifier: string;
    backgroundScale: number;
    variant: string;
  };
  summary: {
    cells: number;
    vents: number;
    foodParticles: number;
    foodClouds: number;
    deposits: number;
    lineages: number;
  };
  lineageData: Array<Pick<SpeciesRecord, "id" | "parentSpeciesId" | "color" | "firstSeenTimeYears" | "name">>;
  worldState: AbiogenesisState;
};

export type SaveResult = {
  ok: boolean;
  key?: string;
  bytes?: number;
  error?: unknown;
  message: string;
};

export type WallpaperStatsLogEntry = {
  savedAt: string;
  runtimeSeconds: number;
  elapsedTicks: number;
  population: number;
  speciesCount: number;
  foodParticles: number;
  predators: number;
  parasites: number;
  births: number;
  deaths: number;
};

export function HasSave(): boolean {
  return Boolean(readStorage(LATEST_SAVE_KEY));
}

export function SaveSimulation(sim: AbiogenesisSim, simName = "Abiogenesis"): SaveResult {
  try {
    const json = CreateSaveJson(sim, simName);
    writeStorageAtomically(LATEST_SAVE_KEY, json);
    return {
      ok: true,
      key: LATEST_SAVE_KEY,
      bytes: json.length,
      message: `Saved simulation snapshot to ${LATEST_SAVE_KEY}.`
    };
  } catch (error) {
    console.error("[Abiogenesis save] Failed to save simulation.", error);
    return { ok: false, error, message: "Failed to save simulation snapshot." };
  }
}

export function LoadSimulation(sim: AbiogenesisSim): SaveResult {
  try {
    const json = readStorage(LATEST_SAVE_KEY);
    if (!json) {
      return { ok: false, message: "No Abiogenesis save found; starting a fresh simulation." };
    }

    return LoadSimulationFromJson(sim, json, LATEST_SAVE_KEY);
  } catch (error) {
    console.error("[Abiogenesis save] Failed to load simulation. Starting fresh.", error);
    return { ok: false, error, message: "Save could not be loaded; starting a fresh simulation." };
  }
}

export function Autosave(sim: AbiogenesisSim, simName = "Abiogenesis"): SaveResult {
  try {
    const json = CreateSaveJson(sim, simName);
    writeStorageAtomically(LATEST_SAVE_KEY, json);
    const autosaveKey = nextAutosaveKey();
    writeStorageAtomically(autosaveKey, json);
    return {
      ok: true,
      key: autosaveKey,
      bytes: json.length,
      message: `Autosaved simulation snapshot to ${autosaveKey}.`
    };
  } catch (error) {
    console.error("[Abiogenesis save] Autosave failed.", error);
    return { ok: false, error, message: "Autosave failed." };
  }
}

export function ClearCurrentSimulation(sim: AbiogenesisSim): void {
  sim.ClearCurrentSimulation();
}

export function ClearSavedSimulation(): SaveResult {
  try {
    removeStorage(LATEST_SAVE_KEY);
    for (const key of AUTOSAVE_KEYS) removeStorage(key);
    removeStorage(AUTOSAVE_INDEX_KEY);
    removeStorage(WALLPAPER_STATS_LOG_KEY);
    return {
      ok: true,
      key: LATEST_SAVE_KEY,
      message: "Cleared saved Abiogenesis snapshots."
    };
  } catch (error) {
    console.error("[Abiogenesis save] Failed to clear saved simulation snapshots.", error);
    return { ok: false, error, message: "Failed to clear saved simulation snapshots." };
  }
}

export function RebuildSimulationFromState(sim: AbiogenesisSim, state: Partial<AbiogenesisState>): void {
  sim.RebuildSimulationFromState(state);
}

export function CreateSaveJson(sim: AbiogenesisSim, simName = "Abiogenesis"): string {
  return JSON.stringify(CreateSaveFile(sim, simName));
}

export function LoadSimulationFromJson(sim: AbiogenesisSim, json: string, source = "simulation snapshot"): SaveResult {
  try {
    const save = ParseSaveFile(json);
    RebuildSimulationFromState(sim, save.worldState);
    return {
      ok: true,
      key: source,
      bytes: json.length,
      message: `Loaded simulation snapshot from ${source}.`
    };
  } catch (error) {
    console.error("[Abiogenesis save] Failed to load simulation JSON.", error);
    return { ok: false, error, message: "Save JSON could not be loaded; keeping the current simulation." };
  }
}

export function AppendWallpaperStatsLog(entry: WallpaperStatsLogEntry, maxEntries = 1440): SaveResult {
  try {
    const existing = readWallpaperStatsLog();
    const next = [...existing, entry].slice(-Math.max(1, Math.floor(maxEntries)));
    const json = JSON.stringify(next);
    writeStorageAtomically(WALLPAPER_STATS_LOG_KEY, json);
    return {
      ok: true,
      key: WALLPAPER_STATS_LOG_KEY,
      bytes: json.length,
      message: `Logged wallpaper stats to ${WALLPAPER_STATS_LOG_KEY}.`
    };
  } catch (error) {
    console.error("[Abiogenesis save] Failed to append wallpaper stats log.", error);
    return { ok: false, error, message: "Failed to append wallpaper stats log." };
  }
}

export function ReadWallpaperStatsLog(): WallpaperStatsLogEntry[] {
  return readWallpaperStatsLog();
}

export function CreateSaveFile(sim: AbiogenesisSim, simName: string): AbiogenesisSaveFile {
  const worldState = sim.getSerializableSnapshot();
  const species = Object.values(worldState.species);
  const now = new Date().toISOString();
  return {
    saveVersion: SAVE_VERSION,
    simName,
    createdAt: now,
    savedAt: now,
    simTime: worldState.elapsedTicks,
    worldSeed: `${worldState.settings.environmentVariant}:browser-random`,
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
    summary: {
      cells: worldState.protocells.length,
      vents: worldState.vents.length,
      foodParticles: worldState.chemicalParticles.length,
      foodClouds: worldState.foodClouds.length,
      deposits: worldState.depositCells.length,
      lineages: species.length
    },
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

export function ParseSaveFile(json: string): AbiogenesisSaveFile {
  const parsed = JSON.parse(json) as Partial<AbiogenesisSaveFile> & { state?: AbiogenesisState };
  if (!parsed || typeof parsed !== "object") throw new Error("Save JSON did not contain an object.");
  if (parsed.saveVersion !== SAVE_VERSION) {
    throw new Error(`Unsupported Abiogenesis save version: ${String(parsed.saveVersion)}`);
  }
  const worldState = parsed.worldState ?? parsed.state;
  if (!worldState || typeof worldState !== "object") throw new Error("Save JSON did not contain worldState.");
  return {
    ...parsed,
    saveVersion: SAVE_VERSION,
    simName: parsed.simName ?? "Abiogenesis",
    createdAt: parsed.createdAt ?? new Date().toISOString(),
    savedAt: parsed.savedAt ?? new Date().toISOString(),
    simTime: Number.isFinite(parsed.simTime) ? parsed.simTime! : worldState.elapsedTicks ?? 0,
    worldSeed: parsed.worldSeed ?? "browser-random",
    camera: parsed.camera ?? { x: 0, y: 0, zoom: 1 },
    environment: parsed.environment ?? { variant: worldState.settings?.environmentVariant ?? "classic", parameters: worldState.settings },
    terrain: parsed.terrain ?? {
      backgroundIdentifier: worldState.settings?.backgroundImagePath ?? "",
      backgroundScale: worldState.settings?.backgroundImageScale ?? 1,
      variant: worldState.settings?.environmentVariant ?? "classic"
    },
    summary: parsed.summary ?? {
      cells: worldState.protocells?.length ?? 0,
      vents: worldState.vents?.length ?? 0,
      foodParticles: worldState.chemicalParticles?.length ?? 0,
      foodClouds: worldState.foodClouds?.length ?? 0,
      deposits: worldState.depositCells?.length ?? 0,
      lineages: worldState.species ? Object.keys(worldState.species).length : 0
    },
    lineageData: parsed.lineageData ?? [],
    worldState
  };
}

function nextAutosaveKey(): string {
  const raw = readStorage(AUTOSAVE_INDEX_KEY);
  const current = raw ? Number(raw) : 0;
  const next = Number.isFinite(current) ? (Math.floor(current) + 1) % AUTOSAVE_KEYS.length : 0;
  writeStorage(AUTOSAVE_INDEX_KEY, String(next));
  return AUTOSAVE_KEYS[next];
}

function readStorage(key: string): string | null {
  if (!storageAvailable()) return null;
  return window.localStorage.getItem(key);
}

function writeStorage(key: string, value: string): void {
  if (!storageAvailable()) throw new Error("localStorage is not available in this browser context.");
  window.localStorage.setItem(key, value);
}

function writeStorageAtomically(key: string, value: string): void {
  const tempKey = `${key}.tmp`;
  writeStorage(tempKey, value);
  writeStorage(key, value);
  removeStorage(tempKey);
}

function removeStorage(key: string): void {
  if (!storageAvailable()) throw new Error("localStorage is not available in this browser context.");
  window.localStorage.removeItem(key);
}

function readWallpaperStatsLog(): WallpaperStatsLogEntry[] {
  const raw = readStorage(WALLPAPER_STATS_LOG_KEY);
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isWallpaperStatsLogEntry);
  } catch (error) {
    console.warn("[Abiogenesis save] Wallpaper stats log is unreadable; starting a new log.", error);
    return [];
  }
}

function isWallpaperStatsLogEntry(value: unknown): value is WallpaperStatsLogEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<WallpaperStatsLogEntry>;
  return (
    typeof entry.savedAt === "string" &&
    Number.isFinite(entry.runtimeSeconds) &&
    Number.isFinite(entry.elapsedTicks) &&
    Number.isFinite(entry.population)
  );
}

function storageAvailable(): boolean {
  try {
    return typeof window !== "undefined" && Boolean(window.localStorage);
  } catch {
    return false;
  }
}
