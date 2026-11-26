import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import {
  advanceFixedStepClock,
  createFixedStepClock,
  resetFixedStepClock
} from "../src/abiogenesis/fixedStepClock";
import { canPredatorEat, predationSuccessChance, REFERENCE_SPRINT, sprintOf, wallThrust } from "../src/abiogenesis/features";
import { keyDistance } from "../src/abiogenesis/bio/genome";
import { transferTrait } from "../src/abiogenesis/bio/heredity";
import { MAT_BIN_WIDTH, matHeightAt, updateMats } from "../src/abiogenesis/env/habitat";
import { SnapshotEncoder, SnapshotView, getRegisteredSnapshotExtensions } from "../src/runtime/snapshotCodec";
import "../src/runtime/snapshotExtensions";
import {
  CONTROLLER_INPUTS,
  CONTROLLER_WEIGHT_COUNT,
  createControllerState,
  evaluateController
} from "../src/abiogenesis/bio/controller";
import {
  AbiogenesisSim,
  isImageMappedEnvironmentVariant,
  resolveEnvironmentSimulationPack
} from "../src/abiogenesis/sim";
import { updateSpeciesStats } from "../src/abiogenesis/taxonomy";
import { CLASSIC_VENTS, classicFloorY, generatePoreSites, ventMouthYFromGeometry } from "../src/world/classicGeometry";
import type {
  AbiogenesisSettings,
  AbiogenesisState,
  EnvironmentVariantId,
  SpeciesRecord,
  TankHistoryEvent
} from "../src/abiogenesis/state";
import { DEEP_SEA_VENT_VISUALS } from "../src/variants/deepSeaVentVisuals/environment";
import {
  BASIN_VENT_MAP_ENVIRONMENT,
  CAVERN_VENT_MAP_ENVIRONMENT,
  ECOLOGY_VENT_MAP_ENVIRONMENT,
  IMAGE_BACKGROUND_ENVIRONMENT,
  STRATA_VENT_MAP_ENVIRONMENT,
  type ImageBackgroundEnvironmentDefinition
} from "../src/variants/imageBackgroundEnvironment/environment";
import { registerCodecTests } from "./codec";
import { registerGoldenFlowTests } from "./golden-flow";
import { registerEnvFieldTests } from "./env-fields";
import { registerTerrariumTests } from "./terrarium";
import { registerPerfExactnessTests } from "./perf-exactness";
import { registerHeredityTests } from "./heredity";
import { registerEcologyTests } from "./ecology";
import { registerV4OffTests } from "./v4-off";
import { registerGeneticsV4Tests } from "./genetics-v4";
import { registerTaxonomyV4Tests } from "./taxonomy-v4";
import { registerLineageTests } from "./lineage";
import { registerVirusTests } from "./virus";
import { registerPlasmidTests } from "./plasmid";
import { registerStromatoliteTests } from "./stromatolite";

declare const __ABIogenesis_SOAK__: boolean;

type TestCase = {
  name: string;
  run: () => void;
};

const tests: TestCase[] = [];
const test = (name: string, run: () => void): void => {
  tests.push({ name, run });
};

function lightweightSettings(overrides: Partial<AbiogenesisSettings> = {}): Partial<AbiogenesisSettings> {
  return {
    environmentVariant: "classic",
    worldWidth: 640,
    worldHeight: 360,
    flowFieldWidth: 32,
    flowFieldHeight: 18,
    ventOutput: 0.2,
    offscreenFoodInflow: 0,
    secondaryEmittersEnabled: false,
    bottomSeepsEnabled: false,
    chemicalHazeEnabled: false,
    foodCloudsEnabled: true,
    visibleFoodParticleBudget: 1_000,
    maxHistoryEvents: 128,
    ...overrides
  };
}

function cloneState(state: AbiogenesisState): AbiogenesisState {
  return structuredClone(state);
}

function runClockAtRefreshRate(refreshRate: number, durationMs: number, speedMultiplier = 1): number {
  const clock = createFixedStepClock(0);
  resetFixedStepClock(clock, 0);
  const frameDuration = 1_000 / refreshRate;
  let steps = 0;
  let now = 0;

  while (now < durationMs) {
    now = Math.min(durationMs, now + frameDuration);
    advanceFixedStepClock(clock, {
      now,
      ticksPerSecond: 60,
      speedMultiplier,
      maxSteps: 25,
      maxCatchUpSteps: 60,
      maxFrameDeltaMs: 250,
      runStep: () => {
        steps += 1;
      }
    });
  }

  return steps;
}

