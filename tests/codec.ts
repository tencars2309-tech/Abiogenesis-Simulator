// Snapshot codec tests (WP-11): encode -> decode round trip, object pooling,
// interpolation, extensions, buffer reuse and version checks.
import assert from "node:assert/strict";
import { AbiogenesisSim } from "../src/abiogenesis/sim";
import type { AbiogenesisRenderSnapshot, FoodCloud, Protocell } from "../src/abiogenesis/state";
import {
  CELL_FLAG,
  CORE_SECTION_DOCS,
  LegacySnapshotDecoder,
  SNAPSHOT_MAX_FLAGELLA,
  SNAPSHOT_MEMBRANE_POINTS,
  SnapshotEncoder,
  SnapshotView,
  decodeToLegacySnapshot,
  registerSnapshotExtension,
  type EncodedSnapshot,
  type SnapshotExtension
} from "../src/runtime/snapshotCodec";

const f = Math.fround;

function createCodecSim(): AbiogenesisSim {
  const sim = new AbiogenesisSim({ environmentVariant: "classic", worldWidth: 960, worldHeight: 540 }, 0xc0dec);
  sim.applyCommand({ type: "seedProtocells", count: 36 });
  sim.applyCommand({ type: "dropUpgrade", upgradeType: "movement", x: 300, y: 200 });
  sim.applyCommand({ type: "seedCarnivory" });
  sim.applyCommand({ type: "seedRhythmicMovement" });
  sim.applyCommand({ type: "seedCellWall" });
  sim.applyCommand({ type: "seedLyticBreach" });
  sim.applyCommand({ type: "seedParasitism" });
  for (let tick = 0; tick < 240; tick += 1) sim.step(1);
  sim.applyCommand({ type: "dropUpgrade", upgradeType: "carnivorous", x: 420, y: 160 });
  return sim;
}

const SYNTHETIC_CLOUD: FoodCloud = { id: 9001, x: 123.5, y: 77.25, vx: 0.1, vy: -0.2, radius: 30, energy: 12, density: 0.4, age: 88, kind: "bloomCloud" };

/** The sim's live snapshot plus one synthetic cloud (clouds need a long run to form). */
function renderSnapshotOf(sim: AbiogenesisSim): AbiogenesisRenderSnapshot {
  const live = sim.getRenderSnapshot();
  return { ...live, foodClouds: [...live.foodClouds, SYNTHETIC_CLOUD] };
}

function assertCellRoundTrip(source: Protocell, decoded: Protocell, label: string): void {
  assert.equal(decoded.id, source.id, `${label} id`);
  for (const key of ["x", "y", "vx", "vy", "size", "baseSize", "orientation", "angularVelocity", "energy", "maxEnergy", "buoyancy"] as const) {
    assert.equal(decoded[key], f(source[key]), `${label} ${key}`);
  }
  assert.equal(decoded.morphology.roughness, f(source.morphology.roughness), `${label} roughness`);
  assert.equal(decoded.lineageId, source.lineageId, `${label} lineageId`);
  assert.equal(decoded.generation, source.generation, `${label} generation`);
  assert.equal(decoded.speciesId, source.speciesId, `${label} speciesId`);
  assert.deepEqual({ ...decoded.colorGenome }, { r: Math.round(source.colorGenome.r), g: Math.round(source.colorGenome.g), b: Math.round(source.colorGenome.b) }, `${label} color`);
  assert.equal(decoded.membrane.length, SNAPSHOT_MEMBRANE_POINTS, `${label} membrane length`);
  decoded.membrane.forEach((value, index) => assert.equal(value, f(source.membrane[index]), `${label} membrane ${index}`));
  assert.equal(decoded.parasiteLevel, source.parasiteLevel, `${label} parasiteLevel`);
  assert.equal(decoded.parasiteResistance, source.parasiteResistance, `${label} parasiteResistance`);

  const movement = source.features.movement;
  assert.equal(Boolean(decoded.features.movement), Boolean(movement), `${label} movement`);
  if (movement && decoded.features.movement) {
    const out = decoded.features.movement;
    assert.equal(out.flagella.length, Math.min(movement.flagella.length, SNAPSHOT_MAX_FLAGELLA), `${label} flagella count`);
    out.flagella.forEach((flagellum, index) => {
      assert.equal(flagellum.angle, f(movement.flagella[index].angle), `${label} flagellum ${index} angle`);
      assert.equal(flagellum.force, f(movement.flagella[index].force), `${label} flagellum ${index} force`);
    });
    assert.equal(out.impulseFlash, f(movement.impulseFlash), `${label} impulseFlash`);
    assert.equal(out.interval, f(movement.interval), `${label} interval`);
    assert.equal(Boolean(out.rhythmicBeating?.enabled), Boolean(movement.rhythmicBeating?.enabled), `${label} rhythmic`);
  }
  assert.equal(Boolean(decoded.features.carnivorous), Boolean(source.features.carnivorous), `${label} carnivorous`);
  if (source.features.carnivorous) assert.equal(decoded.features.carnivorous!.level, source.features.carnivorous.level, `${label} carnivore level`);
  assert.equal(decoded.features.cellWall?.level ?? 0, source.features.cellWall?.level ?? 0, `${label} wall level`);
  assert.equal(decoded.features.lyticBreach?.level ?? 0, source.features.lyticBreach?.level ?? 0, `${label} breach level`);
}

