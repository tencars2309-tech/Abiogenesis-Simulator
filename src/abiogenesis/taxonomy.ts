import type {
  AbiogenesisSettings,
  AbiogenesisState,
  CellFeatureKind,
  Protocell,
  SpeciesId,
  SpeciesRecord,
  TankHistoryEvent,
  TraitVector
} from "./state";

const FOUNDER_SPECIES_ID = "species_0";
const DOMINANT_FRACTION_THRESHOLD = 0.25;
const PREDATION_MILESTONES = [25, 100, 500, 1000];
const COLOR_NAMES = ["Pale", "Amber", "Crimson", "Blue", "Violet", "Teal", "Silver", "Gold"];
const SPECIES_COLORS = ["#b8fff0", "#ffb45f", "#d83a7c", "#8fd4ff", "#b68cff", "#80f0bd", "#d7fff7", "#f8df72"];

type SpeciesOriginReason = SpeciesRecord["originReason"];
type SpeciesAggregation = {
  count: number;
  energy: number;
  size: number;
  generation: number;
  complexity: number;
};

export function ensureTaxonomyState(state: AbiogenesisState, settings: AbiogenesisSettings): void {
  state.species ??= {};
  state.historyEvents ??= [];
  state.counters.nextSpeciesIndex ??= 1;
  state.counters.nextHistoryEventId ??= 1;

  if (!state.species[FOUNDER_SPECIES_ID]) {
    state.species[FOUNDER_SPECIES_ID] = createSpeciesRecord({
      id: FOUNDER_SPECIES_ID,
      parentSpeciesId: undefined,
      reason: "founder",
      cell: undefined,
      traits: defaultFounderTraits(),
      state,
      settings
    });
  }

  for (const cell of state.protocells) {
    if (!cell.speciesId || !state.species[cell.speciesId]) cell.speciesId = FOUNDER_SPECIES_ID;
  }
}

export function founderSpeciesId(): SpeciesId {
  return FOUNDER_SPECIES_ID;
}

export function extractTraitVector(cell: Protocell): TraitVector {
  const movement = cell.features.movement;
  const averageMovementForce = movement?.flagella.length
    ? movement.flagella.reduce((total, flagellum) => total + flagellum.force, 0) / movement.flagella.length
    : 0;

  return {
    size: clamp(cell.baseSize / 8, 0, 2),
    buoyancy: clamp(cell.buoyancy, 0, 1),
    roughness: clamp(cell.morphology.roughness, 0, 1),
    compactness: clamp(cell.morphology.compactness, 0, 1),
    elongation: clamp(cell.morphology.elongation, 0, 1),
    asymmetry: clamp(cell.morphology.asymmetry ?? 0, 0, 1),
    spikiness: clamp(cell.morphology.spikiness ?? 0, 0, 1),
    surfaceArea: clamp((cell.morphology.surfaceArea ?? 1) - 1, 0, 1),
    sinkRate: clamp(cell.morphology.sinkRate / 0.15, 0, 2),
    flowCoupling: clamp(cell.morphology.flowCoupling / 0.05, 0, 2),
    captureEfficiency: clamp(cell.morphology.feedingEfficiency ?? cell.morphology.captureRadius / Math.max(1, cell.baseSize * 1.45), 0, 2),
    hasMovement: movement ? 1 : 0,
    hasCarnivory: cell.features.carnivorous ? 1 : 0,
    carnivoryLevel: cell.features.carnivorous ? clamp((cell.features.carnivorous.level ?? 1) / 5, 0, 2) : 0,
    parasiteLevel: clamp((cell.parasiteLevel ?? 0) / 3, 0, 2),
    parasiteResistance: clamp((cell.parasiteResistance ?? 0) / 3, 0, 2),
    hasRhythmicBeating: movement?.rhythmicBeating?.enabled ? 1 : 0,
    movementForce: clamp(averageMovementForce / 0.4, 0, 2),
    movementInterval: movement ? clamp(1 - movement.interval / 600, 0, 1) : 0
  };
}