test("every environment variant resolves its intended simulation resource pack", () => {
  const imageMappedDefinitions: Partial<Record<EnvironmentVariantId, ImageBackgroundEnvironmentDefinition>> = {
    imageBackground: IMAGE_BACKGROUND_ENVIRONMENT,
    basinVentMap: BASIN_VENT_MAP_ENVIRONMENT,
    ecologyVentMap: ECOLOGY_VENT_MAP_ENVIRONMENT,
    cavernVentMap: CAVERN_VENT_MAP_ENVIRONMENT,
    strataVentMap: STRATA_VENT_MAP_ENVIRONMENT
  };
  const variants: EnvironmentVariantId[] = [
    "classic",
    "deepSeaVentVisuals",
    "imageBackground",
    "basinVentMap",
    "ecologyVentMap",
    "cavernVentMap",
    "strataVentMap",
    "terrarium"
  ];

  for (const variant of variants) {
    const pack = resolveEnvironmentSimulationPack(variant);
    const imageDefinition = imageMappedDefinitions[variant];
    assert.equal(pack.id, variant, `${variant} resolved a differently named pack`);
    assert.equal(pack.imageMapped, Boolean(imageDefinition), `${variant} has the wrong terrain mode`);
    assert.equal(isImageMappedEnvironmentVariant(variant), Boolean(imageDefinition));

    if (variant === "deepSeaVentVisuals") {
      assert.strictEqual(pack.vents, DEEP_SEA_VENT_VISUALS.vents);
      assert.strictEqual(pack.emitterSpecs, DEEP_SEA_VENT_VISUALS.emitterSpecs);
      assert.strictEqual(pack.bottomSeepSpecs, DEEP_SEA_VENT_VISUALS.bottomSeepSpecs);
      assert.strictEqual(pack.habitatZones, DEEP_SEA_VENT_VISUALS.habitatZones);
      assert.equal(pack.hazeOpacity, DEEP_SEA_VENT_VISUALS.hazeOpacity);
    } else if (imageDefinition) {
      assert.strictEqual(pack.vents, imageDefinition.vents);
      assert.strictEqual(pack.emitterSpecs, imageDefinition.emitterSpecs);
      assert.strictEqual(pack.bottomSeepSpecs, imageDefinition.bottomSeepSpecs);
      assert.strictEqual(pack.habitatZones, imageDefinition.habitatZones);
      assert.strictEqual(pack.imageEnvironment, imageDefinition);
    } else if (variant === "terrarium") {
      assert.equal(pack.vents.length, 9);
      assert.equal(pack.bottomSeepSpecs[0]?.id, "cold_trench_seep");
      assert.equal(pack.habitatZones[0]?.id, "smoker_core");
    } else {
      assert.equal(pack.vents.length, 8);
      assert.equal(pack.emitterSpecs[0]?.id, "microstack_left_cluster");
      assert.equal(pack.bottomSeepSpecs[0]?.id, "left_basin_crack");
      assert.equal(pack.habitatZones[0]?.id, "central_vent_core");
    }

    const sim = new AbiogenesisSim(lightweightSettings(), 0x51ea7);
    sim.applyCommand({ type: "setEnvironmentVariant", value: variant });
    assert.equal(sim.state.vents.length, pack.vents.length, `${variant} did not instantiate its vent pack`);
    assert.deepEqual(
      sim.state.habitatZones.map((zone) => zone.id),
      pack.habitatZones.map((zone) => zone.id),
      `${variant} did not instantiate its habitat pack`
    );
    for (const emitter of pack.emitterSpecs) {
      assert.ok(
        sim.state.foodEmitters.some((candidate) => candidate.id === emitter.id),
        `${variant} omitted authored emitter ${emitter.id}`
      );
    }
    for (const seep of pack.bottomSeepSpecs) {
      assert.ok(
        sim.state.bottomSeeps.some((candidate) => candidate.id === seep.id),
        `${variant} omitted authored bottom seep ${seep.id}`
      );
    }
  }

  const deepSea = new AbiogenesisSim(lightweightSettings(), 0xd33f5ea);
  deepSea.applyCommand({ type: "setEnvironmentVariant", value: "deepSeaVentVisuals" });
  assert.equal(isImageMappedEnvironmentVariant("deepSeaVentVisuals"), false);
  assert.equal(deepSea.settings.chemicalHazeRenderOpacity, DEEP_SEA_VENT_VISUALS.hazeOpacity);
  assert.equal(deepSea.state.vents[0]?.x, DEEP_SEA_VENT_VISUALS.vents[0].x * deepSea.settings.worldWidth);
  assert.ok(deepSea.state.foodEmitters.some((emitter) => emitter.id === "deep_mini_left_gap"));
  assert.ok(deepSea.state.foodEmitters.some((emitter) => emitter.id === "vent_1_side_pore_1"));
  assert.ok(!deepSea.state.foodEmitters.some((emitter) => emitter.id.startsWith("image_vent_")));

  const ultrawideStrata = new AbiogenesisSim(
    lightweightSettings({ worldWidth: 1720, worldHeight: 720 }),
    0x57a7a
  );
  ultrawideStrata.applyCommand({ type: "setEnvironmentVariant", value: "strataVentMap" });
  const deepestCavePool = ultrawideStrata.state.foodEmitters.find(
    (emitter) => emitter.id === "strata_center_basin_pool"
  );
  assert.ok(deepestCavePool, "Strata omitted its deepest cave pool");
  assert.ok(
    deepestCavePool.y >= ultrawideStrata.settings.worldHeight * 0.8 &&
      deepestCavePool.y <= ultrawideStrata.settings.worldHeight,
    "Ultrawide Strata crop pushed the cave band offscreen"
  );
});

test("fixed-step clock is refresh-rate independent at 30, 60, and 144 Hz", () => {
  const durationMs = 12_000;
  const rates = [30, 60, 144];

  for (const speedMultiplier of [0.25, 1, 4, 25]) {
    const counts = rates.map((rate) => runClockAtRefreshRate(rate, durationMs, speedMultiplier));
    const expected = Math.floor((durationMs / 1_000) * 60 * speedMultiplier);
    assert.ok(
      Math.max(...counts) - Math.min(...counts) <= 1,
      `refresh rates diverged at ${speedMultiplier}x: ${counts.join(", ")}`
    );
    for (const count of counts) {
      assert.ok(
        Math.abs(count - expected) <= 1,
        `expected about ${expected} steps at ${speedMultiplier}x, received ${count}`
      );
    }
  }

  const overloadedClock = createFixedStepClock(0);
  resetFixedStepClock(overloadedClock, 0);
  let overloadedSteps = 0;
  const overloaded = advanceFixedStepClock(overloadedClock, {
    now: 250,
    ticksPerSecond: 60,
    speedMultiplier: 25,
    maxSteps: 25,
    maxCatchUpSteps: 60,
    maxFrameDeltaMs: 250,
    runStep: () => {
      overloadedSteps += 1;
    }
  });
  assert.equal(overloadedSteps, 60, "catch-up work must retain its hard per-callback ceiling");
  assert.ok(overloaded.droppedBacklogSteps > 0, "overload must shed excess backlog instead of spiraling");

  const recoveringClock = createFixedStepClock(0);
  resetFixedStepClock(recoveringClock, 0);
  let recoveredSteps = 0;
  for (const now of [60, 93.33333333333333, 126.66666666666666, 160]) {
    advanceFixedStepClock(recoveringClock, {
      now,
      ticksPerSecond: 60,
      speedMultiplier: 25,
      maxSteps: 25,
      maxCatchUpSteps: 60,
      maxFrameDeltaMs: 250,
      runStep: () => {
        recoveredSteps += 1;
      }
    });
  }
  assert.ok(recoveredSteps >= 239, `normal callbacks should drain retained debt; received ${recoveredSteps} steps`);
  assert.ok(recoveringClock.accumulator < 1.01, `retained debt should drain; ${recoveringClock.accumulator} steps remain`);
});

test("malformed loads are rejected without mutating the live simulation", () => {
  const sim = new AbiogenesisSim(lightweightSettings(), 0x1234abcd);
  sim.applyCommand({ type: "seedProtocells", count: 6, x: 320, y: 150 });
  for (let tick = 0; tick < 20; tick += 1) sim.step(1);

  const beforeState = sim.getSerializableSnapshot();
  const beforeSettings = structuredClone(sim.settings);
  const malformed = cloneState(beforeState) as unknown as Record<string, unknown>;
  malformed.protocells = [{ id: 1, x: 10, y: 10, energy: 40, lineageId: 1 }];

  assert.throws(
    () => sim.rebuildSimulationFromState(malformed as Partial<AbiogenesisState>),
    /malformed protocell/i
  );
  assert.deepEqual(sim.getSerializableSnapshot(), beforeState);
  assert.deepEqual(sim.settings, beforeSettings);
});

