// Packed render snapshot codec (WP-11).
//
// The sim worker encodes its render state into ONE ArrayBuffer of
// structure-of-arrays sections and transfers it (no copy) to the main thread.
// The main thread reads the sections as typed-array views (`SnapshotView`), or
// rebuilds the object-shaped `AbiogenesisRenderSnapshot` the old Canvas2D
// renderer draws (`LegacySnapshotDecoder` / `decodeToLegacySnapshot`).
//
// Layout
// - `EncodedSnapshot` is a small plain header (tick, counts, section table,
//   rarely-changing meta) plus `buffer`. Every section is a named 1-D typed
//   array: `count * components` elements of one numeric type, starting at an
//   8-byte-aligned `byteOffset`. Entity i's component c is at `i * components + c`.
// - Core section names and contents are listed in CORE_SECTION_DOCS below. All
//   per-cell sections share one order (the sim's `protocells` order), likewise
//   for food, clouds, vents, emitters, seeps and upgrades.
// - Strings never go in the buffer. Per-cell species are indexes into the
//   header's `speciesIds`. Emitter/seep ids, habitat zones and settings travel in
//   `meta`, which is only present when it changed (decoders keep the last one;
//   call `LegacySnapshotDecoder.ingest` for every snapshot received).
// - Version: `version` is bumped when a core section changes meaning. Adding a
//   section does not need a bump; readers look sections up by name.
//
// Extension mechanism
// Later jobs add their own sections without touching this file's core layout:
// call `registerSnapshotExtension({ name: "env", layout, write })` from a module
// imported by src/runtime/snapshotExtensions.ts (one import line per job). The
// extension's sections are stored as "<name>.<section>" (e.g. "env.T",
// "bio.guild"); per-cell extension sections must use the core cell order
// (`ctx.cells`). Optional small JSON goes in `snapshot.ext[name]`. Readers use
// `view.find("env.T")`, which returns null when the extension is absent.
import type {
  AbiogenesisRenderSnapshot,
  AbiogenesisSettings,
  AbiogenesisStats,
  BottomSeepEmitter,
  BottomSeepKind,
  CarnivorousTrait,
  CellWallTrait,
  ChemicalParticle,
  DepositCell,
  Flagellum,
  FoodCloud,
  FoodCloudKind,
  FoodEmitter,
  FoodEmitterKind,
  FoodKind,
  HabitatZone,
  LyticBreachTrait,
  MovementTrait,
  Protocell,
  ProtocellMorphology,
  UpgradeParticle,
  UpgradeType,
  Vent
} from "../abiogenesis/state";

export const SNAPSHOT_CODEC_ID = "abiogenesis.snapshot";
export const SNAPSHOT_CODEC_VERSION = 2;
export const SNAPSHOT_MEMBRANE_POINTS = 16;
export const SNAPSHOT_MAX_FLAGELLA = 6;

/** Bits of the per-cell `cell.flags` (u16) section. */
export const CELL_FLAG = {
  movement: 1 << 0,
  rhythmic: 1 << 1,
  carnivore: 1 << 2,
  wall: 1 << 3,
  breach: 1 << 4,
  parasite: 1 << 5,
  parasiteResistant: 1 << 6
} as const;

/** Component order of the per-cell `cell.levels` (u8 x 5) section. */
export const CELL_LEVEL = { carnivore: 0, wall: 1, breach: 2, parasite: 3, parasiteResistance: 4 } as const;
const CELL_LEVEL_COUNT = 5;

/** Component order of `vent.data` (f64 x 12): every `Vent` field. */
export const VENT_FIELDS = [
  "id",
  "x",
  "y",
  "radius",
  "activity",
  "targetActivity",
  "pulseTimer",
  "pulseStrength",
  "phase",
  "direction",
  "spread",
  "jet",
  // WP-32 forcing drift; NaN in the buffer means "absent".
  "drift"
] as const satisfies readonly (keyof Vent)[];

/** Component order of `emitter.data` (f32 x 10). */
export const EMITTER_FIELDS = [
  "x",
  "y",
  "output",
  "flowStrength",
  "direction",
  "spread",
  "denseFraction",
  "floatyFraction",
  "activity",
  "pulseCoupling"
] as const satisfies readonly (keyof FoodEmitter)[];

/** Component order of `seep.data` (f32 x 12). x2/y2 are NaN when absent. */
export const SEEP_FIELDS = [
  "x",
  "y",
  "x2",
  "y2",
  "output",
  "spread",
  "flowStrength",
  "denseFraction",
  "floatyFraction",
  "hazeFraction",
  "activity",
  "pulsePhase"
] as const satisfies readonly (keyof BottomSeepEmitter)[];

// Enum tables: a kind is stored as its index (u8); unknown values become 255.
export const FOOD_KINDS: readonly FoodKind[] = ["floaty", "dense"];
export const FOOD_CLOUD_KINDS: readonly FoodCloudKind[] = ["plumeCloud", "sedimentCloud", "mixedCloud", "bloomCloud"];
export const FOOD_EMITTER_KINDS: readonly FoodEmitterKind[] = ["mainVent", "sidePore", "baseCrack", "diffuseSeep", "microStack"];
export const BOTTOM_SEEP_KINDS: readonly BottomSeepKind[] = ["crackSeep", "diffuseSeepBand", "microSeep"];
export const UPGRADE_TYPES: readonly UpgradeType[] = ["movement", "rhythmicBeating", "carnivorous", "cellWall", "lyticBreach", "parasitism"];
// Same colours as upgradeColor() in sim.ts (the colour is derived from the type).
const UPGRADE_COLORS: Record<UpgradeType, string> = {
  movement: "#ffb45f",
  rhythmicBeating: "#63d8ff",
  carnivorous: "#ff4f87",
  cellWall: "#b8f6ff",
  lyticBreach: "#d58cff",
  parasitism: "#66ff91"
};

/** Human-readable reference for the core sections (also used by tests). */
export const CORE_SECTION_DOCS: Readonly<Record<string, string>> = {
  "cell.id": "u32 protocell id (stable across snapshots; key for interpolation)",
  "cell.x": "f32 world px",
  "cell.y": "f32 world px",
  "cell.vx": "f32 px/tick",
  "cell.vy": "f32 px/tick",
  "cell.size": "f32 current radius px",
  "cell.baseSize": "f32",
  "cell.orientation": "f32 radians",
  "cell.angularVelocity": "f32 radians/tick",
  "cell.energy": "f32",
  "cell.maxEnergy": "f32 (energy fraction = energy / maxEnergy)",
  "cell.buoyancy": "f32 0..1",
  "cell.roughness": "f32 morphology.roughness",
  "cell.impulseFlash": "f32 0..1 flagellar impulse flash (0 without movement)",
  "cell.moveInterval": "f32 ticks between impulses (0 without movement)",
  "cell.flags": "u16 CELL_FLAG bits",
  "cell.levels": "u8 x5 CELL_LEVEL: carnivore, wall, breach, parasite, parasiteResistance",
  "cell.lineage": "u32 lineageId",
  "cell.generation": "u32",
  "cell.species": "u16 index into header speciesIds",
  "cell.color": "u8 x3 colorGenome r, g, b",
  "cell.membrane": "f32 x16 membrane radius multipliers (body-relative, start at orientation)",
  "cell.flagellaCount": "u8 0..6",
  "cell.activeFlagellum": "i8 index of the flagellum firing in a rhythmic pattern pulse, -1 = all",
  "cell.flagellaAngle": "f32 x6 body-relative attachment angles",
  "cell.flagellaForce": "f32 x6",
  "food.id": "u32",
  "food.x": "f32",
  "food.y": "f32",
  "food.size": "f32",
  "food.energy": "f32",
  "food.buoyancy": "f32",
  "food.kind": "u8 FOOD_KINDS index",
  "food.settled": "u8 0/1",
  "cloud.id": "u32",
  "cloud.x": "f32",
  "cloud.y": "f32",
  "cloud.vx": "f32",
  "cloud.vy": "f32",
  "cloud.radius": "f32",
  "cloud.energy": "f32",
  "cloud.density": "f32",
  "cloud.age": "f32",
  "cloud.kind": "u8 FOOD_CLOUD_KINDS index",
  "deposit.amount": "f32 per floor column (counts.deposits columns across the world width)",
  "vent.data": "f64 x13 VENT_FIELDS",
  "emitter.data": "f32 x10 EMITTER_FIELDS",
  "emitter.kind": "u8 FOOD_EMITTER_KINDS index",
  "seep.data": "f32 x12 SEEP_FIELDS",
  "seep.kind": "u8 BOTTOM_SEEP_KINDS index",
  "upgrade.id": "u32",
  "upgrade.x": "f32",
  "upgrade.y": "f32",
  "upgrade.vx": "f32",
  "upgrade.vy": "f32",
  "upgrade.radius": "f32",
  "upgrade.type": "u8 UPGRADE_TYPES index",
  "upgrade.claimed": "u8 0/1",
  "flow.vx": "f32 flowWidth*flowHeight, row-major (index = y * flowWidth + x)",
  "flow.vy": "f32 flowWidth*flowHeight, row-major",
  "haze.energy": "f32 hazeWidth*hazeHeight, row-major"
};