export function traitDistance(a: TraitVector, b: TraitVector): number {
  return (
    Math.abs(a.size - b.size) * 1 +
    Math.abs(a.buoyancy - b.buoyancy) * 0.6 +
    Math.abs(a.roughness - b.roughness) * 0.8 +
    Math.abs(a.compactness - b.compactness) * 0.8 +
    Math.abs(a.elongation - b.elongation) * 0.6 +
    Math.abs((a.asymmetry ?? 0) - (b.asymmetry ?? 0)) * 0.65 +
    Math.abs((a.spikiness ?? 0) - (b.spikiness ?? 0)) * 0.85 +
    Math.abs((a.surfaceArea ?? 0) - (b.surfaceArea ?? 0)) * 0.45 +
    Math.abs(a.sinkRate - b.sinkRate) * 0.8 +
    Math.abs(a.flowCoupling - b.flowCoupling) * 0.8 +
    Math.abs(a.captureEfficiency - b.captureEfficiency) * 0.8 +
    Math.abs(a.hasMovement - b.hasMovement) * 2 +
    Math.abs(a.hasCarnivory - b.hasCarnivory) * 3 +
    Math.abs((a.carnivoryLevel ?? 0) - (b.carnivoryLevel ?? 0)) * 1.2 +
    Math.abs((a.parasiteLevel ?? 0) - (b.parasiteLevel ?? 0)) * 2.2 +
    Math.abs((a.parasiteResistance ?? 0) - (b.parasiteResistance ?? 0)) * 0.9 +
    Math.abs((a.hasRhythmicBeating ?? 0) - (b.hasRhythmicBeating ?? 0)) * 1.4 +
    Math.abs((a.movementForce ?? 0) - (b.movementForce ?? 0)) * 0.7 +
    Math.abs((a.movementInterval ?? 0) - (b.movementInterval ?? 0)) * 0.45
  );
}

export function assignFounderSpecies(cell: Protocell, state: AbiogenesisState, settings: AbiogenesisSettings): void {
  ensureTaxonomyState(state, settings);
  cell.speciesId = FOUNDER_SPECIES_ID;
  const founder = state.species[FOUNDER_SPECIES_ID];
  if (founder.population === 0 && founder.peakPopulation === 0) {
    founder.prototypeTraits = extractTraitVector(cell);
    founder.features = featureList(cell);
    founder.name = createSpeciesName(founder.prototypeTraits, founder.features, founder.id);
  }
}

