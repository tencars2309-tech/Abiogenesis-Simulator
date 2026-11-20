// Evolution v3 (src/abiogenesis/bio/heredity.ts): the cell is its genome again.

import assert from "node:assert/strict";
import { AbiogenesisSim } from "../src/abiogenesis/sim";
import { ENZYME, copyHeritable, deriveTraits, mutateHeritable, type HeredityLimits } from "../src/abiogenesis/bio/heredity";
import type { AbiogenesisSettings, Protocell } from "../src/abiogenesis/state";

const LIMITS: HeredityLimits = { founderSize: 3.7, minSize: 2.25, maxSize: 7.4, membranePoints: 16 };

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function founder(settings?: Partial<AbiogenesisSettings>): { sim: AbiogenesisSim; cell: Protocell } {
  const sim = new AbiogenesisSim({ worldWidth: 640, worldHeight: 360, abiogenesisRate: 0, ...settings }, 3);
  sim.applyCommand({ type: "seedProtocells", count: 1, x: 320, y: 150 });
  return { sim, cell: sim.state.protocells[0] };
}

/** Follow one line of descent for `generations` divisions with the real mutation operator. */
function descend(cell: Protocell, settings: AbiogenesisSettings, generations: number, rng: () => number, visit?: (cell: Protocell) => void): Protocell {
  let current = cell;
  for (let g = 0; g < generations; g += 1) {
    const traits = copyHeritable(current);
    mutateHeritable(traits, settings, LIMITS, rng);
    const next = { ...current, ...traits, features: traits.features } as Protocell;
    deriveTraits(next, settings, LIMITS);
    current = next;
    visit?.(current);
  }
  return current;
}

export function registerHeredityTests(test: (name: string, run: () => void) => void): void {
  test("heredity v3: founders are plain grazers; every division nudges size and shape", () => {
    const { sim, cell } = founder();
    assert.equal(cell.features.movement, undefined, "founders cannot move");
    assert.deepEqual(cell.pathways, [1, 0, 0, 0, 0], "founders only graze");
    assert.equal(cell.features.carnivorous, undefined);
    const traits = copyHeritable(cell);
    mutateHeritable(traits, sim.settings, LIMITS, seeded(1));
    const change = Math.abs(traits.baseSize / cell.baseSize - 1);
    assert.ok(change >= 0.05 - 1e-9 && change <= 0.1 + 1e-9, `size drifts 5-10% (${change})`);
    assert.notDeepEqual(traits.membrane, cell.membrane, "the membrane always changes a little");
  });

  test("heredity v3: a first flagellum appears weak and grows by small steps (filopodium to swimmer)", () => {
    const { sim, cell } = founder();
    const settings = { ...sim.settings, evolutionaryJumpRate: 0.05 };
    const rng = seeded(7);
    let first: number | null = null;
    const forces: number[] = [];
    const lineage = descend(cell, settings, 3000, rng, (c) => {
      const movement = c.features.movement;
      if (!movement) return;
      if (first === null) first = movement.flagella[0].force;
      forces.push(movement.flagella[0].force);
    });
    assert.ok(first !== null, "movement arose by a jump");
    assert.ok(first! >= 0.05 && first! <= 0.16, `the first flagellum is weak (${first})`);
    let biggest = 0;
    for (let k = 1; k < forces.length; k += 1) biggest = Math.max(biggest, Math.abs(forces[k] - forces[k - 1]));
    assert.ok(biggest <= 0.0200001 || biggest > 0.04, "force moves in 0.02 steps (or a flagellum was replaced)");
    assert.ok(lineage.features.movement!.interval !== 190, "the beat interval evolves");
  });

  test("heredity v3: engulfing starts below predation, climbs to it, and can fade back to grazing", () => {
    const { sim, cell } = founder();
    const settings = sim.settings;
    const rng = seeded(11);
    // Weak engulfing (as a jump creates it, at most 0.15) is not yet a predator.
    cell.pathways = [1, 0, 0, 0.15, 0];
    deriveTraits(cell, settings, LIMITS);
    assert.equal(cell.features.carnivorous, undefined, "0.15 engulfing is not a predator");
    cell.pathways = [1, 0, 0, 0.21, 0];
    cell.features.cellWall = { level: 2, costMultiplier: 1 };
    cell.parasiteLevel = 1;
    deriveTraits(cell, settings, LIMITS);
    assert.equal(cell.features.carnivorous?.level, 1, "0.21 engulfing makes a level-1 predator");
    assert.equal(cell.features.cellWall, undefined, "predators carry no wall");
    assert.equal(cell.parasiteLevel, 0, "predators are not parasites");
    // Let engulfing drift: over many generations a predator lineage can fall back below the threshold.
    let faded = false;
    descend(cell, { ...settings, evolutionaryJumpRate: 0 }, 4000, rng, (c) => {
      if (!c.features.carnivorous) {
        faded = true;
        assert.equal(c.features.lyticBreach, undefined, "a former predator loses its breach");
      }
    });
    assert.ok(faded, "carnivory can fade out by small steps");
  });

  test("heredity v3: a save from the gene-list period keeps exactly the traits its genome had", () => {
    const { sim } = founder();
    const saved = JSON.parse(JSON.stringify(sim.getSerializableSnapshot()));
    const cell = saved.protocells[0];
    for (const key of ["pathways", "detox", "mutator", "predatorCost", "adhesionSurface", "burrow", "controller"]) delete cell[key];
    cell.genome = {
      genes: [
        { k: "body", v: [cell.baseSize, cell.buoyancy] },
        { k: "membrane", v: cell.membrane },
        { k: "mutator", v: [1.7] },
        { k: "receptor", v: [1234] },
        { k: "enzyme", v: [ENZYME.graze, 0.9, 0.5, 1] },
        { k: "enzyme", v: [ENZYME.chemolith, 0.33, 0.8, 1] },
        { k: "burrow", v: [0.45] },
        { k: "adhesion", v: [0.5, 0.1] },
        { k: "detox", v: [0.2] }
      ]
    };
    const loaded = new AbiogenesisSim({}, 1);
    loaded.rebuildSimulationFromState(saved);
    const restored = loaded.state.protocells[0];
    assert.deepEqual(restored.pathways, [0.9, 0.33, 0, 0, 0]);
    assert.equal(restored.enzymeTemp![ENZYME.chemolith], 0.8);
    assert.equal(restored.mutator, 1.7);
    assert.equal(restored.receptor, 1234);
    assert.equal(restored.burrow, 0.45);
    assert.equal(restored.adhesionSurface, 0.5);
    assert.ok(Math.abs((restored.oxygenTolerance ?? 0) - 0.35) < 1e-9);
    assert.equal((restored as { genome?: unknown }).genome, undefined, "the gene list is not kept");
  });
}