// ---------------------------------------------------------------- sections

export type SectionType = "f32" | "f64" | "u8" | "i8" | "u16" | "u32" | "i32";

type TypedArrayMap = {
  f32: Float32Array;
  f64: Float64Array;
  u8: Uint8Array;
  i8: Int8Array;
  u16: Uint16Array;
  u32: Uint32Array;
  i32: Int32Array;
};
export type SectionArray = TypedArrayMap[SectionType];

type TypedArrayCtor = { new (buffer: ArrayBuffer, byteOffset: number, length: number): SectionArray; BYTES_PER_ELEMENT: number };
const TYPED_ARRAYS: Record<SectionType, TypedArrayCtor> = {
  f32: Float32Array,
  f64: Float64Array,
  u8: Uint8Array,
  i8: Int8Array,
  u16: Uint16Array,
  u32: Uint32Array,
  i32: Int32Array
};

export type SnapshotSection = {
  name: string;
  type: SectionType;
  byteOffset: number;
  /** Element count: entity count x components. */
  length: number;
  components: number;
};

/** A section an encoder (core or extension) wants in the buffer. */
export type SectionSpec = {
  name: string;
  type: SectionType;
  /** Entity count. */
  count: number;
  components?: number;
};

export type SnapshotCounts = {
  cells: number;
  food: number;
  clouds: number;
  deposits: number;
  vents: number;
  emitters: number;
  seeps: number;
  upgrades: number;
  flowWidth: number;
  flowHeight: number;
  hazeWidth: number;
  hazeHeight: number;
};

/** Rarely-changing data, present only when it changed (or periodically). */
export type SnapshotMeta = {
  revision: number;
  settings: AbiogenesisSettings | null;
  habitatZones: HabitatZone[];
  emitterIds: string[];
  emitterParentVentIds: (string | null)[];
  seepIds: string[];
};

export type EncodedSnapshot = {
  codec: typeof SNAPSHOT_CODEC_ID;
  version: number;
  /** Increments per encoder. */
  seq: number;
  /** Sim elapsedTicks. */
  tick: number;
  /** Production time in epoch ms (performance.timeOrigin + performance.now()), comparable across threads. */
  producedAt: number;
  worldWidth: number;
  worldHeight: number;
  counts: SnapshotCounts;
  buffer: ArrayBuffer;
  /** Bytes of `buffer` in use (the buffer may be larger; it is pooled). */
  byteLength: number;
  sections: SnapshotSection[];
  speciesIds: string[];
  dominantSpeciesId: string | null;
  /** Present when the sim refreshed its stats since the previous snapshot. */
  stats: AbiogenesisStats | null;
  meta: SnapshotMeta | null;
  /** Small per-snapshot JSON written by extensions, keyed by extension name. */
  ext: Record<string, unknown>;
};

// ---------------------------------------------------------------- extensions

export type SnapshotEncodeContext = {
  snapshot: AbiogenesisRenderSnapshot;
  /** Core cell order; per-cell extension sections must follow it. */
  cells: readonly Protocell[];
  /** Whatever the encoder was given as `source` (the worker passes the AbiogenesisSim). */
  source: unknown;
};

export interface SnapshotExtension {
  /** Unique prefix, e.g. "env" or "bio". Sections are stored as "<name>.<section>". */
  name: string;
  /** Sections this snapshot needs (names without the prefix). */
  layout(ctx: SnapshotEncodeContext): SectionSpec[];
  /** Fill the views (keyed without the prefix). A non-undefined return value goes to `snapshot.ext[name]`. */
  write(ctx: SnapshotEncodeContext, out: Record<string, SectionArray>): unknown;
}

const registeredExtensions: SnapshotExtension[] = [];

export function registerSnapshotExtension(extension: SnapshotExtension): void {
  if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(extension.name)) throw new Error(`Bad snapshot extension name "${extension.name}".`);
  if (CORE_PREFIXES.has(extension.name)) throw new Error(`Snapshot extension "${extension.name}" collides with a core section.`);
  const existing = registeredExtensions.findIndex((entry) => entry.name === extension.name);
  if (existing >= 0) registeredExtensions[existing] = extension;
  else registeredExtensions.push(extension);
}

export function getRegisteredSnapshotExtensions(): readonly SnapshotExtension[] {
  return registeredExtensions;
}

const CORE_PREFIXES = new Set(["cell", "food", "cloud", "deposit", "vent", "emitter", "seep", "upgrade", "flow", "haze"]);

// ---------------------------------------------------------------- encoder

export type EncodeOptions = {
  /** Passed to extensions as ctx.source. */
  source?: unknown;
  /** Defaults to snapshot.time. */
  tick?: number;
  /** Defaults to now (epoch ms). */
  producedAt?: number;
};

export type EncodeResult = { snapshot: EncodedSnapshot; transfer: ArrayBuffer[] };

/** Resend meta at least this often even when nothing obviously changed (sim code may edit settings itself). */
const META_REFRESH_MS = 2000;
const BUFFER_POOL_LIMIT = 4;

export function snapshotNow(): number {
  return performance.timeOrigin + performance.now();
}

export class SnapshotEncoder {
  private readonly pool: ArrayBuffer[] = [];
  private seq = 0;
  private metaRevision = 1;
  private sentMetaRevision = 0;
  private lastMetaAt = -Infinity;
  private lastSettings: unknown = null;
  private lastZones: unknown = null;
  private lastEmitters: unknown = null;
  private lastEmitterCount = -1;
  private lastSeeps: unknown = null;
  private lastSeepCount = -1;
  private lastStats: unknown = null;
  private readonly speciesIndex = new Map<string, number>();

  constructor(private readonly extensions: readonly SnapshotExtension[] = registeredExtensions) {}

  /** Forces meta (settings, zones, emitter ids) into the next snapshot. Call after commands or loads. */
  invalidateMeta(): void {
    this.metaRevision += 1;
  }

  /** Forces stats into the next snapshot. */
  invalidateStats(): void {
    this.lastStats = null;
  }

  /** Returns a buffer the host is done with, so the next encode can reuse it. */
  recycle(buffer: ArrayBuffer): void {
    if (buffer.byteLength === 0 || this.pool.length >= BUFFER_POOL_LIMIT) return;
    this.pool.push(buffer);
  }