export function registerCodecTests(test: (name: string, run: () => void) => void): void {
  test("snapshot codec round-trips a live world into the legacy snapshot shape", () => {
    const sim = createCodecSim();
    const source = renderSnapshotOf(sim);
    const encoder = new SnapshotEncoder([]);
    const { snapshot, transfer } = encoder.encode(source, { tick: sim.state.elapsedTicks });
    assert.deepEqual(transfer, [snapshot.buffer]);
    assert.equal(snapshot.tick, sim.state.elapsedTicks);
    for (const name of Object.keys(CORE_SECTION_DOCS)) assert.ok(snapshot.sections.some((section) => section.name === name), `section ${name}`);
    assert.ok(snapshot.meta, "first snapshot carries meta");
    assert.ok(snapshot.stats, "first snapshot carries stats");

    const decoded = decodeToLegacySnapshot(snapshot);
    const cells = source.protocells;
    assert.ok(cells.length > 10, "world has cells");
    assert.ok(cells.some((cell) => cell.features.movement), "some cell moves");
    assert.ok(cells.some((cell) => cell.features.carnivorous), "some cell is a carnivore");
    assert.equal(decoded.protocells.length, cells.length);
    cells.forEach((cell, index) => assertCellRoundTrip(cell, decoded.protocells[index], `cell ${index}`));

    const view = new SnapshotView(snapshot);
    const flags = view.get("cell.flags", "u16");
    cells.forEach((cell, index) => {
      assert.equal(Boolean(flags[index] & CELL_FLAG.movement), Boolean(cell.features.movement));
      assert.equal(Boolean(flags[index] & CELL_FLAG.parasite), cell.parasiteLevel > 0);
    });

    assert.ok(source.foodParticles.length > 0, "world has food");
    assert.equal(decoded.foodParticles.length, source.foodParticles.length);
    source.foodParticles.forEach((particle, index) => {
      const out = decoded.foodParticles[index];
      assert.equal(out.id, particle.id);
      for (const key of ["x", "y", "size", "energy", "buoyancy"] as const) assert.equal(out[key], f(particle[key]), `food ${index} ${key}`);
      assert.equal(out.kind, particle.kind);
      assert.equal(out.settled, particle.settled);
    });

    assert.equal(decoded.foodClouds.length, source.foodClouds.length);
    const cloud = decoded.foodClouds[decoded.foodClouds.length - 1];
    for (const key of ["id", "x", "y", "vx", "vy", "radius", "energy", "density", "age"] as const) assert.equal(cloud[key], f(SYNTHETIC_CLOUD[key]), `cloud ${key}`);
    assert.equal(cloud.kind, "bloomCloud");

    assert.deepEqual(decoded.vents.map((vent) => ({ ...vent })), source.vents.map((vent) => ({ ...vent })), "vents are exact (f64)");
    assert.equal(decoded.foodEmitters.length, source.foodEmitters.length);
    source.foodEmitters.forEach((emitter, index) => {
      const out = decoded.foodEmitters[index];
      assert.equal(out.id, emitter.id);
      assert.equal(out.kind, emitter.kind);
      assert.equal(out.parentVentId, emitter.parentVentId);
      assert.equal(out.x, f(emitter.x));
      assert.equal(out.activity, f(emitter.activity));
      assert.equal(out.pulseCoupling, f(emitter.pulseCoupling));
    });
    assert.equal(decoded.bottomSeeps.length, source.bottomSeeps.length);
    source.bottomSeeps.forEach((seep, index) => {
      const out = decoded.bottomSeeps[index];
      assert.equal(out.id, seep.id);
      assert.equal(out.kind, seep.kind);
      assert.equal(out.x2, seep.x2 === undefined ? undefined : f(seep.x2));
      assert.equal(out.activity, f(seep.activity));
      assert.equal(out.pulsePhase, f(seep.pulsePhase));
    });
    assert.ok(source.upgradeParticles.length > 0, "world has an upgrade particle");
    source.upgradeParticles.forEach((upgrade, index) => {
      const out = decoded.upgradeParticles[index];
      assert.equal(out.id, upgrade.id);
      assert.equal(out.type, upgrade.type);
      assert.equal(out.color, upgrade.color);
      assert.equal(out.x, f(upgrade.x));
      assert.equal(out.claimed, upgrade.claimed);
    });
    assert.deepEqual(decoded.deposits.map((deposit) => deposit.amount), source.deposits.map((deposit) => f(deposit.amount)));
    assert.deepEqual(decoded.flowField!.vx, source.flowField!.vx.map(f));
    assert.deepEqual(decoded.flowField!.vy, source.flowField!.vy.map(f));
    assert.equal(decoded.flowField!.width, source.flowField!.width);
    assert.deepEqual(decoded.chemicalHaze!.energy, source.chemicalHaze!.energy.map(f));
    assert.equal(decoded.settings, source.settings, "settings come from meta");
    assert.equal(decoded.habitatZones, source.habitatZones);
    assert.equal(decoded.stats, source.stats);
    assert.equal(decoded.time, sim.state.elapsedTicks);
  });

  test("legacy decoder reuses its objects and keeps decoding correctly", () => {
    const sim = createCodecSim();
    const encoder = new SnapshotEncoder([]);
    const decoder = new LegacySnapshotDecoder();
    const first = encoder.encode(sim.getRenderSnapshot()).snapshot;
    decoder.ingest(first);
    const firstResult = decoder.decode(new SnapshotView(first));
    const firstCell = firstResult.protocells[0];
    const firstParticle = firstResult.foodParticles[0];
    for (let tick = 0; tick < 30; tick += 1) sim.step(1);
    const second = encoder.encode(sim.getRenderSnapshot()).snapshot;
    assert.equal(second.meta, null, "unchanged meta is not resent");
    decoder.ingest(second);
    const secondResult = decoder.decode(new SnapshotView(second));
    assert.equal(secondResult, firstResult, "same result object");
    assert.equal(secondResult.protocells[0], firstCell, "pooled cell object");
    assert.equal(secondResult.foodParticles[0], firstParticle, "pooled food object");
    assert.equal(secondResult.settings, sim.settings, "settings kept from the earlier meta");
    sim.state.protocells.forEach((cell, index) => assertCellRoundTrip(cell, secondResult.protocells[index], `cell ${index}`));

    encoder.invalidateMeta();
    assert.ok(encoder.encode(sim.getRenderSnapshot()).snapshot.meta, "invalidateMeta resends meta");
  });

  test("legacy decoder interpolates cells and food between two snapshots", () => {
    const sim = createCodecSim();
    const encoder = new SnapshotEncoder([]);
    const decoder = new LegacySnapshotDecoder();
    const previous = new SnapshotView(encoder.encode(sim.getRenderSnapshot()).snapshot);
    const before = new Map(sim.state.protocells.map((cell) => [cell.id, { x: f(cell.x), y: f(cell.y) }]));
    const foodBefore = new Map(sim.state.chemicalParticles.map((particle) => [particle.id, { x: f(particle.x), y: f(particle.y) }]));
    sim.step(1);
    sim.step(1);
    const current = new SnapshotView(encoder.encode(sim.getRenderSnapshot()).snapshot);
    decoder.ingest(previous.snapshot);
    decoder.ingest(current.snapshot);
    const result = decoder.decode(current, previous);

    let linkedCells = 0;
    decoder.interpolate(0.5);
    assert.equal(result.time, previous.snapshot.tick + 1);
    sim.state.protocells.forEach((cell, index) => {
      const old = before.get(cell.id);
      const out = result.protocells[index];
      if (!old) {
        assert.equal(out.x, f(cell.x), "new cell stays at its current position");
        return;
      }
      linkedCells += 1;
      assert.ok(Math.abs(out.x - (old.x + (f(cell.x) - old.x) * 0.5)) < 1e-4, "cell x midpoint");
      assert.ok(Math.abs(out.y - (old.y + (f(cell.y) - old.y) * 0.5)) < 1e-4, "cell y midpoint");
    });
    assert.ok(linkedCells > 0, "cells were linked by id");

    let linkedFood = 0;
    decoder.interpolate(0);
    sim.state.chemicalParticles.forEach((particle, index) => {
      const old = foodBefore.get(particle.id);
      if (!old || Math.abs(old.x - particle.x) > 64) return;
      linkedFood += 1;
      assert.equal(result.foodParticles[index].x, old.x, "food at alpha 0 is at its previous position");
    });
    assert.ok(linkedFood > 0, "food was linked by id");

    decoder.interpolate(1);
    sim.state.protocells.forEach((cell, index) => assert.equal(result.protocells[index].x, f(cell.x), "alpha 1 is the current snapshot"));
  });

  test("snapshot extensions add named sections without touching the core layout", () => {
    const sim = createCodecSim();
    const extension: SnapshotExtension = {
      name: "testbio",
      layout: (ctx) => [
        { name: "energyCopy", type: "f32", count: ctx.cells.length },
        { name: "guild", type: "u8", count: ctx.cells.length, components: 4 }
      ],
      write: (ctx, out) => {
        const energy = out.energyCopy as Float32Array;
        const guild = out.guild as Uint8Array;
        ctx.cells.forEach((cell, index) => {
          energy[index] = cell.energy;
          guild[index * 4 + (index % 4)] = 255;
        });
        return { cells: ctx.cells.length, sourceIsSim: ctx.source === sim };
      }
    };
    const plain = new SnapshotEncoder([]).encode(sim.getRenderSnapshot()).snapshot;
    const extended = new SnapshotEncoder([extension]).encode(sim.getRenderSnapshot(), { source: sim }).snapshot;
    const view = new SnapshotView(extended);
    const energy = view.get("testbio.energyCopy", "f32");
    sim.state.protocells.forEach((cell, index) => assert.equal(energy[index], f(cell.energy)));
    assert.equal(view.get("testbio.guild", "u8").length, sim.state.protocells.length * 4);
    assert.deepEqual(extended.ext.testbio, { cells: sim.state.protocells.length, sourceIsSim: true });
    assert.equal(new SnapshotView(plain).find("testbio.energyCopy"), null, "absent extension reads as null");
    // The core decode is unaffected by extension sections.
    const decoded = decodeToLegacySnapshot(view);
    sim.state.protocells.forEach((cell, index) => assertCellRoundTrip(cell, decoded.protocells[index], `cell ${index}`));
    assert.throws(() => registerSnapshotExtension({ ...extension, name: "cell" }), /collides/);
    assert.throws(() => registerSnapshotExtension({ ...extension, name: "bad.name" }), /Bad snapshot extension name/);
  });

  test("snapshot encoder reuses recycled buffers and rejects unknown versions", () => {
    const sim = createCodecSim();
    const encoder = new SnapshotEncoder([]);
    const first = encoder.encode(sim.getRenderSnapshot()).snapshot;
    assert.ok(first.buffer.byteLength >= first.byteLength);
    encoder.recycle(first.buffer);
    sim.step(1);
    const second = encoder.encode(sim.getRenderSnapshot()).snapshot;
    assert.equal(second.buffer, first.buffer, "recycled buffer reused");
    assert.equal(second.seq, first.seq + 1);
    const decodedSecond = decodeToLegacySnapshot(second);
    sim.state.protocells.forEach((cell, index) => assertCellRoundTrip(cell, decodedSecond.protocells[index], `cell ${index}`));

    const future: EncodedSnapshot = { ...second, version: second.version + 1 };
    assert.throws(() => new SnapshotView(future), /not supported/);
    assert.throws(() => new SnapshotView({ ...second, codec: "other" as never }), /Not an abiogenesis snapshot/);
  });
}
