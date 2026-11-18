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
  savedAt?: string;
  error?: unknown;
  message: string;
  evictedKeys?: string[];
  warnings?: string[];
  recovery?: SaveRecoveryMetadata;
};

export type SaveRecoveryMetadata = {
  selectedKey?: string;
  selectedSavedAt?: string;
  usedFallback: boolean;
  recoveredFromTemporary: boolean;
  inspectedKeys: string[];
  attemptedKeys: string[];
  rejectedCandidates: Array<{ key: string; reason: string }>;
  cleanedTemporaryKeys: string[];
  retainedTemporaryKeys: string[];
};

export type BrowserSaveSnapshot = {
  key: string;
  destinationKey: string;
  source: "latest" | "autosave" | "temporary";
  savedAt?: string;
  savedAtMs?: number;
  bytes: number;
  json: string;
};

type RecoveryCandidate = {
  key: string;
  destinationKey: string;
  json: string;
  save: AbiogenesisSaveFile;
  savedAt?: string;
  savedAtMs: number | null;
  isTemporary: boolean;
  priority: number;
};

type RecoveryScan = {
  candidates: RecoveryCandidate[];
  inspectedKeys: string[];
  rejectedCandidates: Array<{ key: string; reason: string }>;
  cleanedTemporaryKeys: string[];
  retainedTemporaryKeys: string[];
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
  try {
    return recoveryStorageKeys().some((key) => readStorage(key) !== null);
  } catch {
    return false;
  }
}

/**
 * Returns the newest parseable browser snapshot without loading it or changing
 * localStorage. Callers can compare savedAtMs with an external save source.
 */
export function ReadNewestBrowserSave(): BrowserSaveSnapshot | null {
  try {
    const candidate = orderRecoveryCandidates(scanRecoveryCandidates(false).candidates)[0];
    if (!candidate) return null;
    return {
      key: candidate.key,
      destinationKey: candidate.destinationKey,
      source: candidate.isTemporary
        ? "temporary"
        : candidate.destinationKey === LATEST_SAVE_KEY
          ? "latest"
          : "autosave",
      savedAt: candidate.savedAt,
      savedAtMs: candidate.savedAtMs ?? undefined,
      bytes: candidate.json.length,
      json: candidate.json
    };
  } catch (error) {
    console.warn("[Abiogenesis save] Could not inspect browser snapshots.", error);
    return null;
  }
}

export function SaveSimulation(sim: AbiogenesisSim, simName = "Abiogenesis"): SaveResult {
  const evictedKeys: string[] = [];
  try {
    const json = CreateSaveJson(sim, simName);
    writeStorageWithQuotaRecovery(LATEST_SAVE_KEY, json, evictedKeys);
    return {
      ok: true,
      key: LATEST_SAVE_KEY,
      bytes: json.length,
      savedAt: readSaveTimestamp(json).savedAt,
      evictedKeys: evictedKeys.length ? evictedKeys : undefined,
      message: appendEvictionMessage(`Saved simulation snapshot to ${LATEST_SAVE_KEY}.`, evictedKeys)
    };
  } catch (error) {
    console.error("[Abiogenesis save] Failed to save simulation.", error);
    return {
      ok: false,
      error,
      evictedKeys: evictedKeys.length ? evictedKeys : undefined,
      message: appendEvictionMessage("Failed to save simulation snapshot.", evictedKeys)
    };
  }
}

/** Stores an existing version-1 snapshot verbatim so its original savedAt is retained. */
export function StoreBrowserSaveJson(json: string, source = "external snapshot"): SaveResult {
  const evictedKeys: string[] = [];
  try {
    const save = ParseSaveFile(json);
    writeStorageWithQuotaRecovery(LATEST_SAVE_KEY, json, evictedKeys);
    return {
      ok: true,
      key: LATEST_SAVE_KEY,
      bytes: json.length,
      savedAt: comparableTimestamp(save.savedAt)?.savedAt,
      evictedKeys: evictedKeys.length ? evictedKeys : undefined,
      message: appendEvictionMessage(`Stored ${source} verbatim as ${LATEST_SAVE_KEY}.`, evictedKeys)
    };
  } catch (error) {
    console.error(`[Abiogenesis save] Failed to store ${source}.`, error);
    return {
      ok: false,
      error,
      evictedKeys: evictedKeys.length ? evictedKeys : undefined,
      message: appendEvictionMessage(`Failed to store ${source} as the latest browser snapshot.`, evictedKeys)
    };
  }
}