export function maybeAssignDaughterSpecies(
  state: AbiogenesisState,
  settings: AbiogenesisSettings,
  parent: Protocell,
  daughter: Protocell,
  jump: { feature: CellFeatureKind; gained: boolean } | null
): void {
  ensureTaxonomyState(state, settings);
  const parentSpeciesId = parent.speciesId || FOUNDER_SPECIES_ID;
  const parentSpecies = state.species[parentSpeciesId] ?? state.species[FOUNDER_SPECIES_ID];
  daughter.speciesId = parentSpecies.id;

  const traits = extractTraitVector(daughter);
  const gainedMovement = jump?.gained && jump.feature === "movement" && parentSpecies.prototypeTraits.hasMovement === 0;
  const gainedCarnivory = jump?.gained && jump.feature === "carnivorous" && parentSpecies.prototypeTraits.hasCarnivory === 0;
  const gainedRhythm = jump?.gained && jump.feature === "rhythmicBeating" && (parentSpecies.prototypeTraits.hasRhythmicBeating ?? 0) === 0;
  const gainedParasitism = jump?.gained && jump.feature === "parasitism" && (parentSpecies.prototypeTraits.parasiteLevel ?? 0) === 0;
  const distance = traitDistance(traits, parentSpecies.prototypeTraits);
  const traitDiverged =
    distance > settings.speciesDivergenceThreshold &&
    daughter.generation >= parentSpecies.createdAtGeneration + 3 &&
    parentSpecies.peakPopulation >= 6;

  if (!gainedMovement && !gainedCarnivory && !gainedRhythm && !gainedParasitism && !traitDiverged) return;

  const reason: SpeciesOriginReason = gainedMovement || gainedCarnivory || gainedRhythm || gainedParasitism ? "innovation" : "traitDivergence";
  const species = createSpeciesRecord({
    id: nextSpeciesId(state),
    parentSpeciesId: parentSpecies.id,
    reason,
    cell: daughter,
    traits,
    state,
    settings
  });
  state.species[species.id] = species;
  parentSpecies.relationships.descendants.push(species.id);
  daughter.speciesId = species.id;

  addHistoryEvent(state, settings, {
    timeYears: state.elapsedTicks,
    type: "species_origin",
    speciesId: species.id,
    relatedSpeciesId: parentSpecies.id,
    title: `New species emerged: ${species.name}`,
    description: `${species.name} split from ${parentSpecies.name}.`,
    data: { reason, generation: daughter.generation, traitDistance: Number(distance.toFixed(3)) }
  });

  if (gainedMovement || gainedCarnivory || gainedParasitism) {
    const innovation = gainedMovement ? "Movement" : gainedCarnivory ? "Carnivory" : "Parasitism";
    addHistoryEvent(state, settings, {
      timeYears: state.elapsedTicks,
      type: "innovation_acquired",
      speciesId: species.id,
      title: `${innovation} appeared in ${species.name}`,
      description: `${species.name} acquired ${innovation.toLowerCase()} as a heritable feature.`,
      data: { generation: daughter.generation }
    });
  }
}

export function updateSpeciesStats(state: AbiogenesisState, settings: AbiogenesisSettings): void {
  ensureTaxonomyState(state, settings);
  if (state.elapsedTicks % settings.speciesStatsUpdateInterval > 0) return;

  const aggregates: Record<SpeciesId, SpeciesAggregation> = {};
  for (const cell of state.protocells) {
    if (!cell.speciesId || !state.species[cell.speciesId]) cell.speciesId = FOUNDER_SPECIES_ID;
    const bucket = aggregates[cell.speciesId] ?? { count: 0, energy: 0, size: 0, generation: 0, complexity: 0 };
    bucket.count += 1;
    bucket.energy += cell.energy;
    bucket.size += cell.size;
    bucket.generation += cell.generation;
    bucket.complexity += cellComplexity(cell);
    aggregates[cell.speciesId] = bucket;
  }

  const population = Math.max(1, state.protocells.length);
  let dominantSpeciesId: SpeciesId | undefined;
  let dominantCount = 0;

  for (const species of Object.values(state.species)) {
    const aggregate = aggregates[species.id];
    const count = aggregate?.count ?? 0;
    species.population = count;
    species.peakPopulation = Math.max(species.peakPopulation, count);
    species.currentFraction = count / population;

    if (count > 0 && aggregate) {
      species.lastSeenTimeYears = state.elapsedTicks;
      species.extinct = false;
      species.extinctAtTimeYears = undefined;
      species.stats.avgEnergy = aggregate.energy / count;
      species.stats.avgSize = aggregate.size / count;
      species.stats.avgGeneration = aggregate.generation / count;
      species.stats.avgComplexity = aggregate.complexity / count;
    } else if (!species.extinct && state.elapsedTicks - species.lastSeenTimeYears >= settings.speciesExtinctionGraceTicks) {
      species.extinct = true;
      species.extinctAtTimeYears = state.elapsedTicks;
      addHistoryEvent(state, settings, {
        timeYears: state.elapsedTicks,
        type: "species_extinct",
        speciesId: species.id,
        title: `Species went extinct: ${species.name}`,
        description: `${species.name} disappeared from the tank.`,
        data: { peakPopulation: species.peakPopulation }
      });
    }

    if (count > dominantCount) {
      dominantCount = count;
      dominantSpeciesId = species.id;
    }
  }

  const dominantFraction = dominantCount / population;
  if (dominantSpeciesId && dominantSpeciesId !== state.dominantSpeciesId && dominantFraction >= DOMINANT_FRACTION_THRESHOLD) {
    const dominant = state.species[dominantSpeciesId];
    state.dominantSpeciesId = dominantSpeciesId;
    addHistoryEvent(state, settings, {
      timeYears: state.elapsedTicks,
      type: "species_dominant",
      speciesId: dominantSpeciesId,
      title: `${dominant.name} became dominant`,
      description: `${dominant.name} now represents ${Math.round(dominantFraction * 100)}% of live protocells.`,
      data: { population: dominantCount, fraction: Number(dominantFraction.toFixed(3)) }
    });
  } else if (dominantSpeciesId) {
    state.dominantSpeciesId = dominantSpeciesId;
  }
}

