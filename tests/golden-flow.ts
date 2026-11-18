// Golden flow test (WP-05).
//
// INVARIANT 1 (docs/UPSCALE_PLAN.md, section 0): classic flow physics is frozen.
// This test pins the classic environment's flow field, vent states, food
// emitters and bottom seeps after a fixed, biology-free run. If it fails, a
// change has altered the flow the owner wants preserved. Fix the change; do not
// regenerate the golden. The golden may only be regenerated deliberately with:
//
//   node scripts/run-core-tests.mjs --update-golden
//
// and only when the owner has explicitly approved a change to classic flow.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { AbiogenesisSim } from "../src/abiogenesis/sim";
import type { AbiogenesisSettings, AbiogenesisState } from "../src/abiogenesis/state";

declare const __ABIogenesis_UPDATE_GOLDEN__: boolean;
declare const __ABIogenesis_SOAK__: boolean;

const GOLDEN_SEED = 0x0c1a551c;
const GOLDEN_TICKS = 3_000;
// Since WP-13 the full 3,000-tick run is cheap enough for the everyday suite.
// Keep this equal to GOLDEN_TICKS unless flow gets expensive again.
const QUICK_GOLDEN_TICKS = GOLDEN_TICKS;
// Tick 100 is an early checkpoint that also keeps the self-check cheap.
const GOLDEN_CHECKPOINT_TICKS = [100, 500, 1_500, 3_000];
const GOLDEN_SETTINGS: Partial<AbiogenesisSettings> = {
  environmentVariant: "classic",
  worldWidth: 1280,
  worldHeight: 720,
  // Biology stays out of the golden run: no spontaneous origin of life.
  abiogenesisRate: 0,
  // Deep-time forcing (vent drift, marine snow) is also off: it would change vents.
  forcingEnabled: false,
  habitatEnabled: false
};

const INVARIANT_REFERENCE = "invariant 1 (classic flow physics is frozen) in docs/UPSCALE_PLAN.md section 0";
const UPDATE_COMMAND = "node scripts/run-core-tests.mjs --update-golden";

type FlowCheckpoint = {
  tick: number;
  hash: string;
  meanFlowSpeed: string;
};

type FlowGolden = {
  comment: string;
  seed: string;
  settings: Partial<AbiogenesisSettings>;
  ticks: number;
  finalHash: string;
  checkpoints: FlowCheckpoint[];
};

function updateGoldenRequested(): boolean {
  return typeof __ABIogenesis_UPDATE_GOLDEN__ !== "undefined" && __ABIogenesis_UPDATE_GOLDEN__;
}

function fullGoldenRequested(): boolean {
  return updateGoldenRequested() || (typeof __ABIogenesis_SOAK__ !== "undefined" && __ABIogenesis_SOAK__);
}

function goldenPath(): string {
  // The test bundle runs from a temporary directory, so locate the project from
  // the runner script (scripts/run-core-tests.mjs), falling back to the cwd.
  const candidates = [
    process.argv[1] ? resolve(dirname(process.argv[1]), "..") : undefined,
    process.cwd()
  ];
  for (const root of candidates) {
    if (root && existsSync(join(root, "tests", "core-tests.ts"))) {
      return join(root, "tests", "golden", "flow-classic.json");
    }
  }
  throw new Error("golden flow test could not locate the project root (expected tests/core-tests.ts)");
}

function fixed(value: number | undefined): string {
  if (value === undefined) return "u";
  const text = value.toFixed(6);
  return text === "-0.000000" ? "0.000000" : text;
}

function canonicalFlowState(state: AbiogenesisState): string {
  const parts: string[] = [];
  const field = state.flowField;
  parts.push(`flow:${field.width}x${field.height}`);
  parts.push(`vx:${field.vx.map(fixed).join(",")}`);
  parts.push(`vy:${field.vy.map(fixed).join(",")}`);
  for (const vent of state.vents) {
    parts.push(
      `vent:${vent.id}:${[
        vent.x,
        vent.y,
        vent.radius,
        vent.activity,
        vent.targetActivity,
        vent.pulseTimer,
        vent.pulseStrength,
        vent.phase,
        vent.direction,
        vent.spread,
        vent.jet
      ]
        .map(fixed)
        .join(",")}`
    );
  }
  for (const emitter of state.foodEmitters) {
    parts.push(
      `emitter:${emitter.id}:${emitter.kind}:${[
        emitter.x,
        emitter.y,
        emitter.output,
        emitter.flowStrength,
        emitter.direction,
        emitter.spread,
        emitter.activity
      ]
        .map(fixed)
        .join(",")}`
    );
  }
  for (const seep of state.bottomSeeps) {
    parts.push(
      `seep:${seep.id}:${seep.kind}:${[
        seep.x,
        seep.y,
        seep.x2,
        seep.y2,
        seep.output,
        seep.spread,
        seep.flowStrength,
        seep.activity
      ]
        .map(fixed)
        .join(",")}`
    );
  }
  return parts.join("\n");
}

function hashFlowState(state: AbiogenesisState): string {
  return createHash("sha256").update(canonicalFlowState(state)).digest("hex");
}

function meanFlowSpeed(state: AbiogenesisState): string {
  const { vx, vy } = state.flowField;
  let total = 0;
  for (let index = 0; index < vx.length; index += 1) total += Math.hypot(vx[index], vy[index]);
  return fixed(total / Math.max(1, vx.length));
}