export function LoadSimulation(sim: AbiogenesisSim): SaveResult {
  try {
    const scan = scanRecoveryCandidates();
    if (scan.inspectedKeys.length === 0) {
      return { ok: false, message: "No Abiogenesis save found; starting a fresh simulation." };
    }

    if (scan.candidates.length === 0) {
      const recovery = createRecoveryMetadata(scan, [], undefined);
      const error = new Error("No stored Abiogenesis snapshot passed version and structure validation.");
      return {
        ok: false,
        error,
        recovery,
        message: `${scan.inspectedKeys.length} stored snapshot${scan.inspectedKeys.length === 1 ? " was" : "s were"} found, but none could be read. The stored data was preserved.`
      };
    }

    const orderedCandidates = orderRecoveryCandidates(scan.candidates);
    const attemptedKeys: string[] = [];
    let lastError: unknown;

    for (const candidate of orderedCandidates) {
      attemptedKeys.push(candidate.key);
      const result = LoadSimulationFromJson(sim, candidate.json, candidate.key);
      if (!result.ok) {
        lastError = result.error;
        scan.rejectedCandidates.push({
          key: candidate.key,
          reason: `Snapshot parsed but could not rebuild the simulation: ${errorMessage(result.error)}`
        });
        continue;
      }

      const warnings: string[] = [];
      if (candidate.isTemporary) finalizeRecoveredTemporaryCandidate(candidate, scan, warnings);
      const recovery = createRecoveryMetadata(scan, attemptedKeys, candidate);
      const skippedCount = recovery.rejectedCandidates.length;
      const fallbackDescription = candidate.isTemporary
        ? "interrupted-write staging snapshot"
        : candidate.destinationKey === LATEST_SAVE_KEY
          ? "latest browser snapshot"
          : "rolling autosave";
      const timestampDescription = candidate.savedAt ? ` saved ${candidate.savedAt}` : "";
      const preservationDescription = skippedCount
        ? ` ${skippedCount} unreadable or incompatible candidate${skippedCount === 1 ? " was" : "s were"} preserved.`
        : "";

      return {
        ...result,
        key: candidate.key,
        savedAt: candidate.savedAt ?? result.savedAt,
        warnings: warnings.length ? warnings : undefined,
        recovery,
        message: `Loaded the ${fallbackDescription} from ${candidate.key}${timestampDescription}.${preservationDescription}${warnings.length ? ` ${warnings.join(" ")}` : ""}`
      };
    }

    const recovery = createRecoveryMetadata(scan, attemptedKeys, undefined);
    return {
      ok: false,
      error: lastError,
      recovery,
      message: `Found ${scan.inspectedKeys.length} stored snapshot candidate${scan.inspectedKeys.length === 1 ? "" : "s"}, but none could rebuild the simulation. The stored data was preserved.`
    };
  } catch (error) {
    console.error("[Abiogenesis save] Failed to load simulation. Starting fresh.", error);
    return { ok: false, error, message: "Save could not be loaded; starting a fresh simulation." };
  }
}

export function Autosave(sim: AbiogenesisSim, simName = "Abiogenesis"): SaveResult {
  const evictedKeys: string[] = [];
  const warnings: string[] = [];
  try {
    const json = CreateSaveJson(sim, simName);
    const nextAutosave = getNextAutosaveSlot();
    writeStorageWithQuotaRecovery(LATEST_SAVE_KEY, json, evictedKeys);
    writeStorageWithQuotaRecovery(nextAutosave.key, json, evictedKeys);
    try {
      writeStorage(AUTOSAVE_INDEX_KEY, String(nextAutosave.index));
    } catch (error) {
      warnings.push(`The snapshot was saved, but the rotation cursor could not be updated: ${errorMessage(error)}`);
    }
    return {
      ok: true,
      key: nextAutosave.key,
      bytes: json.length,
      savedAt: readSaveTimestamp(json).savedAt,
      evictedKeys: evictedKeys.length ? evictedKeys : undefined,
      warnings: warnings.length ? warnings : undefined,
      message: `${appendEvictionMessage(`Autosaved simulation snapshot to ${nextAutosave.key}.`, evictedKeys)}${warnings.length ? ` ${warnings.join(" ")}` : ""}`
    };
  } catch (error) {
    console.error("[Abiogenesis save] Autosave failed.", error);
    return {
      ok: false,
      error,
      evictedKeys: evictedKeys.length ? evictedKeys : undefined,
      warnings: warnings.length ? warnings : undefined,
      message: appendEvictionMessage("Autosave failed.", evictedKeys)
    };
  }
}

