export const GRID_WIDTH = 160;
export const GRID_HEIGHT = 90;

export type BiomeType = "normal" | "desert" | "toxic" | "ocean" | "cold";
export type BodyPlan = "blob" | "dart" | "worm" | "disc" | "spiky" | "crescent";

export type GenomeTrait =
  | "photosynthesis"
  | "nutrientUptake"
  | "movementSpeed"
  | "chemotaxis"
  | "toxinResistance"
  | "heatTolerance"
  | "coldTolerance"
  | "reproductionSpeed"
  | "reproductionThreshold"
  | "mutationRate"
  | "dormancy"
  | "cooperation";

export type Genome = Record<GenomeTrait, number>;

export interface Tile {
  nutrient: number;
  toxin: number;
  temperature: number;
  light: number;
  biome: BiomeType;
}

export interface Species {
  id: number;
  name: string;
  bodyPlan: BodyPlan;
  color: string;
  swimStyle: "drift" | "burst" | "wriggle" | "float" | "twitch";
  tendency: string;
  genomeBias: Partial<Genome>;
}

export interface Organism {
  id: number;
  x: number;
  y: number;
  energy: number;
  age: number;
  generation: number;
  lineageId: number;
  speciesId: number;
  color: string;
  genome: Genome;
  dormancy: number;
  heading: number;
  swimPhase: number;
}

export interface FoodParticle {
  id: number;
  x: number;
  y: number;
  energy: number;
  age: number;
  drift: number;
  size: number;
}

export interface DeathMarker {
  x: number;
  y: number;
  color: string;
  age: number;
  cause: "energy" | "age";
}

export type Vent = {
  id: number;
  x: number;
  y: number;
  radius: number;
  activity: number;
  targetActivity: number;
  pulseTimer: number;
  pulseStrength: number;
  phase: number;
};

export type FlowField = {
  width: number;
  height: number;
  vx: Float32Array;
  vy: Float32Array;
};

export type FoodKind = "floaty" | "dense";

export type ChemicalParticle = {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  energy: number;
  size: number;
  kind: FoodKind;
  buoyancy: number;
  settlingSpeed: number;
  flowCoupling: number;
  settled: boolean;
};

export type DepositCell = {
  amount: number;
};

export type UpgradeType = "movement" | "rhythmicBeating" | "carnivorous" | "cellWall" | "lyticBreach" | "parasitism";

export type UpgradeParticle = {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  type: UpgradeType;
  color: string;
  radius: number;
  claimed: boolean;
};

export type Flagellum = {
  // Body-relative attachment angle on the membrane. Propulsion is applied opposite this vector.
  angle: number;
  force: number;
};

export type MovementPulseMode = "synchronous" | "pattern";

export type MovementTrait = {
  flagella: Flagellum[];
  interval: number;
  cooldown: number;
  mutationRate: number;
  impulseFlash: number;
  rhythmicBeating?: {
    enabled: true;
  };
  pulseMode: MovementPulseMode;
  pulsePattern: number[];
  patternIndex: number;
  headingOffset: number;
  headingDrift: number;
  pulseJitter: number;
  tumbleChance: number;
  tumbleStrength: number;
};

export type CarnivorousTrait = {
  enabled: true;
  level: number;
  costMultiplier: number;
};

export type CellWallTrait = {
  level: number;
  costMultiplier: number;
};

export type LyticBreachTrait = {
  level: number;
  costMultiplier: number;
};

export type ColorGenome = {
  r: number;
  g: number;
  b: number;
};

export type CellFeatures = {
  movement?: MovementTrait;
  carnivorous?: CarnivorousTrait;
  cellWall?: CellWallTrait;
  lyticBreach?: LyticBreachTrait;
};

export type ProtocellMorphology = {
  roughness: number;
  compactness: number;
  elongation: number;
  asymmetry: number;
  spikiness: number;
  surfaceArea: number;
  drag: number;
  stability: number;
  captureRadius: number;
  sinkRate: number;
  flowCoupling: number;
  feedingEfficiency: number;
  divisionCostMultiplier: number;
  maintenanceMultiplier: number;
  swimmingEfficiency: number;
  turningEfficiency: number;
  contactFactor: number;
};