test("predation removes prey before it can divide and counts one death", () => {
  const sim = new AbiogenesisSim(
    lightweightSettings({
      ventOutput: 0,
      baseMetabolicRate: 0,
      flagellumMaintenanceCost: 0,
      predatorFixedMaintenanceCost: 0,
      predatorAttackCost: 0,
      predatorDigestionEfficiency: 0.1,
      predatorMinEnergyGain: 0,
      failedPredationEnergyCost: 0,
      evolutionaryJumpRate: 0,
      baseMutationRate: 0,
      speciesStatsUpdateInterval: 1
    }),
    0xdecafbad
  );
  sim.applyCommand({ type: "seedProtocells", count: 2, x: 320, y: 150 });
  assert.equal(sim.state.protocells.length, 2);

  const predator = sim.state.protocells[0];
  const prey = sim.state.protocells[1];
  predator.x = prey.x = 320;
  predator.y = prey.y = 150;
  predator.vx = predator.vy = prey.vx = prey.vy = 0;
  predator.baseSize = predator.size = 9;
  predator.morphology.captureRadius = 40;
  predator.morphology.contactFactor = 1;
  predator.features.carnivorous = { enabled: true, level: 1, costMultiplier: 1 };
  predator.energy = 10;
  prey.baseSize = prey.size = 2.5;
  prey.features.carnivorous = undefined;
  prey.energy = sim.settings.maxProtocellEnergy;
  prey.maxEnergy = sim.settings.maxProtocellEnergy;

  const birthsBefore = sim.state.counters.births;
  const deathsBefore = sim.state.counters.deaths;
  const predationBefore = sim.state.counters.predationEvents;
  const preyId = prey.id;
  const preyLineageId = prey.lineageId;

  assert.equal(canPredatorEat(predator, prey), true, "predation fixture must contain edible prey");

  sim.step(1);

  assert.equal(
    sim.state.counters.predationEvents,
    predationBefore + 1,
    JSON.stringify(sim.state.protocells.map((cell) => ({ id: cell.id, x: cell.x, y: cell.y, size: cell.size, energy: cell.energy, features: cell.features })))
  );
  assert.equal(sim.state.counters.deaths, deathsBefore + 1);
  assert.equal(sim.state.counters.births, birthsBefore, "consumed prey must not create ghost daughters");
  assert.equal(sim.state.protocells.length, 1);
  assert.equal(sim.state.protocells[0].id, predator.id);
  assert.ok(!sim.state.protocells.some((cell) => cell.id === preyId || cell.lineageId === preyLineageId));

  const preyFirst = new AbiogenesisSim(
    lightweightSettings({
      ventOutput: 0,
      baseMetabolicRate: 0,
      flagellumMaintenanceCost: 0,
      predatorFixedMaintenanceCost: 0,
      predatorAttackCost: 0,
      predatorDigestionEfficiency: 0.1,
      predatorMinEnergyGain: 0,
      failedPredationEnergyCost: 0,
      evolutionaryJumpRate: 0,
      baseMutationRate: 0,
      speciesStatsUpdateInterval: 1
    }),
    0xc001d00d
  );
  preyFirst.applyCommand({ type: "seedProtocells", count: 2, x: 320, y: 150 });
  const earlierPrey = preyFirst.state.protocells[0];
  const laterPredator = preyFirst.state.protocells[1];
  earlierPrey.x = laterPredator.x = 320;
  earlierPrey.y = laterPredator.y = 150;
  earlierPrey.vx = earlierPrey.vy = laterPredator.vx = laterPredator.vy = 0;
  earlierPrey.baseSize = earlierPrey.size = 2.5;
  earlierPrey.energy = preyFirst.settings.maxProtocellEnergy;
  earlierPrey.maxEnergy = preyFirst.settings.maxProtocellEnergy;
  laterPredator.baseSize = laterPredator.size = 9;
  laterPredator.morphology.captureRadius = 40;
  laterPredator.morphology.contactFactor = 1;
  laterPredator.features.carnivorous = { enabled: true, level: 1, costMultiplier: 1 };
  laterPredator.energy = 10;

  const reverseBirthsBefore = preyFirst.state.counters.births;
  const reverseDeathsBefore = preyFirst.state.counters.deaths;
  const reversePredationBefore = preyFirst.state.counters.predationEvents;
  preyFirst.step(1);
  const reverseBirths = preyFirst.state.counters.births - reverseBirthsBefore;
  const reverseDeaths = preyFirst.state.counters.deaths - reverseDeathsBefore;
  const reversePredations = preyFirst.state.counters.predationEvents - reversePredationBefore;
  assert.ok(
    !(reverseBirths > 0 && reversePredations > 0),
    `a prey parent cannot divide and also be consumed in one tick (births=${reverseBirths}, predations=${reversePredations}, deaths=${reverseDeaths})`
  );
});

test("parasitism ignores hosts retired earlier in the same tick", () => {
  const sim = new AbiogenesisSim(
    lightweightSettings({
      ventOutput: 0,
      baseMetabolicRate: 0,
      flagellumMaintenanceCost: 0,
      parasiteMaintenanceCostPerLevel: 0,
      parasiteResistanceMaintenanceCostPerLevel: 0,
      parasiteSiphonRate: 5,
      parasiteSiphonEfficiency: 1,
      evolutionaryJumpRate: 0,
      baseMutationRate: 0,
      parasiteLevelUpChance: 0,
      parasiteLevelDownChance: 0,
      parasiteResistanceInitialMutationChance: 0,
      parasiteResistanceLevelUpChance: 0,
      parasiteResistanceLevelDownChance: 0
    }),
    0x51f00d
  );
  sim.applyCommand({ type: "seedProtocells", count: 2, x: 320, y: 120 });

  const retiringHost = sim.state.protocells[0];
  const laterParasite = sim.state.protocells[1];
  retiringHost.x = laterParasite.x = 320;
  retiringHost.y = laterParasite.y = 120;
  retiringHost.vx = retiringHost.vy = laterParasite.vx = laterParasite.vy = 0;
  retiringHost.energy = retiringHost.maxEnergy;
  retiringHost.parasiteLevel = 0;
  laterParasite.energy = 10;
  laterParasite.parasiteLevel = 1;
  laterParasite.parasiteResistance = 0;
  laterParasite.morphology.captureRadius = 40;
  laterParasite.morphology.contactFactor = 1;
  laterParasite.features.carnivorous = undefined;

  const hostId = retiringHost.id;
  const parasiteId = laterParasite.id;
  const parasiteEnergyBefore = laterParasite.energy;
  const consumedBefore = laterParasite.energyUnitsConsumed;
  const birthsBefore = sim.state.counters.births;

  sim.step(1);

  const survivingParasite = sim.state.protocells.find((cell) => cell.id === parasiteId);
  assert.ok(!sim.state.protocells.some((cell) => cell.id === hostId), "the divided parent must retire");
  assert.equal(sim.state.counters.births, birthsBefore + 2, "the earlier host must divide in the fixture");
  assert.ok(survivingParasite, "the parasite must survive the fixture");
  assert.equal(survivingParasite.energy, parasiteEnergyBefore, "a parasite cannot siphon a retired parent");
  assert.equal(survivingParasite.energyUnitsConsumed, consumedBefore);
});

