// Ecology update: energy is conserved between food stores, drifting food dissolves into
// organic carbon, new feeding pathways start tuned to the local water, and weak engulfing
// pays a little (the road to predation).

import assert from "node:assert/strict";
import { AbiogenesisSim, INCOME } from "../src/abiogenesis/sim";
import { ENZYME, copyHeritable, deriveTraits, mutateHeritable, type HeredityLimits } from "../src/abiogenesis/bio/heredity";
import { ENV_C } from "../src/abiogenesis/env/fields";
import { grazeEfficiency } from "../src/abiogenesis/bio/metabolism";
import type { AbiogenesisSettings, ChemicalParticle, FoodCloud, Protocell } from "../src/abiogenesis/state";

const LIMITS: HeredityLimits = { founderSize: 3.7, minSize: 2.25, maxSize: 7.4, membranePoints: 16 };
// A quiet classic world: nothing emits food unless a test puts it there.
const QUIET: Partial<AbiogenesisSettings> = { worldWidth: 640, worldHeight: 360, abiogenesisRate: 0, dayNightMode: "off" };

type SimInternals = {
  absorbFood(cell: Protocell, eaten: Set<number>): void;
  absorbFoodClouds(cell: Protocell, dt: number): void;
  absorbChemicalHaze(cell: Protocell, dt: number): void;
  tryScavenge(cell: Protocell, dead: Set<number>, retired: Set<number>): void;
  updateFood(dt: number): void;
  rebuildSpatialGrids(): void;
  grazeScale: number;
};

function world(seed = 5, settings: Partial<AbiogenesisSettings> = {}): { sim: AbiogenesisSim; cell: Protocell; internals: SimInternals } {
  const sim = new AbiogenesisSim({ ...QUIET, ...settings }, seed);
  sim.applyCommand({ type: "seedProtocells", count: 1, x: 320, y: 180 });
  const cell = sim.state.protocells[0];
  cell.energy = 10;
  sim.state.chemicalParticles = [];
  sim.state.foodClouds = [];
  const internals = sim as unknown as SimInternals;
  internals.grazeScale = 1;
  return { sim, cell, internals };
}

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