export type Protocell = {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  orientation: number;
  angularVelocity: number;
  size: number;
  baseSize: number;
  buoyancy: number;
  energy: number;
  maxEnergy: number;
  energyUnitsConsumed: number;
  foodCount: number;
  foodEatenSinceDivision: number;
  generation: number;
  lineageId: number;
  speciesId: string;
  colorGenome: ColorGenome;
  parasiteLevel: number;
  parasiteResistance: number;
  membrane: number[];
  morphology: ProtocellMorphology;
  features: CellFeatures;
};

export type CellSnapshot = {
  id: number;
  lineageId: number;
  speciesId: string;
  speciesName: string;
  parentSpeciesId?: string;
  parentSpeciesName?: string;
  speciesPopulation: number;
  speciesFeatures: string[];
  speciesIsDominant: boolean;
  colorGenome: ColorGenome;
  generation: number;
  size: number;
  energy: number;
  maxEnergy: number;
  foodCount: number;
  foodEatenSinceDivision: number;
  metabolismCost: number;
  speed: number;
  buoyancy: number;
  sinkRate: number;
  features: string[];
  carnivorous?: {
    level: number;
    costMultiplier: number;
    energyCostFactor: number;
    maintenanceCost: number;
    divisionMultiplier: number;
  };
  cellWall?: {
    level: number;
    divisionCost: number;
    maintenanceCost: number;
    costMultiplier: number;
  };
  lyticBreach?: {
    level: number;
    divisionCost: number;
    maintenanceCost: number;
    costMultiplier: number;
  };
  parasitism?: {
    level: number;
    resistance: number;
    siphonRate: number;
    maintenanceCost: number;
    divisionCost: number;
  };
  status: "live" | "dead" | "lost";
  movement?: {
    direction: number;
    force: number;
    interval: number;
    cooldown: number;
    flagella: number;
    rhythmicBeating: boolean;
    pulseMode: MovementPulseMode;
    patternLength: number;
    patternIndex: number;
    pulsePattern: number[];
    headingOffset: number;
    headingDrift: number;
    pulseJitter: number;
    tumbleChance: number;
    tumbleStrength: number;
  };
  morphology?: {
    roughness: number;
    compactness: number;
    elongation: number;
    asymmetry: number;
    spikiness: number;
    surfaceArea: number;
    drag: number;
    sinkRate: number;
    flowCoupling: number;
    feedingEfficiency: number;
    divisionCostMultiplier: number;
    maintenanceMultiplier: number;
    swimmingEfficiency: number;
    turningEfficiency: number;
    contactFactor: number;
  };
  local?: {
    flowMagnitude: number;
    nearbyFood: number;
    depositAmount: number;
    hazeEnergy: number;
    habitatKind?: string;
    habitatId?: string;
  };
};

export type SpyglassSnapshotState = {
  mode: "hidden" | "hover" | "pinned";
  snapshot: CellSnapshot | null;
  x: number;
  y: number;
};

export type WorldEventType = "calm" | "nutrient bloom" | "toxin spill" | "heat wave" | "cold snap" | "famine";

export interface WorldEvent {
  type: WorldEventType;
  ticksRemaining: number;
  x: number;
  y: number;
  radius: number;
  intensity: number;
}

export interface SimulationStats {
  population: number;
  livingLineages: number;
  livingSpecies: number;
  highestGeneration: number;
  births: number;
  deaths: number;
  dominantLineage: string;
  dominantSpecies: string;
  foodLevel: number;
  currentEvent: WorldEventType;
}

export interface SaveState {
  world: Tile[];
  organisms: Organism[];
  foodParticles?: FoodParticle[];
  selectedGenome: Genome;
  selectedSpeciesId?: number;
  speciesCount?: number;
  stats: Pick<SimulationStats, "births" | "deaths">;
  nextId: number;
  nextLineageId: number;
  event: WorldEvent;
}

export interface OrganismInspection {
  organism: Organism;
  species: Species;
  tile: Tile;
  nearestFoodDistance: number | null;
  strongestTraits: Array<{ trait: GenomeTrait; value: number }>;
}