  encode(snapshot: AbiogenesisRenderSnapshot, options: EncodeOptions = {}): EncodeResult {
    const cells = snapshot.protocells;
    const food = snapshot.foodParticles;
    const clouds = snapshot.foodClouds ?? [];
    const deposits = snapshot.deposits;
    const vents = snapshot.vents;
    const emitters = snapshot.foodEmitters ?? [];
    const seeps = snapshot.bottomSeeps ?? [];
    const upgrades = snapshot.upgradeParticles;
    const flow = snapshot.flowField;
    const haze = snapshot.chemicalHaze;
    const flowCount = flow ? Math.min(flow.width * flow.height, flow.vx.length, flow.vy.length) : 0;
    const hazeCount = haze ? Math.min(haze.width * haze.height, haze.energy.length) : 0;

    const counts: SnapshotCounts = {
      cells: cells.length,
      food: food.length,
      clouds: clouds.length,
      deposits: deposits.length,
      vents: vents.length,
      emitters: emitters.length,
      seeps: seeps.length,
      upgrades: upgrades.length,
      flowWidth: flowCount > 0 && flow ? flow.width : 0,
      flowHeight: flowCount > 0 && flow ? flow.height : 0,
      hazeWidth: hazeCount > 0 && haze ? haze.width : 0,
      hazeHeight: hazeCount > 0 && haze ? haze.height : 0
    };

    const specs: SectionSpec[] = coreSectionSpecs(counts, flowCount, hazeCount);
    const ctx: SnapshotEncodeContext = { snapshot, cells, source: options.source };
    const extensionSpecs: SectionSpec[][] = [];
    for (const extension of this.extensions) {
      const own = extension.layout(ctx);
      extensionSpecs.push(own);
      for (const spec of own) specs.push({ ...spec, name: `${extension.name}.${spec.name}` });
    }

    const { sections, byteLength } = layoutSections(specs);
    const buffer = this.acquireBuffer(byteLength);
    const views: Record<string, SectionArray> = {};
    for (const section of sections) {
      views[section.name] = new TYPED_ARRAYS[section.type](buffer, section.byteOffset, section.length);
    }

    const speciesIds = this.writeCells(cells, views);
    writeFood(food, views);
    writeClouds(clouds, views);
    const depositAmount = views["deposit.amount"] as Float32Array;
    for (let i = 0; i < deposits.length; i += 1) depositAmount[i] = deposits[i].amount;
    writeVents(vents, views);
    writeEmitters(emitters, views);
    writeSeeps(seeps, views);
    writeUpgrades(upgrades, views);
    if (flow && flowCount > 0) {
      copyNumbers(flow.vx, views["flow.vx"] as Float32Array, flowCount);
      copyNumbers(flow.vy, views["flow.vy"] as Float32Array, flowCount);
    }
    if (haze && hazeCount > 0) copyNumbers(haze.energy, views["haze.energy"] as Float32Array, hazeCount);

    const ext: Record<string, unknown> = {};
    this.extensions.forEach((extension, index) => {
      const own: Record<string, SectionArray> = {};
      for (const spec of extensionSpecs[index]) own[spec.name] = views[`${extension.name}.${spec.name}`];
      const value = extension.write(ctx, own);
      if (value !== undefined) ext[extension.name] = value;
    });

    const producedAt = options.producedAt ?? snapshotNow();
    const stats = snapshot.stats && snapshot.stats !== this.lastStats ? snapshot.stats : null;
    if (stats) this.lastStats = snapshot.stats;

    const encoded: EncodedSnapshot = {
      codec: SNAPSHOT_CODEC_ID,
      version: SNAPSHOT_CODEC_VERSION,
      seq: ++this.seq,
      tick: options.tick ?? snapshot.time ?? 0,
      producedAt,
      worldWidth: snapshot.settings?.worldWidth ?? 0,
      worldHeight: snapshot.settings?.worldHeight ?? 0,
      counts,
      buffer,
      byteLength,
      sections,
      speciesIds,
      dominantSpeciesId: snapshot.dominantSpeciesId ?? null,
      stats,
      meta: this.takeMeta(snapshot, producedAt),
      ext
    };
    return { snapshot: encoded, transfer: [buffer] };
  }

  private acquireBuffer(byteLength: number): ArrayBuffer {
    for (let i = 0; i < this.pool.length; i += 1) {
      if (this.pool[i].byteLength >= byteLength) {
        const [buffer] = this.pool.splice(i, 1);
        return buffer;
      }
    }
    // Headroom so a growing population does not reallocate every snapshot.
    return new ArrayBuffer(Math.max(4096, Math.ceil((byteLength * 1.25) / 4096) * 4096));
  }

  private takeMeta(snapshot: AbiogenesisRenderSnapshot, now: number): SnapshotMeta | null {
    const emitters = snapshot.foodEmitters ?? [];
    const seeps = snapshot.bottomSeeps ?? [];
    if (
      snapshot.settings !== this.lastSettings ||
      snapshot.habitatZones !== this.lastZones ||
      emitters !== this.lastEmitters ||
      emitters.length !== this.lastEmitterCount ||
      seeps !== this.lastSeeps ||
      seeps.length !== this.lastSeepCount
    ) {
      this.metaRevision += 1;
    }
    if (this.metaRevision === this.sentMetaRevision && now - this.lastMetaAt < META_REFRESH_MS) return null;
    this.lastSettings = snapshot.settings;
    this.lastZones = snapshot.habitatZones;
    this.lastEmitters = emitters;
    this.lastEmitterCount = emitters.length;
    this.lastSeeps = seeps;
    this.lastSeepCount = seeps.length;
    this.sentMetaRevision = this.metaRevision;
    this.lastMetaAt = now;
    return {
      revision: this.metaRevision,
      settings: snapshot.settings ?? null,
      habitatZones: snapshot.habitatZones ?? [],
      emitterIds: emitters.map((emitter) => emitter.id),
      emitterParentVentIds: emitters.map((emitter) => emitter.parentVentId ?? null),
      seepIds: seeps.map((seep) => seep.id)
    };
  }

