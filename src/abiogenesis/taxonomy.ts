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
import { recordLineage } from "./lineage";
import { FAMILIES, addTraits, familyOf, familyShift, followPrototypes, promoteGenera, rankNewSpecies, ranksOn, speciesLabel, type FamilyKey } from "./taxonomyV4";

const FOUNDER_SPECIES_ID = "species_0";
const DOMINANT_FRACTION_THRESHOLD = 0.25;
const PREDATION_MILESTONES = [25, 100, 500, 1000];
const ARCHIVED_RELATIONSHIP_PARTNER_LIMIT = 24;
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

type TaxonomyRuntimeIndex = {
  nonExtinctIds: Set<SpeciesId>;
  populatedIds: Set<SpeciesId>;
  extinctCount: number;
};

// The full species archive remains in the save state. This transient index keeps
// routine stats refreshes proportional to living/recent species instead of the
// entire historical tree.
const taxonomyRuntimeIndexes = new WeakMap<AbiogenesisState, TaxonomyRuntimeIndex>();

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
  // Evolution v4: the founders' genus and two-part name.
  const founder = state.species[FOUNDER_SPECIES_ID];
  if (!founder.genusId && ranksOn(settings)) rankNewSpecies(state, founder, undefined, undefined, null);

  taxonomyRuntimeIndex(state);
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
    movementInterval: movement ? clamp(1 - movement.interval / 600, 0, 1) : 0,
    chemolith: clamp(cell.pathways?.[1] ?? 0, 0, 1),
    photo: clamp(cell.pathways?.[2] ?? 0, 0, 1),
    osmotroph: clamp(cell.pathways?.[4] ?? 0, 0, 1),
    holdfast: (cell.adhesionSurface ?? 0) >= 0.3 ? 1 : 0,
    burrower: (cell.burrow ?? 0) >= 0.2 ? 1 : 0,
    hasController: cell.controller ? 1 : 0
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
    Math.abs((a.movementInterval ?? 0) - (b.movementInterval ?? 0)) * 0.45 +
    // Evolution v3: how a lineage feeds and where it lives count too.
    Math.abs((a.chemolith ?? 0) - (b.chemolith ?? 0)) * 1.4 +
    Math.abs((a.photo ?? 0) - (b.photo ?? 0)) * 1.4 +
    Math.abs((a.osmotroph ?? 0) - (b.osmotroph ?? 0)) * 1.4 +
    Math.abs((a.holdfast ?? 0) - (b.holdfast ?? 0)) * 1.2 +
    Math.abs((a.burrower ?? 0) - (b.burrower ?? 0)) * 1.2 +
    Math.abs((a.hasController ?? 0) - (b.hasController ?? 0)) * 0.6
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
    // Producer-first worlds: the first species (and its genus) lives the way its founder does.
    // Left as "graze", every daughter of a chemical-feeding founder counted as a shift in way of
    // life and was split off as a new species.
    const family = familyOf(cell);
    if (founder.family !== undefined && founder.family !== family) {
      founder.family = family;
      const genus = founder.genusId ? state.genera?.[founder.genusId] : undefined;
      if (genus) genus.family = family;
    }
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
  const prototype = parentSpecies.prototypeTraits;
  const gainedMovement = jump?.gained && jump.feature === "movement" && prototype.hasMovement === 0;
  const gainedCarnivory = jump?.gained && jump.feature === "carnivorous" && prototype.hasCarnivory === 0;
  const gainedRhythm = jump?.gained && jump.feature === "rhythmicBeating" && (prototype.hasRhythmicBeating ?? 0) === 0;
  const gainedParasitism = jump?.gained && jump.feature === "parasitism" && (prototype.parasiteLevel ?? 0) === 0;
  // Evolution v3: a new way of feeding (once established) or of living on the terrain founds a species too.
  const gainedWay =
    !!jump?.gained &&
    ((jump.feature === "chemolith" && (prototype.chemolith ?? 0) < 0.25) ||
      (jump.feature === "photo" && (prototype.photo ?? 0) < 0.25) ||
      (jump.feature === "osmotroph" && (prototype.osmotroph ?? 0) < 0.25) ||
      (jump.feature === "holdfast" && (prototype.holdfast ?? 0) === 0) ||
      (jump.feature === "burrower" && (prototype.burrower ?? 0) === 0));
  // Evolution v4: a lasting change in how the lineage feeds founds a genus too.
  const shift = ranksOn(settings) && !gainedMovement && !gainedCarnivory && !gainedRhythm && !gainedParasitism && !gainedWay ? familyShift(state, parent, daughter, parentSpecies) : null;
  const distance = traitDistance(traits, parentSpecies.prototypeTraits);
  const traitDiverged =
    distance > settings.speciesDivergenceThreshold &&
    daughter.generation >= parentSpecies.createdAtGeneration + 3 &&
    parentSpecies.peakPopulation >= 6;

  if (!gainedMovement && !gainedCarnivory && !gainedRhythm && !gainedParasitism && !gainedWay && !shift && !traitDiverged) return;

  const reason: SpeciesOriginReason = gainedMovement || gainedCarnivory || gainedRhythm || gainedParasitism || gainedWay || shift ? "innovation" : "traitDivergence";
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
  registerSpecies(state, species);
  parentSpecies.relationships.descendants.push(species.id);
  daughter.speciesId = species.id;
  const innovationKind = gainedMovement
    ? "movement"
    : gainedCarnivory
      ? "carnivorous"
      : gainedRhythm
        ? "rhythmicBeating"
        : gainedParasitism
          ? "parasitism"
          : gainedWay
            ? String(jump?.feature)
            : shift
              ? "way"
              : null;
  if (ranksOn(settings)) rankNewSpecies(state, species, parentSpecies, daughter, innovationKind);

  addHistoryEvent(state, settings, {
    timeYears: state.elapsedTicks,
    type: "species_origin",
    speciesId: species.id,
    relatedSpeciesId: parentSpecies.id,
    title: `New species emerged: ${speciesLabel(species)}`,
    description: `${speciesLabel(species)} split from ${speciesLabel(parentSpecies)}.`,
    data: { reason, generation: daughter.generation, traitDistance: Number(distance.toFixed(3)) }
  });


  if (gainedMovement || gainedCarnivory || gainedParasitism) {
    const innovation = gainedMovement ? "Movement" : gainedCarnivory ? "Carnivory" : "Parasitism";
    addHistoryEvent(state, settings, {
      timeYears: state.elapsedTicks,
      type: "innovation_acquired",
      speciesId: species.id,
      title: `${innovation} appeared in ${speciesLabel(species)}`,
      description: `${speciesLabel(species)} acquired ${innovation.toLowerCase()} as a heritable feature.`,
      data: { generation: daughter.generation }
    });
  }
}

