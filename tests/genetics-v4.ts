// Evolution v4 genetics (docs/EVOLUTION_V4_PLAN.md, 1a-1b): gene duplication, dormant genes
// (silent, free, drifting, decaying, waking) and an evolvable step size.

import assert from "node:assert/strict";
import { AbiogenesisSim, V4_DEFAULTS } from "../src/abiogenesis/sim";
import { ENZYME, V4, copyHeritable, deriveTraits, mutateHeritable, type HeredityLimits, type V4Genetics } from "../src/abiogenesis/bio/heredity";
import type { AbiogenesisSettings, Protocell } from "../src/abiogenesis/state";
import { ENV_T } from "../src/abiogenesis/env/fields";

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

function founder(): { sim: AbiogenesisSim; cell: Protocell; settings: AbiogenesisSettings } {
  const sim = new AbiogenesisSim({ worldWidth: 640, worldHeight: 360, abiogenesisRate: 0, dayNightMode: "off" }, 7);
  sim.applyCommand({ type: "seedProtocells", count: 1, x: 320, y: 180 });
  return { sim, cell: sim.state.protocells[0], settings: sim.settings };
}

function controls(overrides: Partial<V4Genetics>, seed = 11): V4Genetics {
  return { rng: seeded(seed), duplication: 0, wakeRate: 0, silenceRate: 0, stepSizeEvolution: 0, switchingJump: 0, plasmidJump: 0, ...overrides };
}