  private writeCells(cells: readonly Protocell[], views: Record<string, SectionArray>): string[] {
    const id = views["cell.id"] as Uint32Array;
    const x = views["cell.x"] as Float32Array;
    const y = views["cell.y"] as Float32Array;
    const vx = views["cell.vx"] as Float32Array;
    const vy = views["cell.vy"] as Float32Array;
    const size = views["cell.size"] as Float32Array;
    const baseSize = views["cell.baseSize"] as Float32Array;
    const orientation = views["cell.orientation"] as Float32Array;
    const angularVelocity = views["cell.angularVelocity"] as Float32Array;
    const energy = views["cell.energy"] as Float32Array;
    const maxEnergy = views["cell.maxEnergy"] as Float32Array;
    const buoyancy = views["cell.buoyancy"] as Float32Array;
    const roughness = views["cell.roughness"] as Float32Array;
    const impulseFlash = views["cell.impulseFlash"] as Float32Array;
    const moveInterval = views["cell.moveInterval"] as Float32Array;
    const flags = views["cell.flags"] as Uint16Array;
    const levels = views["cell.levels"] as Uint8Array;
    const lineage = views["cell.lineage"] as Uint32Array;
    const generation = views["cell.generation"] as Uint32Array;
    const species = views["cell.species"] as Uint16Array;
    const color = views["cell.color"] as Uint8Array;
    const membrane = views["cell.membrane"] as Float32Array;
    const flagellaCount = views["cell.flagellaCount"] as Uint8Array;
    const activeFlagellum = views["cell.activeFlagellum"] as Int8Array;
    const flagellaAngle = views["cell.flagellaAngle"] as Float32Array;
    const flagellaForce = views["cell.flagellaForce"] as Float32Array;

    const speciesIndex = this.speciesIndex;
    speciesIndex.clear();
    const speciesIds: string[] = [];

    for (let i = 0; i < cells.length; i += 1) {
      const cell = cells[i];
      const features = cell.features ?? {};
      const movement = features.movement;
      id[i] = cell.id >>> 0;
      x[i] = cell.x;
      y[i] = cell.y;
      vx[i] = cell.vx;
      vy[i] = cell.vy;
      size[i] = cell.size;
      baseSize[i] = cell.baseSize;
      orientation[i] = cell.orientation;
      angularVelocity[i] = cell.angularVelocity;
      energy[i] = cell.energy;
      maxEnergy[i] = cell.maxEnergy;
      buoyancy[i] = cell.buoyancy;
      roughness[i] = cell.morphology?.roughness ?? 0;
      impulseFlash[i] = movement?.impulseFlash ?? 0;
      moveInterval[i] = movement?.interval ?? 0;
      lineage[i] = cell.lineageId >>> 0;
      generation[i] = Math.max(0, cell.generation) >>> 0;

      const parasiteLevel = cell.parasiteLevel ?? 0;
      const parasiteResistance = cell.parasiteResistance ?? 0;
      let bits = 0;
      if (movement) bits |= CELL_FLAG.movement;
      if (movement?.rhythmicBeating?.enabled) bits |= CELL_FLAG.rhythmic;
      if (features.carnivorous) bits |= CELL_FLAG.carnivore;
      if (features.cellWall && features.cellWall.level > 0) bits |= CELL_FLAG.wall;
      if (features.lyticBreach && features.lyticBreach.level > 0) bits |= CELL_FLAG.breach;
      if (parasiteLevel > 0) bits |= CELL_FLAG.parasite;
      if (parasiteResistance > 0) bits |= CELL_FLAG.parasiteResistant;
      flags[i] = bits;

      const levelBase = i * CELL_LEVEL_COUNT;
      levels[levelBase + CELL_LEVEL.carnivore] = clampByte(features.carnivorous?.level ?? 0);
      levels[levelBase + CELL_LEVEL.wall] = clampByte(features.cellWall?.level ?? 0);
      levels[levelBase + CELL_LEVEL.breach] = clampByte(features.lyticBreach?.level ?? 0);
      levels[levelBase + CELL_LEVEL.parasite] = clampByte(parasiteLevel);
      levels[levelBase + CELL_LEVEL.parasiteResistance] = clampByte(parasiteResistance);

      const speciesId = cell.speciesId ?? "species_0";
      let index = speciesIndex.get(speciesId);
      if (index === undefined) {
        index = speciesIds.length;
        speciesIds.push(speciesId);
        speciesIndex.set(speciesId, index);
      }
      species[i] = index;

      const colorBase = i * 3;
      color[colorBase] = clampByte(cell.colorGenome?.r ?? 255);
      color[colorBase + 1] = clampByte(cell.colorGenome?.g ?? 255);
      color[colorBase + 2] = clampByte(cell.colorGenome?.b ?? 255);

      const membraneBase = i * SNAPSHOT_MEMBRANE_POINTS;
      const points = cell.membrane;
      for (let k = 0; k < SNAPSHOT_MEMBRANE_POINTS; k += 1) {
        membrane[membraneBase + k] = points && k < points.length ? points[k] : 1;
      }

      const flagellaBase = i * SNAPSHOT_MAX_FLAGELLA;
      const flagella = movement?.flagella;
      const count = flagella ? Math.min(flagella.length, SNAPSHOT_MAX_FLAGELLA) : 0;
      flagellaCount[i] = count;
      for (let k = 0; k < SNAPSHOT_MAX_FLAGELLA; k += 1) {
        flagellaAngle[flagellaBase + k] = k < count ? flagella![k].angle : 0;
        flagellaForce[flagellaBase + k] = k < count ? flagella![k].force : 0;
      }
      activeFlagellum[i] = movement ? activePulseFlagellum(movement) : -1;
    }
    return speciesIds;
  }
}

function coreSectionSpecs(counts: SnapshotCounts, flowCount: number, hazeCount: number): SectionSpec[] {
  const cells = counts.cells;
  const f32Cells = [
    "x",
    "y",
    "vx",
    "vy",
    "size",
    "baseSize",
    "orientation",
    "angularVelocity",
    "energy",
    "maxEnergy",
    "buoyancy",
    "roughness",
    "impulseFlash",
    "moveInterval"
  ];
  return [
    { name: "cell.id", type: "u32", count: cells },
    ...f32Cells.map((name): SectionSpec => ({ name: `cell.${name}`, type: "f32", count: cells })),
    { name: "cell.flags", type: "u16", count: cells },
    { name: "cell.levels", type: "u8", count: cells, components: CELL_LEVEL_COUNT },
    { name: "cell.lineage", type: "u32", count: cells },
    { name: "cell.generation", type: "u32", count: cells },
    { name: "cell.species", type: "u16", count: cells },
    { name: "cell.color", type: "u8", count: cells, components: 3 },
    { name: "cell.membrane", type: "f32", count: cells, components: SNAPSHOT_MEMBRANE_POINTS },
    { name: "cell.flagellaCount", type: "u8", count: cells },
    { name: "cell.activeFlagellum", type: "i8", count: cells },
    { name: "cell.flagellaAngle", type: "f32", count: cells, components: SNAPSHOT_MAX_FLAGELLA },
    { name: "cell.flagellaForce", type: "f32", count: cells, components: SNAPSHOT_MAX_FLAGELLA },
    { name: "food.id", type: "u32", count: counts.food },
    ...["x", "y", "size", "energy", "buoyancy"].map((name): SectionSpec => ({ name: `food.${name}`, type: "f32", count: counts.food })),
    { name: "food.kind", type: "u8", count: counts.food },
    { name: "food.settled", type: "u8", count: counts.food },
    { name: "cloud.id", type: "u32", count: counts.clouds },
    ...["x", "y", "vx", "vy", "radius", "energy", "density", "age"].map(
      (name): SectionSpec => ({ name: `cloud.${name}`, type: "f32", count: counts.clouds })
    ),
    { name: "cloud.kind", type: "u8", count: counts.clouds },
    { name: "deposit.amount", type: "f32", count: counts.deposits },
    { name: "vent.data", type: "f64", count: counts.vents, components: VENT_FIELDS.length },
    { name: "emitter.data", type: "f32", count: counts.emitters, components: EMITTER_FIELDS.length },
    { name: "emitter.kind", type: "u8", count: counts.emitters },
    { name: "seep.data", type: "f32", count: counts.seeps, components: SEEP_FIELDS.length },
    { name: "seep.kind", type: "u8", count: counts.seeps },
    { name: "upgrade.id", type: "u32", count: counts.upgrades },
    ...["x", "y", "vx", "vy", "radius"].map((name): SectionSpec => ({ name: `upgrade.${name}`, type: "f32", count: counts.upgrades })),
    { name: "upgrade.type", type: "u8", count: counts.upgrades },
    { name: "upgrade.claimed", type: "u8", count: counts.upgrades },
    { name: "flow.vx", type: "f32", count: flowCount },
    { name: "flow.vy", type: "f32", count: flowCount },
    { name: "haze.energy", type: "f32", count: hazeCount }
  ];
}

export function layoutSections(specs: readonly SectionSpec[]): { sections: SnapshotSection[]; byteLength: number } {
  const sections: SnapshotSection[] = [];
  const seen = new Set<string>();
  let offset = 0;
  for (const spec of specs) {
    if (seen.has(spec.name)) throw new Error(`Duplicate snapshot section "${spec.name}".`);
    seen.add(spec.name);
    const components = Math.max(1, Math.floor(spec.components ?? 1));
    const length = Math.max(0, Math.floor(spec.count)) * components;
    offset = (offset + 7) & ~7;
    sections.push({ name: spec.name, type: spec.type, byteOffset: offset, length, components });
    offset += length * TYPED_ARRAYS[spec.type].BYTES_PER_ELEMENT;
  }
  return { sections, byteLength: (offset + 7) & ~7 };
}

/** Same rule as the renderer's activePulseFlagella(): which flagellum fires in a rhythmic pattern pulse. */
function activePulseFlagellum(movement: MovementTrait): number {
  const count = movement.flagella?.length ?? 0;
  if (!movement.rhythmicBeating?.enabled || movement.pulseMode !== "pattern" || count <= 1) return -1;
  const pattern = movement.pulsePattern;
  if (!Array.isArray(pattern) || pattern.length === 0) return 0;
  const entry = pattern[Math.max(0, Math.floor(movement.patternIndex) || 0) % pattern.length];
  const index = Math.floor(Number.isFinite(entry) ? entry : 0);
  return Math.min(Math.max(index, 0), Math.min(count, SNAPSHOT_MAX_FLAGELLA) - 1);
}