export function ClearCurrentSimulation(sim: AbiogenesisSim): void {
  sim.ClearCurrentSimulation();
}

export function ClearSavedSimulation(): SaveResult {
  try {
    for (const key of recoveryStorageKeys()) removeStorage(key);
    removeStorage(AUTOSAVE_INDEX_KEY);
    removeStorage(`${AUTOSAVE_INDEX_KEY}.tmp`);
    removeStorage(WALLPAPER_STATS_LOG_KEY);
    removeStorage(`${WALLPAPER_STATS_LOG_KEY}.tmp`);
    return {
      ok: true,
      key: LATEST_SAVE_KEY,
      message: "Cleared saved Abiogenesis snapshots and interrupted-write staging data."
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
    // RebuildSimulationFromState validates and stages on an isolated simulator,
    // so a rejection leaves both serializable and transient runtime state intact.
    RebuildSimulationFromState(sim, save.worldState);
    return {
      ok: true,
      key: source,
      bytes: json.length,
      savedAt: comparableTimestamp(save.savedAt)?.savedAt,
      message: `Loaded simulation snapshot from ${source}.`
    };
  } catch (error) {
    console.error("[Abiogenesis save] Failed to load simulation JSON.", error);
    return { ok: false, error, message: "Save JSON could not be loaded; the current simulation was restored." };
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
  const now = new Date().toISOString();
  const createdAt = typeof parsed.createdAt === "string" ? parsed.createdAt : now;
  const savedAt = typeof parsed.savedAt === "string" ? parsed.savedAt : createdAt;
  return {
    ...parsed,
    saveVersion: SAVE_VERSION,
    simName: typeof parsed.simName === "string" ? parsed.simName : "Abiogenesis",
    createdAt,
    savedAt,
    simTime: Number.isFinite(parsed.simTime) ? parsed.simTime! : worldState.elapsedTicks ?? 0,
    worldSeed: typeof parsed.worldSeed === "string" ? parsed.worldSeed : "browser-random",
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

function recoveryStorageKeys(): string[] {
  return [LATEST_SAVE_KEY, ...AUTOSAVE_KEYS].flatMap((key) => [key, `${key}.tmp`]);
}

function scanRecoveryCandidates(cleanTemporary = true): RecoveryScan {
  const scan: RecoveryScan = {
    candidates: [],
    inspectedKeys: [],
    rejectedCandidates: [],
    cleanedTemporaryKeys: [],
    retainedTemporaryKeys: []
  };
  const destinationKeys = [LATEST_SAVE_KEY, ...autosaveKeysNewestFirst()];

  for (const [destinationIndex, destinationKey] of destinationKeys.entries()) {
    const committedRaw = readStorage(destinationKey);
    const temporaryKey = `${destinationKey}.tmp`;
    const temporaryRaw = readStorage(temporaryKey);
    const committed = parseRecoveryCandidate(committedRaw, destinationKey, destinationKey, false, destinationIndex * 2, scan);
    let temporary = parseRecoveryCandidate(temporaryRaw, temporaryKey, destinationKey, true, destinationIndex * 2 + 1, scan);

    if (committedRaw !== null) scan.inspectedKeys.push(destinationKey);
    if (temporaryRaw !== null) scan.inspectedKeys.push(temporaryKey);

    // Timestamp order alone does not prove the committed snapshot can rebuild.
    // Only discard staging data when it is an exact duplicate of a retained copy.
    const redundantTemporary = Boolean(committed && temporary && committed.json === temporary.json);

    if (temporaryRaw !== null && redundantTemporary && cleanTemporary) {
      try {
        removeStorage(temporaryKey);
        scan.cleanedTemporaryKeys.push(temporaryKey);
        temporary = null;
      } catch (error) {
        console.warn(`[Abiogenesis save] Could not clean redundant staging key ${temporaryKey}.`, error);
        scan.retainedTemporaryKeys.push(temporaryKey);
      }
    } else if (temporaryRaw !== null) {
      scan.retainedTemporaryKeys.push(temporaryKey);
    }

    if (committed) scan.candidates.push(committed);
    if (temporary) scan.candidates.push(temporary);
  }

  return scan;
}

function parseRecoveryCandidate(
  json: string | null,
  key: string,
  destinationKey: string,
  isTemporary: boolean,
  priority: number,
  scan: RecoveryScan
): RecoveryCandidate | null {
  if (json === null) return null;
  try {
    const save = ParseSaveFile(json);
    const timestamp = readSaveTimestamp(json);
    return {
      key,
      destinationKey,
      json,
      save,
      savedAt: timestamp.savedAt,
      savedAtMs: timestamp.savedAtMs,
      isTemporary,
      priority
    };
  } catch (error) {
    scan.rejectedCandidates.push({ key, reason: errorMessage(error) });
    return null;
  }
}

function orderRecoveryCandidates(candidates: RecoveryCandidate[]): RecoveryCandidate[] {
  const byPriority = [...candidates].sort((left, right) => left.priority - right.priority);
  const dated = byPriority
    .filter((candidate) => candidate.savedAtMs !== null)
    .sort((left, right) => right.savedAtMs! - left.savedAtMs! || left.priority - right.priority);
  const undated = byPriority.filter((candidate) => candidate.savedAtMs === null);

  const latestCandidates = byPriority.filter((candidate) => candidate.destinationKey === LATEST_SAVE_KEY);
  const latestHasComparableTimestamp = latestCandidates.some((candidate) => candidate.savedAtMs !== null);
  if (latestCandidates.length > 0 && !latestHasComparableTimestamp) {
    const preferredLatest = latestCandidates[0];
    return [preferredLatest, ...dated, ...undated.filter((candidate) => candidate !== preferredLatest)];
  }

  return [...dated, ...undated];
}

function createRecoveryMetadata(
  scan: RecoveryScan,
  attemptedKeys: string[],
  selected: RecoveryCandidate | undefined
): SaveRecoveryMetadata {
  return {
    selectedKey: selected?.key,
    selectedSavedAt: selected?.savedAt,
    usedFallback: Boolean(selected && (selected.destinationKey !== LATEST_SAVE_KEY || selected.isTemporary)),
    recoveredFromTemporary: Boolean(selected?.isTemporary),
    inspectedKeys: [...scan.inspectedKeys],
    attemptedKeys: [...attemptedKeys],
    rejectedCandidates: scan.rejectedCandidates.map((candidate) => ({ ...candidate })),
    cleanedTemporaryKeys: [...scan.cleanedTemporaryKeys],
    retainedTemporaryKeys: [...scan.retainedTemporaryKeys]
  };
}

function finalizeRecoveredTemporaryCandidate(
  candidate: RecoveryCandidate,
  scan: RecoveryScan,
  warnings: string[]
): void {
  try {
    const destinationRaw = readStorage(candidate.destinationKey);
    if (destinationRaw !== null && destinationRaw !== candidate.json) {
      try {
        ParseSaveFile(destinationRaw);
      } catch {
        warnings.push(`The invalid committed snapshot at ${candidate.destinationKey} was preserved; recovered staging data remains at ${candidate.key}.`);
        return;
      }
      const destinationTimestamp = readSaveTimestamp(destinationRaw).savedAtMs;
      if (
        candidate.savedAtMs === null ||
        destinationTimestamp === null ||
        destinationTimestamp >= candidate.savedAtMs
      ) {
        warnings.push(`The committed snapshot at ${candidate.destinationKey} could not be safely ordered against recovered staging data, so both were preserved.`);
        return;
      }
    }

    writeStorage(candidate.destinationKey, candidate.json);
    if (readStorage(candidate.destinationKey) !== candidate.json) {
      throw new Error("The promoted snapshot did not verify after writing.");
    }
    removeStorage(candidate.key);
    addUnique(scan.cleanedTemporaryKeys, candidate.key);
    removeValue(scan.retainedTemporaryKeys, candidate.key);
  } catch (error) {
    warnings.push(`Recovered ${candidate.key}, but could not promote or clean it: ${errorMessage(error)}`);
  }
}

function getNextAutosaveSlot(): { key: (typeof AUTOSAVE_KEYS)[number]; index: number } {
  const current = readAutosaveIndex();
  const index = current === null ? 0 : (current + 1) % AUTOSAVE_KEYS.length;
  return { key: AUTOSAVE_KEYS[index], index };
}

function autosaveKeysNewestFirst(): Array<(typeof AUTOSAVE_KEYS)[number]> {
  const current = readAutosaveIndex();
  if (current === null) return [...AUTOSAVE_KEYS];
  return Array.from(
    { length: AUTOSAVE_KEYS.length },
    (_, offset) => AUTOSAVE_KEYS[(current - offset + AUTOSAVE_KEYS.length) % AUTOSAVE_KEYS.length]
  );
}

function readAutosaveIndex(): number | null {
  const raw = readStorage(AUTOSAVE_INDEX_KEY);
  if (raw === null || raw.trim() === "") return null;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0 || value >= AUTOSAVE_KEYS.length) return null;
  return value;
}

function writeStorageWithQuotaRecovery(key: string, value: string, evictedKeys: string[]): void {
  while (true) {
    try {
      writeStorageAtomically(key, value);
      return;
    } catch (error) {
      if (!isQuotaExceededError(error)) throw error;
    }

    if (evictOldestRotatingAutosave(evictedKeys, key)) continue;

    // If every other recovery slot is unavailable, replacing an existing ring
    // slot in place still preserves the independently committed latest save.
    if (AUTOSAVE_KEYS.includes(key as (typeof AUTOSAVE_KEYS)[number]) && readStorage(key) !== null) {
      const temporaryKey = `${key}.tmp`;
      if (readStorage(temporaryKey) === value) removeStorage(temporaryKey);
      writeStorage(key, value);
      return;
    }

    throw new Error("Browser storage quota was exceeded, and no valid rotating autosave could be safely evicted.");
  }
}

function evictOldestRotatingAutosave(evictedKeys: string[], protectedKey: string): string | null {
  const ageFallback = autosaveKeysNewestFirst();
  const candidates: Array<{
    key: (typeof AUTOSAVE_KEYS)[number];
    json: string;
    savedAtMs: number | null;
    fallbackAge: number;
  }> = [];

  for (const key of AUTOSAVE_KEYS) {
    if (key === protectedKey || evictedKeys.includes(key)) continue;
    const json = readStorage(key);
    if (json === null) continue;
    try {
      ParseSaveFile(json);
    } catch {
      // Corrupt or incompatible user data is retained for explicit recovery.
      continue;
    }
    candidates.push({
      key,
      json,
      savedAtMs: readSaveTimestamp(json).savedAtMs,
      fallbackAge: ageFallback.indexOf(key)
    });
  }

  candidates.sort((left, right) => {
    if (left.savedAtMs !== null && right.savedAtMs !== null) return left.savedAtMs - right.savedAtMs;
    if (left.savedAtMs === null && right.savedAtMs !== null) return -1;
    if (left.savedAtMs !== null && right.savedAtMs === null) return 1;
    return right.fallbackAge - left.fallbackAge;
  });

  const oldest = candidates[0];
  if (!oldest) return null;

  removeStorage(oldest.key);
  evictedKeys.push(oldest.key);
  const temporaryKey = `${oldest.key}.tmp`;
  if (readStorage(temporaryKey) === oldest.json) {
    removeStorage(temporaryKey);
    evictedKeys.push(temporaryKey);
  }
  return oldest.key;
}

function readSaveTimestamp(json: string): { savedAt?: string; savedAtMs: number | null } {
  try {
    const parsed = JSON.parse(json) as { savedAt?: unknown; createdAt?: unknown };
    return comparableTimestamp(parsed.savedAt) ?? comparableTimestamp(parsed.createdAt) ?? { savedAtMs: null };
  } catch {
    return { savedAtMs: null };
  }
}

function comparableTimestamp(value: unknown): { savedAt: string; savedAtMs: number } | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const savedAtMs = Date.parse(value);
  return Number.isFinite(savedAtMs) ? { savedAt: value, savedAtMs } : null;
}

function appendEvictionMessage(message: string, evictedKeys: string[]): string {
  return evictedKeys.length
    ? `${message} Storage quota recovery evicted the oldest rotating storage key${evictedKeys.length === 1 ? "" : "s"}: ${evictedKeys.join(", ")}.`
    : message;
}

function isQuotaExceededError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { name?: unknown; code?: unknown };
  return (
    candidate.name === "QuotaExceededError" ||
    candidate.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    candidate.code === 22 ||
    candidate.code === 1014
  );
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

function addUnique(values: string[], value: string): void {
  if (!values.includes(value)) values.push(value);
}

function removeValue(values: string[], value: string): void {
  const index = values.indexOf(value);
  if (index >= 0) values.splice(index, 1);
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
  try {
    removeStorage(tempKey);
  } catch (error) {
    console.warn(`[Abiogenesis save] Snapshot committed, but staging key ${tempKey} could not be cleaned.`, error);
  }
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
