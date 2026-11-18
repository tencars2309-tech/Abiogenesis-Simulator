import {
  GRID_HEIGHT,
  GRID_WIDTH,
  type DeathMarker,
  type DepositCell,
  type FoodParticle,
  type FoodKind,
  type ChemicalParticle,
  type CarnivorousTrait,
  type CellSnapshot,
  type CellFeatures,
  type ColorGenome,
  type Flagellum,
  type FlowField,
  type MovementTrait,
  type MovementPulseMode,
  type Organism,
  type Protocell,
  type ProtocellMorphology,
  type Species,
  type SpyglassSnapshotState,
  type Tile,
  type UpgradeParticle,
  type UpgradeType,
  type Vent as FlowVent,
  type WorldEvent
} from "./types";
import type {
  AbiogenesisRenderSnapshot,
  EnvironmentVariantId,
  AbiogenesisSettings as SnapshotSettings,
  AbiogenesisStats as SnapshotStats,
  BottomSeepEmitter as SnapshotBottomSeepEmitter,
  ChemicalParticle as SnapshotChemicalParticle,
  ChemicalHazeField as SnapshotChemicalHazeField,
  DepositCell as SnapshotDepositCell,
  FoodCloud as SnapshotFoodCloud,
  FoodEmitter as SnapshotFoodEmitter,
  FlowField as SnapshotFlowField,
  HabitatZone as SnapshotHabitatZone,
  HabitatZoneKind as SnapshotHabitatZoneKind,
  Protocell as SnapshotProtocell,
  SpeciesRecord as SnapshotSpeciesRecord,
  UpgradeParticle as SnapshotUpgradeParticle,
  Vent as SnapshotVent
} from "./abiogenesis";
import { DEEP_SEA_VENT_VISUALS, type EnergyFissureSpec } from "./variants/deepSeaVentVisuals/environment";
import {
  BASIN_VENT_MAP_ENVIRONMENT,
  CAVERN_VENT_MAP_ENVIRONMENT,
  ECOLOGY_VENT_MAP_ENVIRONMENT,
  IMAGE_BACKGROUND_ENVIRONMENT,
  STRATA_VENT_MAP_ENVIRONMENT,
  type ImageBackgroundEnvironmentDefinition
} from "./variants/imageBackgroundEnvironment/environment";

interface RenderOptions {
  selectedOrganismId: number | null;
  deathMarkers: DeathMarker[];
  foodParticles: FoodParticle[];
  species: Species[];
  paused: boolean;
}

type RendererOptions = {
  useCanvasClientSize?: boolean;
};

export type SnapshotValidationResult = {
  ok: boolean;
  warnings: string[];
  counts: {
    liveProtocells: number;
    snapshotProtocells: number;
    liveFood: number;
    snapshotFood: number;
    liveDeposits: number;
    snapshotDeposits: number;
    liveVents: number;
    snapshotVents: number;
    liveUpgradeParticles: number;
    snapshotUpgradeParticles: number;
  };
};

type AbiogenesisSnapshotOptions = {
  includeVents?: boolean;
  includeFoodParticles?: boolean;
  includeDeposits?: boolean;
  includeProtocells?: boolean;
  includeUpgradeParticles?: boolean;
  includeFlowField?: boolean;
  includeStats?: boolean;
  includeSettings?: boolean;
};

interface VentGeometry {
  x: number;
  y: number;
  height: number;
  width: number;
  activity: number;
  lean: number;
  openings: number;
  direction: number;
  spread: number;
  jet: number;
  pulseStrength: number;
  pulseInterval: number;
}

interface TerrainFeature {
  type: "boulder" | "ridge" | "basin" | "channel" | "eddy" | "remnant" | "overhang" | "alcove";
  x: number;
  y: number;
  rx: number;
  ry: number;
  strength: number;
  angle: number;
}

interface EddyZone {
  x: number;
  y: number;
  radius: number;
  strength: number;
  phase: number;
}

const VENTS: VentGeometry[] = [
  { x: 0.49, y: 0.83, height: 0.28, width: 0.034, activity: 1.16, lean: -0.018, openings: 5, direction: -0.08, spread: 0.78, jet: 1.24, pulseStrength: 0.68, pulseInterval: 250 },
  { x: 0.58, y: 0.85, height: 0.2, width: 0.029, activity: 0.9, lean: 0.018, openings: 4, direction: 0.22, spread: 1.02, jet: 0.96, pulseStrength: 0.46, pulseInterval: 340 },
  { x: 0.38, y: 0.86, height: 0.17, width: 0.024, activity: 0.72, lean: -0.012, openings: 3, direction: -0.34, spread: 0.9, jet: 0.82, pulseStrength: 0.54, pulseInterval: 420 },
  { x: 0.68, y: 0.87, height: 0.13, width: 0.027, activity: 0.48, lean: 0.008, openings: 3, direction: -0.12, spread: 1.38, jet: 0.48, pulseStrength: 0.34, pulseInterval: 660 },
  { x: 0.76, y: 0.86, height: 0.15, width: 0.021, activity: 0.55, lean: 0.014, openings: 2, direction: 0.26, spread: 0.74, jet: 0.66, pulseStrength: 0.38, pulseInterval: 520 },
  { x: 0.23, y: 0.88, height: 0.12, width: 0.019, activity: 0.46, lean: -0.008, openings: 2, direction: -0.42, spread: 0.66, jet: 0.58, pulseStrength: 0.78, pulseInterval: 620 },
  { x: 0.86, y: 0.85, height: 0.18, width: 0.026, activity: 0.78, lean: 0.026, openings: 3, direction: 0.38, spread: 0.86, jet: 0.98, pulseStrength: 0.58, pulseInterval: 390 },
  { x: 0.31, y: 0.85, height: 0.105, width: 0.024, activity: 0.42, lean: -0.003, openings: 2, direction: 0.08, spread: 1.35, jet: 0.42, pulseStrength: 0.28, pulseInterval: 760 }
];

const DEEP_SEA_VENT_GEOMETRIES: VentGeometry[] = DEEP_SEA_VENT_VISUALS.vents.map((vent) => ({
  x: vent.x,
  y: vent.baseY,
  height: vent.height,
  width: vent.radius,
  activity: vent.activity,
  lean: vent.lean,
  openings: vent.openings,
  direction: vent.direction,
  spread: vent.spread,
  jet: vent.jet,
  pulseStrength: vent.pulseStrength,
  pulseInterval: vent.pulseInterval
}));

const TERRAIN_FEATURES: TerrainFeature[] = [
  { type: "ridge", x: 0.18, y: 0.77, rx: 0.18, ry: 0.06, strength: 0.9, angle: -0.18 },
  { type: "ridge", x: 0.42, y: 0.735, rx: 0.21, ry: 0.052, strength: 0.82, angle: 0.1 },
  { type: "ridge", x: 0.72, y: 0.755, rx: 0.24, ry: 0.058, strength: 0.86, angle: 0.18 },
  { type: "basin", x: 0.5, y: 0.895, rx: 0.2, ry: 0.105, strength: 1.05, angle: 0 },
  { type: "basin", x: 0.19, y: 0.91, rx: 0.12, ry: 0.076, strength: 0.72, angle: 0 },
  { type: "basin", x: 0.79, y: 0.91, rx: 0.15, ry: 0.084, strength: 0.78, angle: 0 },
  { type: "basin", x: 0.62, y: 0.93, rx: 0.105, ry: 0.055, strength: 0.58, angle: 0 },
  { type: "channel", x: 0.36, y: 0.76, rx: 0.05, ry: 0.24, strength: 1.0, angle: -0.36 },
  { type: "channel", x: 0.53, y: 0.745, rx: 0.052, ry: 0.24, strength: 0.92, angle: 0.12 },
  { type: "channel", x: 0.69, y: 0.775, rx: 0.046, ry: 0.19, strength: 0.72, angle: 0.4 },
  { type: "channel", x: 0.84, y: 0.79, rx: 0.038, ry: 0.15, strength: 0.66, angle: -0.28 },
  { type: "boulder", x: 0.12, y: 0.84, rx: 0.08, ry: 0.06, strength: 0.86, angle: -0.12 },
  { type: "boulder", x: 0.34, y: 0.81, rx: 0.065, ry: 0.048, strength: 0.72, angle: 0.22 },
  { type: "boulder", x: 0.57, y: 0.88, rx: 0.1, ry: 0.066, strength: 0.96, angle: 0.12 },
  { type: "boulder", x: 0.88, y: 0.845, rx: 0.085, ry: 0.058, strength: 0.76, angle: 0.08 },
  { type: "overhang", x: 0.28, y: 0.725, rx: 0.16, ry: 0.055, strength: 0.86, angle: -0.2 },
  { type: "overhang", x: 0.7, y: 0.725, rx: 0.18, ry: 0.05, strength: 0.78, angle: 0.16 },
  { type: "overhang", x: 0.52, y: 0.78, rx: 0.13, ry: 0.044, strength: 0.62, angle: 0.02 },
  { type: "alcove", x: 0.21, y: 0.835, rx: 0.11, ry: 0.092, strength: 0.9, angle: -0.08 },
  { type: "alcove", x: 0.76, y: 0.845, rx: 0.125, ry: 0.096, strength: 0.86, angle: 0.1 },
  { type: "alcove", x: 0.58, y: 0.805, rx: 0.095, ry: 0.068, strength: 0.68, angle: 0.16 },
  { type: "eddy", x: 0.31, y: 0.6, rx: 0.14, ry: 0.13, strength: 0.62, angle: 1 },
  { type: "eddy", x: 0.61, y: 0.56, rx: 0.16, ry: 0.14, strength: -0.58, angle: -1 },
  { type: "eddy", x: 0.79, y: 0.68, rx: 0.11, ry: 0.11, strength: -0.48, angle: -0.6 },
  { type: "eddy", x: 0.46, y: 0.78, rx: 0.1, ry: 0.085, strength: 0.38, angle: 0.7 },
  { type: "remnant", x: 0.26, y: 0.76, rx: 0.035, ry: 0.12, strength: 0.62, angle: -0.32 },
  { type: "remnant", x: 0.44, y: 0.78, rx: 0.03, ry: 0.105, strength: 0.5, angle: 0.2 },
  { type: "remnant", x: 0.64, y: 0.795, rx: 0.028, ry: 0.095, strength: 0.42, angle: -0.18 },
  { type: "remnant", x: 0.86, y: 0.78, rx: 0.034, ry: 0.115, strength: 0.54, angle: 0.24 }
];

const EDDY_ZONES: EddyZone[] = [
  { x: 0.25, y: 0.62, radius: 0.16, strength: 0.55, phase: 0.4 },
  { x: 0.42, y: 0.55, radius: 0.15, strength: -0.46, phase: 2.1 },
  { x: 0.62, y: 0.58, radius: 0.18, strength: 0.5, phase: 4.2 },
  { x: 0.78, y: 0.7, radius: 0.12, strength: -0.56, phase: 5.3 },
  { x: 0.5, y: 0.8, radius: 0.13, strength: 0.42, phase: 1.6 },
  { x: 0.34, y: 0.78, radius: 0.11, strength: -0.34, phase: 3.4 },
  { x: 0.86, y: 0.64, radius: 0.1, strength: 0.36, phase: 6.1 }
];

const MOVEMENT_COLOR = "#ffb45f";
const RHYTHMIC_MOVEMENT_COLOR = "#63d8ff";
const CARNIVORE_COLOR = "#d83a7c";
const PARASITE_COLOR = "#66ff91";
const NORMAL_CELL_COLOR = "#b8fff0";
const MEMBRANE_POINT_COUNT = 16;
const FLAGELLUM_FORCE_STEP = 0.02;
const MIN_FLAGELLUM_FORCE = 0.01;
const MAX_FLAGELLUM_FORCE = 0.4;
const MAX_PULSE_PATTERN_LENGTH = 20;
const DEFAULT_PROTOCELL_BUOYANCY = 0.5;
const MIN_PROTOCELL_SINK_RATE = 0.035;
const MAX_PROTOCELL_SINK_RATE = 0.21;
const BUOYANCY_MUTATION_STEP = 0.03;
const INNOVATION_WEIGHTS: Array<{ type: "movement" | "carnivorous" | "rhythmicBeating" | "parasitism"; weight: number }> = [
  { type: "movement", weight: 0.8 },
  { type: "rhythmicBeating", weight: 0.18 },
  { type: "parasitism", weight: 0.006 },
  { type: "carnivorous", weight: 0.002 }
];
const USE_LEGACY_DIRECT_RENDER = false;
const ENABLE_IMAGE_BACKGROUND_ANCHOR_DEBUG = false;
const COLOR_CACHE_LIMIT = 2_048;
const BACKGROUND_IMAGE_CACHE_LIMIT = 6;
const BACKGROUND_DIAGNOSTIC_CACHE_LIMIT = 32;

type SnapshotRenderOptions = {
  drawInteractiveOverlays?: boolean;
  entityScale?: number;
  debugEntityMarkers?: boolean;
  useLiveReferences?: boolean;
  lowPowerMode?: boolean;
  simpleEntityMode?: boolean;
};

type SnapshotHabitatSample = {
  kind: SnapshotHabitatZoneKind;
  id: string;
  flowMultiplier: number;
  vx: number;
  vy: number;
};

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private dpr = Math.min(window.devicePixelRatio || 1, 2);
  private width = 0;
  private height = 0;
  private tileWidth = 1;
  private tileHeight = 1;
  private flowField: FlowField = {
    width: 120,
    height: 70,
    vx: new Float32Array(120 * 70),
    vy: new Float32Array(120 * 70)
  };
  private vents: FlowVent[] = VENTS.map((vent, index) => ({
    id: index + 1,
    x: vent.x,
    y: vent.y - vent.height,
    radius: vent.width,
    activity: vent.activity,
    targetActivity: vent.activity,
    pulseTimer: 0,
    pulseStrength: 0,
    phase: index * 1.73
  }));
  private ventTargetTimers = VENTS.map((vent, index) => vent.pulseInterval * 0.45 + index * 37);
  private chemicalParticles: ChemicalParticle[] = [];
  private nextChemicalParticleId = 1;
  private readonly depositCellCount = 160;
  private readonly settledParticleCompactionStart = 700;
  private readonly depositUptakeRate = 0.022;
  private readonly freshFoodTicks = 240;
  private readonly foodWeightTransitionTicks = 420;
  private depositCells: DepositCell[] = Array.from({ length: this.depositCellCount }, () => ({ amount: 0 }));
  private chemicalEmitBudgets = VENTS.map(() => 0);
  private readonly foodGridCellSize = 24;
  private foodGridCols = 1;
  private foodGridRows = 1;
  private foodSpatialGrid = new Map<number, number[]>();
  private consumedFoodThisFrame = 0;
  private readonly protocellGridCellSize = 34;
  private protocellGridCols = 1;
  private protocellGridRows = 1;
  private protocellSpatialGrid = new Map<number, number[]>();
  private showChemicalParticles = true;
  private protocells: Protocell[] = [];
  private snapshotSpecies: Record<string, SnapshotSpeciesRecord> = {};
  private snapshotDominantSpeciesId: string | undefined;
  private snapshotHabitatZones: SnapshotHabitatZone[] = [];
  private snapshotFoodClouds: SnapshotFoodCloud[] = [];
  private snapshotFoodEmitters: SnapshotFoodEmitter[] = [];
  private snapshotBottomSeeps: SnapshotBottomSeepEmitter[] = [];
  private snapshotChemicalHaze: SnapshotChemicalHazeField | undefined;
  private snapshotSettings: SnapshotSettings | undefined;
  private inspectionProtocells: Protocell[] | null = null;
  private inspectionChemicalParticles: ChemicalParticle[] | null = null;
  private inspectionDepositCells: DepositCell[] | null = null;
  private inspectionFlowField: FlowField | null = null;
  private readonly backgroundImages = new Map<string, HTMLImageElement>();
  private readonly failedBackgroundImages = new Set<string>();
  private readonly loggedBackgroundImages = new Set<string>();
  private readonly loggedImageBackgroundDiagnostics = new Set<string>();
  private nextProtocellId = 1;
  private nextProtocellLineageId = 1;
  private protocellReplications = 0;
  private protocellDeaths = 0;
  private predationEvents = 0;
  private featureGainEvents = 0;
  private featureLossEvents = 0;
  private evolutionaryJumpEvents = 0;
  private upgradeParticles: UpgradeParticle[] = [];
  private nextUpgradeParticleId = 1;
  private readonly founderProtocellSize = 3.7;
  private readonly minProtocellSize = 2.25;
  private readonly maxProtocellSize = 7.4;
  private readonly protocellGrowthStep = 1.1;
  private readonly replicationFoodTarget = 3;
  private readonly founderProtocellEnergy = 3;
  private readonly maxProtocellEnergy = 6;
  private readonly passiveEnergyDecay = 1 / (60 * 60 * 5);
  private readonly carnivoreEnergyDecayMultiplier = 12;
  private readonly movementImpulseScale = 18;
  private detailedProtocellRenderLimit = 1200;
  private simpleProtocellRenderLimit = 4_000;
  private readonly populationCanvas = document.createElement("canvas");
  private populationCtx: CanvasRenderingContext2D | null = null;
  private populationImageData: ImageData | null = null;
  private populationScale = 1;
  private readonly colorCache = new Map<string, { r: number; g: number; b: number }>();
  private readonly colorHexCache = new Map<number, string>();
  private readonly foodFlowScratch = { vx: 0, vy: 0 };
  private readonly offscreenFoodFlowScratch = { vx: 0, vy: 0 };
  private readonly upgradeFlowScratch = { vx: 0, vy: 0 };
  private readonly protocellFlowScratch = { vx: 0, vy: 0 };
  private readonly spyglassFlowScratch = { vx: 0, vy: 0 };
  private showFlowDebug = false;
  private readonly volcanicEventDuration = 250;
  private volcanicEventTimer = 0;
  private oceanSwell = 0.34;
  private oceanSwellTarget = 0.46;
  private oceanSwellTimer = 260;
  private oceanSwellManualFrames = 0;
  private oceanSwellPhase = Math.random() * Math.PI * 2;
  private flowFrame = 0;
  private bottomCurrentStrength = 1;
  private eddyStrength = 1;
  private foodFlowCoupling = 1;
  private cellFlowCoupling = 0.28;
  private ventOutput = 1;
  private offscreenFoodInflow = 0;
  private offscreenFoodBudget = 0;
  private denseFoodFraction = 0.25;
  private featureMutationChance = 0.008;
  private baseMutationRate = 0.18;
  private substrateSurfaceCache = new Float32Array(0);
  private magnifierEnabled = false;
  private magnifierX = 0;
  private magnifierY = 0;
  private readonly magnifierRadius = 132;
  private readonly magnifierZoom = 4.4;
  private readonly magnifierMaxDetailedCells = 900;
  private spyglassEnabled = false;
  private spyglassX = 0;
  private spyglassY = 0;
  private hoveredProtocellId: number | null = null;
  private pinnedProtocellId: number | null = null;
  private pinnedSnapshot: CellSnapshot | null = null;
  private simpleEntityRenderMode = false;

  constructor(private canvas: HTMLCanvasElement, private rendererOptions: RendererOptions = {}) {
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Canvas 2D context is unavailable.");
    this.ctx = ctx;
    this.populationCtx = this.populationCanvas.getContext("2d", { alpha: true });
    this.resize();
  }

  resize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const measuredWidth = Math.round(rect.width || this.canvas.clientWidth || 0);
    const measuredHeight = Math.round(rect.height || this.canvas.clientHeight || 0);
    const viewportWidth = Math.max(1, Math.round(window.innerWidth || measuredWidth || 1));
    const viewportHeight = Math.max(1, Math.round(window.innerHeight || measuredHeight || 1));
    const isWorldCanvas = this.canvas.id === "world";
    const forceLandscape = isWorldCanvas && document.body.classList.contains("phone-landscape-mode") && viewportHeight > viewportWidth;
    const useViewportSize = this.canvas.id === "world" && (measuredWidth < 32 || measuredHeight < 32);
    const clientWidth = forceLandscape ? viewportHeight : useViewportSize ? viewportWidth : measuredWidth || viewportWidth;
    const clientHeight = forceLandscape ? viewportWidth : useViewportSize ? viewportHeight : measuredHeight || viewportHeight;
    this.width = Math.max(1, clientWidth);
    this.height = Math.max(1, clientHeight);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    if (isWorldCanvas && forceLandscape) {
      this.canvas.style.width = `${viewportHeight}px`;
      this.canvas.style.height = `${viewportWidth}px`;
      this.canvas.style.transformOrigin = "top left";
      this.canvas.style.transform = "rotate(90deg) translateY(-100%)";
    } else {
      this.canvas.style.width = isWorldCanvas ? "100vw" : `${this.width}px`;
      this.canvas.style.height = isWorldCanvas ? "100vh" : `${this.height}px`;
      this.canvas.style.transformOrigin = "";
      this.canvas.style.transform = "";
    }
    this.resetRenderState();
    this.ctx.clearRect(0, 0, this.width, this.height);
    this.tileWidth = this.width / GRID_WIDTH;
    this.tileHeight = this.height / GRID_HEIGHT;
    this.rebuildSubstrateSurfaceCache();
    this.resizePopulationBuffer();
    if (this.magnifierX === 0 && this.magnifierY === 0) {
      this.magnifierX = this.width * 0.58;
      this.magnifierY = this.height * 0.46;
    }
  }

  private beginFrame(): void {
    const resettableContext = this.ctx as CanvasRenderingContext2D & { reset?: () => void };
    if (typeof resettableContext.reset === "function") {
      resettableContext.reset();
    } else {
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.globalAlpha = 1;
      this.ctx.globalCompositeOperation = "source-over";
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }

    this.resetRenderState();
    this.ctx.clearRect(0, 0, this.width, this.height);
  }

  private resetRenderState(): void {
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.ctx.globalAlpha = 1;
    this.ctx.globalCompositeOperation = "source-over";
    this.ctx.filter = "none";
    this.ctx.shadowBlur = 0;
    this.ctx.shadowColor = "rgba(0, 0, 0, 0)";
    this.ctx.shadowOffsetX = 0;
    this.ctx.shadowOffsetY = 0;
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.lineCap = "butt";
    this.ctx.lineJoin = "miter";
    this.ctx.lineDashOffset = 0;
    this.ctx.setLineDash([]);
    this.ctx.textAlign = "start";
    this.ctx.textBaseline = "alphabetic";
  }

  render(_world: Tile[], _organisms: Organism[], _event: WorldEvent, frame: number, options: RenderOptions): void {
    this.updateMatureAbiogenesis(frame, options.paused);
    if (USE_LEGACY_DIRECT_RENDER) {
      this.renderLegacyDirect(frame);
      return;
    }

    const snapshot = this.getCurrentAbiogenesisSnapshot({
      includeFlowField: false,
      includeStats: false,
      includeSettings: false
    });
    this.renderAbiogenesisSnapshot(snapshot, { drawInteractiveOverlays: true });
  }

  updateMatureAbiogenesis(frame: number, paused: boolean): void {
    if (paused) return;

    this.updateOceanSwell(frame);
    this.updateVentActivity(frame);
    this.updateFlowField(frame);
    this.updateChemicalParticles();
    this.buildFoodSpatialGrid();
    this.buildProtocellSpatialGrid();
    this.updateUpgradeParticles();
    this.updateProtocells();
    if (this.volcanicEventTimer > 0) this.volcanicEventTimer -= 1;
  }

  private renderLegacyDirect(frame: number): void {
    this.inspectionProtocells = null;
    this.inspectionChemicalParticles = null;
    this.inspectionDepositCells = null;
    this.inspectionFlowField = null;
    this.beginFrame();
    this.drawTankBackground(frame);
    this.drawLightRays(frame);
    this.drawCurrentLines(frame);
    this.drawSuspendedParticles(frame);
    this.drawVentPlumes(frame);
    this.drawBottomTerrain(frame);
    this.drawVentField(frame);
    this.drawVentSpew(frame);
    this.drawFoodDeposits(frame);
    this.drawChemicalParticles(frame);
    this.drawUpgradeParticles(frame);
    this.drawProtocells(frame);
    this.drawSpyglassHighlights();
    this.drawMagnifier(frame);
    this.drawFlowDebug();
    this.drawGlassOverlay(frame);
    this.drawObservationVignette();
  }

  getCurrentAbiogenesisSnapshot(options: AbiogenesisSnapshotOptions = {}): AbiogenesisRenderSnapshot {
    return {
      vents: options.includeVents === false ? [] : this.createVentSnapshot(),
      foodEmitters: [],
      bottomSeeps: [],
      foodParticles: options.includeFoodParticles === false ? [] : this.chemicalParticles.map((particle) => this.cloneChemicalParticleForSnapshot(particle)),
      foodClouds: [],
      deposits: options.includeDeposits === false ? [] : this.depositCells.map((deposit) => this.cloneDepositForSnapshot(deposit)),
      protocells: options.includeProtocells === false ? [] : this.protocells.map((protocell) => this.cloneProtocellForSnapshot(protocell)),
      upgradeParticles: options.includeUpgradeParticles === false ? [] : this.upgradeParticles.map((upgrade) => this.cloneUpgradeParticleForSnapshot(upgrade)),
      chemicalHaze: undefined,
      flowField: options.includeFlowField === false ? undefined : this.createFlowFieldSnapshot(),
      stats: options.includeStats === false ? undefined : this.createStatsSnapshot(),
      settings: options.includeSettings === false ? undefined : this.createSettingsSnapshot(),
      time: this.flowFrame
    };
  }

  validateCurrentSnapshot(): SnapshotValidationResult {
    const snapshot = this.getCurrentAbiogenesisSnapshot();
    const warnings: string[] = [];
    const counts = {
      liveProtocells: this.protocells.length,
      snapshotProtocells: snapshot.protocells.length,
      liveFood: this.chemicalParticles.length,
      snapshotFood: snapshot.foodParticles.length,
      liveDeposits: this.depositCells.length,
      snapshotDeposits: snapshot.deposits.length,
      liveVents: this.vents.length,
      snapshotVents: snapshot.vents.length,
      liveUpgradeParticles: this.upgradeParticles.length,
      snapshotUpgradeParticles: snapshot.upgradeParticles.length
    };

    this.warnIfCountDiffers(warnings, "protocells", counts.liveProtocells, counts.snapshotProtocells);
    this.warnIfCountDiffers(warnings, "food particles", counts.liveFood, counts.snapshotFood);
    this.warnIfCountDiffers(warnings, "deposits", counts.liveDeposits, counts.snapshotDeposits);
    this.warnIfCountDiffers(warnings, "vents", counts.liveVents, counts.snapshotVents);
    this.warnIfCountDiffers(warnings, "upgrade particles", counts.liveUpgradeParticles, counts.snapshotUpgradeParticles);

    const firstProtocell = snapshot.protocells[0];
    if (firstProtocell) {
      if (!Number.isFinite(firstProtocell.id)) warnings.push("First snapshot protocell is missing a finite id.");
      if (!Number.isFinite(firstProtocell.x) || !Number.isFinite(firstProtocell.y)) warnings.push("First snapshot protocell is missing finite coordinates.");
      if (!Number.isFinite(firstProtocell.size)) warnings.push("First snapshot protocell is missing a finite size.");
      if (!firstProtocell.features || typeof firstProtocell.features !== "object") warnings.push("First snapshot protocell is missing features.");
      if (!Array.isArray(firstProtocell.membrane)) warnings.push("First snapshot protocell is missing membrane data.");
      if (!firstProtocell.morphology || typeof firstProtocell.morphology !== "object") warnings.push("First snapshot protocell is missing morphology data.");
    }

    const firstFood = snapshot.foodParticles[0];
    if (firstFood) {
      if (!Number.isFinite(firstFood.id)) warnings.push("First snapshot food particle is missing a finite id.");
      if (!Number.isFinite(firstFood.x) || !Number.isFinite(firstFood.y)) warnings.push("First snapshot food particle is missing finite coordinates.");
      if (!Number.isFinite(firstFood.energy)) warnings.push("First snapshot food particle is missing finite energy.");
      if (typeof firstFood.settled !== "boolean") warnings.push("First snapshot food particle is missing settled state.");
    }

    const firstVent = snapshot.vents[0];
    if (firstVent) {
      if (!Number.isFinite(firstVent.id)) warnings.push("First snapshot vent is missing a finite id.");
      if (!Number.isFinite(firstVent.x) || !Number.isFinite(firstVent.y)) warnings.push("First snapshot vent is missing finite coordinates.");
      if (!Number.isFinite(firstVent.activity)) warnings.push("First snapshot vent is missing finite activity.");
    }

    if (!snapshot.flowField) {
      warnings.push("Snapshot is missing flowField.");
    } else {
      const expectedLength = snapshot.flowField.width * snapshot.flowField.height;
      if (snapshot.flowField.vx.length !== expectedLength || snapshot.flowField.vy.length !== expectedLength) {
        warnings.push("Snapshot flowField array lengths do not match width * height.");
      }
    }

    return { ok: warnings.length === 0, warnings, counts };
  }

  renderAbiogenesisSnapshot(snapshot: AbiogenesisRenderSnapshot, options: SnapshotRenderOptions = {}): void {
    this.beginFrame();
    const frame = Math.round(snapshot.time ?? this.flowFrame);
    const lowPowerMode = Boolean(options.lowPowerMode);
    const previousSimpleEntityRenderMode = this.simpleEntityRenderMode;
    this.simpleEntityRenderMode = Boolean(options.simpleEntityMode);
    this.flowFrame = frame;
    this.snapshotSpecies = snapshot.species ?? {};
    this.snapshotDominantSpeciesId = snapshot.dominantSpeciesId;
    this.snapshotHabitatZones = snapshot.habitatZones ?? [];
    this.snapshotFoodClouds = snapshot.foodClouds ?? [];
    this.snapshotFoodEmitters = snapshot.foodEmitters ?? [];
    this.snapshotBottomSeeps = snapshot.bottomSeeps ?? [];
    this.snapshotChemicalHaze = snapshot.chemicalHaze;
    this.snapshotSettings = snapshot.settings;
    this.inspectionProtocells = snapshot.protocells as unknown as Protocell[];
    this.inspectionChemicalParticles = snapshot.foodParticles as unknown as ChemicalParticle[];
    this.inspectionDepositCells = snapshot.deposits as unknown as DepositCell[];
    this.inspectionFlowField = snapshot.flowField ? (snapshot.flowField as unknown as FlowField) : null;
    try {
      this.withSnapshotDrawState(snapshot, options, () => {
        if (this.isImageBackgroundEnvironment()) {
          this.renderImageBackgroundSnapshot(frame, options);
          return;
        }

        this.drawTankBackground(frame);
        if (!lowPowerMode) {
          this.drawLightRays(frame);
          this.drawCurrentLines(frame);
          this.drawSuspendedParticles(frame);
          this.drawVentPlumes(frame);
        }
        if (!this.isImageBackgroundEnvironment()) this.drawBottomTerrain(frame);
        if (this.isEnvironmentVariant("deepSeaVentVisuals") && !this.simpleEntityRenderMode) this.drawDeepSeaEnergyFissures(frame);
        if (!this.isImageBackgroundEnvironment() && !this.simpleEntityRenderMode) this.drawHabitatHints(frame);
        if (!lowPowerMode && (this.isEnvironmentVariant("deepSeaVentVisuals") || this.isImageBackgroundEnvironment())) this.drawDeepSeaVentColumns(frame);
        if (!this.isImageBackgroundEnvironment()) this.drawVentField(frame);
        if (!lowPowerMode) this.drawChemicalHaze(frame);
        if (!this.simpleEntityRenderMode) {
          this.drawFoodEmitters(frame);
          this.drawBottomSeeps(frame);
          this.drawVentSpew(frame);
          this.drawFoodDeposits(frame);
          this.drawFoodClouds(frame);
          this.drawChemicalParticles(frame);
          this.drawUpgradeParticles(frame);
        } else {
          this.drawChemicalParticles(frame);
        }
        this.drawProtocells(frame);
        if (options.debugEntityMarkers) this.drawSnapshotDebugEntityMarkers();
        if (options.drawInteractiveOverlays) {
          this.drawSpyglassHighlights();
          this.drawMagnifier(frame);
        }
        this.drawFlowDebug();
        if (!lowPowerMode) {
          this.drawGlassOverlay(frame);
          this.drawObservationVignette();
        }
      });
    } finally {
      this.simpleEntityRenderMode = previousSimpleEntityRenderMode;
    }
  }

  private renderImageBackgroundSnapshot(frame: number, options: SnapshotRenderOptions): void {
    const lowPowerMode = Boolean(options.lowPowerMode);
    this.resetRenderState();
    this.drawImageEnvironmentBackground(frame);

    if (!lowPowerMode) {
      this.resetRenderState();
      this.drawCurrentLines(frame);
      this.drawSuspendedParticles(frame);
      if (this.snapshotSettings?.chemicalHazeEnabled !== false) {
        const plumeOpacity = this.clamp((this.snapshotSettings?.chemicalHazeRenderOpacity ?? 0.18) * 0.62, 0.045, 0.14);
        this.drawHydrothermalHazePlumes(frame, plumeOpacity);
      }
      this.drawChemicalHaze(frame, 0.58);
    }

    this.resetRenderState();
    if (!this.simpleEntityRenderMode) {
      this.drawImageEnvironmentEmitterActivity(frame, lowPowerMode ? 0.42 : 0.68);
      this.drawBottomSeeps(frame, lowPowerMode ? 0.38 : 0.58);
      if (!lowPowerMode) this.drawVentSpew(frame, 0.42);
      this.resetRenderState();
      this.drawFoodDeposits(frame);
      this.drawFoodClouds(frame, lowPowerMode ? 0.42 : 0.62);
      this.drawChemicalParticles(frame);
      this.resetRenderState();
      this.drawUpgradeParticles(frame);
      this.resetRenderState();
    } else {
      this.drawChemicalParticles(frame);
      this.resetRenderState();
    }
    this.drawProtocells(frame);
    if (!lowPowerMode) {
      this.resetRenderState();
      this.drawImageEnvironmentForeground();
    }
    if (ENABLE_IMAGE_BACKGROUND_ANCHOR_DEBUG) {
      this.resetRenderState();
      this.drawImageBackgroundAnchorDebug();
    }
    if (options.debugEntityMarkers) this.drawSnapshotDebugEntityMarkers();
    if (options.drawInteractiveOverlays) {
      this.resetRenderState();
      this.drawSpyglassHighlights();
      this.drawMagnifier(frame);
    }
    this.resetRenderState();
    this.drawFlowDebug();
  }

  sampleFlow(x: number, y: number): { vx: number; vy: number } {
    return this.sampleFlowInto(x, y, { vx: 0, vy: 0 });
  }

  private sampleFlowInto(x: number, y: number, out: { vx: number; vy: number }, field: FlowField = this.flowField): { vx: number; vy: number } {
    const fx = this.clamp((x / Math.max(1, this.width)) * (field.width - 1), 0, field.width - 1);
    const fy = this.clamp((y / Math.max(1, this.height)) * (field.height - 1), 0, field.height - 1);
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(field.width - 1, x0 + 1);
    const y1 = Math.min(field.height - 1, y0 + 1);
    const tx = fx - x0;
    const ty = fy - y0;
    const i00 = y0 * field.width + x0;
    const i10 = y0 * field.width + x1;
    const i01 = y1 * field.width + x0;
    const i11 = y1 * field.width + x1;
    const vx0 = field.vx[i00] * (1 - tx) + field.vx[i10] * tx;
    const vx1 = field.vx[i01] * (1 - tx) + field.vx[i11] * tx;
    const vy0 = field.vy[i00] * (1 - tx) + field.vy[i10] * tx;
    const vy1 = field.vy[i01] * (1 - tx) + field.vy[i11] * tx;
    out.vx = vx0 * (1 - ty) + vx1 * ty;
    out.vy = vy0 * (1 - ty) + vy1 * ty;
    this.addDirectSwellFlow(x, y, out);
    const habitat = this.sampleSnapshotHabitat(x, y);
    out.vx = this.clamp(out.vx * habitat.flowMultiplier + habitat.vx, -0.5, 0.5);
    out.vy = this.clamp(out.vy * habitat.flowMultiplier + habitat.vy, -0.78, 0.22);
    return out;
  }

  private sampleSnapshotHabitat(x: number, y: number): SnapshotHabitatSample {
    let flowMultiplier = 1;
    let vx = 0;
    let vy = 0;
    let dominantKind: SnapshotHabitatZoneKind = "openWater";
    let dominantId = "open_water";
    let strongestInfluence = 0;
    const radiusScale = Math.min(this.width, this.height);

    for (const zone of this.snapshotHabitatZones) {
      const cx = zone.x * this.width;
      const cy = zone.y * this.height;
      const radius = Math.max(1, zone.radius * radiusScale);
      const dx = x - cx;
      const dy = y - cy;
      const distance = Math.hypot(dx, dy);
      if (distance >= radius) continue;

      const raw = 1 - distance / radius;
      const influence = raw * raw * (3 - 2 * raw);
      if (influence > strongestInfluence) {
        strongestInfluence = influence;
        dominantKind = zone.kind;
        dominantId = zone.id;
      }

      if (zone.flowMultiplier !== undefined) flowMultiplier += (zone.flowMultiplier - 1) * influence;
      if (zone.channelStrength && zone.channelDirection !== undefined) {
        vx += Math.cos(zone.channelDirection) * zone.channelStrength * influence;
        vy += Math.sin(zone.channelDirection) * zone.channelStrength * influence;
      }
      if (zone.swirlStrength && distance > 0.001) {
        const pulse = 0.78 + Math.sin(this.flowFrame * 0.006 + zone.x * 17 + zone.y * 11) * 0.22;
        const spin = zone.swirlStrength * influence * pulse;
        vx += (-dy / distance) * spin;
        vy += (dx / distance) * spin * 0.85;
      }
    }

    return {
      kind: dominantKind,
      id: dominantId,
      flowMultiplier: this.clamp(flowMultiplier, 0.38, 1.55),
      vx,
      vy
    };
  }

  private createVentSnapshot(): SnapshotVent[] {
    return this.vents.map((vent) => {
      const geometry = VENTS[vent.id - 1];
      return {
        id: vent.id,
        x: vent.x * this.width,
        y: vent.y * this.height,
        radius: vent.radius * this.width,
        activity: vent.activity,
        targetActivity: vent.targetActivity,
        pulseTimer: vent.pulseTimer,
        pulseStrength: vent.pulseStrength,
        phase: vent.phase,
        direction: geometry?.direction ?? 0,
        spread: geometry?.spread ?? 1,
        jet: geometry?.jet ?? 1
      };
    });
  }

  private warnIfCountDiffers(warnings: string[], label: string, live: number, snapshot: number): void {
    if (live !== snapshot) warnings.push(`Snapshot ${label} count ${snapshot} does not match live count ${live}.`);
  }

  private withSnapshotDrawState(snapshot: AbiogenesisRenderSnapshot, options: SnapshotRenderOptions, draw: () => void): void {
    const liveVents = this.vents;
    const liveChemicalParticles = this.chemicalParticles;
    const liveDepositCells = this.depositCells;
    const liveProtocells = this.protocells;
    const liveUpgradeParticles = this.upgradeParticles;
    const liveFlowField = this.flowField;
    const liveHabitatZones = this.snapshotHabitatZones;

    try {
      const entityScale = this.clamp(options.entityScale ?? 1, 0.25, 8);
      const useLiveReferences = Boolean(options.useLiveReferences) && entityScale === 1;
      const sourceWidth = Math.max(1, snapshot.settings?.worldWidth ?? this.width);
      const sourceHeight = Math.max(1, snapshot.settings?.worldHeight ?? this.height);
      const coordinateScaleX = this.width / sourceWidth;
      const coordinateScaleY = this.height / sourceHeight;

      if (useLiveReferences) {
        this.vents = snapshot.vents as unknown as FlowVent[];
        this.chemicalParticles = snapshot.foodParticles as unknown as ChemicalParticle[];
        this.depositCells = snapshot.deposits as unknown as DepositCell[];
        this.protocells = snapshot.protocells as unknown as Protocell[];
        this.upgradeParticles = snapshot.upgradeParticles as unknown as UpgradeParticle[];
        if (snapshot.flowField) this.flowField = snapshot.flowField as unknown as FlowField;
      } else {
        this.vents = snapshot.vents.map((vent) => this.cloneSnapshotVentForDraw(vent, sourceWidth, coordinateScaleY));
        this.chemicalParticles = snapshot.foodParticles.map((particle) =>
          this.cloneSnapshotChemicalParticleForDraw(particle, entityScale, coordinateScaleX, coordinateScaleY)
        );
        this.depositCells = snapshot.deposits.map((deposit) => this.cloneSnapshotDepositForDraw(deposit));
        this.protocells = snapshot.protocells.map((protocell) =>
          this.cloneSnapshotProtocellForDraw(protocell, entityScale, coordinateScaleX, coordinateScaleY)
        );
        this.upgradeParticles = snapshot.upgradeParticles.map((upgrade) =>
          this.cloneSnapshotUpgradeParticleForDraw(upgrade, entityScale, coordinateScaleX, coordinateScaleY)
        );
        if (snapshot.flowField) this.flowField = this.cloneSnapshotFlowFieldForDraw(snapshot.flowField);
      }
      draw();
    } finally {
      this.vents = liveVents;
      this.chemicalParticles = liveChemicalParticles;
      this.depositCells = liveDepositCells;
      this.protocells = liveProtocells;
      this.upgradeParticles = liveUpgradeParticles;
      this.flowField = liveFlowField;
      this.snapshotHabitatZones = liveHabitatZones;
    }
  }

  private cloneSnapshotVentForDraw(vent: SnapshotVent, sourceWidth: number, coordinateScaleY: number): FlowVent {
    return {
      id: vent.id,
      x: this.clamp(vent.x / Math.max(1, sourceWidth), 0, 1),
      y: this.clamp((vent.y * coordinateScaleY) / Math.max(1, this.height), 0, 1),
      radius: this.clamp(vent.radius / Math.max(1, sourceWidth), 0.001, 0.2),
      activity: vent.activity,
      targetActivity: vent.targetActivity,
      pulseTimer: vent.pulseTimer,
      pulseStrength: vent.pulseStrength,
      phase: vent.phase
    };
  }

  private cloneSnapshotFlowFieldForDraw(flowField: SnapshotFlowField): FlowField {
    return {
      width: flowField.width,
      height: flowField.height,
      vx: Float32Array.from(flowField.vx),
      vy: Float32Array.from(flowField.vy)
    };
  }

  private cloneSnapshotChemicalParticleForDraw(
    particle: SnapshotChemicalParticle,
    entityScale: number,
    coordinateScaleX: number,
    coordinateScaleY: number
  ): ChemicalParticle {
    return {
      id: particle.id,
      x: particle.x * coordinateScaleX,
      y: particle.y * coordinateScaleY,
      vx: particle.vx,
      vy: particle.vy,
      age: particle.age,
      energy: particle.energy,
      size: particle.size * entityScale,
      kind: particle.kind,
      buoyancy: particle.buoyancy,
      settlingSpeed: particle.settlingSpeed,
      flowCoupling: particle.flowCoupling,
      settled: particle.settled
    };
  }

  private cloneSnapshotDepositForDraw(deposit: SnapshotDepositCell): DepositCell {
    return { amount: deposit.amount };
  }

  private cloneSnapshotProtocellForDraw(
    protocell: SnapshotProtocell,
    entityScale: number,
    coordinateScaleX: number,
    coordinateScaleY: number
  ): Protocell {
    const scaledSize = protocell.size * entityScale;
    const scaledBaseSize = protocell.baseSize * entityScale;
    return {
      id: protocell.id,
      x: protocell.x * coordinateScaleX,
      y: protocell.y * coordinateScaleY,
      vx: protocell.vx,
      vy: protocell.vy,
      orientation: this.wrapAngle(Number.isFinite(protocell.orientation) ? protocell.orientation : protocell.features.movement?.headingOffset ?? 0),
      angularVelocity: Number.isFinite(protocell.angularVelocity) ? protocell.angularVelocity : 0,
      size: scaledSize,
      baseSize: scaledBaseSize,
      buoyancy: protocell.buoyancy,
      energy: protocell.energy,
      maxEnergy: Number.isFinite(protocell.maxEnergy) ? protocell.maxEnergy : this.maxProtocellEnergy,
      energyUnitsConsumed: protocell.energyUnitsConsumed,
      foodCount: protocell.foodCount,
      foodEatenSinceDivision: Number.isFinite(protocell.foodEatenSinceDivision) ? protocell.foodEatenSinceDivision : protocell.foodCount,
      generation: protocell.generation,
      lineageId: protocell.lineageId,
      speciesId: protocell.speciesId ?? "species_0",
      colorGenome: this.cloneColorGenome(protocell.colorGenome, protocell.lineageId),
      parasiteLevel: Math.max(0, Math.floor(protocell.parasiteLevel ?? 0)),
      parasiteResistance: Math.max(0, Math.floor(protocell.parasiteResistance ?? 0)),
      membrane: [...protocell.membrane],
      morphology: {
        ...protocell.morphology,
        captureRadius: protocell.morphology.captureRadius * entityScale
      },
      features: {
        movement: protocell.features.movement
          ? {
              flagella: protocell.features.movement.flagella.map((flagellum) => ({ ...flagellum })),
              interval: protocell.features.movement.interval,
              cooldown: protocell.features.movement.cooldown,
              mutationRate: protocell.features.movement.mutationRate,
              impulseFlash: protocell.features.movement.impulseFlash,
              rhythmicBeating: protocell.features.movement.rhythmicBeating ? { enabled: true } : undefined,
              pulseMode: protocell.features.movement.pulseMode,
              pulsePattern: [...protocell.features.movement.pulsePattern],
              patternIndex: protocell.features.movement.patternIndex,
              headingDrift: protocell.features.movement.headingDrift,
              pulseJitter: protocell.features.movement.pulseJitter,
              tumbleChance: protocell.features.movement.tumbleChance,
              headingOffset: protocell.features.movement.headingOffset,
              tumbleStrength: protocell.features.movement.tumbleStrength
            }
          : undefined,
        carnivorous: protocell.features.carnivorous ? this.createCarnivorousTrait(protocell.features.carnivorous) : undefined,
        cellWall: protocell.features.cellWall
          ? {
              level: protocell.features.cellWall.level,
              costMultiplier: this.armsRaceTraitCostMultiplier(protocell.features.cellWall)
            }
          : undefined,
        lyticBreach: protocell.features.lyticBreach
          ? {
              level: protocell.features.lyticBreach.level,
              costMultiplier: this.armsRaceTraitCostMultiplier(protocell.features.lyticBreach)
            }
          : undefined
      }
    };
  }

  private cloneSnapshotUpgradeParticleForDraw(
    upgrade: SnapshotUpgradeParticle,
    entityScale: number,
    coordinateScaleX: number,
    coordinateScaleY: number
  ): UpgradeParticle {
    return {
      id: upgrade.id,
      x: upgrade.x * coordinateScaleX,
      y: upgrade.y * coordinateScaleY,
      vx: upgrade.vx,
      vy: upgrade.vy,
      type: upgrade.type,
      color: upgrade.color,
      radius: upgrade.radius * entityScale,
      claimed: upgrade.claimed
    };
  }

  private createFlowFieldSnapshot(): SnapshotFlowField {
    return {
      width: this.flowField.width,
      height: this.flowField.height,
      vx: Array.from(this.flowField.vx),
      vy: Array.from(this.flowField.vy)
    };
  }

  private createSettingsSnapshot(): SnapshotSettings {
    return {
      environmentVariant: "classic",
      backgroundImagePath: IMAGE_BACKGROUND_ENVIRONMENT.backgroundImagePath,
      backgroundImageScale: 1,
      worldWidth: this.width,
      worldHeight: this.height,
      flowFieldWidth: this.flowField.width,
      flowFieldHeight: this.flowField.height,
      paused: false,
      simulationSpeedMultiplier: 1,
      maxSimStepsPerFrame: 25,
      ventOutput: this.ventOutput,
      offscreenFoodInflow: this.offscreenFoodInflow,
      denseFoodFraction: this.denseFoodFraction,
      oceanSwell: this.oceanSwell,
      bottomCurrentStrength: this.bottomCurrentStrength,
      eddyStrength: this.eddyStrength,
      foodFlowCoupling: this.foodFlowCoupling,
      cellFlowCoupling: this.cellFlowCoupling,
      evolutionaryJumpRate: this.featureMutationChance,
      baseMutationRate: this.baseMutationRate,
      replicationFoodTarget: this.replicationFoodTarget,
      founderProtocellEnergy: this.founderProtocellEnergy,
      maxProtocellEnergy: this.maxProtocellEnergy,
      passiveEnergyDecay: this.passiveEnergyDecay,
      carnivoreEnergyDecayMultiplier: 2,
      startingProtocellEnergy: this.founderProtocellEnergy,
      baseMetabolicRate: this.passiveEnergyDecay,
      foodEnergyValue: 12,
      foodToDivide: this.replicationFoodTarget,
      minEnergyToDivide: this.maxProtocellEnergy,
      divisionEnergyCost: 1,
      flagellumMaintenanceCost: 0.0015,
      movementImpulseCostMultiplier: 0.8,
      movementMinImpulseCost: 0.05,
      predatorMetabolicMultiplier: 2,
      predatorFixedMaintenanceCost: 0.003,
      predatorAttackCost: 2,
      predatorDigestionEfficiency: 0.55,
      predatorMinEnergyGain: 1,
      predatorDivisionCostMultiplier: 1.5,
      maxPredatorLevel: 5,
      predatorLevelEnergyCostIncrease: 0.5,
      predatorMinCostMultiplier: 0.3,
      predatorCostEfficiencyMutationStep: 0.04,
      predatorLevelUpChance: 0.04,
      predatorLevelDownChance: 0.04,
      maxCellWallLevel: 5,
      maxLyticBreachLevel: 5,
      cellWallDivisionCostPerLevel: 25,
      lyticBreachDivisionCostPerLevel: 25,
      cellWallMaintenanceCostPerLevel: 0.0015,
      lyticBreachMaintenanceCostPerLevel: 0.0015,
      armsRaceMinCostMultiplier: 0.7,
      armsRaceCostEfficiencyMutationStep: 0.04,
      cellWallInitialMutationChance: 0.002,
      cellWallLevelUpChance: 0.06,
      cellWallLevelDownChance: 0.06,
      lyticBreachInitialMutationChance: 0.002,
      lyticBreachLevelUpChance: 0.06,
      lyticBreachLevelDownChance: 0.06,
      failedPredationEnergyCost: 0.5,
      maxParasiteLevel: 3,
      maxParasiteResistance: 3,
      parasiteMaintenanceCostPerLevel: 0.0035,
      parasiteResistanceMaintenanceCostPerLevel: 0.0012,
      parasiteDivisionCostPerLevel: 18,
      parasiteResistanceDivisionCostPerLevel: 8,
      parasiteSiphonRate: 0.035,
      parasiteSiphonEfficiency: 0.65,
      parasiteMinHostEnergy: 3,
      parasiteLevelUpChance: 0.025,
      parasiteLevelDownChance: 0.04,
      parasiteResistanceInitialMutationChance: 0.002,
      parasiteResistanceLevelUpChance: 0.05,
      parasiteResistanceLevelDownChance: 0.05,
      foodCloudsEnabled: true,
      foodCloudActivationParticleCount: 3000,
      foodCloudMergeThreshold: 30,
      foodCloudMaxRadius: 80,
      foodCloudAbsorptionRate: 0.035,
      foodCloudFlowCoupling: 0.25,
      foodCloudDamping: 0.96,
      foodCloudDiffusionRate: 0.002,
      foodCloudMinEnergy: 1,
      foodCloudVisualSpeckles: 18,
      visibleFoodParticleBudget: 5000,
      secondaryEmittersEnabled: true,
      secondaryEmitterOutputMultiplier: 1,
      bottomSeepsEnabled: true,
      bottomSeepOutput: 1,
      chemicalHazeEnabled: true,
      chemicalHazeAbsorptionRate: 0.015,
      chemicalHazeDecayRate: 0.001,
      chemicalHazeDiffusionRate: 0.05,
      chemicalHazeRenderOpacity: 0.18,
      chemicalHazeVentFraction: 0.5,
      chemicalHazeSeepFraction: 0.7,
      speciesDivergenceThreshold: 1.5,
      speciesExtinctionGraceTicks: 300,
      speciesStatsUpdateInterval: 60,
      maxHistoryEvents: 500
    };
  }

  private createStatsSnapshot(): SnapshotStats {
    let floatyFoodCount = 0;
    let denseFoodCount = 0;
    let settledFoodCount = 0;
    let activeFoodCount = 0;
    let movementCellCount = 0;
    let rhythmicMovementCellCount = 0;
    let carnivorousCellCount = 0;
    let flagellaCount = 0;
    let movementForce = 0;
    let movementInterval = 0;
    let buoyancyTotal = 0;
    let minBuoyancy = 1;
    let maxBuoyancy = 0;
    let energyTotal = 0;
    let foodProgressTotal = 0;
    let starvingCellCount = 0;
    let predatorEnergyTotal = 0;
    let movementEnergyCostTotal = 0;
    let parasiteCellCount = 0;
    let parasiteLevelTotal = 0;
    let parasiteResistantCellCount = 0;
    let parasiteResistanceTotal = 0;

    for (const particle of this.chemicalParticles) {
      if (particle.kind === "dense") denseFoodCount += 1;
      else floatyFoodCount += 1;
      if (particle.settled) settledFoodCount += 1;
      else activeFoodCount += 1;
    }

    for (const protocell of this.protocells) {
      const buoyancy = Number.isFinite(protocell.buoyancy) ? protocell.buoyancy : DEFAULT_PROTOCELL_BUOYANCY;
      const energy = Number.isFinite(protocell.energy) ? protocell.energy : this.founderProtocellEnergy;
      const foodProgress = Number.isFinite(protocell.foodEatenSinceDivision) ? protocell.foodEatenSinceDivision : Number.isFinite(protocell.foodCount) ? protocell.foodCount : 0;
      buoyancyTotal += buoyancy;
      minBuoyancy = Math.min(minBuoyancy, buoyancy);
      maxBuoyancy = Math.max(maxBuoyancy, buoyancy);
      energyTotal += energy;
      foodProgressTotal += foodProgress;
      if (energy < 20) starvingCellCount += 1;

      if (protocell.features?.carnivorous) {
        carnivorousCellCount += 1;
        predatorEnergyTotal += energy;
      }
      if ((protocell.parasiteLevel ?? 0) > 0) {
        parasiteCellCount += 1;
        parasiteLevelTotal += protocell.parasiteLevel;
      }
      if ((protocell.parasiteResistance ?? 0) > 0) {
        parasiteResistantCellCount += 1;
        parasiteResistanceTotal += protocell.parasiteResistance;
      }
      const movement = protocell.features?.movement;
      if (!movement) continue;

      movementCellCount += 1;
      if (movement.rhythmicBeating?.enabled) rhythmicMovementCellCount += 1;
      flagellaCount += movement.flagella.length;
      const totalForce = movement.flagella.reduce((total, flagellum) => total + (Number.isFinite(flagellum.force) ? flagellum.force : 0), 0);
      const impulseCostPerPulse = movement.flagella.reduce(
        (total, flagellum) => total + Math.max(0.05, (Number.isFinite(flagellum.force) ? flagellum.force : 0) * 0.8),
        0
      );
      movementForce += totalForce;
      movementEnergyCostTotal += movement.flagella.length * 0.0015 + impulseCostPerPulse / Math.max(1, movement.interval);
      movementInterval += Number.isFinite(movement.interval) ? movement.interval : 0;
    }

    const population = this.protocells.length;
    const movementDenominator = Math.max(1, movementCellCount);
    const depositedFoodAmount = this.depositCells.reduce((total, cell) => total + cell.amount, 0);
    const averageVentActivity = this.vents.reduce((total, vent) => total + vent.activity, 0) / Math.max(1, this.vents.length);

    return {
      protocellCount: population,
      foodParticleCount: this.chemicalParticles.length,
      floatyFoodCount,
      denseFoodCount,
      settledFoodCount,
      visibleRenderedFoodParticles: this.visibleFoodParticleCount(this.chemicalParticles.length),
      foodCloudCount: this.snapshotFoodClouds.length,
      totalFoodCloudEnergy: this.snapshotFoodClouds.reduce((total, cloud) => total + cloud.energy, 0),
      foodCloudModeActive:
        Boolean(this.snapshotSettings?.foodCloudsEnabled) &&
        activeFoodCount > (this.snapshotSettings?.foodCloudActivationParticleCount ?? Number.POSITIVE_INFINITY),
      foodEmitterCount: this.snapshotFoodEmitters.length,
      bottomSeepCount: this.snapshotBottomSeeps.length,
      chemicalHazeEnergy: this.snapshotChemicalHaze?.energy.reduce((total, energy) => total + energy, 0) ?? 0,
      depositedFoodAmount,
      upgradeParticleCount: this.upgradeParticles.length,
      births: this.protocellReplications * 2,
      deaths: this.protocellDeaths,
      predationEvents: this.predationEvents,
      evolutionaryJumpEvents: this.evolutionaryJumpEvents,
      featureGainEvents: this.featureGainEvents,
      featureLossEvents: this.featureLossEvents,
      movementCellCount,
      movementCellPercent: population > 0 ? movementCellCount / population : 0,
      rhythmicMovementCellCount,
      averageFlagellaCount: flagellaCount / movementDenominator,
      averageMovementForce: movementForce / movementDenominator,
      averageMovementInterval: movementInterval / movementDenominator,
      carnivorousCellCount,
      carnivorousCellPercent: population > 0 ? carnivorousCellCount / population : 0,
      parasiteCellCount,
      parasiteCellPercent: population > 0 ? parasiteCellCount / population : 0,
      averageParasiteLevel: parasiteCellCount > 0 ? parasiteLevelTotal / parasiteCellCount : 0,
      parasiteResistantCellCount,
      averageParasiteResistance: parasiteResistantCellCount > 0 ? parasiteResistanceTotal / parasiteResistantCellCount : 0,
      averageBuoyancy: population > 0 ? buoyancyTotal / population : 0,
      minBuoyancy: population > 0 ? minBuoyancy : 0,
      maxBuoyancy: population > 0 ? maxBuoyancy : 0,
      averageVentActivity,
      averageEnergy: population > 0 ? energyTotal / population : 0,
      averageFoodEatenSinceDivision: population > 0 ? foodProgressTotal / population : 0,
      starvingCellCount,
      averagePredatorEnergy: carnivorousCellCount > 0 ? predatorEnergyTotal / carnivorousCellCount : 0,
      averageMovementEnergyCost: movementCellCount > 0 ? movementEnergyCostTotal / movementCellCount : 0,
      activeSpeciesCount: Object.values(this.snapshotSpecies).filter((species) => !species.extinct && species.population > 0).length,
      extinctSpeciesCount: Object.values(this.snapshotSpecies).filter((species) => species.extinct).length,
      dominantSpeciesId: this.snapshotDominantSpeciesId,
      dominantSpeciesName: this.snapshotDominantSpeciesId ? this.snapshotSpecies[this.snapshotDominantSpeciesId]?.name ?? "none" : "none",
      habitatZoneCount: this.snapshotHabitatZones.length
    };
  }

  private cloneChemicalParticleForSnapshot(particle: ChemicalParticle): SnapshotChemicalParticle {
    const kind = particle.kind === "dense" || particle.kind === "floaty" ? particle.kind : particle.buoyancy < 0.32 ? "dense" : "floaty";
    return {
      id: particle.id,
      x: particle.x,
      y: particle.y,
      vx: particle.vx,
      vy: particle.vy,
      age: Number.isFinite(particle.age) ? particle.age : 0,
      energy: particle.energy,
      size: particle.size,
      kind,
      buoyancy: Number.isFinite(particle.buoyancy) ? particle.buoyancy : kind === "dense" ? 0.16 : 0.78,
      settlingSpeed: Number.isFinite(particle.settlingSpeed) ? particle.settlingSpeed : kind === "dense" ? 0.12 : 0.01,
      flowCoupling: Number.isFinite(particle.flowCoupling) ? particle.flowCoupling : kind === "dense" ? 0.46 : 1.08,
      settled: Boolean(particle.settled)
    };
  }

  private cloneDepositForSnapshot(deposit: DepositCell): SnapshotDepositCell {
    return { amount: deposit.amount };
  }

  private cloneProtocellForSnapshot(protocell: Protocell): SnapshotProtocell {
    const membrane = protocell.membrane?.length ? [...protocell.membrane] : this.createFounderMembrane();
    const morphology = protocell.morphology;
    return {
      id: protocell.id,
      x: protocell.x,
      y: protocell.y,
      vx: protocell.vx,
      vy: protocell.vy,
      orientation: this.wrapAngle(Number.isFinite(protocell.orientation) ? protocell.orientation : protocell.features.movement?.headingOffset ?? 0),
      angularVelocity: Number.isFinite(protocell.angularVelocity) ? protocell.angularVelocity : 0,
      size: protocell.size,
      baseSize: protocell.baseSize,
      buoyancy: Number.isFinite(protocell.buoyancy) ? protocell.buoyancy : DEFAULT_PROTOCELL_BUOYANCY,
      energy: Number.isFinite(protocell.energy) ? protocell.energy : this.founderProtocellEnergy,
      maxEnergy: Number.isFinite(protocell.maxEnergy) ? protocell.maxEnergy : this.maxProtocellEnergy,
      energyUnitsConsumed: Number.isFinite(protocell.energyUnitsConsumed) ? protocell.energyUnitsConsumed : 0,
      foodCount: Number.isFinite(protocell.foodCount) ? protocell.foodCount : 0,
      foodEatenSinceDivision: Number.isFinite(protocell.foodEatenSinceDivision) ? protocell.foodEatenSinceDivision : Number.isFinite(protocell.foodCount) ? protocell.foodCount : 0,
      generation: protocell.generation,
      lineageId: protocell.lineageId,
      speciesId: protocell.speciesId ?? "species_0",
      colorGenome: this.cloneColorGenome(protocell.colorGenome, protocell.lineageId),
      parasiteLevel: Math.max(0, Math.floor(protocell.parasiteLevel ?? 0)),
      parasiteResistance: Math.max(0, Math.floor(protocell.parasiteResistance ?? 0)),
      membrane,
      morphology: {
        roughness: morphology?.roughness ?? 0,
        compactness: morphology?.compactness ?? 1,
        elongation: morphology?.elongation ?? 0,
        asymmetry: morphology?.asymmetry ?? 0,
        spikiness: morphology?.spikiness ?? 0,
        surfaceArea: morphology?.surfaceArea ?? 1,
        drag: morphology?.drag ?? 0.2,
        stability: morphology?.stability ?? 1,
        captureRadius: morphology?.captureRadius ?? protocell.size * 1.45,
        sinkRate: morphology?.sinkRate ?? 0.05,
        flowCoupling: morphology?.flowCoupling ?? 0.8,
        feedingEfficiency: morphology?.feedingEfficiency ?? 1,
        divisionCostMultiplier: morphology?.divisionCostMultiplier ?? 1,
        maintenanceMultiplier: morphology?.maintenanceMultiplier ?? 1,
        swimmingEfficiency: morphology?.swimmingEfficiency ?? 1,
        turningEfficiency: morphology?.turningEfficiency ?? 1,
        contactFactor: morphology?.contactFactor ?? 1
      },
      features: this.cloneCellFeaturesForSnapshot(protocell.features)
    };
  }

  private cloneCellFeaturesForSnapshot(features?: CellFeatures): SnapshotProtocell["features"] {
    return {
      movement: features?.movement
        ? {
            flagella: features.movement.flagella.map((flagellum) => ({ angle: flagellum.angle, force: flagellum.force })),
            interval: features.movement.interval,
            cooldown: features.movement.cooldown,
            mutationRate: features.movement.mutationRate,
            impulseFlash: features.movement.impulseFlash,
            rhythmicBeating: features.movement.rhythmicBeating ? { enabled: true } : undefined,
            pulseMode: features.movement.pulseMode,
            pulsePattern: [...features.movement.pulsePattern],
            patternIndex: features.movement.patternIndex,
            headingOffset: this.wrapAngle(Number.isFinite(features.movement.headingOffset) ? features.movement.headingOffset : Math.random() * Math.PI * 2),
            headingDrift: Number.isFinite(features.movement.headingDrift) ? features.movement.headingDrift : 0.02,
            pulseJitter: Number.isFinite(features.movement.pulseJitter)
              ? features.movement.pulseJitter
              : Number.isFinite((features.movement as MovementTrait & { directionalNoise?: number }).directionalNoise)
                ? Math.min(0.12, (features.movement as MovementTrait & { directionalNoise?: number }).directionalNoise!)
                : 0.08,
            tumbleChance: Number.isFinite(features.movement.tumbleChance) ? features.movement.tumbleChance : 0.02,
            tumbleStrength: Number.isFinite(features.movement.tumbleStrength) ? features.movement.tumbleStrength : 0.8
          }
        : undefined,
      carnivorous: features?.carnivorous ? this.createCarnivorousTrait(features.carnivorous) : undefined,
      cellWall: features?.cellWall
        ? {
            level: features.cellWall.level,
            costMultiplier: this.armsRaceTraitCostMultiplier(features.cellWall)
          }
        : undefined,
      lyticBreach: features?.lyticBreach
        ? {
            level: features.lyticBreach.level,
            costMultiplier: this.armsRaceTraitCostMultiplier(features.lyticBreach)
          }
        : undefined
    };
  }

  private cloneUpgradeParticleForSnapshot(upgrade: UpgradeParticle): SnapshotUpgradeParticle {
    return {
      id: upgrade.id,
      x: upgrade.x,
      y: upgrade.y,
      vx: upgrade.vx,
      vy: upgrade.vy,
      type: upgrade.type,
      color: upgrade.color,
      radius: upgrade.radius,
      claimed: upgrade.claimed
    };
  }

  private addDirectSwellFlow(x: number, y: number, out: { vx: number; vy: number }): void {
    const time = this.flowFrame * 0.016;
    const nx = x / Math.max(1, this.width);
    const ny = y / Math.max(1, this.height);
    const swellStrength = this.oceanSwell * 0.05;
    const bottomFactor = this.smoothstep(0.52, 0.94, ny);
    const lowerMidFactor = this.smoothstep(0.38, 0.82, ny);

    const swellX =
      Math.sin(time * 0.15 + y * 0.01 + this.oceanSwellPhase) * swellStrength +
      Math.sin(time * 0.07 + x * 0.006 + y * 0.004) * swellStrength * 0.55;
    const swellY = Math.sin(time * 0.09 + x * 0.008 + this.oceanSwellPhase * 0.4) * swellStrength * 0.18;
    const bottomReturnX =
      Math.sin(time * 0.05 + this.oceanSwellPhase * 0.7) * this.bottomCurrentStrength * this.oceanSwell * 0.07 * bottomFactor;
    const underVentCrossflow =
      Math.sin(time * 0.032 + this.oceanSwellPhase) *
      this.bottomCurrentStrength *
      0.038 *
      lowerMidFactor *
      Math.exp(-((nx - 0.53) ** 2) / 0.055);
    const bottomSwirlY =
      Math.sin(time * 0.08 + x * 0.01) * this.bottomCurrentStrength * this.oceanSwell * 0.014 * bottomFactor;

    out.vx += swellX + bottomReturnX + underVentCrossflow;
    out.vy += swellY + bottomSwirlY;

    for (const eddy of EDDY_ZONES) {
      const cx = eddy.x * this.width;
      const cy = eddy.y * this.height;
      const dx = x - cx;
      const dy = y - cy;
      const radius = Math.max(1, eddy.radius * this.width * 0.95);
      const distance = Math.hypot(dx, dy);
      if (distance <= 0.001 || distance > radius) continue;

      const falloff = (1 - distance / radius) ** 1.4;
      const direction = eddy.strength >= 0 ? 1 : -1;
      const swirl = Math.abs(eddy.strength) * this.eddyStrength * falloff * (0.024 + this.oceanSwell * 0.034) * (0.65 + Math.sin(time * 0.1 + eddy.phase) * 0.35);
      out.vx += (-dy / distance) * swirl * direction;
      out.vy += (dx / distance) * swirl * direction;
    }
  }

  pulseVents(): void {
    for (const vent of this.vents) {
      vent.pulseTimer = 120;
      vent.pulseStrength = 0.45 + Math.random() * 0.45;
    }
  }

  triggerVolcanicEvent(): void {
    this.volcanicEventTimer = this.volcanicEventDuration - 20;
    this.oceanSwellTarget = Math.max(this.oceanSwellTarget, 0.78);
    this.oceanSwell = Math.max(this.oceanSwell, 0.62);

    for (const vent of this.vents) {
      const visual = VENTS[vent.id - 1];
      vent.pulseTimer = 120;
      vent.pulseStrength = 1.0 + visual.jet * 0.36 + Math.random() * 0.32;
      vent.targetActivity = this.clamp(Math.max(vent.targetActivity, visual.activity + 0.58), 0.32, 2.15);

      const burstCount = Math.round((24 + visual.jet * 20 + visual.openings * 5 + Math.random() * 12) * Math.max(1, this.ventOutputScale() * 0.55));
      for (let i = 0; i < burstCount; i += 1) {
        this.spawnChemicalParticle(vent, this.effectiveActivity(vent));
      }
    }
  }

  adjustVentActivity(amount: number): void {
    for (const vent of this.vents) {
      vent.targetActivity = this.clamp(vent.targetActivity + amount, 0.22, 1.9);
    }
  }

  setOceanSwell(value: number): void {
    const next = this.clamp(value, 0, 1);
    this.oceanSwell = next;
    this.oceanSwellTarget = next;
    this.oceanSwellManualFrames = 900;
  }

  setBottomCurrentStrength(value: number): void {
    this.bottomCurrentStrength = this.clamp(value, 0, 3);
  }

  setEddyStrength(value: number): void {
    this.eddyStrength = this.clamp(value, 0, 3);
  }

  setFoodFlowCoupling(value: number): void {
    this.foodFlowCoupling = this.clamp(value, 0.1, 2);
  }

  setCellFlowCoupling(value: number): void {
    this.cellFlowCoupling = this.clamp(value, 0.02, 1);
  }

  setVentOutput(value: number): void {
    this.ventOutput = this.clamp(value, 0, 12);
  }

  setOffscreenFoodInflow(value: number): void {
    this.offscreenFoodInflow = this.clamp(value, 0, 12);
  }

  setDenseFoodFraction(value: number): void {
    this.denseFoodFraction = this.clamp(value, 0, 0.75);
  }

  setEvolutionaryJumpRate(value: number): void {
    this.featureMutationChance = this.clamp(value, 0, 0.25);
  }

  setBaseMutationRate(value: number): void {
    this.baseMutationRate = this.clamp(value, 0, 1);
  }

  setDetailedProtocellRenderLimit(value: number): void {
    this.detailedProtocellRenderLimit = Math.round(this.clamp(value, 0, 20_000));
    if (this.simpleProtocellRenderLimit < this.detailedProtocellRenderLimit) {
      this.simpleProtocellRenderLimit = this.detailedProtocellRenderLimit;
    }
  }

  setSimpleProtocellRenderLimit(value: number): void {
    this.simpleProtocellRenderLimit = Math.round(this.clamp(value, this.detailedProtocellRenderLimit, 150_000));
  }

  getRenderLimits(): { detailedRenderLimit: number; simpleRenderLimit: number } {
    return {
      detailedRenderLimit: this.detailedProtocellRenderLimit,
      simpleRenderLimit: this.simpleProtocellRenderLimit
    };
  }

  toggleMagnifier(): boolean {
    this.magnifierEnabled = !this.magnifierEnabled;
    return this.magnifierEnabled;
  }

  isMagnifierEnabled(): boolean {
    return this.magnifierEnabled;
  }

  setMagnifierPosition(x: number, y: number): void {
    const margin = this.magnifierRadius + 10;
    this.magnifierX = this.clamp(x, margin, this.width - margin);
    this.magnifierY = this.clamp(y, margin, this.height - margin);
  }

  toggleSpyglass(): boolean {
    return this.setSpyglassEnabled(!this.spyglassEnabled);
  }

  setSpyglassEnabled(enabled: boolean): boolean {
    this.spyglassEnabled = enabled;
    if (!enabled) {
      this.hoveredProtocellId = null;
      this.pinnedProtocellId = null;
      this.pinnedSnapshot = null;
    }
    return this.spyglassEnabled;
  }

  isSpyglassEnabled(): boolean {
    return this.spyglassEnabled;
  }

  setSpyglassPosition(x: number, y: number): void {
    this.spyglassX = this.clamp(x, 0, this.width);
    this.spyglassY = this.clamp(y, 0, this.height);
    if (!this.spyglassEnabled) return;

    const protocell = this.findProtocellAt(this.spyglassX, this.spyglassY);
    this.hoveredProtocellId = protocell?.id ?? null;
  }

  pinHoveredProtocell(): boolean {
    if (!this.spyglassEnabled || this.hoveredProtocellId === null) return false;

    const protocell = this.findProtocellById(this.hoveredProtocellId);
    if (!protocell) return false;

    this.pinnedProtocellId = protocell.id;
    this.pinnedSnapshot = this.createCellSnapshot(protocell, "live");
    return true;
  }

  unpinSpyglass(): void {
    this.pinnedProtocellId = null;
    this.pinnedSnapshot = null;
  }

  getSpyglassSnapshot(): SpyglassSnapshotState {
    if (!this.spyglassEnabled) {
      return { mode: "hidden", snapshot: null, x: this.spyglassX, y: this.spyglassY };
    }

    if (this.pinnedProtocellId !== null) {
      const protocell = this.findProtocellById(this.pinnedProtocellId);
      if (protocell) {
        this.pinnedSnapshot = this.createCellSnapshot(protocell, "live");
      } else if (this.pinnedSnapshot) {
        this.pinnedSnapshot = { ...this.pinnedSnapshot, status: "lost" };
      }
      return { mode: "pinned", snapshot: this.pinnedSnapshot, x: this.spyglassX, y: this.spyglassY };
    }

    if (this.hoveredProtocellId === null) {
      return { mode: "hidden", snapshot: null, x: this.spyglassX, y: this.spyglassY };
    }

    const protocell = this.findProtocellById(this.hoveredProtocellId);
    if (!protocell) {
      this.hoveredProtocellId = null;
      return { mode: "hidden", snapshot: null, x: this.spyglassX, y: this.spyglassY };
    }

    return { mode: "hover", snapshot: this.createCellSnapshot(protocell, "live"), x: this.spyglassX, y: this.spyglassY };
  }

  toggleFlowDebug(): boolean {
    this.showFlowDebug = !this.showFlowDebug;
    return this.showFlowDebug;
  }

  toggleChemicalParticles(): boolean {
    this.showChemicalParticles = !this.showChemicalParticles;
    return this.showChemicalParticles;
  }

  dropUpgrade(type: UpgradeType, x: number, y: number): void {
    const margin = 18;
    const color =
      type === "movement"
        ? "#ffb45f"
        : type === "rhythmicBeating"
          ? RHYTHMIC_MOVEMENT_COLOR
          : type === "parasitism"
            ? PARASITE_COLOR
            : "#c58cff";
    this.upgradeParticles.push({
      id: this.nextUpgradeParticleId++,
      x: this.clamp(x, margin, this.width - margin),
      y: this.clamp(y, margin, this.height - margin),
      vx: (Math.random() - 0.5) * 0.18,
      vy: 0.05 + Math.random() * 0.08,
      type,
      color,
      radius: 6,
      claimed: false
    });
  }

  seedProtocells(count: number): void {
    for (let i = 0; i < count; i += 1) {
      const slot = count === 1 ? 0.5 : (i + 0.5) / count;
      const x = this.width * (0.2 + slot * 0.6 + (Math.random() - 0.5) * 0.04);
      const floorY = this.substrateSurfaceY(x);
      const y = Math.min(floorY - this.founderProtocellSize - 8, this.height * (0.42 + Math.random() * 0.12));
      this.protocells.push(this.createProtocell(x, y, (Math.random() - 0.5) * 0.14, 0.16 + Math.random() * 0.14));
    }
  }

  clearProtocells(): void {
    this.protocells = [];
    this.protocellSpatialGrid.clear();
  }

  clearChemicalParticles(): void {
    this.chemicalParticles = [];
    this.foodSpatialGrid.clear();
    this.depositCells = Array.from({ length: this.depositCellCount }, () => ({ amount: 0 }));
  }

  seedCarnivoryTrait(): void {
    if (this.protocells.length === 0) return;
    const protocell = this.protocells[Math.floor(Math.random() * this.protocells.length)];
    this.ensureProtocellShape(protocell);
    protocell.features = this.acquireCarnivory(protocell.features);
  }

  getAbiogenesisStats(): {
    protocells: number;
    activeFoodParticles: number;
    settledFoodParticles: number;
    floatyFoodParticles: number;
    denseFoodParticles: number;
    visibleFoodParticles: number;
    foodClouds: number;
    foodCloudEnergy: number;
    foodCloudModeActive: boolean;
    chemicalHazeEnergy: number;
    bottomSeepCount: number;
    chemicalHazeEnabled: boolean;
    chemicalHazeOpacity: number;
    bottomSeepsEnabled: boolean;
    bottomSeepOutput: number;
    environmentVariant: EnvironmentVariantId;
    backgroundImageScale: number;
    depositedFood: number;
    totalFood: number;
    replications: number;
    cellDeaths: number;
    averageCellEnergy: number;
    lowEnergyCells: number;
    averageFoodEatenSinceDivision: number;
    averagePredatorEnergy: number;
    averageMovementEnergyCost: number;
    activeSpeciesCount: number;
    extinctSpeciesCount: number;
    dominantSpeciesName: string;
    habitatZoneCount: number;
    recentHistoryEvents: string[];
    speciesRecords: Array<{
      id: string;
      name: string;
      population: number;
      currentFraction: number;
      peakPopulation: number;
      features: string[];
      parentSpeciesId?: string;
      extinct: boolean;
    }>;
    oceanSwell: number;
    bottomCurrentStrength: number;
    eddyStrength: number;
    foodFlowCoupling: number;
    cellFlowCoupling: number;
    volcanicEvent: number;
    ventOutput: number;
    offscreenFoodInflow: number;
    denseFoodFraction: number;
    foodCloudsEnabled: boolean;
    foodCloudActivationParticleCount: number;
    visibleFoodParticleBudget: number;
    upgradeParticles: number;
    evolutionaryJumpRate: number;
    baseMutationRate: number;
    simulationSpeedMultiplier: number;
    maxSimStepsPerFrame: number;
    simStepsLastFrame: number;
    averageBuoyancy: number;
    minBuoyancy: number;
    maxBuoyancy: number;
    averageSinkRate: number;
    movementCells: number;
    movementPercent: number;
    rhythmicMovementCells: number;
    averageFlagellaCount: number;
    averageMovementForce: number;
    averageMovementInterval: number;
    carnivorousCells: number;
    carnivorousPercent: number;
    parasiteCells: number;
    parasitePercent: number;
    averageParasiteLevel: number;
    parasiteResistantCells: number;
    averageParasiteResistance: number;
    predationEvents: number;
    featureGainEvents: number;
    featureLossEvents: number;
    evolutionaryJumpEvents: number;
    detailedRenderLimit: number;
    simpleRenderLimit: number;
  } {
    let activeFoodParticles = 0;
    let floatyFoodParticles = 0;
    let denseFoodParticles = 0;
    for (const particle of this.chemicalParticles) {
      this.ensureFoodParticleProperties(particle);
      if (!particle.settled) activeFoodParticles += 1;
      if (particle.kind === "dense") {
        denseFoodParticles += 1;
      } else {
        floatyFoodParticles += 1;
      }
    }
    const settledFoodParticles = this.chemicalParticles.length - activeFoodParticles;
    const depositedFood = this.depositCells.reduce((total, cell) => total + cell.amount, 0);
    let movementCells = 0;
    let rhythmicMovementCells = 0;
    let totalFlagellaCount = 0;
    let totalMovementForce = 0;
    let totalMovementInterval = 0;
    let carnivorousCells = 0;
    let totalCellEnergy = 0;
    let lowEnergyCells = 0;
    let totalFoodProgress = 0;
    let predatorEnergyTotal = 0;
    let movementEnergyCostTotal = 0;
    let totalBuoyancy = 0;
    let minBuoyancy = 1;
    let maxBuoyancy = 0;
    let totalSinkRate = 0;
    let parasiteCells = 0;
    let parasiteLevelTotal = 0;
    let parasiteResistantCells = 0;
    let parasiteResistanceTotal = 0;

    for (const protocell of this.protocells) {
      this.ensureProtocellShape(protocell);
      const energy = Number.isFinite(protocell.energy) ? protocell.energy : this.founderProtocellEnergy;
      const foodProgress = this.protocellFoodCountForDraw(protocell);
      const buoyancy = protocell.buoyancy;
      totalCellEnergy += energy;
      totalFoodProgress += foodProgress;
      totalBuoyancy += buoyancy;
      minBuoyancy = Math.min(minBuoyancy, buoyancy);
      maxBuoyancy = Math.max(maxBuoyancy, buoyancy);
      totalSinkRate += this.protocellSinkRate(protocell);
      if (energy < 20) lowEnergyCells += 1;
      if (protocell.features?.carnivorous) {
        carnivorousCells += 1;
        predatorEnergyTotal += energy;
      }
      if ((protocell.parasiteLevel ?? 0) > 0) {
        parasiteCells += 1;
        parasiteLevelTotal += protocell.parasiteLevel ?? 0;
      }
      if ((protocell.parasiteResistance ?? 0) > 0) {
        parasiteResistantCells += 1;
        parasiteResistanceTotal += protocell.parasiteResistance ?? 0;
      }

      const movement = protocell.features?.movement;
      if (!movement) continue;
      movementCells += 1;
      if (movement.rhythmicBeating?.enabled) rhythmicMovementCells += 1;
      totalFlagellaCount += movement.flagella.length;
      const force = this.totalMovementForce(movement);
      const impulseCostPerPulse = movement.flagella.reduce(
        (total, flagellum) => total + Math.max(0.05, (Number.isFinite(flagellum.force) ? flagellum.force : 0) * 0.8),
        0
      );
      totalMovementForce += force;
      movementEnergyCostTotal += movement.flagella.length * 0.0015 + impulseCostPerPulse / Math.max(1, movement.interval);
      totalMovementInterval += movement.interval;
    }

    return {
      protocells: this.protocells.length,
      activeFoodParticles,
      settledFoodParticles,
      floatyFoodParticles,
      denseFoodParticles,
      visibleFoodParticles: this.visibleFoodParticleCount(this.chemicalParticles.length),
      foodClouds: this.snapshotFoodClouds.length,
      foodCloudEnergy: this.snapshotFoodClouds.reduce((total, cloud) => total + cloud.energy, 0),
      foodCloudModeActive:
        Boolean(this.snapshotSettings?.foodCloudsEnabled) &&
        activeFoodParticles > (this.snapshotSettings?.foodCloudActivationParticleCount ?? Number.POSITIVE_INFINITY),
      chemicalHazeEnergy: this.snapshotChemicalHaze?.energy.reduce((total, energy) => total + energy, 0) ?? 0,
      bottomSeepCount: this.snapshotBottomSeeps.length,
      chemicalHazeEnabled: this.snapshotSettings?.chemicalHazeEnabled ?? true,
      chemicalHazeOpacity: this.snapshotSettings?.chemicalHazeRenderOpacity ?? 0.18,
      bottomSeepsEnabled: this.snapshotSettings?.bottomSeepsEnabled ?? true,
      bottomSeepOutput: this.snapshotSettings?.bottomSeepOutput ?? 1,
      environmentVariant: this.snapshotSettings?.environmentVariant ?? "classic",
      backgroundImageScale: this.snapshotSettings?.backgroundImageScale ?? 1,
      depositedFood,
      totalFood: activeFoodParticles + settledFoodParticles + depositedFood,
      replications: this.protocellReplications,
      cellDeaths: this.protocellDeaths,
      averageCellEnergy: this.protocells.length > 0 ? totalCellEnergy / this.protocells.length : 0,
      lowEnergyCells,
      averageFoodEatenSinceDivision: this.protocells.length > 0 ? totalFoodProgress / this.protocells.length : 0,
      averagePredatorEnergy: carnivorousCells > 0 ? predatorEnergyTotal / carnivorousCells : 0,
      averageMovementEnergyCost: movementCells > 0 ? movementEnergyCostTotal / movementCells : 0,
      activeSpeciesCount: Object.values(this.snapshotSpecies).filter((species) => !species.extinct && species.population > 0).length,
      extinctSpeciesCount: Object.values(this.snapshotSpecies).filter((species) => species.extinct).length,
      dominantSpeciesName: this.snapshotDominantSpeciesId ? this.snapshotSpecies[this.snapshotDominantSpeciesId]?.name ?? "none" : "none",
      habitatZoneCount: this.snapshotHabitatZones.length,
      recentHistoryEvents: [],
      speciesRecords: Object.values(this.snapshotSpecies).map((species) => ({
        id: species.id,
        name: species.name,
        population: species.population,
        currentFraction: species.currentFraction,
        peakPopulation: species.peakPopulation,
        features: species.features,
        parentSpeciesId: species.parentSpeciesId,
        extinct: species.extinct
      })),
      oceanSwell: this.oceanSwell,
      bottomCurrentStrength: this.bottomCurrentStrength,
      eddyStrength: this.eddyStrength,
      foodFlowCoupling: this.foodFlowCoupling,
      cellFlowCoupling: this.cellFlowCoupling,
      volcanicEvent: this.volcanicEventIntensity(),
      ventOutput: this.ventOutput,
      offscreenFoodInflow: this.offscreenFoodInflow,
      denseFoodFraction: this.denseFoodFraction,
      foodCloudsEnabled: Boolean(this.snapshotSettings?.foodCloudsEnabled),
      foodCloudActivationParticleCount: this.snapshotSettings?.foodCloudActivationParticleCount ?? 3000,
      visibleFoodParticleBudget: this.snapshotSettings?.visibleFoodParticleBudget ?? 5000,
      upgradeParticles: this.upgradeParticles.length,
      evolutionaryJumpRate: this.featureMutationChance,
      baseMutationRate: this.baseMutationRate,
      simulationSpeedMultiplier: this.snapshotSettings?.simulationSpeedMultiplier ?? 1,
      maxSimStepsPerFrame: this.snapshotSettings?.maxSimStepsPerFrame ?? 25,
      simStepsLastFrame: 1,
      averageBuoyancy: this.protocells.length > 0 ? totalBuoyancy / this.protocells.length : 0,
      minBuoyancy: this.protocells.length > 0 ? minBuoyancy : 0,
      maxBuoyancy: this.protocells.length > 0 ? maxBuoyancy : 0,
      averageSinkRate: this.protocells.length > 0 ? totalSinkRate / this.protocells.length : 0,
      movementCells,
      movementPercent: this.protocells.length > 0 ? movementCells / this.protocells.length : 0,
      rhythmicMovementCells,
      averageFlagellaCount: movementCells > 0 ? totalFlagellaCount / movementCells : 0,
      averageMovementForce: movementCells > 0 ? totalMovementForce / movementCells : 0,
      averageMovementInterval: movementCells > 0 ? totalMovementInterval / movementCells : 0,
      carnivorousCells,
      carnivorousPercent: this.protocells.length > 0 ? carnivorousCells / this.protocells.length : 0,
      parasiteCells,
      parasitePercent: this.protocells.length > 0 ? parasiteCells / this.protocells.length : 0,
      averageParasiteLevel: parasiteCells > 0 ? parasiteLevelTotal / parasiteCells : 0,
      parasiteResistantCells,
      averageParasiteResistance: parasiteResistantCells > 0 ? parasiteResistanceTotal / parasiteResistantCells : 0,
      predationEvents: this.predationEvents,
      featureGainEvents: this.featureGainEvents,
      featureLossEvents: this.featureLossEvents,
      evolutionaryJumpEvents: this.evolutionaryJumpEvents,
      detailedRenderLimit: this.detailedProtocellRenderLimit,
      simpleRenderLimit: this.simpleProtocellRenderLimit
    };
  }

  private updateOceanSwell(frame: number): void {
    this.oceanSwellPhase += 0.0038 + this.oceanSwell * 0.0042;

    if (this.oceanSwellManualFrames > 0) {
      this.oceanSwellManualFrames -= 1;
      return;
    }

    this.oceanSwellTimer -= 1;
    if (this.oceanSwellTimer <= 0) {
      const quietBias = Math.random() ** 1.25;
      this.oceanSwellTarget = this.clamp(0.08 + quietBias * 0.82 + Math.sin(frame * 0.013) * 0.04, 0.05, 0.96);
      this.oceanSwellTimer = 220 + Math.random() * 520;
    }

    this.oceanSwell += (this.oceanSwellTarget - this.oceanSwell) * 0.012;
  }

  private updateVentActivity(frame: number): void {
    this.vents.forEach((vent, index) => {
      const visual = VENTS[index];
      const baseActivity = visual.activity;
      vent.phase += 0.012 + index * 0.001;
      this.ventTargetTimers[index] -= 1;

      if (this.ventTargetTimers[index] <= 0) {
        const variation = visual.jet > 0.9 ? 0.76 + Math.random() * 0.72 : 0.66 + Math.random() * 0.62;
        vent.targetActivity = this.clamp(baseActivity * variation, 0.22, 1.85);
        this.ventTargetTimers[index] = visual.pulseInterval * (0.65 + Math.random() * 0.7);
      }

      if (vent.pulseTimer > 0) {
        vent.pulseTimer -= 1;
      } else if (Math.random() < 0.0011 + visual.pulseStrength * 0.001) {
        vent.pulseTimer = 85 + Math.random() * 85;
        vent.pulseStrength = visual.pulseStrength * (0.72 + Math.random() * 0.5);
      }

      const slowDrift = Math.sin(frame * 0.015 + vent.phase) * 0.06;
      vent.activity += (vent.targetActivity + slowDrift - vent.activity) * 0.026;
    });
  }

  private updateFlowField(frame: number): void {
    this.flowFrame = frame;
    const field = this.flowField;
    for (let i = 0; i < field.vx.length; i += 1) {
      field.vx[i] *= 0.96;
      field.vy[i] *= 0.96;
    }

    for (let y = 0; y < field.height; y += 1) {
      for (let x = 0; x < field.width; x += 1) {
        const index = y * field.width + x;
        const px = (x / (field.width - 1)) * this.width;
        const py = (y / (field.height - 1)) * this.height;
        const nx = px / this.width;
        const ny = py / this.height;
        const bottomFactor = this.smoothstep(0.55, 0.95, ny);
        const swellWave = Math.sin(this.oceanSwellPhase + frame * 0.0025 + ny * 2.4);
        const crossCurrent = swellWave * this.oceanSwell * (0.012 + Math.sin(ny * Math.PI) * 0.034);

        // Weak tank-scale circulation: upper water drifts right, side walls sink,
        // and bottom water returns toward the vent field.
        field.vx[index] += Math.sin(frame * 0.009 + py * 0.012) * 0.0018;
        field.vx[index] += ny < 0.32 ? 0.004 : ny > 0.72 ? (0.5 - nx) * 0.015 * this.bottomCurrentStrength : 0;
        field.vx[index] += crossCurrent;
        field.vx[index] += Math.sin(frame * 0.001 + this.oceanSwellPhase * 0.7) * this.oceanSwell * this.bottomCurrentStrength * 0.034 * bottomFactor;
        field.vy[index] += Math.cos(this.oceanSwellPhase * 0.8 + frame * 0.0017 + nx * 5.2) * this.oceanSwell * (0.004 + bottomFactor * 0.006);
        const leftWall = Math.max(0, 0.09 - nx) / 0.09;
        const rightWall = Math.max(0, nx - 0.91) / 0.09;
        field.vy[index] += (leftWall + rightWall) * 0.011;
        const ambient = this.ambientCurrent(px, py, frame);
        field.vx[index] += ambient.vx;
        field.vy[index] += ambient.vy;

        for (const [ventIndex, vent] of this.vents.entries()) {
          const visual = VENTS[ventIndex];
          const activity = this.effectiveActivity(vent);
          const outputFlow = this.ventFlowScale();
          const mouthX = this.ventMouthX(visual);
          const mouthY = this.ventMouthY(visual);
          const upDistance = mouthY - py;
          if (upDistance < -this.height * 0.025 || upDistance > this.height * 0.62) continue;

          const t = this.clamp(upDistance / (this.height * 0.62), 0, 1);
          const axisX = mouthX + visual.direction * this.width * t * 0.23 + Math.sin(frame * 0.012 + vent.phase + t * 4) * this.width * 0.012 * t;
          const spread = this.width * (vent.radius * visual.spread * 1.45 + t * 0.1 * visual.spread);
          const dx = px - axisX;
          const falloff = Math.exp(-(dx * dx) / Math.max(1, spread * spread)) * (1 - t) ** (1.1 + visual.spread * 0.22);
          const plumeEdge = Math.abs(dx) / Math.max(1, spread);
          const swirl = Math.sin(frame * 0.018 + vent.phase + t * 7 + dx * 0.015) * 0.015 * activity * falloff * (0.3 + plumeEdge);
          field.vx[index] += visual.direction * 0.016 * activity * outputFlow * falloff + swirl * outputFlow + (dx / Math.max(1, spread)) * 0.006 * activity * outputFlow * falloff;
          field.vy[index] -= 0.024 * visual.jet * activity * outputFlow * falloff;

          if (plumeEdge > 0.55 && plumeEdge < 1.4) {
            field.vx[index] += Math.sign(dx) * (0.0055 + this.ventOutput * 0.0009) * activity * falloff;
            field.vy[index] += 0.003 * activity * falloff;
          }
        }

        let shaped = this.applyTerrainFlow(px, py, field.vx[index], field.vy[index], frame);
        shaped = this.applyEddyZones(px, py, shaped.vx, shaped.vy, frame);
        field.vx[index] = shaped.vx;
        field.vy[index] = shaped.vy;
        field.vx[index] = this.clamp(field.vx[index], -0.42, 0.42);
        field.vy[index] = this.clamp(field.vy[index], -0.72, 0.18);
      }
    }
  }

  private applyTerrainFlow(px: number, py: number, vx: number, vy: number, frame: number): { vx: number; vy: number } {
    let nextVx = vx;
    let nextVy = vy;

    for (const feature of TERRAIN_FEATURES) {
      const cx = feature.x * this.width;
      const cy = feature.y * this.height;
      const rx = feature.rx * this.width;
      const ry = feature.ry * this.height;
      const cos = Math.cos(feature.angle);
      const sin = Math.sin(feature.angle);
      const localX = ((px - cx) * cos + (py - cy) * sin) / Math.max(1, rx);
      const localY = (-(px - cx) * sin + (py - cy) * cos) / Math.max(1, ry);
      const influence = Math.exp(-(localX * localX + localY * localY));

      if (influence < 0.015) continue;

      if (feature.type === "boulder" || feature.type === "ridge" || feature.type === "remnant") {
        const wake = localY < 0.55 ? Math.exp(-(localX * localX * 1.35 + localY * localY * 0.32)) : influence * 0.22;
        const damping = 1 - wake * 0.2 * feature.strength;
        nextVx *= damping;
        nextVy *= damping;

        const aroundX = -localY * cos - localX * sin;
        const aroundY = localX * cos - localY * sin;
        const ridgeSplit = feature.type === "ridge" ? 1.35 : 1;
        nextVx += aroundX * 0.0125 * ridgeSplit * feature.strength * influence;
        nextVy += aroundY * 0.008 * ridgeSplit * feature.strength * influence;

        if (localY < 0.2) {
          nextVx += -localX * 0.0075 * ridgeSplit * feature.strength * wake;
          nextVy += 0.007 * feature.strength * wake;
        }
      } else if (feature.type === "basin") {
        const basin = Math.exp(-(localX * localX * 1.3 + localY * localY * 0.72));
        nextVx *= 1 - basin * 0.32 * feature.strength;
        nextVy *= 1 - basin * 0.36 * feature.strength;
        nextVx += -localX * 0.008 * feature.strength * basin - localY * 0.005 * feature.strength * influence;
        nextVy += 0.011 * feature.strength * basin + localX * 0.0045 * feature.strength * influence;
      } else if (feature.type === "channel") {
        const channel = Math.exp(-(localX * localX * 2.8 + localY * localY * 0.35));
        nextVx += Math.sin(feature.angle) * (0.03 + this.oceanSwell * 0.014) * feature.strength * channel;
        nextVy -= Math.cos(feature.angle) * (0.037 + this.oceanSwell * 0.01) * feature.strength * channel;
      } else if (feature.type === "eddy") {
        const spin = feature.strength * influence * (0.012 + this.oceanSwell * 0.009 + Math.sin(frame * 0.01 + feature.x * 18) * 0.003);
        nextVx += -localY * spin;
        nextVy += localX * spin;
      } else if (feature.type === "overhang") {
        const pocket = Math.exp(-(localX * localX * 1.5 + (localY - 0.65) * (localY - 0.65) * 1.8));
        nextVx *= 1 - pocket * 0.36 * feature.strength;
        nextVy *= 1 - pocket * 0.44 * feature.strength;
        nextVx += -localX * 0.004 * pocket * feature.strength;
        nextVy += 0.008 * pocket * feature.strength;
      } else if (feature.type === "alcove") {
        const pocket = Math.exp(-(localX * localX * 1.1 + localY * localY * 0.95));
        const spin = feature.strength * pocket * 0.0085;
        nextVx *= 1 - pocket * 0.28 * feature.strength;
        nextVy *= 1 - pocket * 0.38 * feature.strength;
        nextVx += -localX * 0.006 * pocket + -localY * spin;
        nextVy += 0.008 * pocket + localX * spin;
      }
    }

    return { vx: nextVx, vy: nextVy };
  }

  private ambientCurrent(px: number, py: number, frame: number): { vx: number; vy: number } {
    const nx = px / Math.max(1, this.width);
    const ny = py / Math.max(1, this.height);
    const time = frame * 0.004;
    const swell = this.oceanSwell;
    const broadDrift =
      Math.sin(time + ny * 4.2) * 0.0032 +
      Math.sin(time * 0.63 + nx * 7.1) * 0.0018 +
      Math.sin(this.oceanSwellPhase * 0.9 + ny * 3.6) * swell * 0.009;
    const verticalSway = Math.cos(time * 0.78 + nx * 5.6 + ny * 2.4) * (0.0014 + swell * 0.0018);
    const basinReturn = ny > 0.62 ? Math.sin(time * 0.9 + nx * 8.5 + this.oceanSwellPhase) * (0.0022 + swell * 0.004) : 0;

    return {
      vx: broadDrift + basinReturn,
      vy: verticalSway + Math.sin(time * 0.52 + nx * 3.8) * 0.0008
    };
  }

  private applyEddyZones(px: number, py: number, vx: number, vy: number, frame: number): { vx: number; vy: number } {
    let nextVx = vx;
    let nextVy = vy;

    for (const eddy of EDDY_ZONES) {
      const cx = eddy.x * this.width;
      const cy = eddy.y * this.height;
      const radiusX = eddy.radius * this.width;
      const radiusY = eddy.radius * this.height;
      const localX = (px - cx) / Math.max(1, radiusX);
      const localY = (py - cy) / Math.max(1, radiusY);
      const distanceSq = localX * localX + localY * localY;
      if (distanceSq > 3.8) continue;

      const influence = Math.exp(-distanceSq * 1.45);
      const pulse = 0.72 + Math.sin(frame * 0.006 + eddy.phase + this.oceanSwellPhase * 0.25) * 0.28;
      const spin = eddy.strength * this.eddyStrength * pulse * influence * (0.014 + this.oceanSwell * 0.018);
      const pocket = influence * 0.0018;
      nextVx += -localY * spin - localX * pocket;
      nextVy += localX * spin * 0.82 - localY * pocket * 0.7;
    }

    return { vx: nextVx, vy: nextVy };
  }

  private updateChemicalParticles(): void {
    const volcanicBoost = this.volcanicEventIntensity();
    const output = this.ventOutputScale();

    for (const [ventIndex, vent] of this.vents.entries()) {
      const visual = VENTS[vent.id - 1];
      const activity = this.effectiveActivity(vent);
      const pulseBoost = vent.pulseTimer > 0 ? 0.055 + vent.pulseStrength * 0.075 : 0;
      const steadyTrickle = (0.026 + visual.openings * 0.004 + visual.jet * 0.006) * Math.max(0.4, output);
      const emissionRate = steadyTrickle + (activity * (0.02 + visual.jet * 0.01) + pulseBoost) * output + volcanicBoost * (0.34 + visual.jet * 0.18) * Math.max(1, output * 0.75);
      this.chemicalEmitBudgets[ventIndex] += emissionRate;
      let spawnCount = Math.floor(this.chemicalEmitBudgets[ventIndex]);
      this.chemicalEmitBudgets[ventIndex] -= spawnCount;
      if (Math.random() < this.chemicalEmitBudgets[ventIndex]) {
        spawnCount += 1;
        this.chemicalEmitBudgets[ventIndex] = Math.max(0, this.chemicalEmitBudgets[ventIndex] - 1);
      }

      spawnCount = Math.min(spawnCount, Math.ceil((volcanicBoost > 0.08 ? 26 : vent.pulseTimer > 0 ? 7 : 4) + output * (volcanicBoost > 0.08 ? 5 : 3.2)));
      for (let i = 0; i < spawnCount; i += 1) this.spawnChemicalParticle(vent, activity);
    }

    this.updateOffscreenFoodInflow();

    const compactSettledParticles = this.chemicalParticles.length > this.settledParticleCompactionStart;
    const nextParticles: ChemicalParticle[] = [];

    for (const particle of this.chemicalParticles) {
      if (particle.energy <= 0) continue;
      this.ensureFoodParticleProperties(particle);
      if (!Number.isFinite(particle.age)) particle.age = 0;
      particle.age += 1;

      const bottomY = this.substrateSurfaceY(particle.x) - particle.size * 0.6;
      const ventLift = this.estimateVentLift(particle.x, particle.y);
      const weight = this.foodWeightFactor(particle);
      const denseFactor = particle.kind === "dense" ? 1 : 0;
      let flowVx = 0;
      let flowVy = 0;
      let flowStrength = 0;
      let upwardFlow = false;

      if (!particle.settled || particle.kind === "dense" || ventLift > 0.08) {
        const flow = this.sampleFlowInto(particle.x, particle.y, this.foodFlowScratch);
        flowVx = flow.vx;
        flowVy = flow.vy;
        flowStrength = Math.hypot(flowVx, flowVy);
        upwardFlow = flowVy < (particle.kind === "dense" ? -0.09 : -0.045) && flowStrength > (particle.kind === "dense" ? 0.17 : 0.075);
      }

      if (particle.settled && upwardFlow) {
        particle.settled = false;
        particle.buoyancy = Math.max(particle.buoyancy, (0.18 + flowStrength * 0.7) * (1 - weight * 0.46) * (1 - denseFactor * 0.38));
        particle.vy -= flowStrength * (1.6 - weight * 0.68) * (1 - denseFactor * 0.48);
      }

      if (particle.settled) {
        const creepCoupling = particle.kind === "dense" ? 0.18 : 0.08;
        particle.vx += flowVx * creepCoupling * particle.flowCoupling + (Math.random() - 0.5) * (0.0012 - weight * 0.0005);
        particle.vy += Math.max(0, flowVy) * 0.018 + particle.settlingSpeed * 0.18 + weight * 0.0025;
        particle.x += particle.vx;
        particle.y = Math.min(bottomY, particle.y + particle.vy);
        particle.vx *= particle.kind === "dense" ? 0.74 - weight * 0.1 : 0.66 - weight * 0.14;
        particle.vy *= particle.kind === "dense" ? 0.42 - weight * 0.08 : 0.32 - weight * 0.08;

        if (this.shouldDepositParticle(particle, compactSettledParticles, ventLift)) {
          this.addFoodDeposit(particle.x, particle.energy);
          continue;
        }
      } else {
        particle.buoyancy = this.clamp(particle.buoyancy - (particle.kind === "dense" ? 0.0042 + weight * 0.0046 : 0.00062 + weight * 0.0024), 0, 1);
        const flowPull = (0.36 + particle.buoyancy * 0.82) * (1 - weight * 0.22) * this.foodFlowCoupling * particle.flowCoupling;
        const settling = particle.settlingSpeed + (1 - particle.buoyancy) * (particle.kind === "dense" ? 0.12 : 0.044) + weight * (particle.kind === "dense" ? 0.12 : 0.052);
        const jitter = (0.008 + particle.buoyancy * 0.012) * (1 - weight * 0.34) * (particle.kind === "dense" ? 0.64 : 1);
        particle.vx += flowVx * flowPull + (Math.random() - 0.5) * jitter;
        particle.vy += flowVy * (flowPull + 0.12 - weight * 0.035) - particle.buoyancy * (particle.kind === "dense" ? 0.004 : 0.015 - weight * 0.006) + settling + (Math.random() - 0.5) * 0.008;
        particle.x += particle.vx;
        particle.y += particle.vy;
        particle.vx *= particle.kind === "dense" ? 0.86 - weight * 0.05 : 0.9 - weight * 0.06;
        particle.vy *= particle.kind === "dense" ? 0.88 - weight * 0.035 : 0.9 - weight * 0.04;

        if (particle.y >= bottomY) {
          particle.y = bottomY;
          particle.vy = Math.min(0, particle.vy) * 0.18;
          if (particle.kind === "dense" || !upwardFlow || particle.buoyancy < 0.36 || weight > 0.62) {
            particle.settled = true;
            particle.vx *= particle.kind === "dense" ? 0.62 : 0.4;
          }
        }
      }

      const wallMargin = this.width * 0.024;
      if (particle.x < wallMargin) {
        particle.vx += ((wallMargin - particle.x) / wallMargin) * 0.018;
      } else if (particle.x > this.width - wallMargin) {
        particle.vx -= ((particle.x - (this.width - wallMargin)) / wallMargin) * 0.018;
      }

      if (particle.y > -90 && particle.y < this.height + 90 && particle.x > -60 && particle.x < this.width + 60) {
        nextParticles.push(particle);
      }
    }

    this.chemicalParticles = nextParticles;
  }

  private spawnChemicalParticle(vent: FlowVent, activity: number): void {
    const visual = VENTS[vent.id - 1];
    const volcanicBoost = this.volcanicEventIntensity();
    const output = this.ventOutputScale();
    const kind = this.pickFoodKind();
    const profile = this.foodProfile(kind);
    const openingIndex = Math.floor(Math.random() * visual.openings);
    const openingOffset = (openingIndex - (visual.openings - 1) / 2) * visual.width * this.width * 0.42;
    const x = this.ventMouthX(visual) + openingOffset + (Math.random() - 0.5) * visual.width * this.width * visual.spread * 0.5;
    const y = this.ventMouthY(visual) + Math.random() * 7;

    this.chemicalParticles.push({
      id: this.nextChemicalParticleId++,
      x,
      y,
      vx: visual.direction * (0.13 + activity * 0.07 + volcanicBoost * 0.12 + output * 0.012) + visual.lean * 0.55 + (Math.random() - 0.5) * (0.14 + volcanicBoost * 0.12 + output * 0.01),
      vy:
        -0.1 -
        activity * visual.jet * (0.08 + output * 0.012) * (kind === "dense" ? 0.38 : 1) -
        volcanicBoost * (0.11 + visual.jet * 0.12) * (kind === "dense" ? 0.45 : 1) +
        profile.initialVy +
        (Math.random() - 0.5) * 0.04,
      age: 0,
      energy: this.clamp(0.58 + activity * 0.17 + volcanicBoost * 0.12 + Math.random() * 0.28, 0.42, 1),
      size: profile.size * (0.9 + Math.random() * (0.7 + visual.spread * 0.14)),
      kind,
      buoyancy: this.clamp(profile.buoyancy + activity * profile.activityBuoyancy + volcanicBoost * profile.eventBuoyancy + Math.min(profile.outputBuoyancy, output * 0.006), 0, 1),
      settlingSpeed: profile.settlingSpeed,
      flowCoupling: profile.flowCoupling,
      settled: false
    });
  }

  private updateOffscreenFoodInflow(): void {
    if (this.offscreenFoodInflow <= 0 || this.width <= 0 || this.height <= 0) return;

    const currentBoost = 0.85 + this.oceanSwell * 0.72 + this.bottomCurrentStrength * 0.24 + this.eddyStrength * 0.1;
    const emissionRate = this.offscreenFoodInflow * (0.22 + this.offscreenFoodInflow * 0.035) * currentBoost;
    this.offscreenFoodBudget += emissionRate;

    let spawnCount = Math.floor(this.offscreenFoodBudget);
    this.offscreenFoodBudget -= spawnCount;
    if (Math.random() < this.offscreenFoodBudget) {
      spawnCount += 1;
      this.offscreenFoodBudget = Math.max(0, this.offscreenFoodBudget - 1);
    }

    spawnCount = Math.min(spawnCount, Math.ceil(6 + this.offscreenFoodInflow * 4.4));
    for (let i = 0; i < spawnCount; i += 1) this.spawnOffscreenChemicalParticle();
  }

  private spawnOffscreenChemicalParticle(): void {
    const kind = this.pickFoodKind();
    const profile = this.foodProfile(kind);
    const marineSnow = kind === "dense" && Math.random() < 0.42;
    const lowerBias = Math.random() ** (kind === "dense" ? 0.92 : 0.72);
    const y = marineSnow ? -18 - Math.random() * 36 : this.height * (0.12 + lowerBias * (kind === "dense" ? 0.62 : 0.74));
    const probeX = marineSnow ? this.width * (0.34 + Math.random() * 0.32) : this.width * (0.44 + Math.random() * 0.24);
    const flow = this.sampleFlowInto(probeX, y, this.offscreenFoodFlowScratch);
    const side =
      Math.abs(flow.vx) < 0.012
        ? Math.random() < 0.5 ? -1 : 1
        : flow.vx > 0 ? -1 : 1;
    const x = marineSnow ? probeX : side < 0 ? -28 - Math.random() * 32 : this.width + 28 + Math.random() * 32;
    const inboundSpeed = marineSnow ? (Math.random() - 0.5) * 0.06 : 0.13 + this.offscreenFoodInflow * 0.024 + Math.abs(flow.vx) * 1.35;
    const age = kind === "dense" ? this.freshFoodTicks * (0.8 + Math.random() * 1.35) : this.freshFoodTicks * (0.08 + Math.random() * 0.65);

    this.chemicalParticles.push({
      id: this.nextChemicalParticleId++,
      x,
      y,
      vx: marineSnow ? inboundSpeed + flow.vx * 0.22 : side < 0 ? inboundSpeed : -inboundSpeed,
      vy: flow.vy * profile.flowCoupling * 0.7 + profile.initialVy + (marineSnow ? profile.settlingSpeed * 2.6 : 0.004) + (Math.random() - 0.5) * 0.04,
      age,
      energy: this.clamp(0.36 + Math.random() * 0.46, 0.28, 0.9),
      size: profile.size * (0.9 + Math.random() * 0.7),
      kind,
      buoyancy: profile.buoyancy,
      settlingSpeed: profile.settlingSpeed,
      flowCoupling: profile.flowCoupling,
      settled: false
    });
  }

  private pickFoodKind(): FoodKind {
    return Math.random() < this.denseFoodFraction ? "dense" : "floaty";
  }

  private foodProfile(kind: FoodKind): {
    buoyancy: number;
    settlingSpeed: number;
    flowCoupling: number;
    size: number;
    initialVy: number;
    activityBuoyancy: number;
    eventBuoyancy: number;
    outputBuoyancy: number;
  } {
    if (kind === "dense") {
      return {
        buoyancy: this.clamp(0.04 + Math.random() * 0.18, 0.02, 0.28),
        settlingSpeed: 0.095 + Math.random() * 0.135,
        flowCoupling: 0.34 + Math.random() * 0.24,
        size: 1.55 + Math.random() * 0.72,
        initialVy: 0.05 + Math.random() * 0.12,
        activityBuoyancy: 0.004,
        eventBuoyancy: 0.018,
        outputBuoyancy: 0.035
      };
    }

    return {
      buoyancy: this.clamp(0.68 + Math.random() * 0.24, 0.58, 0.98),
      settlingSpeed: 0.006 + Math.random() * 0.012,
      flowCoupling: 0.96 + Math.random() * 0.28,
      size: 0.95 + Math.random() * 0.58,
      initialVy: -0.012 + Math.random() * 0.026,
      activityBuoyancy: 0.02,
      eventBuoyancy: 0.12,
      outputBuoyancy: 0.12
    };
  }

  private ensureFoodParticleProperties(particle: ChemicalParticle): void {
    const legacy = particle as ChemicalParticle & { kind?: FoodKind; settlingSpeed?: number; flowCoupling?: number };
    if (legacy.kind !== "dense" && legacy.kind !== "floaty") {
      particle.kind = particle.buoyancy < 0.32 || particle.size > 2.1 ? "dense" : "floaty";
    }
    if (!Number.isFinite(legacy.settlingSpeed)) {
      particle.settlingSpeed = particle.kind === "dense" ? 0.12 : 0.01;
    }
    if (!Number.isFinite(legacy.flowCoupling)) {
      particle.flowCoupling = particle.kind === "dense" ? 0.46 : 1.08;
    }
    if (!Number.isFinite(particle.buoyancy)) {
      particle.buoyancy = particle.kind === "dense" ? 0.16 : 0.78;
    }
  }

  private foodWeightFactor(particle: ChemicalParticle): number {
    const age = Number.isFinite(particle.age) ? particle.age : 0;
    const raw = this.clamp((age - this.freshFoodTicks) / this.foodWeightTransitionTicks, 0, 1);
    return raw * raw * (3 - 2 * raw);
  }

  private shouldDepositParticle(particle: ChemicalParticle, compactSettledParticles: boolean, ventLift: number): boolean {
    if (!particle.settled || ventLift > 0.045) return false;
    const still = Math.abs(particle.vx) + Math.abs(particle.vy) < 0.018;
    if (!still) return false;

    // This compacts immobile sediment into a persistent deposit field. It is not
    // resource deletion: the particle's food energy is added to the deposit first.
    const compactionChance = compactSettledParticles ? 0.16 : 0.012;
    return Math.random() < compactionChance;
  }

  private addFoodDeposit(x: number, amount: number): void {
    const index = this.depositIndexForX(x);
    this.depositCells[index].amount += amount;
  }

  private depositIndexForX(x: number): number {
    return Math.floor(this.clamp((x / Math.max(1, this.width)) * this.depositCellCount, 0, this.depositCellCount - 1));
  }

  private buildFoodSpatialGrid(): void {
    this.foodSpatialGrid.clear();
    this.foodGridCols = Math.max(1, Math.ceil(this.width / this.foodGridCellSize));
    this.foodGridRows = Math.max(1, Math.ceil(this.height / this.foodGridCellSize));

    for (let index = 0; index < this.chemicalParticles.length; index += 1) {
      const particle = this.chemicalParticles[index];
      if (particle.energy <= 0) continue;

      const gx = Math.floor(this.clamp(particle.x / this.foodGridCellSize, 0, this.foodGridCols - 1));
      const gy = Math.floor(this.clamp(particle.y / this.foodGridCellSize, 0, this.foodGridRows - 1));
      const key = gy * this.foodGridCols + gx;
      const bucket = this.foodSpatialGrid.get(key);
      if (bucket) {
        bucket.push(index);
      } else {
        this.foodSpatialGrid.set(key, [index]);
      }
    }
  }

  private buildProtocellSpatialGrid(): void {
    this.protocellSpatialGrid.clear();
    this.protocellGridCols = Math.max(1, Math.ceil(this.width / this.protocellGridCellSize));
    this.protocellGridRows = Math.max(1, Math.ceil(this.height / this.protocellGridCellSize));

    for (let index = 0; index < this.protocells.length; index += 1) {
      const protocell = this.protocells[index];
      if (protocell.energy <= 0) continue;

      const gx = Math.floor(this.clamp(protocell.x / this.protocellGridCellSize, 0, this.protocellGridCols - 1));
      const gy = Math.floor(this.clamp(protocell.y / this.protocellGridCellSize, 0, this.protocellGridRows - 1));
      const key = gy * this.protocellGridCols + gx;
      const bucket = this.protocellSpatialGrid.get(key);
      if (bucket) {
        bucket.push(index);
      } else {
        this.protocellSpatialGrid.set(key, [index]);
      }
    }
  }

  private findProtocellAt(x: number, y: number): Protocell | null {
    let closest: Protocell | null = null;
    let closestDistanceSq = Number.POSITIVE_INFINITY;
    const protocells = this.inspectionProtocells ?? this.protocells;

    const consider = (protocell: Protocell | undefined): void => {
      if (!protocell || protocell.energy <= 0) return;
      this.ensureProtocellShape(protocell);
      const dx = protocell.x - x;
      const dy = protocell.y - y;
      const distanceSq = dx * dx + dy * dy;
      const hitRadius = Math.max(protocell.size * 1.45, protocell.morphology.captureRadius + 1.5);
      if (distanceSq > hitRadius * hitRadius || distanceSq >= closestDistanceSq) return;

      closest = protocell;
      closestDistanceSq = distanceSq;
    };

    if (protocells !== this.protocells || this.protocellSpatialGrid.size === 0) {
      for (const protocell of protocells) consider(protocell);
      return closest;
    }

    const gx = Math.floor(this.clamp(x / this.protocellGridCellSize, 0, this.protocellGridCols - 1));
    const gy = Math.floor(this.clamp(y / this.protocellGridCellSize, 0, this.protocellGridRows - 1));
    const searchRadius = 2;

    for (let oy = -searchRadius; oy <= searchRadius; oy += 1) {
      const row = gy + oy;
      if (row < 0 || row >= this.protocellGridRows) continue;

      for (let ox = -searchRadius; ox <= searchRadius; ox += 1) {
        const col = gx + ox;
        if (col < 0 || col >= this.protocellGridCols) continue;

        const bucket = this.protocellSpatialGrid.get(row * this.protocellGridCols + col);
        if (!bucket) continue;
        for (const protocellIndex of bucket) consider(protocells[protocellIndex]);
      }
    }

    return closest;
  }

  private findProtocellById(id: number): Protocell | null {
    const protocells = this.inspectionProtocells ?? this.protocells;
    for (const protocell of protocells) {
      if (protocell.id === id && protocell.energy > 0) return protocell;
    }
    return null;
  }

  private createCellSnapshot(protocell: Protocell, status: CellSnapshot["status"]): CellSnapshot {
    this.ensureProtocellShape(protocell);
    const movement = protocell.features.movement;
    const flow = this.sampleFlowInto(
      protocell.x,
      protocell.y,
      this.spyglassFlowScratch,
      this.inspectionFlowField ?? this.flowField
    );
    const habitat = this.sampleSnapshotHabitat(protocell.x, protocell.y);
    const features = this.protocellFeatureList(protocell);
    const species = this.snapshotSpecies[protocell.speciesId ?? "species_0"];
    const parentSpecies = species?.parentSpeciesId ? this.snapshotSpecies[species.parentSpeciesId] : undefined;

    return {
      id: protocell.id,
      lineageId: protocell.lineageId,
      speciesId: protocell.speciesId ?? "species_0",
      speciesName: species?.name ?? protocell.speciesId ?? "Founder Protocells",
      parentSpeciesId: species?.parentSpeciesId,
      parentSpeciesName: parentSpecies?.name,
      speciesPopulation: species?.population ?? 0,
      speciesFeatures: species?.features ?? features.filter((feature) => feature !== "none"),
      speciesIsDominant: Boolean(species && species.id === this.snapshotDominantSpeciesId),
      colorGenome: this.cloneColorGenome(protocell.colorGenome, protocell.lineageId),
      generation: protocell.generation,
      size: protocell.size,
      energy: protocell.energy,
      maxEnergy: protocell.maxEnergy,
      foodCount: protocell.foodCount,
      foodEatenSinceDivision: protocell.foodEatenSinceDivision,
      metabolismCost: this.estimateMetabolismCost(protocell),
      speed: Math.hypot(protocell.vx, protocell.vy),
      buoyancy: protocell.buoyancy,
      sinkRate: this.protocellSinkRate(protocell),
      features,
      carnivorous: protocell.features.carnivorous
        ? {
            level: this.predatorLevelForSnapshot(protocell),
            costMultiplier: this.predatorCostMultiplierForSnapshot(protocell),
            energyCostFactor: this.predatorTraitEnergyCostFactorForSnapshot(protocell),
            maintenanceCost: this.predatorMaintenanceCostForSnapshot(protocell),
            divisionMultiplier: this.predatorDivisionMultiplierForSnapshot(protocell)
          }
        : undefined,
      cellWall: protocell.features.cellWall
        ? {
            level: protocell.features.cellWall.level,
            divisionCost: this.cellWallDivisionCostForSnapshot(protocell),
            maintenanceCost: this.cellWallMaintenanceCostForSnapshot(protocell),
            costMultiplier: this.armsRaceTraitCostMultiplier(protocell.features.cellWall)
          }
        : undefined,
      lyticBreach: protocell.features.lyticBreach
        ? {
            level: protocell.features.lyticBreach.level,
            divisionCost: this.lyticBreachDivisionCostForSnapshot(protocell),
            maintenanceCost: this.lyticBreachMaintenanceCostForSnapshot(protocell),
            costMultiplier: this.armsRaceTraitCostMultiplier(protocell.features.lyticBreach)
          }
        : undefined,
      parasitism: protocell.parasiteLevel > 0 || protocell.parasiteResistance > 0
        ? {
            level: Math.max(0, Math.floor(protocell.parasiteLevel ?? 0)),
            resistance: Math.max(0, Math.floor(protocell.parasiteResistance ?? 0)),
            siphonRate: this.parasiteSiphonRateForSnapshot(protocell),
            maintenanceCost: this.parasiteMaintenanceCostForSnapshot(protocell),
            divisionCost: this.parasiteDivisionCostForSnapshot(protocell)
          }
        : undefined,
      status,
      movement: movement
        ? {
          direction: this.dominantMovementDirectionForCell(protocell),
          force: this.totalMovementForce(movement),
          interval: movement.interval,
          cooldown: movement.cooldown,
          flagella: movement.flagella.length,
          rhythmicBeating: Boolean(movement.rhythmicBeating?.enabled),
          pulseMode: movement.pulseMode,
          patternLength: movement.pulsePattern.length,
          patternIndex: movement.patternIndex,
          pulsePattern: [...movement.pulsePattern],
          headingDrift: movement.headingDrift,
          pulseJitter: movement.pulseJitter,
          tumbleChance: movement.tumbleChance,
          headingOffset: movement.headingOffset,
          tumbleStrength: movement.tumbleStrength
        }
        : undefined,
      morphology: {
        roughness: protocell.morphology.roughness,
        compactness: protocell.morphology.compactness,
        elongation: protocell.morphology.elongation,
        asymmetry: protocell.morphology.asymmetry ?? 0,
        spikiness: protocell.morphology.spikiness ?? 0,
        surfaceArea: protocell.morphology.surfaceArea ?? 1,
        drag: protocell.morphology.drag,
        sinkRate: protocell.morphology.sinkRate,
        flowCoupling: protocell.morphology.flowCoupling,
        feedingEfficiency: protocell.morphology.feedingEfficiency ?? 1,
        divisionCostMultiplier: protocell.morphology.divisionCostMultiplier ?? 1,
        maintenanceMultiplier: protocell.morphology.maintenanceMultiplier ?? 1,
        swimmingEfficiency: protocell.morphology.swimmingEfficiency ?? 1,
        turningEfficiency: protocell.morphology.turningEfficiency ?? 1,
        contactFactor: protocell.morphology.contactFactor ?? 1
      },
      local: {
        flowMagnitude: Math.hypot(flow.vx, flow.vy),
        nearbyFood: this.countNearbyFood(protocell.x, protocell.y, Math.max(24, protocell.morphology.captureRadius * 3.8)),
        depositAmount: this.localDepositAmount(protocell.x, protocell.morphology.captureRadius + protocell.size),
        hazeEnergy: this.sampleSnapshotHaze(protocell.x, protocell.y),
        habitatKind: habitat.kind,
        habitatId: habitat.id
      }
    };
  }

  private sampleSnapshotHaze(x: number, y: number): number {
    const field = this.snapshotChemicalHaze;
    if (!field || field.energy.length === 0) return 0;
    const gx = this.clamp((x / Math.max(1, this.width)) * (field.width - 1), 0, field.width - 1);
    const gy = this.clamp((y / Math.max(1, this.height)) * (field.height - 1), 0, field.height - 1);
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const x1 = Math.min(field.width - 1, x0 + 1);
    const y1 = Math.min(field.height - 1, y0 + 1);
    const tx = gx - x0;
    const ty = gy - y0;
    const i00 = y0 * field.width + x0;
    const i10 = y0 * field.width + x1;
    const i01 = y1 * field.width + x0;
    const i11 = y1 * field.width + x1;
    const top = field.energy[i00] + (field.energy[i10] - field.energy[i00]) * tx;
    const bottom = field.energy[i01] + (field.energy[i11] - field.energy[i01]) * tx;
    return top + (bottom - top) * ty;
  }

  private protocellFeatureList(protocell: Protocell): string[] {
    const features: string[] = [];
    if (protocell.features.movement) features.push("movement");
    if (protocell.features.movement?.rhythmicBeating) features.push("rhythmic beating");
    if (protocell.features.carnivorous) features.push("carnivorous");
    if ((protocell.parasiteLevel ?? 0) > 0) features.push(`parasite ${protocell.parasiteLevel}`);
    if ((protocell.parasiteResistance ?? 0) > 0) features.push(`parasite resistance ${protocell.parasiteResistance}`);
    if (protocell.features.cellWall) features.push(`cell wall ${protocell.features.cellWall.level}`);
    if (protocell.features.lyticBreach) features.push(`lytic breach ${protocell.features.lyticBreach.level}`);
    return features.length > 0 ? features : ["none"];
  }

  private cellWallDivisionCostForSnapshot(protocell: Protocell): number {
    const level = Math.max(0, Math.floor(protocell.features.cellWall?.level ?? 0));
    return level * (this.snapshotSettings?.cellWallDivisionCostPerLevel ?? 25) * this.armsRaceTraitCostMultiplier(protocell.features.cellWall);
  }

  private lyticBreachDivisionCostForSnapshot(protocell: Protocell): number {
    const level = Math.max(0, Math.floor(protocell.features.lyticBreach?.level ?? 0));
    return level * (this.snapshotSettings?.lyticBreachDivisionCostPerLevel ?? 25) * this.armsRaceTraitCostMultiplier(protocell.features.lyticBreach);
  }

  private cellWallMaintenanceCostForSnapshot(protocell: Protocell): number {
    const level = Math.max(0, Math.floor(protocell.features.cellWall?.level ?? 0));
    return level * (this.snapshotSettings?.cellWallMaintenanceCostPerLevel ?? 0.0015) * this.armsRaceTraitCostMultiplier(protocell.features.cellWall);
  }

  private lyticBreachMaintenanceCostForSnapshot(protocell: Protocell): number {
    const level = Math.max(0, Math.floor(protocell.features.lyticBreach?.level ?? 0));
    return level * (this.snapshotSettings?.lyticBreachMaintenanceCostPerLevel ?? 0.0015) * this.armsRaceTraitCostMultiplier(protocell.features.lyticBreach);
  }

  private parasiteDivisionCostForSnapshot(protocell: Protocell): number {
    const level = Math.max(0, Math.floor(protocell.parasiteLevel ?? 0));
    const resistance = Math.max(0, Math.floor(protocell.parasiteResistance ?? 0));
    return (
      level * (this.snapshotSettings?.parasiteDivisionCostPerLevel ?? 18) +
      resistance * (this.snapshotSettings?.parasiteResistanceDivisionCostPerLevel ?? 8)
    );
  }

  private parasiteMaintenanceCostForSnapshot(protocell: Protocell): number {
    const level = Math.max(0, Math.floor(protocell.parasiteLevel ?? 0));
    const resistance = Math.max(0, Math.floor(protocell.parasiteResistance ?? 0));
    return (
      level * (this.snapshotSettings?.parasiteMaintenanceCostPerLevel ?? 0.0035) +
      resistance * (this.snapshotSettings?.parasiteResistanceMaintenanceCostPerLevel ?? 0.0012)
    );
  }

  private parasiteSiphonRateForSnapshot(protocell: Protocell): number {
    const level = Math.max(0, Math.floor(protocell.parasiteLevel ?? 0));
    if (level <= 0) return 0;
    return (this.snapshotSettings?.parasiteSiphonRate ?? 0.035) * (0.72 + level * 0.48) * (protocell.morphology.contactFactor ?? 1);
  }

  private predatorLevelForSnapshot(protocell: Protocell): number {
    return this.clamp(
      Math.floor(protocell.features.carnivorous?.level ?? 1),
      1,
      Math.max(1, Math.floor(this.snapshotSettings?.maxPredatorLevel ?? 5))
    );
  }

  private predatorCostMultiplierForSnapshot(protocell: Protocell): number {
    return this.clamp(
      Number.isFinite(protocell.features.carnivorous?.costMultiplier) ? protocell.features.carnivorous!.costMultiplier : 1,
      this.clamp(this.snapshotSettings?.predatorMinCostMultiplier ?? 0.3, 0, 1),
      1
    );
  }

  private predatorTraitEnergyCostFactorForSnapshot(protocell: Protocell): number {
    if (!protocell.features.carnivorous) return 1;
    const levelFactor = 1 + Math.max(0, this.predatorLevelForSnapshot(protocell) - 1) * Math.max(0, this.snapshotSettings?.predatorLevelEnergyCostIncrease ?? 0.5);
    return levelFactor * this.predatorCostMultiplierForSnapshot(protocell);
  }

  private predatorMaintenanceCostForSnapshot(protocell: Protocell): number {
    if (!protocell.features.carnivorous) return 0;
    const baseMetabolicRate = this.snapshotSettings?.baseMetabolicRate ?? 0.0025;
    const metabolicMultiplier = this.snapshotSettings?.predatorMetabolicMultiplier ?? 2;
    const fixedCost = this.snapshotSettings?.predatorFixedMaintenanceCost ?? 0.003;
    const factor = this.predatorTraitEnergyCostFactorForSnapshot(protocell);
    return baseMetabolicRate * Math.max(0, metabolicMultiplier - 1) * factor + fixedCost * factor;
  }

  private predatorDivisionMultiplierForSnapshot(protocell: Protocell): number {
    if (!protocell.features.carnivorous) return 1;
    return (this.snapshotSettings?.predatorDivisionCostMultiplier ?? 1.5) * this.predatorTraitEnergyCostFactorForSnapshot(protocell);
  }

  private armsRaceTraitCostMultiplier(trait?: { costMultiplier?: number }): number {
    return this.clamp(
      Number.isFinite(trait?.costMultiplier) ? trait!.costMultiplier! : 1,
      this.clamp(this.snapshotSettings?.armsRaceMinCostMultiplier ?? 0.7, 0, 1),
      1
    );
  }

  private estimateMetabolismCost(protocell: Protocell): number {
    const movement = protocell.features.movement;
    let cost = (protocell.maxEnergy > 10 ? 0.0025 : this.passiveEnergyDecay) * (protocell.morphology.maintenanceMultiplier ?? 1);
    if (movement?.flagella.length) cost += 0.0015 * movement.flagella.length;
    cost += this.predatorMaintenanceCostForSnapshot(protocell);
    cost += this.cellWallMaintenanceCostForSnapshot(protocell);
    cost += this.lyticBreachMaintenanceCostForSnapshot(protocell);
    cost += this.parasiteMaintenanceCostForSnapshot(protocell);
    return cost;
  }

  private canLegacyPredatorEat(predator: Protocell, target: Protocell): boolean {
    if (!predator.features.carnivorous || predator === target || target.size >= predator.size) return false;
    if (target.features?.carnivorous) {
      return this.predatorLevelForSnapshot(predator) > this.predatorLevelForSnapshot(target);
    }
    const wallLevel = Math.max(0, Math.floor(target.features?.cellWall?.level ?? 0));
    if (wallLevel <= 0) return true;
    const breachLevel = Math.max(0, Math.floor(predator.features?.lyticBreach?.level ?? 0));
    return breachLevel >= wallLevel;
  }

  private protocellFoodCountForDraw(protocell: Protocell): number {
    return this.protocellGrowthForDraw(protocell) * this.protocellFoodTargetForDraw(protocell);
  }

  private protocellFoodTargetForDraw(protocell: Protocell): number {
    return Number.isFinite(protocell.maxEnergy) && protocell.maxEnergy > this.maxProtocellEnergy + 1 ? 10 : this.replicationFoodTarget;
  }

  private protocellGrowthForDraw(protocell: Protocell): number {
    const maxEnergy = Number.isFinite(protocell.maxEnergy) && protocell.maxEnergy > 0 ? protocell.maxEnergy : this.maxProtocellEnergy;
    const baselineEnergy = Math.min(40, maxEnergy);
    return this.clamp((protocell.energy - baselineEnergy) / Math.max(1, maxEnergy - baselineEnergy), 0, 1);
  }

  private protocellEnergyFactor(protocell: Protocell): number {
    const maxEnergy = Number.isFinite(protocell.maxEnergy) && protocell.maxEnergy > 0
      ? protocell.maxEnergy
      : protocell.energy > this.maxProtocellEnergy + 1
        ? 100
        : this.founderProtocellEnergy;
    return this.clamp(protocell.energy / maxEnergy, 0.16, 1);
  }

  private countNearbyFood(x: number, y: number, radius: number): number {
    const particles = this.inspectionChemicalParticles ?? this.chemicalParticles;
    if (particles !== this.chemicalParticles || this.foodSpatialGrid.size === 0) {
      const radiusSq = radius * radius;
      let count = 0;
      for (const particle of particles) {
        if (!particle || particle.energy <= 0) continue;
        const dx = particle.x - x;
        const dy = particle.y - y;
        if (dx * dx + dy * dy <= radiusSq) count += 1;
      }
      return count;
    }

    const gx = Math.floor(this.clamp(x / this.foodGridCellSize, 0, this.foodGridCols - 1));
    const gy = Math.floor(this.clamp(y / this.foodGridCellSize, 0, this.foodGridRows - 1));
    const searchRadius = Math.max(1, Math.ceil(radius / this.foodGridCellSize));
    const radiusSq = radius * radius;
    let count = 0;

    for (let oy = -searchRadius; oy <= searchRadius; oy += 1) {
      const row = gy + oy;
      if (row < 0 || row >= this.foodGridRows) continue;

      for (let ox = -searchRadius; ox <= searchRadius; ox += 1) {
        const col = gx + ox;
        if (col < 0 || col >= this.foodGridCols) continue;

        const bucket = this.foodSpatialGrid.get(row * this.foodGridCols + col);
        if (!bucket) continue;

        for (const particleIndex of bucket) {
          const particle = this.chemicalParticles[particleIndex];
          if (!particle || particle.energy <= 0) continue;
          const dx = particle.x - x;
          const dy = particle.y - y;
          if (dx * dx + dy * dy <= radiusSq) count += 1;
        }
      }
    }

    return count;
  }

  private localDepositAmount(x: number, radius: number): number {
    const deposits = this.inspectionDepositCells ?? this.depositCells;
    const start = this.depositIndexForX(x - radius);
    const end = this.depositIndexForX(x + radius);
    let amount = 0;
    for (let index = start; index <= end; index += 1) {
      amount += deposits[index]?.amount ?? 0;
    }
    return amount;
  }

  private estimateVentLift(x: number, y: number): number {
    let lift = 0;
    for (const vent of this.vents) {
      const visual = VENTS[vent.id - 1];
      const mouthX = this.ventMouthX(visual);
      const mouthY = this.ventMouthY(visual);
      const upDistance = mouthY - y;
      if (upDistance < -this.height * 0.03 || upDistance > this.height * 0.18) continue;
      const t = this.clamp(upDistance / (this.height * 0.18), 0, 1);
      const plumeX = mouthX + visual.direction * this.width * t * 0.12;
      const spread = this.width * (vent.radius * visual.spread * 1.7 + t * 0.055);
      const dx = x - plumeX;
      const falloff = Math.exp(-(dx * dx) / Math.max(1, spread * spread));
      lift = Math.max(lift, falloff * this.effectiveActivity(vent) * visual.jet * this.ventFlowScale());
    }
    return lift;
  }

  private updateUpgradeParticles(): void {
    const nextParticles: UpgradeParticle[] = [];

    for (const upgrade of this.upgradeParticles) {
      if (upgrade.claimed) continue;

      const flow = this.sampleFlowInto(upgrade.x, upgrade.y, this.upgradeFlowScratch);
      const wobble = Math.sin(upgrade.id * 1.7 + upgrade.y * 0.015) * 0.0025;
      upgrade.vx += flow.vx * 0.16 + wobble + (Math.random() - 0.5) * 0.004;
      upgrade.vy += flow.vy * 0.08 + 0.023 + (Math.random() - 0.5) * 0.003;
      upgrade.x += upgrade.vx;
      upgrade.y += upgrade.vy;
      upgrade.vx *= 0.92;
      upgrade.vy *= 0.92;

      const floorY = this.substrateSurfaceY(upgrade.x) - upgrade.radius - 2;
      if (upgrade.y > floorY) {
        upgrade.y = floorY;
        upgrade.vx *= 0.7;
        upgrade.vy = Math.min(0, upgrade.vy) * 0.16;
      }

      const wallMargin = upgrade.radius + 12;
      if (upgrade.x < wallMargin) {
        upgrade.x = wallMargin;
        upgrade.vx = Math.abs(upgrade.vx) * 0.2;
      } else if (upgrade.x > this.width - wallMargin) {
        upgrade.x = this.width - wallMargin;
        upgrade.vx = -Math.abs(upgrade.vx) * 0.2;
      }

      for (const protocell of this.protocells) {
        this.ensureProtocellShape(protocell);
        const dx = upgrade.x - protocell.x;
        const dy = upgrade.y - protocell.y;
        const hitRadius = upgrade.radius + protocell.size * 1.28;
        if (dx * dx + dy * dy > hitRadius * hitRadius) continue;

        this.applyUpgradeToProtocell(protocell, upgrade.type);
        upgrade.claimed = true;
        break;
      }

      if (!upgrade.claimed && upgrade.y > -80 && upgrade.y < this.height + 80 && upgrade.x > -60 && upgrade.x < this.width + 60) {
        nextParticles.push(upgrade);
      }
    }

    this.upgradeParticles = nextParticles;
  }

  private updateProtocells(): void {
    this.consumedFoodThisFrame = 0;
    for (let index = this.protocells.length - 1; index >= 0; index -= 1) {
      const protocell = this.protocells[index];
      this.ensureProtocellShape(protocell);
      protocell.energy -= this.passiveEnergyDecay * (protocell.morphology.maintenanceMultiplier ?? 1);
      if (protocell.features.carnivorous) {
        protocell.energy -= this.predatorMaintenanceCostForSnapshot(protocell);
      }
      protocell.energy -= this.parasiteMaintenanceCostForSnapshot(protocell);
      if (protocell.energy <= 0) {
        continue;
      }

      const flow = this.sampleFlowInto(protocell.x, protocell.y, this.protocellFlowScratch);
      const flowStrength = Math.hypot(flow.vx, flow.vy);
      const collisionRadius = protocell.size * 1.25;
      const floorY = this.substrateSurfaceY(protocell.x) - collisionRadius - 2;
      const jitter = (0.001 + (1 - protocell.morphology.stability) * 0.0025) * (1 + flowStrength * 0.7);
      let touchingSubstrate = false;
      const massFactor = 1 / (1 + protocell.size * 0.62);
      const currentCoupling = protocell.morphology.flowCoupling + this.cellFlowCoupling * massFactor;
      const verticalCoupling = currentCoupling * 0.16;
      const upwardLift = flow.vy < 0 ? this.smoothstep(0.16, 0.42, flowStrength) : 1;
      const verticalFlow = flow.vy * verticalCoupling * upwardLift;
      const settling = this.protocellSinkRate(protocell);

      protocell.vx += flow.vx * currentCoupling + (Math.random() - 0.5) * jitter;
      protocell.vy += verticalFlow + settling + (Math.random() - 0.5) * jitter * 0.7;
      protocell.orientation = this.wrapAngle(protocell.orientation + protocell.angularVelocity);
      protocell.angularVelocity *= 0.88;
      if (Math.abs(protocell.angularVelocity) < 0.0001) protocell.angularVelocity = 0;
      this.applyFeatureMovement(protocell);
      const movementSlip = this.clamp(((protocell.features.movement?.impulseFlash ?? 0) - 0.45) / 0.55, 0, 1);
      if (protocell.energy <= 0) {
        continue;
      }
      protocell.x += protocell.vx;
      protocell.y += protocell.vy;
      const damping = this.clamp(0.9 - protocell.morphology.drag * 0.2 + movementSlip * 0.05, 0.66, 0.93);
      protocell.vx *= damping;
      protocell.vy *= damping;

      const offscreenMargin = Math.max(32, collisionRadius * 3);
      if (protocell.y < -offscreenMargin) {
        protocell.energy = 0;
        continue;
      }

      const wallMargin = collisionRadius + 12;
      if (protocell.x < wallMargin) {
        protocell.x = wallMargin;
        protocell.vx = Math.abs(protocell.vx) * 0.25;
      } else if (protocell.x > this.width - wallMargin) {
        protocell.x = this.width - wallMargin;
        protocell.vx = -Math.abs(protocell.vx) * 0.25;
      }

      if (protocell.y > floorY) {
        protocell.y = floorY;
        touchingSubstrate = true;
        protocell.vx *= 0.58 + movementSlip * 0.32;
        const upwardVelocity = Math.min(0, protocell.vy) * (0.04 + movementSlip * 0.38);
        protocell.vy = flow.vy < -0.32 && flowStrength > 0.42 ? flow.vy * (0.04 + movementSlip * 0.08) : upwardVelocity;
      } else if (Math.abs(protocell.y - floorY) < 1.8 && protocell.vy > -0.05) {
        touchingSubstrate = true;
      }

      if (protocell.features.carnivorous) {
        this.tryPredation(protocell, index);
      } else {
        if (protocell.parasiteLevel > 0) this.tryLegacyParasitism(protocell, index);
        this.absorbNearbyFood(protocell);
        if (touchingSubstrate && protocell.foodCount < this.replicationFoodTarget) {
          this.absorbNearbyDeposit(protocell);
        }
      }
      if (protocell.foodCount >= this.replicationFoodTarget) {
        this.splitProtocell(index);
      }
    }

    this.compactDeadProtocells();

    if (this.consumedFoodThisFrame > 0) {
      this.chemicalParticles = this.chemicalParticles.filter((particle) => particle.energy > 0);
    }
  }

  private compactDeadProtocells(): void {
    let write = 0;
    let deaths = 0;
    for (let read = 0; read < this.protocells.length; read += 1) {
      const protocell = this.protocells[read];
      if (protocell.energy <= 0) {
        deaths += 1;
        continue;
      }
      this.protocells[write] = protocell;
      write += 1;
    }

    if (deaths > 0) {
      this.protocells.length = write;
      this.protocellDeaths += deaths;
    }
  }

  private tryPredation(predator: Protocell, predatorIndex: number): void {
    if (this.protocellSpatialGrid.size === 0 || predator.energy <= 0) return;

    const captureRadius = predator.morphology.captureRadius * (predator.morphology.contactFactor ?? 1) + predator.size * 0.72;
    const captureRadiusSq = captureRadius * captureRadius;
    const gx = Math.floor(this.clamp(predator.x / this.protocellGridCellSize, 0, this.protocellGridCols - 1));
    const gy = Math.floor(this.clamp(predator.y / this.protocellGridCellSize, 0, this.protocellGridRows - 1));
    const searchRadius = Math.max(1, Math.ceil(captureRadius / this.protocellGridCellSize));
    let bestTarget: Protocell | null = null;
    let bestDistanceSq = Number.POSITIVE_INFINITY;

    for (let oy = -searchRadius; oy <= searchRadius; oy += 1) {
      const y = gy + oy;
      if (y < 0 || y >= this.protocellGridRows) continue;

      for (let ox = -searchRadius; ox <= searchRadius; ox += 1) {
        const x = gx + ox;
        if (x < 0 || x >= this.protocellGridCols) continue;

        const bucket = this.protocellSpatialGrid.get(y * this.protocellGridCols + x);
        if (!bucket) continue;

        for (const targetIndex of bucket) {
          if (targetIndex === predatorIndex) continue;
          const target = this.protocells[targetIndex];
          if (!target || target === predator || target.energy <= 0) continue;
          if (!this.canLegacyPredatorEat(predator, target)) continue;

          const dx = target.x - predator.x;
          const dy = target.y - predator.y;
          const distanceSq = dx * dx + dy * dy;
          if (distanceSq > captureRadiusSq || distanceSq >= bestDistanceSq) continue;

          bestTarget = target;
          bestDistanceSq = distanceSq;
        }
      }
    }

    if (!bestTarget) return;

    const wallLevel = Math.max(0, Math.floor(bestTarget.features?.cellWall?.level ?? 0));
    if (wallLevel > 0) {
      const breachLevel = Math.max(0, Math.floor(predator.features?.lyticBreach?.level ?? 0));
      if (breachLevel < wallLevel) {
        predator.energy = Math.max(0, predator.energy - 0.5);
        const dx = bestTarget.x - predator.x;
        const dy = bestTarget.y - predator.y;
        const distance = Math.max(0.001, Math.hypot(dx, dy));
        predator.vx -= (dx / distance) * 0.06;
        predator.vy -= (dy / distance) * 0.04;
        bestTarget.vx += (dx / distance) * 0.08;
        bestTarget.vy += (dy / distance) * 0.04;
        return;
      }
    }

    const targetEnergy = Math.max(0, Number.isFinite(bestTarget.energy) ? bestTarget.energy : 0);
    const targetStoredUnits = Math.max(0, Number.isFinite(bestTarget.energyUnitsConsumed) ? bestTarget.energyUnitsConsumed : 0);
    const gained = Math.max(1, (targetEnergy + targetStoredUnits) * 0.1);
    bestTarget.energy = 0;
    predator.energy += gained;
    predator.energyUnitsConsumed += gained;
    predator.foodCount += Math.min(gained, Math.max(0, this.replicationFoodTarget - predator.foodCount));
    predator.size = predator.baseSize + predator.foodCount * this.protocellGrowthStep;
    this.predationEvents += 1;
  }

  private tryLegacyParasitism(parasite: Protocell, parasiteIndex: number): void {
    if (this.protocellSpatialGrid.size === 0 || parasite.energy <= 0 || parasite.features.carnivorous) return;
    const level = this.clamp(Math.floor(parasite.parasiteLevel ?? 0), 0, Math.max(1, Math.floor(this.snapshotSettings?.maxParasiteLevel ?? 3)));
    if (level <= 0) return;

    const contactRadius = parasite.size * (1.15 + level * 0.08) + parasite.morphology.captureRadius * 0.36 * (parasite.morphology.contactFactor ?? 1);
    const captureRadiusSq = (contactRadius + this.maxProtocellSize) ** 2;
    const gx = Math.floor(this.clamp(parasite.x / this.protocellGridCellSize, 0, this.protocellGridCols - 1));
    const gy = Math.floor(this.clamp(parasite.y / this.protocellGridCellSize, 0, this.protocellGridRows - 1));
    const searchRadius = Math.max(1, Math.ceil((contactRadius + this.maxProtocellSize) / this.protocellGridCellSize));
    let host: Protocell | null = null;
    let bestScore = Number.POSITIVE_INFINITY;

    for (let oy = -searchRadius; oy <= searchRadius; oy += 1) {
      const y = gy + oy;
      if (y < 0 || y >= this.protocellGridRows) continue;
      for (let ox = -searchRadius; ox <= searchRadius; ox += 1) {
        const x = gx + ox;
        if (x < 0 || x >= this.protocellGridCols) continue;
        const bucket = this.protocellSpatialGrid.get(y * this.protocellGridCols + x);
        if (!bucket) continue;
        for (const targetIndex of bucket) {
          if (targetIndex === parasiteIndex) continue;
          const target = this.protocells[targetIndex];
          if (!target || target.energy <= (this.snapshotSettings?.parasiteMinHostEnergy ?? 3)) continue;
          const dx = target.x - parasite.x;
          const dy = target.y - parasite.y;
          const distanceSq = dx * dx + dy * dy;
          const effectiveRadius = contactRadius + target.size * 0.72;
          if (distanceSq > effectiveRadius * effectiveRadius || distanceSq > captureRadiusSq) continue;
          const score = Math.sqrt(distanceSq) - target.energy * 0.015;
          if (score >= bestScore) continue;
          host = target;
          bestScore = score;
        }
      }
    }

    if (!host) return;

    const resistance = Math.max(0, Math.floor(host.parasiteResistance ?? 0));
    const difference = level - resistance;
    const resistanceFactor = difference >= 0 ? 1 + difference * 0.22 : difference === -1 ? 0.45 : difference === -2 ? 0.2 : 0.08;
    const siphonRate = (this.snapshotSettings?.parasiteSiphonRate ?? 0.035) * (0.72 + level * 0.48) * (parasite.morphology.contactFactor ?? 1) * this.clamp(resistanceFactor, 0.05, 1.55);
    const minHostEnergy = this.snapshotSettings?.parasiteMinHostEnergy ?? 3;
    const drained = Math.min(Math.max(0, host.energy - minHostEnergy), siphonRate);
    if (drained <= 0) return;

    host.energy = Math.max(0, host.energy - drained);
    parasite.energy = this.clamp(parasite.energy + drained * (this.snapshotSettings?.parasiteSiphonEfficiency ?? 0.65), 0, parasite.maxEnergy);
    parasite.energyUnitsConsumed += drained / 12;
  }

  private absorbNearbyFood(protocell: Protocell): void {
    if (this.chemicalParticles.length === 0 || this.foodSpatialGrid.size === 0) return;

    const gx = Math.floor(this.clamp(protocell.x / this.foodGridCellSize, 0, this.foodGridCols - 1));
    const gy = Math.floor(this.clamp(protocell.y / this.foodGridCellSize, 0, this.foodGridRows - 1));
    const baseAbsorbRadius = protocell.morphology.captureRadius + protocell.foodCount * this.protocellGrowthStep * 0.7;
    const searchRadius = Math.max(1, Math.ceil((baseAbsorbRadius + 4) / this.foodGridCellSize));

    for (let oy = -searchRadius; oy <= searchRadius; oy += 1) {
      const y = gy + oy;
      if (y < 0 || y >= this.foodGridRows) continue;

      for (let ox = -searchRadius; ox <= searchRadius; ox += 1) {
        const x = gx + ox;
        if (x < 0 || x >= this.foodGridCols) continue;

        const bucket = this.foodSpatialGrid.get(y * this.foodGridCols + x);
        if (!bucket) continue;

        for (const particleIndex of bucket) {
          const particle = this.chemicalParticles[particleIndex];
          if (!particle || particle.energy <= 0) continue;

          const dx = particle.x - protocell.x;
          const dy = particle.y - protocell.y;
          const absorbRadius = baseAbsorbRadius + Math.max(2, particle.size);
          if (dx * dx + dy * dy > absorbRadius * absorbRadius) continue;

          const mealEnergy = particle.energy;
          particle.energy = 0;
          this.consumedFoodThisFrame += 1;
          protocell.foodCount += 1;
          protocell.energyUnitsConsumed += 1;
          protocell.energy = this.clamp(protocell.energy + mealEnergy * 0.9, 0, this.maxProtocellEnergy);
          protocell.size = protocell.baseSize + protocell.foodCount * this.protocellGrowthStep;
          if (protocell.foodCount >= this.replicationFoodTarget) return;
        }
      }
    }
  }

  private absorbNearbyDeposit(protocell: Protocell): void {
    const needed = this.replicationFoodTarget - protocell.foodCount;
    if (needed <= 0) return;

    const cellWidth = this.width / this.depositCellCount;
    const captureWidth = protocell.morphology.captureRadius + protocell.size * 0.55;
    const start = this.depositIndexForX(protocell.x - captureWidth);
    const end = this.depositIndexForX(protocell.x + captureWidth);
    const uptakeRate =
      this.depositUptakeRate *
      (protocell.morphology.feedingEfficiency ?? 1) *
      (1 + this.clamp(protocell.size / this.founderProtocellSize - 1, 0, 1) * 0.25);
    let remaining = Math.min(needed, uptakeRate);

    for (let index = start; index <= end && remaining > 0; index += 1) {
      const cell = this.depositCells[index];
      if (!cell || cell.amount <= 0.002) continue;

      const cellX = (index + 0.5) * cellWidth;
      const distance = Math.abs(cellX - protocell.x);
      const influence = this.clamp(1 - distance / Math.max(1, captureWidth + cellWidth * 0.5), 0, 1);
      if (influence <= 0) continue;

      const bite = Math.min(cell.amount, remaining * (0.35 + influence * 0.65));
      if (bite <= 0) continue;

      cell.amount -= bite;
      protocell.foodCount += bite;
      protocell.energyUnitsConsumed += bite;
      protocell.energy = this.clamp(protocell.energy + bite * 0.7, 0, this.maxProtocellEnergy);
      remaining -= bite;
    }

    if (protocell.foodCount > 0) {
      protocell.size = protocell.baseSize + protocell.foodCount * this.protocellGrowthStep;
    }
  }

  private splitProtocell(index: number): void {
    const parent = this.protocells[index];
    const firstBaseSize = this.mutateProtocellSize(parent.baseSize);
    const secondBaseSize = this.mutateProtocellSize(parent.baseSize);
    const [firstFeatures, secondFeatures] = this.createDaughterFeatures(parent.features);
    const firstBuoyancy = this.mutateProtocellBuoyancy(parent.buoyancy);
    const secondBuoyancy = this.mutateProtocellBuoyancy(parent.buoyancy);
    const angle = Math.random() * Math.PI * 2;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle) * 0.45;
    const largestSize = Math.max(firstBaseSize, secondBaseSize, parent.baseSize);
    const offset = largestSize * 0.62;
    const inheritedVx = parent.vx * 0.45;
    const inheritedVy = parent.vy * 0.45;
    const daughterEnergy = Math.max(0.65, parent.energy * 0.48);
    const daughterEnergyUnits = Math.max(0, parent.energyUnitsConsumed * 0.48);
    const first = this.createProtocell(
      parent.x + dx * offset,
      parent.y + dy * offset,
      inheritedVx,
      inheritedVy,
      firstBaseSize,
      this.mutateMembrane(parent.membrane),
      parent.generation + 1,
      parent.lineageId,
      firstFeatures,
      daughterEnergy,
      daughterEnergyUnits,
      firstBuoyancy
    );
    const second = this.createProtocell(
      parent.x - dx * offset,
      parent.y - dy * offset,
      inheritedVx,
      inheritedVy,
      secondBaseSize,
      this.mutateMembrane(parent.membrane),
      parent.generation + 1,
      parent.lineageId,
      secondFeatures,
      daughterEnergy,
      daughterEnergyUnits,
      secondBuoyancy
    );
    first.orientation = this.wrapAngle(parent.orientation + (Math.random() - 0.5) * 0.36);
    second.orientation = this.wrapAngle(parent.orientation + (Math.random() - 0.5) * 0.36);
    first.angularVelocity = parent.angularVelocity * 0.35 + (Math.random() - 0.5) * 0.024;
    second.angularVelocity = parent.angularVelocity * 0.35 + (Math.random() - 0.5) * 0.024;
    first.colorGenome = this.mutateColorGenome(parent.colorGenome);
    second.colorGenome = this.mutateColorGenome(parent.colorGenome);
    first.parasiteLevel = this.mutateParasiteLevel(parent.parasiteLevel, first.features);
    second.parasiteLevel = this.mutateParasiteLevel(parent.parasiteLevel, second.features);
    first.parasiteResistance = this.mutateParasiteResistance(parent.parasiteResistance);
    second.parasiteResistance = this.mutateParasiteResistance(parent.parasiteResistance);
    this.protocells[index] = first;
    this.protocells.push(second);
    this.protocellReplications += 1;
  }

  private createProtocell(
    x: number,
    y: number,
    vx: number,
    vy: number,
    baseSize = this.founderProtocellSize,
    membrane = this.createFounderMembrane(),
    generation = 0,
    lineageId = this.nextProtocellLineageId++,
    features: CellFeatures = this.createDefaultFeatures(),
    energy = this.founderProtocellEnergy,
    energyUnitsConsumed = 0,
    buoyancy = DEFAULT_PROTOCELL_BUOYANCY
  ): Protocell {
    const clampedBaseSize = this.clamp(baseSize, this.minProtocellSize, this.maxProtocellSize);
    const normalizedMembrane = this.normalizeMembrane(membrane);
    return {
      id: this.nextProtocellId++,
      x,
      y,
      vx,
      vy,
      orientation: Math.random() * Math.PI * 2,
      angularVelocity: 0,
      size: clampedBaseSize,
      baseSize: clampedBaseSize,
      buoyancy: this.clamp(buoyancy, 0, 1),
      energy: Math.max(0, energy),
      maxEnergy: this.maxProtocellEnergy,
      energyUnitsConsumed,
      foodCount: 0,
      foodEatenSinceDivision: 0,
      generation,
      lineageId,
      speciesId: "species_0",
      colorGenome: this.createFounderColorGenome(),
      parasiteLevel: 0,
      parasiteResistance: 0,
      membrane: normalizedMembrane,
      morphology: this.computeMorphology(normalizedMembrane, clampedBaseSize),
      features: this.cloneFeatures(features)
    };
  }

  private createDefaultFeatures(): CellFeatures {
    return {};
  }

  private cloneFeatures(features?: Partial<CellFeatures> & { randomMovement?: boolean }): CellFeatures {
    const movement = features?.movement ? this.cloneMovementTrait(features.movement) : features?.randomMovement ? this.createInitialMovementTrait() : undefined;
    const carnivorous = features?.carnivorous ? this.createCarnivorousTrait(features.carnivorous) : undefined;
    return {
      movement,
      carnivorous,
      cellWall: !carnivorous && features?.cellWall
        ? {
            level: Math.max(1, Math.floor(features.cellWall.level)),
            costMultiplier: this.armsRaceTraitCostMultiplier(features.cellWall)
          }
        : undefined,
      lyticBreach: carnivorous && features?.lyticBreach
        ? {
            level: Math.max(1, Math.floor(features.lyticBreach.level)),
            costMultiplier: this.armsRaceTraitCostMultiplier(features.lyticBreach)
          }
        : undefined
    };
  }

  private applyUpgradeToProtocell(protocell: Protocell, type: UpgradeType): void {
    if (type === "movement") {
      if (!protocell.features.movement) protocell.features = this.acquireMovement(protocell.features);
      else this.addMovementFlagellum(protocell.features.movement);
      return;
    }

    if (type === "rhythmicBeating") {
      if (!protocell.features.movement) protocell.features = this.acquireMovement(protocell.features);
      if (protocell.features.movement) {
        while (protocell.features.movement.flagella.length < 2) {
          if (!this.addMovementFlagellum(protocell.features.movement)) break;
        }
        this.activateRhythmicBeating(protocell.features.movement);
      }
      return;
    }

    if (type === "carnivorous") {
      protocell.features.carnivorous = protocell.features.carnivorous
        ? this.createCarnivorousTrait({
            ...protocell.features.carnivorous,
            level: protocell.features.carnivorous.level + 1
        })
        : this.createCarnivorousTrait();
      delete protocell.features.cellWall;
      protocell.parasiteLevel = 0;
      return;
    }

    if (type === "cellWall") {
      if (protocell.features.carnivorous) return;
      protocell.features.cellWall = {
        level: Math.min(5, Math.max(0, Math.floor(protocell.features.cellWall?.level ?? 0)) + 1),
        costMultiplier: this.armsRaceTraitCostMultiplier(protocell.features.cellWall)
      };
      delete protocell.features.lyticBreach;
      return;
    }

    if (type === "parasitism") {
      if (protocell.features.carnivorous) return;
      protocell.parasiteLevel = this.clamp(
        Math.floor(protocell.parasiteLevel ?? 0) + 1,
        1,
        Math.max(1, Math.floor(this.snapshotSettings?.maxParasiteLevel ?? 3))
      );
      return;
    }

    if (!protocell.features.carnivorous) return;
    protocell.features.lyticBreach = {
      level: Math.min(5, Math.max(0, Math.floor(protocell.features.lyticBreach?.level ?? 0)) + 1),
      costMultiplier: this.armsRaceTraitCostMultiplier(protocell.features.lyticBreach)
    };
    delete protocell.features.cellWall;
  }

  private applyFeatureMovement(protocell: Protocell): void {
    const movement = protocell.features.movement;
    if (!movement) return;

    movement.impulseFlash = Math.max(0, movement.impulseFlash - 0.045);
    movement.cooldown -= 1;
    if (movement.cooldown > 0) return;

    const sizePenalty =
      this.clamp(this.founderProtocellSize / Math.max(1, protocell.baseSize), 0.58, 1.25) *
      this.clamp(protocell.morphology.swimmingEfficiency ?? 1, 0.6, 1.4);
    const activeFlagella = this.activePulseFlagella(movement);
    protocell.angularVelocity += (Math.random() - 0.5) * 2 * movement.headingDrift * 0.35;
    if (Math.random() < movement.tumbleChance) {
      protocell.angularVelocity += (Math.random() - 0.5) * 2 * movement.tumbleStrength * 0.22;
    }
    protocell.angularVelocity = this.clamp(protocell.angularVelocity, -0.45, 0.45);
    const impulse = this.flagellumImpulse(activeFlagella, protocell.orientation, movement.pulseJitter);

    protocell.vx += impulse.x * this.movementImpulseScale * sizePenalty;
    protocell.vy += impulse.y * this.movementImpulseScale * sizePenalty;
    protocell.angularVelocity = this.clamp(
      protocell.angularVelocity + impulse.torque * 0.035 * sizePenalty * this.clamp(protocell.morphology.turningEfficiency ?? 1, 0.45, 1.35),
      -0.45,
      0.45
    );

    const movementCost = activeFlagella.reduce(
      (total, flagellum) => total + Math.max(0.05, flagellum.force * 0.8),
      0
    );
    protocell.energy -= movementCost;
    movement.impulseFlash = 1;
    if (movement.pulseMode === "pattern" && movement.pulsePattern.length > 0) {
      movement.patternIndex = (movement.patternIndex + 1) % movement.pulsePattern.length;
    }
    movement.cooldown = movement.interval * (0.86 + Math.random() * 0.28);
    movement.headingOffset = protocell.orientation;
  }

  private createDaughterFeatures(parentFeatures: CellFeatures): [CellFeatures, CellFeatures] {
    const first = this.cloneFeatures(parentFeatures);
    const second = this.cloneFeatures(parentFeatures);

    if (first.movement && Math.random() < this.baseMutationRate) {
      first.movement = this.mutateMovementTrait(first.movement);
      if (!first.movement) delete first.movement;
    }
    if (second.movement && Math.random() < this.baseMutationRate) {
      second.movement = this.mutateMovementTrait(second.movement);
      if (!second.movement) delete second.movement;
    }

    if (Math.random() < this.featureMutationChance) this.applyEvolutionaryJump(first);
    if (Math.random() < this.featureMutationChance) this.applyEvolutionaryJump(second);

    return [first, second];
  }

  private applyEvolutionaryJump(features: CellFeatures): void {
    this.evolutionaryJumpEvents += 1;
    const feature = this.pickInnovationType(features);
    if (feature === "movement") {
      if (features.movement) {
        if (this.addMovementFlagellum(features.movement)) this.featureGainEvents += 1;
        else features.movement = this.mutateMovementTrait(features.movement);
      } else {
        features.movement = this.createInitialMovementTrait();
        this.featureGainEvents += 1;
      }
      return;
    }

    if (feature === "rhythmicBeating") {
      if (features.movement && this.activateRhythmicBeating(features.movement)) this.featureGainEvents += 1;
      return;
    }

    if (feature === "parasitism") {
      this.featureLossEvents += 1;
      return;
    }

    if (features.carnivorous) {
      delete features.carnivorous;
      delete features.lyticBreach;
      this.featureLossEvents += 1;
    } else {
      features.carnivorous = this.createCarnivorousTrait();
      delete features.cellWall;
      this.featureGainEvents += 1;
    }
  }

  private pickInnovationType(features?: CellFeatures): "movement" | "carnivorous" | "rhythmicBeating" | "parasitism" {
    const entries = INNOVATION_WEIGHTS.filter((entry) => {
      if (entry.type !== "rhythmicBeating") return true;
      return Boolean(features?.movement && features.movement.flagella.length > 1 && !features.movement.rhythmicBeating?.enabled);
    });
    const totalWeight = entries.reduce((total, entry) => total + entry.weight, 0);
    let pick = Math.random() * totalWeight;
    for (const entry of entries) {
      pick -= entry.weight;
      if (pick <= 0) return entry.type;
    }
    return "movement";
  }

  private acquireMovement(features: CellFeatures): CellFeatures {
    return {
      ...this.cloneFeatures(features),
      movement: this.createInitialMovementTrait()
    };
  }

  private acquireCarnivory(features: CellFeatures): CellFeatures {
    const next = {
      ...this.cloneFeatures(features),
      carnivorous: this.createCarnivorousTrait()
    };
    delete next.cellWall;
    return next;
  }

  private createCarnivorousTrait(source?: Partial<CarnivorousTrait>): CarnivorousTrait {
    return {
      enabled: true,
      level: this.clamp(
        Math.floor(source?.level ?? 1),
        1,
        Math.max(1, Math.floor(this.snapshotSettings?.maxPredatorLevel ?? 5))
      ),
      costMultiplier: this.clamp(
        Number.isFinite(source?.costMultiplier) ? source!.costMultiplier! : 1,
        this.clamp(this.snapshotSettings?.predatorMinCostMultiplier ?? 0.3, 0, 1),
        1
      )
    };
  }

  private createInitialMovementTrait(): MovementTrait {
    const interval = 120 + Math.random() * 140;
    return {
      flagella: [
        {
          angle: Math.random() * Math.PI * 2,
          force: 0.05 + Math.random() * 0.11
        }
      ],
      interval,
      cooldown: 20 + Math.random() * Math.min(70, interval),
      mutationRate: 0.05,
      impulseFlash: 0,
      pulseMode: "synchronous",
      pulsePattern: [0],
      patternIndex: 0,
      headingOffset: Math.random() * Math.PI * 2,
      headingDrift: 0.01 + Math.random() * 0.03,
      pulseJitter: 0.03 + Math.random() * 0.09,
      tumbleChance: 0.01 + Math.random() * 0.03,
      tumbleStrength: 0.4 + Math.random() * 0.8
    };
  }

  private cloneMovementTrait(movement: MovementTrait): MovementTrait {
    const legacy = movement as Partial<MovementTrait> & { direction?: number; force?: number; directionalNoise?: number };
    const sourceFlagella =
      Array.isArray(movement.flagella) && movement.flagella.length > 0
        ? movement.flagella
        : [
            {
              angle: Number.isFinite(legacy.direction) ? legacy.direction! : Math.random() * Math.PI * 2,
              force: Number.isFinite(legacy.force) ? (legacy.force! > MAX_FLAGELLUM_FORCE ? legacy.force! / this.movementImpulseScale : legacy.force!) : 0.3
            }
          ];
    const flagella = sourceFlagella.slice(0, 6).map((flagellum) => this.normalizeFlagellum(flagellum));
    const hasRhythmicBeating = flagella.length > 1 && Boolean(movement.rhythmicBeating?.enabled || legacy.pulseMode === "pattern");
    const pulsePattern = this.normalizePulsePattern(legacy.pulsePattern, flagella.length);
    return {
      flagella,
      interval: this.clamp(Number.isFinite(movement.interval) ? movement.interval : 240, 30, 600),
      cooldown: this.clamp(Number.isFinite(movement.cooldown) ? movement.cooldown : Math.random() * 180, 0, 600),
      mutationRate: this.clamp(Number.isFinite(movement.mutationRate) ? movement.mutationRate : 0.05, 0.01, 0.16),
      impulseFlash: this.clamp(Number.isFinite(movement.impulseFlash) ? movement.impulseFlash : 0, 0, 1),
      rhythmicBeating: hasRhythmicBeating ? { enabled: true } : undefined,
      pulseMode: hasRhythmicBeating ? "pattern" : "synchronous",
      pulsePattern: hasRhythmicBeating ? pulsePattern : [0],
      patternIndex: Math.floor(this.clamp(Number.isFinite(legacy.patternIndex) ? legacy.patternIndex! : 0, 0, Math.max(0, pulsePattern.length - 1))),
      headingOffset: this.wrapAngle(Number.isFinite(legacy.headingOffset) ? legacy.headingOffset! : Math.random() * Math.PI * 2),
      headingDrift: this.clamp(Number.isFinite(legacy.headingDrift) ? legacy.headingDrift! : 0.02, 0, 0.08),
      pulseJitter: this.clamp(
        Number.isFinite(legacy.pulseJitter)
          ? legacy.pulseJitter!
          : Number.isFinite(legacy.directionalNoise)
            ? Math.min(0.12, legacy.directionalNoise!)
            : 0.08,
        0,
        0.35
      ),
      tumbleChance: this.clamp(Number.isFinite(legacy.tumbleChance) ? legacy.tumbleChance! : 0.02, 0, 0.12),
      tumbleStrength: this.clamp(Number.isFinite(legacy.tumbleStrength) ? legacy.tumbleStrength! : 0.8, 0.2, 1.8)
    };
  }

  private mutateMovementTrait(parent: MovementTrait): MovementTrait | undefined {
    const movement = this.cloneMovementTrait(parent);
    const rate = movement.mutationRate;

    for (const flagellum of movement.flagella) {
      if (Math.random() < 0.58 + rate) {
        flagellum.angle = this.wrapAngle(flagellum.angle + (Math.random() - 0.5) * 0.5);
      }
      if (Math.random() < 0.45 + rate) {
        flagellum.force += Math.random() < 0.5 ? -FLAGELLUM_FORCE_STEP : FLAGELLUM_FORCE_STEP;
        flagellum.force = this.clamp(flagellum.force, MIN_FLAGELLUM_FORCE, MAX_FLAGELLUM_FORCE);
      }
    }

    if (Math.random() < 0.018 + rate * 0.18) this.addMovementFlagellum(movement);
    if (movement.flagella.length > 1 && Math.random() < 0.012 + rate * 0.14) {
      movement.flagella.splice(Math.floor(Math.random() * movement.flagella.length), 1);
    }

    if (movement.flagella.length === 0) return undefined;

    this.mutatePulsePattern(movement);
    if (Math.random() < 0.42 + rate) {
      movement.headingDrift = this.clamp(movement.headingDrift + (Math.random() - 0.5) * 0.016, 0, 0.08);
    }
    if (Math.random() < 0.42 + rate) {
      movement.pulseJitter = this.clamp(movement.pulseJitter + (Math.random() - 0.5) * 0.07, 0, 0.35);
    }
    if (Math.random() < 0.36 + rate) {
      movement.tumbleChance = this.clamp(movement.tumbleChance + (Math.random() - 0.5) * 0.024, 0, 0.12);
    }
    if (Math.random() < 0.36 + rate) {
      movement.tumbleStrength = this.clamp(movement.tumbleStrength + (Math.random() - 0.5) * 0.24, 0.2, 1.8);
    }
    if (Math.random() < 0.5 + rate) movement.headingOffset = this.wrapAngle(movement.headingOffset + (Math.random() - 0.5) * 0.32);
    movement.interval = this.clamp(movement.interval * (1 + (Math.random() - 0.5) * (0.3 + rate)), 30, 600);
    movement.cooldown = Math.random() * movement.interval;
    movement.impulseFlash = 0;
    movement.mutationRate = this.clamp(movement.mutationRate * (1 + (Math.random() - 0.5) * 0.16), 0.01, 0.16);
    this.normalizeRhythmicBeating(movement);
    movement.patternIndex = Math.floor(this.clamp(movement.patternIndex, 0, Math.max(0, movement.pulsePattern.length - 1)));
    return movement;
  }

  private normalizeFlagellum(flagellum: Partial<Flagellum>): Flagellum {
    return {
      angle: this.wrapAngle(Number.isFinite(flagellum.angle) ? flagellum.angle! : Math.random() * Math.PI * 2),
      force: this.clamp(Number.isFinite(flagellum.force) ? flagellum.force! : 0.25, MIN_FLAGELLUM_FORCE, MAX_FLAGELLUM_FORCE)
    };
  }

  private addMovementFlagellum(movement: MovementTrait): boolean {
    if (movement.flagella.length >= 6) return false;
    movement.flagella.push(this.normalizeFlagellum({ angle: Math.random() * Math.PI * 2, force: 0.05 + Math.random() * 0.13 }));
    if (movement.rhythmicBeating?.enabled) {
      movement.pulsePattern = this.normalizePulsePattern(movement.pulsePattern, movement.flagella.length);
    }
    return true;
  }

  private normalizePulsePattern(pattern: number[] | undefined, flagellaCount: number): number[] {
    if (flagellaCount <= 0) return [];
    if (!Array.isArray(pattern) || pattern.length === 0) return [0];

    return pattern.slice(0, MAX_PULSE_PATTERN_LENGTH).map((entry) => {
      const index = Math.floor(Number.isFinite(entry) ? entry : 0);
      return this.clamp(index, 0, flagellaCount - 1);
    });
  }

  private activateRhythmicBeating(movement: MovementTrait): boolean {
    if (movement.flagella.length <= 1 || movement.rhythmicBeating?.enabled) return false;
    movement.rhythmicBeating = { enabled: true };
    movement.pulseMode = "pattern";
    movement.pulsePattern = movement.flagella.map((_, index) => index).slice(0, MAX_PULSE_PATTERN_LENGTH);
    movement.patternIndex = 0;
    return true;
  }

  private normalizeRhythmicBeating(movement: MovementTrait): void {
    if (!movement.rhythmicBeating?.enabled || movement.flagella.length <= 1) {
      delete movement.rhythmicBeating;
      movement.pulseMode = "synchronous";
      movement.pulsePattern = [0];
      movement.patternIndex = 0;
      return;
    }

    movement.pulseMode = "pattern";
    movement.pulsePattern = this.normalizePulsePattern(movement.pulsePattern, movement.flagella.length);
    movement.patternIndex = Math.floor(this.clamp(movement.patternIndex, 0, Math.max(0, movement.pulsePattern.length - 1)));
  }

  private mutatePulsePattern(movement: MovementTrait): void {
    this.normalizeRhythmicBeating(movement);
    if (!movement.rhythmicBeating?.enabled) return;
    const pattern = this.normalizePulsePattern(movement.pulsePattern, movement.flagella.length);

    if (pattern.length < MAX_PULSE_PATTERN_LENGTH && Math.random() < 0.38) {
      pattern.push(Math.floor(Math.random() * movement.flagella.length));
    } else {
      const index = Math.floor(Math.random() * pattern.length);
      pattern[index] = Math.floor(Math.random() * movement.flagella.length);
    }
    movement.pulsePattern = pattern;
    movement.patternIndex = Math.floor(this.clamp(movement.patternIndex, 0, Math.max(0, pattern.length - 1)));
  }

  private activePulseFlagella(movement: MovementTrait): Flagellum[] {
    if (!movement.rhythmicBeating?.enabled || movement.pulseMode !== "pattern" || movement.flagella.length <= 1) return movement.flagella;

    const pattern = this.normalizePulsePattern(movement.pulsePattern, movement.flagella.length);
    const step = pattern.length > 0 ? pattern[movement.patternIndex % pattern.length] : 0;
    return [movement.flagella[this.clamp(step, 0, movement.flagella.length - 1)]];
  }

  private isFlagellumActiveForCurrentPulse(movement: MovementTrait, index: number): boolean {
    if (!movement.rhythmicBeating?.enabled || movement.pulseMode !== "pattern" || movement.flagella.length <= 1) return true;

    const pattern = this.normalizePulsePattern(movement.pulsePattern, movement.flagella.length);
    const step = pattern.length > 0 ? pattern[movement.patternIndex % pattern.length] : 0;
    return index === step;
  }

  private totalMovementForce(movement: MovementTrait): number {
    return this.netFlagellumImpulse(movement).totalAbsoluteForce;
  }

  private dominantMovementDirection(movement?: MovementTrait): number {
    if (!movement || movement.flagella.length === 0) return 0;
    const impulse = this.currentPulseImpulse(movement);
    if (Math.abs(impulse.x) + Math.abs(impulse.y) > 0.001) return Math.atan2(impulse.y, impulse.x);
    return this.wrapAngle(movement.flagella[0].angle + Math.PI);
  }

  private dominantMovementDirectionForCell(protocell: Protocell): number {
    const movement = protocell.features.movement;
    if (!movement || movement.flagella.length === 0) return 0;
    const impulse = this.currentPulseImpulseForCell(protocell);
    if (Math.abs(impulse.x) + Math.abs(impulse.y) > 0.001) return Math.atan2(impulse.y, impulse.x);
    return this.wrapAngle(protocell.orientation + movement.flagella[0].angle + Math.PI);
  }

  private currentPulseImpulse(movement: MovementTrait): { x: number; y: number; totalAbsoluteForce: number; torque: number } {
    return this.flagellumImpulse(this.activePulseFlagella(movement), movement.headingOffset, 0);
  }

  private currentPulseImpulseForCell(protocell: Protocell): { x: number; y: number; totalAbsoluteForce: number; torque: number } {
    const movement = protocell.features.movement;
    if (!movement) return { x: 0, y: 0, totalAbsoluteForce: 0, torque: 0 };
    return this.flagellumImpulse(this.activePulseFlagella(movement), protocell.orientation, 0);
  }

  private netFlagellumImpulse(movement: MovementTrait): { x: number; y: number; totalAbsoluteForce: number; torque: number } {
    return this.flagellumImpulse(movement.flagella, movement.headingOffset, 0);
  }

  private flagellumImpulse(flagella: Flagellum[], orientation = 0, pulseJitter = 0): { x: number; y: number; totalAbsoluteForce: number; torque: number } {
    let x = 0;
    let y = 0;
    let totalAbsoluteForce = 0;
    let torque = 0;
    for (const flagellum of flagella) {
      const force = this.clamp(Number.isFinite(flagellum.force) ? flagellum.force : 0, MIN_FLAGELLUM_FORCE, MAX_FLAGELLUM_FORCE);
      const jitter = pulseJitter > 0 ? (Math.random() * 2 - 1) * pulseJitter : 0;
      const attachmentAngle = this.wrapAngle(flagellum.angle + orientation);
      const forceAngle = this.wrapAngle(attachmentAngle + jitter + Math.PI);
      x += Math.cos(forceAngle) * force;
      y += Math.sin(forceAngle) * force;
      torque += Math.sin(forceAngle - attachmentAngle) * force;
      totalAbsoluteForce += force;
    }
    return { x, y, totalAbsoluteForce, torque };
  }

  private protocellBodyColor(protocell: Protocell): string {
    return this.colorGenomeToHex(protocell.colorGenome, protocell.lineageId);
  }

  private cloneColorGenome(input: unknown, lineageSeed?: unknown): ColorGenome {
    if (input && typeof input === "object") {
      const raw = input as Partial<ColorGenome>;
      const legacy = input as { hue?: unknown; saturation?: unknown; lightness?: unknown };
      if (Number.isFinite(raw.r) || Number.isFinite(raw.g) || Number.isFinite(raw.b)) {
        return {
          r: Math.round(this.clamp(Number.isFinite(raw.r) ? raw.r! : 255, 45, 255)),
          g: Math.round(this.clamp(Number.isFinite(raw.g) ? raw.g! : 255, 45, 255)),
          b: Math.round(this.clamp(Number.isFinite(raw.b) ? raw.b! : 255, 45, 255))
        };
      }
      if (Number.isFinite(legacy.hue) || Number.isFinite(legacy.saturation) || Number.isFinite(legacy.lightness)) {
        return this.hslToRgb(
          this.wrapDegrees(Number.isFinite(legacy.hue) ? Number(legacy.hue) : this.seededHue(lineageSeed)),
          this.clamp(Number.isFinite(legacy.saturation) ? Number(legacy.saturation) : 0.68, 0, 1),
          this.clamp(Number.isFinite(legacy.lightness) ? Number(legacy.lightness) : 0.6, 0, 1)
        );
      }
      return {
        r: 255,
        g: 255,
        b: 255
      };
    }

    return { r: 255, g: 255, b: 255 };
  }

  private createFounderColorGenome(): ColorGenome {
    return { r: 255, g: 255, b: 255 };
  }

  private mutateColorGenome(parent: unknown, shiftMultiplier = 1, forceMutation = false): ColorGenome {
    const base = this.cloneColorGenome(parent);
    const r = this.mutateColorChannel(base.r, shiftMultiplier);
    const g = this.mutateColorChannel(base.g, shiftMultiplier);
    const b = this.mutateColorChannel(base.b, shiftMultiplier);
    let next = { r: r.value, g: g.value, b: b.value };
    if (forceMutation && !r.changed && !g.changed && !b.changed) {
      const channel = Math.floor(Math.random() * 3);
      const forced = this.mutateColorChannel(channel === 0 ? base.r : channel === 1 ? base.g : base.b, shiftMultiplier, true);
      next = {
        r: channel === 0 ? forced.value : next.r,
        g: channel === 1 ? forced.value : next.g,
        b: channel === 2 ? forced.value : next.b
      };
    }
    return next;
  }

  private colorGenomeToHex(input: unknown, lineageSeed?: unknown): string {
    const color = this.isNormalizedColorGenome(input) ? input : this.cloneColorGenome(input, lineageSeed);
    const packed = (color.r << 16) | (color.g << 8) | color.b;
    const cached = this.colorHexCache.get(packed);
    if (cached) return cached;

    const hex = `#${this.byteToHex(color.r)}${this.byteToHex(color.g)}${this.byteToHex(color.b)}`;
    this.setBoundedCacheValue(this.colorHexCache, packed, hex, COLOR_CACHE_LIMIT);
    return hex;
  }

  private isNormalizedColorGenome(input: unknown): input is ColorGenome {
    if (!input || typeof input !== "object") return false;
    const color = input as Partial<ColorGenome>;
    return (
      Number.isInteger(color.r) &&
      Number.isInteger(color.g) &&
      Number.isInteger(color.b) &&
      color.r! >= 45 &&
      color.r! <= 255 &&
      color.g! >= 45 &&
      color.g! <= 255 &&
      color.b! >= 45 &&
      color.b! <= 255
    );
  }

  private mutateColorChannel(value: number, shiftMultiplier = 1, forceMutation = false): { value: number; changed: boolean } {
    if (!forceMutation && Math.random() >= 0.16) {
      return { value: Math.round(this.clamp(value, 45, 255)), changed: false };
    }
    const magnitude = this.randomBetween(1, 4) * Math.max(0.1, shiftMultiplier);
    let direction = Math.random() < 0.5 ? -1 : 1;
    if (forceMutation && value >= 254.5) direction = -1;
    if (forceMutation && value <= 45.5) direction = 1;
    const next = Math.round(this.clamp(value + direction * magnitude, 45, 255));
    return { value: next, changed: next !== Math.round(value) };
  }

  private hslToRgb(hue: number, saturation: number, lightness: number): ColorGenome {
    const h = this.wrapDegrees(hue) / 360;
    const s = this.clamp(saturation, 0, 1);
    const l = this.clamp(lightness, 0, 1);
    const hueToRgb = (p: number, q: number, t: number): number => {
      let nextT = t;
      if (nextT < 0) nextT += 1;
      if (nextT > 1) nextT -= 1;
      if (nextT < 1 / 6) return p + (q - p) * 6 * nextT;
      if (nextT < 1 / 2) return q;
      if (nextT < 2 / 3) return p + (q - p) * (2 / 3 - nextT) * 6;
      return p;
    };

    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return {
      r: Math.round(this.clamp(hueToRgb(p, q, h + 1 / 3) * 255, 45, 255)),
      g: Math.round(this.clamp(hueToRgb(p, q, h) * 255, 45, 255)),
      b: Math.round(this.clamp(hueToRgb(p, q, h - 1 / 3) * 255, 45, 255))
    };
  }

  private mixHexColors(base: string, overlay: string, amount: number): string {
    const a = this.hexToRgb(base);
    const b = this.hexToRgb(overlay);
    const t = this.clamp(amount, 0, 1);
    return `#${this.byteToHex(a.r + (b.r - a.r) * t)}${this.byteToHex(a.g + (b.g - a.g) * t)}${this.byteToHex(a.b + (b.b - a.b) * t)}`;
  }

  private byteToHex(value: number): string {
    return Math.round(this.clamp(value, 0, 255)).toString(16).padStart(2, "0");
  }

  private seededHue(seed: unknown): number {
    const value = typeof seed === "number" && Number.isFinite(seed) ? seed : Math.random() * 997;
    return this.wrapDegrees((Math.sin(value * 12.9898) * 43758.5453) % 360);
  }

  private wrapDegrees(value: number): number {
    const wrapped = value % 360;
    return wrapped < 0 ? wrapped + 360 : wrapped;
  }

  private hexToRgb(hex: string): { r: number; g: number; b: number } {
    const cached = this.colorCache.get(hex);
    if (cached) return cached;

    const normalized = hex.replace("#", "");
    const full = normalized.length === 3 ? normalized.split("").map((char) => `${char}${char}`).join("") : normalized;
    const value = Number.parseInt(full, 16);
    if (!Number.isFinite(value)) return { r: 255, g: 180, b: 95 };
    const rgb = {
      r: (value >> 16) & 255,
      g: (value >> 8) & 255,
      b: value & 255
    };
    this.setBoundedCacheValue(this.colorCache, hex, rgb, COLOR_CACHE_LIMIT);
    return rgb;
  }

  private setBoundedCacheValue<K, V>(cache: Map<K, V>, key: K, value: V, limit: number): void {
    if (!cache.has(key) && cache.size >= limit) {
      const oldestKey = cache.keys().next().value as K | undefined;
      if (oldestKey !== undefined) cache.delete(oldestKey);
    }
    cache.set(key, value);
  }

  private rgba(hex: string, alpha: number): string {
    const { r, g, b } = this.hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  private createFounderMembrane(): number[] {
    return Array.from({ length: MEMBRANE_POINT_COUNT }, () => 1);
  }

  private normalizeMembrane(membrane: number[]): number[] {
    if (!Array.isArray(membrane) || membrane.length === 0) return this.createFounderMembrane();
    const source = membrane.map((value) => this.clamp(Number.isFinite(value) ? value : 1, 0.5, 1.6));
    if (source.length === MEMBRANE_POINT_COUNT) return source.map((value) => this.clamp(value, 0.72, 1.32));

    return Array.from({ length: MEMBRANE_POINT_COUNT }, (_, index) => {
      const sourcePosition = (index / MEMBRANE_POINT_COUNT) * source.length;
      const left = Math.floor(sourcePosition) % source.length;
      const right = (left + 1) % source.length;
      const t = sourcePosition - Math.floor(sourcePosition);
      return this.clamp(source[left] + (source[right] - source[left]) * t, 0.72, 1.32);
    });
  }

  private mutateMembrane(parentMembrane: number[]): number[] {
    const next = this.normalizeMembrane(parentMembrane);
    const mutationCount = 1 + Math.floor(Math.random() * 4);

    for (let i = 0; i < mutationCount; i += 1) {
      const index = Math.floor(Math.random() * next.length);
      const amount = 0.03 + Math.random() * 0.05;
      const direction = Math.random() < 0.5 ? -1 : 1;
      next[index] = this.clamp(next[index] + direction * amount, 0.72, 1.32);
      const left = (index - 1 + next.length) % next.length;
      const right = (index + 1) % next.length;
      const neighborAmount = amount * this.randomBetween(0.18, 0.42);
      next[left] = this.clamp(next[left] + direction * neighborAmount, 0.72, 1.32);
      next[right] = this.clamp(next[right] + direction * neighborAmount, 0.72, 1.32);
    }

    if (Math.random() < 0.22) {
      const index = Math.floor(Math.random() * next.length);
      next[index] = this.clamp(next[index] + (1 - next[index]) * 0.18, 0.72, 1.32);
    }

    return next;
  }

  private mutateProtocellSize(parentSize: number): number {
    const drift = 0.05 + Math.random() * 0.05;
    const direction = Math.random() < 0.5 ? -1 : 1;
    return this.clamp(parentSize * (1 + direction * drift), this.minProtocellSize, this.maxProtocellSize);
  }

  private mutateProtocellBuoyancy(parentBuoyancy: number): number {
    const buoyancy = this.clamp(Number.isFinite(parentBuoyancy) ? parentBuoyancy : DEFAULT_PROTOCELL_BUOYANCY, 0, 1);
    if (Math.random() >= this.baseMutationRate) return buoyancy;
    return this.clamp(buoyancy + (Math.random() < 0.5 ? -BUOYANCY_MUTATION_STEP : BUOYANCY_MUTATION_STEP), 0, 1);
  }

  private mutateParasiteLevel(parentLevel: number | undefined, features: CellFeatures): number {
    if (features.carnivorous) return 0;
    let level = Math.max(0, Math.floor(Number.isFinite(parentLevel) ? parentLevel! : 0));
    if (level <= 0) return 0;
    if (Math.random() < (this.snapshotSettings?.parasiteLevelUpChance ?? 0.025)) level += 1;
    if (Math.random() < (this.snapshotSettings?.parasiteLevelDownChance ?? 0.04)) level -= 1;
    return this.clamp(level, 0, Math.max(1, Math.floor(this.snapshotSettings?.maxParasiteLevel ?? 3)));
  }

  private mutateParasiteResistance(parentLevel: number | undefined): number {
    let level = Math.max(0, Math.floor(Number.isFinite(parentLevel) ? parentLevel! : 0));
    const maxLevel = Math.max(1, Math.floor(this.snapshotSettings?.maxParasiteResistance ?? 3));
    if (level <= 0) {
      return Math.random() < (this.snapshotSettings?.parasiteResistanceInitialMutationChance ?? 0.002) ? 1 : 0;
    }
    if (Math.random() < (this.snapshotSettings?.parasiteResistanceLevelUpChance ?? 0.05)) level += 1;
    if (Math.random() < (this.snapshotSettings?.parasiteResistanceLevelDownChance ?? 0.05)) level -= 1;
    return this.clamp(level, 0, maxLevel);
  }

  private protocellSinkRate(protocell: Protocell): number {
    const buoyancy = this.clamp(Number.isFinite(protocell.buoyancy) ? protocell.buoyancy : DEFAULT_PROTOCELL_BUOYANCY, 0, 1);
    const baseSink = MAX_PROTOCELL_SINK_RATE + (MIN_PROTOCELL_SINK_RATE - MAX_PROTOCELL_SINK_RATE) * buoyancy;
    const sizeRatio = protocell.size / this.founderProtocellSize;
    const sizeFactor = 1 + this.clamp(sizeRatio - 1, 0, 1.4) * 0.32;
    const shapeFactor = 1 + (1 - protocell.morphology.compactness) * 0.08 + (protocell.morphology.spikiness ?? 0) * 0.035;
    return Math.max(MIN_PROTOCELL_SINK_RATE, baseSink * sizeFactor * shapeFactor);
  }

  private computeMorphology(membrane: number[], baseSize: number): ProtocellMorphology {
    const normalized = this.normalizeMembrane(membrane);
    let roughnessTotal = 0;
    let mean = 0;
    let xMoment = 0;
    let yMoment = 0;
    let centroidX = 0;
    let centroidY = 0;
    let secondDifferenceTotal = 0;
    let localPeakCount = 0;
    let perimeter = 0;

    for (let i = 0; i < normalized.length; i += 1) {
      const value = normalized[i];
      const previous = normalized[(i - 1 + normalized.length) % normalized.length];
      const next = normalized[(i + 1) % normalized.length];
      const angle = (i / normalized.length) * Math.PI * 2;
      const nextAngle = ((i + 1) / normalized.length) * Math.PI * 2;
      roughnessTotal += Math.abs(value - next);
      secondDifferenceTotal += Math.abs(previous - 2 * value + next);
      if (value > previous + 0.045 && value > next + 0.045) localPeakCount += 1;
      mean += value;
      xMoment += Math.abs(Math.cos(angle)) * value;
      yMoment += Math.abs(Math.sin(angle)) * value;
      centroidX += Math.cos(angle) * value;
      centroidY += Math.sin(angle) * value;
      const x0 = Math.cos(angle) * value;
      const y0 = Math.sin(angle) * value;
      const x1 = Math.cos(nextAngle) * next;
      const y1 = Math.sin(nextAngle) * next;
      perimeter += Math.hypot(x1 - x0, y1 - y0);
    }

    mean /= normalized.length;
    let variance = 0;
    for (const value of normalized) variance += (value - mean) * (value - mean);
    variance /= normalized.length;

    const roughness = this.clamp((roughnessTotal / normalized.length) / 0.18 + variance / 0.032, 0, 1);
    const elongation = this.clamp(Math.abs(xMoment - yMoment) / Math.max(0.001, Math.max(xMoment, yMoment)), 0, 1);
    const asymmetry = this.clamp(Math.hypot(centroidX, centroidY) / Math.max(0.001, mean * normalized.length), 0, 1);
    const surfaceArea = this.clamp(perimeter / (2 * Math.PI), 0.72, 1.55);
    const spikiness = this.clamp(
      (secondDifferenceTotal / normalized.length) / 0.11 + localPeakCount / Math.max(1, normalized.length * 0.45),
      0,
      1
    );
    const compactness = this.clamp(1 - roughness * 0.4 - spikiness * 0.28 - elongation * 0.18 - asymmetry * 0.24, 0, 1);
    const sizeRatio = baseSize / this.founderProtocellSize;
    const stability = this.clamp(0.22 + compactness * 0.62 + (1 - elongation) * 0.12 - asymmetry * 0.18 - spikiness * 0.1, 0.08, 1);
    const drag = this.clamp(
      0.24 + roughness * 0.3 + spikiness * 0.22 + asymmetry * 0.16 + elongation * 0.08 + Math.max(0, sizeRatio - 1) * 0.14,
      0.16,
      0.96
    );
    const captureRadius = baseSize * (1.04 + roughness * 0.18 + spikiness * 0.16 + surfaceArea * 0.05 + Math.max(0, sizeRatio - 1) * 0.16);
    const sinkRate = this.clamp(
      0.026 + sizeRatio ** 1.45 * 0.044 + (1 - compactness) * 0.006 + spikiness * 0.003 - Math.max(0, 1 - sizeRatio) * 0.01,
      0.024,
      0.13
    );
    const flowCoupling = this.clamp(
      0.024 + roughness * 0.004 + spikiness * 0.003 - Math.max(0, sizeRatio - 1) * 0.011 + Math.max(0, 1 - sizeRatio) * 0.006,
      0.009,
      0.04
    );
    const feedingEfficiency = this.clamp(0.94 + roughness * 0.18 + spikiness * 0.22 + Math.max(0, surfaceArea - 1) * 0.28 - compactness * 0.03, 0.72, 1.45);
    const divisionCostMultiplier = this.clamp(
      1 + roughness * 0.08 + spikiness * 0.12 + elongation * 0.05 + asymmetry * 0.08 + Math.max(0, surfaceArea - 1) * 0.1,
      0.96,
      1.36
    );
    const maintenanceMultiplier = this.clamp(
      1 + roughness * 0.06 + spikiness * 0.1 + asymmetry * 0.08 + Math.max(0, surfaceArea - 1) * 0.08,
      0.96,
      1.32
    );
    const swimmingEfficiency = this.clamp(1 + elongation * 0.22 - roughness * 0.08 - spikiness * 0.07 - asymmetry * 0.06, 0.72, 1.28);
    const turningEfficiency = this.clamp(1 - elongation * 0.28 - asymmetry * 0.14 - spikiness * 0.06 + roughness * 0.06, 0.58, 1.14);
    const contactFactor = this.clamp(1 + spikiness * 0.28 + roughness * 0.12 + elongation * 0.07, 0.92, 1.42);

    return {
      roughness,
      compactness,
      elongation,
      asymmetry,
      spikiness,
      surfaceArea,
      drag,
      stability,
      captureRadius,
      sinkRate,
      flowCoupling,
      feedingEfficiency,
      divisionCostMultiplier,
      maintenanceMultiplier,
      swimmingEfficiency,
      turningEfficiency,
      contactFactor
    };
  }

  private ensureProtocellShape(protocell: Protocell): void {
    const legacy = protocell as Protocell & { radius?: number; baseRadius?: number; mass?: number; features?: Partial<CellFeatures> & { randomMovement?: boolean } };
    if (!Number.isFinite(protocell.baseSize)) {
      protocell.baseSize = this.clamp(legacy.baseRadius ?? legacy.radius ?? this.founderProtocellSize, this.minProtocellSize, this.maxProtocellSize);
    }
    if (!Number.isFinite(protocell.size)) {
      protocell.size = this.clamp(legacy.radius ?? protocell.baseSize, this.minProtocellSize, this.maxProtocellSize + this.replicationFoodTarget * this.protocellGrowthStep);
    }
    if (!Number.isFinite(protocell.buoyancy)) {
      protocell.buoyancy = DEFAULT_PROTOCELL_BUOYANCY;
    } else {
      protocell.buoyancy = this.clamp(protocell.buoyancy, 0, 1);
    }
    if (!Number.isFinite(protocell.energy)) {
      protocell.energy = this.founderProtocellEnergy;
    } else {
      protocell.energy = Math.max(0, protocell.energy);
    }
    if (!Number.isFinite(protocell.orientation)) {
      protocell.orientation = this.wrapAngle(protocell.features?.movement?.headingOffset ?? Math.random() * Math.PI * 2);
    } else {
      protocell.orientation = this.wrapAngle(protocell.orientation);
    }
    if (!Number.isFinite(protocell.angularVelocity)) {
      protocell.angularVelocity = 0;
    } else {
      protocell.angularVelocity = this.clamp(protocell.angularVelocity, -0.45, 0.45);
    }
    if (!Number.isFinite(protocell.maxEnergy) || protocell.maxEnergy <= 0) {
      protocell.maxEnergy = protocell.energy > this.maxProtocellEnergy ? 100 : this.maxProtocellEnergy;
    }
    if (!Number.isFinite(protocell.foodEatenSinceDivision)) {
      protocell.foodEatenSinceDivision = Number.isFinite(protocell.foodCount) ? protocell.foodCount : 0;
    }
    if (!Number.isFinite(protocell.foodCount)) {
      protocell.foodCount = protocell.foodEatenSinceDivision;
    }
    if (!Number.isFinite(protocell.energyUnitsConsumed)) protocell.energyUnitsConsumed = 0;
    if (!Number.isFinite(protocell.generation)) protocell.generation = 0;
    if (!Number.isFinite(protocell.lineageId)) protocell.lineageId = this.nextProtocellLineageId++;
    if (!protocell.speciesId) protocell.speciesId = "species_0";
    if (!this.isNormalizedColorGenome(protocell.colorGenome)) {
      protocell.colorGenome = this.cloneColorGenome(protocell.colorGenome, protocell.lineageId);
    }
    protocell.parasiteLevel = this.clamp(
      Math.floor(Number.isFinite(protocell.parasiteLevel) ? protocell.parasiteLevel : 0),
      0,
      Math.max(1, Math.floor(this.snapshotSettings?.maxParasiteLevel ?? 3))
    );
    protocell.parasiteResistance = this.clamp(
      Math.floor(Number.isFinite(protocell.parasiteResistance) ? protocell.parasiteResistance : 0),
      0,
      Math.max(1, Math.floor(this.snapshotSettings?.maxParasiteResistance ?? 3))
    );
    if (!protocell.features) {
      protocell.features = this.createDefaultFeatures();
    }
    if (!protocell.features.movement && legacy.features?.randomMovement) {
      protocell.features = this.acquireMovement(protocell.features);
    }
    if (
      protocell.features.movement &&
      (!Array.isArray(protocell.features.movement.flagella) ||
        protocell.features.movement.flagella.length === 0 ||
        !Number.isFinite(protocell.features.movement.impulseFlash) ||
        !Array.isArray(protocell.features.movement.pulsePattern))
    ) {
      protocell.features.movement = this.cloneMovementTrait(protocell.features.movement);
    }
    if (!Array.isArray(protocell.membrane) || protocell.membrane.length !== MEMBRANE_POINT_COUNT) {
      protocell.membrane = this.normalizeMembrane(Array.isArray(protocell.membrane) ? protocell.membrane : this.createFounderMembrane());
    }
    if (!protocell.morphology || !Number.isFinite(protocell.morphology.flowCoupling) || !Number.isFinite(protocell.morphology.contactFactor)) {
      protocell.morphology = this.computeMorphology(protocell.membrane, protocell.baseSize);
    }
    if (protocell.features.carnivorous) protocell.parasiteLevel = 0;
  }

  private drawTankBackground(frame: number): void {
    if (this.isImageBackgroundEnvironment()) {
      this.drawImageEnvironmentBackground(frame);
      return;
    }
    if (this.isEnvironmentVariant("deepSeaVentVisuals")) {
      this.drawDeepSeaTankBackground(frame);
      return;
    }

    const water = this.ctx.createLinearGradient(0, 0, 0, this.height);
    water.addColorStop(0, "#8adfdc");
    water.addColorStop(0.18, "#57bac0");
    water.addColorStop(0.52, "#1f7286");
    water.addColorStop(0.78, "#113a59");
    water.addColorStop(1, "#071827");
    this.ctx.fillStyle = water;
    this.ctx.fillRect(0, 0, this.width, this.height);

    const bottomHaze = this.ctx.createRadialGradient(
      this.width * 0.5,
      this.height * 0.74,
      this.height * 0.08,
      this.width * 0.5,
      this.height * 0.8,
      this.width * 0.55
    );
    bottomHaze.addColorStop(0, "rgba(53, 154, 146, 0.1)");
    bottomHaze.addColorStop(0.55, "rgba(13, 51, 63, 0.16)");
    bottomHaze.addColorStop(1, "rgba(1, 7, 14, 0.34)");
    this.ctx.fillStyle = bottomHaze;
    this.ctx.fillRect(0, 0, this.width, this.height);

    const shimmer = this.ctx.createLinearGradient(0, 0, 0, this.height * 0.22);
    shimmer.addColorStop(0, `rgba(244,255,252,${0.06 + Math.sin(frame * 0.01) * 0.015})`);
    shimmer.addColorStop(1, "rgba(244,255,252,0)");
    this.ctx.fillStyle = shimmer;
    this.ctx.fillRect(0, 0, this.width, this.height * 0.24);
  }

  private drawImageEnvironmentBackground(frame: number): void {
    const environment = this.activeImageEnvironment();
    const path = this.snapshotSettings?.backgroundImagePath || environment.backgroundImagePath;
    const image = this.loadBackgroundImage(path);

    this.ctx.fillStyle = "#01040a";
    this.ctx.fillRect(0, 0, this.width, this.height);

    if (image?.complete && image.naturalWidth > 0 && image.naturalHeight > 0) {
      const fit = this.drawBackgroundImageFit(image);
      this.logImageBackgroundDiagnostics(path, image, fit);
    } else {
      this.drawDeepSeaTankBackground(frame);
      this.drawImageBackgroundStatus(path, this.failedBackgroundImages.has(path) ? "Image background failed to load" : "Loading image background");
    }

    const depthTint = this.ctx.createLinearGradient(0, 0, 0, this.height);
    depthTint.addColorStop(0, "rgba(0, 7, 15, 0.025)");
    depthTint.addColorStop(0.55, "rgba(0, 3, 8, 0)");
    depthTint.addColorStop(1, "rgba(0, 0, 0, 0.045)");
    this.ctx.fillStyle = depthTint;
    this.ctx.fillRect(0, 0, this.width, this.height);
  }

  private drawImageEnvironmentForeground(): void {
    this.ctx.save();

    const nearWater = this.ctx.createLinearGradient(0, this.height * 0.56, 0, this.height);
    nearWater.addColorStop(0, "rgba(0, 5, 11, 0)");
    nearWater.addColorStop(0.72, "rgba(0, 4, 9, 0.018)");
    nearWater.addColorStop(1, "rgba(0, 2, 7, 0.12)");
    this.ctx.fillStyle = nearWater;
    this.ctx.fillRect(0, this.height * 0.56, this.width, this.height * 0.44);

    const edgeDepth = this.ctx.createRadialGradient(
      this.width * 0.5,
      this.height * 0.45,
      Math.min(this.width, this.height) * 0.32,
      this.width * 0.5,
      this.height * 0.52,
      Math.max(this.width, this.height) * 0.72
    );
    edgeDepth.addColorStop(0, "rgba(0, 8, 14, 0)");
    edgeDepth.addColorStop(0.72, "rgba(0, 5, 11, 0.025)");
    edgeDepth.addColorStop(1, "rgba(0, 2, 7, 0.2)");
    this.ctx.fillStyle = edgeDepth;
    this.ctx.fillRect(0, 0, this.width, this.height);

    this.ctx.restore();
  }

  private drawBackgroundImageFit(image: HTMLImageElement): { x: number; y: number; width: number; height: number } {
    const fit = this.imageBackgroundFit();
    this.ctx.drawImage(image, fit.x, fit.y, fit.width, fit.height);
    return fit;
  }

  private imageBackgroundFit(): { x: number; y: number; width: number; height: number } {
    const scale = this.clamp(this.snapshotSettings?.backgroundImageScale ?? 1, 0.65, 1.65);
    const environment = this.activeImageEnvironment();
    const path = this.snapshotSettings?.backgroundImagePath || environment.backgroundImagePath;
    const image = this.backgroundImages.get(path);
    const imageRatio =
      image && image.naturalWidth > 0 && image.naturalHeight > 0
        ? image.naturalWidth / image.naturalHeight
        : environment.backgroundImageAspectRatio;
    const fitMode = environment.backgroundImageFitMode ?? "contain";
    const canvasRatio = this.width / Math.max(1, this.height);
    let width = this.width;
    let height = this.height;

    if (fitMode === "cover" ? canvasRatio <= imageRatio : canvasRatio > imageRatio) {
      height = this.height * scale;
      width = height * imageRatio;
    } else {
      width = this.width * scale;
      height = width / imageRatio;
    }

    const verticalAlignment = environment.backgroundImageVerticalAlign ?? "center";
    const verticalOffset =
      verticalAlignment === "top"
        ? 0
        : verticalAlignment === "bottom"
          ? this.height - height
          : (this.height - height) * 0.5;

    return {
      x: (this.width - width) * 0.5,
      y: verticalOffset,
      width,
      height
    };
  }

  private logImageBackgroundDiagnostics(path: string, image: HTMLImageElement, fit: { x: number; y: number; width: number; height: number }): void {
    const key = `${path}:${this.width}x${this.height}`;
    if (this.loggedImageBackgroundDiagnostics.has(key)) return;

    console.debug("[Abiogenesis image background]", {
      path,
      dpr: this.dpr,
      canvasClient: { width: this.width, height: this.height },
      canvasInternal: { width: this.canvas.width, height: this.canvas.height },
      image: { width: image.naturalWidth, height: image.naturalHeight },
      drawRect: {
        x: Math.round(fit.x),
        y: Math.round(fit.y),
        width: Math.round(fit.width),
        height: Math.round(fit.height)
      }
    });
    this.rememberBoundedBackgroundDiagnostic(key);
  }

  private drawImageBackgroundStatus(path: string, label: string): void {
    this.ctx.save();
    this.ctx.fillStyle = "rgba(220, 255, 248, 0.72)";
    this.ctx.font = "12px ui-monospace, SFMono-Regular, Consolas, monospace";
    this.ctx.textBaseline = "bottom";
    this.ctx.fillText(`${label}: ${path}`, 16, this.height - 16);
    this.ctx.restore();
  }

  private drawImageBackgroundAnchorDebug(): void {
    const fit = this.imageBackgroundFit();
    const environment = this.activeImageEnvironment();

    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    this.ctx.lineWidth = 1;

    this.ctx.globalAlpha = 0.5;
    this.ctx.strokeStyle = "rgba(155, 220, 255, 0.8)";
    this.ctx.strokeRect(fit.x, fit.y, fit.width, fit.height);

    const profile = environment.terrainProfile;
    if (profile.length > 1) {
      this.ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
      this.ctx.beginPath();
      for (const [index, point] of profile.entries()) {
        const x = fit.x + point.x * fit.width;
        const y = fit.y + point.y * fit.height;
        if (index === 0) this.ctx.moveTo(x, y);
        else this.ctx.lineTo(x, y);
      }
      this.ctx.stroke();
    }

    this.ctx.font = "10px ui-monospace, SFMono-Regular, Consolas, monospace";
    this.ctx.textBaseline = "bottom";
    for (const anchor of environment.anchors) {
      const x = fit.x + anchor.x * fit.width;
      const y = fit.y + anchor.y * fit.height;
      const color =
        anchor.kind === "mainVent"
          ? "#7fffd7"
          : anchor.kind === "miniVent"
            ? "#d7ff87"
            : anchor.kind === "fissureHotspot"
              ? "#93ff67"
              : anchor.kind === "subfloorStream"
                ? "#37f5ff"
                : "#9bdcff";
      this.ctx.fillStyle = color;
      this.ctx.strokeStyle = color;
      this.ctx.globalAlpha = 0.88;
      this.ctx.beginPath();
      this.ctx.arc(x, y, anchor.kind === "mainVent" ? 4 : 2.5, 0, Math.PI * 2);
      this.ctx.fill();
      this.ctx.globalAlpha = 0.72;
      this.ctx.fillText(anchor.id, x + 5, y - 4);

      if (anchor.points && anchor.points.length > 1) {
        this.ctx.globalAlpha = 0.55;
        this.ctx.beginPath();
        for (const [index, point] of anchor.points.entries()) {
          const px = fit.x + point.x * fit.width;
          const py = fit.y + point.y * fit.height;
          if (index === 0) this.ctx.moveTo(px, py);
          else this.ctx.lineTo(px, py);
        }
        this.ctx.stroke();
      }
    }
    this.ctx.restore();
  }

  private loadBackgroundImage(path: string): HTMLImageElement | null {
    this.pruneObsoleteBlobBackgrounds(path);
    if (!path || this.failedBackgroundImages.has(path)) return null;

    const cached = this.backgroundImages.get(path);
    if (cached) {
      this.backgroundImages.delete(path);
      this.backgroundImages.set(path, cached);
      return cached;
    }

    while (this.backgroundImages.size >= BACKGROUND_IMAGE_CACHE_LIMIT) {
      const oldestPath = this.backgroundImages.keys().next().value as string | undefined;
      if (!oldestPath) break;
      this.removeCachedBackgroundImage(oldestPath);
    }

    const image = new Image();
    image.decoding = "async";
    image.onload = () => {
      this.failedBackgroundImages.delete(path);
      if (!this.loggedBackgroundImages.has(path)) {
        console.info(`Image background loaded: ${path}`);
        this.loggedBackgroundImages.add(path);
      }
    };
    image.onerror = () => {
      this.failedBackgroundImages.add(path);
      if (!this.loggedBackgroundImages.has(`failed:${path}`)) {
        console.warn(`Image background failed to load: ${path}`);
        this.loggedBackgroundImages.add(`failed:${path}`);
      }
    };
    image.src = this.resolveBrowserAssetPath(path);
    this.backgroundImages.set(path, image);
    return image;
  }

  private pruneObsoleteBlobBackgrounds(activePath: string): void {
    for (const cachedPath of this.backgroundImages.keys()) {
      if (cachedPath !== activePath && cachedPath.startsWith("blob:")) this.removeCachedBackgroundImage(cachedPath);
    }
  }

  private removeCachedBackgroundImage(path: string): void {
    const image = this.backgroundImages.get(path);
    if (image) {
      image.onload = null;
      image.onerror = null;
      image.removeAttribute("src");
    }
    this.backgroundImages.delete(path);
    this.failedBackgroundImages.delete(path);
    this.loggedBackgroundImages.delete(path);
    this.loggedBackgroundImages.delete(`failed:${path}`);
    for (const diagnostic of this.loggedImageBackgroundDiagnostics) {
      if (diagnostic.startsWith(`${path}:`)) this.loggedImageBackgroundDiagnostics.delete(diagnostic);
    }
  }

  private rememberBoundedBackgroundDiagnostic(key: string): void {
    if (this.loggedImageBackgroundDiagnostics.size >= BACKGROUND_DIAGNOSTIC_CACHE_LIMIT) {
      const oldestKey = this.loggedImageBackgroundDiagnostics.values().next().value as string | undefined;
      if (oldestKey) this.loggedImageBackgroundDiagnostics.delete(oldestKey);
    }
    this.loggedImageBackgroundDiagnostics.add(key);
  }

  private resolveBrowserAssetPath(path: string): string {
    if (!path.startsWith("/") || typeof window === "undefined") return path;
    return window.location.protocol === "file:" ? `.${path}` : path;
  }

  private drawDeepSeaTankBackground(frame: number): void {
    const water = this.ctx.createLinearGradient(0, 0, 0, this.height);
    water.addColorStop(0, "#031822");
    water.addColorStop(0.24, "#021019");
    water.addColorStop(0.56, "#010810");
    water.addColorStop(0.82, "#020509");
    water.addColorStop(1, "#000204");
    this.ctx.fillStyle = water;
    this.ctx.fillRect(0, 0, this.width, this.height);

    const ventFieldGlow = this.ctx.createRadialGradient(
      this.width * 0.54,
      this.height * 0.7,
      this.height * 0.08,
      this.width * 0.54,
      this.height * 0.76,
      this.width * 0.52
    );
    ventFieldGlow.addColorStop(0, "rgba(23, 86, 85, 0.12)");
    ventFieldGlow.addColorStop(0.5, "rgba(7, 40, 52, 0.08)");
    ventFieldGlow.addColorStop(1, "rgba(0, 2, 6, 0.32)");
    this.ctx.fillStyle = ventFieldGlow;
    this.ctx.fillRect(0, 0, this.width, this.height);

    const abyss = this.ctx.createRadialGradient(
      this.width * 0.5,
      this.height * 0.48,
      this.width * 0.12,
      this.width * 0.5,
      this.height * 0.52,
      this.width * 0.72
    );
    abyss.addColorStop(0, "rgba(15, 60, 72, 0.08)");
    abyss.addColorStop(0.55, "rgba(2, 15, 24, 0.12)");
    abyss.addColorStop(1, "rgba(0, 0, 0, 0.45)");
    this.ctx.fillStyle = abyss;
    this.ctx.fillRect(0, 0, this.width, this.height);

    const topTrace = this.ctx.createLinearGradient(0, 0, 0, this.height * 0.32);
    topTrace.addColorStop(0, `rgba(74, 155, 168, ${0.045 + Math.sin(frame * 0.006) * 0.01})`);
    topTrace.addColorStop(1, "rgba(74, 155, 168, 0)");
    this.ctx.fillStyle = topTrace;
    this.ctx.fillRect(0, 0, this.width, this.height * 0.34);
  }

  private drawLightRays(frame: number): void {
    if (this.isImageBackgroundEnvironment()) return;
    if (this.isEnvironmentVariant("deepSeaVentVisuals")) {
      this.drawDeepSeaLightRays(frame);
      return;
    }

    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";

    const topGlow = this.ctx.createLinearGradient(0, 0, 0, this.height * 0.34);
    topGlow.addColorStop(0, "rgba(239, 255, 248, 0.23)");
    topGlow.addColorStop(1, "rgba(239, 255, 248, 0)");
    this.ctx.fillStyle = topGlow;
    this.ctx.fillRect(0, 0, this.width, this.height * 0.35);

    for (let i = 0; i < 7; i += 1) {
      const x = this.width * (0.12 + i * 0.13) + Math.sin(frame * 0.006 + i * 1.8) * 18;
      const shaft = this.ctx.createLinearGradient(x, 0, x - this.width * 0.13, this.height * 0.72);
      shaft.addColorStop(0, "rgba(229, 255, 249, 0.14)");
      shaft.addColorStop(0.58, "rgba(142, 241, 209, 0.035)");
      shaft.addColorStop(1, "rgba(142, 241, 209, 0)");
      this.ctx.strokeStyle = shaft;
      this.ctx.lineWidth = Math.max(16, this.width * 0.018);
      this.ctx.beginPath();
      this.ctx.moveTo(x, -20);
      this.ctx.lineTo(x - this.width * (0.1 + i * 0.008), this.height * 0.72);
      this.ctx.stroke();
    }

    this.ctx.restore();
  }

  private drawDeepSeaLightRays(frame: number): void {
    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";

    const topGlow = this.ctx.createLinearGradient(0, 0, 0, this.height * 0.28);
    topGlow.addColorStop(0, "rgba(95, 189, 196, 0.055)");
    topGlow.addColorStop(1, "rgba(95, 189, 196, 0)");
    this.ctx.fillStyle = topGlow;
    this.ctx.fillRect(0, 0, this.width, this.height * 0.32);

    for (let i = 0; i < 5; i += 1) {
      const x = this.width * (0.16 + i * 0.17) + Math.sin(frame * 0.0038 + i * 1.6) * 10;
      const shaft = this.ctx.createLinearGradient(x, 0, x - this.width * 0.1, this.height * 0.78);
      shaft.addColorStop(0, "rgba(118, 215, 206, 0.035)");
      shaft.addColorStop(0.55, "rgba(65, 151, 155, 0.012)");
      shaft.addColorStop(1, "rgba(65, 151, 155, 0)");
      this.ctx.strokeStyle = shaft;
      this.ctx.lineWidth = Math.max(12, this.width * 0.014);
      this.ctx.beginPath();
      this.ctx.moveTo(x, -30);
      this.ctx.lineTo(x - this.width * (0.07 + i * 0.006), this.height * 0.78);
      this.ctx.stroke();
    }

    this.ctx.restore();
  }

  private drawCurrentLines(frame: number): void {
    const imageMode = this.isImageBackgroundEnvironment();
    this.ctx.save();
    this.ctx.globalAlpha = imageMode
      ? 0.007 + this.oceanSwell * 0.012
      : this.isEnvironmentVariant("deepSeaVentVisuals")
        ? 0.012 + this.oceanSwell * 0.022
        : 0.035 + this.oceanSwell * 0.055;
    this.ctx.strokeStyle = imageMode ? "#a6d8d7" : "#dffff6";
    this.ctx.lineWidth = imageMode ? 0.8 + this.oceanSwell * 0.25 : 1 + this.oceanSwell * 0.45;
    for (let y = this.height * 0.12; y < this.height * 0.68; y += 38) {
      const wave = Math.sin(frame * (0.007 + this.oceanSwell * 0.004) + y * 0.018 + this.oceanSwellPhase) * (10 + this.oceanSwell * 26);
      const drift = Math.sin(this.oceanSwellPhase * 0.8 + y * 0.007) * this.width * this.oceanSwell * 0.025;
      this.ctx.beginPath();
      this.ctx.moveTo(this.width * 0.08 + drift, y);
      this.ctx.bezierCurveTo(this.width * 0.28 + drift * 0.45, y + wave, this.width * 0.66 - drift * 0.35, y - wave, this.width * 0.92, y + wave * 0.4);
      this.ctx.stroke();
    }
    this.ctx.restore();
  }

  private drawSuspendedParticles(frame: number): void {
    this.ctx.save();
    const deepSea = this.isEnvironmentVariant("deepSeaVentVisuals");
    const imageMode = this.isImageBackgroundEnvironment();
    const count = imageMode ? 88 : deepSea ? 150 : 230;
    for (let i = 0; i < count; i += 1) {
      const speed = 0.018 + (i % 9) * 0.006;
      const x = (i * 83 + Math.sin(frame * speed + i) * 18 + frame * 0.028) % this.width;
      const y = (i * 47 + frame * (0.018 + (i % 5) * 0.005)) % (this.height * 0.78);
      const depth = y / this.height;
      const radius = 0.45 + (i % 4) * 0.22;
      this.ctx.globalAlpha = imageMode ? 0.012 + (1 - depth) * 0.022 : deepSea ? 0.018 + (1 - depth) * 0.035 : 0.04 + (1 - depth) * 0.07;
      this.ctx.fillStyle = imageMode ? (i % 13 === 0 ? "#8ce7d2" : "#709da6") : deepSea ? (i % 11 === 0 ? "#80ffd4" : "#7fc0c8") : i % 13 === 0 ? "#9bffe7" : "#e4fff9";
      this.ctx.beginPath();
      this.ctx.arc(x, y, radius, 0, Math.PI * 2);
      this.ctx.fill();
    }
    this.ctx.restore();
  }

  private drawVentPlumes(frame: number): void {
    if (this.isEnvironmentVariant("deepSeaVentVisuals") || this.isImageBackgroundEnvironment()) return;

    this.ctx.save();
    for (const [index, vent] of this.activeVentGeometries().entries()) {
      const activity = this.effectiveActivity(this.vents[index]);
      const plumeActivity = Math.max(0.42, activity * this.ventVisualScale());
      const baseX = this.ventMouthX(vent);
      const baseY = this.ventMouthY(vent);
      const plumeHeight = this.height * (0.28 + plumeActivity * 0.1 + vent.jet * 0.08);
      const plumeWidth = this.width * (0.018 + plumeActivity * 0.017 * vent.spread);

      for (let layer = 0; layer < 9; layer += 1) {
        const t = layer / 8;
        const drift =
          Math.sin(frame * 0.011 + layer * 1.4 + vent.x * 10) * this.width * (0.006 + t * 0.014) +
          vent.direction * this.width * t * 0.13 +
          Math.sin(this.oceanSwellPhase + t * 2.2) * this.width * this.oceanSwell * 0.015 * t;
        const rise = baseY - plumeHeight * (0.04 + t * 0.86);
        const plume = this.ctx.createRadialGradient(
          baseX + drift,
          rise,
          0,
          baseX + drift + (vent.lean + vent.direction * 0.08) * this.width,
          rise - plumeHeight * 0.08,
          plumeWidth * (0.65 + t * 1.9)
        );
        plume.addColorStop(0, `rgba(126, 255, 224, ${this.clamp(0.06 * plumeActivity * (1 - t * 0.72), 0.015, 0.2)})`);
        plume.addColorStop(0.38, `rgba(58, 135, 130, ${this.clamp(0.038 * plumeActivity * (1 - t * 0.42), 0.01, 0.13)})`);
        plume.addColorStop(0.76, `rgba(8, 26, 32, ${this.clamp(0.018 * plumeActivity * (1 - t * 0.2), 0.006, 0.08)})`);
        plume.addColorStop(1, "rgba(3, 12, 18, 0)");
        this.ctx.fillStyle = plume;
        this.ctx.beginPath();
        this.ctx.ellipse(
          baseX + drift + (vent.lean + vent.direction * 0.08) * this.width * t,
          rise,
          plumeWidth * (0.62 + t * 1.25),
          plumeHeight * (0.055 + t * 0.09),
          -0.18 + vent.lean,
          0,
          Math.PI * 2
        );
        this.ctx.fill();
      }

      this.ctx.save();
      this.ctx.globalCompositeOperation = "screen";
      for (let strand = 0; strand < 5; strand += 1) {
        const offset = (strand - 2) * plumeWidth * 0.18;
        this.ctx.globalAlpha = 0.052 * plumeActivity;
        this.ctx.strokeStyle = strand % 2 === 0 ? "#8effdd" : "#d9fff5";
        this.ctx.lineWidth = 1.2;
        this.ctx.beginPath();
        this.ctx.moveTo(baseX + offset, baseY + 4);
        for (let p = 1; p <= 5; p += 1) {
          const t = p / 5;
          this.ctx.lineTo(
            baseX + offset + (vent.lean + vent.direction * 0.1) * this.width * t + Math.sin(frame * 0.016 + strand + t * 5) * plumeWidth * (0.12 + t * 0.38),
            baseY - plumeHeight * t
          );
        }
        this.ctx.stroke();
      }
      this.ctx.restore();
    }

    this.ctx.restore();
  }

  private isEnvironmentVariant(variant: EnvironmentVariantId): boolean {
    return this.snapshotSettings?.environmentVariant === variant;
  }

  private isImageBackgroundEnvironment(): boolean {
    return (
      this.snapshotSettings?.environmentVariant === "imageBackground" ||
      this.snapshotSettings?.environmentVariant === "basinVentMap" ||
      this.snapshotSettings?.environmentVariant === "ecologyVentMap" ||
      this.snapshotSettings?.environmentVariant === "cavernVentMap" ||
      this.snapshotSettings?.environmentVariant === "strataVentMap"
    );
  }

  private activeVentGeometries(): readonly VentGeometry[] {
    if (this.isImageBackgroundEnvironment()) {
      const fit = this.imageBackgroundFit();
      return this.activeImageEnvironment().vents.map((vent) => ({
        x: (fit.x + vent.x * fit.width) / Math.max(1, this.width),
        y: (fit.y + vent.baseY * fit.height) / Math.max(1, this.height),
        height: (vent.height * fit.height) / Math.max(1, this.height),
        width: (vent.radius * fit.width) / Math.max(1, this.width),
        activity: vent.activity,
        lean: (vent.lean * fit.width) / Math.max(1, this.width),
        openings: vent.openings,
        direction: vent.direction,
        spread: vent.spread,
        jet: vent.jet,
        pulseStrength: vent.pulseStrength,
        pulseInterval: vent.pulseInterval
      }));
    }
    return this.isEnvironmentVariant("deepSeaVentVisuals") ? DEEP_SEA_VENT_GEOMETRIES : VENTS;
  }

  private activeImageEnvironment(): ImageBackgroundEnvironmentDefinition {
    if (this.snapshotSettings?.environmentVariant === "basinVentMap") return BASIN_VENT_MAP_ENVIRONMENT;
    if (this.snapshotSettings?.environmentVariant === "ecologyVentMap") return ECOLOGY_VENT_MAP_ENVIRONMENT;
    if (this.snapshotSettings?.environmentVariant === "cavernVentMap") return CAVERN_VENT_MAP_ENVIRONMENT;
    if (this.snapshotSettings?.environmentVariant === "strataVentMap") return STRATA_VENT_MAP_ENVIRONMENT;
    return IMAGE_BACKGROUND_ENVIRONMENT;
  }

  private drawDeepSeaEnergyFissures(frame: number): void {
    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    for (const fissure of DEEP_SEA_VENT_VISUALS.energyFissures) {
      this.drawDeepSeaFissurePath(fissure, frame);
    }
    this.ctx.restore();
  }

  private drawDeepSeaFissurePath(fissure: EnergyFissureSpec, frame: number): void {
    const points = fissure.points.map((point) => ({
      x: point.x * this.width,
      y: this.clamp(point.y * this.height, this.height * 0.72, this.height + 10)
    }));
    if (points.length < 2) return;

    const pulse = this.clamp(
      0.62 + Math.sin(frame * 0.007 + fissure.phase) * 0.12 + Math.sin(frame * 0.0027 + fissure.phase * 2.1) * 0.08,
      0.36,
      0.88
    );
    const baseWidth = Math.max(1.1, Math.min(this.width, this.height) * 0.0021 * fissure.width);

    this.ctx.save();
    this.ctx.lineCap = "round";
    this.ctx.lineJoin = "round";

    const segmentCount = 9;
    for (let segment = 0; segment < segmentCount; segment += 1) {
      if (segment % 3 === 2) continue;
      const startT = segment / segmentCount + 0.01;
      const endT = Math.min(1, (segment + 0.62) / segmentCount);
      const start = this.pointOnPolyline(points, startT);
      const end = this.pointOnPolyline(points, endT);

      this.ctx.globalAlpha = 0.06 * fissure.glow * pulse;
      this.ctx.strokeStyle = "#50ffc8";
      this.ctx.lineWidth = baseWidth * 5.8;
      this.ctx.beginPath();
      this.ctx.moveTo(start.x, start.y);
      this.ctx.lineTo(end.x, end.y);
      this.ctx.stroke();

      this.ctx.globalAlpha = 0.18 * fissure.glow * pulse;
      this.ctx.strokeStyle = "#33d7ba";
      this.ctx.lineWidth = baseWidth * 2.2;
      this.ctx.beginPath();
      this.ctx.moveTo(start.x, start.y);
      this.ctx.lineTo(end.x, end.y);
      this.ctx.stroke();

      this.ctx.globalAlpha = 0.3 * fissure.glow * pulse;
      this.ctx.strokeStyle = "#b6ff78";
      this.ctx.lineWidth = Math.max(0.8, baseWidth * 0.62);
      this.ctx.beginPath();
      this.ctx.moveTo(start.x, start.y);
      this.ctx.lineTo(end.x, end.y);
      this.ctx.stroke();

      this.ctx.globalAlpha = 0.34;
      this.ctx.strokeStyle = "rgba(0, 4, 7, 0.62)";
      this.ctx.lineWidth = Math.max(0.7, baseWidth * 0.24);
      this.ctx.beginPath();
      this.ctx.moveTo(start.x, start.y);
      this.ctx.lineTo(end.x, end.y);
      this.ctx.stroke();
    }

    for (const [nodeIndex, nodeT] of fissure.nodes.entries()) {
      const point = this.pointOnPolyline(points, nodeT);
      const nodePulse = this.clamp(pulse + Math.sin(frame * 0.016 + fissure.phase + nodeIndex * 1.7) * 0.18, 0.35, 1.28);
      const radius = baseWidth * (2.2 + nodeIndex * 0.25);
      const glow = this.ctx.createRadialGradient(point.x, point.y, 0, point.x, point.y, radius * 2.6);
      glow.addColorStop(0, `rgba(206, 255, 128, ${0.2 * fissure.glow * nodePulse})`);
      glow.addColorStop(0.35, `rgba(76, 255, 196, ${0.1 * fissure.glow * nodePulse})`);
      glow.addColorStop(1, "rgba(76, 255, 196, 0)");
      this.ctx.fillStyle = glow;
      this.ctx.globalAlpha = 1;
      this.ctx.beginPath();
      this.ctx.arc(point.x, point.y, radius * 2.6, 0, Math.PI * 2);
      this.ctx.fill();
      this.ctx.globalAlpha = 0.46 * fissure.glow * nodePulse;
      this.ctx.fillStyle = "#c8ff84";
      this.ctx.beginPath();
      this.ctx.arc(point.x, point.y, Math.max(0.8, baseWidth * 0.5), 0, Math.PI * 2);
      this.ctx.fill();

      this.ctx.globalAlpha = 0.045 * fissure.glow * nodePulse;
      this.ctx.strokeStyle = "#8fffd4";
      this.ctx.lineWidth = 0.8;
      this.ctx.beginPath();
      this.ctx.moveTo(point.x, point.y - baseWidth * 1.2);
      this.ctx.quadraticCurveTo(
        point.x + Math.sin(frame * 0.011 + fissure.phase) * baseWidth * 2.5,
        point.y - baseWidth * 8,
        point.x + Math.sin(frame * 0.007 + nodeIndex) * baseWidth * 3.6,
        point.y - baseWidth * 15
      );
      this.ctx.stroke();
    }

    this.ctx.restore();
  }

  private drawDeepSeaVentColumns(frame: number): void {
    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    for (const [index, vent] of this.activeVentGeometries().entries()) {
      const activity = Math.max(0.44, this.effectiveActivity(this.vents[index]) * this.ventVisualScale());
      const pulse = this.ventVisualPulse(this.vents[index], frame, index);
      const mouthX = this.ventMouthX(vent);
      const mouthY = this.ventMouthY(vent);
      const baseWidth = this.width * (vent.width * 0.85 + 0.007);
      const imageMode = this.isImageBackgroundEnvironment();
      const sourceGlow = this.ctx.createRadialGradient(mouthX, mouthY, 0, mouthX, mouthY, baseWidth * (imageMode ? 2.1 : 2.8));
      sourceGlow.addColorStop(0, `rgba(197, 255, 116, ${this.clamp((imageMode ? 0.1 : 0.18) * activity + pulse * 0.03, 0.04, imageMode ? 0.17 : 0.26)})`);
      sourceGlow.addColorStop(0.34, `rgba(80, 255, 185, ${this.clamp((imageMode ? 0.055 : 0.1) * activity + pulse * 0.018, 0.02, imageMode ? 0.1 : 0.18)})`);
      sourceGlow.addColorStop(1, "rgba(80, 255, 196, 0)");
      this.ctx.fillStyle = sourceGlow;
      this.ctx.beginPath();
      this.ctx.ellipse(mouthX, mouthY + 1, baseWidth * 1.7, baseWidth * 0.9, 0, 0, Math.PI * 2);
      this.ctx.fill();

      this.drawDeepSeaWispPlume(vent, index, frame, activity, pulse);
    }
    this.ctx.restore();
  }

  private drawDeepSeaWispPlume(vent: VentGeometry, index: number, frame: number, activity: number, pulse: number): void {
    const mouthX = this.ventMouthX(vent);
    const mouthY = this.ventMouthY(vent);
    const plumeHeight = this.height * (0.25 + vent.jet * 0.095 + activity * 0.028);
    const baseWidth = this.width * (vent.width * 0.78 + 0.006);
    const topWidth = this.width * (0.038 + vent.spread * 0.024 + activity * 0.004);
    const ribbonCount = 4;
    const segments = 8;
    const imageMode = this.isImageBackgroundEnvironment();
    const alphaScale = imageMode ? 0.62 : 1;

    this.ctx.save();
    this.ctx.lineCap = "round";
    this.ctx.lineJoin = "round";

    for (let ribbon = 0; ribbon < ribbonCount; ribbon += 1) {
      const side = (ribbon - (ribbonCount - 1) / 2) / ((ribbonCount - 1) / 2);
      const color =
        ribbon === 0
          ? [188, 255, 127]
          : ribbon === 1
            ? [96, 255, 181]
            : ribbon === 2
              ? [87, 223, 211]
              : [126, 255, 211];
      const points: Array<{ x: number; y: number; width: number; alpha: number }> = [];

      for (let point = 0; point <= segments; point += 1) {
        const t = point / segments;
        const flow = this.sampleFlow(mouthX, mouthY - plumeHeight * t);
        const slowSway =
          vent.direction * this.width * 0.095 * t +
          flow.vx * this.width * 0.08 * t +
          Math.sin(frame * (0.0048 + ribbon * 0.0007) + index * 1.7 + ribbon * 2.3 + t * 5.6) *
            this.width *
            (0.002 + t * 0.011);
        const contour =
          Math.sin(frame * (0.011 + ribbon * 0.001) + ribbon * 1.9 + t * 8.4 + index) *
          baseWidth *
          (0.12 + t * 0.72);
        const sideOffset = side * (baseWidth * (0.14 + t * 0.68));
        const x = mouthX + slowSway + sideOffset + contour;
        const y = mouthY - plumeHeight * t + Math.sin(frame * 0.005 + index + ribbon + t * 4) * 1.4;
        const width = (baseWidth * (1.28 - ribbon * 0.08) + (topWidth - baseWidth) * t) * (1 - t * 0.18);
        const alpha = this.clamp(
          (0.105 + activity * 0.032 + pulse * 0.018) * (1 - t * 0.7) * (ribbon === 0 ? 1.05 : 0.78) * alphaScale,
          0.006,
          imageMode ? 0.09 : 0.15
        );
        points.push({ x, y, width, alpha });
      }

      for (let point = 1; point < points.length; point += 1) {
        const a = points[point - 1];
        const b = points[point];
        const t = point / (points.length - 1);
        this.ctx.strokeStyle = `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${Math.max(0, (a.alpha + b.alpha) * 0.5)})`;
        this.ctx.lineWidth = Math.max(1.2, (a.width + b.width) * 0.5);
        this.ctx.beginPath();
        this.ctx.moveTo(a.x, a.y);
        this.ctx.quadraticCurveTo((a.x + b.x) * 0.5 + Math.sin(frame * 0.007 + point + ribbon) * baseWidth * 0.18, (a.y + b.y) * 0.5, b.x, b.y);
        this.ctx.stroke();

        if (ribbon === 0 && point % 2 === 0) {
          this.ctx.strokeStyle = `rgba(226, 255, 143, ${0.04 * (1 - t) * alphaScale})`;
          this.ctx.lineWidth = 0.8;
          this.ctx.beginPath();
          this.ctx.moveTo(a.x, a.y);
          this.ctx.lineTo(b.x, b.y);
          this.ctx.stroke();
        }
      }
    }

    for (let mote = 0; mote < 7; mote += 1) {
      const seed = (index + 1) * 37 + mote * 11;
      const t = ((frame * (0.0024 + mote * 0.00025) + seed) % 100) / 100;
      const drift = Math.sin(frame * 0.01 + seed) * baseWidth * (0.3 + t * 1.4);
      const x = mouthX + vent.direction * this.width * 0.07 * t + drift;
      const y = mouthY - plumeHeight * t;
      this.ctx.globalAlpha = 0.08 * (1 - t * 0.65) * alphaScale;
      this.ctx.fillStyle = mote % 3 === 0 ? "#caff79" : "#76ffbc";
      this.ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
    }

    this.ctx.restore();
  }

  private drawBottomTerrain(frame: number): void {
    const floorTop = this.height * 0.68;
    const deepSea = this.isEnvironmentVariant("deepSeaVentVisuals");
    this.drawDistantTerrainLayers(frame);

    const floor = this.ctx.createLinearGradient(0, floorTop, 0, this.height);
    floor.addColorStop(0, deepSea ? "#182326" : "#2d3a3c");
    floor.addColorStop(0.35, deepSea ? "#0d1519" : "#1b2529");
    floor.addColorStop(0.72, deepSea ? "#070b0f" : "#12181b");
    floor.addColorStop(1, deepSea ? "#020305" : "#0b0d10");
    this.ctx.fillStyle = floor;
    this.ctx.beginPath();
    this.ctx.moveTo(0, this.substrateSurfaceY(0));
    for (let x = 0; x <= this.width; x += 14) {
      this.ctx.lineTo(x, this.substrateSurfaceY(x));
    }
    this.ctx.lineTo(this.width, this.height);
    this.ctx.lineTo(0, this.height);
    this.ctx.closePath();
    this.ctx.fill();

    this.drawTerrainStrata();

    this.ctx.save();
    for (let i = 0; i < 180; i += 1) {
      const x = (i * 97) % this.width;
      const surface = this.substrateSurfaceY(x);
      const y = surface + 7 + ((i * 37) % Math.max(30, this.height - surface - 10));
      const r = 2 + (i % 6) * 1.4;
      const tone = 28 + (i % 5) * 8;
      this.ctx.globalAlpha = deepSea ? 0.12 + (i % 4) * 0.022 : 0.18 + (i % 4) * 0.032;
      this.ctx.fillStyle = `rgb(${tone}, ${tone + 7}, ${tone + 8})`;
      this.ctx.beginPath();
      this.ctx.ellipse(x, y, r * 1.7, r, (i % 9) * 0.34, 0, Math.PI * 2);
      this.ctx.fill();
    }
    this.ctx.restore();

    this.drawMineralMounds(floorTop, frame);
    this.drawTerrainFeatures(frame);
  }

  private drawHabitatHints(frame: number): void {
    if (this.snapshotHabitatZones.length === 0) return;

    this.ctx.save();
    if (this.isEnvironmentVariant("deepSeaVentVisuals")) this.ctx.globalAlpha = 0.42;
    this.ctx.globalCompositeOperation = "screen";
    const radiusScale = Math.min(this.width, this.height);

    for (const zone of this.snapshotHabitatZones) {
      const x = zone.x * this.width;
      const y = zone.y * this.height;
      const radius = zone.radius * radiusScale;

      if (zone.kind === "basin") {
        const basin = this.ctx.createRadialGradient(x, y + radius * 0.1, radius * 0.08, x, y + radius * 0.08, radius * 1.15);
        basin.addColorStop(0, "rgba(87, 255, 168, 0.095)");
        basin.addColorStop(0.55, "rgba(56, 178, 139, 0.04)");
        basin.addColorStop(1, "rgba(56, 178, 139, 0)");
        this.ctx.fillStyle = basin;
        this.ctx.beginPath();
        this.ctx.ellipse(x, y + radius * 0.18, radius * 1.16, radius * 0.28, 0, 0, Math.PI * 2);
        this.ctx.fill();
      } else if (zone.kind === "eddy") {
        this.ctx.strokeStyle = "rgba(121, 255, 214, 0.08)";
        this.ctx.lineWidth = 1.1;
        for (let arc = 0; arc < 3; arc += 1) {
          const pulse = frame * 0.004 + arc * 2.1 + zone.x * 5;
          this.ctx.beginPath();
          this.ctx.arc(x, y, radius * (0.32 + arc * 0.17), pulse, pulse + Math.PI * 1.18);
          this.ctx.stroke();
        }
      } else if (zone.kind === "channel" && zone.channelDirection !== undefined) {
        this.ctx.strokeStyle = "rgba(167, 231, 255, 0.07)";
        this.ctx.lineWidth = 1;
        const dx = Math.cos(zone.channelDirection);
        const dy = Math.sin(zone.channelDirection);
        const nx = -dy;
        const ny = dx;
        for (let line = -2; line <= 2; line += 1) {
          const offset = line * radius * 0.18;
          this.ctx.beginPath();
          this.ctx.moveTo(x - dx * radius * 0.72 + nx * offset, y - dy * radius * 0.72 + ny * offset);
          this.ctx.lineTo(x + dx * radius * 0.72 + nx * offset, y + dy * radius * 0.72 + ny * offset);
          this.ctx.stroke();
        }
      } else if (zone.kind === "shelter") {
        this.ctx.globalCompositeOperation = "multiply";
        const pocket = this.ctx.createRadialGradient(x, y, radius * 0.15, x, y, radius);
        pocket.addColorStop(0, "rgba(5, 14, 18, 0.24)");
        pocket.addColorStop(1, "rgba(5, 14, 18, 0)");
        this.ctx.fillStyle = pocket;
        this.ctx.beginPath();
        this.ctx.ellipse(x, y, radius * 1.1, radius * 0.55, -0.12, 0, Math.PI * 2);
        this.ctx.fill();
        this.ctx.globalCompositeOperation = "screen";
      } else if (zone.kind === "plumeEdge" || zone.kind === "ventCore") {
        const alpha = zone.kind === "ventCore" ? 0.06 : 0.035;
        const glow = this.ctx.createRadialGradient(x, y, radius * 0.08, x, y, radius);
        glow.addColorStop(0, `rgba(85, 255, 214, ${alpha})`);
        glow.addColorStop(1, "rgba(85, 255, 214, 0)");
        this.ctx.fillStyle = glow;
        this.ctx.beginPath();
        this.ctx.ellipse(x, y, radius * 0.75, radius * 1.08, 0, 0, Math.PI * 2);
        this.ctx.fill();
      }
    }

    this.ctx.restore();
  }

  private drawDistantTerrainLayers(frame: number): void {
    this.ctx.save();
    const deepSea = this.isEnvironmentVariant("deepSeaVentVisuals");
    for (let layer = 0; layer < 3; layer += 1) {
      const yBase = this.height * (0.69 + layer * 0.035);
      this.ctx.globalAlpha = deepSea ? 0.1 - layer * 0.018 : 0.14 - layer * 0.025;
      this.ctx.fillStyle = deepSea
        ? layer === 0
          ? "#102127"
          : layer === 1
            ? "#0a151b"
            : "#060c11"
        : layer === 0
          ? "#203a40"
          : layer === 1
            ? "#172b31"
            : "#101d23";
      this.ctx.beginPath();
      this.ctx.moveTo(0, this.height);
      this.ctx.lineTo(0, yBase + 20);
      for (let x = 0; x <= this.width; x += 34) {
        const nx = x / Math.max(1, this.width);
        const basin = Math.exp(-((nx - 0.5) ** 2) / 0.03) * 28;
        const ridge = Math.sin(x * (0.01 + layer * 0.002) + frame * 0.0008) * (10 + layer * 3) + Math.cos(x * 0.025 + layer) * 8;
        this.ctx.lineTo(x, yBase + basin + ridge);
      }
      this.ctx.lineTo(this.width, this.height);
      this.ctx.closePath();
      this.ctx.fill();
    }
    this.ctx.restore();
  }

  private drawTerrainStrata(): void {
    this.ctx.save();
    this.ctx.globalAlpha = this.isEnvironmentVariant("deepSeaVentVisuals") ? 0.08 : 0.16;
    this.ctx.strokeStyle = this.isEnvironmentVariant("deepSeaVentVisuals")
      ? "rgba(103, 145, 147, 0.24)"
      : "rgba(143, 181, 177, 0.32)";
    this.ctx.lineWidth = 1;
    for (let layer = 0; layer < 5; layer += 1) {
      this.ctx.beginPath();
      for (let x = 0; x <= this.width; x += 28) {
        const y = this.substrateSurfaceY(x) + 18 + layer * 16 + Math.sin(x * 0.015 + layer) * 3;
        if (x === 0) this.ctx.moveTo(x, y);
        else this.ctx.lineTo(x, y);
      }
      this.ctx.stroke();
    }
    this.ctx.restore();
  }

  private drawMineralMounds(_floorTop: number, frame: number): void {
    this.ctx.save();
    for (let i = 0; i < 26; i += 1) {
      const x = ((i * 61) % 100) / 100 * this.width;
      const moundY = this.substrateSurfaceY(x) + 6 + ((i * 17) % 42);
      const w = this.width * (0.018 + (i % 4) * 0.006);
      const h = this.height * (0.018 + (i % 5) * 0.005);
      const mineral = this.ctx.createLinearGradient(x, moundY - h, x, moundY + h);
      mineral.addColorStop(0, i % 5 === 0 ? "#3a4b4d" : "#2f393b");
      mineral.addColorStop(1, "#101518");
      this.ctx.globalAlpha = 0.44;
      this.ctx.fillStyle = mineral;
      this.ctx.beginPath();
      this.ctx.ellipse(x, moundY + Math.sin(frame * 0.002 + i) * 1.2, w, h, (i % 8) * 0.2, Math.PI, Math.PI * 2);
      this.ctx.lineTo(x + w, moundY + h * 0.55);
      this.ctx.lineTo(x - w, moundY + h * 0.55);
      this.ctx.closePath();
      this.ctx.fill();
    }
    this.ctx.restore();
  }

  private drawTerrainFeatures(frame: number): void {
    this.ctx.save();
    for (const feature of TERRAIN_FEATURES) {
      const x = feature.x * this.width;
      const y = feature.y * this.height;
      const rx = feature.rx * this.width;
      const ry = feature.ry * this.height;

      this.ctx.save();
      this.ctx.translate(x, y);
      this.ctx.rotate(feature.angle);

      if (feature.type === "boulder" || feature.type === "remnant") {
        const rock = this.ctx.createLinearGradient(0, -ry, 0, ry);
        rock.addColorStop(0, feature.type === "remnant" ? "#3a4749" : "#334043");
        rock.addColorStop(1, "#11171a");
        this.ctx.globalAlpha = feature.type === "remnant" ? 0.62 : 0.54;
        this.ctx.fillStyle = rock;
        this.ctx.beginPath();
        if (feature.type === "remnant") {
          this.ctx.moveTo(-rx * 0.55, ry * 0.62);
          this.ctx.lineTo(-rx * 0.28, -ry * 0.72);
          this.ctx.quadraticCurveTo(0, -ry, rx * 0.32, -ry * 0.58);
          this.ctx.lineTo(rx * 0.52, ry * 0.68);
          this.ctx.closePath();
        } else {
          this.ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        }
        this.ctx.fill();
      } else if (feature.type === "ridge") {
        this.ctx.globalAlpha = 0.38;
        this.ctx.fillStyle = "#273235";
        this.ctx.beginPath();
        this.ctx.ellipse(0, 0, rx, ry, 0, Math.PI, Math.PI * 2);
        this.ctx.lineTo(rx, ry * 0.5);
        this.ctx.lineTo(-rx, ry * 0.5);
        this.ctx.closePath();
        this.ctx.fill();
      } else if (feature.type === "basin") {
        const basin = this.ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
        basin.addColorStop(0, "rgba(5, 11, 14, 0.28)");
        basin.addColorStop(1, "rgba(95, 255, 218, 0)");
        this.ctx.globalAlpha = 0.72;
        this.ctx.fillStyle = basin;
        this.ctx.beginPath();
        this.ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        this.ctx.fill();

        this.ctx.globalCompositeOperation = "screen";
        this.ctx.globalAlpha = 0.05 * feature.strength;
        this.ctx.strokeStyle = "#98ff83";
        this.ctx.lineWidth = Math.max(1, ry * 0.08);
        this.ctx.beginPath();
        this.ctx.ellipse(Math.sin(frame * 0.004 + feature.x * 8) * 3, ry * 0.18, rx * 0.68, ry * 0.28, 0, 0, Math.PI * 2);
        this.ctx.stroke();
        this.ctx.globalCompositeOperation = "source-over";
      } else if (feature.type === "channel") {
        this.ctx.globalCompositeOperation = "screen";
        this.ctx.globalAlpha = 0.1 * feature.strength;
        this.ctx.strokeStyle = "#8effdd";
        this.ctx.lineWidth = Math.max(1, rx * 0.16);
        this.ctx.beginPath();
        this.ctx.moveTo(0, ry);
        this.ctx.quadraticCurveTo(-rx * 0.35, 0, 0, -ry);
        this.ctx.stroke();
        this.ctx.globalCompositeOperation = "source-over";
      } else if (feature.type === "eddy") {
        this.ctx.globalCompositeOperation = "screen";
        this.ctx.globalAlpha = 0.045;
        this.ctx.strokeStyle = "#d9fff5";
        this.ctx.lineWidth = 1;
        this.ctx.beginPath();
        this.ctx.ellipse(Math.sin(frame * 0.006 + feature.x) * 3, 0, rx * 0.52, ry * 0.28, 0, 0, Math.PI * 1.55);
        this.ctx.stroke();
        this.ctx.globalCompositeOperation = "source-over";
      } else if (feature.type === "overhang") {
        const shelf = this.ctx.createLinearGradient(0, -ry, 0, ry * 1.35);
        shelf.addColorStop(0, "#405052");
        shelf.addColorStop(0.46, "#263136");
        shelf.addColorStop(1, "#0c1114");
        this.ctx.globalAlpha = 0.62;
        this.ctx.fillStyle = shelf;
        this.ctx.beginPath();
        this.ctx.moveTo(-rx, -ry * 0.14);
        this.ctx.quadraticCurveTo(-rx * 0.56, -ry * 0.95, rx * 0.12, -ry * 0.62);
        this.ctx.quadraticCurveTo(rx * 0.74, -ry * 0.3, rx, -ry * 0.06);
        this.ctx.lineTo(rx * 0.72, ry * 0.42);
        this.ctx.quadraticCurveTo(rx * 0.22, ry * 0.78, -rx * 0.42, ry * 0.42);
        this.ctx.lineTo(-rx, ry * 0.18);
        this.ctx.closePath();
        this.ctx.fill();

        const shadow = this.ctx.createRadialGradient(0, ry * 0.62, 0, 0, ry * 0.62, rx * 0.9);
        shadow.addColorStop(0, "rgba(1, 7, 10, 0.34)");
        shadow.addColorStop(1, "rgba(1, 7, 10, 0)");
        this.ctx.globalAlpha = 0.88;
        this.ctx.fillStyle = shadow;
        this.ctx.beginPath();
        this.ctx.ellipse(0, ry * 0.62, rx * 0.95, ry * 0.9, 0, 0, Math.PI * 2);
        this.ctx.fill();

        this.ctx.globalCompositeOperation = "screen";
        this.ctx.globalAlpha = 0.05 * feature.strength;
        this.ctx.strokeStyle = "#bfffea";
        this.ctx.lineWidth = 1;
        this.ctx.beginPath();
        this.ctx.moveTo(-rx * 0.78, -ry * 0.04);
        this.ctx.quadraticCurveTo(-rx * 0.18, -ry * 0.4, rx * 0.66, -ry * 0.1);
        this.ctx.stroke();
        this.ctx.globalCompositeOperation = "source-over";
      } else if (feature.type === "alcove") {
        const pocket = this.ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
        pocket.addColorStop(0, "rgba(1, 8, 12, 0.48)");
        pocket.addColorStop(0.62, "rgba(8, 23, 28, 0.28)");
        pocket.addColorStop(1, "rgba(98, 255, 209, 0)");
        this.ctx.globalAlpha = 0.76;
        this.ctx.fillStyle = pocket;
        this.ctx.beginPath();
        this.ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        this.ctx.fill();

        this.ctx.globalAlpha = 0.38;
        this.ctx.strokeStyle = "rgba(138, 178, 174, 0.42)";
        this.ctx.lineWidth = Math.max(1, rx * 0.018);
        this.ctx.beginPath();
        this.ctx.ellipse(0, 0, rx * 0.95, ry * 0.84, 0, Math.PI * 0.08, Math.PI * 1.92);
        this.ctx.stroke();

        this.ctx.globalCompositeOperation = "screen";
        this.ctx.globalAlpha = 0.04 + feature.strength * 0.035;
        this.ctx.strokeStyle = "#98ff83";
        this.ctx.lineWidth = 1;
        this.ctx.beginPath();
        this.ctx.ellipse(Math.sin(frame * 0.005 + feature.y * 9) * 2, 0, rx * 0.48, ry * 0.32, 0, 0, Math.PI * 1.7);
        this.ctx.stroke();
        this.ctx.globalCompositeOperation = "source-over";
      }

      this.ctx.restore();
    }
    this.ctx.restore();
  }

  private drawVentField(frame: number): void {
    this.ctx.save();
    for (const [index, vent] of this.activeVentGeometries().entries()) {
      const activity = this.effectiveActivity(this.vents[index]);
      const ventPulse = this.ventVisualPulse(this.vents[index], frame, index);
      this.drawVentGlow(vent, frame, activity, ventPulse);
      this.drawMineralBase(vent, frame);
      this.drawChimney(vent, frame);
      this.drawVentCracks(vent, frame, activity * (0.9 + ventPulse * 0.25));
      this.drawVentOpenings(vent, frame, activity * (0.92 + ventPulse * 0.28));
    }
    this.ctx.restore();
  }

  private ventVisualPulse(vent: FlowVent | undefined, frame: number, index: number): number {
    const pulseTimer = vent?.pulseTimer ?? 0;
    const pulseStrength = vent?.pulseStrength ?? 0;
    const activePulse = pulseTimer > 0 ? this.clamp((pulseTimer / 120) * (0.35 + pulseStrength * 0.65), 0, 1.8) : 0;
    const organicPulse =
      0.55 +
      Math.sin(frame * (0.008 + index * 0.0007) + index * 1.9) * 0.25 +
      Math.sin(frame * 0.0037 + index * 2.7) * 0.2;
    return this.clamp(organicPulse + activePulse, 0.2, 2.2);
  }

  private drawBottomSeeps(frame: number, visualScale = 1): void {
    if (this.snapshotBottomSeeps.length === 0 || this.snapshotSettings?.bottomSeepsEnabled === false) return;

    this.ctx.save();
    for (const seep of this.snapshotBottomSeeps) {
      const activity = seep.activity * (0.84 + Math.sin(frame * 0.012 + seep.pulsePhase) * 0.16);
      const pulse = this.clamp(activity + (seep.kind === "microSeep" ? this.intermittentEmitterPulse(seep.id, frame) * 0.24 : 0), 0, 1.6);

      if (seep.kind === "crackSeep") {
        continue;
      } else if (seep.kind === "diffuseSeepBand") {
        const x2 = seep.x2 ?? seep.x;
        const y2 = seep.y2 ?? seep.y;
        const midpointX = (seep.x + x2) * 0.5;
        const midpointY = (seep.y + y2) * 0.5;
        const length = Math.max(seep.spread * 0.6, Math.hypot(x2 - seep.x, y2 - seep.y));
        this.ctx.save();
        this.ctx.globalCompositeOperation = "screen";
        const shimmer = this.ctx.createRadialGradient(midpointX, midpointY, 0, midpointX, midpointY, seep.spread * 0.9);
        shimmer.addColorStop(0, `rgba(116, 255, 162, ${(0.02 + pulse * 0.035) * visualScale})`);
        shimmer.addColorStop(0.58, `rgba(90, 210, 170, ${(0.01 + pulse * 0.018) * visualScale})`);
        shimmer.addColorStop(1, "rgba(90, 210, 170, 0)");
        this.ctx.fillStyle = shimmer;
        this.ctx.beginPath();
        this.ctx.ellipse(midpointX, midpointY + 2, length * 0.55, seep.spread * 0.16, Math.atan2(y2 - seep.y, x2 - seep.x), 0, Math.PI * 2);
        this.ctx.fill();
        this.ctx.restore();
      } else {
        this.ctx.save();
        this.ctx.globalCompositeOperation = "screen";
        const glow = this.ctx.createRadialGradient(seep.x, seep.y, 0, seep.x, seep.y, seep.spread * 1.2);
        glow.addColorStop(0, `rgba(151, 255, 128, ${(0.045 + pulse * 0.05) * visualScale})`);
        glow.addColorStop(1, "rgba(151, 255, 128, 0)");
        this.ctx.fillStyle = glow;
        this.ctx.beginPath();
        this.ctx.arc(seep.x, seep.y, seep.spread * 1.2, 0, Math.PI * 2);
        this.ctx.fill();
        this.ctx.globalAlpha = (0.28 + pulse * 0.16) * visualScale;
        this.ctx.fillStyle = "#96ff7c";
        this.ctx.fillRect(Math.round(seep.x), Math.round(seep.y), 1, 1);
        this.ctx.restore();
      }
    }
    this.ctx.restore();
  }

  private drawStylizedEnergyFissures(frame: number): void {
    if (this.snapshotSettings?.bottomSeepsEnabled === false) return;

    const fissures = [
      { id: "left-basin", x0: 0.08, x1: 0.29, offset: 0.022, sag: 0.018, phase: 0.2, width: 1.05, nodes: [0.24, 0.68] },
      { id: "central-underfield", x0: 0.36, x1: 0.62, offset: 0.028, sag: 0.024, phase: 2.2, width: 1.25, nodes: [0.18, 0.48, 0.78] },
      { id: "central-right-vein", x0: 0.54, x1: 0.73, offset: 0.018, sag: 0.016, phase: 3.4, width: 0.94, nodes: [0.38, 0.72] },
      { id: "right-pocket", x0: 0.74, x1: 0.94, offset: 0.025, sag: 0.018, phase: 4.8, width: 0.98, nodes: [0.32, 0.62] }
    ];

    this.ctx.save();
    for (const fissure of fissures) {
      const pulse =
        0.62 +
        Math.sin(frame * 0.007 + fissure.phase) * 0.2 +
        Math.sin(frame * 0.0029 + fissure.phase * 1.7) * 0.18;
      const points: Array<{ x: number; y: number }> = [];
      const pointCount = 5;
      for (let index = 0; index < pointCount; index += 1) {
        const t = index / (pointCount - 1);
        const x = this.width * (fissure.x0 + (fissure.x1 - fissure.x0) * t);
        const surfaceY = this.substrateSurfaceY(x);
        const sag = Math.sin(t * Math.PI) * this.height * fissure.sag;
        const drift = Math.sin(frame * 0.003 + fissure.phase + t * 5.8) * 1.6;
        points.push({
          x,
          y: this.clamp(surfaceY + this.height * fissure.offset + sag + drift, this.height * 0.72, this.height - 18)
        });
      }

      this.drawFissurePath(points, {
        alpha: this.clamp(0.72 + pulse * 0.28, 0.48, 1.05),
        width: fissure.width,
        phase: fissure.phase
      });

      for (const [nodeIndex, t] of fissure.nodes.entries()) {
        const x = this.width * (fissure.x0 + (fissure.x1 - fissure.x0) * t);
        const y = this.clamp(
          this.substrateSurfaceY(x) +
            this.height * fissure.offset +
            Math.sin(t * Math.PI) * this.height * fissure.sag +
            Math.sin(frame * 0.003 + fissure.phase + t * 5.8) * 1.6,
          this.height * 0.72,
          this.height - 18
        );
        const hotPulse = this.clamp(0.54 + pulse * 0.32 + Math.sin(frame * (0.011 + nodeIndex * 0.002) + fissure.phase * 3 + nodeIndex) * 0.24, 0.12, 1.25);
        this.drawFissureNode(x, y, (5 + nodeIndex * 1.2) * fissure.width, hotPulse);
      }

      if (fissure.id === "central-underfield" || fissure.id === "left-basin") {
        const branchT = fissure.id === "central-underfield" ? 0.58 : 0.42;
        const branchX = this.width * (fissure.x0 + (fissure.x1 - fissure.x0) * branchT);
        const branchY = this.substrateSurfaceY(branchX) + this.height * (fissure.offset + 0.002);
        const side = fissure.id === "central-underfield" ? 1 : -1;
        this.drawFissurePath(
          [
            { x: branchX, y: branchY },
            { x: branchX + side * this.width * 0.035, y: branchY + this.height * 0.014 },
            { x: branchX + side * this.width * 0.07, y: branchY + this.height * 0.012 }
          ],
          { alpha: this.clamp(0.44 + pulse * 0.18, 0.28, 0.7), width: fissure.width * 0.62, phase: fissure.phase + 1.4 }
        );
      }
    }
    this.ctx.restore();
  }

  private drawFissurePath(points: Array<{ x: number; y: number }>, options: { alpha: number; width: number; phase: number }): void {
    if (points.length < 2) return;

    this.ctx.save();
    this.ctx.lineCap = "round";
    this.ctx.lineJoin = "round";

    this.ctx.globalCompositeOperation = "screen";
    this.ctx.globalAlpha = 0.18 * options.alpha;
    this.ctx.strokeStyle = "#47ffc7";
    this.ctx.lineWidth = 28 * options.width;
    this.traceSmoothPath(points);
    this.ctx.stroke();

    this.ctx.globalAlpha = 0.22 * options.alpha;
    this.ctx.strokeStyle = "#b6ff73";
    this.ctx.lineWidth = 13 * options.width;
    this.traceSmoothPath(points);
    this.ctx.stroke();

    this.ctx.globalCompositeOperation = "source-over";
    this.ctx.globalAlpha = 0.34;
    this.ctx.strokeStyle = "rgba(6, 20, 22, 0.62)";
    this.ctx.lineWidth = 5.2 * options.width;
    this.traceSmoothPath(points);
    this.ctx.stroke();

    this.ctx.globalCompositeOperation = "screen";
    this.ctx.globalAlpha = 0.5 * options.alpha;
    const gradient = this.ctx.createLinearGradient(points[0].x, points[0].y, points[points.length - 1].x, points[points.length - 1].y);
    gradient.addColorStop(0, "#65ffd7");
    gradient.addColorStop(0.52, "#d6ff68");
    gradient.addColorStop(1, "#5dffe5");
    this.ctx.strokeStyle = gradient;
    this.ctx.lineWidth = 2.1 * options.width;
    this.traceSmoothPath(points);
    this.ctx.stroke();

    this.ctx.globalAlpha = 0.68 * options.alpha;
    this.ctx.strokeStyle = "#edff99";
    this.ctx.lineWidth = 0.8 * options.width;
    this.traceSmoothPath(points);
    this.ctx.stroke();

    const midpoint = points[Math.floor(points.length / 2)];
    const haze = this.ctx.createRadialGradient(midpoint.x, midpoint.y - 18, 0, midpoint.x, midpoint.y - 18, 56 * options.width);
    haze.addColorStop(0, `rgba(91, 255, 205, ${0.05 * options.alpha})`);
    haze.addColorStop(1, "rgba(91, 255, 205, 0)");
    this.ctx.fillStyle = haze;
    this.ctx.beginPath();
    this.ctx.ellipse(midpoint.x, midpoint.y - 18, 76 * options.width, 32 * options.width, Math.sin(options.phase) * 0.12, 0, Math.PI * 2);
    this.ctx.fill();

    this.ctx.restore();
  }

  private drawFissureNode(x: number, y: number, radius: number, pulse: number): void {
    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    const glow = this.ctx.createRadialGradient(x, y, 0, x, y, radius * 4.2);
    glow.addColorStop(0, `rgba(255, 207, 93, ${0.13 + pulse * 0.12})`);
    glow.addColorStop(0.34, `rgba(160, 255, 103, ${0.12 + pulse * 0.1})`);
    glow.addColorStop(1, "rgba(82, 255, 194, 0)");
    this.ctx.fillStyle = glow;
    this.ctx.beginPath();
    this.ctx.arc(x, y, radius * 4.2, 0, Math.PI * 2);
    this.ctx.fill();

    this.ctx.globalAlpha = 0.52 + pulse * 0.26;
    this.ctx.fillStyle = "#f3ff92";
    this.ctx.beginPath();
    this.ctx.ellipse(x, y, radius * 0.58, radius * 0.28, Math.sin(x * 0.01) * 0.25, 0, Math.PI * 2);
    this.ctx.fill();
    this.ctx.restore();
  }

  private traceSmoothPath(points: Array<{ x: number; y: number }>): void {
    this.ctx.beginPath();
    this.ctx.moveTo(points[0].x, points[0].y);
    for (let index = 1; index < points.length; index += 1) {
      const previous = points[index - 1];
      const current = points[index];
      const midX = (previous.x + current.x) * 0.5;
      const midY = (previous.y + current.y) * 0.5;
      this.ctx.quadraticCurveTo(previous.x, previous.y, midX, midY);
    }
    const last = points[points.length - 1];
    this.ctx.lineTo(last.x, last.y);
  }

  private pointOnPolyline(points: Array<{ x: number; y: number }>, t: number): { x: number; y: number } {
    if (points.length === 0) return { x: 0, y: 0 };
    if (points.length === 1) return points[0];

    let totalLength = 0;
    const lengths: number[] = [];
    for (let index = 1; index < points.length; index += 1) {
      const segment = Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y);
      lengths.push(segment);
      totalLength += segment;
    }

    let remaining = this.clamp(t, 0, 1) * totalLength;
    for (let index = 1; index < points.length; index += 1) {
      const segment = lengths[index - 1];
      if (remaining > segment) {
        remaining -= segment;
        continue;
      }
      const localT = segment <= 0 ? 0 : remaining / segment;
      return {
        x: points[index - 1].x + (points[index].x - points[index - 1].x) * localT,
        y: points[index - 1].y + (points[index].y - points[index - 1].y) * localT
      };
    }
    return points[points.length - 1];
  }

  private drawEmbeddedCrackSeep(seep: SnapshotBottomSeepEmitter, frame: number, pulse: number): void {
    const x2 = seep.x2 ?? seep.x + seep.spread * 1.8;
    const y2 = seep.y2 ?? this.substrateSurfaceY(x2) - 2;
    const dx = x2 - seep.x;
    const dy = y2 - seep.y;
    const length = Math.max(1, Math.hypot(dx, dy));
    const angle = Math.atan2(dy, dx);
    const normalX = -dy / length;
    const normalY = dx / length;
    const midpointX = (seep.x + x2) * 0.5;
    const midpointY = (seep.y + y2) * 0.5;
    const segmentCount = Math.round(this.clamp(Math.round(length / Math.max(44, seep.spread * 1.2)), 3, 5));

    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    const halo = this.ctx.createRadialGradient(midpointX, midpointY - seep.spread * 0.14, 0, midpointX, midpointY - seep.spread * 0.14, Math.max(seep.spread * 1.7, length * 0.44));
    halo.addColorStop(0, `rgba(72, 255, 193, ${0.018 + pulse * 0.026})`);
    halo.addColorStop(0.48, `rgba(89, 221, 206, ${0.01 + pulse * 0.014})`);
    halo.addColorStop(1, "rgba(89, 221, 206, 0)");
    this.ctx.fillStyle = halo;
    this.ctx.beginPath();
    this.ctx.ellipse(midpointX, midpointY - seep.spread * 0.18, length * 0.5, seep.spread * 0.46, angle, 0, Math.PI * 2);
    this.ctx.fill();

    for (let segment = 0; segment < segmentCount; segment += 1) {
      const seed = this.hashStringToUnit(`${seep.id}_segment_${segment}`);
      const startT = (segment + 0.12 + seed * 0.08) / segmentCount;
      const endT = (segment + 0.82 - seed * 0.08) / segmentCount;
      const points: Array<{ x: number; y: number }> = [];
      for (let point = 0; point < 4; point += 1) {
        const t = startT + (endT - startT) * (point / 3);
        const baseX = seep.x + dx * t;
        const terrainY = this.substrateSurfaceY(baseX) - 2;
        const baseY = seep.y + dy * t;
        const embeddedY = terrainY * 0.72 + baseY * 0.28;
        const offset = Math.sin(t * Math.PI * 4.8 + seed * 8) * this.clamp(seep.spread * 0.035, 0.8, 1.8);
        points.push({
          x: baseX + normalX * offset,
          y: embeddedY + normalY * offset * 0.2
        });
      }

      this.ctx.globalCompositeOperation = "source-over";
      this.ctx.globalAlpha = 0.48;
      this.ctx.strokeStyle = "rgba(5, 18, 18, 0.7)";
      this.ctx.lineWidth = this.clamp(seep.spread * 0.055, 1.8, 3.1);
      this.ctx.lineCap = "round";
      this.ctx.lineJoin = "round";
      this.ctx.beginPath();
      this.ctx.moveTo(points[0].x, points[0].y);
      for (let point = 1; point < points.length; point += 1) {
        const previous = points[point - 1];
        const current = points[point];
        this.ctx.quadraticCurveTo((previous.x + current.x) * 0.5, (previous.y + current.y) * 0.5 - 0.8, current.x, current.y);
      }
      this.ctx.stroke();

      this.ctx.globalCompositeOperation = "screen";
      this.ctx.globalAlpha = 0.1 + pulse * 0.13;
      this.ctx.strokeStyle = "#7dffd2";
      this.ctx.lineWidth = this.clamp(seep.spread * 0.026, 0.8, 1.35);
      this.ctx.stroke();

      if (segment % 2 === 0 || seed > 0.62) {
        const hotT = startT + (endT - startT) * (0.35 + seed * 0.3);
        const hotX = seep.x + dx * hotT;
        const hotY = this.substrateSurfaceY(hotX) - 2 + Math.sin(seed * 12) * 1.2;
        const hotPulse = this.clamp(0.45 + pulse * 0.42 + Math.sin(frame * (0.01 + seed * 0.006) + seed * 18) * 0.22, 0.1, 1.4);
        const hotRadius = this.clamp(2.2 + seep.spread * 0.055, 3, 5.4);
        const hotGlow = this.ctx.createRadialGradient(hotX, hotY, 0, hotX, hotY, hotRadius * 3.2);
        hotGlow.addColorStop(0, `rgba(255, 185, 82, ${0.06 + hotPulse * 0.12})`);
        hotGlow.addColorStop(0.38, `rgba(141, 255, 118, ${0.07 + hotPulse * 0.1})`);
        hotGlow.addColorStop(1, "rgba(92, 255, 190, 0)");
        this.ctx.fillStyle = hotGlow;
        this.ctx.beginPath();
        this.ctx.arc(hotX, hotY, hotRadius * 3.2, 0, Math.PI * 2);
        this.ctx.fill();
      }

      if (seed > 0.5) {
        const branchT = startT + (endT - startT) * 0.62;
        const branchX = seep.x + dx * branchT;
        const branchY = this.substrateSurfaceY(branchX) - 2;
        const side = seed > 0.75 ? 1 : -1;
        const branchLength = seep.spread * (0.28 + seed * 0.2);
        this.ctx.globalCompositeOperation = "source-over";
        this.ctx.globalAlpha = 0.28;
        this.ctx.strokeStyle = "rgba(5, 18, 18, 0.58)";
        this.ctx.lineWidth = 1.2;
        this.ctx.beginPath();
        this.ctx.moveTo(branchX, branchY);
        this.ctx.lineTo(branchX + normalX * side * branchLength, branchY + normalY * side * branchLength * 0.15 - branchLength * 0.08);
        this.ctx.stroke();

        this.ctx.globalCompositeOperation = "screen";
        this.ctx.globalAlpha = 0.04 + pulse * 0.055;
        this.ctx.strokeStyle = "#74ffd2";
        this.ctx.lineWidth = 0.8;
        this.ctx.stroke();
      }
    }

    this.ctx.fillStyle = "#bbff78";
    this.ctx.globalCompositeOperation = "screen";
    for (let speck = 0; speck < 4; speck += 1) {
      const seed = this.hashStringToUnit(`${seep.id}_mote_${speck}`);
      const t = (speck * 0.23 + seed * 0.36) % 1;
      const rise = ((frame * 0.07 + speck * 13.1) % 44) / 44;
      const px = seep.x + dx * t + Math.sin(frame * 0.012 + seed * 10) * 1.8;
      const py = this.substrateSurfaceY(px) - 3 - rise * (8 + pulse * 8);
      this.ctx.globalAlpha = (0.045 + pulse * 0.07) * (1 - rise * 0.6);
      this.ctx.fillRect(Math.round(px), Math.round(py), 1, 1);
    }
    this.ctx.restore();
  }

  private drawChemicalHaze(frame: number, visualScale = 1): void {
    const field = this.snapshotChemicalHaze;
    const opacity = this.snapshotSettings?.chemicalHazeRenderOpacity ?? 0;
    if (!field || this.snapshotSettings?.chemicalHazeEnabled === false || opacity <= 0 || field.energy.length === 0) return;

    const cellW = this.width / Math.max(1, field.width);
    const cellH = this.height / Math.max(1, field.height);
    const step = 2;
    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    for (let gy = 0; gy < field.height; gy += step) {
      const y = gy * cellH;
      for (let gx = 0; gx < field.width; gx += step) {
        let energy = 0;
        for (let oy = 0; oy < step && gy + oy < field.height; oy += 1) {
          for (let ox = 0; ox < step && gx + ox < field.width; ox += 1) {
            energy += field.energy[(gy + oy) * field.width + gx + ox];
          }
        }
        if (energy <= 0.04) continue;
        const shimmer = 0.82 + Math.sin(frame * 0.01 + gx * 0.31 + gy * 0.23) * 0.18;
        const alpha = this.clamp(Math.log1p(energy) * 0.018 * opacity * shimmer * visualScale, 0, 0.075);
        if (alpha <= 0.003) continue;
        this.ctx.fillStyle = `rgba(105, 255, 177, ${alpha})`;
        this.ctx.fillRect(gx * cellW, y, cellW * step + 1, cellH * step + 1);
      }
    }
    this.ctx.restore();
  }

  private drawHydrothermalHazePlumes(frame: number, opacity: number): void {
    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";

    for (const [index, vent] of this.activeVentGeometries().entries()) {
      const activity = this.effectiveActivity(this.vents[index]);
      const pulse = this.ventVisualPulse(this.vents[index], frame, index);
      const mouthX = this.ventMouthX(vent);
      const mouthY = this.ventMouthY(vent);
      const plumeHeight = this.height * (0.18 + vent.jet * 0.066 + activity * 0.03);
      const baseWidth = this.width * (0.026 + vent.width * vent.spread * 0.72);
      const sourceGlow = this.ctx.createRadialGradient(mouthX, mouthY, 0, mouthX, mouthY, baseWidth * 2.8);
      sourceGlow.addColorStop(0, `rgba(255, 174, 84, ${this.clamp(opacity * (0.32 + pulse * 0.14), 0, 0.28)})`);
      sourceGlow.addColorStop(0.42, `rgba(126, 255, 165, ${this.clamp(opacity * (0.24 + activity * 0.08), 0, 0.24)})`);
      sourceGlow.addColorStop(1, "rgba(90, 255, 200, 0)");
      this.ctx.fillStyle = sourceGlow;
      this.ctx.beginPath();
      this.ctx.ellipse(mouthX, mouthY + 4, baseWidth * 2.2, baseWidth * 1.25, 0, 0, Math.PI * 2);
      this.ctx.fill();

      this.drawVentPlumeColumn(vent, index, frame, activity, pulse, opacity);

      for (let layer = 0; layer < 5; layer += 1) {
        const t = (layer + 0.45) / 5;
        const sway =
          Math.sin(frame * (0.006 + layer * 0.0008) + index * 1.8 + t * 4) * this.width * (0.006 + t * 0.014) +
          Math.sin(frame * 0.003 + this.oceanSwellPhase + t * 2.7) * this.width * this.oceanSwell * 0.006 * t;
        const cx = mouthX + vent.direction * this.width * 0.09 * t + sway;
        const cy = mouthY - plumeHeight * t + Math.sin(frame * 0.005 + layer + index) * 2;
        const rx = baseWidth * (1.15 + t * 3.2) * (0.9 + vent.spread * 0.12);
        const ry = plumeHeight * (0.08 + t * 0.12);
        const alpha = this.clamp(opacity * (0.12 + activity * 0.04 + pulse * 0.024) * (1 - t * 0.52), 0.018, 0.18);
        const gradient = this.ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(rx, ry));
        gradient.addColorStop(0, `rgba(111, 255, 171, ${alpha})`);
        gradient.addColorStop(0.58, `rgba(89, 229, 216, ${alpha * 0.52})`);
        gradient.addColorStop(1, "rgba(89, 229, 216, 0)");
        this.ctx.fillStyle = gradient;
        this.ctx.beginPath();
        this.ctx.ellipse(cx, cy, rx, ry, vent.direction * 0.25, 0, Math.PI * 2);
        this.ctx.fill();
      }
    }

    if (this.snapshotSettings?.bottomSeepsEnabled !== false) {
      for (const seep of this.snapshotBottomSeeps) {
        const x2 = seep.x2 ?? seep.x;
        const y2 = seep.y2 ?? seep.y;
        const midX = (seep.x + x2) * 0.5;
        const midY = (seep.y + y2) * 0.5;
        const length = Math.max(seep.spread, Math.hypot(x2 - seep.x, y2 - seep.y));
        const angle = Math.atan2(y2 - seep.y, x2 - seep.x);
        const pulse = this.clamp(seep.activity * (0.8 + Math.sin(frame * 0.01 + seep.pulsePhase) * 0.2), 0.1, 1.6);
        const plumeAlpha =
          seep.kind === "crackSeep"
            ? opacity * (0.025 + pulse * 0.035)
            : seep.kind === "diffuseSeepBand"
              ? opacity * (0.014 + pulse * 0.018)
              : opacity * (0.018 + pulse * 0.022);
        const rx = seep.kind === "microSeep" ? seep.spread * 1.3 : length * (seep.kind === "diffuseSeepBand" ? 0.46 : 0.38);
        const ry = seep.kind === "microSeep" ? seep.spread * 1.6 : seep.spread * (seep.kind === "diffuseSeepBand" ? 0.62 : 0.82);
        const gradient = this.ctx.createRadialGradient(midX, midY - ry * 0.34, 0, midX, midY - ry * 0.34, Math.max(rx, ry));
        gradient.addColorStop(0, `rgba(92, 255, 184, ${this.clamp(plumeAlpha, 0, 0.07)})`);
        gradient.addColorStop(0.6, `rgba(84, 214, 205, ${this.clamp(plumeAlpha * 0.45, 0, 0.04)})`);
        gradient.addColorStop(1, "rgba(84, 214, 205, 0)");
        this.ctx.fillStyle = gradient;
        this.ctx.beginPath();
        this.ctx.ellipse(midX, midY - ry * 0.4, rx, ry, angle, 0, Math.PI * 2);
        this.ctx.fill();
      }
    }

    this.ctx.restore();
  }

  private drawVentPlumeColumn(
    vent: VentGeometry,
    index: number,
    frame: number,
    activity: number,
    pulse: number,
    opacity: number
  ): void {
    const mouthX = this.ventMouthX(vent);
    const mouthY = this.ventMouthY(vent);
    const height = this.height * (0.22 + vent.jet * 0.075 + activity * 0.024);
    const baseWidth = this.width * (vent.width * 0.86 + 0.01);
    const topWidth = this.width * (0.07 + vent.spread * 0.042 + activity * 0.006);
    const segments = 5;
    const centerline: Array<{ x: number; y: number; width: number }> = [];

    for (let point = 0; point < segments; point += 1) {
      const t = point / (segments - 1);
      const flow = this.sampleFlow(mouthX, mouthY - height * t);
      const bend =
        vent.direction * this.width * 0.085 * t +
        flow.vx * this.width * 0.075 * t +
        Math.sin(frame * (0.005 + index * 0.0006) + index * 1.3 + t * 4.6) * this.width * (0.004 + t * 0.012);
      centerline.push({
        x: mouthX + bend,
        y: mouthY - height * t,
        width: baseWidth + (topWidth - baseWidth) * (t * t * (3 - 2 * t))
      });
    }

    const alpha = this.clamp(opacity * (0.16 + activity * 0.06 + pulse * 0.04), 0.04, 0.22);
    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";

    const plumeGradient = this.ctx.createLinearGradient(mouthX, mouthY, centerline[segments - 1].x, centerline[segments - 1].y);
    plumeGradient.addColorStop(0, `rgba(169, 255, 132, ${alpha * 1.18})`);
    plumeGradient.addColorStop(0.32, `rgba(90, 255, 196, ${alpha * 0.96})`);
    plumeGradient.addColorStop(0.72, `rgba(82, 229, 222, ${alpha * 0.48})`);
    plumeGradient.addColorStop(1, `rgba(82, 211, 218, ${alpha * 0.14})`);
    this.ctx.fillStyle = plumeGradient;
    this.ctx.beginPath();
    for (let point = 0; point < centerline.length; point += 1) {
      const current = centerline[point];
      const previous = centerline[Math.max(0, point - 1)];
      const next = centerline[Math.min(centerline.length - 1, point + 1)];
      const tangentX = next.x - previous.x;
      const tangentY = next.y - previous.y;
      const tangentLength = Math.max(1, Math.hypot(tangentX, tangentY));
      const normalX = -tangentY / tangentLength;
      const normalY = tangentX / tangentLength;
      const x = current.x - normalX * current.width;
      const y = current.y - normalY * current.width;
      if (point === 0) this.ctx.moveTo(x, y);
      else {
        const prior = centerline[point - 1];
        this.ctx.quadraticCurveTo((prior.x + current.x) * 0.5, (prior.y + current.y) * 0.5, x, y);
      }
    }
    for (let point = centerline.length - 1; point >= 0; point -= 1) {
      const current = centerline[point];
      const previous = centerline[Math.max(0, point - 1)];
      const next = centerline[Math.min(centerline.length - 1, point + 1)];
      const tangentX = next.x - previous.x;
      const tangentY = next.y - previous.y;
      const tangentLength = Math.max(1, Math.hypot(tangentX, tangentY));
      const normalX = -tangentY / tangentLength;
      const normalY = tangentX / tangentLength;
      this.ctx.lineTo(current.x + normalX * current.width, current.y + normalY * current.width);
    }
    this.ctx.closePath();
    this.ctx.fill();

    this.ctx.globalAlpha = this.clamp(alpha * 1.6, 0.05, 0.22);
    this.ctx.strokeStyle = "#95ffe0";
    this.ctx.lineWidth = 1;
    this.ctx.beginPath();
    this.ctx.moveTo(centerline[0].x, centerline[0].y);
    for (let point = 1; point < centerline.length; point += 1) {
      const previous = centerline[point - 1];
      const current = centerline[point];
      this.ctx.quadraticCurveTo((previous.x + current.x) * 0.5, (previous.y + current.y) * 0.5, current.x, current.y);
    }
    this.ctx.stroke();

    for (let ribbon = 0; ribbon < 3; ribbon += 1) {
      const side = ribbon === 0 ? -1 : ribbon === 1 ? 1 : 0;
      this.ctx.globalAlpha = this.clamp(alpha * (0.48 + ribbon * 0.12), 0.025, 0.11);
      this.ctx.strokeStyle = ribbon === 0 ? "#77ffd4" : ribbon === 1 ? "#c2ff8a" : "#e7ff96";
      this.ctx.lineWidth = 1;
      this.ctx.beginPath();
      for (let point = 0; point < centerline.length; point += 1) {
        const current = centerline[point];
        const t = point / (centerline.length - 1);
        const wobble = Math.sin(frame * 0.009 + index * 2 + ribbon * 1.7 + t * 5) * current.width * 0.24;
        const x = current.x + side * current.width * (0.32 + t * 0.26) + wobble;
        const y = current.y + Math.sin(frame * 0.006 + point + ribbon) * 1.2;
        if (point === 0) this.ctx.moveTo(x, y);
        else {
          const previous = centerline[point - 1];
          this.ctx.quadraticCurveTo((previous.x + x) * 0.5, (previous.y + y) * 0.5, x, y);
        }
      }
      this.ctx.stroke();
    }

    this.ctx.restore();
  }

  private drawFoodEmitters(frame: number): void {
    if (this.snapshotFoodEmitters.length === 0) return;

    this.ctx.save();
    for (const emitter of this.snapshotFoodEmitters) {
      const pulse = 0.78 + Math.sin(frame * 0.025 + emitter.x * 0.013 + emitter.y * 0.021) * 0.22;
      const intermittentPulse = emitter.kind === "sidePore" ? this.intermittentEmitterPulse(emitter.id, frame) : 0;
      const activity = emitter.activity * pulse + intermittentPulse * 0.72;

      this.ctx.save();
      this.ctx.globalCompositeOperation = "screen";
      if (emitter.kind === "sidePore") {
        const radius = this.clamp(emitter.spread * 0.14, 1.2, 2.8);
        const ventSocketAngle = emitter.direction + Math.PI / 2 + Math.sin(emitter.x * 0.031 + emitter.y * 0.017) * 0.28;
        const mineralVariant = this.hashStringToUnit(emitter.id);

        this.ctx.globalCompositeOperation = "source-over";
        this.ctx.save();
        this.ctx.translate(emitter.x, emitter.y);
        this.ctx.rotate(ventSocketAngle);
        this.ctx.globalAlpha = 0.38 + mineralVariant * 0.14;
        this.ctx.fillStyle = mineralVariant > 0.58 ? "#2d3a3c" : "#1b2528";
        this.ctx.beginPath();
        this.ctx.ellipse(0, 0, radius * (1.55 + mineralVariant * 0.45), radius * (0.6 + mineralVariant * 0.18), 0, 0, Math.PI * 2);
        this.ctx.fill();
        this.ctx.globalAlpha = 0.24;
        this.ctx.strokeStyle = "rgba(157, 191, 186, 0.28)";
        this.ctx.lineWidth = 1;
        this.ctx.stroke();

        this.ctx.globalCompositeOperation = "screen";
        this.ctx.globalAlpha = 0.06 + intermittentPulse * 0.3;
        this.ctx.strokeStyle = "#8dffd0";
        this.ctx.lineWidth = 1;
        this.ctx.beginPath();
        this.ctx.moveTo(-radius * 0.65, 0);
        this.ctx.lineTo(radius * 0.7, Math.sin(frame * 0.018 + mineralVariant * 9) * radius * 0.16);
        this.ctx.stroke();
        this.ctx.restore();

        if (intermittentPulse > 0.035) {
          this.ctx.save();
          this.ctx.globalCompositeOperation = "screen";
          const glow = this.ctx.createRadialGradient(emitter.x, emitter.y, 0, emitter.x, emitter.y, radius * 3.6);
          glow.addColorStop(0, `rgba(120, 255, 196, ${0.12 * activity + intermittentPulse * 0.18})`);
          glow.addColorStop(1, "rgba(133, 255, 202, 0)");
          this.ctx.fillStyle = glow;
          this.ctx.beginPath();
          this.ctx.arc(emitter.x, emitter.y, radius * 3.6, 0, Math.PI * 2);
          this.ctx.fill();
          this.ctx.restore();
        }
        const speckCount = intermittentPulse > 0.15 ? 5 : intermittentPulse > 0.035 ? 2 : 0;
        for (let speck = 0; speck < speckCount; speck += 1) {
          const t = (speck + 1) / 3;
          const drift = Math.sin(frame * 0.02 + emitter.x * 0.07 + speck * 1.7) * radius * 0.7;
          const burst = intermittentPulse * radius * (2.2 + speck * 0.3);
          const px = emitter.x + Math.cos(emitter.direction) * (radius * (2 + t * 3.8) + burst) - Math.sin(emitter.direction) * drift;
          const py = emitter.y + Math.sin(emitter.direction) * (radius * (2 + t * 3.8) + burst) + Math.cos(emitter.direction) * drift;
          this.ctx.globalAlpha = (0.16 + activity * 0.18 + intermittentPulse * 0.2) * (1 - t * 0.46);
          this.ctx.fillRect(Math.round(px), Math.round(py), 1, 1);
        }
      } else if (emitter.kind === "baseCrack") {
        // Base crack emitters remain simulation sources, but crack visuals are intentionally disabled.
      } else if (emitter.kind === "diffuseSeep") {
        const shimmer = this.ctx.createRadialGradient(emitter.x, emitter.y, 0, emitter.x, emitter.y, emitter.spread * 0.62);
        shimmer.addColorStop(0, `rgba(125, 255, 137, ${0.06 + activity * 0.05})`);
        shimmer.addColorStop(1, "rgba(125, 255, 137, 0)");
        this.ctx.fillStyle = shimmer;
        this.ctx.beginPath();
        this.ctx.ellipse(emitter.x, emitter.y + 2, emitter.spread * 0.58, emitter.spread * 0.14, 0, 0, Math.PI * 2);
        this.ctx.fill();
      } else if (emitter.kind === "microStack") {
        const stackHeight = Math.max(8, emitter.spread * 0.48);
        const stackWidth = Math.max(4, emitter.spread * 0.18);
        const stack = this.ctx.createLinearGradient(emitter.x, emitter.y - stackHeight, emitter.x, emitter.y + 4);
        stack.addColorStop(0, "#405153");
        stack.addColorStop(1, "#12181b");
        this.ctx.globalCompositeOperation = "source-over";
        this.ctx.globalAlpha = 0.6;
        this.ctx.fillStyle = stack;
        this.ctx.beginPath();
        this.ctx.moveTo(emitter.x - stackWidth * 0.55, emitter.y + 4);
        this.ctx.lineTo(emitter.x - stackWidth * 0.32, emitter.y - stackHeight);
        this.ctx.quadraticCurveTo(emitter.x, emitter.y - stackHeight * 1.18, emitter.x + stackWidth * 0.36, emitter.y - stackHeight);
        this.ctx.lineTo(emitter.x + stackWidth * 0.58, emitter.y + 4);
        this.ctx.closePath();
        this.ctx.fill();
        this.ctx.globalCompositeOperation = "screen";
        this.ctx.globalAlpha = 0.16 + activity * 0.12;
        this.ctx.fillStyle = "#9dff78";
        this.ctx.beginPath();
        this.ctx.arc(emitter.x, emitter.y - stackHeight, stackWidth * 0.42, 0, Math.PI * 2);
        this.ctx.fill();
        if (this.isEnvironmentVariant("deepSeaVentVisuals")) {
          this.drawDeepSeaMiniEmitterPlume(emitter, frame, activity, stackHeight);
        }
      }
      this.ctx.restore();
    }

    this.ctx.restore();
  }

  private drawImageEnvironmentEmitterActivity(frame: number, visualScale: number): void {
    if (this.snapshotFoodEmitters.length === 0 || visualScale <= 0) return;

    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    this.ctx.imageSmoothingEnabled = false;
    for (const emitter of this.snapshotFoodEmitters) {
      const intermittent = emitter.kind === "sidePore" ? this.intermittentEmitterPulse(emitter.id, frame) : 0;
      const pulse = this.clamp(
        emitter.activity * (0.78 + Math.sin(frame * 0.021 + emitter.x * 0.019 + emitter.y * 0.013) * 0.22) + intermittent * 0.55,
        0.08,
        1.8
      );
      const stackHeight = emitter.kind === "microStack" ? Math.max(8, emitter.spread * 0.48) : 0;
      const sourceX = emitter.x;
      const sourceY = emitter.y - stackHeight;
      const radius = this.clamp(emitter.spread * (emitter.kind === "diffuseSeep" ? 0.3 : 0.14), 1.5, 8);
      const glow = this.ctx.createRadialGradient(sourceX, sourceY, 0, sourceX, sourceY, radius * 3.2);
      glow.addColorStop(0, `rgba(169, 255, 133, ${this.clamp((0.05 + pulse * 0.075) * visualScale, 0.015, 0.12)})`);
      glow.addColorStop(0.42, `rgba(87, 255, 193, ${this.clamp((0.025 + pulse * 0.038) * visualScale, 0.008, 0.065)})`);
      glow.addColorStop(1, "rgba(87, 255, 193, 0)");
      this.ctx.fillStyle = glow;
      this.ctx.beginPath();
      this.ctx.ellipse(sourceX, sourceY, radius * 2.6, radius * (emitter.kind === "diffuseSeep" ? 0.7 : 1.25), emitter.direction + Math.PI / 2, 0, Math.PI * 2);
      this.ctx.fill();

      const moteCount = pulse > 0.9 ? 3 : 2;
      for (let mote = 0; mote < moteCount; mote += 1) {
        const seed = this.hashStringToUnit(`${emitter.id}:${mote}`);
        const travel = (frame * (0.0022 + seed * 0.0014) + seed) % 1;
        const distance = emitter.spread * (0.18 + travel * 0.92);
        const cross = Math.sin(frame * 0.009 + seed * 18 + travel * 5) * radius * (0.3 + travel);
        const x = sourceX + Math.cos(emitter.direction) * distance - Math.sin(emitter.direction) * cross;
        const y = sourceY + Math.sin(emitter.direction) * distance + Math.cos(emitter.direction) * cross;
        this.ctx.globalAlpha = this.clamp((0.18 + pulse * 0.14) * (1 - travel * 0.72) * visualScale, 0.025, 0.28);
        this.ctx.fillStyle = mote === 0 ? "#d4ff8c" : "#7affbb";
        this.ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
      }
    }
    this.ctx.restore();
  }

  private drawDeepSeaMiniEmitterPlume(emitter: SnapshotFoodEmitter, frame: number, activity: number, stackHeight: number): void {
    const mouthX = emitter.x;
    const mouthY = emitter.y - stackHeight;
    const height = this.clamp(emitter.spread * (2.1 + activity * 0.8), 18, this.height * 0.12);
    const width = this.clamp(emitter.spread * 0.34, 3, 9);

    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    this.ctx.lineCap = "round";
    this.ctx.lineJoin = "round";
    for (let strand = 0; strand < 2; strand += 1) {
      const side = strand === 0 ? -1 : 1;
      this.ctx.strokeStyle = strand === 0 ? "rgba(132, 255, 190, 0.09)" : "rgba(196, 255, 128, 0.07)";
      this.ctx.lineWidth = width * (0.7 - strand * 0.16);
      this.ctx.beginPath();
      this.ctx.moveTo(mouthX, mouthY);
      for (let point = 1; point <= 4; point += 1) {
        const t = point / 4;
        const sway = Math.sin(frame * 0.009 + emitter.x * 0.03 + strand * 2.1 + t * 4) * width * (0.3 + t);
        this.ctx.lineTo(mouthX + side * width * 0.18 * t + sway, mouthY - height * t);
      }
      this.ctx.stroke();
    }
    this.ctx.restore();
  }

  private drawVentSpew(frame: number, visualScale = 1): void {
    if (!this.showChemicalParticles) return;

    const eventBoost = this.volcanicEventIntensity();
    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    this.ctx.imageSmoothingEnabled = false;

    for (const [index, vent] of this.activeVentGeometries().entries()) {
      const activity = this.effectiveActivity(this.vents[index]);
      const output = this.ventOutputScale();
      const baseX = this.ventMouthX(vent);
      const baseY = this.ventMouthY(vent);
      const plumeHeight = this.height * (0.09 + activity * 0.055 + eventBoost * 0.22 + output * 0.008);
      const plumeWidth = this.width * (0.01 + vent.spread * 0.012 + activity * 0.005 + output * 0.0014);
      const speckCount = Math.ceil((5 + activity * 4 + eventBoost * 24 + output * 2.6) * visualScale);

      for (let speck = 0; speck < speckCount; speck += 1) {
        const openingIndex = speck % vent.openings;
        const openingOffset = (openingIndex - (vent.openings - 1) / 2) * vent.width * this.width * 0.42;
        const t = (frame * (0.012 + activity * 0.002) + speck * 0.173 + index * 0.291) % 1;
        const sideDrift = Math.sin(frame * 0.018 + speck * 1.7 + index) * plumeWidth * (0.2 + t * 0.85);
        const swellDrift = Math.sin(this.oceanSwellPhase + t * 2.6) * this.width * this.oceanSwell * 0.012 * t;
        const x = Math.round(baseX + openingOffset * (1 - t * 0.25) + vent.direction * this.width * 0.07 * t + sideDrift + swellDrift);
        const y = Math.round(baseY - plumeHeight * t + Math.sin(frame * 0.026 + speck) * 1.4);
        const alpha = this.clamp((0.22 + activity * 0.16 + eventBoost * 0.38) * (1 - t * 0.68) * visualScale, 0.04, 0.78);
        const size = eventBoost > 0.18 && speck % 2 === 0 ? 2 : 1;

        this.ctx.globalAlpha = alpha;
        this.ctx.fillStyle = speck % 4 === 0 ? "#d8ff8f" : speck % 3 === 0 ? "#9dff5f" : "#65ef76";
        this.ctx.fillRect(x, y, size, size);
      }
    }

    this.ctx.restore();
  }

  private drawVentGlow(vent: VentGeometry, frame: number, activity: number, sourcePulse = 1): void {
    const x = vent.x * this.width;
    const y = this.ventBaseY(vent);
    const pulse = (0.82 + Math.sin(frame * 0.025 + vent.x * 12) * 0.18) * (0.82 + sourcePulse * 0.32);
    const radius = this.width * (0.08 + vent.jet * 0.014) * activity * (0.92 + sourcePulse * 0.16);
    const warm = this.ctx.createRadialGradient(x, y, 0, x, y, radius);
    warm.addColorStop(0, `rgba(255, 154, 79, ${this.clamp(0.16 * activity * pulse, 0, 0.46)})`);
    warm.addColorStop(0.32, `rgba(136, 255, 157, ${this.clamp(0.1 * activity * pulse, 0, 0.28)})`);
    warm.addColorStop(0.58, `rgba(97, 244, 206, ${0.08 * activity})`);
    warm.addColorStop(1, "rgba(97, 244, 206, 0)");
    this.ctx.fillStyle = warm;
    this.ctx.beginPath();
    this.ctx.arc(x, y, radius, 0, Math.PI * 2);
    this.ctx.fill();
  }

  private drawMineralBase(vent: VentGeometry, frame: number): void {
    const x = vent.x * this.width;
    const y = this.ventBaseY(vent) + 6;
    this.ctx.save();
    for (let i = 0; i < 7; i += 1) {
      const offset = (i - 3) * vent.width * this.width * 0.68;
      const w = vent.width * this.width * (1.1 + (i % 3) * 0.25);
      const h = this.height * (0.022 + (i % 4) * 0.006);
      this.ctx.globalAlpha = 0.62;
      this.ctx.fillStyle = i % 3 === 0 ? "#2d3c3d" : "#20292c";
      this.ctx.beginPath();
      this.ctx.ellipse(x + offset, y + Math.sin(frame * 0.003 + i) * 1.2, w, h, (i % 5) * 0.22, 0, Math.PI * 2);
      this.ctx.fill();
    }
    this.ctx.restore();
  }

  private drawChimney(vent: VentGeometry, frame: number): void {
    const baseX = vent.x * this.width;
    const baseY = this.ventBaseY(vent);
    const height = vent.height * this.height;
    const half = vent.width * this.width;
    const topY = this.ventMouthY(vent);
    const topX = this.ventMouthX(vent);
    const chimney = this.ctx.createLinearGradient(baseX - half, topY, baseX + half, baseY);
    chimney.addColorStop(0, "#4a5a5c");
    chimney.addColorStop(0.44, "#2b3639");
    chimney.addColorStop(1, "#12191c");
    this.ctx.fillStyle = chimney;
    this.ctx.beginPath();
    this.ctx.moveTo(baseX - half * 0.95, baseY + 8);
    this.ctx.lineTo(baseX - half * 0.72, baseY - height * 0.22);
    this.ctx.lineTo(baseX - half * 0.9, baseY - height * 0.42);
    this.ctx.lineTo(baseX - half * 0.56, baseY - height * 0.6);
    this.ctx.lineTo(topX - half * 0.46, topY + 10);
    this.ctx.quadraticCurveTo(topX - half * 0.24, topY - 5 - Math.sin(frame * 0.01) * 2, topX + half * 0.48, topY + 3);
    this.ctx.lineTo(baseX + half * 0.5, baseY - height * 0.36);
    this.ctx.lineTo(baseX + half * 0.82, baseY - height * 0.2);
    this.ctx.lineTo(baseX + half * 0.95, baseY + 8);
    this.ctx.closePath();
    this.ctx.fill();

    this.ctx.save();
    for (let i = 0; i < 9; i += 1) {
      const t = i / 8;
      const side = i % 2 === 0 ? -1 : 1;
      const px = baseX + side * half * (0.48 + (i % 3) * 0.14) + vent.lean * this.width * t * 0.55;
      const py = baseY - height * (0.12 + t * 0.74);
      this.ctx.globalAlpha = 0.34;
      this.ctx.fillStyle = i % 3 === 0 ? "#3c4b4d" : "#202a2e";
      this.ctx.beginPath();
      this.ctx.ellipse(px, py, half * (0.18 + (i % 4) * 0.04), half * (0.12 + (i % 3) * 0.035), i * 0.38, 0, Math.PI * 2);
      this.ctx.fill();
    }
    this.ctx.restore();

    this.ctx.save();
    this.ctx.globalAlpha = 0.62;
    this.ctx.strokeStyle = "rgba(165, 200, 198, 0.38)";
    this.ctx.lineWidth = 1;
    for (let i = 0; i < 5; i += 1) {
      const side = i % 2 === 0 ? -1 : 1;
      this.ctx.beginPath();
      this.ctx.moveTo(topX + side * half * (0.25 + i * 0.08), topY + height * (0.08 + i * 0.09));
      this.ctx.lineTo(baseX + side * half * (0.55 + i * 0.12), baseY - height * (0.18 + i * 0.06));
      this.ctx.stroke();
    }
    this.ctx.restore();
  }

  private drawVentOpenings(vent: VentGeometry, frame: number, activity: number): void {
    const baseX = vent.x * this.width;
    const baseY = this.ventBaseY(vent);
    const height = vent.height * this.height;
    const half = vent.width * this.width;
    const topY = this.ventMouthY(vent);
    const topX = this.ventMouthX(vent);

    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    for (let i = 0; i < vent.openings; i += 1) {
      const px = topX + (i - (vent.openings - 1) / 2) * half * 0.42;
      const py = topY + 2 + Math.sin(frame * 0.02 + i) * 1.5;
      const glow = this.ctx.createRadialGradient(px, py, 0, px, py, half * 0.72);
      glow.addColorStop(0, `rgba(127, 255, 220, ${0.36 * activity})`);
      glow.addColorStop(0.5, `rgba(255, 166, 78, ${0.1 * activity})`);
      glow.addColorStop(1, "rgba(127, 255, 220, 0)");
      this.ctx.fillStyle = glow;
      this.ctx.beginPath();
      this.ctx.arc(px, py, half * 0.72, 0, Math.PI * 2);
      this.ctx.fill();

      this.ctx.globalCompositeOperation = "source-over";
      this.ctx.globalAlpha = 0.75;
      this.ctx.fillStyle = "#071114";
      this.ctx.beginPath();
      this.ctx.ellipse(px, py, Math.max(2, half * 0.16), Math.max(1.2, half * 0.09), 0, 0, Math.PI * 2);
      this.ctx.fill();
      this.ctx.globalCompositeOperation = "screen";
      this.ctx.globalAlpha = 1;
    }
    this.ctx.restore();
  }

  private drawVentCracks(vent: VentGeometry, frame: number, activity: number): void {
    const x = vent.x * this.width;
    const y = this.ventBaseY(vent) + 4;
    const pulse = 0.65 + Math.sin(frame * 0.03 + vent.x * 19) * 0.25;
    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    this.ctx.strokeStyle = `rgba(255, 151, 76, ${0.2 * activity * pulse})`;
    this.ctx.lineWidth = 1.25;
    for (let i = 0; i < 5; i += 1) {
      const dir = i - 2;
      this.ctx.beginPath();
      this.ctx.moveTo(x, y);
      this.ctx.quadraticCurveTo(x + dir * this.width * 0.014, y + 7 + i * 2, x + dir * this.width * (0.028 + i * 0.004), y + 16 + i * 5);
      this.ctx.stroke();
    }
    this.ctx.restore();
  }

  private drawFoodDeposits(frame: number): void {
    if (!this.showChemicalParticles) return;

    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    this.ctx.imageSmoothingEnabled = false;
    const cellWidth = this.width / this.depositCellCount;

    for (let index = 0; index < this.depositCells.length; index += 1) {
      const amount = this.depositCells[index].amount;
      if (amount <= 0.01) continue;

      const x = (index + 0.5) * cellWidth;
      const y = this.substrateSurfaceY(x) + 2;
      const intensity = this.clamp(amount / 18, 0.08, 1);
      const specks = Math.min(9, Math.max(1, Math.ceil(amount / 3.5)));

      this.ctx.globalAlpha = 0.05 * intensity;
      this.ctx.fillStyle = "#9dff5f";
      this.ctx.fillRect(x - cellWidth * 0.62, y - 3, cellWidth * 1.24, 7 + intensity * 6);

      for (let speck = 0; speck < specks; speck += 1) {
        const noiseA = this.seededNoise(index * 19 + speck * 7);
        const noiseB = this.seededNoise(index * 31 + speck * 13 + 5);
        const px = Math.round(x + (noiseA - 0.5) * cellWidth * 1.35);
        const py = Math.round(y + noiseB * (5 + intensity * 7) + Math.sin(frame * 0.012 + index) * 0.4);
        const size = amount > 12 && speck % 3 === 0 ? 2 : 1;
        this.ctx.globalAlpha = 0.14 + intensity * 0.34;
        this.ctx.fillStyle = speck % 4 === 0 ? "#d8ff8f" : speck % 3 === 0 ? "#a4ff55" : "#68ef70";
        this.ctx.fillRect(px, py, size, size);
      }
    }

    this.ctx.restore();
  }

  private drawSnapshotFoodDeposits(deposits: SnapshotDepositCell[], frame: number): void {
    if (!this.showChemicalParticles) return;

    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    this.ctx.imageSmoothingEnabled = false;
    const cellWidth = this.width / Math.max(1, deposits.length);

    for (let index = 0; index < deposits.length; index += 1) {
      const amount = deposits[index].amount;
      if (amount <= 0.01) continue;

      const x = (index + 0.5) * cellWidth;
      const y = this.substrateSurfaceY(x) + 2;
      const intensity = this.clamp(amount / 18, 0.08, 1);
      const specks = Math.min(9, Math.max(1, Math.ceil(amount / 3.5)));

      this.ctx.globalAlpha = 0.05 * intensity;
      this.ctx.fillStyle = "#9dff5f";
      this.ctx.fillRect(x - cellWidth * 0.62, y - 3, cellWidth * 1.24, 7 + intensity * 6);

      for (let speck = 0; speck < specks; speck += 1) {
        const noiseA = this.seededNoise(index * 19 + speck * 7);
        const noiseB = this.seededNoise(index * 31 + speck * 13 + 5);
        const px = Math.round(x + (noiseA - 0.5) * cellWidth * 1.35);
        const py = Math.round(y + noiseB * (5 + intensity * 7) + Math.sin(frame * 0.012 + index) * 0.4);
        const size = amount > 12 && speck % 3 === 0 ? 2 : 1;
        this.ctx.globalAlpha = 0.14 + intensity * 0.34;
        this.ctx.fillStyle = speck % 4 === 0 ? "#d8ff8f" : speck % 3 === 0 ? "#a4ff55" : "#68ef70";
        this.ctx.fillRect(px, py, size, size);
      }
    }

    this.ctx.restore();
  }

  private drawChemicalParticles(frame: number): void {
    if (!this.showChemicalParticles) return;

    this.ctx.save();
    this.ctx.imageSmoothingEnabled = false;
    const stride = this.foodParticleRenderStride(this.chemicalParticles.length);
    for (let index = 0; index < this.chemicalParticles.length; index += stride) {
      const particle = this.chemicalParticles[index];
      this.ensureFoodParticleProperties(particle);
      const weight = this.foodWeightFactor(particle);
      const isDense = particle.kind === "dense";
      const freshness = 0.35 + particle.buoyancy * 0.65;
      const settledFactor = particle.settled ? (isDense ? 0.62 : 0.42) : 1;
      const pulse = isDense ? 1 : 0.9 + Math.sin(frame * 0.08 + particle.id * 0.41) * 0.1;
      const alpha = this.clamp(particle.energy * (isDense ? 0.42 + freshness * 0.36 : 0.18 + freshness * 0.56) * settledFactor * pulse * (1 - weight * (isDense ? 0.08 : 0.16)), 0.045, isDense ? 0.9 : 0.78);
      const pixelSize = Math.max(1, Math.round(particle.size * (particle.settled ? (isDense ? 0.92 : 0.74) : 1 + weight * (isDense ? 0.06 : 0.12)) * (0.85 + freshness * (isDense ? 0.1 : 0.18))));
      const x = Math.round(particle.x - pixelSize * 0.5);
      const y = Math.round(particle.y - pixelSize * 0.5);
      const variant = particle.id % 5;
      const freshColor =
        isDense
          ? variant === 0
            ? [87, 208, 75]
            : variant === 1
              ? [76, 190, 84]
              : variant === 2
                ? [104, 220, 68]
                : variant === 3
                  ? [65, 174, 91]
                  : [96, 200, 61]
          : variant === 0
            ? [209, 255, 118]
            : variant === 1
              ? [152, 255, 94]
              : variant === 2
                ? [86, 232, 112]
                : variant === 3
                  ? [184, 255, 77]
                  : [112, 244, 64];
      const matureColor = isDense ? (variant % 2 === 0 ? [54, 155, 72] : [69, 172, 62]) : variant % 2 === 0 ? [78, 205, 86] : [105, 224, 72];
      const color = [
        Math.round(freshColor[0] * (1 - weight) + matureColor[0] * weight),
        Math.round(freshColor[1] * (1 - weight) + matureColor[1] * weight),
        Math.round(freshColor[2] * (1 - weight) + matureColor[2] * weight)
      ];

      if (!isDense && !particle.settled && particle.energy > 0.72 && weight < 0.72) {
        this.ctx.globalCompositeOperation = "screen";
        this.ctx.globalAlpha = alpha * (0.22 - weight * 0.12);
        this.ctx.fillStyle = `rgb(${color[0]}, ${color[1]}, ${color[2]})`;
        this.ctx.fillRect(x - 1, y - 1, pixelSize + 2, pixelSize + 2);
      }

      this.ctx.globalCompositeOperation = "source-over";
      this.ctx.globalAlpha = alpha;
      this.ctx.fillStyle = `rgb(${color[0]}, ${color[1]}, ${color[2]})`;
      this.ctx.fillRect(x, y, pixelSize, pixelSize);

      if (!isDense && !particle.settled && particle.buoyancy > 0.72 && weight < 0.45 && pixelSize >= 2) {
        this.ctx.globalAlpha = alpha * 0.55;
        this.ctx.fillStyle = "#f0ffd4";
        this.ctx.fillRect(x, y, 1, 1);
      } else if (isDense && pixelSize >= 2) {
        this.ctx.globalAlpha = alpha * 0.45;
        this.ctx.fillStyle = "#d1ff8d";
        this.ctx.fillRect(x, y, 1, 1);
      }
    }
    this.ctx.restore();
  }

  private drawFoodClouds(frame: number, visualScale = 1): void {
    if (this.snapshotFoodClouds.length === 0) return;

    const speckleCap = Math.max(0, Math.floor(this.snapshotSettings?.foodCloudVisualSpeckles ?? 12));
    this.ctx.save();

    for (const cloud of this.snapshotFoodClouds) {
      const radius = Math.max(5, cloud.radius);
      const density = this.clamp(cloud.density, 0, 2.4);
      const massGlow = this.clamp(Math.log1p(cloud.energy) / 5.8, 0, 1.25);
      const alpha = visualScale * (
        cloud.kind === "sedimentCloud"
          ? this.clamp(0.055 + density * 0.075 + massGlow * 0.035, 0.055, 0.26)
          : cloud.kind === "mixedCloud"
            ? this.clamp(0.065 + density * 0.082 + massGlow * 0.045, 0.06, 0.3)
            : this.clamp(0.075 + density * 0.095 + massGlow * 0.055, 0.07, 0.34));
      const inner =
        cloud.kind === "sedimentCloud"
          ? `rgba(113, 229, 81, ${alpha})`
          : cloud.kind === "mixedCloud"
            ? `rgba(132, 255, 111, ${alpha})`
            : `rgba(171, 255, 120, ${alpha})`;
      const mid =
        cloud.kind === "sedimentCloud"
          ? `rgba(78, 190, 90, ${alpha * 0.46})`
          : cloud.kind === "mixedCloud"
            ? `rgba(94, 225, 112, ${alpha * 0.5})`
            : `rgba(116, 255, 152, ${alpha * 0.55})`;
      const outer =
        cloud.kind === "sedimentCloud"
          ? "rgba(63, 158, 88, 0)"
          : cloud.kind === "mixedCloud"
            ? "rgba(88, 222, 116, 0)"
            : "rgba(112, 255, 170, 0)";
      this.ctx.globalCompositeOperation = "screen";
      const halo = this.ctx.createRadialGradient(cloud.x, cloud.y, radius * 0.18, cloud.x, cloud.y, radius * 1.45);
      halo.addColorStop(0, `rgba(119, 255, 143, ${alpha * 0.24})`);
      halo.addColorStop(1, "rgba(119, 255, 143, 0)");
      this.ctx.fillStyle = halo;
      this.ctx.beginPath();
      this.ctx.ellipse(cloud.x, cloud.y, radius * 1.45, radius * (cloud.kind === "sedimentCloud" ? 0.9 : 1.25), 0.08, 0, Math.PI * 2);
      this.ctx.fill();

      const gradient = this.ctx.createRadialGradient(cloud.x, cloud.y, radius * 0.08, cloud.x, cloud.y, radius);
      gradient.addColorStop(0, inner);
      gradient.addColorStop(0.52, mid);
      gradient.addColorStop(1, outer);
      this.ctx.fillStyle = gradient;
      this.ctx.beginPath();
      this.ctx.ellipse(cloud.x, cloud.y, radius * (cloud.kind === "plumeCloud" ? 1.06 : 1), radius * (cloud.kind === "sedimentCloud" ? 0.62 : 0.88), 0.08, 0, Math.PI * 2);
      this.ctx.fill();

      this.ctx.globalAlpha = this.clamp(alpha * 0.8, 0.06, 0.22);
      this.ctx.strokeStyle = cloud.kind === "sedimentCloud" ? "#8cff6c" : "#caff8a";
      this.ctx.lineWidth = 1;
      this.ctx.beginPath();
      this.ctx.ellipse(cloud.x, cloud.y, radius * 0.78, radius * (cloud.kind === "sedimentCloud" ? 0.46 : 0.62), 0.08, 0.25, Math.PI * 1.42);
      this.ctx.stroke();

      const specks = Math.min(speckleCap, Math.max(4, Math.round(Math.sqrt(cloud.energy) * 0.78)));
      this.ctx.globalCompositeOperation = "source-over";
      this.ctx.imageSmoothingEnabled = false;
      for (let index = 0; index < specks; index += 1) {
        const noiseA = this.seededNoise(cloud.id * 43 + index * 11);
        const noiseB = this.seededNoise(cloud.id * 67 + index * 17 + 3);
        const angle = noiseA * Math.PI * 2 + frame * 0.0015;
        const distance = Math.sqrt(noiseB) * radius * 0.82;
        const x = Math.round(cloud.x + Math.cos(angle) * distance);
        const y = Math.round(cloud.y + Math.sin(angle) * distance * (cloud.kind === "sedimentCloud" ? 0.52 : 0.82));
        this.ctx.globalAlpha = this.clamp(alpha * 2.9, 0.12, 0.62);
        this.ctx.fillStyle = cloud.kind === "sedimentCloud" ? "#73e35f" : index % 3 === 0 ? "#d1ff79" : "#7cff80";
        this.ctx.fillRect(x, y, index % 4 === 0 ? 2 : 1, 1);
      }
      this.ctx.globalCompositeOperation = "screen";
    }

    this.ctx.restore();
  }

  private foodParticleRenderStride(totalParticles: number): number {
    const budget = Math.max(0, Math.floor(this.snapshotSettings?.visibleFoodParticleBudget ?? 5000));
    if (budget <= 0 || totalParticles <= budget) return 1;
    return Math.max(1, Math.ceil(totalParticles / budget));
  }

  private visibleFoodParticleCount(totalParticles: number): number {
    const stride = this.foodParticleRenderStride(totalParticles);
    return stride <= 1 ? totalParticles : Math.ceil(totalParticles / stride);
  }

  private drawSnapshotChemicalParticles(particles: SnapshotChemicalParticle[], frame: number): void {
    if (!this.showChemicalParticles) return;

    this.ctx.save();
    this.ctx.imageSmoothingEnabled = false;
    for (const particle of particles) {
      const weight = this.foodWeightFactor(particle);
      const isDense = particle.kind === "dense";
      const freshness = 0.35 + particle.buoyancy * 0.65;
      const settledFactor = particle.settled ? (isDense ? 0.62 : 0.42) : 1;
      const pulse = isDense ? 1 : 0.9 + Math.sin(frame * 0.08 + particle.id * 0.41) * 0.1;
      const alpha = this.clamp(
        particle.energy * (isDense ? 0.42 + freshness * 0.36 : 0.18 + freshness * 0.56) * settledFactor * pulse * (1 - weight * (isDense ? 0.08 : 0.16)),
        0.045,
        isDense ? 0.9 : 0.78
      );
      const pixelSize = Math.max(
        1,
        Math.round(particle.size * (particle.settled ? (isDense ? 0.92 : 0.74) : 1 + weight * (isDense ? 0.06 : 0.12)) * (0.85 + freshness * (isDense ? 0.1 : 0.18)))
      );
      const x = Math.round(particle.x - pixelSize * 0.5);
      const y = Math.round(particle.y - pixelSize * 0.5);
      const variant = particle.id % 5;
      const freshColor =
        isDense
          ? variant === 0
            ? [87, 208, 75]
            : variant === 1
              ? [76, 190, 84]
              : variant === 2
                ? [104, 220, 68]
                : variant === 3
                  ? [65, 174, 91]
                  : [96, 200, 61]
          : variant === 0
            ? [209, 255, 118]
            : variant === 1
              ? [152, 255, 94]
              : variant === 2
                ? [86, 232, 112]
                : variant === 3
                  ? [184, 255, 77]
                  : [112, 244, 64];
      const matureColor = isDense ? (variant % 2 === 0 ? [54, 155, 72] : [69, 172, 62]) : variant % 2 === 0 ? [78, 205, 86] : [105, 224, 72];
      const color = [
        Math.round(freshColor[0] * (1 - weight) + matureColor[0] * weight),
        Math.round(freshColor[1] * (1 - weight) + matureColor[1] * weight),
        Math.round(freshColor[2] * (1 - weight) + matureColor[2] * weight)
      ];

      if (!isDense && !particle.settled && particle.energy > 0.72 && weight < 0.72) {
        this.ctx.globalCompositeOperation = "screen";
        this.ctx.globalAlpha = alpha * (0.22 - weight * 0.12);
        this.ctx.fillStyle = `rgb(${color[0]}, ${color[1]}, ${color[2]})`;
        this.ctx.fillRect(x - 1, y - 1, pixelSize + 2, pixelSize + 2);
      }

      this.ctx.globalCompositeOperation = "source-over";
      this.ctx.globalAlpha = alpha;
      this.ctx.fillStyle = `rgb(${color[0]}, ${color[1]}, ${color[2]})`;
      this.ctx.fillRect(x, y, pixelSize, pixelSize);

      if (!isDense && !particle.settled && particle.buoyancy > 0.72 && weight < 0.45 && pixelSize >= 2) {
        this.ctx.globalAlpha = alpha * 0.55;
        this.ctx.fillStyle = "#f0ffd4";
        this.ctx.fillRect(x, y, 1, 1);
      } else if (isDense && pixelSize >= 2) {
        this.ctx.globalAlpha = alpha * 0.45;
        this.ctx.fillStyle = "#d1ff8d";
        this.ctx.fillRect(x, y, 1, 1);
      }
    }
    this.ctx.restore();
  }

  private drawUpgradeParticles(frame: number): void {
    if (this.upgradeParticles.length === 0) return;

    this.ctx.save();
    for (const upgrade of this.upgradeParticles) {
      const pulse = 0.86 + Math.sin(frame * 0.055 + upgrade.id * 0.9) * 0.14;
      const radius = upgrade.radius * pulse;

      this.ctx.save();
      this.ctx.globalCompositeOperation = "screen";
      const halo = this.ctx.createRadialGradient(upgrade.x, upgrade.y, radius * 0.3, upgrade.x, upgrade.y, radius * 2.7);
      halo.addColorStop(0, "rgba(255, 181, 92, 0.22)");
      halo.addColorStop(0.45, "rgba(160, 105, 255, 0.08)");
      halo.addColorStop(1, "rgba(255, 181, 92, 0)");
      this.ctx.fillStyle = halo;
      this.ctx.beginPath();
      this.ctx.arc(upgrade.x, upgrade.y, radius * 2.7, 0, Math.PI * 2);
      this.ctx.fill();
      this.ctx.restore();

      this.ctx.save();
      this.ctx.translate(upgrade.x, upgrade.y);
      this.ctx.rotate(Math.PI * 0.25 + Math.sin(frame * 0.025 + upgrade.id) * 0.12);
      this.ctx.fillStyle = "rgba(255, 181, 92, 0.58)";
      this.ctx.strokeStyle = "rgba(255, 240, 178, 0.9)";
      this.ctx.lineWidth = 1.2;
      this.ctx.beginPath();
      this.ctx.moveTo(0, -radius);
      this.ctx.lineTo(radius * 0.72, 0);
      this.ctx.lineTo(0, radius);
      this.ctx.lineTo(-radius * 0.72, 0);
      this.ctx.closePath();
      this.ctx.fill();
      this.ctx.stroke();

      this.ctx.strokeStyle = "rgba(168, 122, 255, 0.72)";
      this.ctx.lineWidth = 0.9;
      this.ctx.strokeRect(-radius * 0.42, -radius * 0.42, radius * 0.84, radius * 0.84);
      this.ctx.restore();
    }
    this.ctx.restore();
  }

  private drawSnapshotUpgradeParticles(upgrades: SnapshotUpgradeParticle[], frame: number): void {
    if (upgrades.length === 0) return;

    this.ctx.save();
    for (const upgrade of upgrades) {
      const pulse = 0.86 + Math.sin(frame * 0.055 + upgrade.id * 0.9) * 0.14;
      const radius = upgrade.radius * pulse;

      this.ctx.save();
      this.ctx.globalCompositeOperation = "screen";
      const halo = this.ctx.createRadialGradient(upgrade.x, upgrade.y, radius * 0.3, upgrade.x, upgrade.y, radius * 2.7);
      halo.addColorStop(0, "rgba(255, 181, 92, 0.22)");
      halo.addColorStop(0.45, "rgba(160, 105, 255, 0.08)");
      halo.addColorStop(1, "rgba(255, 181, 92, 0)");
      this.ctx.fillStyle = halo;
      this.ctx.beginPath();
      this.ctx.arc(upgrade.x, upgrade.y, radius * 2.7, 0, Math.PI * 2);
      this.ctx.fill();
      this.ctx.restore();

      this.ctx.save();
      this.ctx.translate(upgrade.x, upgrade.y);
      this.ctx.rotate(Math.PI * 0.25 + Math.sin(frame * 0.025 + upgrade.id) * 0.12);
      this.ctx.fillStyle = "rgba(255, 181, 92, 0.58)";
      this.ctx.strokeStyle = "rgba(255, 240, 178, 0.9)";
      this.ctx.lineWidth = 1.2;
      this.ctx.beginPath();
      this.ctx.moveTo(0, -radius);
      this.ctx.lineTo(radius * 0.72, 0);
      this.ctx.lineTo(0, radius);
      this.ctx.lineTo(-radius * 0.72, 0);
      this.ctx.closePath();
      this.ctx.fill();
      this.ctx.stroke();
      this.ctx.restore();
    }
    this.ctx.restore();
  }

  private drawProtocells(frame: number): void {
    if (this.simpleEntityRenderMode) {
      this.drawSimplifiedProtocells(frame);
      return;
    }

    if (this.protocells.length > this.simpleProtocellRenderLimit) {
      this.drawDenseProtocellField(frame);
      return;
    }

    this.ctx.save();
    const detailed = this.protocells.length <= this.detailedProtocellRenderLimit;
    for (const protocell of this.protocells) {
      this.ensureProtocellShape(protocell);
      if (!detailed) {
        this.drawSimpleProtocell(protocell, frame);
        continue;
      }

      const pulse = Math.sin(frame * 0.035 + protocell.id * 0.9) * 0.45;
      const radius = protocell.size + pulse * 0.18;
      const growth = this.protocellGrowthForDraw(protocell);
      const energyFactor = this.protocellEnergyFactor(protocell);
      const roughness = protocell.morphology.roughness;
      const movement = protocell.features.movement;
      const hasMovement = Boolean(movement);
      const hasRhythm = Boolean(movement?.rhythmicBeating?.enabled);
      const hasCarnivore = Boolean(protocell.features.carnivorous);
      const hasParasite = (protocell.parasiteLevel ?? 0) > 0;
      const bodyColor = this.protocellBodyColor(protocell);
      const movementColor = hasRhythm ? RHYTHMIC_MOVEMENT_COLOR : MOVEMENT_COLOR;
      const intervalFactor = movement ? this.clamp(1 - (movement.interval - 30) / 570, 0, 1) : 0;
      const impulseFlash = movement?.impulseFlash ?? 0;
      const twitchPulse = movement ? 0.5 + Math.sin(frame * (0.04 + intervalFactor * 0.08) + protocell.id * 1.3) * 0.5 : 0;
      const haloRadius = radius * (1.75 + roughness * 0.28);

      this.ctx.save();
      this.ctx.globalCompositeOperation = "screen";
      const halo = this.ctx.createRadialGradient(protocell.x, protocell.y, radius * 0.2, protocell.x, protocell.y, haloRadius);
      if (hasMovement || hasCarnivore || hasParasite) {
        halo.addColorStop(0, this.rgba(bodyColor, (0.13 + growth * 0.06 + twitchPulse * 0.05) * energyFactor));
        halo.addColorStop(0.52, hasCarnivore ? "rgba(255, 70, 130, 0.06)" : hasParasite ? "rgba(102, 255, 145, 0.055)" : "rgba(168, 113, 255, 0.05)");
        halo.addColorStop(1, this.rgba(bodyColor, 0));
      } else {
        halo.addColorStop(0, `rgba(129, 255, 230, ${(0.11 + growth * 0.08) * energyFactor})`);
        halo.addColorStop(1, "rgba(129, 255, 230, 0)");
      }
      this.ctx.fillStyle = halo;
      this.ctx.beginPath();
      this.ctx.arc(protocell.x, protocell.y, haloRadius, 0, Math.PI * 2);
      this.ctx.fill();

      if (hasMovement && impulseFlash > 0.02) {
        this.ctx.strokeStyle = this.rgba(movementColor, impulseFlash * 0.34);
        this.ctx.lineWidth = 1.1;
        this.ctx.beginPath();
        this.ctx.arc(protocell.x, protocell.y, radius * (1.28 + (1 - impulseFlash) * 1.15), 0, Math.PI * 2);
        this.ctx.stroke();
      }
      this.ctx.restore();

      const membrane = this.ctx.createRadialGradient(
        protocell.x - radius * 0.24,
        protocell.y - radius * 0.28,
        radius * 0.12,
        protocell.x,
        protocell.y,
        radius
      );
      membrane.addColorStop(0, "rgba(230, 255, 250, 0.52)");
      membrane.addColorStop(
        0.42,
        hasMovement || hasCarnivore || hasParasite
          ? this.rgba(bodyColor, (0.2 + growth * 0.08 + roughness * 0.04) * energyFactor)
          : `rgba(105, 221, 210, ${(0.22 + growth * 0.1 + roughness * 0.04) * energyFactor})`
      );
      membrane.addColorStop(1, hasMovement ? "rgba(95, 62, 111, 0.2)" : this.rgba(bodyColor, 0.18));
      this.ctx.fillStyle = membrane;
      this.traceProtocellMembrane(protocell, radius);
      this.ctx.fill();

      if (hasMovement || hasCarnivore || hasParasite) {
        this.ctx.strokeStyle = this.rgba(bodyColor, (0.66 + twitchPulse * 0.16) * energyFactor);
      } else {
        this.ctx.strokeStyle = `rgba(219, 255, 250, ${(0.58 + growth * 0.18) * energyFactor})`;
      }
      this.ctx.lineWidth = 1.15;
      this.traceProtocellMembrane(protocell, radius);
      this.ctx.stroke();

      this.drawPreyMarker(protocell, radius, frame, 1);
      this.drawCellWallRing(protocell, radius, frame, 1);
      this.drawPredatorMarker(protocell, radius, frame, 1.15, true);
      this.drawLyticBreachMarker(protocell, radius, frame, 1);
      this.drawParasitismMarker(protocell, radius, frame, 1.08, true);

      if (hasMovement) {
        this.ctx.strokeStyle = this.rgba(movementColor, hasRhythm ? 0.62 : 0.48);
        this.ctx.lineWidth = 0.85;
        this.traceProtocellMembrane(protocell, radius * (1.12 + twitchPulse * 0.05));
        this.ctx.stroke();
      }

      this.ctx.strokeStyle = hasMovement || hasCarnivore || hasParasite ? this.rgba(bodyColor, 0.42) : "rgba(82, 221, 207, 0.34)";
      this.ctx.lineWidth = 0.8;
      this.ctx.beginPath();
      this.ctx.arc(protocell.x, protocell.y, radius * 0.68, Math.PI * 0.1, Math.PI * 1.35);
      this.ctx.stroke();

      this.ctx.fillStyle = "rgba(8, 39, 49, 0.38)";
      this.ctx.beginPath();
      this.ctx.arc(protocell.x + radius * 0.18, protocell.y + radius * 0.12, Math.max(0.9, radius * 0.18), 0, Math.PI * 2);
      this.ctx.fill();

      this.drawFlagella(protocell, radius, frame, 1);

      const storedMeals = Math.floor(this.protocellFoodCountForDraw(protocell) + 0.001);
      for (let i = 0; i < storedMeals; i += 1) {
        const angle = -Math.PI * 0.55 + i * 0.62;
        this.ctx.fillStyle = "rgba(160, 255, 219, 0.86)";
        this.ctx.beginPath();
        this.ctx.arc(
          protocell.x + Math.cos(angle) * radius * 0.38,
          protocell.y + Math.sin(angle) * radius * 0.36,
          0.8,
          0,
          Math.PI * 2
        );
        this.ctx.fill();
      }
    }
    this.ctx.restore();
  }

  private drawSimplifiedProtocells(frame: number): void {
    if (this.protocells.length === 0) return;

    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    for (const protocell of this.protocells) {
      this.ensureProtocellShape(protocell);
      const color = this.protocellBodyColor(protocell);
      const energyFactor = this.protocellEnergyFactor(protocell);
      const movement = protocell.features.movement;
      const hasMovement = Boolean(movement);
      const hasRhythm = Boolean(movement?.rhythmicBeating?.enabled);
      const hasCarnivore = Boolean(protocell.features.carnivorous);
      const hasParasite = (protocell.parasiteLevel ?? 0) > 0;
      const wallLevel = Math.max(0, Math.floor(protocell.features.cellWall?.level ?? 0));
      const pulse = 0.86 + Math.sin(frame * 0.035 + protocell.id * 0.77) * 0.14;
      const radius = Math.max(5.2, protocell.size * pulse);
      const markerColor = hasCarnivore ? "#ff5f96" : hasParasite ? "#6bff9b" : hasRhythm ? RHYTHMIC_MOVEMENT_COLOR : hasMovement ? MOVEMENT_COLOR : color;

      this.ctx.globalAlpha = this.clamp(0.16 + energyFactor * 0.22, 0.14, 0.34);
      this.ctx.fillStyle = this.rgba(markerColor, 0.9);
      this.ctx.beginPath();
      this.ctx.arc(protocell.x, protocell.y, radius * 2.35, 0, Math.PI * 2);
      this.ctx.fill();

      this.ctx.globalAlpha = this.clamp(0.74 + energyFactor * 0.22, 0.74, 0.96);
      this.ctx.fillStyle = this.rgba(markerColor, hasCarnivore || hasParasite ? 0.96 : 0.84);
      this.ctx.beginPath();
      this.ctx.arc(protocell.x, protocell.y, radius, 0, Math.PI * 2);
      this.ctx.fill();

      this.ctx.globalAlpha = 0.86;
      this.ctx.strokeStyle = wallLevel > 0 ? "rgba(220, 250, 255, 0.92)" : "rgba(235, 255, 250, 0.72)";
      this.ctx.lineWidth = Math.max(1.25, radius * 0.16 + wallLevel * 0.35);
      this.ctx.beginPath();
      this.ctx.arc(protocell.x, protocell.y, radius * (1.1 + wallLevel * 0.05), 0, Math.PI * 2);
      this.ctx.stroke();

      if (hasMovement) {
        const direction = this.protocellForwardAngle(protocell);
        this.ctx.globalAlpha = 0.74;
        this.ctx.strokeStyle = this.rgba(hasRhythm ? RHYTHMIC_MOVEMENT_COLOR : MOVEMENT_COLOR, 0.92);
        this.ctx.lineWidth = Math.max(1.25, radius * 0.16);
        this.ctx.beginPath();
        this.ctx.moveTo(protocell.x, protocell.y);
        this.ctx.lineTo(protocell.x + Math.cos(direction) * radius * 2.3, protocell.y + Math.sin(direction) * radius * 2.3);
        this.ctx.stroke();
      }

      if (hasCarnivore) {
        this.ctx.globalAlpha = 0.92;
        this.ctx.fillStyle = "rgba(255, 238, 247, 0.95)";
        this.ctx.beginPath();
        this.ctx.arc(protocell.x + radius * 0.2, protocell.y - radius * 0.18, Math.max(1.7, radius * 0.2), 0, Math.PI * 2);
        this.ctx.fill();
      }
    }
    this.ctx.restore();
  }

  private drawSnapshotProtocells(protocells: SnapshotProtocell[], frame: number): void {
    if (protocells.length === 0) return;

    this.ctx.save();
    const detailed = protocells.length <= this.detailedProtocellRenderLimit;
    for (const protocell of protocells) {
      const radius = protocell.size + Math.sin(frame * 0.035 + protocell.id * 0.9) * 0.12;
      const energyFactor = this.protocellEnergyFactor(protocell);
      const bodyColor = this.snapshotProtocellBodyColor(protocell);
      const hasMovement = Boolean(protocell.features.movement);
      const hasRhythm = Boolean(protocell.features.movement?.rhythmicBeating?.enabled);
      const hasCarnivore = Boolean(protocell.features.carnivorous);
      const hasParasite = (protocell.parasiteLevel ?? 0) > 0;

      if (!detailed) {
        this.ctx.globalAlpha = this.clamp(0.2 + energyFactor * 0.62, 0.22, 0.88);
        this.ctx.fillStyle = this.rgba(bodyColor, hasCarnivore || hasParasite ? 0.72 : 0.62);
        this.ctx.beginPath();
        this.ctx.arc(protocell.x, protocell.y, Math.max(1.5, radius * 0.82), 0, Math.PI * 2);
        this.ctx.fill();

        if (hasMovement) {
          const direction = this.snapshotMovementDirection(protocell);
          this.ctx.globalAlpha = 0.58;
          this.ctx.strokeStyle = this.rgba(hasRhythm ? RHYTHMIC_MOVEMENT_COLOR : MOVEMENT_COLOR, 0.76);
          this.ctx.lineWidth = 0.8;
          this.ctx.beginPath();
          this.ctx.moveTo(protocell.x, protocell.y);
          this.ctx.lineTo(protocell.x + Math.cos(direction) * radius * 2.2, protocell.y + Math.sin(direction) * radius * 2.2);
          this.ctx.stroke();
        }
        this.drawPreyMarker(protocell, radius, frame, 0.82);
        this.drawCellWallRing(protocell, radius, frame, 0.8);
        this.drawPredatorMarker(protocell, radius, frame, 1.08, false);
        this.drawLyticBreachMarker(protocell, radius, frame, 0.75);
        this.drawParasitismMarker(protocell, radius, frame, 1, false);
        continue;
      }

      this.ctx.save();
      this.ctx.globalCompositeOperation = "screen";
      const halo = this.ctx.createRadialGradient(protocell.x, protocell.y, radius * 0.2, protocell.x, protocell.y, radius * 1.8);
      halo.addColorStop(0, this.rgba(bodyColor, (hasMovement || hasCarnivore || hasParasite ? 0.13 : 0.11) * energyFactor));
      halo.addColorStop(1, this.rgba(bodyColor, 0));
      this.ctx.fillStyle = halo;
      this.ctx.beginPath();
      this.ctx.arc(protocell.x, protocell.y, radius * 1.8, 0, Math.PI * 2);
      this.ctx.fill();
      this.ctx.restore();

      this.ctx.globalCompositeOperation = "source-over";
      this.ctx.globalAlpha = this.clamp(0.24 + energyFactor * 0.42, 0.24, 0.7);
      this.ctx.fillStyle = this.rgba(bodyColor, hasCarnivore || hasParasite ? 0.44 : 0.34);
      this.traceSnapshotProtocellMembrane(protocell, radius);
      this.ctx.fill();

      this.ctx.globalAlpha = this.clamp(0.46 + energyFactor * 0.36, 0.46, 0.86);
      this.ctx.strokeStyle = this.rgba(bodyColor, hasRhythm ? 0.88 : hasMovement ? 0.8 : 0.74);
      this.ctx.lineWidth = 1;
      this.traceSnapshotProtocellMembrane(protocell, radius);
      this.ctx.stroke();

      if (hasMovement) this.drawSnapshotFlagella(protocell, radius, frame);
      this.drawPreyMarker(protocell, radius, frame, 1);
      this.drawCellWallRing(protocell, radius, frame, 1);
      this.drawPredatorMarker(protocell, radius, frame, 1.15, true);
      this.drawLyticBreachMarker(protocell, radius, frame, 1);
      this.drawParasitismMarker(protocell, radius, frame, 1.08, true);
    }
    this.ctx.restore();
  }

  private drawCellWallRing(
    protocell: { id: number; x: number; y: number; features: CellFeatures },
    radius: number,
    frame: number,
    strength: number
  ): void {
    const level = Math.max(0, Math.floor(protocell.features.cellWall?.level ?? 0));
    if (level <= 0) return;

    const wallRadius = radius * (1.17 + level * 0.035);
    const alpha = this.clamp((0.32 + level * 0.09) * strength, 0.2, 0.82);
    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    this.ctx.strokeStyle = `rgba(188, 238, 255, ${alpha})`;
    this.ctx.lineWidth = (0.85 + level * 0.34) * strength;
    this.ctx.setLineDash(level >= 3 ? [wallRadius * 0.42, wallRadius * 0.12] : []);
    this.ctx.lineDashOffset = -frame * 0.02 - protocell.id;
    this.ctx.beginPath();
    this.ctx.arc(protocell.x, protocell.y, wallRadius, 0, Math.PI * 2);
    this.ctx.stroke();

    this.ctx.globalAlpha = alpha * 0.22;
    this.ctx.lineWidth = (2.5 + level * 0.7) * strength;
    this.ctx.setLineDash([]);
    this.ctx.beginPath();
    this.ctx.arc(protocell.x, protocell.y, wallRadius, 0, Math.PI * 2);
    this.ctx.stroke();
    this.ctx.restore();
  }

  private getPreyIntensity(protocell: { features: CellFeatures; parasiteLevel?: number; parasiteResistance?: number }): number {
    if (protocell.features.carnivorous || (protocell.parasiteLevel ?? 0) > 0) return 0;
    const wallLevel = Math.max(0, Math.floor(protocell.features.cellWall?.level ?? 0));
    const resistance = Math.max(0, Math.floor(protocell.parasiteResistance ?? 0));
    return this.clamp(0.48 + wallLevel * 0.09 + resistance * 0.06, 0.48, 0.88);
  }

  private drawPreyMarker(
    protocell: Protocell | SnapshotProtocell,
    radius: number,
    frame: number,
    strength: number
  ): void {
    const intensity = this.getPreyIntensity(protocell);
    if (intensity <= 0) return;

    const wallLevel = Math.max(0, Math.floor(protocell.features.cellWall?.level ?? 0));
    const resistance = Math.max(0, Math.floor(protocell.parasiteResistance ?? 0));
    const pulse = 0.72 + Math.sin(frame * 0.035 + protocell.id * 0.61) * 0.28;
    const alpha = this.clamp((0.26 + intensity * 0.32) * strength, 0.22, 0.72);
    const markerRadius = radius * (1.18 + wallLevel * 0.025 + resistance * 0.015);

    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    this.ctx.lineCap = "round";
    this.ctx.lineJoin = "round";

    this.ctx.strokeStyle = `rgba(176, 255, 244, ${alpha})`;
    this.ctx.lineWidth = (0.82 + wallLevel * 0.16 + resistance * 0.1) * strength;
    this.ctx.beginPath();
    this.ctx.arc(protocell.x, protocell.y, markerRadius, Math.PI * 0.12, Math.PI * 0.88);
    this.ctx.stroke();
    this.ctx.beginPath();
    this.ctx.arc(protocell.x, protocell.y, markerRadius, Math.PI * 1.12, Math.PI * 1.88);
    this.ctx.stroke();

    this.ctx.strokeStyle = `rgba(231, 255, 225, ${alpha * 0.74})`;
    this.ctx.lineWidth = (0.58 + wallLevel * 0.08) * strength;
    const notchCount = wallLevel > 0 || resistance > 0 ? 4 : 3;
    for (let index = 0; index < notchCount; index += 1) {
      const angle = -Math.PI * 0.62 + index * (Math.PI * 1.24) / Math.max(1, notchCount - 1);
      const wobble = Math.sin(frame * 0.028 + protocell.id + index) * 0.06;
      const inner = radius * (0.82 + pulse * 0.03);
      const outer = radius * (1.22 + wallLevel * 0.035);
      this.ctx.beginPath();
      this.ctx.moveTo(protocell.x + Math.cos(angle + wobble) * inner, protocell.y + Math.sin(angle + wobble) * inner);
      this.ctx.lineTo(protocell.x + Math.cos(angle + wobble) * outer, protocell.y + Math.sin(angle + wobble) * outer);
      this.ctx.stroke();
    }

    this.ctx.restore();
  }

  private getPredatorIntensity(protocell: { features: CellFeatures; vx?: number; vy?: number }): number {
    const carnivory = protocell.features.carnivorous;
    if (!carnivory) return 0;
    const predatorLevel = Math.max(1, Math.floor(carnivory.level ?? 1));
    const breachLevel = Math.max(0, Math.floor(protocell.features.lyticBreach?.level ?? 0));
    const speed = Math.hypot(protocell.vx ?? 0, protocell.vy ?? 0);
    return this.clamp(0.66 + predatorLevel * 0.12 + breachLevel * 0.08 + speed * 0.18, 0.66, 1);
  }

  private getParasiteIntensity(protocell: { parasiteLevel?: number }): number {
    const level = Math.max(0, Math.floor(protocell.parasiteLevel ?? 0));
    if (level <= 0) return 0;
    return this.clamp(0.62 + level * 0.2, 0.62, 1);
  }

  private drawPredatorMarker(
    protocell: Protocell | SnapshotProtocell,
    radius: number,
    frame: number,
    strength: number,
    drawInteractionCue: boolean
  ): void {
    const intensity = this.getPredatorIntensity(protocell);
    if (intensity <= 0) return;

    const level = Math.max(1, Math.floor(protocell.features.carnivorous?.level ?? 1));
    const breachLevel = Math.max(0, Math.floor(protocell.features.lyticBreach?.level ?? 0));
    const forward = this.protocellForwardAngle(protocell);
    const pulse = 0.72 + Math.sin(frame * 0.06 + protocell.id * 0.41) * 0.28;
    const alpha = this.clamp((0.44 + intensity * 0.46) * strength, 0.34, 0.96);
    const frontRadius = radius * (1.2 + level * 0.045);
    const frontSpan = this.clamp(1 + level * 0.1, 1, 1.38);

    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    this.ctx.lineCap = "round";
    this.ctx.lineJoin = "round";

    const predatorHalo = this.ctx.createRadialGradient(protocell.x, protocell.y, radius * 0.52, protocell.x, protocell.y, radius * (2.2 + level * 0.16));
    predatorHalo.addColorStop(0, `rgba(255, 58, 112, ${alpha * 0.17})`);
    predatorHalo.addColorStop(0.58, `rgba(255, 92, 74, ${alpha * 0.07})`);
    predatorHalo.addColorStop(1, "rgba(255, 58, 112, 0)");
    this.ctx.fillStyle = predatorHalo;
    this.ctx.beginPath();
    this.ctx.arc(protocell.x, protocell.y, radius * (2.2 + level * 0.16), 0, Math.PI * 2);
    this.ctx.fill();

    this.ctx.fillStyle = `rgba(255, 63, 104, ${alpha * 0.2})`;
    this.ctx.beginPath();
    this.ctx.moveTo(
      protocell.x + Math.cos(forward - 0.64) * radius * 0.72,
      protocell.y + Math.sin(forward - 0.64) * radius * 0.72
    );
    this.ctx.lineTo(protocell.x + Math.cos(forward) * radius * (1.72 + level * 0.08), protocell.y + Math.sin(forward) * radius * (1.72 + level * 0.08));
    this.ctx.lineTo(
      protocell.x + Math.cos(forward + 0.64) * radius * 0.72,
      protocell.y + Math.sin(forward + 0.64) * radius * 0.72
    );
    this.ctx.closePath();
    this.ctx.fill();

    this.ctx.strokeStyle = `rgba(255, 56, 112, ${alpha})`;
    this.ctx.lineWidth = (1.45 + level * 0.28) * strength;
    this.ctx.beginPath();
    this.ctx.arc(protocell.x, protocell.y, frontRadius, forward - frontSpan * 0.5, forward + frontSpan * 0.5);
    this.ctx.stroke();

    this.ctx.strokeStyle = `rgba(255, 146, 92, ${alpha * 0.85})`;
    this.ctx.lineWidth = (1.05 + breachLevel * 0.14) * strength;
    this.ctx.beginPath();
    this.ctx.moveTo(
      protocell.x + Math.cos(forward - 0.28) * radius * 0.38,
      protocell.y + Math.sin(forward - 0.28) * radius * 0.38
    );
    this.ctx.lineTo(protocell.x + Math.cos(forward) * radius * (1.42 + level * 0.05), protocell.y + Math.sin(forward) * radius * (1.42 + level * 0.05));
    this.ctx.lineTo(
      protocell.x + Math.cos(forward + 0.28) * radius * 0.38,
      protocell.y + Math.sin(forward + 0.28) * radius * 0.38
    );
    this.ctx.stroke();

    const spikeCount = Math.min(9, 5 + level + Math.ceil(breachLevel * 0.5));
    for (let index = 0; index < spikeCount; index += 1) {
      const slot = spikeCount === 1 ? 0.5 : index / (spikeCount - 1);
      const angle = forward - frontSpan * 0.45 + slot * frontSpan * 0.9;
      const inner = radius * (0.9 + Math.sin(frame * 0.045 + index + protocell.id) * 0.025);
      const outer = radius * (1.48 + level * 0.075 + pulse * 0.08);
      this.ctx.strokeStyle = `rgba(255, 122, 72, ${alpha * (0.82 + slot * 0.14)})`;
      this.ctx.lineWidth = (0.92 + level * 0.12) * strength;
      this.ctx.beginPath();
      this.ctx.moveTo(protocell.x + Math.cos(angle) * inner, protocell.y + Math.sin(angle) * inner);
      this.ctx.lineTo(protocell.x + Math.cos(angle) * outer, protocell.y + Math.sin(angle) * outer);
      this.ctx.stroke();
    }

    this.ctx.strokeStyle = `rgba(255, 36, 104, ${alpha * 0.62})`;
    this.ctx.lineWidth = 0.85 * strength;
    for (const side of [-1, 1]) {
      const baseAngle = forward + side * 1.95;
      this.ctx.beginPath();
      this.ctx.moveTo(protocell.x + Math.cos(baseAngle) * radius * 0.42, protocell.y + Math.sin(baseAngle) * radius * 0.42);
      this.ctx.lineTo(protocell.x + Math.cos(baseAngle + side * 0.22) * radius * 1.15, protocell.y + Math.sin(baseAngle + side * 0.22) * radius * 1.15);
      this.ctx.stroke();
    }

    const target = drawInteractionCue ? this.findPredatorVisualTarget(protocell, radius * (3.6 + level * 0.4)) : null;
    if (target) {
      this.drawPredatorStrikeCue(protocell, target, radius, frame, alpha * 0.72 * strength);
    }

    this.ctx.restore();
  }

  private drawLyticBreachMarker(
    protocell: { id: number; x: number; y: number; features: CellFeatures },
    radius: number,
    frame: number,
    strength: number
  ): void {
    const level = Math.max(0, Math.floor(protocell.features.lyticBreach?.level ?? 0));
    if (level <= 0 || !protocell.features.carnivorous) return;

    const spikeCount = Math.min(8, 3 + level);
    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    this.ctx.strokeStyle = `rgba(255, 114, 84, ${this.clamp((0.38 + level * 0.08) * strength, 0.28, 0.86)})`;
    this.ctx.lineWidth = (0.8 + level * 0.18) * strength;
    for (let index = 0; index < spikeCount; index += 1) {
      const angle = (index / spikeCount) * Math.PI * 2 + frame * 0.018 + protocell.id * 0.31;
      const inner = radius * (1.04 + level * 0.02);
      const outer = radius * (1.32 + level * 0.04);
      this.ctx.beginPath();
      this.ctx.moveTo(protocell.x + Math.cos(angle) * inner, protocell.y + Math.sin(angle) * inner);
      this.ctx.lineTo(protocell.x + Math.cos(angle) * outer, protocell.y + Math.sin(angle) * outer);
      this.ctx.stroke();
    }
    this.ctx.restore();
  }

  private drawParasitismMarker(
    protocell: Protocell | SnapshotProtocell,
    radius: number,
    frame: number,
    strength: number,
    drawInteractionCue = false
  ): void {
    const level = Math.max(0, Math.floor(protocell.parasiteLevel ?? 0));
    const resistance = Math.max(0, Math.floor(protocell.parasiteResistance ?? 0));
    if (level <= 0 && resistance <= 0) return;

    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    if (level > 0) {
      const intensity = this.getParasiteIntensity(protocell);
      const alpha = this.clamp((0.36 + intensity * 0.42) * strength, 0.28, 0.9);
      const host = drawInteractionCue ? this.findParasiteVisualHost(protocell, radius * (2.5 + level * 0.42)) : null;
      if (host) this.drawParasiteDrainTether(protocell, host, radius, frame, alpha);

      this.ctx.lineCap = "round";
      this.ctx.lineJoin = "round";
      const parasiteHalo = this.ctx.createRadialGradient(protocell.x, protocell.y, radius * 0.7, protocell.x, protocell.y, radius * (2.0 + level * 0.18));
      parasiteHalo.addColorStop(0, `rgba(102, 255, 145, ${alpha * 0.14})`);
      parasiteHalo.addColorStop(0.62, `rgba(102, 255, 145, ${alpha * 0.05})`);
      parasiteHalo.addColorStop(1, "rgba(102, 255, 145, 0)");
      this.ctx.fillStyle = parasiteHalo;
      this.ctx.beginPath();
      this.ctx.arc(protocell.x, protocell.y, radius * (2.0 + level * 0.18), 0, Math.PI * 2);
      this.ctx.fill();

      this.ctx.strokeStyle = `rgba(102, 255, 145, ${alpha})`;
      this.ctx.lineWidth = (1.05 + level * 0.24) * strength;

      const tendrilCount = Math.min(8, 4 + level);
      for (let index = 0; index < tendrilCount; index += 1) {
        const angle =
          (index / tendrilCount) * Math.PI * 2 +
          Math.sin(frame * 0.014 + protocell.id * 0.7 + index * 1.3) * 0.18;
        const inner = radius * 0.72;
        const outer = radius * (1.24 + level * 0.15);
        const hookAngle = angle + (index % 2 === 0 ? 0.62 : -0.62);
        const hookSize = radius * (0.28 + level * 0.035);
        const endX = protocell.x + Math.cos(angle) * outer;
        const endY = protocell.y + Math.sin(angle) * outer;
        this.ctx.beginPath();
        this.ctx.moveTo(protocell.x + Math.cos(angle) * inner, protocell.y + Math.sin(angle) * inner);
        this.ctx.quadraticCurveTo(
          protocell.x + Math.cos(angle + 0.28) * radius * (0.98 + level * 0.02),
          protocell.y + Math.sin(angle + 0.28) * radius * (0.98 + level * 0.02),
          endX,
          endY
        );
        this.ctx.quadraticCurveTo(
          endX + Math.cos(hookAngle) * hookSize * 0.55,
          endY + Math.sin(hookAngle) * hookSize * 0.55,
          endX + Math.cos(hookAngle) * hookSize,
          endY + Math.sin(hookAngle) * hookSize
        );
        this.ctx.stroke();
      }

      this.ctx.strokeStyle = `rgba(151, 255, 180, ${alpha * 0.66})`;
      this.ctx.lineWidth = (0.72 + level * 0.16) * strength;
      this.ctx.setLineDash([radius * 0.26, radius * 0.14]);
      this.ctx.lineDashOffset = frame * 0.035 + protocell.id;
      this.ctx.beginPath();
      this.ctx.arc(protocell.x, protocell.y, radius * (1.25 + level * 0.045), 0, Math.PI * 2);
      this.ctx.stroke();
      this.ctx.setLineDash([]);
    }

    if (resistance > 0) {
      this.ctx.strokeStyle = `rgba(190, 255, 204, ${this.clamp((0.16 + resistance * 0.08) * strength, 0.12, 0.46)})`;
      this.ctx.lineWidth = (0.55 + resistance * 0.13) * strength;
      this.ctx.beginPath();
      this.ctx.arc(protocell.x, protocell.y, radius * (0.92 + resistance * 0.035), 0, Math.PI * 2);
      this.ctx.stroke();
    }
    this.ctx.restore();
  }

  private protocellForwardAngle(protocell: { orientation?: number; vx?: number; vy?: number; id?: number }): number {
    if (Number.isFinite(protocell.orientation)) return this.wrapAngle(protocell.orientation!);
    const vx = protocell.vx ?? 0;
    const vy = protocell.vy ?? 0;
    if (Math.abs(vx) + Math.abs(vy) > 0.001) return Math.atan2(vy, vx);
    return ((protocell.id ?? 0) * 1.618) % (Math.PI * 2);
  }

  private findPredatorVisualTarget(predator: Protocell | SnapshotProtocell, searchRadius: number): Protocell | null {
    if (this.protocells.length > this.simpleProtocellRenderLimit || this.protocells.length === 0) return null;

    let bestTarget: Protocell | null = null;
    let bestScore = Number.POSITIVE_INFINITY;
    const forward = this.protocellForwardAngle(predator);

    for (const target of this.protocells) {
      if (target.id === predator.id) continue;
      if (!this.canLegacyPredatorEat(predator as Protocell, target)) continue;

      const dx = target.x - predator.x;
      const dy = target.y - predator.y;
      const distance = Math.hypot(dx, dy);
      if (distance > searchRadius + target.size) continue;

      const angleToTarget = Math.atan2(dy, dx);
      const alignment = Math.cos(angleToTarget - forward);
      if (alignment < -0.35) continue;

      const score = distance * (1.12 - alignment * 0.38) - target.energy * 0.02;
      if (score < bestScore) {
        bestScore = score;
        bestTarget = target;
      }
    }

    return bestTarget;
  }

  private findParasiteVisualHost(parasite: Protocell | SnapshotProtocell, searchRadius: number): Protocell | null {
    if (this.protocells.length > this.simpleProtocellRenderLimit || this.protocells.length === 0) return null;

    let bestHost: Protocell | null = null;
    let bestScore = Number.POSITIVE_INFINITY;

    for (const host of this.protocells) {
      if (host.id === parasite.id || (host.energy ?? 0) <= (this.snapshotSettings?.parasiteMinHostEnergy ?? 3)) continue;
      const dx = host.x - parasite.x;
      const dy = host.y - parasite.y;
      const distance = Math.hypot(dx, dy);
      if (distance > searchRadius + host.size * 0.85) continue;

      const resistance = Math.max(0, Math.floor(host.parasiteResistance ?? 0));
      const score = distance + resistance * 2.4 - (host.energy ?? 0) * 0.01;
      if (score < bestScore) {
        bestScore = score;
        bestHost = host;
      }
    }

    return bestHost;
  }

  private drawPredatorStrikeCue(
    predator: Protocell | SnapshotProtocell,
    target: Protocell,
    radius: number,
    frame: number,
    alpha: number
  ): void {
    const dx = target.x - predator.x;
    const dy = target.y - predator.y;
    const distance = Math.max(0.001, Math.hypot(dx, dy));
    const nx = dx / distance;
    const ny = dy / distance;
    const pulse = 0.54 + Math.sin(frame * 0.15 + predator.id * 0.9) * 0.46;
    const startX = predator.x + nx * radius * 1.18;
    const startY = predator.y + ny * radius * 1.18;
    const endX = target.x - nx * target.size * 0.82;
    const endY = target.y - ny * target.size * 0.82;

    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    this.ctx.lineCap = "round";
    this.ctx.strokeStyle = `rgba(255, 206, 138, ${this.clamp(alpha * (0.35 + pulse * 0.5), 0.08, 0.55)})`;
    this.ctx.lineWidth = 0.9;
    this.ctx.setLineDash([radius * 0.55, radius * 0.22]);
    this.ctx.lineDashOffset = -frame * 0.18;
    this.ctx.beginPath();
    this.ctx.moveTo(startX, startY);
    this.ctx.lineTo(endX, endY);
    this.ctx.stroke();
    this.ctx.setLineDash([]);

    this.ctx.strokeStyle = `rgba(255, 92, 124, ${this.clamp(alpha * 0.42, 0.08, 0.48)})`;
    this.ctx.lineWidth = 0.8;
    this.ctx.beginPath();
    this.ctx.moveTo(endX - ny * radius * 0.26, endY + nx * radius * 0.26);
    this.ctx.lineTo(endX + ny * radius * 0.26, endY - nx * radius * 0.26);
    this.ctx.stroke();
    this.ctx.restore();
  }

  private drawParasiteDrainTether(
    parasite: Protocell | SnapshotProtocell,
    host: Protocell,
    radius: number,
    frame: number,
    alpha: number
  ): void {
    const dx = host.x - parasite.x;
    const dy = host.y - parasite.y;
    const distance = Math.max(0.001, Math.hypot(dx, dy));
    const nx = dx / distance;
    const ny = dy / distance;
    const startX = parasite.x + nx * radius * 1.02;
    const startY = parasite.y + ny * radius * 1.02;
    const endX = host.x - nx * host.size * 0.82;
    const endY = host.y - ny * host.size * 0.82;
    const curve = Math.sin(frame * 0.045 + parasite.id) * radius * 0.34;
    const midX = (startX + endX) * 0.5 - ny * curve;
    const midY = (startY + endY) * 0.5 + nx * curve;

    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    this.ctx.lineCap = "round";
    this.ctx.strokeStyle = `rgba(102, 255, 145, ${this.clamp(alpha * 0.62, 0.12, 0.58)})`;
    this.ctx.lineWidth = 0.72;
    this.ctx.setLineDash([radius * 0.22, radius * 0.18]);
    this.ctx.lineDashOffset = -frame * 0.12;
    this.ctx.beginPath();
    this.ctx.moveTo(startX, startY);
    this.ctx.quadraticCurveTo(midX, midY, endX, endY);
    this.ctx.stroke();
    this.ctx.setLineDash([]);

    const moteCount = 2;
    this.ctx.fillStyle = `rgba(186, 255, 168, ${this.clamp(alpha * 0.76, 0.14, 0.66)})`;
    for (let index = 0; index < moteCount; index += 1) {
      const t = (frame * 0.018 + index * 0.46 + parasite.id * 0.07) % 1;
      const oneMinusT = 1 - t;
      const x = oneMinusT * oneMinusT * endX + 2 * oneMinusT * t * midX + t * t * startX;
      const y = oneMinusT * oneMinusT * endY + 2 * oneMinusT * t * midY + t * t * startY;
      this.ctx.beginPath();
      this.ctx.arc(x, y, Math.max(0.55, radius * 0.08), 0, Math.PI * 2);
      this.ctx.fill();
    }

    this.ctx.restore();
  }

  private drawSnapshotDebugEntityMarkers(): void {
    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";

    this.ctx.imageSmoothingEnabled = false;
    const foodLimit = Math.min(this.chemicalParticles.length, 260);
    for (let index = 0; index < foodLimit; index += 1) {
      const particle = this.chemicalParticles[index];
      const size = particle.kind === "dense" ? 3 : 2;
      this.ctx.globalAlpha = particle.kind === "dense" ? 0.8 : 0.62;
      this.ctx.fillStyle = particle.kind === "dense" ? "#88ff5d" : "#ccff72";
      this.ctx.fillRect(Math.round(particle.x - size * 0.5), Math.round(particle.y - size * 0.5), size, size);
    }

    this.ctx.globalCompositeOperation = "source-over";
    for (const protocell of this.protocells) {
      const radius = Math.max(7, protocell.size * 1.35);
      const hasMovement = Boolean(protocell.features.movement);
      const hasCarnivore = Boolean(protocell.features.carnivorous);
      const color = hasCarnivore ? "rgba(255, 82, 148, 0.95)" : hasMovement ? "rgba(255, 190, 92, 0.95)" : "rgba(220, 255, 255, 0.95)";

      this.ctx.globalAlpha = 0.9;
      this.ctx.strokeStyle = color;
      this.ctx.lineWidth = 1.7;
      this.ctx.beginPath();
      this.ctx.arc(protocell.x, protocell.y, radius, 0, Math.PI * 2);
      this.ctx.stroke();

      this.ctx.globalAlpha = 0.35;
      this.ctx.fillStyle = color;
      this.ctx.beginPath();
      this.ctx.arc(protocell.x, protocell.y, Math.max(2, radius * 0.28), 0, Math.PI * 2);
      this.ctx.fill();
    }

    this.ctx.restore();
  }

  private traceSnapshotProtocellMembrane(protocell: SnapshotProtocell, radius: number): void {
    const membrane = protocell.membrane.length ? protocell.membrane : this.createFounderMembrane();
    const orientation = Number.isFinite(protocell.orientation) ? protocell.orientation : 0;
    const points = membrane.map((multiplier, index) => {
      const angle = orientation + (index / membrane.length) * Math.PI * 2;
      const r = radius * multiplier;
      return {
        x: protocell.x + Math.cos(angle) * r,
        y: protocell.y + Math.sin(angle) * r
      };
    });
    const last = points[points.length - 1];
    const first = points[0];

    this.ctx.beginPath();
    this.ctx.moveTo((last.x + first.x) * 0.5, (last.y + first.y) * 0.5);
    for (let i = 0; i < points.length; i += 1) {
      const point = points[i];
      const next = points[(i + 1) % points.length];
      this.ctx.quadraticCurveTo(point.x, point.y, (point.x + next.x) * 0.5, (point.y + next.y) * 0.5);
    }
    this.ctx.closePath();
  }

  private drawSnapshotFlagella(protocell: SnapshotProtocell, radius: number, frame: number): void {
    const movement = protocell.features.movement;
    if (!movement) return;

    const orientation = Number.isFinite(protocell.orientation) ? protocell.orientation : Number.isFinite(movement.headingOffset) ? movement.headingOffset : 0;
    const flagellaColor = movement.rhythmicBeating?.enabled ? RHYTHMIC_MOVEMENT_COLOR : MOVEMENT_COLOR;
    this.ctx.save();
    for (const flagellum of movement.flagella) {
      const renderAngle = flagellum.angle + orientation;
      const forceFactor = this.clamp(flagellum.force / MAX_FLAGELLUM_FORCE, 0, 1);
      const wiggle = Math.sin(frame * 0.05 + protocell.id + renderAngle * 1.7) * radius * 0.25;
      const nubLength = radius * (0.85 + forceFactor * 1.75);
      const startX = protocell.x + Math.cos(renderAngle) * radius;
      const startY = protocell.y + Math.sin(renderAngle) * radius;
      const endX = protocell.x + Math.cos(renderAngle) * (radius + nubLength);
      const endY = protocell.y + Math.sin(renderAngle) * (radius + nubLength);

      this.ctx.strokeStyle = this.rgba(flagellaColor, 0.42 + forceFactor * 0.22);
      this.ctx.lineWidth = 0.72 + forceFactor * 0.5;
      this.ctx.beginPath();
      this.ctx.moveTo(startX, startY);
      this.ctx.quadraticCurveTo(
        (startX + endX) * 0.5 - Math.sin(renderAngle) * wiggle,
        (startY + endY) * 0.5 + Math.cos(renderAngle) * wiggle,
        endX,
        endY
      );
      this.ctx.stroke();
    }
    this.ctx.restore();
  }

  private snapshotProtocellBodyColor(protocell: SnapshotProtocell): string {
    return this.colorGenomeToHex(protocell.colorGenome, protocell.lineageId);
  }

  private snapshotMovementDirection(protocell: SnapshotProtocell): number {
    const movement = protocell.features.movement;
    if (!movement || movement.flagella.length === 0) return 0;

    let x = 0;
    let y = 0;
    const orientation = Number.isFinite(protocell.orientation)
      ? protocell.orientation
      : Number.isFinite(movement.headingOffset)
        ? movement.headingOffset
        : 0;
    for (const flagellum of movement.flagella) {
      const forceAngle = flagellum.angle + orientation + Math.PI;
      x += Math.cos(forceAngle) * flagellum.force;
      y += Math.sin(forceAngle) * flagellum.force;
    }
    if (Math.abs(x) + Math.abs(y) <= 0.001) return movement.flagella[0].angle + orientation + Math.PI;
    return Math.atan2(y, x);
  }

  private drawSpyglassHighlights(): void {
    if (document.body.classList.contains("wallpaper-mode")) return;
    if (!this.spyglassEnabled && this.pinnedProtocellId === null) return;

    const hovered =
      this.hoveredProtocellId !== null && this.hoveredProtocellId !== this.pinnedProtocellId
        ? this.findProtocellById(this.hoveredProtocellId)
        : null;
    const pinned = this.pinnedProtocellId !== null ? this.findProtocellById(this.pinnedProtocellId) : null;

    if (!hovered && !pinned) return;

    this.ctx.save();
    this.ctx.globalCompositeOperation = "source-over";
    if (hovered) {
      this.drawSpyglassRing(hovered, "hover");
      this.drawSpyglassMovementOverlay(hovered, "hover");
    }
    if (pinned) {
      this.drawSpyglassRing(pinned, "pinned");
      this.drawSpyglassMovementOverlay(pinned, "pinned");
    }
    this.ctx.restore();
  }

  private drawSpyglassRing(protocell: Protocell, mode: "hover" | "pinned"): void {
    this.ensureProtocellShape(protocell);
    const radius = Math.max(protocell.size * (mode === "pinned" ? 2.05 : 1.72), protocell.morphology.captureRadius + (mode === "pinned" ? 4.5 : 2.5));
    const alpha = mode === "pinned" ? 0.9 : 0.55;

    this.ctx.save();
    this.ctx.shadowBlur = mode === "pinned" ? 12 : 7;
    this.ctx.shadowColor = "rgba(180, 245, 255, 0.45)";
    this.ctx.strokeStyle = mode === "pinned" ? `rgba(225, 255, 255, ${alpha})` : `rgba(160, 235, 255, ${alpha})`;
    this.ctx.lineWidth = mode === "pinned" ? 1.7 : 1.05;
    this.ctx.beginPath();
    this.ctx.arc(protocell.x, protocell.y, radius, 0, Math.PI * 2);
    this.ctx.stroke();

    if (mode === "pinned") {
      this.ctx.shadowBlur = 0;
      this.ctx.strokeStyle = "rgba(118, 234, 255, 0.48)";
      this.ctx.lineWidth = 0.9;
      this.ctx.beginPath();
      this.ctx.arc(protocell.x, protocell.y, radius * 1.22, 0, Math.PI * 2);
      this.ctx.stroke();
    }
    this.ctx.restore();
  }

  private drawSpyglassMovementOverlay(protocell: Protocell, mode: "hover" | "pinned"): void {
    const movement = protocell.features.movement;
    if (!movement) return;

    const radius = Math.max(protocell.size * 1.3, protocell.morphology.captureRadius);
    const scale = mode === "pinned" ? 1.08 : 0.9;
    this.drawFlagella(protocell, radius, this.flowFrame, scale);

    const impulse = this.currentPulseImpulse(movement);
    const strength = Math.hypot(impulse.x, impulse.y);
    if (strength <= 0.001) return;

    const direction = Math.atan2(impulse.y, impulse.x);
    const length = radius * (2.8 + this.clamp(strength / 0.8, 0, 1) * 2.4);
    const endX = protocell.x + Math.cos(direction) * length;
    const endY = protocell.y + Math.sin(direction) * length;
    const headSize = 3.5 + this.clamp(strength / 0.8, 0, 1) * 3;
    const overlayColor = movement.rhythmicBeating?.enabled
      ? mode === "pinned"
        ? "rgba(148, 238, 255, 0.92)"
        : "rgba(148, 238, 255, 0.62)"
      : mode === "pinned"
        ? "rgba(255, 221, 151, 0.9)"
        : "rgba(255, 221, 151, 0.58)";

    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    this.ctx.strokeStyle = overlayColor;
    this.ctx.fillStyle = this.ctx.strokeStyle;
    this.ctx.lineWidth = mode === "pinned" ? 1.6 : 1.1;
    this.ctx.beginPath();
    this.ctx.moveTo(protocell.x, protocell.y);
    this.ctx.lineTo(endX, endY);
    this.ctx.stroke();

    this.ctx.beginPath();
    this.ctx.moveTo(endX, endY);
    this.ctx.lineTo(endX - Math.cos(direction - 0.55) * headSize, endY - Math.sin(direction - 0.55) * headSize);
    this.ctx.lineTo(endX - Math.cos(direction + 0.55) * headSize, endY - Math.sin(direction + 0.55) * headSize);
    this.ctx.closePath();
    this.ctx.fill();
    this.ctx.restore();
  }

  private drawFlagella(protocell: Protocell, radius: number, frame: number, lineScale: number): void {
    const movement = protocell.features.movement;
    if (!movement) return;

    const impulseFlash = movement.impulseFlash ?? 0;
    const twitchPulse = 0.5 + Math.sin(frame * 0.08 + protocell.id * 1.3) * 0.5;
    const orientation = Number.isFinite(protocell.orientation)
      ? protocell.orientation
      : Number.isFinite(movement.headingOffset)
        ? movement.headingOffset
        : 0;
    const flagellaColor = movement.rhythmicBeating?.enabled ? RHYTHMIC_MOVEMENT_COLOR : MOVEMENT_COLOR;

    this.ctx.save();
    for (let index = 0; index < movement.flagella.length; index += 1) {
      const flagellum = movement.flagella[index];
      const renderAngle = flagellum.angle + orientation;
      const active = this.isFlagellumActiveForCurrentPulse(movement, index);
      const forceFactor = this.clamp(flagellum.force / 0.4, 0, 1);
      const wiggle = Math.sin(frame * 0.05 + protocell.id + renderAngle * 1.7) * radius * 0.3;
      const activeFlash = active ? impulseFlash : impulseFlash * 0.18;
      const nubLength = radius * (0.85 + forceFactor * 1.95 + activeFlash * 0.45);
      const startX = protocell.x + Math.cos(renderAngle) * radius;
      const startY = protocell.y + Math.sin(renderAngle) * radius;
      const endX = protocell.x + Math.cos(renderAngle) * (radius + nubLength);
      const endY = protocell.y + Math.sin(renderAngle) * (radius + nubLength);

      this.ctx.strokeStyle = this.rgba(flagellaColor, active ? 0.58 + twitchPulse * 0.18 + activeFlash * 0.24 : 0.32 + twitchPulse * 0.08);
      this.ctx.lineWidth = (0.78 + forceFactor * 0.55 + activeFlash * 0.38) * lineScale;
      this.ctx.beginPath();
      this.ctx.moveTo(startX, startY);
      this.ctx.quadraticCurveTo(
        (startX + endX) * 0.5 - Math.sin(renderAngle) * wiggle,
        (startY + endY) * 0.5 + Math.cos(renderAngle) * wiggle,
        endX,
        endY
      );
      this.ctx.stroke();

      this.ctx.fillStyle = this.rgba(flagellaColor, active ? 0.72 : 0.42);
      this.ctx.beginPath();
      this.ctx.arc(endX, endY, Math.max(0.55 * lineScale, radius * 0.1), 0, Math.PI * 2);
      this.ctx.fill();
    }

    if (impulseFlash > 0.02) {
      const impulse = this.currentPulseImpulseForCell(protocell);
      const strength = Math.hypot(impulse.x, impulse.y);
      if (strength > 0.001) {
        const direction = Math.atan2(impulse.y, impulse.x);
        this.ctx.save();
        this.ctx.globalCompositeOperation = "screen";
        this.ctx.strokeStyle = this.rgba(flagellaColor, impulseFlash * 0.36);
        this.ctx.lineWidth = (1.15 + this.clamp(strength / 0.8, 0, 1) * 0.7) * lineScale;
        this.ctx.beginPath();
        this.ctx.moveTo(protocell.x, protocell.y);
        this.ctx.lineTo(
          protocell.x + Math.cos(direction) * radius * (2.2 + strength * 2.5),
          protocell.y + Math.sin(direction) * radius * (2.2 + strength * 2.5)
        );
        this.ctx.stroke();
        this.ctx.restore();
      }
    }
    this.ctx.restore();
  }

  private drawMagnifier(frame: number): void {
    if (!this.magnifierEnabled || document.body.classList.contains("wallpaper-mode")) return;

    const radius = Math.min(this.magnifierRadius, this.width * 0.2, this.height * 0.24);
    const sourceRadius = radius / this.magnifierZoom;
    const sourceLimit = sourceRadius + this.maxProtocellSize * 4;
    const sourceLimitSq = sourceLimit * sourceLimit;
    let localCells = 0;
    let drawnCells = 0;

    this.ctx.save();
    this.ctx.beginPath();
    this.ctx.arc(this.magnifierX, this.magnifierY, radius, 0, Math.PI * 2);
    this.ctx.clip();

    const lensFill = this.ctx.createRadialGradient(
      this.magnifierX - radius * 0.28,
      this.magnifierY - radius * 0.3,
      radius * 0.08,
      this.magnifierX,
      this.magnifierY,
      radius
    );
    lensFill.addColorStop(0, "rgba(18, 63, 68, 0.74)");
    lensFill.addColorStop(0.58, "rgba(5, 24, 31, 0.7)");
    lensFill.addColorStop(1, "rgba(1, 9, 14, 0.84)");
    this.ctx.fillStyle = lensFill;
    this.ctx.fillRect(this.magnifierX - radius, this.magnifierY - radius, radius * 2, radius * 2);

    this.ctx.translate(this.magnifierX, this.magnifierY);
    this.ctx.scale(this.magnifierZoom, this.magnifierZoom);
    this.ctx.translate(-this.magnifierX, -this.magnifierY);

    this.drawMagnifiedFoodParticles(this.magnifierX, this.magnifierY, sourceRadius);

    for (const protocell of this.protocells) {
      const dx = protocell.x - this.magnifierX;
      const dy = protocell.y - this.magnifierY;
      if (dx * dx + dy * dy > sourceLimitSq) continue;

      localCells += 1;
      if (drawnCells >= this.magnifierMaxDetailedCells) continue;

      this.drawMagnifiedProtocell(protocell, frame);
      drawnCells += 1;
    }
    this.ctx.restore();

    this.drawMagnifierFrame(radius, localCells, drawnCells);
  }

  private drawMagnifiedFoodParticles(centerX: number, centerY: number, sourceRadius: number): void {
    if (!this.showChemicalParticles) return;

    const sourceRadiusSq = sourceRadius * sourceRadius;
    this.ctx.save();
    this.ctx.imageSmoothingEnabled = false;
    for (const particle of this.chemicalParticles) {
      this.ensureFoodParticleProperties(particle);
      const dx = particle.x - centerX;
      const dy = particle.y - centerY;
      if (dx * dx + dy * dy > sourceRadiusSq || particle.energy <= 0) continue;

      const weight = this.foodWeightFactor(particle);
      const isDense = particle.kind === "dense";
      const freshness = 0.35 + particle.buoyancy * 0.65;
      const alpha = this.clamp(particle.energy * (particle.settled ? (isDense ? 0.46 : 0.28) : isDense ? 0.58 : 0.68) * freshness * (1 - weight * (isDense ? 0.08 : 0.14)), 0.08, isDense ? 0.86 : 0.78);
      const size = Math.max(0.8, particle.size * (particle.settled ? (isDense ? 0.92 : 0.72) : 1 + weight * (isDense ? 0.05 : 0.12)));
      this.ctx.globalAlpha = alpha;
      this.ctx.fillStyle = isDense ? "#62c851" : particle.settled || weight > 0.72 ? "#68d84f" : "#b8ff5f";
      this.ctx.fillRect(particle.x - size * 0.5, particle.y - size * 0.5, size, size);
    }
    this.ctx.restore();
  }

  private drawMagnifiedProtocell(protocell: Protocell, frame: number): void {
    this.ensureProtocellShape(protocell);

    const pulse = Math.sin(frame * 0.035 + protocell.id * 0.9) * 0.45;
    const radius = protocell.size + pulse * 0.18;
    const growth = this.protocellGrowthForDraw(protocell);
    const energyFactor = this.protocellEnergyFactor(protocell);
    const movement = protocell.features.movement;
    const hasMovement = Boolean(movement);
    const hasRhythm = Boolean(movement?.rhythmicBeating?.enabled);
    const hasCarnivore = Boolean(protocell.features.carnivorous);
    const hasParasite = (protocell.parasiteLevel ?? 0) > 0;
    const bodyColor = this.protocellBodyColor(protocell);
    const movementColor = hasRhythm ? RHYTHMIC_MOVEMENT_COLOR : MOVEMENT_COLOR;
    const impulseFlash = movement?.impulseFlash ?? 0;
    const twitchPulse = movement ? 0.5 + Math.sin(frame * 0.08 + protocell.id * 1.3) * 0.5 : 0;

    this.ctx.save();
    this.ctx.globalCompositeOperation = "screen";
    const halo = this.ctx.createRadialGradient(protocell.x, protocell.y, radius * 0.2, protocell.x, protocell.y, radius * 2.1);
    halo.addColorStop(0, hasMovement || hasCarnivore || hasParasite ? this.rgba(bodyColor, (0.16 + twitchPulse * 0.05) * energyFactor) : `rgba(129, 255, 230, ${0.15 * energyFactor})`);
    halo.addColorStop(1, hasMovement || hasCarnivore || hasParasite ? this.rgba(bodyColor, 0) : "rgba(129, 255, 230, 0)");
    this.ctx.fillStyle = halo;
    this.ctx.beginPath();
    this.ctx.arc(protocell.x, protocell.y, radius * 2.1, 0, Math.PI * 2);
    this.ctx.fill();
    this.ctx.restore();

    const membrane = this.ctx.createRadialGradient(
      protocell.x - radius * 0.24,
      protocell.y - radius * 0.28,
      radius * 0.12,
      protocell.x,
      protocell.y,
      radius
    );
    membrane.addColorStop(0, "rgba(237, 255, 251, 0.62)");
    membrane.addColorStop(0.5, hasMovement || hasCarnivore || hasParasite ? this.rgba(bodyColor, (0.28 + growth * 0.08) * energyFactor) : `rgba(105, 221, 210, ${(0.28 + growth * 0.12) * energyFactor})`);
    membrane.addColorStop(1, hasMovement ? "rgba(95, 62, 111, 0.26)" : this.rgba(bodyColor, 0.22));
    this.ctx.fillStyle = membrane;
    this.traceProtocellMembrane(protocell, radius);
    this.ctx.fill();

    this.ctx.strokeStyle = hasMovement || hasCarnivore || hasParasite ? this.rgba(bodyColor, 0.78 * energyFactor) : `rgba(219, 255, 250, ${0.72 * energyFactor})`;
    this.ctx.lineWidth = 0.74;
    this.traceProtocellMembrane(protocell, radius);
    this.ctx.stroke();

    this.drawPreyMarker(protocell, radius, frame, 0.78);
    this.drawCellWallRing(protocell, radius, frame, 0.72);
    this.drawPredatorMarker(protocell, radius, frame, 0.98, true);
    this.drawLyticBreachMarker(protocell, radius, frame, 0.68);
    this.drawParasitismMarker(protocell, radius, frame, 0.9, true);

    this.ctx.strokeStyle = hasMovement || hasCarnivore || hasParasite ? this.rgba(bodyColor, 0.44) : "rgba(82, 221, 207, 0.38)";
    this.ctx.lineWidth = 0.45;
    this.ctx.beginPath();
    this.ctx.arc(protocell.x, protocell.y, radius * 0.68, Math.PI * 0.1, Math.PI * 1.35);
    this.ctx.stroke();

    this.ctx.fillStyle = "rgba(8, 39, 49, 0.42)";
    this.ctx.beginPath();
    this.ctx.arc(protocell.x + radius * 0.18, protocell.y + radius * 0.12, Math.max(0.75, radius * 0.17), 0, Math.PI * 2);
    this.ctx.fill();

    if (movement && impulseFlash > 0.02) {
      this.ctx.save();
      this.ctx.globalCompositeOperation = "screen";
      this.ctx.strokeStyle = this.rgba(movementColor, impulseFlash * 0.38);
      this.ctx.lineWidth = 0.82;
      this.ctx.beginPath();
      this.ctx.arc(protocell.x, protocell.y, radius * (1.35 + impulseFlash * 0.8), 0, Math.PI * 2);
      this.ctx.stroke();
      this.ctx.restore();
    }
    this.drawFlagella(protocell, radius, frame, 0.62);

    const storedMeals = Math.floor(this.protocellFoodCountForDraw(protocell) + 0.001);
    for (let i = 0; i < storedMeals; i += 1) {
      const angle = -Math.PI * 0.55 + i * 0.62;
      this.ctx.fillStyle = "rgba(171, 255, 190, 0.9)";
      this.ctx.fillRect(protocell.x + Math.cos(angle) * radius * 0.38 - 0.32, protocell.y + Math.sin(angle) * radius * 0.36 - 0.32, 0.64, 0.64);
    }
  }

  private drawMagnifierFrame(radius: number, localCells: number, drawnCells: number): void {
    this.ctx.save();
    this.ctx.globalCompositeOperation = "source-over";

    const rim = this.ctx.createRadialGradient(
      this.magnifierX - radius * 0.32,
      this.magnifierY - radius * 0.34,
      radius * 0.7,
      this.magnifierX,
      this.magnifierY,
      radius * 1.08
    );
    rim.addColorStop(0, "rgba(255, 255, 255, 0)");
    rim.addColorStop(0.76, "rgba(183, 255, 245, 0.04)");
    rim.addColorStop(0.92, "rgba(207, 255, 250, 0.24)");
    rim.addColorStop(1, "rgba(110, 244, 217, 0.07)");
    this.ctx.fillStyle = rim;
    this.ctx.beginPath();
    this.ctx.arc(this.magnifierX, this.magnifierY, radius * 1.08, 0, Math.PI * 2);
    this.ctx.fill();

    this.ctx.strokeStyle = "rgba(226, 255, 252, 0.72)";
    this.ctx.lineWidth = 1.3;
    this.ctx.beginPath();
    this.ctx.arc(this.magnifierX, this.magnifierY, radius, 0, Math.PI * 2);
    this.ctx.stroke();

    this.ctx.strokeStyle = "rgba(142, 241, 209, 0.24)";
    this.ctx.lineWidth = 0.8;
    this.ctx.beginPath();
    this.ctx.moveTo(this.magnifierX - 10, this.magnifierY);
    this.ctx.lineTo(this.magnifierX + 10, this.magnifierY);
    this.ctx.moveTo(this.magnifierX, this.magnifierY - 10);
    this.ctx.lineTo(this.magnifierX, this.magnifierY + 10);
    this.ctx.stroke();

    const label = drawnCells < localCells ? `${drawnCells}/${localCells} cells` : `${localCells} cells`;
    this.ctx.font = "12px Inter, ui-sans-serif, system-ui, sans-serif";
    this.ctx.textBaseline = "middle";
    this.ctx.fillStyle = "rgba(3, 15, 18, 0.72)";
    this.ctx.strokeStyle = "rgba(226, 255, 252, 0.26)";
    const labelWidth = this.ctx.measureText(label).width + 20;
    const labelX = this.magnifierX - labelWidth * 0.5;
    const labelY = this.magnifierY + radius - 26;
    this.ctx.beginPath();
    this.ctx.roundRect(labelX, labelY, labelWidth, 24, 7);
    this.ctx.fill();
    this.ctx.stroke();
    this.ctx.fillStyle = "rgba(232, 255, 251, 0.82)";
    this.ctx.fillText(label, labelX + 10, labelY + 12);

    this.ctx.restore();
  }

  private drawDenseProtocellField(frame: number): void {
    if (!this.populationCtx || !this.populationImageData) {
      this.ctx.save();
      for (const protocell of this.protocells) this.drawSimpleProtocell(protocell, frame);
      this.ctx.restore();
      return;
    }

    const image = this.populationImageData;
    const data = image.data;
    const scale = this.populationScale;
    const width = image.width;
    const height = image.height;
    data.fill(0);

    for (const protocell of this.protocells) {
      const x = Math.round(protocell.x * scale);
      const y = Math.round(protocell.y * scale);
      if (x < 0 || x >= width || y < 0 || y >= height) continue;

      const movement = protocell.features.movement;
      const hasRhythm = Boolean(movement?.rhythmicBeating?.enabled);
      const hasCarnivore = Boolean(protocell.features.carnivorous);
      const growth = this.protocellGrowthForDraw(protocell);
      const energyFactor = this.protocellEnergyFactor(protocell);
      const radius = Math.max(1, Math.round(protocell.size * scale * 0.35));
      const alpha = (movement || hasCarnivore ? 166 : 112 + growth * 44) * energyFactor;
      const color = this.hexToRgb(this.protocellBodyColor(protocell));

      this.plotPopulationPixel(data, width, height, x, y, color.r, color.g, color.b, alpha);
      if (radius > 1 || movement || hasCarnivore || growth > 0.34) {
        const edgeAlpha = alpha * (movement || hasCarnivore ? 0.52 : 0.36);
        this.plotPopulationPixel(data, width, height, x - 1, y, color.r, color.g, color.b, edgeAlpha);
        this.plotPopulationPixel(data, width, height, x + 1, y, color.r, color.g, color.b, edgeAlpha);
        this.plotPopulationPixel(data, width, height, x, y - 1, color.r, color.g, color.b, edgeAlpha);
        this.plotPopulationPixel(data, width, height, x, y + 1, color.r, color.g, color.b, edgeAlpha);
      }

      if (movement && hasCarnivore) {
        const movementColor = this.hexToRgb(hasRhythm ? RHYTHMIC_MOVEMENT_COLOR : MOVEMENT_COLOR);
        this.plotPopulationPixel(data, width, height, x - 1, y - 1, movementColor.r, movementColor.g, movementColor.b, alpha * 0.48);
        this.plotPopulationPixel(data, width, height, x + 1, y + 1, movementColor.r, movementColor.g, movementColor.b, alpha * 0.48);
      }

      const wallLevel = Math.max(0, Math.floor(protocell.features.cellWall?.level ?? 0));
      if (wallLevel > 0) {
        const wallAlpha = alpha * this.clamp(0.34 + wallLevel * 0.08, 0.34, 0.74);
        this.plotPopulationPixel(data, width, height, x - 2, y, 188, 238, 255, wallAlpha);
        this.plotPopulationPixel(data, width, height, x + 2, y, 188, 238, 255, wallAlpha);
        this.plotPopulationPixel(data, width, height, x, y - 2, 188, 238, 255, wallAlpha);
        this.plotPopulationPixel(data, width, height, x, y + 2, 188, 238, 255, wallAlpha);
      }

      if (hasCarnivore) {
        const predatorAlpha = alpha * 0.86;
        const forward = this.protocellForwardAngle(protocell);
        const fx = Math.round(Math.cos(forward) * 2);
        const fy = Math.round(Math.sin(forward) * 2);
        const sx = Math.round(-Math.sin(forward) * 2);
        const sy = Math.round(Math.cos(forward) * 2);
        this.plotPopulationPixel(data, width, height, x + fx * 2, y + fy * 2, 255, 56, 112, predatorAlpha);
        this.plotPopulationPixel(data, width, height, x + fx + sx, y + fy + sy, 255, 128, 72, predatorAlpha * 0.78);
        this.plotPopulationPixel(data, width, height, x + fx - sx, y + fy - sy, 255, 128, 72, predatorAlpha * 0.78);
        this.plotPopulationPixel(data, width, height, x - fx, y - fy, 255, 56, 112, predatorAlpha * 0.44);
      }

      const breachLevel = Math.max(0, Math.floor(protocell.features.lyticBreach?.level ?? 0));
      if (breachLevel > 0 && hasCarnivore) {
        const breachAlpha = alpha * this.clamp(0.32 + breachLevel * 0.08, 0.32, 0.72);
        this.plotPopulationPixel(data, width, height, x - 2, y - 2, 255, 114, 84, breachAlpha);
        this.plotPopulationPixel(data, width, height, x + 2, y + 2, 255, 114, 84, breachAlpha);
      }

      const parasiteLevel = Math.max(0, Math.floor(protocell.parasiteLevel ?? 0));
      if (parasiteLevel > 0) {
        const parasiteAlpha = alpha * this.clamp(0.32 + parasiteLevel * 0.09, 0.32, 0.74);
        this.plotPopulationPixel(data, width, height, x - 2, y + 1, 102, 255, 145, parasiteAlpha);
        this.plotPopulationPixel(data, width, height, x + 2, y - 1, 102, 255, 145, parasiteAlpha);
      }

      const resistance = Math.max(0, Math.floor(protocell.parasiteResistance ?? 0));
      if (resistance > 0) {
        const resistAlpha = alpha * this.clamp(0.2 + resistance * 0.07, 0.2, 0.5);
        this.plotPopulationPixel(data, width, height, x - 1, y + 1, 190, 255, 204, resistAlpha);
        this.plotPopulationPixel(data, width, height, x + 1, y - 1, 190, 255, 204, resistAlpha);
      }

      const flash = movement?.impulseFlash ?? 0;
      if (flash > 0.08) {
        const pulseAlpha = flash * 104;
        this.plotPopulationPixel(data, width, height, x - 2, y, color.r, color.g, color.b, pulseAlpha);
        this.plotPopulationPixel(data, width, height, x + 2, y, color.r, color.g, color.b, pulseAlpha);
        this.plotPopulationPixel(data, width, height, x, y - 2, color.r, color.g, color.b, pulseAlpha);
        this.plotPopulationPixel(data, width, height, x, y + 2, color.r, color.g, color.b, pulseAlpha);
      }
    }

    this.populationCtx.putImageData(image, 0, 0);
    this.ctx.save();
    this.ctx.imageSmoothingEnabled = false;
    this.ctx.globalAlpha = 0.92;
    this.ctx.drawImage(this.populationCanvas, 0, 0, this.width, this.height);
    this.ctx.restore();
  }

  private plotPopulationPixel(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    x: number,
    y: number,
    r: number,
    g: number,
    b: number,
    alpha: number
  ): void {
    if (x < 0 || x >= width || y < 0 || y >= height || alpha <= 0) return;

    const index = (y * width + x) * 4;
    const normalizedAlpha = this.clamp(alpha, 0, 255) / 255;
    data[index] = Math.min(255, data[index] + r * normalizedAlpha);
    data[index + 1] = Math.min(255, data[index + 1] + g * normalizedAlpha);
    data[index + 2] = Math.min(255, data[index + 2] + b * normalizedAlpha);
    data[index + 3] = Math.min(255, data[index + 3] + alpha);
  }

  private drawSimpleProtocell(protocell: Protocell, frame: number): void {
    const movement = protocell.features.movement;
    const color = this.protocellBodyColor(protocell);
    const radius = Math.max(1.4, protocell.size * 0.82);
    const growth = this.protocellGrowthForDraw(protocell);
    const energyFactor = this.protocellEnergyFactor(protocell);
    const flash = movement?.impulseFlash ?? 0;

    if (flash > 0.02) {
      this.ctx.globalCompositeOperation = "screen";
      this.ctx.globalAlpha = flash * 0.32;
      this.ctx.strokeStyle = this.rgba(color, 1);
      this.ctx.lineWidth = 1;
      this.ctx.beginPath();
      this.ctx.arc(protocell.x, protocell.y, radius * (1.5 + flash), 0, Math.PI * 2);
      this.ctx.stroke();
      this.ctx.globalCompositeOperation = "source-over";
    }

    const hasFeatureColor = Boolean(movement || protocell.features.carnivorous || (protocell.parasiteLevel ?? 0) > 0);
    this.ctx.globalAlpha = (hasFeatureColor ? 0.78 : 0.58 + growth * 0.18) * energyFactor;
    this.ctx.fillStyle = hasFeatureColor ? this.rgba(color, 0.58) : "rgba(184, 255, 240, 0.48)";
    this.ctx.beginPath();
    this.ctx.arc(protocell.x, protocell.y, radius, 0, Math.PI * 2);
    this.ctx.fill();

    this.ctx.globalAlpha = (hasFeatureColor ? 0.82 : 0.54) * energyFactor;
    this.ctx.strokeStyle = hasFeatureColor ? this.rgba(color, 0.9) : "rgba(219, 255, 250, 0.72)";
    this.ctx.lineWidth = hasFeatureColor ? 0.9 : 0.7;
    this.ctx.beginPath();
    this.ctx.arc(protocell.x, protocell.y, radius, 0, Math.PI * 2);
    this.ctx.stroke();

    this.drawPreyMarker(protocell, radius, frame, 0.82);
    this.drawCellWallRing(protocell, radius, frame, 0.82);
    this.drawPredatorMarker(protocell, radius, frame, 1.08, false);
    this.drawLyticBreachMarker(protocell, radius, frame, 0.78);
    this.drawParasitismMarker(protocell, radius, frame, 1, false);

    if (movement && this.protocells.length <= this.simpleProtocellRenderLimit) {
      const pulse = 0.6 + Math.sin(frame * 0.08 + protocell.id) * 0.25;
      this.ctx.globalAlpha = 0.55 + flash * 0.35;
      this.ctx.strokeStyle = this.rgba(movement.rhythmicBeating?.enabled ? RHYTHMIC_MOVEMENT_COLOR : MOVEMENT_COLOR, 0.82);
      this.ctx.lineWidth = 0.8;
      this.ctx.beginPath();
      this.ctx.moveTo(protocell.x, protocell.y);
      const direction = this.dominantMovementDirectionForCell(protocell);
      this.ctx.lineTo(protocell.x + Math.cos(direction) * radius * (1.6 + pulse), protocell.y + Math.sin(direction) * radius * (1.6 + pulse));
      this.ctx.stroke();
    }

    this.ctx.globalAlpha = 1;
  }

  private traceProtocellMembrane(protocell: Protocell, radius: number): void {
    const orientation = Number.isFinite(protocell.orientation) ? protocell.orientation : 0;
    const points = protocell.membrane.map((multiplier, index) => {
      const angle = orientation + (index / protocell.membrane.length) * Math.PI * 2;
      const r = radius * multiplier;
      return {
        x: protocell.x + Math.cos(angle) * r,
        y: protocell.y + Math.sin(angle) * r
      };
    });
    const last = points[points.length - 1];
    const first = points[0];

    this.ctx.beginPath();
    this.ctx.moveTo((last.x + first.x) * 0.5, (last.y + first.y) * 0.5);
    for (let i = 0; i < points.length; i += 1) {
      const point = points[i];
      const next = points[(i + 1) % points.length];
      this.ctx.quadraticCurveTo(point.x, point.y, (point.x + next.x) * 0.5, (point.y + next.y) * 0.5);
    }
    this.ctx.closePath();
  }

  private drawGlassOverlay(frame: number): void {
    this.ctx.save();
    const edgeWidth = Math.max(18, this.width * 0.02);
    const leftEdge = this.ctx.createLinearGradient(0, 0, edgeWidth, 0);
    leftEdge.addColorStop(0, "rgba(226, 255, 252, 0.08)");
    leftEdge.addColorStop(1, "rgba(226, 255, 252, 0)");
    this.ctx.fillStyle = leftEdge;
    this.ctx.fillRect(0, 0, edgeWidth, this.height);

    const rightEdge = this.ctx.createLinearGradient(this.width - edgeWidth, 0, this.width, 0);
    rightEdge.addColorStop(0, "rgba(226, 255, 252, 0)");
    rightEdge.addColorStop(1, "rgba(226, 255, 252, 0.08)");
    this.ctx.fillStyle = rightEdge;
    this.ctx.fillRect(this.width - edgeWidth, 0, edgeWidth, this.height);

    const topRim = this.ctx.createLinearGradient(0, 0, 0, 52);
    topRim.addColorStop(0, "rgba(245, 255, 255, 0.3)");
    topRim.addColorStop(0.28, "rgba(173, 235, 238, 0.13)");
    topRim.addColorStop(1, "rgba(173, 235, 238, 0)");
    this.ctx.fillStyle = topRim;
    this.ctx.fillRect(0, 0, this.width, 54);

    this.ctx.globalAlpha = 0.16;
    this.ctx.strokeStyle = "#f2ffff";
    this.ctx.lineWidth = 1;
    this.ctx.beginPath();
    this.ctx.moveTo(this.width * 0.08, 18 + Math.sin(frame * 0.01) * 1.5);
    this.ctx.bezierCurveTo(this.width * 0.28, 10, this.width * 0.52, 26, this.width * 0.78, 15);
    this.ctx.stroke();

    this.ctx.globalAlpha = 0.11;
    this.ctx.lineWidth = Math.max(2, this.width * 0.002);
    this.ctx.beginPath();
    this.ctx.moveTo(this.width * 0.82, this.height * 0.08);
    this.ctx.lineTo(this.width * 0.94, this.height * 0.74);
    this.ctx.stroke();

    this.ctx.globalAlpha = 0.15;
    this.ctx.strokeStyle = "rgba(226, 255, 252, 0.55)";
    this.ctx.lineWidth = 1;
    const tickX = 22;
    for (let i = 0; i <= 10; i += 1) {
      const y = this.height * (0.12 + i * 0.072);
      this.ctx.beginPath();
      this.ctx.moveTo(tickX, y);
      this.ctx.lineTo(tickX + (i % 2 === 0 ? 14 : 8), y);
      this.ctx.stroke();
    }

    this.ctx.restore();
  }

  private drawObservationVignette(): void {
    const vignette = this.ctx.createRadialGradient(
      this.width * 0.5,
      this.height * 0.42,
      Math.min(this.width, this.height) * 0.22,
      this.width * 0.5,
      this.height * 0.56,
      Math.max(this.width, this.height) * 0.74
    );
    vignette.addColorStop(0, "rgba(255, 255, 255, 0.02)");
    vignette.addColorStop(0.62, "rgba(0, 17, 27, 0.04)");
    vignette.addColorStop(1, "rgba(0, 4, 9, 0.5)");
    this.ctx.fillStyle = vignette;
    this.ctx.fillRect(0, 0, this.width, this.height);

    this.ctx.save();
    this.ctx.globalAlpha = 0.14;
    this.ctx.strokeStyle = "rgba(226, 255, 252, 0.72)";
    this.ctx.lineWidth = 1;
    this.ctx.strokeRect(12, 12, this.width - 24, this.height - 24);
    this.ctx.restore();
  }

  private drawFlowDebug(): void {
    if (!this.showFlowDebug || document.body.classList.contains("wallpaper-mode")) return;

    this.ctx.save();
    this.ctx.globalAlpha = 0.62;
    this.ctx.strokeStyle = "rgba(210, 255, 246, 0.92)";
    this.ctx.fillStyle = "rgba(210, 255, 246, 0.92)";
    this.ctx.lineWidth = 1;

    const cols = 14;
    const rows = 9;
    for (let y = 1; y < rows; y += 1) {
      for (let x = 1; x < cols; x += 1) {
        const px = (x / cols) * this.width;
        const py = (y / rows) * this.height * 0.78;
        const flow = this.sampleFlow(px, py);
        const length = Math.hypot(flow.vx, flow.vy) * 180;
        if (length < 0.8) continue;

        const angle = Math.atan2(flow.vy, flow.vx);
        const ex = px + Math.cos(angle) * length;
        const ey = py + Math.sin(angle) * length;
        this.ctx.beginPath();
        this.ctx.moveTo(px, py);
        this.ctx.lineTo(ex, ey);
        this.ctx.stroke();
        this.ctx.beginPath();
        this.ctx.arc(ex, ey, 1.4, 0, Math.PI * 2);
        this.ctx.fill();
      }
    }

    this.ctx.restore();
  }

  private effectiveActivity(vent: FlowVent): number {
    const eventBoost = this.volcanicEventIntensity() * 1.08;
    if (vent.pulseTimer <= 0) return this.clamp(vent.activity + eventBoost, 0.18, 2.85);
    const pulseProgress = 1 - vent.pulseTimer / 120;
    const pulse = Math.sin(this.clamp(pulseProgress, 0, 1) * Math.PI) * vent.pulseStrength;
    return this.clamp(vent.activity + pulse + eventBoost, 0.18, 2.85);
  }

  private ventOutputScale(): number {
    return this.clamp(this.ventOutput, 0, 12);
  }

  private ventFlowScale(): number {
    return this.clamp(0.74 + Math.sqrt(Math.max(0, this.ventOutput)) * 0.3, 0.35, 1.95);
  }

  private ventVisualScale(): number {
    return this.clamp(0.72 + Math.sqrt(Math.max(0, this.ventOutput)) * 0.28, 0.35, 2.1);
  }

  private ventBaseY(vent: VentGeometry): number {
    if (this.isImageBackgroundEnvironment()) return vent.y * this.height;
    const x = vent.x * this.width;
    const surface = this.substrateSurfaceY(x);
    const preferred = vent.y * this.height;
    return Math.min(preferred, surface - 3);
  }

  private ventMouthX(vent: VentGeometry): number {
    return vent.x * this.width + vent.lean * this.width;
  }

  private ventMouthY(vent: VentGeometry): number {
    return this.ventBaseY(vent) - vent.height * this.height;
  }

  private volcanicEventIntensity(): number {
    if (this.volcanicEventTimer <= 0) return 0;
    const progress = 1 - this.volcanicEventTimer / this.volcanicEventDuration;
    return Math.sin(this.clamp(progress, 0, 1) * Math.PI) ** 0.72;
  }

  private intermittentEmitterPulse(id: string, frame: number): number {
    const seed = this.hashStringToUnit(id);
    const period = 180 + seed * 260;
    const width = 12 + seed * 18;
    const phase = (frame + seed * period * 7.3) % period;
    if (phase > width) return 0;
    const envelope = Math.sin((phase / width) * Math.PI);
    const flicker = 0.82 + Math.sin(frame * 0.19 + seed * 17) * 0.18;
    return envelope * flicker;
  }

  private hashStringToUnit(value: string): number {
    let hash = 2166136261;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return ((hash >>> 0) % 10000) / 10000;
  }

  private clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
  }

  private randomBetween(min: number, max: number): number {
    return min + (max - min) * Math.random();
  }

  private wrapAngle(angle: number): number {
    const fullTurn = Math.PI * 2;
    const wrapped = angle % fullTurn;
    return wrapped < 0 ? wrapped + fullTurn : wrapped;
  }

  private smoothstep(edge0: number, edge1: number, value: number): number {
    const t = this.clamp((value - edge0) / Math.max(0.0001, edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  private seededNoise(seed: number): number {
    const value = (Math.sin(seed * 12.9898) * 43758.5453) % 1;
    return value < 0 ? value + 1 : value;
  }

  private rebuildSubstrateSurfaceCache(): void {
    const samples = Math.max(2, Math.ceil(this.width / 4) + 1);
    this.substrateSurfaceCache = new Float32Array(samples);
    for (let i = 0; i < samples; i += 1) {
      this.substrateSurfaceCache[i] = this.computeSubstrateSurfaceY((i / (samples - 1)) * this.width);
    }
  }

  private resizePopulationBuffer(): void {
    if (!this.populationCtx) return;

    const targetLongestSide = 980;
    const longestSide = Math.max(1, this.width, this.height);
    this.populationScale = this.clamp(targetLongestSide / longestSide, 0.44, 1);
    const bufferWidth = Math.max(1, Math.ceil(this.width * this.populationScale));
    const bufferHeight = Math.max(1, Math.ceil(this.height * this.populationScale));
    this.populationCanvas.width = bufferWidth;
    this.populationCanvas.height = bufferHeight;
    this.populationImageData = this.populationCtx.createImageData(bufferWidth, bufferHeight);
  }

  private substrateSurfaceY(x: number): number {
    if (this.isImageBackgroundEnvironment()) return this.imageBackgroundSubstrateSurfaceY(x);
    if (this.substrateSurfaceCache.length < 2) return this.computeSubstrateSurfaceY(x);

    const fx = this.clamp((x / Math.max(1, this.width)) * (this.substrateSurfaceCache.length - 1), 0, this.substrateSurfaceCache.length - 1);
    const left = Math.floor(fx);
    const right = Math.min(this.substrateSurfaceCache.length - 1, left + 1);
    const t = fx - left;
    return this.substrateSurfaceCache[left] * (1 - t) + this.substrateSurfaceCache[right] * t;
  }

  private computeSubstrateSurfaceY(x: number): number {
    const floorTop = this.height * 0.69;
    const nx = x / Math.max(1, this.width);
    const centralBasin = Math.exp(-((nx - 0.51) ** 2) / 0.014) * 46;
    const leftPocket = Math.exp(-((nx - 0.18) ** 2) / 0.005) * 28;
    const rightPocket = Math.exp(-((nx - 0.79) ** 2) / 0.0065) * 34;
    const midPocket = Math.exp(-((nx - 0.63) ** 2) / 0.0038) * 17;
    const leftRidge = -Math.exp(-((nx - 0.3) ** 2) / 0.003) * 36;
    const centerRidge = -Math.exp(-((nx - 0.43) ** 2) / 0.004) * 22;
    const rightRidge = -Math.exp(-((nx - 0.7) ** 2) / 0.0038) * 32;
    const shelf =
      -Math.exp(-((nx - 0.09) ** 2) / 0.01) * 16 -
      Math.exp(-((nx - 0.9) ** 2) / 0.012) * 18 -
      Math.exp(-((nx - 0.55) ** 2) / 0.0022) * 12;
    const roughness = Math.sin(x * 0.014) * 8 + Math.cos(x * 0.031) * 9 + Math.sin(x * 0.0065) * 14 + Math.sin(x * 0.067) * 3;
    const surface = floorTop + centralBasin + leftPocket + rightPocket + midPocket + leftRidge + centerRidge + rightRidge + shelf + roughness + 2;
    return this.clamp(surface, this.height * 0.655, this.height * 0.91);
  }

  private imageBackgroundSubstrateSurfaceY(x: number): number {
    const fit = this.imageBackgroundFit();
    const normalizedX = this.clamp((x - fit.x) / Math.max(1, fit.width), 0, 1);
    const profile = this.activeImageEnvironment().terrainProfile;
    let left = profile[0];
    let right = profile[profile.length - 1];

    for (let index = 0; index < profile.length - 1; index += 1) {
      const current = profile[index];
      const next = profile[index + 1];
      if (normalizedX >= current.x && normalizedX <= next.x) {
        left = current;
        right = next;
        break;
      }
    }

    const span = Math.max(0.0001, right.x - left.x);
    const t = this.smoothstep(0, 1, (normalizedX - left.x) / span);
    const terrainY = left.y + (right.y - left.y) * t;
    const microContour =
      Math.sin(normalizedX * Math.PI * 18) * fit.height * 0.004 +
      Math.sin(normalizedX * Math.PI * 43 + 0.8) * fit.height * 0.002;
    return this.clamp(fit.y + terrainY * fit.height + microContour, this.height * 0.54, this.height * 0.94);
  }
}