function writeFood(food: readonly ChemicalParticle[], views: Record<string, SectionArray>): void {
  const id = views["food.id"] as Uint32Array;
  const x = views["food.x"] as Float32Array;
  const y = views["food.y"] as Float32Array;
  const size = views["food.size"] as Float32Array;
  const energy = views["food.energy"] as Float32Array;
  const buoyancy = views["food.buoyancy"] as Float32Array;
  const kind = views["food.kind"] as Uint8Array;
  const settled = views["food.settled"] as Uint8Array;
  for (let i = 0; i < food.length; i += 1) {
    const particle = food[i];
    id[i] = particle.id >>> 0;
    x[i] = particle.x;
    y[i] = particle.y;
    size[i] = particle.size;
    energy[i] = particle.energy;
    buoyancy[i] = particle.buoyancy;
    kind[i] = particle.kind === "dense" ? 1 : particle.kind === "floaty" ? 0 : 255;
    settled[i] = particle.settled ? 1 : 0;
  }
}

function writeClouds(clouds: readonly FoodCloud[], views: Record<string, SectionArray>): void {
  const id = views["cloud.id"] as Uint32Array;
  const fields = ["x", "y", "vx", "vy", "radius", "energy", "density", "age"] as const;
  const arrays = fields.map((field) => views[`cloud.${field}`] as Float32Array);
  const kind = views["cloud.kind"] as Uint8Array;
  for (let i = 0; i < clouds.length; i += 1) {
    const cloud = clouds[i];
    id[i] = cloud.id >>> 0;
    for (let f = 0; f < fields.length; f += 1) arrays[f][i] = cloud[fields[f]];
    kind[i] = enumIndex(FOOD_CLOUD_KINDS, cloud.kind);
  }
}

function writeVents(vents: readonly Vent[], views: Record<string, SectionArray>): void {
  const data = views["vent.data"] as Float64Array;
  for (let i = 0; i < vents.length; i += 1) {
    const base = i * VENT_FIELDS.length;
    for (let f = 0; f < VENT_FIELDS.length; f += 1) data[base + f] = vents[i][VENT_FIELDS[f]] ?? Number.NaN;
  }
}

function writeEmitters(emitters: readonly FoodEmitter[], views: Record<string, SectionArray>): void {
  const data = views["emitter.data"] as Float32Array;
  const kind = views["emitter.kind"] as Uint8Array;
  for (let i = 0; i < emitters.length; i += 1) {
    const base = i * EMITTER_FIELDS.length;
    for (let f = 0; f < EMITTER_FIELDS.length; f += 1) data[base + f] = emitters[i][EMITTER_FIELDS[f]];
    kind[i] = enumIndex(FOOD_EMITTER_KINDS, emitters[i].kind);
  }
}

function writeSeeps(seeps: readonly BottomSeepEmitter[], views: Record<string, SectionArray>): void {
  const data = views["seep.data"] as Float32Array;
  const kind = views["seep.kind"] as Uint8Array;
  for (let i = 0; i < seeps.length; i += 1) {
    const base = i * SEEP_FIELDS.length;
    for (let f = 0; f < SEEP_FIELDS.length; f += 1) data[base + f] = seeps[i][SEEP_FIELDS[f]] ?? Number.NaN;
    kind[i] = enumIndex(BOTTOM_SEEP_KINDS, seeps[i].kind);
  }
}

function writeUpgrades(upgrades: readonly UpgradeParticle[], views: Record<string, SectionArray>): void {
  const id = views["upgrade.id"] as Uint32Array;
  const fields = ["x", "y", "vx", "vy", "radius"] as const;
  const arrays = fields.map((field) => views[`upgrade.${field}`] as Float32Array);
  const type = views["upgrade.type"] as Uint8Array;
  const claimed = views["upgrade.claimed"] as Uint8Array;
  for (let i = 0; i < upgrades.length; i += 1) {
    const upgrade = upgrades[i];
    id[i] = upgrade.id >>> 0;
    for (let f = 0; f < fields.length; f += 1) arrays[f][i] = upgrade[fields[f]];
    type[i] = enumIndex(UPGRADE_TYPES, upgrade.type);
    claimed[i] = upgrade.claimed ? 1 : 0;
  }
}

function copyNumbers(source: ArrayLike<number>, target: Float32Array, count: number): void {
  for (let i = 0; i < count; i += 1) target[i] = source[i];
}

function enumIndex<T>(table: readonly T[], value: T): number {
  const index = table.indexOf(value);
  return index < 0 ? 255 : index;
}

function enumValue<T>(table: readonly T[], index: number): T {
  return table[index] ?? table[0];
}

function clampByte(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(255, Math.max(0, Math.round(value)));
}

// ---------------------------------------------------------------- reading

/** Typed-array views over one encoded snapshot. Cheap to create (one view per section). */
export class SnapshotView {
  private readonly views = new Map<string, SectionArray>();

  constructor(readonly snapshot: EncodedSnapshot) {
    if (snapshot.codec !== SNAPSHOT_CODEC_ID) throw new Error(`Not an abiogenesis snapshot (codec "${String(snapshot.codec)}").`);
    if (snapshot.version !== SNAPSHOT_CODEC_VERSION) {
      throw new Error(`Snapshot codec version ${snapshot.version} is not supported (expected ${SNAPSHOT_CODEC_VERSION}).`);
    }
    for (const section of snapshot.sections) {
      this.views.set(section.name, new TYPED_ARRAYS[section.type](snapshot.buffer, section.byteOffset, section.length));
    }
  }

  get counts(): SnapshotCounts {
    return this.snapshot.counts;
  }

  has(name: string): boolean {
    return this.views.has(name);
  }

  /** The section, or null when absent (e.g. an extension that is not registered in the worker). */
  find(name: string): SectionArray | null {
    return this.views.get(name) ?? null;
  }

  /** The section as the given type; throws when it is missing or has another type. */
  get<T extends SectionType>(name: string, type: T): TypedArrayMap[T] {
    const view = this.views.get(name);
    if (!view) throw new Error(`Snapshot has no section "${name}".`);
    if (!(view instanceof TYPED_ARRAYS[type])) throw new Error(`Snapshot section "${name}" is not ${type}.`);
    return view as TypedArrayMap[T];
  }

  sectionInfo(name: string): SnapshotSection | undefined {
    return this.snapshot.sections.find((section) => section.name === name);
  }
}

// ---------------------------------------------------------------- legacy adapter

type PooledCell = Protocell & {
  pooled: {
    movement: MovementTrait;
    flagella: Flagellum[];
    flagellumStore: Flagellum[];
    carnivorous: CarnivorousTrait;
    cellWall: CellWallTrait;
    lyticBreach: LyticBreachTrait;
  };
};

const RHYTHMIC_ENABLED = Object.freeze({ enabled: true as const });
/** Entities that moved further than this between snapshots (respawned, wrapped) snap instead of sliding. */
const INTERPOLATION_SNAP_DISTANCE = 64;

/**
 * Rebuilds `AbiogenesisRenderSnapshot`-shaped objects for the old Canvas2D
 * renderer from encoded snapshots, reusing every object and array across
 * frames. Also interpolates cell and food positions between two snapshots.
 *
 * The returned snapshot (and everything in it) is overwritten by the next
 * `decode`; do not keep references across frames.
 */
export class LegacySnapshotDecoder {
  private meta: SnapshotMeta | null = null;
  private stats: AbiogenesisStats | undefined;
  private readonly cellPool: PooledCell[] = [];
  private readonly foodPool: ChemicalParticle[] = [];
  private readonly cloudPool: FoodCloud[] = [];
  private readonly depositPool: DepositCell[] = [];
  private readonly ventPool: Vent[] = [];
  private readonly emitterPool: FoodEmitter[] = [];
  private readonly seepPool: BottomSeepEmitter[] = [];
  private readonly upgradePool: UpgradeParticle[] = [];
  private flowVx: number[] = [];
  private flowVy: number[] = [];
  private hazeEnergy: number[] = [];
  private readonly prevIdMap = new Map<number, number>();
  private prevCellIndex: Int32Array = new Int32Array(0);
  private prevFoodIndex: Int32Array = new Int32Array(0);
  private current: SnapshotView | null = null;
  private previous: SnapshotView | null = null;