export function recordSpeciesPredation(
  state: AbiogenesisState,
  settings: AbiogenesisSettings,
  predator: Protocell,
  prey: Protocell
): void {
  ensureTaxonomyState(state, settings);
  const predatorSpecies = state.species[predator.speciesId || FOUNDER_SPECIES_ID];
  const preySpecies = state.species[prey.speciesId || FOUNDER_SPECIES_ID];
  if (!predatorSpecies || !preySpecies) return;

  const previous = predatorSpecies.relationships.preyConsumed[preySpecies.id] ?? 0;
  const next = previous + 1;
  predatorSpecies.relationships.preyConsumed[preySpecies.id] = next;
  preySpecies.relationships.eatenBy[predatorSpecies.id] = (preySpecies.relationships.eatenBy[predatorSpecies.id] ?? 0) + 1;

  if (previous === 0) {
    addHistoryEvent(state, settings, {
      timeYears: state.elapsedTicks,
      type: "first_predation",
      speciesId: predatorSpecies.id,
      relatedSpeciesId: preySpecies.id,
      title: `${predatorSpecies.name} first consumed ${preySpecies.name}`,
      description: `${predatorSpecies.name} established a predator-prey relationship with ${preySpecies.name}.`,
      data: { count: next }
    });
    return;
  }

  if (PREDATION_MILESTONES.includes(next)) {
    addHistoryEvent(state, settings, {
      timeYears: state.elapsedTicks,
      type: "predation_milestone",
      speciesId: predatorSpecies.id,
      relatedSpeciesId: preySpecies.id,
      title: `${predatorSpecies.name} has consumed ${next} ${preySpecies.name}`,
      description: `Predation pressure from ${predatorSpecies.name} on ${preySpecies.name} reached ${next} kills.`,
      data: { count: next }
    });
  }
}

export function recordArmsRaceEvent(
  state: AbiogenesisState,
  settings: AbiogenesisSettings,
  cell: Protocell,
  event: {
    type: Extract<TankHistoryEvent["type"], "innovation_acquired" | "predation_milestone">;
    title: string;
    description: string;
    relatedSpeciesId?: SpeciesId;
    data?: Record<string, number | string | boolean>;
  }
): void {
  ensureTaxonomyState(state, settings);
  const speciesId = cell.speciesId || FOUNDER_SPECIES_ID;
  const duplicate = state.historyEvents.some(
    (historyEvent) =>
      historyEvent.type === event.type &&
      historyEvent.speciesId === speciesId &&
      historyEvent.relatedSpeciesId === event.relatedSpeciesId &&
      historyEvent.title === event.title
  );
  if (duplicate) return;

  addHistoryEvent(state, settings, {
    timeYears: state.elapsedTicks,
    type: event.type,
    speciesId,
    relatedSpeciesId: event.relatedSpeciesId,
    title: event.title,
    description: event.description,
    data: event.data
  });
}

