// Evolution v4 plasmids (docs/EVOLUTION_V4_PLAN.md, 2b): a working chemistry pathway copied
// onto a plasmid, carried at least at its strength, passed to touching cells, sometimes lost by
// a daughter, and paid for. Terrain worlds only; v4 stream only.

import assert from "node:assert/strict";
import { AbiogenesisSim, SIM_EVENT } from "../src/abiogenesis/sim";
import { ENZYME, V4, copyHeritable, deriveTraits, mutateHeritable, type HeredityLimits, type V4Genetics } from "../src/abiogenesis/bio/heredity";
import type { Protocell } from "../src/abiogenesis/state";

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

function controls(overrides: Partial<V4Genetics>, seed = 5): V4Genetics {
  return { rng: seeded(seed), duplication: 0, wakeRate: 0, silenceRate: 0, stepSizeEvolution: 0, switchingJump: 0, plasmidJump: 0, ...overrides };
}

function terrarium(): AbiogenesisSim {
  const sim = new AbiogenesisSim({ environmentVariant: "terrarium", worldWidth: 640, worldHeight: 360, abiogenesisRate: 0, dayNightMode: "off", virusOriginRate: 0 }, 3);
  sim.applyCommand({ type: "seedProtocells", count: 1, x: 320, y: 180 });
  return sim;
}

export function registerPlasmidTests(test: (name: string, run: () => void) => void): void {
  test("plasmids: a working chemistry pathway can be copied onto a plasmid; grazing and engulfing cannot", () => {
    const sim = terrarium();
    const cell = sim.state.protocells[0];
    const settings = { ...sim.settings, baseMutationRate: 0.18, evolutionaryJumpRate: 0 };
    cell.pathways = [1, 0, 0, 0.15, 0];
    const none = copyHeritable(cell);
    mutateHeritable(none, settings, LIMITS, seeded(1), 1, undefined, controls({ plasmidJump: 5 }));
    assert.equal(none.plasmidPathway, undefined, "a grazer with weak engulfing gets no plasmid");
    cell.pathways = [1, 0, 0.5, 0, 0];
    const t = copyHeritable(cell);
    mutateHeritable(t, settings, LIMITS, seeded(1), 1, undefined, controls({ plasmidJump: 5 }));
    assert.equal(t.plasmidPathway, ENZYME.photo);
    assert.ok(t.plasmidStrength! >= 0.5 * V4.plasmidCopyMin && t.plasmidStrength! <= 0.5, `copied at ${t.plasmidStrength}`);
    assert.ok(t.plasmidTransfer! >= V4.plasmidTransferStart && t.plasmidTransfer! <= V4.plasmidTransferStart + V4.plasmidTransferSpread);
  });

  test("plasmids: the carried pathway works at least at the plasmid's strength, and the plasmid costs upkeep", () => {
    const sim = terrarium();
    const cell = sim.state.protocells[0];
    deriveTraits(cell, sim.settings, LIMITS);
    const upkeep = cell.geneUpkeep;
    cell.plasmidPathway = ENZYME.chemolith;
    cell.plasmidStrength = 0.4;
    cell.plasmidTransfer = 0.1;
    deriveTraits(cell, sim.settings, LIMITS);
    assert.ok(cell.enzymes![ENZYME.chemolith] > 0.2, `a grazer with the plasmid does chemosynthesis (${cell.enzymes![ENZYME.chemolith]})`);
    assert.ok(cell.enzymes![ENZYME.graze] < 1, "and pays the specialist trade-off for it");
    assert.ok(Math.abs(cell.geneUpkeep - upkeep - (V4.plasmidUpkeep + V4.plasmidTransferUpkeep * 0.1)) < 1e-12, "and its upkeep");
  });

  test("plasmids: a daughter sometimes does not receive it", () => {
    const sim = terrarium();
    const cell = sim.state.protocells[0];
    cell.plasmidPathway = ENZYME.photo;
    cell.plasmidStrength = 0.5;
    cell.plasmidTransfer = 0.1;
    let lost = 0;
    for (let k = 0; k < 2000; k += 1) {
      const t = copyHeritable(cell);
      mutateHeritable(t, { ...sim.settings, baseMutationRate: 0 }, LIMITS, seeded(k), 1, undefined, controls({ plasmidJump: 0.0001 }, k));
      if (t.plasmidPathway === undefined) lost += 1;
    }
    assert.ok(lost > 2000 * V4.plasmidLoss * 0.5 && lost < 2000 * V4.plasmidLoss * 1.6, `lost in ${lost} of 2000 daughters`);
  });

  test("plasmids: it crosses to a touching cell, with a gold thread; not to a distant one", () => {
    const sim = terrarium();
    sim.applyCommand({ type: "seedProtocells", count: 1, x: 326, y: 180 });
    sim.applyCommand({ type: "seedProtocells", count: 1, x: 500, y: 100 });
    const [donor, near, far] = sim.state.protocells;
    near.x = donor.x + donor.size * 1.5;
    near.y = donor.y;
    donor.plasmidPathway = ENZYME.photo;
    donor.plasmidStrength = 0.6;
    donor.plasmidTransfer = 0.1;
    const internals = sim as unknown as { tryPlasmidTransfer(cell: Protocell, dead: Set<number>): void; rebuildSpatialGrids(): void };
    internals.rebuildSpatialGrids();
    sim.getRenderSnapshot();
    donor.energy = donor.maxEnergy * V4.plasmidConjugationCost * 1.5;
    internals.tryPlasmidTransfer(donor, new Set());
    assert.equal(near.plasmidPathway, undefined, "a starving donor does not pay for a crossing");
    donor.energy = donor.maxEnergy;
    internals.tryPlasmidTransfer(donor, new Set());
    assert.equal(near.plasmidPathway, ENZYME.photo, "the touching cell got it");
    assert.ok(Math.abs(donor.energy - donor.maxEnergy * (1 - V4.plasmidConjugationCost)) < 1e-9, "and the donor paid for it");
    assert.ok(near.enzymes![ENZYME.photo] > 0, "and works it at once");
    assert.equal(far.plasmidPathway, undefined, "the distant one did not");
    const events = sim.getRenderSnapshot().events!;
    let thread = false;
    for (let i = 0; i + 3 < events.length; i += 4) if (events[i] === SIM_EVENT.plasmidTransfer) thread = true;
    assert.ok(thread, "a thread for the renderer");
    assert.equal(sim.state.plasmidTransfers, 1);
  });

  test("plasmids: carriers survive a save; classic worlds make none", () => {
    const sim = terrarium();
    const cell = sim.state.protocells[0];
    cell.plasmidPathway = ENZYME.osmotroph;
    cell.plasmidStrength = 0.3;
    cell.plasmidTransfer = 0.08;
    const resumed = new AbiogenesisSim({ environmentVariant: "terrarium", worldWidth: 640, worldHeight: 360 }, 1);
    resumed.rebuildSimulationFromState(JSON.parse(JSON.stringify(sim.getSerializableSnapshot())));
    const loaded = resumed.state.protocells.find((c) => c.id === cell.id)!;
    assert.equal(loaded.plasmidPathway, ENZYME.osmotroph);
    assert.equal(loaded.plasmidStrength, 0.3);
    assert.equal(loaded.plasmidTransfer, 0.08);
    const classic = new AbiogenesisSim({ environmentVariant: "classic", worldWidth: 640, worldHeight: 360 }, 1);
    assert.equal((classic as unknown as { v4Genetics(): V4Genetics | null }).v4Genetics(), null);
    assert.equal((classic as unknown as { plasmidSpread(): number }).plasmidSpread(), 0);
  });
}