  readonly result: AbiogenesisRenderSnapshot = {
    vents: [],
    foodEmitters: [],
    bottomSeeps: [],
    foodParticles: [],
    foodClouds: [],
    deposits: [],
    protocells: [],
    upgradeParticles: [],
    habitatZones: [],
    chemicalHaze: { width: 0, height: 0, energy: [] },
    flowField: { width: 0, height: 0, vx: [], vy: [] },
    stats: undefined,
    settings: undefined,
    time: 0,
    species: {},
    historyEvents: [],
    dominantSpeciesId: undefined
  };

  /** Take meta/stats from a snapshot. Call for EVERY snapshot received, even ones never decoded. */
  ingest(snapshot: EncodedSnapshot): void {
    if (snapshot.meta) this.meta = snapshot.meta;
    if (snapshot.stats) this.stats = snapshot.stats;
  }

  /**
   * Decodes `view` into `result`. With `previous`, also links each cell and food
   * particle to its index in `previous` (by id) for `interpolate()`.
   */
  decode(view: SnapshotView, previous: SnapshotView | null = null): AbiogenesisRenderSnapshot {
    const snapshot = view.snapshot;
    this.ingest(snapshot);
    const result = this.result;
    const meta = this.meta;

    this.decodeCells(view);
    this.decodeFood(view);
    this.decodeClouds(view);
    this.decodeDeposits(view);
    this.decodeVents(view);
    this.decodeEmitters(view, meta);
    this.decodeSeeps(view, meta);
    this.decodeUpgrades(view);

    const counts = view.counts;
    const flowField = result.flowField!;
    this.flowVx = copyIntoArray(view.get("flow.vx", "f32"), this.flowVx);
    this.flowVy = copyIntoArray(view.get("flow.vy", "f32"), this.flowVy);
    flowField.width = counts.flowWidth;
    flowField.height = counts.flowHeight;
    flowField.vx = this.flowVx;
    flowField.vy = this.flowVy;
    const haze = result.chemicalHaze!;
    this.hazeEnergy = copyIntoArray(view.get("haze.energy", "f32"), this.hazeEnergy);
    haze.width = counts.hazeWidth;
    haze.height = counts.hazeHeight;
    haze.energy = this.hazeEnergy;

    result.habitatZones = meta?.habitatZones ?? [];
    result.settings = meta?.settings ?? undefined;
    result.stats = this.stats;
    result.time = snapshot.tick;
    result.dominantSpeciesId = snapshot.dominantSpeciesId ?? undefined;

    this.current = view;
    this.previous = previous && previous.snapshot.seq !== snapshot.seq ? previous : null;
    this.linkPrevious();
    return result;
  }

  /**
   * Writes positions (and orientation, time) at `alpha` between the previous
   * and current snapshot passed to `decode`: 0 = previous, 1 = current.
   * Entities missing from the previous snapshot stay at their current position.
   */
  interpolate(alpha: number): void {
    const current = this.current;
    if (!current) return;
    const previous = this.previous;
    const result = this.result;
    const a = previous ? Math.min(1, Math.max(0, alpha)) : 1;
    result.time = previous ? previous.snapshot.tick + (current.snapshot.tick - previous.snapshot.tick) * a : current.snapshot.tick;

    const cells = this.cellPool;
    const cx = current.get("cell.x", "f32");
    const cy = current.get("cell.y", "f32");
    const co = current.get("cell.orientation", "f32");
    const cellCount = current.counts.cells;
    if (!previous || a >= 1) {
      for (let i = 0; i < cellCount; i += 1) {
        const cell = cells[i];
        cell.x = cx[i];
        cell.y = cy[i];
        cell.orientation = co[i];
      }
    } else {
      const px = previous.get("cell.x", "f32");
      const py = previous.get("cell.y", "f32");
      const po = previous.get("cell.orientation", "f32");
      const links = this.prevCellIndex;
      for (let i = 0; i < cellCount; i += 1) {
        const cell = cells[i];
        const j = links[i];
        if (j < 0) {
          cell.x = cx[i];
          cell.y = cy[i];
          cell.orientation = co[i];
          continue;
        }
        cell.x = px[j] + (cx[i] - px[j]) * a;
        cell.y = py[j] + (cy[i] - py[j]) * a;
        let turn = co[i] - po[j];
        if (turn > Math.PI) turn -= Math.PI * 2;
        else if (turn < -Math.PI) turn += Math.PI * 2;
        cell.orientation = po[j] + turn * a;
      }
    }

    const food = this.foodPool;
    const fx = current.get("food.x", "f32");
    const fy = current.get("food.y", "f32");
    const foodCount = current.counts.food;
    if (!previous || a >= 1) {
      for (let i = 0; i < foodCount; i += 1) {
        food[i].x = fx[i];
        food[i].y = fy[i];
      }
    } else {
      const px = previous.get("food.x", "f32");
      const py = previous.get("food.y", "f32");
      const links = this.prevFoodIndex;
      for (let i = 0; i < foodCount; i += 1) {
        const j = links[i];
        if (j < 0) {
          food[i].x = fx[i];
          food[i].y = fy[i];
        } else {
          food[i].x = px[j] + (fx[i] - px[j]) * a;
          food[i].y = py[j] + (fy[i] - py[j]) * a;
        }
      }
    }
  }

  private linkPrevious(): void {
    const current = this.current!;
    const previous = this.previous;
    this.prevCellIndex = ensureInt32(this.prevCellIndex, current.counts.cells);
    this.prevFoodIndex = ensureInt32(this.prevFoodIndex, current.counts.food);
    if (!previous) return;
    linkById(
      previous.get("cell.id", "u32"),
      previous.get("cell.x", "f32"),
      previous.get("cell.y", "f32"),
      current.get("cell.id", "u32"),
      current.get("cell.x", "f32"),
      current.get("cell.y", "f32"),
      this.prevIdMap,
      this.prevCellIndex
    );
    linkById(
      previous.get("food.id", "u32"),
      previous.get("food.x", "f32"),
      previous.get("food.y", "f32"),
      current.get("food.id", "u32"),
      current.get("food.x", "f32"),
      current.get("food.y", "f32"),
      this.prevIdMap,
      this.prevFoodIndex
    );
  }

