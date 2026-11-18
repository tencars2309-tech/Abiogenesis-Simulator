// Environment field tests (WP-30). See src/abiogenesis/env/fields.ts.

import assert from "node:assert/strict";
import { AbiogenesisSim } from "../src/abiogenesis/sim";
import { ENV_C, ENV_O, ENV_R, ENV_T, EnvironmentFields, type EnvFieldBudget, type EnvFieldId } from "../src/abiogenesis/env/fields";
import { CLASSIC_VENTS } from "../src/world/classicGeometry";
import { metabolize } from "../src/abiogenesis/bio/metabolism";
import { ENZYME } from "../src/abiogenesis/bio/genome";
import type { AbiogenesisSettings, AbiogenesisState } from "../src/abiogenesis/state";

const CLASSIC: Partial<AbiogenesisSettings> = { environmentVariant: "classic", worldWidth: 1280, worldHeight: 720 };

function net(budget: EnvFieldBudget): number {
  return (
    budget.emitted +
    budget.deposited +
    budget.boundaryIn -
    budget.consumed -
    budget.reacted -
    budget.decayed -
    budget.boundaryOut
  );
}

function stripEnv(state: AbiogenesisState): AbiogenesisState {
  const copy = { ...state, settings: { ...state.settings } };
  delete copy.env;
  delete copy.settings.environmentFieldsEnabled;
  return copy;
}

function assertBalanced(fields: EnvironmentFields, field: EnvFieldId, stock0: number, label: string): void {
  const budget = fields.budgets[field];
  const delta = fields.total(field) - stock0;
  const error = Math.abs(delta - net(budget));
  const gross = budget.emitted + budget.deposited + budget.boundaryIn;
  assert.ok(gross > 0, `${label}: nothing flowed in, so the balance proves nothing`);
  assert.ok(
    error <= Math.abs(delta) * 0.01,
    `${label} mass balance off by ${error.toFixed(4)} (${((error / Math.max(1e-9, Math.abs(delta))) * 100).toFixed(3)}% of the change ${delta.toFixed(3)}); ` +
      `budget ${JSON.stringify(budget)}`
  );
}

// One shared default classic run (fields only read the sim, so the plume check
// at tick 1,000 and the mass balance at tick 2,000 can share it).
let sharedRun: { sim: AbiogenesisSim; r0: number; o0: number } | undefined;
function classicRunAt(ticks: number): { sim: AbiogenesisSim; r0: number; o0: number } {
  if (!sharedRun) {
    const sim = new AbiogenesisSim(CLASSIC, 0x5eed0030);
    sharedRun = { sim, r0: sim.envFields.total(ENV_R), o0: sim.envFields.total(ENV_O) };
  }
  const { sim } = sharedRun;
  assert.ok(sim.state.elapsedTicks <= ticks, "shared run already past the requested tick");
  while (sim.state.elapsedTicks < ticks) sim.step(1);
  return sharedRun;
}

