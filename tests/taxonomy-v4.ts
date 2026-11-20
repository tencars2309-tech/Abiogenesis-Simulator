// Evolution v4 taxonomy (docs/EVOLUTION_V4_PLAN.md, 3a-3b): ways of life, genera founded by
// innovations that take hold, prototypes that follow their members, convergence, and
// two-part names that agree with their genus. On in terrain worlds, off in classic.

import assert from "node:assert/strict";
import { AbiogenesisSim } from "../src/abiogenesis/sim";
import { FAMILIES, GENUS_MIN_POPULATION, PROTOTYPE_FOLLOW, familyOf, followPrototypes, promoteGenera, rankNewSpecies, speciesLabel, taxonomySummary } from "../src/abiogenesis/taxonomyV4";
import type { AbiogenesisSettings, AbiogenesisState, Protocell, SpeciesRecord, TraitVector } from "../src/abiogenesis/state";

function world(variant: "terrarium" | "classic"): AbiogenesisSim {
  const sim = new AbiogenesisSim({ environmentVariant: variant as AbiogenesisSettings["environmentVariant"], worldWidth: 640, worldHeight: 360, abiogenesisRate: 0, dayNightMode: "off" }, 4);
  sim.applyCommand({ type: "seedProtocells", count: 2 });
  return sim;
}

function traits(overrides: Partial<TraitVector> = {}): TraitVector {
  return { size: 0.46, buoyancy: 0.6, roughness: 0, compactness: 0.7, elongation: 0, sinkRate: 0.4, flowCoupling: 0.5, captureEfficiency: 1, hasMovement: 0, hasCarnivory: 0, ...overrides };
}

let nextId = 100;
function addSpecies(state: AbiogenesisState, parent: SpeciesRecord | undefined, t: TraitVector, population = 0): SpeciesRecord {
  const id = `species_${nextId++}`;
  const record = {
    id,
    parentSpeciesId: parent?.id,
    name: `Test ${id}`,
    color: "#fff",
    createdAtTimeYears: 0,
    createdAtGeneration: 0,
    originReason: "innovation",
    prototypeTraits: t,
    features: [],
    population,
    peakPopulation: population,
    currentFraction: 0,
    firstSeenTimeYears: 0,
    lastSeenTimeYears: 0,
    extinct: false,
    stats: { avgEnergy: 0, avgSize: 0, avgGeneration: 0, avgComplexity: 0 },
    relationships: { preyConsumed: {}, eatenBy: {}, descendants: [] }
  } as SpeciesRecord;
  state.species[id] = record;
  parent?.relationships.descendants.push(id);
  return record;
}

function cellWith(sim: AbiogenesisSim, pathways: number[]): Protocell {
  const cell = { ...sim.state.protocells[0], pathways, features: {}, parasiteLevel: 0 } as Protocell;
  return cell;
}

