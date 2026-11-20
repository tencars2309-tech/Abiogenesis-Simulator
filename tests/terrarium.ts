// Terrarium tests: solid vent-field terrain (src/world/terrariumGeometry.ts).

import assert from "node:assert/strict";
import { AbiogenesisSim } from "../src/abiogenesis/sim";
import { BURROW_MIN, HOLDFAST_GRIP } from "../src/abiogenesis/bio/traitThresholds";
import { featureKinds } from "../src/abiogenesis/bio/heredity";
import { ENV_R } from "../src/abiogenesis/env/fields";
import type { AbiogenesisSettings } from "../src/abiogenesis/state";
import { TERRARIUM_VENTS, terrariumTerrain, terrariumVentChemistry } from "../src/world/terrariumGeometry";
import { geometryTerrain } from "../src/world/worldGeometry";

const WIDTH = 960;
const HEIGHT = 540;
const TERRARIUM: Partial<AbiogenesisSettings> = { environmentVariant: "terrarium", worldWidth: WIDTH, worldHeight: HEIGHT, dayNightMode: "off" };

export function registerTerrariumTests(test: (name: string, run: () => void) => void): void {
  test("terrarium terrain: ledges overhang, shade the cave and catch sinking food", () => {
    const terrain = terrariumTerrain(WIDTH, HEIGHT);
    assert.equal(geometryTerrain("classic", WIDTH, HEIGHT), null, "the classic world has no solid terrain");

    // One column through the awning: water above, rock, water (the cave) below.
    const x = 0.25 * WIDTH;
    assert.ok(terrain.distance(x, 0.38 * HEIGHT) > 0, "open water above the awning");
    assert.ok(terrain.distance(x, 0.49 * HEIGHT) < 0, "the awning is rock");
    assert.ok(terrain.distance(x, 0.62 * HEIGHT) > 0, "the cave under it is water");
    assert.ok(terrain.distance(x, 0.9 * HEIGHT) < 0, "the seabed is rock");

    assert.ok(terrain.sky(0.5 * WIDTH, 0.2 * HEIGHT) > 0.95, "open water sees the sky");
    assert.ok(terrain.sky(x, 0.62 * HEIGHT) < 0.35, "the cave is in shade");

    // Food sinking above the awning lands on it; food inside the cave lands on the cave floor.
    // (Further right than the column above, clear of the ledge halfway down the cliff.)
    const onAwning = terrain.groundBelow(0.285 * WIDTH, 0.3 * HEIGHT);
    const onCaveFloor = terrain.groundBelow(0.285 * WIDTH, 0.62 * HEIGHT);
    assert.ok(onAwning < 0.5 * HEIGHT && onCaveFloor > 0.75 * HEIGHT, `awning ${onAwning}, cave floor ${onCaveFloor}`);

    // Two kinds of vent, and every chimney mouth opens into water.
    const kinds = new Set(TERRARIUM_VENTS.map((_, index) => terrariumVentChemistry(index).kind));
    assert.deepEqual([...kinds].sort(), ["alkaline", "smoker"]);
    const sim = new AbiogenesisSim(TERRARIUM, 7);
    for (const vent of sim.state.vents) {
      assert.ok(terrain.distance(vent.x, vent.y - 0.03 * HEIGHT) > 0, `vent ${vent.id} mouth is blocked`);
    }
  });

  test("terrarium: rock keeps cells, flow and chemistry out, and a saved world resumes exactly", () => {
    const terrain = terrariumTerrain(WIDTH, HEIGHT);
    const uninterrupted = new AbiogenesisSim(TERRARIUM, 0x7e44a);
    uninterrupted.applyCommand({ type: "seedProtocells", count: 30 });
    // Founders begin at the alkaline pores (the right-hand terrace).
    for (const cell of uninterrupted.state.protocells) assert.ok(cell.x > 0.7 * WIDTH, `founder at x=${cell.x}`);
    for (let tick = 0; tick < 300; tick += 1) uninterrupted.step(1);

    for (const cell of uninterrupted.state.protocells) {
      assert.ok(terrain.distance(cell.x, cell.y) > -1, `cell ${cell.id} is inside rock`);
    }
    const flow = uninterrupted.state.flowField;
    const fields = uninterrupted.envFields;
    let rockNodes = 0;
    for (let gy = 1; gy < flow.height; gy += 1) {
      for (let gx = 0; gx < flow.width; gx += 1) {
        const index = gy * flow.width + gx;
        const nodeX = (gx / (flow.width - 1)) * WIDTH;
        const nodeY = (gy / (flow.height - 1)) * HEIGHT;
        if (terrain.distance(nodeX, nodeY) >= 0) continue;
        // No current anywhere below the surface, sediment included.
        assert.equal(flow.vx[index], 0);
        assert.equal(flow.vy[index], 0);
        // Sediment is porous (it holds porewater); bedrock holds nothing.
        if (terrain.inSediment(nodeX, nodeY)) continue;
        rockNodes += 1;
        assert.equal(fields.solid[index], 1);
        assert.equal(fields.reductant[index], 0);
      }
    }
    assert.ok(rockNodes > 500, "the terrain covers a good part of the grid");
    // Light: shaded under the awning, and the smokers glow in the dark.
    assert.ok(fields.light(0.25 * WIDTH, 0.62 * HEIGHT) < fields.light(0.6 * WIDTH, 0.62 * HEIGHT) * 0.5, "the cave is darker than open water at the same depth");

    const saved = uninterrupted.getSerializableSnapshot();
    const resumed = new AbiogenesisSim(TERRARIUM, 99);
    resumed.rebuildSimulationFromState(saved);
    for (let tick = 0; tick < 150; tick += 1) {
      uninterrupted.step(1);
      resumed.step(1);
    }
    assert.deepEqual(resumed.getSerializableSnapshot(), uninterrupted.getSerializableSnapshot());
  });

  test("a saved classic world moves into the terrarium without losing its cells in the rock", () => {
    const sim = new AbiogenesisSim({ environmentVariant: "classic", worldWidth: WIDTH, worldHeight: HEIGHT, dayNightMode: "off" }, 0xc1a551c);
    sim.applyCommand({ type: "seedProtocells", count: 40 });
    for (let tick = 0; tick < 200; tick += 1) sim.step(1);
    const before = sim.state.protocells.length;
    assert.ok(before >= 40);
    // What the wallpaper does after loading an older save.
    sim.applyCommand({ type: "setEnvironmentVariant", value: "terrarium" });
    assert.equal(sim.state.vents.length, TERRARIUM_VENTS.length);
    for (let tick = 0; tick < 60; tick += 1) sim.step(1);
    const terrain = terrariumTerrain(WIDTH, HEIGHT);
    assert.ok(sim.state.protocells.length >= before * 0.8, "the population survives the move");
    for (const cell of sim.state.protocells) {
      assert.ok(Number.isFinite(cell.x) && Number.isFinite(cell.y));
      assert.ok(terrain.distance(cell.x, cell.y) > -1, `cell ${cell.id} was left inside rock`);
    }
  });

  test("burrowing is an evolved jump: a burrower sinks into the sediment, a founder rests on top", () => {
    const terrain = terrariumTerrain(WIDTH, HEIGHT);
    const sim = new AbiogenesisSim({ ...TERRARIUM, abiogenesisRate: 0, forcingEnabled: false, oceanSwell: 0 }, 0xb0440);
    // The trench floor has the thickest sediment.
    const x = 0.655 * WIDTH;
    const seabed = terrain.floorY(x);
    assert.ok(terrain.sedimentDepth(x) > 12, `sediment ${terrain.sedimentDepth(x)}`);
    assert.equal(terrain.sedimentDepth(0.2 * WIDTH), 0, "the cliff face is bare rock");
    sim.applyCommand({ type: "seedProtocells", count: 1, x: x - 10, y: seabed - 30 });
    sim.applyCommand({ type: "seedProtocells", count: 1, x: x + 10, y: seabed - 30 });
    const [founder, burrower] = sim.state.protocells;
    assert.equal(founder.burrow ?? 0, 0, "founders cannot burrow");
    for (const cell of [founder, burrower]) cell.buoyancy = 0.1;
    // Traits are the heredity, so daughters inherit it (the trench is rich: both cells will divide).
    burrower.burrow = BURROW_MIN + 0.5;
    assert.ok(featureKinds(burrower).has("burrower") && !featureKinds(founder).has("burrower"));

    for (let tick = 0; tick < 400; tick += 1) sim.step(1);
    const tops = sim.state.protocells.filter((cell) => cell.lineageId === founder.lineageId);
    const diggers = sim.state.protocells.filter((cell) => cell.lineageId === burrower.lineageId);
    assert.ok(tops.length > 0 && diggers.length > 0, "both lineages are still alive");
    for (const top of tops) {
      assert.ok(top.y < terrain.floorY(top.x), `a founder stays above the seabed (${top.y.toFixed(1)} vs ${terrain.floorY(top.x).toFixed(1)})`);
    }
    assert.ok(diggers.some((dug) => dug.y > terrain.floorY(dug.x) + 4), "a burrower is below the surface");
    for (const dug of diggers) {
      assert.ok(dug.y <= terrain.floorY(dug.x) + terrain.sedimentDepth(dug.x) + 1, "no burrower is below the sediment");
    }

    // Porewater: the cold seep under the trench feeds the sediment, which ends up more reducing than the water above.
    const inMud = sim.envFields.sample(ENV_R, x, seabed + terrain.sedimentDepth(x) * 0.6);
    const above = sim.envFields.sample(ENV_R, x, seabed - 0.08 * HEIGHT);
    assert.ok(inMud > above && inMud > 0.05, `porewater R ${inMud.toFixed(3)} vs water ${above.toFixed(3)}`);
  });

  test("holdfast is an evolved jump: founders slide off a ceiling, a cell with the gene clings", () => {
    const terrain = terrariumTerrain(WIDTH, HEIGHT);
    const sim = new AbiogenesisSim({ ...TERRARIUM, abiogenesisRate: 0, forcingEnabled: false, ventOutput: 0, bottomSeepsEnabled: false, oceanSwell: 0 }, 0x401d);
    // Find the cave roof: go up from the middle of the cave until rock is near.
    const x = 0.25 * WIDTH;
    let y = 0.62 * HEIGHT;
    while (terrain.distance(x, y) > 6) y -= 1;
    sim.applyCommand({ type: "seedProtocells", count: 1, x: x - 12, y });
    sim.applyCommand({ type: "seedProtocells", count: 1, x: x + 12, y });
    const [drifter, clinger] = sim.state.protocells;
    assert.equal(drifter.adhesionSurface ?? 0, 0, "founders have no holdfast");
    assert.ok(!featureKinds(drifter).has("holdfast"));
    for (const cell of [drifter, clinger]) cell.buoyancy = 0.2;
    clinger.adhesionSurface = HOLDFAST_GRIP + 0.4;
    assert.ok(featureKinds(clinger).has("holdfast"), "gaining grip counts as an innovation");

    for (let tick = 0; tick < 240; tick += 1) sim.step(1);
    const alive = new Map(sim.state.protocells.map((cell) => [cell.id, cell]));
    const after = alive.get(clinger.id);
    const fallen = alive.get(drifter.id);
    assert.ok(after && fallen, "both cells are still alive");
    assert.ok(terrain.distance(after.x, after.y) < after.size * 1.25 + 3, "the holdfast cell is still on the roof");
    assert.ok(fallen.y > y + 25, `the founder sank away from the roof (y ${fallen.y.toFixed(1)} from ${y.toFixed(1)})`);
  });
}