export function registerEcologyTests(test: (name: string, run: () => void) => void): void {
  test("ecology: a food particle is worth exactly what it holds", () => {
    const { sim, cell, internals } = world();
    const particle: ChemicalParticle = { id: 1, x: cell.x, y: cell.y, vx: 0, vy: 0, age: 0, energy: 0.3, size: 1, kind: "floaty", buoyancy: 0.5, settlingSpeed: 0, flowCoupling: 1, settled: false };
    sim.state.chemicalParticles = [particle];
    internals.rebuildSpatialGrids();
    internals.absorbFood(cell, new Set());
    assert.ok(Math.abs(cell.energy - (10 + 0.3 * sim.settings.foodEnergyValue)) < 1e-9, `gained ${cell.energy - 10}`);
  });

  test("ecology: food taken from a cloud is worth the same per unit as a particle", () => {
    const { sim, cell, internals } = world();
    const cloud: FoodCloud = { id: 1, x: cell.x, y: cell.y, vx: 0, vy: 0, radius: 20, energy: 30, density: 0, age: 0, kind: "plumeCloud" };
    cloud.density = cloud.energy / Math.max(1, (Math.PI * cloud.radius * cloud.radius) / 100);
    sim.state.foodClouds = [cloud];
    internals.rebuildSpatialGrids();
    internals.absorbFoodClouds(cell, 1);
    const taken = 30 - cloud.energy;
    assert.ok(taken > 0, "the cell fed on the cloud");
    assert.ok(Math.abs(cell.energy - 10 - taken * sim.settings.foodEnergyValue) < 1e-9, `units ${taken}, energy ${cell.energy - 10}`);
  });

  test("ecology: what a cell takes from the haze leaves the haze", () => {
    const { sim, cell, internals } = world();
    const field = sim.state.chemicalHaze;
    field.energy.fill(2);
    const before = field.energy.reduce((a, b) => a + b, 0);
    internals.absorbChemicalHaze(cell, 1);
    const after = field.energy.reduce((a, b) => a + b, 0);
    const gained = cell.energy - 10;
    assert.ok(gained > 0, "the cell fed on the haze");
    assert.ok(Math.abs(before - after - gained) < 1e-9, `haze lost ${before - after}, cell gained ${gained}`);
  });

  test("ecology: drifting food dissolves into organic carbon; 0 turns it off", () => {
    for (const rate of [0.002, 0]) {
      const { sim, internals } = world(5, { foodDissolveRate: rate });
      sim.state.chemicalParticles = [{ id: 9, x: 320, y: 120, vx: 0, vy: 0, age: 0, energy: 0.8, size: 1, kind: "floaty", buoyancy: 0.9, settlingSpeed: 0, flowCoupling: 1, settled: false }];
      const carbonBefore = sim.envFields.total(ENV_C);
      for (let t = 0; t < 200; t += 1) internals.updateFood(1);
      const particle = sim.state.chemicalParticles.find((p) => p.id === 9);
      const left = particle?.energy ?? 0;
      const carbonGained = sim.envFields.total(ENV_C) - carbonBefore;
      if (rate > 0) {
        assert.ok(left < 0.8 * Math.pow(1 - rate, 190), `the particle dissolved (${left})`);
        assert.ok(carbonGained > 0, "the dissolved part became carbon");
      } else {
        assert.equal(left, 0.8, "nothing dissolves at 0");
        assert.ok(Math.abs(carbonGained) < 1e-12, "and no carbon appears");
      }
    }
  });

  test("ecology: a new feeding pathway starts tuned to the water where the cell lives", () => {
    const { sim, cell } = world();
    const settings = { ...sim.settings, evolutionaryJumpRate: 1, baseMutationRate: 0 };
    const rng = seeded(3);
    let checked = 0;
    for (let k = 0; k < 400 && checked < 5; k += 1) {
      const traits = copyHeritable(cell);
      const jump = mutateHeritable(traits, settings, LIMITS, rng, 1, 0.83);
      if (jump?.feature !== "pathway" || !jump.gained) continue;
      const added = traits.pathways!.findIndex((value, i) => value > 0 && (cell.pathways?.[i] ?? 0) === 0);
      assert.ok(added > 0, "a pathway was added");
      assert.ok(Math.abs(traits.enzymeTemp![added] - 0.83) < 0.25, `optimum ${traits.enzymeTemp![added]} near the local 0.83`);
      checked += 1;
    }
    assert.ok(checked >= 3, `saw ${checked} new pathways`);
  });

  test("ecology: specialists beat mixed feeders; a weak new pathway costs a grazer little", () => {
    const { sim, cell } = world();
    const effective = (pathways: number[], specialization?: number) => {
      cell.pathways = pathways.slice();
      deriveTraits(cell, { ...sim.settings, specialization }, LIMITS);
      return cell.enzymes!;
    };
    assert.deepEqual(effective([1, 0, 0, 0, 0]), [1, 0, 0, 0, 0], "a pure grazer is untouched");
    assert.equal(effective([0, 0, 1, 0, 0])[2], 1, "a pure light-feeder works at full strength");
    const weak = effective([1, 0, 0.1, 0, 0]);
    assert.ok(weak[0] > 0.95 && weak[0] < 1, `a weak light enzyme costs a few percent of grazing (${weak[0]})`);
    assert.ok(weak[2] > 0.05 && weak[2] < 0.1, `and works at reduced strength (${weak[2]})`);
    const both = effective([1, 0, 1, 0, 0]);
    assert.ok(both[0] + both[2] < 1.5, `a full generalist gets less than 1.5 specialists' worth (${both[0] + both[2]})`);
    assert.deepEqual(effective([1, 0, 1, 0, 0], 0), [1, 0, 1, 0, 0], "0 turns the trade-off off");
  });

  test("ecology: pathway budget (NR-1) spares a weak newcomer and favours specialists above 1", () => {
    const { sim, cell } = world();
    const effective = (pathways: number[], pathwayBudget: number) => {
      cell.pathways = pathways.slice();
      deriveTraits(cell, { ...sim.settings, pathwayBudget }, LIMITS);
      return cell.enzymes!;
    };
    const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
    assert.deepEqual(effective([1, 0, 0, 0, 0], 1.3), [1, 0, 0, 0, 0], "a pure grazer is untouched");
    assert.deepEqual(effective([0.6, 0, 0.3, 0, 0], 1.3), [0.6, 0, 0.3, 0, 0], "under one full pathway nothing is shared");
    const weak = effective([1, 0, 0.1, 0, 0], 1);
    assert.ok(near(weak[2], 0.1 / 1.1) && near(weak[0], 1 / 1.1), `a weak light enzyme works at nearly full value (${weak[2]})`);
    const even = effective([1, 0, 1, 0, 0], 1);
    assert.ok(near(even[0] + even[2], 1), "at 1 a full generalist earns what one specialist earns");
    const harsh = effective([1, 0, 1, 0, 0], 1.3);
    assert.ok(near(harsh[0] + harsh[2], 2 * Math.pow(2, -1.3)) && harsh[0] + harsh[2] < 0.85, `above 1 it earns less (${harsh[0] + harsh[2]})`);
    const less = effective([0.8, 0, 1, 0, 0], 1.3)[2];
    assert.ok(less > harsh[2], "giving up grazing raises the other pathways' share");
    const hunter = effective([1, 0, 0.5, 0.3, 0], 1);
    assert.ok(near(hunter[0], 1 / 1.5) && near(hunter[2], 0.5 / 1.8), "engulfing takes budget from the chemistries, not from grazing");
    // The old rule is used at 0.
    const old = effective([1, 0, 1, 0, 0], 0);
    assert.ok(near(old[0] + old[2], 2 * (1 - (sim.settings.specialization ?? 0.35))), "0 keeps the specialist-advantage rule");
  });

  test("ecology: weak engulfing barely costs grazing; a committed predator mostly lives on prey", () => {
    const eff = (engulf: number) => grazeEfficiency({ enzymes: [1, 0, 0, engulf, 0] });
    assert.ok(eff(0.1) > 0.98 && eff(0.12) > 0.97, "a weak engulfer still grazes");
    assert.ok(eff(0.2) > 0.7 && eff(0.2) < 0.8, `a level-1 predator keeps about three quarters of its grazing (${eff(0.2)})`);
    assert.ok(eff(0.4) < 0.1, `a level-2 predator grazes little (${eff(0.4)})`);
    assert.equal(eff(0.6), 0, "a strong predator cannot graze");
  });

  test("ecology: weak engulfing swallows much smaller cells; without it nothing happens", () => {
    const { sim, cell, internals } = world();
    sim.applyCommand({ type: "seedProtocells", count: 1, x: cell.x + 3, y: cell.y });
    const prey = sim.state.protocells[1];
    cell.baseSize = cell.size = 6;
    prey.baseSize = prey.size = 2.4;
    prey.energy = 40;
    // No engulfing: nothing is eaten.
    internals.rebuildSpatialGrids();
    const dead = new Set<number>();
    for (let k = 0; k < 50; k += 1) internals.tryScavenge(cell, dead, new Set());
    assert.equal(dead.size, 0, "a pure grazer eats no cells");
    // Weak engulfing (0.15, below the 0.2 predator threshold): the small neighbour is eventually eaten.
    cell.pathways = [1, 0, 0, 0.15, 0];
    deriveTraits(cell, sim.settings, LIMITS);
    assert.equal(cell.features.carnivorous, undefined, "still not a predator");
    const preyIncome = sim.income[INCOME.prey];
    for (let k = 0; k < 50 && dead.size === 0; k += 1) internals.tryScavenge(cell, dead, new Set());
    assert.ok(dead.has(prey.id), "the small cell was swallowed");
    assert.ok(sim.income[INCOME.prey] > preyIncome, "and it paid");
    // A neighbour as big as the engulfer is out of reach.
    const { sim: sim2, cell: big, internals: in2 } = world(6);
    sim2.applyCommand({ type: "seedProtocells", count: 1, x: big.x + 3, y: big.y });
    big.pathways = [1, 0, 0, 0.15, 0];
    deriveTraits(big, sim2.settings, LIMITS);
    sim2.state.protocells[1].size = big.size;
    in2.rebuildSpatialGrids();
    const dead2 = new Set<number>();
    for (let k = 0; k < 50; k += 1) in2.tryScavenge(big, dead2, new Set());
    assert.equal(dead2.size, 0, "an equal-sized neighbour is safe");
    assert.ok(ENZYME.engulf === 3);
  });

  test("food web: producer-first founders are weak chemical feeders that cannot graze; off, they are grazers", () => {
    const { cell: grazer } = world(7);
    assert.deepEqual(grazer.pathways, [1, 0, 0, 0, 0]);
    const { cell: producer } = world(7, { producerFirst: 1 });
    assert.equal(producer.pathways![ENZYME.graze], 0);
    assert.ok(producer.pathways![ENZYME.chemolith] > 0 && producer.pathways![ENZYME.chemolith] <= 0.3);
    assert.equal(grazeEfficiency({ enzymes: producer.enzymes! }), 0, "it cannot graze");
    // Same random draws either way: everything but the pathways matches.
    assert.equal(producer.buoyancy, grazer.buoyancy);
    assert.equal(producer.receptor, grazer.receptor);
  });

  test("food web: carbon currency: a full cell without carbon cannot divide; food brings carbon", () => {
    type Carbon = { canDivide(cell: Protocell): boolean; gainCarbon(cell: Protocell, energy: number): void; carbonQuota(cell: Protocell): number };
    const { sim, cell } = world(8, { carbonCurrency: 1 });
    const carbon = sim as unknown as Carbon;
    cell.energy = cell.maxEnergy;
    assert.equal(carbon.canDivide(cell), false, "energy alone is not enough");
    carbon.gainCarbon(cell, carbon.carbonQuota(cell));
    assert.equal(carbon.canDivide(cell), true);
    const { sim: off, cell: plain } = world(8);
    plain.energy = plain.maxEnergy;
    assert.equal((off as unknown as Carbon).canDivide(plain), true, "off: energy alone divides, as before");
    assert.equal(plain.carbon, undefined);
  });

  test("food web: carbon survives a save and daughters share the surplus", () => {
    const { sim, cell } = world(9, { carbonCurrency: 1 });
    cell.carbon = 100;
    cell.energy = cell.maxEnergy;
    const loaded = new AbiogenesisSim(sim.settings, 9);
    loaded.rebuildSimulationFromState(JSON.parse(JSON.stringify(sim.getSerializableSnapshot())));
    assert.equal(loaded.state.protocells[0].carbon, 100);
    const daughters = (sim as unknown as { splitCell(cell: Protocell): Protocell[] }).splitCell(cell);
    assert.equal(daughters[0].carbon, 30);
    assert.equal(daughters[1].carbon, 30);
  });
}