export function activeSpeciesCount(state: AbiogenesisState): number {
  return Object.values(state.species ?? {}).filter((species) => !species.extinct && species.population > 0).length;
}

export function extinctSpeciesCount(state: AbiogenesisState): number {
  return Object.values(state.species ?? {}).filter((species) => species.extinct).length;
}

function createSpeciesRecord(options: {
  id: SpeciesId;
  parentSpeciesId?: SpeciesId;
  reason: SpeciesOriginReason;
  cell?: Protocell;
  traits: TraitVector;
  state: AbiogenesisState;
  settings: AbiogenesisSettings;
}): SpeciesRecord {
  const features = options.cell ? featureList(options.cell) : featureListFromTraits(options.traits);
  const rootCladeId = options.parentSpeciesId ? options.state.species[options.parentSpeciesId]?.rootCladeId ?? options.parentSpeciesId : options.id;

  return {
    id: options.id,
    parentSpeciesId: options.parentSpeciesId,
    rootCladeId,
    name: createSpeciesName(options.traits, features, options.id),
    color: speciesColor(options.id, features),
    createdAtTimeYears: options.state.elapsedTicks,
    createdAtGeneration: options.cell?.generation ?? 0,
    originReason: options.reason,
    originCellId: options.cell?.id,
    originLineageId: options.cell?.lineageId,
    prototypeTraits: options.traits,
    features,
    population: 0,
    peakPopulation: 0,
    currentFraction: 0,
    firstSeenTimeYears: options.state.elapsedTicks,
    lastSeenTimeYears: options.state.elapsedTicks,
    extinct: false,
    stats: {
      avgEnergy: options.cell?.energy ?? 0,
      avgSize: options.cell?.size ?? 0,
      avgGeneration: options.cell?.generation ?? 0,
      avgComplexity: options.cell ? cellComplexity(options.cell) : 0
    },
    relationships: {
      preyConsumed: {},
      eatenBy: {},
      descendants: []
    }
  };
}

function addHistoryEvent(
  state: AbiogenesisState,
  settings: AbiogenesisSettings,
  event: Omit<TankHistoryEvent, "id">
): void {
  const recentDuplicate = state.historyEvents
    .slice(-8)
    .some((recent) => recent.type === event.type && recent.speciesId === event.speciesId && recent.relatedSpeciesId === event.relatedSpeciesId && recent.title === event.title);
  if (recentDuplicate) return;

  const id = `event_${state.counters.nextHistoryEventId++}`;
  state.historyEvents.push({ ...event, id });
  if (state.historyEvents.length > settings.maxHistoryEvents) {
    state.historyEvents.splice(0, state.historyEvents.length - settings.maxHistoryEvents);
  }
}

function nextSpeciesId(state: AbiogenesisState): SpeciesId {
  let id = `species_${state.counters.nextSpeciesIndex++}`;
  while (state.species[id]) id = `species_${state.counters.nextSpeciesIndex++}`;
  return id;
}

function defaultFounderTraits(): TraitVector {
  return {
    size: 3.7 / 8,
    buoyancy: 0.5,
    roughness: 0,
    compactness: 1,
    elongation: 0,
    asymmetry: 0,
    spikiness: 0,
    surfaceArea: 0,
    sinkRate: 0.07 / 0.15,
    flowCoupling: 0.025 / 0.05,
    captureEfficiency: 1,
    hasMovement: 0,
    hasCarnivory: 0,
    carnivoryLevel: 0,
    parasiteLevel: 0,
    parasiteResistance: 0,
    hasRhythmicBeating: 0,
    movementForce: 0,
    movementInterval: 0
  };
}