  private decodeCells(view: SnapshotView): void {
    const count = view.counts.cells;
    const speciesIds = view.snapshot.speciesIds;
    const id = view.get("cell.id", "u32");
    const x = view.get("cell.x", "f32");
    const y = view.get("cell.y", "f32");
    const vx = view.get("cell.vx", "f32");
    const vy = view.get("cell.vy", "f32");
    const size = view.get("cell.size", "f32");
    const baseSize = view.get("cell.baseSize", "f32");
    const orientation = view.get("cell.orientation", "f32");
    const angularVelocity = view.get("cell.angularVelocity", "f32");
    const energy = view.get("cell.energy", "f32");
    const maxEnergy = view.get("cell.maxEnergy", "f32");
    const buoyancy = view.get("cell.buoyancy", "f32");
    const roughness = view.get("cell.roughness", "f32");
    const impulseFlash = view.get("cell.impulseFlash", "f32");
    const moveInterval = view.get("cell.moveInterval", "f32");
    const flags = view.get("cell.flags", "u16");
    const levels = view.get("cell.levels", "u8");
    const lineage = view.get("cell.lineage", "u32");
    const generation = view.get("cell.generation", "u32");
    const species = view.get("cell.species", "u16");
    const color = view.get("cell.color", "u8");
    const membrane = view.get("cell.membrane", "f32");
    const flagellaCount = view.get("cell.flagellaCount", "u8");
    const activeFlagellum = view.get("cell.activeFlagellum", "i8");
    const flagellaAngle = view.get("cell.flagellaAngle", "f32");
    const flagellaForce = view.get("cell.flagellaForce", "f32");

    const pool = this.cellPool;
    while (pool.length < count) pool.push(createPooledCell());
    const out = this.result.protocells;
    out.length = count;

    for (let i = 0; i < count; i += 1) {
      const cell = pool[i];
      out[i] = cell;
      const bits = flags[i];
      const levelBase = i * CELL_LEVEL_COUNT;
      cell.id = id[i];
      cell.x = x[i];
      cell.y = y[i];
      cell.vx = vx[i];
      cell.vy = vy[i];
      cell.size = size[i];
      cell.baseSize = baseSize[i];
      cell.orientation = orientation[i];
      cell.angularVelocity = angularVelocity[i];
      cell.energy = energy[i];
      cell.maxEnergy = maxEnergy[i];
      cell.buoyancy = buoyancy[i];
      cell.morphology.roughness = roughness[i];
      cell.morphology.captureRadius = size[i] * 1.2;
      cell.lineageId = lineage[i];
      cell.generation = generation[i];
      cell.speciesId = speciesIds[species[i]] ?? "species_0";
      cell.parasiteLevel = levels[levelBase + CELL_LEVEL.parasite];
      cell.parasiteResistance = levels[levelBase + CELL_LEVEL.parasiteResistance];
      // The old renderer may replace colorGenome with its own copy; write into whatever is there.
      const colorGenome = cell.colorGenome ?? (cell.colorGenome = { r: 255, g: 255, b: 255 });
      colorGenome.r = color[i * 3];
      colorGenome.g = color[i * 3 + 1];
      colorGenome.b = color[i * 3 + 2];

      const points = cell.membrane.length === SNAPSHOT_MEMBRANE_POINTS ? cell.membrane : (cell.membrane = new Array(SNAPSHOT_MEMBRANE_POINTS).fill(1));
      const membraneBase = i * SNAPSHOT_MEMBRANE_POINTS;
      for (let k = 0; k < SNAPSHOT_MEMBRANE_POINTS; k += 1) points[k] = membrane[membraneBase + k];

      const pooled = cell.pooled;
      const features = cell.features;
      if (bits & CELL_FLAG.movement) {
        const movement = pooled.movement;
        const flagella = movement.flagella === pooled.flagella ? movement.flagella : (movement.flagella = pooled.flagella);
        const flagellaTotal = flagellaCount[i];
        const flagellaBase = i * SNAPSHOT_MAX_FLAGELLA;
        flagella.length = flagellaTotal;
        for (let k = 0; k < flagellaTotal; k += 1) {
          const flagellum = pooledFlagellum(cell, k);
          flagellum.angle = flagellaAngle[flagellaBase + k];
          flagellum.force = flagellaForce[flagellaBase + k];
          flagella[k] = flagellum;
        }
        movement.impulseFlash = impulseFlash[i];
        movement.interval = moveInterval[i];
        movement.headingOffset = orientation[i];
        movement.rhythmicBeating = bits & CELL_FLAG.rhythmic ? RHYTHMIC_ENABLED : undefined;
        const active = activeFlagellum[i];
        movement.pulseMode = active >= 0 ? "pattern" : "synchronous";
        movement.pulsePattern[0] = active >= 0 ? active : 0;
        movement.pulsePattern.length = 1;
        movement.patternIndex = 0;
        features.movement = movement;
      } else {
        features.movement = undefined;
      }
      if (bits & CELL_FLAG.carnivore) {
        pooled.carnivorous.level = Math.max(1, levels[levelBase + CELL_LEVEL.carnivore]);
        features.carnivorous = pooled.carnivorous;
      } else {
        features.carnivorous = undefined;
      }
      if (bits & CELL_FLAG.wall) {
        pooled.cellWall.level = levels[levelBase + CELL_LEVEL.wall];
        features.cellWall = pooled.cellWall;
      } else {
        features.cellWall = undefined;
      }
      if (bits & CELL_FLAG.breach) {
        pooled.lyticBreach.level = levels[levelBase + CELL_LEVEL.breach];
        features.lyticBreach = pooled.lyticBreach;
      } else {
        features.lyticBreach = undefined;
      }
    }
  }

  private decodeFood(view: SnapshotView): void {
    const count = view.counts.food;
    const id = view.get("food.id", "u32");
    const x = view.get("food.x", "f32");
    const y = view.get("food.y", "f32");
    const size = view.get("food.size", "f32");
    const energy = view.get("food.energy", "f32");
    const buoyancy = view.get("food.buoyancy", "f32");
    const kind = view.get("food.kind", "u8");
    const settled = view.get("food.settled", "u8");
    const pool = this.foodPool;
    while (pool.length < count) {
      pool.push({ id: 0, x: 0, y: 0, vx: 0, vy: 0, age: 0, energy: 0, size: 0, kind: "floaty", buoyancy: 0, settlingSpeed: 0, flowCoupling: 0, settled: false });
    }
    const out = this.result.foodParticles;
    out.length = count;
    for (let i = 0; i < count; i += 1) {
      const particle = pool[i];
      out[i] = particle;
      particle.id = id[i];
      particle.x = x[i];
      particle.y = y[i];
      particle.size = size[i];
      particle.energy = energy[i];
      particle.buoyancy = buoyancy[i];
      particle.kind = enumValue(FOOD_KINDS, kind[i]);
      particle.settled = settled[i] === 1;
    }
  }

  private decodeClouds(view: SnapshotView): void {
    const count = view.counts.clouds;
    const id = view.get("cloud.id", "u32");
    const x = view.get("cloud.x", "f32");
    const y = view.get("cloud.y", "f32");
    const vx = view.get("cloud.vx", "f32");
    const vy = view.get("cloud.vy", "f32");
    const radius = view.get("cloud.radius", "f32");
    const energy = view.get("cloud.energy", "f32");
    const density = view.get("cloud.density", "f32");
    const age = view.get("cloud.age", "f32");
    const kind = view.get("cloud.kind", "u8");
    const pool = this.cloudPool;
    while (pool.length < count) pool.push({ id: 0, x: 0, y: 0, vx: 0, vy: 0, radius: 0, energy: 0, density: 0, age: 0, kind: "plumeCloud" });
    const out = this.result.foodClouds;
    out.length = count;
    for (let i = 0; i < count; i += 1) {
      const cloud = pool[i];
      out[i] = cloud;
      cloud.id = id[i];
      cloud.x = x[i];
      cloud.y = y[i];
      cloud.vx = vx[i];
      cloud.vy = vy[i];
      cloud.radius = radius[i];
      cloud.energy = energy[i];
      cloud.density = density[i];
      cloud.age = age[i];
      cloud.kind = enumValue(FOOD_CLOUD_KINDS, kind[i]);
    }
  }

  private decodeDeposits(view: SnapshotView): void {
    const count = view.counts.deposits;
    const amount = view.get("deposit.amount", "f32");
    const pool = this.depositPool;
    while (pool.length < count) pool.push({ amount: 0 });
    const out = this.result.deposits;
    out.length = count;
    for (let i = 0; i < count; i += 1) {
      pool[i].amount = amount[i];
      out[i] = pool[i];
    }
  }

  private decodeVents(view: SnapshotView): void {
    const count = view.counts.vents;
    const data = view.get("vent.data", "f64");
    const pool = this.ventPool;
    while (pool.length < count) {
      pool.push({ id: 0, x: 0, y: 0, radius: 0, activity: 0, targetActivity: 0, pulseTimer: 0, pulseStrength: 0, phase: 0, direction: 0, spread: 0, jet: 0 });
    }
    const out = this.result.vents;
    out.length = count;
    for (let i = 0; i < count; i += 1) {
      const vent = pool[i];
      const base = i * VENT_FIELDS.length;
      for (let f = 0; f < VENT_FIELDS.length; f += 1) {
        const value = data[base + f];
        if (VENT_FIELDS[f] === "drift" && Number.isNaN(value)) delete vent.drift;
        else vent[VENT_FIELDS[f]] = value;
      }
      out[i] = vent;
    }
  }