function createGoldenSim(): AbiogenesisSim {
  // Biology stays off: no protocells are seeded.
  const sim = new AbiogenesisSim(GOLDEN_SETTINGS, GOLDEN_SEED);
  assert.equal(sim.state.protocells.length, 0, "the golden flow run must not contain protocells");
  return sim;
}

function runGoldenFlow(sim: AbiogenesisSim, ticks: number): FlowCheckpoint[] {
  const checkpoints: FlowCheckpoint[] = [];
  for (let tick = 1; tick <= ticks; tick += 1) {
    sim.step(1);
    if (GOLDEN_CHECKPOINT_TICKS.includes(tick)) {
      checkpoints.push({ tick, hash: hashFlowState(sim.state), meanFlowSpeed: meanFlowSpeed(sim.state) });
    }
  }
  return checkpoints;
}

function readGolden(): FlowGolden {
  const path = goldenPath();
  if (!existsSync(path)) {
    throw new Error(
      `Golden flow file ${path} is missing. It pins ${INVARIANT_REFERENCE}. ` +
        `Restore it from git; only create it deliberately with \`${UPDATE_COMMAND}\`.`
    );
  }
  return JSON.parse(readFileSync(path, "utf8")) as FlowGolden;
}

function writeGolden(checkpoints: FlowCheckpoint[]): void {
  const path = goldenPath();
  const golden: FlowGolden = {
    comment:
      `Pins ${INVARIANT_REFERENCE}. Regenerate ONLY deliberately with \`${UPDATE_COMMAND}\` ` +
      "after the owner approves a change to classic flow.",
    seed: `0x${GOLDEN_SEED.toString(16).padStart(8, "0")}`,
    settings: GOLDEN_SETTINGS,
    ticks: GOLDEN_TICKS,
    finalHash: checkpoints[checkpoints.length - 1].hash,
    checkpoints
  };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(golden, null, 2)}\n`, "utf8");
  const banner = "!".repeat(78);
  console.warn(
    [
      banner,
      "!! --update-golden: REWROTE the classic flow golden instead of checking it.",
      `!! File: ${path}`,
      `!! New final hash: ${golden.finalHash}`,
      `!! This overrides ${INVARIANT_REFERENCE}.`,
      "!! Do not commit this unless the owner approved a change to classic flow.",
      banner
    ].join("\n")
  );
}

export function registerGoldenFlowTests(test: (name: string, run: () => void) => void): void {
  const runTicks = fullGoldenRequested() ? GOLDEN_TICKS : QUICK_GOLDEN_TICKS;
  test(`classic flow physics matches the golden for ${runTicks} ticks (invariant 1)`, () => {
    const checkpoints = runGoldenFlow(createGoldenSim(), runTicks);

    if (updateGoldenRequested()) {
      writeGolden(checkpoints);
      return;
    }

    const golden = readGolden();
    const expectedCheckpoints = golden.checkpoints.filter((checkpoint) => checkpoint.tick <= runTicks);
    assert.ok(expectedCheckpoints.length > 0, "the golden has no checkpoint inside the quick run");
    const firstDivergence = expectedCheckpoints.find((expected) => {
      const actual = checkpoints.find((candidate) => candidate.tick === expected.tick);
      return !actual || actual.hash !== expected.hash;
    });
    if (!firstDivergence) return;

    const table = expectedCheckpoints
      .map((expected) => {
        const actual = checkpoints.find((candidate) => candidate.tick === expected.tick);
        const status = actual?.hash === expected.hash ? "match" : "DIVERGED";
        return (
          `  tick ${expected.tick}: ${status}; hash ${expected.hash.slice(0, 12)} -> ${actual?.hash.slice(0, 12) ?? "missing"}; ` +
          `mean |v| ${expected.meanFlowSpeed} -> ${actual?.meanFlowSpeed ?? "missing"}`
        );
      })
      .join("\n");
    assert.fail(
      `Classic flow physics changed: first divergence at or before tick ${firstDivergence?.tick ?? "?"}.\n${table}\n` +
        `This violates ${INVARIANT_REFERENCE}. Find and revert the change that altered the flow field, ` +
        "vents, emitters or seeps. The golden may only be regenerated deliberately, with the owner's approval, " +
        `using \`${UPDATE_COMMAND}\`.`
    );
  });

  test("golden flow hash detects a perturbed vent (self-check)", () => {
    const golden = readGolden();
    const firstCheckpoint = golden.checkpoints[0];
    assert.ok(firstCheckpoint, "the golden must contain at least one checkpoint");

    const sim = createGoldenSim();
    // Nudge one DEFAULT_VENTS-derived value (vent 0's mouth height) by half a
    // pixel at runtime, then restore it before hashing. The hash can then only
    // differ because the perturbation propagated into the flow field itself.
    const vent = sim.state.vents[0];
    const originalY = vent.y;
    vent.y += 0.5;
    for (let tick = 1; tick <= firstCheckpoint.tick; tick += 1) sim.step(1);
    vent.y = originalY;

    const perturbedHash = hashFlowState(sim.state);
    assert.notEqual(
      perturbedHash,
      firstCheckpoint.hash,
      "the golden flow hash did not notice a perturbed vent; the golden test has no teeth"
    );
  });
}
