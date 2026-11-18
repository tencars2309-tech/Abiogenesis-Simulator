import {
  type DepositCell,
  type FoodKind,
  type ChemicalParticle,
  type CarnivorousTrait,
  type CellSnapshot,
  type CellFeatures,
  type ColorGenome,
  type Flagellum,
  type FlowField,
  type MovementTrait,
  type Protocell,
  type ProtocellMorphology,
  type SpyglassSnapshotState,
  type UpgradeParticle,
  type Vent as FlowVent
} from "./types";
import type {
  AbiogenesisRenderSnapshot,
  EnvironmentVariantId,
  AbiogenesisSettings as SnapshotSettings,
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
import { CLASSIC_EDDY_ZONES, CLASSIC_TERRAIN_FEATURES, CLASSIC_VENTS, classicFloorY } from "./world/classicGeometry";
import {
  BASIN_VENT_MAP_ENVIRONMENT,
  CAVERN_VENT_MAP_ENVIRONMENT,
  ECOLOGY_VENT_MAP_ENVIRONMENT,
  IMAGE_BACKGROUND_ENVIRONMENT,
  STRATA_VENT_MAP_ENVIRONMENT,
  type ImageBackgroundEnvironmentDefinition
} from "./variants/imageBackgroundEnvironment/environment";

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

// Classic geometry comes from the shared module (WP-10) so drawing matches physics.
const VENTS: VentGeometry[] = CLASSIC_VENTS.map((vent) => ({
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

const TERRAIN_FEATURES: readonly TerrainFeature[] = CLASSIC_TERRAIN_FEATURES;

const EDDY_ZONES: readonly EddyZone[] = CLASSIC_EDDY_ZONES;

const MOVEMENT_COLOR = "#ffb45f";
const RHYTHMIC_MOVEMENT_COLOR = "#63d8ff";
const MEMBRANE_POINT_COUNT = 16;
const MIN_FLAGELLUM_FORCE = 0.01;
const MAX_FLAGELLUM_FORCE = 0.4;
const MAX_PULSE_PATTERN_LENGTH = 20;
const DEFAULT_PROTOCELL_BUOYANCY = 0.5;
const MIN_PROTOCELL_SINK_RATE = 0.035;
const MAX_PROTOCELL_SINK_RATE = 0.21;
const ENABLE_IMAGE_BACKGROUND_ANCHOR_DEBUG = false;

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
  private chemicalParticles: ChemicalParticle[] = [];
  private readonly depositCellCount = 160;
  private readonly freshFoodTicks = 240;
  private readonly foodWeightTransitionTicks = 420;
  private depositCells: DepositCell[] = Array.from({ length: this.depositCellCount }, () => ({ amount: 0 }));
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
  private nextProtocellLineageId = 1;
  private upgradeParticles: UpgradeParticle[] = [];
  private readonly founderProtocellSize = 3.7;
  private readonly minProtocellSize = 2.25;
  private readonly maxProtocellSize = 7.4;
  private readonly protocellGrowthStep = 1.1;
  private readonly replicationFoodTarget = 3;
  private readonly founderProtocellEnergy = 3;
  private readonly maxProtocellEnergy = 6;
  private readonly passiveEnergyDecay = 1 / (60 * 60 * 5);
  private readonly movementImpulseScale = 18;
  private detailedProtocellRenderLimit = 1200;
  private simpleProtocellRenderLimit = 4_000;
  private readonly populationCanvas = document.createElement("canvas");
  private populationCtx: CanvasRenderingContext2D | null = null;
  private populationImageData: ImageData | null = null;
  private populationScale = 1;
  private readonly colorCache = new Map<string, { r: number; g: number; b: number }>();
  private readonly spyglassFlowScratch = { vx: 0, vy: 0 };
  private showFlowDebug = false;
  private readonly volcanicEventDuration = 250;
  private readonly volcanicEventTimer = 0;
  private readonly oceanSwell = 0.34;
  private readonly oceanSwellPhase = Math.random() * Math.PI * 2;
  private flowFrame = 0;
  private readonly bottomCurrentStrength = 1;
  private readonly eddyStrength = 1;
  private readonly ventOutput = 1;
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

  constructor(private canvas: HTMLCanvasElement) {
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
    this.resetRenderState();
    this.drawImageEnvironmentBackground(frame);
    this.resetRenderState();
    this.drawChemicalParticles(frame);
    this.resetRenderState();
    if (!this.simpleEntityRenderMode) {
      this.drawFoodDeposits(frame);
      this.resetRenderState();
      this.drawUpgradeParticles(frame);
      this.resetRenderState();
    }
    this.drawProtocells(frame);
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

  private sampleFlow(x: number, y: number): { vx: number; vy: number } {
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

  private depositIndexForX(x: number): number {
    return Math.floor(this.clamp((x / Math.max(1, this.width)) * this.depositCellCount, 0, this.depositCellCount - 1));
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

    for (const protocell of protocells) consider(protocell);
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

  private acquireMovement(features: CellFeatures): CellFeatures {
    return {
      ...this.cloneFeatures(features),
      movement: this.createInitialMovementTrait()
    };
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

  private normalizeFlagellum(flagellum: Partial<Flagellum>): Flagellum {
    return {
      angle: this.wrapAngle(Number.isFinite(flagellum.angle) ? flagellum.angle! : Math.random() * Math.PI * 2),
      force: this.clamp(Number.isFinite(flagellum.force) ? flagellum.force! : 0.25, MIN_FLAGELLUM_FORCE, MAX_FLAGELLUM_FORCE)
    };
  }

  private normalizePulsePattern(pattern: number[] | undefined, flagellaCount: number): number[] {
    if (flagellaCount <= 0) return [];
    if (!Array.isArray(pattern) || pattern.length === 0) return [0];

    return pattern.slice(0, MAX_PULSE_PATTERN_LENGTH).map((entry) => {
      const index = Math.floor(Number.isFinite(entry) ? entry : 0);
      return this.clamp(index, 0, flagellaCount - 1);
    });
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

  private colorGenomeToHex(input: unknown, lineageSeed?: unknown): string {
    const color = this.cloneColorGenome(input, lineageSeed);
    return `#${this.byteToHex(color.r)}${this.byteToHex(color.g)}${this.byteToHex(color.b)}`;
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
    this.colorCache.set(hex, rgb);
    return rgb;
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
    protocell.colorGenome = this.cloneColorGenome(protocell.colorGenome, protocell.lineageId);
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

    return {
      x: (this.width - width) * 0.5,
      y: (this.height - height) * 0.5,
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
    this.loggedImageBackgroundDiagnostics.add(key);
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
    if (!path || this.failedBackgroundImages.has(path)) return null;

    const cached = this.backgroundImages.get(path);
    if (cached) return cached;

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
    this.ctx.save();
    this.ctx.globalAlpha = this.isEnvironmentVariant("deepSeaVentVisuals")
      ? 0.012 + this.oceanSwell * 0.022
      : 0.035 + this.oceanSwell * 0.055;
    this.ctx.strokeStyle = "#dffff6";
    this.ctx.lineWidth = 1 + this.oceanSwell * 0.45;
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
    const count = deepSea ? 150 : 230;
    for (let i = 0; i < count; i += 1) {
      const speed = 0.018 + (i % 9) * 0.006;
      const x = (i * 83 + Math.sin(frame * speed + i) * 18 + frame * 0.028) % this.width;
      const y = (i * 47 + frame * (0.018 + (i % 5) * 0.005)) % (this.height * 0.78);
      const depth = y / this.height;
      const radius = 0.45 + (i % 4) * 0.22;
      this.ctx.globalAlpha = deepSea ? 0.018 + (1 - depth) * 0.035 : 0.04 + (1 - depth) * 0.07;
      this.ctx.fillStyle = deepSea ? (i % 11 === 0 ? "#80ffd4" : "#7fc0c8") : i % 13 === 0 ? "#9bffe7" : "#e4fff9";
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
      this.snapshotSettings?.environmentVariant === "deepSeaVentVisuals" ||
      this.snapshotSettings?.environmentVariant === "basinVentMap" ||
      this.snapshotSettings?.environmentVariant === "ecologyVentMap" ||
      this.snapshotSettings?.environmentVariant === "cavernVentMap" ||
      this.snapshotSettings?.environmentVariant === "strataVentMap"
    );
  }

  private activeVentGeometries(): readonly VentGeometry[] {
    if (this.isImageBackgroundEnvironment()) return this.activeImageEnvironment().vents.map((vent) => ({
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

  private drawBottomSeeps(frame: number): void {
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
        shimmer.addColorStop(0, `rgba(116, 255, 162, ${0.02 + pulse * 0.035})`);
        shimmer.addColorStop(0.58, `rgba(90, 210, 170, ${0.01 + pulse * 0.018})`);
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
        glow.addColorStop(0, `rgba(151, 255, 128, ${0.045 + pulse * 0.05})`);
        glow.addColorStop(1, "rgba(151, 255, 128, 0)");
        this.ctx.fillStyle = glow;
        this.ctx.beginPath();
        this.ctx.arc(seep.x, seep.y, seep.spread * 1.2, 0, Math.PI * 2);
        this.ctx.fill();
        this.ctx.globalAlpha = 0.28 + pulse * 0.16;
        this.ctx.fillStyle = "#96ff7c";
        this.ctx.fillRect(Math.round(seep.x), Math.round(seep.y), 1, 1);
        this.ctx.restore();
      }
    }
    this.ctx.restore();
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

  private drawChemicalHaze(frame: number): void {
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
        const alpha = this.clamp(Math.log1p(energy) * 0.018 * opacity * shimmer, 0, 0.075);
        if (alpha <= 0.003) continue;
        this.ctx.fillStyle = `rgba(105, 255, 177, ${alpha})`;
        this.ctx.fillRect(gx * cellW, y, cellW * step + 1, cellH * step + 1);
      }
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

  private drawVentSpew(frame: number): void {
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
      const speckCount = Math.ceil(5 + activity * 4 + eventBoost * 24 + output * 2.6);

      for (let speck = 0; speck < speckCount; speck += 1) {
        const openingIndex = speck % vent.openings;
        const openingOffset = (openingIndex - (vent.openings - 1) / 2) * vent.width * this.width * 0.42;
        const t = (frame * (0.012 + activity * 0.002) + speck * 0.173 + index * 0.291) % 1;
        const sideDrift = Math.sin(frame * 0.018 + speck * 1.7 + index) * plumeWidth * (0.2 + t * 0.85);
        const swellDrift = Math.sin(this.oceanSwellPhase + t * 2.6) * this.width * this.oceanSwell * 0.012 * t;
        const x = Math.round(baseX + openingOffset * (1 - t * 0.25) + vent.direction * this.width * 0.07 * t + sideDrift + swellDrift);
        const y = Math.round(baseY - plumeHeight * t + Math.sin(frame * 0.026 + speck) * 1.4);
        const alpha = this.clamp((0.22 + activity * 0.16 + eventBoost * 0.38) * (1 - t * 0.68), 0.08, 0.78);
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

  private drawFoodClouds(frame: number): void {
    if (this.snapshotFoodClouds.length === 0) return;

    const speckleCap = Math.max(0, Math.floor(this.snapshotSettings?.foodCloudVisualSpeckles ?? 12));
    this.ctx.save();

    for (const cloud of this.snapshotFoodClouds) {
      const radius = Math.max(5, cloud.radius);
      const density = this.clamp(cloud.density, 0, 2.4);
      const massGlow = this.clamp(Math.log1p(cloud.energy) / 5.8, 0, 1.25);
      const alpha =
        cloud.kind === "sedimentCloud"
          ? this.clamp(0.055 + density * 0.075 + massGlow * 0.035, 0.055, 0.26)
          : cloud.kind === "mixedCloud"
            ? this.clamp(0.065 + density * 0.082 + massGlow * 0.045, 0.06, 0.3)
            : this.clamp(0.075 + density * 0.095 + massGlow * 0.055, 0.07, 0.34);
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

  private ventVisualScale(): number {
    return this.clamp(0.72 + Math.sqrt(Math.max(0, this.ventOutput)) * 0.28, 0.35, 2.1);
  }

  private ventBaseY(vent: VentGeometry): number {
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
    return classicFloorY(x, this.width, this.height);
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