  private decodeEmitters(view: SnapshotView, meta: SnapshotMeta | null): void {
    const count = view.counts.emitters;
    const data = view.get("emitter.data", "f32");
    const kind = view.get("emitter.kind", "u8");
    const pool = this.emitterPool;
    while (pool.length < count) {
      pool.push({
        id: "",
        kind: "mainVent",
        x: 0,
        y: 0,
        output: 0,
        flowStrength: 0,
        direction: 0,
        spread: 0,
        denseFraction: 0,
        floatyFraction: 0,
        activity: 0,
        pulseCoupling: 0
      });
    }
    const out = this.result.foodEmitters;
    out.length = count;
    for (let i = 0; i < count; i += 1) {
      const emitter = pool[i];
      const base = i * EMITTER_FIELDS.length;
      for (let f = 0; f < EMITTER_FIELDS.length; f += 1) emitter[EMITTER_FIELDS[f]] = data[base + f];
      emitter.kind = enumValue(FOOD_EMITTER_KINDS, kind[i]);
      emitter.id = meta?.emitterIds[i] ?? `emitter_${i}`;
      emitter.parentVentId = meta?.emitterParentVentIds[i] ?? undefined;
      out[i] = emitter;
    }
  }

  private decodeSeeps(view: SnapshotView, meta: SnapshotMeta | null): void {
    const count = view.counts.seeps;
    const data = view.get("seep.data", "f32");
    const kind = view.get("seep.kind", "u8");
    const pool = this.seepPool;
    while (pool.length < count) {
      pool.push({
        id: "",
        kind: "crackSeep",
        x: 0,
        y: 0,
        output: 0,
        spread: 0,
        flowStrength: 0,
        denseFraction: 0,
        floatyFraction: 0,
        hazeFraction: 0,
        activity: 0,
        pulsePhase: 0
      });
    }
    const out = this.result.bottomSeeps;
    out.length = count;
    for (let i = 0; i < count; i += 1) {
      const seep = pool[i];
      const base = i * SEEP_FIELDS.length;
      for (let f = 0; f < SEEP_FIELDS.length; f += 1) {
        const value = data[base + f];
        const field = SEEP_FIELDS[f];
        if (field === "x2" || field === "y2") seep[field] = Number.isNaN(value) ? undefined : value;
        else seep[field] = value;
      }
      seep.kind = enumValue(BOTTOM_SEEP_KINDS, kind[i]);
      seep.id = meta?.seepIds[i] ?? `seep_${i}`;
      out[i] = seep;
    }
  }

  private decodeUpgrades(view: SnapshotView): void {
    const count = view.counts.upgrades;
    const id = view.get("upgrade.id", "u32");
    const x = view.get("upgrade.x", "f32");
    const y = view.get("upgrade.y", "f32");
    const vx = view.get("upgrade.vx", "f32");
    const vy = view.get("upgrade.vy", "f32");
    const radius = view.get("upgrade.radius", "f32");
    const type = view.get("upgrade.type", "u8");
    const claimed = view.get("upgrade.claimed", "u8");
    const pool = this.upgradePool;
    while (pool.length < count) pool.push({ id: 0, x: 0, y: 0, vx: 0, vy: 0, type: "movement", color: UPGRADE_COLORS.movement, radius: 0, claimed: false });
    const out = this.result.upgradeParticles;
    out.length = count;
    for (let i = 0; i < count; i += 1) {
      const upgrade = pool[i];
      upgrade.id = id[i];
      upgrade.x = x[i];
      upgrade.y = y[i];
      upgrade.vx = vx[i];
      upgrade.vy = vy[i];
      upgrade.radius = radius[i];
      upgrade.type = enumValue(UPGRADE_TYPES, type[i]);
      upgrade.color = UPGRADE_COLORS[upgrade.type];
      upgrade.claimed = claimed[i] === 1;
      out[i] = upgrade;
    }
  }
}

/** One-shot (or pooled, when `decoder` is reused) decode into the old renderer's snapshot shape. */
export function decodeToLegacySnapshot(
  input: EncodedSnapshot | SnapshotView,
  decoder: LegacySnapshotDecoder = new LegacySnapshotDecoder()
): AbiogenesisRenderSnapshot {
  const view = input instanceof SnapshotView ? input : new SnapshotView(input);
  return decoder.decode(view);
}

/**
 * For each current entity, its index in the previous snapshot (by id), or -1
 * when it is new or jumped further than INTERPOLATION_SNAP_DISTANCE.
 */
export function linkById(
  prevIds: Uint32Array,
  prevX: Float32Array,
  prevY: Float32Array,
  ids: Uint32Array,
  x: Float32Array,
  y: Float32Array,
  scratch: Map<number, number>,
  out: Int32Array
): void {
  scratch.clear();
  for (let j = 0; j < prevIds.length; j += 1) scratch.set(prevIds[j], j);
  for (let i = 0; i < ids.length; i += 1) {
    const j = scratch.get(ids[i]);
    if (j === undefined || Math.abs(x[i] - prevX[j]) > INTERPOLATION_SNAP_DISTANCE || Math.abs(y[i] - prevY[j]) > INTERPOLATION_SNAP_DISTANCE) {
      out[i] = -1;
    } else {
      out[i] = j;
    }
  }
  scratch.clear();
}

function ensureInt32(array: Int32Array, length: number): Int32Array {
  if (array.length >= length) {
    array.fill(-1, 0, length);
    return array;
  }
  const next = new Int32Array(Math.ceil(length * 1.25) + 16);
  next.fill(-1);
  return next;
}

function copyIntoArray(source: Float32Array, target: number[]): number[] {
  const length = source.length;
  if (target.length !== length) target.length = length;
  for (let i = 0; i < length; i += 1) target[i] = source[i];
  return target;
}

function pooledFlagellum(cell: PooledCell, index: number): Flagellum {
  const store = cell.pooled.flagellumStore;
  while (store.length <= index) store.push({ angle: 0, force: 0 });
  return store[index];
}

function createPooledCell(): PooledCell {
  const morphology: ProtocellMorphology = {
    roughness: 0,
    compactness: 1,
    elongation: 0,
    asymmetry: 0,
    spikiness: 0,
    surfaceArea: 1,
    drag: 1,
    stability: 1,
    captureRadius: 0,
    sinkRate: 0,
    flowCoupling: 1,
    feedingEfficiency: 1,
    divisionCostMultiplier: 1,
    maintenanceMultiplier: 1,
    swimmingEfficiency: 1,
    turningEfficiency: 1,
    contactFactor: 1
  };
  const flagella: Flagellum[] = [];
  const movement: MovementTrait = {
    flagella,
    interval: 0,
    cooldown: 0,
    mutationRate: 0,
    impulseFlash: 0,
    pulseMode: "synchronous",
    pulsePattern: [0],
    patternIndex: 0,
    headingOffset: 0,
    headingDrift: 0,
    pulseJitter: 0,
    tumbleChance: 0,
    tumbleStrength: 0
  };
  return {
    id: 0,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    orientation: 0,
    angularVelocity: 0,
    size: 0,
    baseSize: 0,
    buoyancy: 0,
    energy: 0,
    maxEnergy: 0,
    energyUnitsConsumed: 0,
    foodCount: 0,
    foodEatenSinceDivision: 0,
    generation: 0,
    lineageId: 0,
    speciesId: "species_0",
    colorGenome: { r: 255, g: 255, b: 255 },
    parasiteLevel: 0,
    parasiteResistance: 0,
    membrane: new Array(SNAPSHOT_MEMBRANE_POINTS).fill(1),
    morphology,
    features: {},
    pooled: {
      movement,
      flagella,
      flagellumStore: [],
      carnivorous: { enabled: true, level: 1, costMultiplier: 1 },
      cellWall: { level: 0, costMultiplier: 1 },
      lyticBreach: { level: 0, costMultiplier: 1 }
    }
  };
}