export function registerGeneticsV4Tests(test: (name: string, run: () => void) => void): void {
  test("v4 genetics: a dormant pathway costs nothing and does nothing", () => {
    const { cell, settings } = founder();
    deriveTraits(cell, settings, LIMITS);
    const upkeep = cell.geneUpkeep;
    cell.dormant = [0, 0, 0.6, 0, 0];
    cell.dormantTemp = [0.5, 0.5, 0.5, 0.5, 0.5];
    deriveTraits(cell, settings, LIMITS);
    assert.equal(cell.enzymes![ENZYME.photo], 0, "no light harvesting");
    assert.equal(cell.enzymes![ENZYME.graze], 1, "no specialist cost to grazing");
    assert.equal(cell.geneUpkeep, upkeep, "no upkeep");
  });

  test("v4 genetics: dormant genes wake at the set rate, decay otherwise, and never wake as engulfing", () => {
    const { cell, settings } = founder();
    const quiet = { ...settings, baseMutationRate: 0, evolutionaryJumpRate: 0 };
    cell.dormant = [0, 0, 0.6, 0, 0];
    cell.dormantTemp = [0.5, 0.5, 0.42, 0.5, 0.5];
    // Wake rate 1: the next daughter has it working, at its dormant strength and optimum.
    const woken = copyHeritable(cell);
    mutateHeritable(woken, quiet, LIMITS, seeded(1), 1, undefined, controls({ wakeRate: 1 }));
    assert.ok(Math.abs(woken.pathways![ENZYME.photo] - 0.6 * (1 - V4.dormantDecay)) < 1e-9, `woke at ${woken.pathways![ENZYME.photo]}`);
    assert.equal(woken.enzymeTemp![ENZYME.photo], 0.42);
    assert.equal(woken.dormant, undefined, "nothing left dormant");
    // Wake rate 0: it stays silent and decays a little each division.
    let line = copyHeritable(cell);
    for (let k = 0; k < 100; k += 1) {
      mutateHeritable(line, quiet, LIMITS, seeded(k), 1, undefined, controls({ duplication: 0.0001 }, k));
      line = { ...line, pathways: line.pathways!.slice(), dormant: line.dormant?.slice(), dormantTemp: line.dormantTemp?.slice() };
    }
    assert.equal(line.pathways![ENZYME.photo], 0, "still silent");
    assert.ok(Math.abs(line.dormant![ENZYME.photo] - 0.6 * Math.pow(1 - V4.dormantDecay, 100)) < 1e-9, `decayed to ${line.dormant![ENZYME.photo]}`);
  });

  test("v4 genetics: a new chemistry pathway arises as a silent copy of the strongest one; engulfing still starts weak", () => {
    const { cell, settings } = founder();
    const jumpy = { ...settings, baseMutationRate: 0, evolutionaryJumpRate: 1 };
    let dormantSeen = 0;
    let engulfSeen = 0;
    for (let k = 0; k < 400; k += 1) {
      const t = copyHeritable(cell);
      const jump = mutateHeritable(t, jumpy, LIMITS, seeded(100 + k), 1, 0.3, controls({ duplication: 1 }, k));
      if (jump?.feature !== "pathway") continue;
      if (t.pathways![ENZYME.engulf] > 0) {
        engulfSeen += 1;
        assert.ok(t.pathways![ENZYME.engulf] <= 0.15, "engulfing starts weak and working");
        continue;
      }
      const k2 = t.dormant!.findIndex((value) => value > 0);
      assert.ok(k2 > 0, "a dormant chemistry pathway");
      assert.ok(t.dormant![k2] >= V4.duplicateMin && t.dormant![k2] <= V4.duplicateMin + V4.duplicateSpread, `copy at ${t.dormant![k2]} of grazing's 1`);
      assert.equal(t.pathways![k2], 0, "silent, not working");
      assert.ok(Math.abs(t.dormantTemp![k2] - 0.3) < 0.25, "tuned to the local water");
      dormantSeen += 1;
    }
    assert.ok(dormantSeen >= 20 && engulfSeen >= 1, `saw ${dormantSeen} duplicates, ${engulfSeen} engulfing starts`);
  });

  test("v4 genetics: silencing keeps at least one working pathway and never touches engulfing", () => {
    const { cell, settings } = founder();
    const quiet = { ...settings, baseMutationRate: 0, evolutionaryJumpRate: 0 };
    cell.pathways = [1, 0, 0.5, 0.15, 0];
    const t = copyHeritable(cell);
    mutateHeritable(t, quiet, LIMITS, seeded(3), 1, undefined, controls({ silenceRate: 1 }));
    const working = t.pathways!.filter((value) => value > 0).length;
    assert.ok(working >= 1, "something still works");
    assert.equal(t.pathways![ENZYME.engulf], 0.15, "engulfing untouched");
    assert.equal(t.dormant![ENZYME.graze], 1, "grazing went silent first, at full strength");
    assert.equal(t.pathways![ENZYME.photo], 0.5, "and the light pathway kept working (a pure light-feeder)");
  });

  test("v4 genetics: the step size is inherited and evolves within bounds; off, it changes nothing", () => {
    const { cell, settings } = founder();
    const always = { ...settings, baseMutationRate: 1, evolutionaryJumpRate: 0 };
    let t = copyHeritable(cell);
    for (let k = 0; k < 300; k += 1) {
      mutateHeritable(t, always, LIMITS, seeded(k), 1, undefined, controls({ stepSizeEvolution: 0.3 }, k));
      assert.ok(t.stepScale! >= V4.minStepScale && t.stepScale! <= V4.maxStepScale);
      t = { ...t, pathways: t.pathways!.slice() };
    }
    assert.notEqual(t.stepScale, 1, "it moved");
    // With step-size evolution off, a stored step scale is ignored: identical to a cell without one.
    const a = copyHeritable(cell);
    const b = copyHeritable(cell);
    b.stepScale = 2.5;
    mutateHeritable(a, always, LIMITS, seeded(9), 1, undefined, controls({ wakeRate: 0.5 }));
    mutateHeritable(b, always, LIMITS, seeded(9), 1, undefined, controls({ wakeRate: 0.5 }));
    assert.deepEqual(b.pathways, a.pathways);
    assert.equal(b.buoyancy, a.buoyancy);
  });

  test("v4 genetics: a regulated cell runs the pathway that pays here and turns the other down", () => {
    const sim = new AbiogenesisSim({ worldWidth: 640, worldHeight: 360, abiogenesisRate: 0, dayNightMode: "off" }, 7);
    sim.applyCommand({ type: "seedProtocells", count: 1, x: 320, y: 6 });
    const cell = sim.state.protocells[0];
    const internals = sim as unknown as { regulateExpression(cell: Protocell): void };
    cell.pathways = [1, 0, 0.8, 0, 0];
    cell.enzymeTemp = [0.5, 0.5, sim.envFields.sample(ENV_T, cell.x, cell.y), 0.5, 0.5];
    deriveTraits(cell, sim.settings, LIMITS);
    const fixedPhoto = cell.enzymes![ENZYME.photo];
    const fixedUpkeep = cell.geneUpkeep;
    assert.equal(cell.expression, undefined, "no regulator, no regulation state");
    cell.switching = 1;
    deriveTraits(cell, sim.settings, LIMITS);
    assert.ok(cell.geneUpkeep > fixedUpkeep, "the regulator costs upkeep");
    // Bright surface water and nothing grazed lately: light wins.
    for (let k = 0; k < 30; k += 1) {
      cell.grazeAccum = 0;
      internals.regulateExpression(cell);
    }
    assert.ok(cell.expression![ENZYME.photo] > 0.95, `light turned up (${cell.expression![ENZYME.photo]})`);
    assert.ok(cell.expression![ENZYME.graze] < 0.15, `grazing turned down (${cell.expression![ENZYME.graze]})`);
    assert.ok(cell.enzymes![ENZYME.photo] > fixedPhoto, `the light pathway works better than in an unregulated mixed feeder (${cell.enzymes![ENZYME.photo]} vs ${fixedPhoto})`);
    // Then plenty of grazing: it swings back.
    for (let k = 0; k < 30; k += 1) {
      cell.grazeAccum = 5;
      internals.regulateExpression(cell);
    }
    assert.ok(cell.expression![ENZYME.graze] > 0.95 && cell.expression![ENZYME.photo] < 0.15, "grazing back up");
  });

  test("v4 genetics: a regulator only appears on a cell with two working pathways", () => {
    const { cell, settings } = founder();
    const quiet = { ...settings, baseMutationRate: 0.18, evolutionaryJumpRate: 0 };
    const t = copyHeritable(cell);
    mutateHeritable(t, quiet, LIMITS, seeded(1), 1, undefined, controls({ switchingJump: 1 }));
    assert.equal(t.switching, undefined, "a pure grazer gets none");
    cell.pathways = [1, 0, 0.3, 0, 0];
    const t2 = copyHeritable(cell);
    mutateHeritable(t2, quiet, LIMITS, seeded(1), 1, undefined, controls({ switchingJump: 1 }));
    assert.ok(t2.switching! >= V4.switchingStart && t2.switching! <= V4.switchingStart + V4.switchingSpread, `a weak regulator (${t2.switching})`);
  });

  test("v4 genetics: v4 never draws from the main random stream", () => {
    const { cell, settings } = founder();
    const count = (v4: V4Genetics | null): number => {
      let draws = 0;
      const main = seeded(21);
      const counted = () => {
        draws += 1;
        return main();
      };
      const t = copyHeritable(cell);
      mutateHeritable(t, { ...settings, baseMutationRate: 1 }, LIMITS, counted, 1, undefined, v4);
      return draws;
    };
    assert.equal(count(controls({ stepSizeEvolution: 0.3, wakeRate: 1, silenceRate: 1 })), count(null));
  });

  test("v4 genetics: on by default in terrain worlds, off in classic", () => {
    const v4Of = (variant: string) => (new AbiogenesisSim({ environmentVariant: variant as AbiogenesisSettings["environmentVariant"], worldWidth: 640, worldHeight: 360 }, 3) as unknown as { v4Genetics(): V4Genetics | null }).v4Genetics();
    assert.equal(v4Of("classic"), null);
    const terrain = v4Of("terrarium");
    assert.ok(terrain);
    assert.equal(terrain!.duplication, V4_DEFAULTS.geneDuplication);
    assert.equal(terrain!.wakeRate, V4_DEFAULTS.dormantWakeRate);
  });
}