export function registerEnvFieldTests(test: (name: string, run: () => void) => void): void {
  test("env fields: vent plumes carry R up; O is higher near the top than near the floor (tick 1,000)", () => {
    const { sim } = classicRunAt(1_000);
    const fields = sim.envFields;
    const width = sim.settings.worldWidth;
    const height = sim.settings.worldHeight;

    // Tallest vent = smallest mouth y.
    const tallest = sim.state.vents.reduce((best, vent) => (vent.y < best.y ? vent : best));
    const mouthX = tallest.x + (CLASSIC_VENTS[tallest.id - 1]?.lean ?? 0) * width;
    const aboveVent = fields.meanIn(ENV_R, mouthX - 40, tallest.y - 220, mouthX + 40, tallest.y - 10);
    // Far from vents: the upper-left corner, away from every mouth.
    const farLeft = fields.meanIn(ENV_R, 0, 0, width * 0.12, height * 0.3);
    assert.ok(aboveVent > farLeft * 2, `R above the tallest vent ${aboveVent.toFixed(4)} vs far field ${farLeft.toFixed(4)}`);
    assert.ok(fields.meanIn(ENV_T, mouthX - 40, tallest.y - 120, mouthX + 40, tallest.y - 10) > fields.params.ambientTemperature);

    const nearTop = fields.meanIn(ENV_O, 0, 0, width, height * 0.1);
    const nearFloor = fields.meanIn(ENV_O, 0, height * 0.6, width, height);
    assert.ok(nearTop > nearFloor, `O near the top ${nearTop.toFixed(4)} vs near the floor ${nearFloor.toFixed(4)}`);
  });

  test("env fields: R and O mass balance over a 2,000-tick classic run", () => {
    const { sim, r0, o0 } = classicRunAt(2_000);
    const fields = sim.envFields;
    assertBalanced(fields, ENV_R, r0, "R");
    assertBalanced(fields, ENV_O, o0, "O");
    const budget = fields.budgets[ENV_R];
    assert.ok(budget.reacted > 0 && budget.decayed > 0 && budget.boundaryOut > 0, "R should react, decay and leave the tank");
  });

  test("env fields: biology deposit/uptake are booked and conserve C", () => {
    const sim = new AbiogenesisSim(CLASSIC, 0x00c0ffee);
    const fields = sim.envFields;
    const c0 = fields.total(ENV_C);
    for (let tick = 0; tick < 400; tick += 1) {
      fields.deposit(ENV_C, 300 + (tick % 50) * 12, 250, 0.2);
      if (tick % 3 === 0) {
        const taken = fields.uptake(ENV_C, 420, 250, 0.15);
        assert.ok(taken >= 0 && taken <= 0.15 + 1e-6, `uptake returned ${taken}`);
      }
      sim.step(1);
    }
    assert.ok(fields.budgets[ENV_C].consumed > 0, "uptake should have taken some C");
    assertBalanced(fields, ENV_C, c0, "C");
    // Uptake can never take more than is there.
    const x = 640;
    const y = 120;
    const before = fields.sample(ENV_C, x, y);
    const taken = fields.uptake(ENV_C, x, y, 1e6);
    assert.ok(taken <= before * 4 + 1e-6, "uptake took more than the four surrounding nodes hold");
    assert.equal(fields.uptake(ENV_C, x, y, 1e6), 0, "a drained spot has nothing left to take");
  });

  test("metabolism: chemolith runs on ambient oxidant in anoxic water, but needs reductant", () => {
    const sim = new AbiogenesisSim(CLASSIC, 0x0c4e3011);
    const fields = sim.envFields;
    const x = 640;
    const y = 300;
    // Make the spot anoxic, then give it vent fluid.
    while (fields.uptake(ENV_O, x, y, 1e6) > 0);
    assert.ok(fields.sample(ENV_O, x, y) < 1e-9, "spot should be anoxic");
    fields.deposit(ENV_R, x, y, 2);
    const profile = { enzymes: [0, 1, 0, 0, 0], enzymeTemp: [0.5, fields.sample(ENV_T, x, y), 0.5, 0.5, 0.5], oxygenTolerance: 1 };
    profile.enzymes[ENZYME.chemolith] = 1;
    const r0 = fields.sample(ENV_R, x, y);
    const fed = metabolize(profile, x, y, 1, 1, fields);
    assert.ok(fed.chemolith > 0.001, `anoxic chemolith should earn energy, got ${fed.chemolith}`);
    assert.ok(fields.sample(ENV_R, x, y) < r0, "chemolith should consume reductant");
    // No reductant: nothing to burn.
    while (fields.uptake(ENV_R, x, y, 1e6) > 0);
    assert.equal(metabolize(profile, x, y, 1, 1, fields).chemolith, 0);
  });

  test("env fields: sample, gradient and light behave", () => {
    const sim = new AbiogenesisSim(CLASSIC, 7);
    const fields = sim.envFields;
    fields.deposit(ENV_C, 640, 200, 5);
    const out = { x: 0, y: 0 };
    fields.gradient(ENV_C, 630, 200, out);
    assert.ok(out.x > 0, "gradient should point toward the deposit (+x)");
    fields.gradient(ENV_C, 652, 200, out);
    assert.ok(out.x < 0, "gradient should point toward the deposit (-x)");
    assert.ok(fields.sample(ENV_C, 640, 200) > fields.sample(ENV_C, 500, 200));
    assert.ok(fields.light(640, 0) > fields.light(640, 360) && fields.light(640, 360) > fields.light(640, 700));
    assert.ok(Math.abs(fields.light(640, 0) - 1) < 1e-12);
    fields.params.dayFactor = 0;
    assert.equal(fields.light(640, 0), 0);
  });

  test("env fields: deterministic, rock stays empty, never perturb the sim (A/B with fields off)", () => {
    const run = (enabled: boolean): AbiogenesisSim => {
      const sim = new AbiogenesisSim({ ...CLASSIC, environmentFieldsEnabled: enabled }, 0x0ab0ab);
      sim.applyCommand({ type: "seedProtocells", count: 16, x: 640, y: 300 });
      for (let tick = 0; tick < 400; tick += 1) sim.step(1);
      return sim;
    };
    const first = run(true);
    const second = run(true);
    const off = run(false);
    const a = first.getStateSnapshot();
    assert.deepEqual(a.env, second.getStateSnapshot().env, "same seed and ticks must give identical fields");
    assert.deepEqual(stripEnv(a), stripEnv(off.getStateSnapshot()), "fields must not change anything else in the sim");
    const fields = first.envFields;
    for (let index = 0; index < fields.solid.length; index += 1) {
      if (!fields.solid[index]) continue;
      for (const grid of fields.grids) assert.equal(grid[index], 0, `rock node ${index} holds solute`);
    }
    for (const grid of fields.grids) for (const value of grid) assert.ok(Number.isFinite(value) && value >= 0);
  });

  test("env fields: save/load round-trips exactly and resumes identically; old saves get fresh fields", () => {
    const original = new AbiogenesisSim(CLASSIC, 0x10ad);
    for (let tick = 0; tick < 250; tick += 1) original.step(1);
    const saved = JSON.parse(JSON.stringify(original.getStateSnapshot())) as AbiogenesisState;
    assert.ok(saved.env, "snapshot must carry env");
    const encodedSize = JSON.stringify(saved.env).length;
    assert.ok(encodedSize < 200_000, `env save is ${encodedSize} bytes`);

    const resumed = new AbiogenesisSim(CLASSIC, 1);
    resumed.rebuildSimulationFromState(saved);
    assert.deepEqual(resumed.envFields.serialize(), original.envFields.serialize());
    for (let tick = 0; tick < 150; tick += 1) {
      original.step(1);
      resumed.step(1);
    }
    assert.deepEqual(resumed.envFields.serialize(), original.envFields.serialize(), "resumed fields diverged");

    // Lossy compact encoding: within one quantization step.
    const compact = original.envFields.serialize("u16");
    const restored = new EnvironmentFields(original.settings, original.state.flowField);
    restored.restore(compact, original.settings, original.state.flowField);
    for (const field of [ENV_T, ENV_R, ENV_O, ENV_C]) {
      const key = (["T", "R", "O", "C"] as const)[field];
      const step = (compact.scales?.[key] ?? 0) / 65535;
      const a = original.envFields.grids[field];
      const b = restored.grids[field];
      for (let index = 0; index < a.length; index += 1) assert.ok(Math.abs(a[index] - b[index]) <= step * 0.5 + 1e-7);
    }

    // A save from before WP-30 has no env: it loads with fresh fields.
    const legacy = JSON.parse(JSON.stringify(saved)) as AbiogenesisState;
    delete legacy.env;
    const fresh = new AbiogenesisSim(CLASSIC, 2);
    fresh.rebuildSimulationFromState(legacy);
    assert.equal(fresh.envFields.total(ENV_R), 0);
    assert.equal(fresh.envFields.updates, 0);
    assert.ok(fresh.envFields.total(ENV_O) > 0);
    // Garbage env is ignored the same way instead of failing the load.
    const garbage = JSON.parse(JSON.stringify(saved)) as AbiogenesisState & { env: unknown };
    garbage.env = { version: 1, width: 120, height: 70, encoding: "f32", fields: { T: "!!", R: 3 } };
    fresh.rebuildSimulationFromState(garbage as AbiogenesisState);
    assert.equal(fresh.envFields.total(ENV_R), 0);
  });
}