export function updateSpeciesStats(state: AbiogenesisState, settings: AbiogenesisSettings): void {
  ensureTaxonomyState(state, settings);
  if (state.elapsedTicks % settings.speciesStatsUpdateInterval > 0) return;

  const aggregates = new Map<SpeciesId, SpeciesAggregation>();
  // Evolution v4: each species' prototype follows its living members (so slow drift does not spawn species).
  const follow = ranksOn(settings) ? new Map<SpeciesId, { count: number; sum: Record<string, number> }>() : null;
  for (const cell of state.protocells) {
    if (!cell.speciesId || !state.species[cell.speciesId]) cell.speciesId = FOUNDER_SPECIES_ID;
    const bucket = aggregates.get(cell.speciesId) ?? { count: 0, energy: 0, size: 0, generation: 0, complexity: 0 };
    bucket.count += 1;
    bucket.energy += cell.energy;
    bucket.size += cell.size;
    bucket.generation += cell.generation;
    bucket.complexity += cellComplexity(cell);
    aggregates.set(cell.speciesId, bucket);
    if (follow) {
      let entry = follow.get(cell.speciesId);
      if (!entry) follow.set(cell.speciesId, (entry = { count: 0, sum: {} }));
      entry.count += 1;
      addTraits(entry.sum, extractTraitVector(cell));
    }
  }
  if (follow) followPrototypes(state, follow);

  const population = Math.max(1, state.protocells.length);
  const runtimeIndex = taxonomyRuntimeIndex(state);
  let dominantSpeciesId: SpeciesId | undefined;
  let dominantCount = 0;

  runtimeIndex.populatedIds.clear();
  for (const [speciesId, aggregate] of aggregates) {
    const species = state.species[speciesId];
    if (!species) continue;
    const count = aggregate.count;
    species.population = count;
    species.peakPopulation = Math.max(species.peakPopulation, count);
    species.currentFraction = count / population;

    if (species.extinct) runtimeIndex.extinctCount = Math.max(0, runtimeIndex.extinctCount - 1);
    species.lastSeenTimeYears = state.elapsedTicks;
    species.extinct = false;
    species.extinctAtTimeYears = undefined;
    species.stats.avgEnergy = aggregate.energy / count;
    species.stats.avgSize = aggregate.size / count;
    species.stats.avgGeneration = aggregate.generation / count;
    species.stats.avgComplexity = aggregate.complexity / count;
    runtimeIndex.nonExtinctIds.add(species.id);
    runtimeIndex.populatedIds.add(species.id);

    if (count > dominantCount) {
      dominantCount = count;
      dominantSpeciesId = species.id;
    }
  }

  for (const speciesId of [...runtimeIndex.nonExtinctIds]) {
    if (aggregates.has(speciesId)) continue;
    const species = state.species[speciesId];
    if (!species) {
      runtimeIndex.nonExtinctIds.delete(speciesId);
      continue;
    }
    species.population = 0;
    species.currentFraction = 0;
    if (state.elapsedTicks - species.lastSeenTimeYears >= settings.speciesExtinctionGraceTicks) {
      species.extinct = true;
      species.extinctAtTimeYears = state.elapsedTicks;
      compactSpeciesRelationships(species);
      runtimeIndex.nonExtinctIds.delete(species.id);
      runtimeIndex.extinctCount += 1;
      addHistoryEvent(state, settings, {
        timeYears: state.elapsedTicks,
        type: "species_extinct",
        speciesId: species.id,
        title: `Species went extinct: ${speciesLabel(species)}`,
        description: `${speciesLabel(species)} disappeared from the tank.`,
        data: { peakPopulation: species.peakPopulation }
      });
    }
  }

  // Evolution v4: innovations whose lineages took hold become genera; the lineage chart gets a sample.
  if (follow) {
    const populations = new Map<SpeciesId, number>();
    for (const [speciesId, aggregate] of aggregates) populations.set(speciesId, aggregate.count);
    recordLineage(state, populations);
    for (const { genus, species, convergentWith } of promoteGenera(state)) {
      const way = FAMILIES[genus.family as FamilyKey]?.way ?? "A way of life";
      addHistoryEvent(state, settings, {
        timeYears: state.elapsedTicks,
        type: "species_origin",
        speciesId: species.id,
        title: `New genus: ${genus.name} (${FAMILIES[genus.family as FamilyKey]?.label ?? genus.family})`,
        description: `${speciesLabel(species)} took hold and founded the genus ${genus.name}.`,
        data: { population: species.population }
      });
      if (convergentWith.length > 0) {
        addHistoryEvent(state, settings, {
          timeYears: state.elapsedTicks,
          type: "innovation_acquired",
          speciesId: species.id,
          title: `${way} evolved again, in ${genus.name}`,
          description: `${genus.name} took up ${way.toLowerCase()} on its own, separately from ${convergentWith.map((other) => other.name).join(", ")}.`,
          data: { convergentWith: convergentWith.length }
        });
      }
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
      title: `${speciesLabel(dominant)} became dominant`,
      description: `${speciesLabel(dominant)} now represents ${Math.round(dominantFraction * 100)}% of live protocells.`,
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

  const predatorRelationships = predatorSpecies.relationships;
  const preyRelationships = preySpecies.relationships;
  predatorRelationships.preyConsumedTotal = relationshipTotal(
    predatorRelationships.preyConsumedTotal,
    predatorRelationships.preyConsumed
  ) + 1;
  preyRelationships.eatenByTotal = relationshipTotal(preyRelationships.eatenByTotal, preyRelationships.eatenBy) + 1;

  const previous = predatorRelationships.preyConsumed[preySpecies.id] ?? 0;
  const next = previous + 1;
  predatorRelationships.preyConsumed[preySpecies.id] = next;
  preyRelationships.eatenBy[predatorSpecies.id] = (preyRelationships.eatenBy[predatorSpecies.id] ?? 0) + 1;

  if (previous === 0 && !predatorRelationships.compacted) {
    addHistoryEvent(state, settings, {
      timeYears: state.elapsedTicks,
      type: "first_predation",
      speciesId: predatorSpecies.id,
      relatedSpeciesId: preySpecies.id,
      title: `${speciesLabel(predatorSpecies)} first consumed ${speciesLabel(preySpecies)}`,
      description: `${speciesLabel(predatorSpecies)} established a predator-prey relationship with ${speciesLabel(preySpecies)}.`,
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
      title: `${speciesLabel(predatorSpecies)} has consumed ${next} ${speciesLabel(preySpecies)}`,
      description: `Predation pressure from ${speciesLabel(predatorSpecies)} on ${speciesLabel(preySpecies)} reached ${next} kills.`,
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
  return taxonomyRuntimeIndex(state).populatedIds.size;
}

export function extinctSpeciesCount(state: AbiogenesisState): number {
  return taxonomyRuntimeIndex(state).extinctCount;
}

function taxonomyRuntimeIndex(state: AbiogenesisState): TaxonomyRuntimeIndex {
  const existing = taxonomyRuntimeIndexes.get(state);
  if (existing) return existing;

  const species = Object.values(state.species ?? {});
  for (const record of species) {
    if (record.extinct) compactSpeciesRelationships(record);
  }
  const index: TaxonomyRuntimeIndex = {
    nonExtinctIds: new Set(species.filter((record) => !record.extinct).map((record) => record.id)),
    populatedIds: new Set(species.filter((record) => !record.extinct && record.population > 0).map((record) => record.id)),
    extinctCount: species.filter((record) => record.extinct).length
  };
  taxonomyRuntimeIndexes.set(state, index);
  return index;
}

function registerSpecies(state: AbiogenesisState, species: SpeciesRecord): void {
  const index = taxonomyRuntimeIndex(state);
  if (species.extinct) index.extinctCount += 1;
  else index.nonExtinctIds.add(species.id);
  if (!species.extinct && species.population > 0) index.populatedIds.add(species.id);
}

function compactSpeciesRelationships(species: SpeciesRecord): void {
  const relationships = species.relationships;
  relationships.preyConsumedTotal = relationshipTotal(relationships.preyConsumedTotal, relationships.preyConsumed);
  relationships.eatenByTotal = relationshipTotal(relationships.eatenByTotal, relationships.eatenBy);
  relationships.preyConsumed = topRelationshipCounts(relationships.preyConsumed);
  relationships.eatenBy = topRelationshipCounts(relationships.eatenBy);
  relationships.compacted = true;
}

function relationshipTotal(storedTotal: number | undefined, counts: Record<SpeciesId, number>): number {
  if (Number.isFinite(storedTotal)) return Math.max(0, storedTotal!);
  return Object.values(counts).reduce((total, count) => total + Math.max(0, count), 0);
}

function topRelationshipCounts(counts: Record<SpeciesId, number>): Record<SpeciesId, number> {
  const entries = Object.entries(counts);
  if (entries.length <= ARCHIVED_RELATIONSHIP_PARTNER_LIMIT) return counts;
  return Object.fromEntries(
    entries
      .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
      .slice(0, ARCHIVED_RELATIONSHIP_PARTNER_LIMIT)
  );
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
      descendants: [],
      preyConsumedTotal: 0,
      eatenByTotal: 0,
      compacted: false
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
  if ((cell.adhesionSurface ?? 0) >= 0.3) features.push("holdfast");
  if ((cell.burrow ?? 0) >= 0.2) features.push("burrower");
  if (cell.features.movement) features.push("movement");
  if (cell.features.movement?.rhythmicBeating) features.push("rhythmic beating");
  if (cell.features.carnivorous) features.push(`carnivorous ${cell.features.carnivorous.level ?? 1}`);
  if (cell.parasiteLevel > 0) features.push(`parasite ${cell.parasiteLevel}`);
  if (cell.parasiteResistance > 0) features.push(`parasite resistance ${cell.parasiteResistance}`);
  if (cell.features.cellWall) features.push(`cell wall ${cell.features.cellWall.level}`);
  if (cell.features.lyticBreach) features.push(`lytic breach ${cell.features.lyticBreach.level}`);
  if ((cell.pathways?.[1] ?? 0) >= 0.25) features.push("chemosynthesis");
  if ((cell.pathways?.[2] ?? 0) >= 0.25) features.push("light harvesting");
  if ((cell.pathways?.[4] ?? 0) >= 0.25) features.push("dissolved carbon uptake");
  if (cell.controller) features.push("behaviour network");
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
  // Evolution v3: lineages named for how they feed and where they live.
  if ((traits.photo ?? 0) >= 0.25) return `${colorName} Sun-eaters`;
  if ((traits.chemolith ?? 0) >= 0.25) return `${colorName} Chemotrophs`;
  if ((traits.osmotroph ?? 0) >= 0.25) return `${colorName} Absorbers`;
  if ((traits.burrower ?? 0) > 0.5) return `${colorName} Burrowers`;
  if ((traits.holdfast ?? 0) > 0.5 && traits.hasMovement === 0) return `${colorName} Holdfasts`;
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