test("saved random state resumes an identical nontrivial simulation", () => {
  const settings = lightweightSettings({
    ventOutput: 0.28,
    secondaryEmittersEnabled: true,
    secondaryEmitterOutputMultiplier: 0.25,
    bottomSeepsEnabled: true,
    bottomSeepOutput: 0.2,
    chemicalHazeEnabled: true,
    foodCloudActivationParticleCount: 240,
    foodCloudMergeThreshold: 12
  });
  const uninterrupted = new AbiogenesisSim(settings, 0x0badc0de);
  uninterrupted.applyCommand({ type: "seedProtocells", count: 12, x: 320, y: 145 });
  uninterrupted.applyCommand({ type: "pulseVents" });
  uninterrupted.applyCommand({ type: "dropUpgrade", upgradeType: "movement", x: 320, y: 120 });

  for (let tick = 0; tick < 90; tick += 1) {
    if (tick === 35) uninterrupted.applyCommand({ type: "seedCarnivory" });
    if (tick === 60) uninterrupted.applyCommand({ type: "dropUpgrade", upgradeType: "cellWall", x: 300, y: 120 });
    uninterrupted.step(1);
  }

  const saved = uninterrupted.getSerializableSnapshot();
  assert.equal(saved.elapsedTicks, 90);
  assert.ok(saved.randomSeed > 0 && saved.randomState > 0);
  assert.ok(saved.protocells.length >= 2);
  assert.ok(saved.chemicalParticles.length + saved.foodClouds.length > 0);

  const resumed = new AbiogenesisSim(lightweightSettings(), 0xfeedface);
  resumed.rebuildSimulationFromState(saved);

  for (let tick = 0; tick < 120; tick += 1) {
    if (tick === 25) {
      uninterrupted.applyCommand({ type: "pulseVents" });
      resumed.applyCommand({ type: "pulseVents" });
    }
    if (tick === 70) {
      uninterrupted.applyCommand({ type: "seedRhythmicMovement" });
      resumed.applyCommand({ type: "seedRhythmicMovement" });
    }
    uninterrupted.step(1);
    resumed.step(1);
  }

  assert.deepEqual(resumed.getSerializableSnapshot(), uninterrupted.getSerializableSnapshot());
});

test("classic geometry: pore sites are deterministic and sit on their chimney walls", () => {
  const width = 1280;
  const height = 720;
  const first = generatePoreSites(CLASSIC_VENTS, width, height, 42);
  const second = generatePoreSites(CLASSIC_VENTS, width, height, 42);
  assert.deepEqual(first, second, "same seed must give the same pores");
  assert.notDeepEqual(first, generatePoreSites(CLASSIC_VENTS, width, height, 43), "a different seed must move the pores");
  assert.ok(first.length >= CLASSIC_VENTS.length * 2);
  for (const pore of first) {
    const vent = CLASSIC_VENTS[pore.ventIndex];
    const mouthY = ventMouthYFromGeometry(vent, width, height);
    const baseY = mouthY + vent.height * height;
    assert.ok(pore.y >= mouthY - 1 && pore.y <= baseY + 1, `pore ${pore.id} must lie between its chimney's mouth and base`);
    assert.ok(Math.abs(pore.x - vent.x * width) <= vent.radius * width + Math.abs(vent.lean * width) + 1, `pore ${pore.id} must hug its chimney`);
    assert.ok(Math.abs(Math.hypot(pore.nx, pore.ny) - 1) < 1e-9, "pore normals are unit vectors");
  }
  // The floor the sim collides with is the floor the renderer draws.
  assert.ok(classicFloorY(640, width, height) > height * 0.6 && classicFloorY(640, width, height) < height * 0.95);
});

test("interactions: keys, graded predation odds and gene transfer (WP-43)", () => {
  assert.equal(keyDistance(0b1010, 0b1010), 0);
  assert.equal(keyDistance(0xffff, 0x0000), 16);
  assert.equal(keyDistance(0b1011, 0b0010), 2);

  const sim = new AbiogenesisSim(lightweightSettings({ abiogenesisRate: 0 }), 7);
  sim.applyCommand({ type: "seedProtocells", count: 2, x: 300, y: 140 });
  const [predator, prey] = sim.state.protocells;
  predator.features.carnivorous = { enabled: true, level: 1, costMultiplier: 1 };
  predator.size = 6;
  prey.size = 3;
  const open = predationSuccessChance(predator, prey);
  assert.ok(open > 0.5 && open < 1, `a much larger predator usually wins (got ${open})`);
  prey.features.cellWall = { level: 1, costMultiplier: 1 };
  const walled = predationSuccessChance(predator, prey);
  assert.ok(walled > 0 && walled < open, `a wall one level beyond the breach lowers the odds without immunity (got ${walled})`);
  prey.features.cellWall = { level: 3, costMultiplier: 1 };
  assert.equal(predationSuccessChance(predator, prey), 0, "a wall three levels beyond the breach is immune");

  // Gene transfer copies one ability the donor has and the recipient lacks; body traits never move.
  const recipient = { ...prey, features: {}, pathways: [1, 0, 0, 0, 0], enzymeTemp: [0.5, 0.5, 0.5, 0.5, 0.5] };
  const donor = { ...prey, baseSize: 6, features: {}, pathways: [1, 0.4, 0, 0, 0], enzymeTemp: [0.5, 0.7, 0.5, 0.5, 0.5] };
  assert.ok(transferTrait(recipient, donor, () => 0.1));
  assert.deepEqual(recipient.pathways, [1, 0.4, 0, 0, 0], "the donor's chemosynthesis was copied");
  assert.equal(recipient.baseSize, prey.baseSize, "body traits do not transfer");
  assert.ok(!transferTrait(recipient, donor, () => 0.1), "nothing left to copy");
});