function featureList(cell: Protocell): string[] {
  const features: string[] = [];
  if (cell.features.movement) features.push("movement");
  if (cell.features.movement?.rhythmicBeating) features.push("rhythmic beating");
  if (cell.features.carnivorous) features.push(`carnivorous ${cell.features.carnivorous.level ?? 1}`);
  if (cell.parasiteLevel > 0) features.push(`parasite ${cell.parasiteLevel}`);
  if (cell.parasiteResistance > 0) features.push(`parasite resistance ${cell.parasiteResistance}`);
  if (cell.features.cellWall) features.push(`cell wall ${cell.features.cellWall.level}`);
  if (cell.features.lyticBreach) features.push(`lytic breach ${cell.features.lyticBreach.level}`);
  return features;
}

function featureListFromTraits(traits: TraitVector): string[] {
  const features: string[] = [];
  if (traits.hasMovement > 0.5) features.push("movement");
  if ((traits.hasRhythmicBeating ?? 0) > 0.5) features.push("rhythmic beating");
  if (traits.hasCarnivory > 0.5) features.push(`carnivorous ${Math.max(1, Math.round((traits.carnivoryLevel ?? 0.2) * 5))}`);
  if ((traits.parasiteLevel ?? 0) > 0) features.push(`parasite ${Math.max(1, Math.round((traits.parasiteLevel ?? 0.34) * 3))}`);
  return features;
}

function createSpeciesName(traits: TraitVector, features: string[], id: SpeciesId): string {
  const index = Number(id.replace("species_", "")) || 0;
  const colorName = COLOR_NAMES[index % COLOR_NAMES.length];
  if (features.some((feature) => feature.startsWith("carnivorous"))) return `${colorName} Hunters`;
  if (features.some(isParasiteFeature)) return `${colorName} Siphoners`;
  if (features.includes("rhythmic beating")) return `${colorName} Rhythm Swimmers`;
  if (features.includes("movement")) return traits.movementInterval && traits.movementInterval > 0.55 ? `${colorName} Twitchers` : `${colorName} Swimmers`;
  if (traits.sinkRate > 0.75) return `${colorName} Bottom Grazers`;
  if ((traits.spikiness ?? 0) > 0.42) return `${colorName} Spined Grazers`;
  if (traits.roughness > 0.45 || traits.captureEfficiency > 1.1) return `${colorName} Filterers`;
  if (traits.compactness > 0.82) return `${colorName} Compact Grazers`;
  return `${colorName} Protocells`;
}

function speciesColor(id: SpeciesId, features: string[]): string {
  if (features.some((feature) => feature.startsWith("carnivorous"))) return "#d83a7c";
  if (features.some(isParasiteFeature)) return "#66ff91";
  if (features.includes("movement")) return "#ffb45f";
  const index = Number(id.replace("species_", "")) || 0;
  return SPECIES_COLORS[index % SPECIES_COLORS.length];
}

function isParasiteFeature(feature: string): boolean {
  return /^parasite \d/.test(feature);
}

function cellComplexity(cell: Protocell): number {
  return (
    1 +
    (cell.features.movement ? 1 + cell.features.movement.flagella.length * 0.2 : 0) +
    (cell.features.movement?.rhythmicBeating ? 0.65 + Math.min(20, cell.features.movement.pulsePattern.length) * 0.025 : 0) +
    (cell.features.carnivorous ? 2 + Math.max(0, (cell.features.carnivorous.level ?? 1) - 1) * 0.4 : 0) +
    (cell.parasiteLevel > 0 ? 1.7 + cell.parasiteLevel * 0.32 : 0) +
    (cell.parasiteResistance > 0 ? cell.parasiteResistance * 0.18 : 0) +
    (cell.features.cellWall ? cell.features.cellWall.level * 0.25 : 0) +
    (cell.features.lyticBreach ? cell.features.lyticBreach.level * 0.3 : 0) +
    cell.morphology.roughness * 0.5 +
    cell.morphology.elongation * 0.35 +
    (cell.morphology.spikiness ?? 0) * 0.35 +
    (cell.morphology.asymmetry ?? 0) * 0.25
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
