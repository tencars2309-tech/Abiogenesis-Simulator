import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../src/abiogenesis/save.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
});
const testModule = { exports: {} };
new Function("require", "module", "exports", compiled.outputText)(
  (specifier) => specifier === "./sim" ? { AbiogenesisSim: class {} } : {},
  testModule,
  testModule.exports
);
const saves = testModule.exports;

class MemoryStorage {
  #values = new Map();
  limit = Number.POSITIVE_INFINITY;

  getItem(key) {
    return this.#values.get(key) ?? null;
  }

  setItem(key, value) {
    const next = new Map(this.#values);
    next.set(String(key), String(value));
    const size = [...next].reduce((total, [storedKey, storedValue]) => total + storedKey.length + storedValue.length, 0);
    if (size > this.limit) throw new DOMException("Storage quota exceeded.", "QuotaExceededError");
    this.#values = next;
  }

  removeItem(key) {
    this.#values.delete(key);
  }

  clear() {
    this.#values.clear();
  }

  get size() {
    return [...this.#values].reduce((total, [key, value]) => total + key.length + value.length, 0);
  }
}

const storage = new MemoryStorage();
globalThis.window = { localStorage: storage };

function state(marker) {
  return {
    marker,
    version: 1,
    elapsedTicks: 1,
    settings: { environmentVariant: "classic", backgroundImagePath: "", backgroundImageScale: 1 },
    stats: {},
    counters: {},
    vents: [],
    foodEmitters: [],
    bottomSeeps: [],
    flowField: { width: 1, height: 1, vx: [0], vy: [0] },
    chemicalHaze: { width: 1, height: 1, energy: [0] },
    chemicalParticles: [],
    foodClouds: [],
    depositCells: [],
    protocells: [],
    upgradeParticles: [],
    habitatZones: [],
    species: {},
    historyEvents: []
  };
}

function saveJson(marker, savedAt) {
  return JSON.stringify({ saveVersion: 1, simName: marker, createdAt: savedAt, savedAt, worldState: state(marker) });
}

function fakeSim(marker = "initial") {
  return {
    current: state(marker),
    getSerializableSnapshot() {
      return structuredClone(this.current);
    },
    RebuildSimulationFromState(next) {
      if (next.marker === "reject") {
        throw new Error("Rejected test snapshot.");
      }
      this.current = structuredClone(next);
    }
  };
}

function reset() {
  storage.limit = Number.POSITIVE_INFINITY;
  storage.clear();
}

reset();
storage.setItem(saves.LATEST_SAVE_KEY, "{broken");
storage.setItem("abiogenesis.autosave_1.json", saveJson("older", "2026-01-01T00:00:00.000Z"));
storage.setItem("abiogenesis.autosave_2.json", saveJson("newest", "2026-01-03T00:00:00.000Z"));
storage.setItem("abiogenesis.autosave_3.json", saveJson("middle", "2026-01-02T00:00:00.000Z"));
const fallbackSim = fakeSim();
const fallback = saves.LoadSimulation(fallbackSim);
assert.equal(fallback.ok, true);
assert.equal(fallback.key, "abiogenesis.autosave_2.json");
assert.equal(fallbackSim.current.marker, "newest");
assert.equal(storage.getItem(saves.LATEST_SAVE_KEY), "{broken", "corrupt latest must be preserved");
assert.equal(fallback.recovery.rejectedCandidates[0].key, saves.LATEST_SAVE_KEY);

reset();
storage.setItem(saves.LATEST_SAVE_KEY, saveJson("committed", "2026-01-01T00:00:00.000Z"));
storage.setItem(`${saves.LATEST_SAVE_KEY}.tmp`, saveJson("staged", "2026-01-02T00:00:00.000Z"));
const stagedSim = fakeSim();
const staged = saves.LoadSimulation(stagedSim);
assert.equal(staged.ok, true);
assert.equal(staged.recovery.recoveredFromTemporary, true);
assert.equal(stagedSim.current.marker, "staged");
assert.equal(storage.getItem(`${saves.LATEST_SAVE_KEY}.tmp`), null);
assert.equal(JSON.parse(storage.getItem(saves.LATEST_SAVE_KEY)).worldState.marker, "staged");

reset();
storage.setItem(saves.LATEST_SAVE_KEY, "{broken");
storage.setItem(`${saves.LATEST_SAVE_KEY}.tmp`, saveJson("rescued", "2026-01-02T00:00:00.000Z"));
const rescuedSim = fakeSim();
const rescued = saves.LoadSimulation(rescuedSim);
assert.equal(rescued.ok, true);
assert.equal(rescuedSim.current.marker, "rescued");
assert.equal(storage.getItem(saves.LATEST_SAVE_KEY), "{broken");
assert.notEqual(storage.getItem(`${saves.LATEST_SAVE_KEY}.tmp`), null);

reset();
storage.setItem(saves.LATEST_SAVE_KEY, saveJson("reject", "2026-01-03T00:00:00.000Z"));
storage.setItem("abiogenesis.autosave_1.json", saveJson("fallback", "2026-01-02T00:00:00.000Z"));
const rollbackSim = fakeSim("before");
const originalConsoleError = console.error;
let rollback;
try {
  console.error = () => undefined;
  rollback = saves.LoadSimulation(rollbackSim);
} finally {
  console.error = originalConsoleError;
}
assert.equal(rollback.ok, true);
assert.equal(rollbackSim.current.marker, "fallback");
assert.deepEqual(rollback.recovery.attemptedKeys, [saves.LATEST_SAVE_KEY, "abiogenesis.autosave_1.json"]);

reset();
storage.setItem(saves.LATEST_SAVE_KEY, saveJson("reject", "2026-01-03T00:00:00.000Z"));
storage.setItem(`${saves.LATEST_SAVE_KEY}.tmp`, saveJson("staged-fallback", "2026-01-02T00:00:00.000Z"));
const stagedFallbackSim = fakeSim("before");
let stagedFallback;
try {
  console.error = () => undefined;
  stagedFallback = saves.LoadSimulation(stagedFallbackSim);
} finally {
  console.error = originalConsoleError;
}
assert.equal(stagedFallback.ok, true);
assert.equal(stagedFallbackSim.current.marker, "staged-fallback");
assert.deepEqual(stagedFallback.recovery.attemptedKeys, [saves.LATEST_SAVE_KEY, `${saves.LATEST_SAVE_KEY}.tmp`]);
assert.notEqual(storage.getItem(`${saves.LATEST_SAVE_KEY}.tmp`), null, "distinct staged fallback must be preserved");

reset();
storage.setItem("abiogenesis.autosave_1.json", saveJson("only-autosave", "2026-01-01T00:00:00.000Z"));
assert.equal(saves.HasSave(), true);

reset();
const oldLatestJson = saveJson("old-latest", "2026-01-04T00:00:00.000Z");
const oldestAutosaveJson = saveJson("oldest", "2026-01-01T00:00:00.000Z");
storage.setItem(saves.LATEST_SAVE_KEY, oldLatestJson);
storage.setItem("abiogenesis.autosave_1.json", oldestAutosaveJson);
storage.setItem("abiogenesis.autosave_2.json", saveJson("middle", "2026-01-02T00:00:00.000Z"));
storage.setItem("abiogenesis.autosave_3.json", saveJson("newest-auto", "2026-01-03T00:00:00.000Z"));
const quotaSim = fakeSim("new-latest");
const quotaJson = saves.CreateSaveJson(quotaSim);
const quotaTempKey = `${saves.LATEST_SAVE_KEY}.tmp`;
const sizeAfterEviction = storage.size - "abiogenesis.autosave_1.json".length - oldestAutosaveJson.length;
const sizeWithStaging = sizeAfterEviction + quotaTempKey.length + quotaJson.length;
const sizeWithStagingAndLatest = sizeWithStaging - oldLatestJson.length + quotaJson.length;
storage.limit = Math.max(sizeWithStaging, sizeWithStagingAndLatest);
const quotaSave = saves.SaveSimulation(quotaSim);
assert.equal(quotaSave.ok, true);
assert.equal(quotaSave.evictedKeys.includes("abiogenesis.autosave_1.json"), true);
assert.equal(storage.getItem("abiogenesis.autosave_1.json"), null);
assert.notEqual(storage.getItem(saves.LATEST_SAVE_KEY), null, "latest must survive quota recovery");

reset();
const rotatingSim = fakeSim("rotating-quota");
const rotatingJson = saves.CreateSaveJson(rotatingSim);
storage.setItem(saves.LATEST_SAVE_KEY, rotatingJson);
storage.setItem("abiogenesis.autosave_1.json", rotatingJson);
storage.setItem("abiogenesis.autosave_2.json", rotatingJson);
storage.setItem("abiogenesis.autosave_3.json", rotatingJson);
storage.setItem("abiogenesis.autosave_index", "0");
storage.limit = storage.size + 100;
const rotatingSave = saves.Autosave(rotatingSim);
assert.equal(rotatingSave.ok, true);
assert.equal(rotatingSave.key, "abiogenesis.autosave_2.json");
assert.notEqual(storage.getItem("abiogenesis.autosave_2.json"), null, "the destination ring slot must not be evicted");
assert.notEqual(storage.getItem(saves.LATEST_SAVE_KEY), null, "quota rotation must preserve latest");

reset();
const externalJson = saveJson("pc-external", "2026-01-06T00:00:00.000Z");
const storedExternal = saves.StoreBrowserSaveJson(externalJson, "test PC snapshot");
assert.equal(storedExternal.ok, true);
assert.equal(storedExternal.savedAt, "2026-01-06T00:00:00.000Z");
assert.equal(storage.getItem(saves.LATEST_SAVE_KEY), externalJson, "external JSON must be stored verbatim");

reset();
const stagedKey = `${saves.LATEST_SAVE_KEY}.tmp`;
storage.setItem(stagedKey, saveJson("read-only", "2026-01-05T00:00:00.000Z"));
const newest = saves.ReadNewestBrowserSave();
assert.equal(newest.source, "temporary");
assert.equal(newest.savedAtMs, Date.parse("2026-01-05T00:00:00.000Z"));
assert.notEqual(storage.getItem(stagedKey), null, "read-only inspection must not clean staging data");

const legacy = saves.ParseSaveFile(JSON.stringify({ saveVersion: 1, state: state("legacy") }));
assert.equal(legacy.worldState.marker, "legacy");

console.log("save recovery tests passed");