test("controllers: bounded outputs, and a world with brains resumes exactly (WP-41)", () => {
  const state = createControllerState();
  const zero = new Array(CONTROLLER_WEIGHT_COUNT).fill(0);
  const inputs = new Float64Array(CONTROLLER_INPUTS).fill(0.7);
  evaluateController(zero, inputs, state);
  assert.ok(state.every((value) => value === 0), "a zero-weight controller does nothing");
  const random = new Array(CONTROLLER_WEIGHT_COUNT).fill(0).map((_, index) => Math.sin(index * 12.9898) * 3);
  evaluateController(random, inputs, state);
  assert.ok(state.every((value) => value >= -1 && value <= 1), "outputs stay within tanh range");

  const build = (): AbiogenesisSim => {
    const sim = new AbiogenesisSim(lightweightSettings({ abiogenesisRate: 0 }), 99);
    sim.applyCommand({ type: "seedProtocells", count: 6, x: 320, y: 150 });
    sim.applyCommand({ type: "dropUpgrade", upgradeType: "movement", x: 320, y: 150 });
    for (const cell of sim.state.protocells) {
      cell.controller = random.slice();
      cell.features.movement ??= {
        flagella: [{ angle: 1, force: 0.12 }],
        interval: 60,
        cooldown: 10,
        mutationRate: 0.05,
        impulseFlash: 0,
        pulseMode: "synchronous",
        pulsePattern: [0],
        patternIndex: 0,
        headingOffset: 0,
        headingDrift: 0.02,
        pulseJitter: 0.05,
        tumbleChance: 0.02,
        tumbleStrength: 0.8
      };
      cell.ctl = createControllerState();
    }
    return sim;
  };
  // Normalize the hand-edited world through a load so derived fields (upkeep) are consistent.
  const uninterrupted = new AbiogenesisSim(lightweightSettings({ abiogenesisRate: 0 }), 2);
  uninterrupted.rebuildSimulationFromState(build().getSerializableSnapshot());
  for (let tick = 0; tick < 60; tick += 1) uninterrupted.step(1);
  const resumed = new AbiogenesisSim(lightweightSettings({ abiogenesisRate: 0 }), 1);
  resumed.rebuildSimulationFromState(uninterrupted.getSerializableSnapshot());
  for (let tick = 0; tick < 120; tick += 1) {
    uninterrupted.step(1);
    resumed.step(1);
  }
  assert.ok(uninterrupted.state.protocells.some((cell) => cell.ctl && cell.ctl.some((value) => value !== 0)), "controllers ran");
  assert.deepEqual(resumed.getSerializableSnapshot(), uninterrupted.getSerializableSnapshot());
});

test("colonies: sticky daughters stay together and a colony is a bigger target (WP-45)", () => {
  const sim = new AbiogenesisSim(lightweightSettings({ abiogenesisRate: 0, baseMutationRate: 0 }), 5);
  sim.applyCommand({ type: "seedProtocells", count: 1, x: 300, y: 120 });
  const founder = sim.state.protocells[0];
  founder.adhesionKin = 1;
  // Through a save/load so derived fields (upkeep) are refreshed.
  const reloaded = new AbiogenesisSim(lightweightSettings({ abiogenesisRate: 0, baseMutationRate: 0 }), 5);
  reloaded.rebuildSimulationFromState(sim.getSerializableSnapshot());
  const cell = reloaded.state.protocells[0];
  assert.equal(cell.adhesionKin, 1);
  // Make it divide repeatedly by keeping it fed.
  for (let tick = 0; tick < 400; tick += 1) {
    for (const member of reloaded.state.protocells) member.energy = member.maxEnergy;
    reloaded.step(1);
  }
  const members = reloaded.state.protocells.filter((member) => member.colonyId !== undefined);
  assert.ok(members.length >= 4, `kin-sticky lineage forms a colony (got ${members.length} members)`);
  const colonyIds = new Set(members.map((member) => member.colonyId));
  assert.ok(colonyIds.size <= 2, "members share a colony id");

  const predator = { ...members[0], id: 999_999, colonyId: undefined, colonySize: 1, size: members[0].size * 1.3, ancestors: undefined };
  predator.features = { carnivorous: { enabled: true, level: 2, costMultiplier: 1 } };
  const lone = { ...members[1], colonyId: undefined, colonySize: 1 };
  assert.ok(canPredatorEat(predator, lone), "a lone cell is fair game");
  assert.ok(!canPredatorEat(predator, members[1]), "the same cell inside a colony is too big to engulf");
});

test("predators: no predator eats its sister or a predator of its close family; other cells stay food", () => {
  const sim = new AbiogenesisSim(lightweightSettings({ abiogenesisRate: 0 }), 3);
  sim.applyCommand({ type: "seedProtocells", count: 2, x: 300, y: 150 });
  const [a, b] = sim.state.protocells;
  const hunter = (cell: typeof a, level: number, ancestors?: number[], speciesId = "species_7") =>
    ({ ...cell, features: { ...cell.features, carnivorous: { enabled: true, level, costMultiplier: 1 } }, colonyId: undefined, colonySize: 1, ancestors, speciesId });
  const grazer = (cell: typeof a, ancestors?: number[]) => ({ ...cell, features: {}, colonyId: undefined, colonySize: 1, ancestors });
  const fed = { ...hunter(a, 2, [100, 50, 20]), size: b.size * 1.4 };
  // Sisters: whichever fed first is bigger, yet neither eats the other, predator or not, whatever their species label.
  assert.ok(!canPredatorEat(fed, hunter(b, 2, [100, 50, 20], "species_8")), "an equal-level sister with another species label");
  assert.ok(!canPredatorEat(fed, grazer(b, [100, 50, 20])), "a sister that lost her carnivory");
  // Close family among predators (here a cousin: same grandmother).
  assert.ok(!canPredatorEat(fed, hunter(b, 2, [101, 50, 20], "species_8")), "a predator cousin");
  assert.ok(canPredatorEat(fed, grazer(b, [101, 50, 20])), "a grazing cousin is still food");
  assert.ok(!canPredatorEat(fed, hunter(b, 1, [101, 50, 20])), "a lower-level predator cousin is spared too");
  // Unrelated predators.
  assert.ok(!canPredatorEat(fed, hunter(b, 2, [300, 200, 90])), "same species, same level: safe");
  assert.ok(canPredatorEat(fed, hunter(b, 2, [300, 200, 90], "species_8")), "another species at the same level: food");
  assert.ok(canPredatorEat(fed, hunter(b, 1, [300, 200, 90])), "an unrelated lower-level predator of the same species: food, as before");
  // Daughters remember their mother first, then her ancestors.
  sim.state.protocells[0].energy = sim.state.protocells[0].maxEnergy;
  const mother = sim.state.protocells[0];
  mother.ancestors = [7, 6, 5, 4, 3, 2, 1, 0];
  const daughter = (sim as unknown as { createInheritedCell(p: typeof a, e: number, angle: number): typeof a }).createInheritedCell(mother, 1, 0);
  assert.deepEqual(daughter.ancestors, [mother.id, 7, 6, 5, 4, 3, 2, 1]);
});