export function registerTaxonomyV4Tests(test: (name: string, run: () => void) => void): void {
  test("v4 taxonomy: terrain worlds rank the founders; classic keeps common names only", () => {
    const terrain = world("terrarium");
    const founder = terrain.state.species.species_0;
    assert.ok(founder.genusId, "the founders have a genus");
    assert.equal(terrain.state.genera![founder.genusId!].name, "Detritobium");
    assert.match(founder.latinName!, /^Detritobium [a-z]+um$/, `a neuter epithet for a -bium genus (${founder.latinName})`);
    assert.equal(speciesLabel(founder), `${founder.latinName} (${founder.name})`);
    const classic = world("classic");
    assert.equal(classic.state.genera, undefined);
    assert.equal(classic.state.species.species_0.latinName, undefined);
    assert.equal(speciesLabel(classic.state.species.species_0), classic.state.species.species_0.name);
  });

  test("v4 taxonomy: ways of life from pathways, hunting and switching", () => {
    const sim = world("terrarium");
    assert.equal(familyOf(cellWith(sim, [1, 0, 0, 0, 0])), "graze");
    assert.equal(familyOf(cellWith(sim, [0.1, 0, 0.8, 0, 0])), "photo");
    assert.equal(familyOf(cellWith(sim, [0.9, 0.5, 0, 0, 0])), "mixed");
    assert.equal(familyOf({ ...cellWith(sim, [0.9, 0.5, 0, 0, 0]), switching: 0.3 }), "switcher");
    assert.equal(familyOf({ ...cellWith(sim, [0.6, 0, 0, 0.4, 0]), features: { carnivorous: { enabled: true, level: 2, costMultiplier: 1 } } } as Protocell), "hunt");
    assert.ok(FAMILIES.photo.label.length > 0);
  });

  test("v4 taxonomy: an innovation founds a genus only once its lineage takes hold; descendants move with it", () => {
    const sim = world("terrarium");
    const state = sim.state;
    const founder = state.species.species_0;
    const swimmer = addSpecies(state, founder, traits({ hasMovement: 1 }));
    rankNewSpecies(state, swimmer, founder, cellWith(sim, [1, 0, 0, 0, 0]), "movement");
    assert.equal(swimmer.genusId, founder.genusId, "starts in the parent's genus");
    assert.equal(swimmer.pendingInnovation, "movement");
    const child = addSpecies(state, swimmer, traits({ hasMovement: 1, spikiness: 0.5 }));
    rankNewSpecies(state, child, swimmer, cellWith(sim, [1, 0, 0, 0, 0]), null);
    swimmer.population = GENUS_MIN_POPULATION - 1;
    assert.equal(promoteGenera(state).length, 0, "too few cells yet");
    swimmer.population = GENUS_MIN_POPULATION;
    const [promotion] = promoteGenera(state);
    assert.ok(promotion, "promoted");
    assert.equal(promotion.genus.name, "Detritomonas");
    assert.equal(promotion.genus.parentGenusId, founder.genusId);
    assert.equal(swimmer.genusId, promotion.genus.id);
    assert.equal(child.genusId, promotion.genus.id, "its descendant moved too");
    assert.match(swimmer.latinName!, /^Detritomonas vaga$/, `feminine agreement with -monas (${swimmer.latinName})`);
    assert.match(child.latinName!, /^Detritomonas [a-z]+a$/, `renamed into the genus (${child.latinName})`);
    assert.equal(swimmer.pendingInnovation, undefined);
  });

  test("v4 taxonomy: a way of life reached independently is flagged convergent", () => {
    const sim = world("terrarium");
    const state = sim.state;
    const founder = state.species.species_0;
    const lightA = addSpecies(state, founder, traits({ photo: 0.8 }), GENUS_MIN_POPULATION);
    rankNewSpecies(state, lightA, founder, cellWith(sim, [0.1, 0, 0.8, 0, 0]), "photo");
    const lightB = addSpecies(state, founder, traits({ photo: 0.7, buoyancy: 0.9 }), GENUS_MIN_POPULATION);
    rankNewSpecies(state, lightB, founder, cellWith(sim, [0.1, 0, 0.7, 0, 0]), "photo");
    const promotions = promoteGenera(state);
    assert.equal(promotions.length, 2);
    assert.equal(promotions[0].genus.name, "Heliococcus");
    assert.equal(promotions[1].genus.name, "Neoheliococcus", "a taken name gets a prefix");
    assert.equal(promotions[0].convergentWith.length, 0, "the first light-eaters are not convergent");
    assert.deepEqual(promotions[1].convergentWith.map((genus) => genus.id), [promotions[0].genus.id], "the second got there on its own");
    // A light-eater descended from a light-eating genus is not convergent.
    const daughter = addSpecies(state, lightA, traits({ photo: 0.9, hasMovement: 1 }), GENUS_MIN_POPULATION);
    rankNewSpecies(state, daughter, lightA, cellWith(sim, [0, 0, 0.9, 0, 0]), "movement");
    const [inherited] = promoteGenera(state);
    assert.equal(inherited.genus.name, "Heliomonas");
    assert.equal(inherited.convergentWith.length, 0);
    const summary = taxonomySummary(state.species, state.genera);
    assert.ok(summary.top.some((row) => row.convergent), "the summary marks convergent species");
  });

  test("v4 taxonomy: a species' prototype follows its living members", () => {
    const sim = world("terrarium");
    const species = sim.state.species.species_0;
    species.prototypeTraits.size = 0.4;
    const sum: Record<string, number> = { size: 0.8 * 4 };
    followPrototypes(sim.state, new Map([["species_0", { count: 4, sum }]]));
    assert.ok(Math.abs(species.prototypeTraits.size - (0.4 + (0.8 - 0.4) * PROTOTYPE_FOLLOW)) < 1e-12);
  });

  test("v4 taxonomy: genera and names survive save and load; a run keeps them consistent", () => {
    const sim = new AbiogenesisSim({ environmentVariant: "terrarium", worldWidth: 1280, worldHeight: 720, dayNightMode: "off", evolutionaryJumpRate: 0.03 }, 6);
    sim.applyCommand({ type: "seedProtocells", count: 12 });
    for (let t = 0; t < 2000; t += 1) sim.step(1);
    const genera = sim.state.genera!;
    for (const species of Object.values(sim.state.species)) {
      assert.ok(species.genusId && genera[species.genusId], `${species.id} has a genus`);
      assert.ok(species.latinName!.startsWith(genera[species.genusId!].name + " "), `${species.latinName} is in ${genera[species.genusId!].name}`);
    }
    const reloaded = new AbiogenesisSim({ environmentVariant: "terrarium", worldWidth: 1280, worldHeight: 720 }, 1);
    reloaded.rebuildSimulationFromState(JSON.parse(JSON.stringify(sim.getSerializableSnapshot())));
    assert.deepEqual(reloaded.state.genera, sim.state.genera);
    for (const [id, species] of Object.entries(sim.state.species)) {
      assert.equal(reloaded.state.species[id].latinName, species.latinName);
      assert.equal(reloaded.state.species[id].genusId, species.genusId);
    }
  });
}