test("arms race: walls weigh a cell down, faster prey escape slower predators, breach climbs like a wall", () => {
  const sim = new AbiogenesisSim(lightweightSettings({ abiogenesisRate: 0 }), 5);
  sim.applyCommand({ type: "seedProtocells", count: 2, x: 300, y: 150 });
  const [a, b] = sim.state.protocells;
  const swimmer = (cell: typeof a, force: number, wall = 0) => ({
    ...cell,
    baseSize: 3.7,
    morphology: { ...cell.morphology, swimmingEfficiency: 1 },
    features: {
      movement: { ...(cell.features.movement ?? a.features.movement!), flagella: [{ angle: 0, force }], interval: 100, rhythmicBeating: undefined, pulseMode: "synchronous" as const },
      ...(wall > 0 ? { cellWall: { level: wall, costMultiplier: 1 } } : {})
    }
  });
  const settings = sim.settings;
  assert.equal(settings.lyticBreachLevelUpChance, settings.cellWallLevelUpChance, "a breach climbs as readily as a wall");
  assert.equal(settings.lyticBreachLevelDownChance, settings.cellWallLevelDownChance);
  // Wall weight.
  assert.equal(wallThrust(swimmer(a, 0.2), 0.15), 1);
  assert.ok(Math.abs(wallThrust(swimmer(a, 0.2, 2), 0.15) - 1 / 1.3) < 1e-9, "level 2 at 0.15: thrust / 1.3");
  assert.equal(wallThrust(swimmer(a, 0.2, 3), 0), 1, "weightless walls when wall weight is 0");
  assert.ok(sprintOf(swimmer(a, 0.2, 2), 0.15) < sprintOf(swimmer(a, 0.2), 0.15), "a walled cell is slower");
  assert.equal(sprintOf({ ...a, features: {} }, 0.15), 0, "no flagella, no burst speed");
  // Escape: none for prey as slow as the predator, evasionStrength at twice its speed, off at 0.
  const escape = (predator: typeof a, prey: typeof a) => (sim as unknown as { escapeFactor(p: typeof a, q: typeof a): number }).escapeFactor(predator, prey);
  const hunter = swimmer(a, 0.2);
  assert.equal(escape(hunter, swimmer(b, 0.2)), 1, "equal speed: no escape");
  assert.equal(escape(hunter, swimmer(b, 0.1)), 1, "slower prey: no escape");
  assert.ok(Math.abs(escape(hunter, swimmer(b, 0.4)) - (1 - settings.evasionStrength)) < 1e-9, "twice as fast: escapes evasionStrength of attacks");
  assert.ok(Math.abs(escape(hunter, swimmer(b, 0.3)) - (1 - settings.evasionStrength / 2)) < 1e-9, "1.5x as fast: half that");
  assert.equal(escape(hunter, swimmer(b, 0.3, 5)), 1, "a heavy wall costs a faster cell its escape");
  assert.equal(escape(hunter, { ...b, features: {} }), 1, "no flagella: no escape");
  // A predator that cannot swim counts as a typical first swimmer (REFERENCE_SPRINT), so a first
  // weak flagellum earns only a weak escape (NR-3: it used to earn the full escape at once).
  const founderSwimmer = { ...swimmer(b, 0.105), features: { movement: { ...swimmer(b, 0.105).features.movement, interval: 190 } } };
  assert.ok(Math.abs(sprintOf(founderSwimmer, 0.15) - REFERENCE_SPRINT) < 1e-9, "REFERENCE_SPRINT is a mid first flagellum on a founder-size cell");
  const sessile = { ...a, features: {} };
  assert.equal(escape(sessile, founderSwimmer), 1, "a typical first flagellum: no escape from a sessile predator");
  const weakStub = { ...founderSwimmer, features: { movement: { ...founderSwimmer.features.movement, flagella: [{ angle: 0, force: 0.16 }] } } };
  const stubEscape = 1 - escape(sessile, weakStub);
  assert.ok(stubEscape > 0 && stubEscape < settings.evasionStrength * 0.6, `a strong first stub at the mid interval escapes only weakly (${stubEscape.toFixed(3)})`);
  assert.ok(Math.abs(escape(sessile, hunter) - (1 - settings.evasionStrength)) < 1e-9, "a strong swimmer still escapes a sessile predator fully");
  settings.evasionStrength = 0;
  assert.equal(escape(hunter, swimmer(b, 0.8)), 1, "escape by speed off");
});

test("codec extensions carry biology and chemistry to the renderer", () => {
  const sim = new AbiogenesisSim(lightweightSettings({ abiogenesisRate: 0 }), 11);
  sim.applyCommand({ type: "seedProtocells", count: 5, x: 300, y: 150 });
  for (let tick = 0; tick < 20; tick += 1) sim.step(1);
  const encoder = new SnapshotEncoder(getRegisteredSnapshotExtensions());
  const { snapshot } = encoder.encode(sim.getRenderSnapshot(), { source: sim, tick: sim.state.elapsedTicks });
  const view = new SnapshotView(snapshot);
  const guild = view.find("bio.guild");
  assert.ok(guild && guild.length === sim.state.protocells.length, "one guild per cell");
  const enzymes = view.find("bio.enzymes") as Uint8Array;
  assert.equal(enzymes[0], 255, "founders graze at full efficiency");
  const oxygen = view.find("env.O");
  assert.ok(oxygen && oxygen.length === sim.envFields.width * sim.envFields.height, "oxygen grid travels as bytes");
});

test("endosymbiosis: a kept prey gives its host a new metabolism that daughters inherit (WP-46)", () => {
  const settings = lightweightSettings({
    abiogenesisRate: 0,
    endosymbiosisChance: 1,
    baseMutationRate: 0,
    ventOutput: 0,
    baseMetabolicRate: 0,
    predatorAttackCost: 0
  });
  const sim = new AbiogenesisSim(settings, 21);
  sim.applyCommand({ type: "seedProtocells", count: 2, x: 320, y: 150 });
  const [predator, prey] = sim.state.protocells;
  predator.x = prey.x = 320;
  predator.y = prey.y = 150;
  predator.baseSize = predator.size = 9;
  predator.morphology.captureRadius = 40;
  predator.features.carnivorous = { enabled: true, level: 2, costMultiplier: 1 };
  predator.pathways = [1, 0, 0, 0.5, 0];
  prey.baseSize = prey.size = 2.5;
  prey.pathways = [1, 0, 0.9, 0, 0];
  const fresh = new AbiogenesisSim(settings, 21);
  fresh.rebuildSimulationFromState(sim.getSerializableSnapshot());
  fresh.step(1);
  const host = fresh.state.protocells.find((cell) => cell.symbionts?.length);
  assert.ok(host, "the prey was kept as a symbiont");
  assert.equal(host!.symbionts![0].pathway, 2, "a photosynthesizer was captured");
  assert.ok((host!.enzymes?.[2] ?? 0) >= 0.7, "the host now photosynthesizes");
  assert.equal(fresh.state.deathsByCause?.symbiosis, 1);
  host!.energy = host!.maxEnergy;
  fresh.step(1);
  const daughters = fresh.state.protocells.filter((cell) => cell.generation === host!.generation + 1);
  assert.equal(daughters.length, 2, "the host divided");
  assert.ok(daughters.every((cell) => cell.symbionts?.length === 1 && (cell.enzymes?.[2] ?? 0) >= 0.7), "both daughters inherit the symbiont");
});

test("habitat: mats accrete under anchored cells and pores shelter prey (WP-31)", () => {
  const habitat = { matHeight: new Array(10).fill(0) };
  const anchored = new Uint16Array(10);
  anchored[3] = 4;
  for (let tick = 0; tick < 10_000; tick += 1) updateMats(habitat, anchored, 1);
  assert.ok(habitat.matHeight[3] > 1.5, `mat grew (${habitat.matHeight[3]})`);
  assert.equal(habitat.matHeight[2], 0);
  anchored[3] = 0;
  const before = habitat.matHeight[3];
  updateMats(habitat, anchored, 1000);
  assert.ok(habitat.matHeight[3] < before, "an abandoned mat erodes");
  assert.ok(matHeightAt(habitat, 3.5 * MAT_BIN_WIDTH) > 0);

  const sim = new AbiogenesisSim(lightweightSettings({ abiogenesisRate: 0, worldWidth: 1280, worldHeight: 720, flowFieldWidth: 40, flowFieldHeight: 24 }), 33);
  sim.applyCommand({ type: "seedProtocells", count: 2, x: 600, y: 300 });
  sim.step(1); // builds the pore index
  const pore = sim.getPoreOccupancy()!.sites[0];
  const [predator, prey] = sim.state.protocells;
  predator.x = prey.x = pore.x;
  predator.y = prey.y = pore.y;
  predator.vx = predator.vy = prey.vx = prey.vy = 0;
  predator.baseSize = predator.size = Math.max(9, pore.radius * 2);
  predator.morphology.captureRadius = 40;
  predator.features.carnivorous = { enabled: true, level: 3, costMultiplier: 1 };
  prey.baseSize = prey.size = 2.5;
  const predationBefore = sim.state.counters.predationEvents;
  sim.step(1);
  assert.equal(sim.state.counters.predationEvents, predationBefore, "a predator too big for the pore cannot reach the prey");
});

test("the same seed produces an identical world without touching Math.random", () => {
  const build = (): AbiogenesisSim => {
    const sim = new AbiogenesisSim(lightweightSettings({ ventOutput: 0.3, chemicalHazeEnabled: true }), 0x5eed1234);
    sim.applyCommand({ type: "seedProtocells", count: 10, x: 320, y: 150 });
    sim.applyCommand({ type: "pulseVents" });
    return sim;
  };
  const first = build();
  const second = build();

  // Any unseeded randomness inside a step would make the world irreproducible.
  const originalRandom = Math.random;
  Math.random = () => {
    throw new Error("simulation step called the global Math.random");
  };
  try {
    for (let tick = 0; tick < 1000; tick += 1) {
      first.step(1);
      second.step(1);
    }
  } finally {
    Math.random = originalRandom;
  }

  assert.deepEqual(first.getSerializableSnapshot(), second.getSerializableSnapshot());
});

function archivedSpeciesRecord(
  prototype: SpeciesRecord,
  index: number,
  speciesCount: number
): SpeciesRecord {
  const id = `species_${index}`;
  const extinct = index < speciesCount - 1;
  return {
    ...structuredClone(prototype),
    id,
    parentSpeciesId: index === 0 ? undefined : `species_${index - 1}`,
    rootCladeId: "species_0",
    name: `Archived species ${index}`,
    createdAtTimeYears: index,
    createdAtGeneration: index,
    population: 0,
    peakPopulation: 1 + (index % 37),
    currentFraction: 0,
    firstSeenTimeYears: index,
    lastSeenTimeYears: index,
    extinct,
    extinctAtTimeYears: extinct ? index + 1 : undefined,
    relationships: {
      preyConsumed: {},
      eatenBy: {},
      descendants: index + 1 < speciesCount ? [`species_${index + 1}`] : []
    }
  };
}

function historyEvent(index: number): TankHistoryEvent {
  return {
    id: `event_${index + 1}`,
    timeYears: index,
    type: "population_boom",
    speciesId: `species_${index}`,
    title: `Archived event ${index}`,
    description: `Synthetic bounded-history event ${index}.`,
    data: { index }
  };
}

test("full phylogeny archives survive reload while event history stays bounded", () => {
  const speciesCount = __ABIogenesis_SOAK__ ? 10_000 : 3_000;
  const historyLimit = 64;
  const source = new AbiogenesisSim(
    lightweightSettings({
      ventOutput: 0,
      maxHistoryEvents: historyLimit,
      speciesStatsUpdateInterval: 1,
      speciesExtinctionGraceTicks: 0
    }),
    0x31415926
  );
  const snapshot = source.getSerializableSnapshot();
  const founder = snapshot.species.species_0;
  assert.ok(founder);

  snapshot.elapsedTicks = speciesCount + 10;
  snapshot.protocells = [];
  snapshot.species = {};
  for (let index = 0; index < speciesCount; index += 1) {
    const species = archivedSpeciesRecord(founder, index, speciesCount);
    snapshot.species[species.id] = species;
  }
  const archivedPartnerCounts = Object.fromEntries(
    Array.from({ length: 80 }, (_, index) => [`species_${index + 1}`, index + 1])
  );
  snapshot.species.species_0.relationships.preyConsumed = archivedPartnerCounts;
  snapshot.species.species_0.relationships.preyConsumedTotal = undefined;
  const loadedHistoryCount = historyLimit + 20;
  snapshot.historyEvents = Array.from({ length: loadedHistoryCount }, (_, index) => historyEvent(index));
  snapshot.counters.nextSpeciesIndex = speciesCount;
  snapshot.counters.nextHistoryEventId = 1;

  const restored = new AbiogenesisSim(lightweightSettings(), 0x27182818);
  restored.rebuildSimulationFromState(snapshot);
  assert.equal(Object.keys(restored.state.species).length, speciesCount);
  assert.equal(restored.state.species.species_0.name, "Archived species 0");
  assert.equal(Object.keys(restored.state.species.species_0.relationships.preyConsumed).length, 24);
  assert.equal(restored.state.species.species_0.relationships.preyConsumedTotal, 3_240);
  assert.equal(restored.state.species[`species_${speciesCount - 1}`].parentSpeciesId, `species_${speciesCount - 2}`);
  assert.equal(restored.state.historyEvents.length, historyLimit, "over-cap loaded history must be trimmed immediately");

  // The final species is deliberately still live in the archive but has no
  // cells. Its extinction creates one new event and exercises bounded trimming.
  updateSpeciesStats(restored.state, restored.settings);
  assert.equal(restored.state.species[`species_${speciesCount - 1}`].extinct, true);
  assert.equal(Object.keys(restored.getSerializableSnapshot().species).length, speciesCount);
  assert.equal(restored.state.historyEvents.length, historyLimit);
  assert.equal(restored.state.historyEvents.at(-1)?.type, "species_extinct");
  const eventIds = restored.state.historyEvents.map((event) => event.id);
  assert.equal(new Set(eventIds).size, eventIds.length, "a stale loaded history counter must not reuse an event ID");
  const newEventIndex = Number(restored.state.historyEvents.at(-1)?.id.replace(/^event_/, ""));
  assert.ok(newEventIndex > loadedHistoryCount, `new event ID must exceed loaded event_${loadedHistoryCount}`);
});

function assertFiniteTree(value: unknown, path = "state", visited = new Set<object>()): void {
  if (typeof value === "number") {
    assert.ok(Number.isFinite(value), `${path} must be finite; received ${String(value)}`);
    return;
  }
  if (value === null || typeof value !== "object") return;
  if (visited.has(value)) return;
  visited.add(value);

  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      assertFiniteTree(value[index], `${path}[${index}]`, visited);
    }
    return;
  }

  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    assertFiniteTree(child, `${path}.${key}`, visited);
  }
}

function assertUniqueIds<T extends { id: string | number }>(items: T[], label: string): void {
  const ids = new Set(items.map((item) => item.id));
  assert.equal(ids.size, items.length, `${label} IDs must be unique`);
}

function assertSimulationInvariants(state: AbiogenesisState): void {
  assertFiniteTree(state);
  assert.equal(state.version, 1);
  assert.ok(Number.isInteger(state.randomSeed) && state.randomSeed > 0);
  assert.ok(Number.isInteger(state.randomState) && state.randomState > 0);
  assert.ok(state.elapsedTicks >= 0);
  assert.equal(state.flowField.vx.length, state.flowField.width * state.flowField.height);
  assert.equal(state.flowField.vy.length, state.flowField.width * state.flowField.height);
  assert.equal(state.chemicalHaze.energy.length, state.chemicalHaze.width * state.chemicalHaze.height);
  assert.ok(state.historyEvents.length <= state.settings.maxHistoryEvents);

  assertUniqueIds(state.protocells, "protocell");
  assertUniqueIds(state.chemicalParticles, "chemical particle");
  assertUniqueIds(state.foodClouds, "food cloud");
  assertUniqueIds(state.upgradeParticles, "upgrade particle");
  for (const cell of state.protocells) {
    assert.ok(state.species[cell.speciesId], `cell ${cell.id} references missing species ${cell.speciesId}`);
    assert.ok(cell.energy >= 0 && cell.energy <= cell.maxEnergy);
    assert.ok(cell.size > 0 && cell.baseSize > 0);
    assert.ok(cell.membrane.length > 0);
  }
  for (const counter of Object.values(state.counters)) {
    assert.ok(Number.isInteger(counter) && counter >= 0);
  }
}

test(`${__ABIogenesis_SOAK__ ? "soak" : "normal"} simulation maintains finite-state invariants`, () => {
  const totalTicks = __ABIogenesis_SOAK__ ? 3_000 : 420;
  const sim = new AbiogenesisSim(
    lightweightSettings({
      ventOutput: 0.38,
      offscreenFoodInflow: 0.04,
      denseFoodFraction: 0.25,
      secondaryEmittersEnabled: true,
      secondaryEmitterOutputMultiplier: 0.3,
      bottomSeepsEnabled: true,
      bottomSeepOutput: 0.3,
      chemicalHazeEnabled: true,
      foodCloudActivationParticleCount: 260,
      foodCloudMergeThreshold: 12,
      speciesStatsUpdateInterval: 30
    }),
    0x5eed1234
  );
  sim.applyCommand({ type: "seedProtocells", count: __ABIogenesis_SOAK__ ? 32 : 20, x: 320, y: 145 });
  sim.applyCommand({ type: "pulseVents" });

  for (let tick = 0; tick < totalTicks; tick += 1) {
    if (tick === 30) sim.applyCommand({ type: "dropUpgrade", upgradeType: "movement", x: 320, y: 120 });
    if (tick === 75) sim.applyCommand({ type: "seedCarnivory" });
    if (tick === 120) sim.applyCommand({ type: "seedCellWall" });
    if (tick === 180) sim.applyCommand({ type: "seedLyticBreach" });
    if (tick > 0 && tick % 600 === 0) sim.applyCommand({ type: "pulseVents" });
    sim.step(1);
    if (tick % 60 === 0) assertSimulationInvariants(sim.state);
  }

  assert.equal(sim.state.elapsedTicks, totalTicks);
  assertSimulationInvariants(sim.getSerializableSnapshot());
});

registerGoldenFlowTests(test);
registerEnvFieldTests(test);
registerCodecTests(test);
registerTerrariumTests(test);
registerPerfExactnessTests(test);
registerHeredityTests(test);
registerEcologyTests(test);
registerV4OffTests(test);
registerGeneticsV4Tests(test);
registerTaxonomyV4Tests(test);
registerLineageTests(test);
registerVirusTests(test);
registerPlasmidTests(test);
registerStromatoliteTests(test);

const suiteStartedAt = performance.now();
for (const { name, run } of tests) {
  const startedAt = performance.now();
  run();
  const elapsedMs = performance.now() - startedAt;
  console.log(`\u2713 ${name} (${elapsedMs.toFixed(0)} ms)`);
}

const suiteElapsedMs = performance.now() - suiteStartedAt;
console.log(
  `Core tests passed: ${tests.length} tests in ${suiteElapsedMs.toFixed(0)} ms (${__ABIogenesis_SOAK__ ? "soak" : "normal"}).`
);
