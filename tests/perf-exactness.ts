// Speed work must not change behaviour. These pin the pieces that were rewritten
// for speed to the behaviour of what they replaced.

import assert from "node:assert/strict";
import { SpatialGrid } from "../src/abiogenesis/spatialGrid";
import { AbiogenesisSim } from "../src/abiogenesis/sim";
import { shapeProtocell } from "../src/abiogenesis/state";

/** The original Map-of-arrays grid, kept here as the reference for visit order. */
class ReferenceGrid<T extends { x: number; y: number }> {
  private readonly cells = new Map<number, T[]>();
  constructor(private readonly size: number) {}
  insert(item: T): void {
    const key = Math.floor(item.x / this.size) * 1_000_000 + Math.floor(item.y / this.size);
    const bucket = this.cells.get(key);
    if (bucket) bucket.push(item);
    else this.cells.set(key, [item]);
  }
  visit(x: number, y: number, radius: number): T[] {
    const r = Math.max(0, radius);
    const out: T[] = [];
    for (let cy = Math.floor((y - r) / this.size); cy <= Math.floor((y + r) / this.size); cy += 1) {
      for (let cx = Math.floor((x - r) / this.size); cx <= Math.floor((x + r) / this.size); cx += 1) {
        for (const item of this.cells.get(cx * 1_000_000 + cy) ?? []) {
          const dx = item.x - x;
          const dy = item.y - y;
          if (dx * dx + dy * dy <= r * r) out.push(item);
        }
      }
    }
    return out;
  }
}

export function registerPerfExactnessTests(test: (name: string, run: () => void) => void): void {
  test("spatial grid visits the same neighbours in the same order as the Map version", () => {
    let seed = 12345;
    const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    for (const size of [24, 34, 96]) {
      const grid = new SpatialGrid<{ x: number; y: number; id: number }>(size);
      for (let round = 0; round < 3; round += 1) {
        grid.clear();
        const items: { x: number; y: number; id: number }[] = [];
        // Mostly in the world, some just outside it (negative too), one non-finite.
        for (let i = 0; i < 600; i += 1) items.push({ x: rand() * 2100 - 90, y: rand() * 1200 - 60, id: i });
        items.push({ x: Number.NaN, y: 10, id: 9999 });
        const ref = new ReferenceGrid<{ x: number; y: number; id: number }>(size);
        for (const item of items) {
          grid.insert(item);
          ref.insert(item);
        }
        for (let q = 0; q < 200; q += 1) {
          const x = rand() * 2200 - 140;
          const y = rand() * 1300 - 100;
          const radius = rand() * 120;
          const expected = ref.visit(x, y, radius).map((item) => item.id);
          const visited: number[] = [];
          grid.forEachRadius(x, y, radius, (item) => {
            visited.push(item.id);
          });
          assert.deepEqual(visited, expected, `forEachRadius at (${x}, ${y}) r ${radius}`);
          const gathered: { x: number; y: number; id: number }[] = [];
          const n = grid.gatherRadius(x, y, radius, gathered);
          assert.deepEqual(gathered.slice(0, n).map((item) => item.id), expected, `gatherRadius at (${x}, ${y}) r ${radius}`);
        }
        // Items move after insertion (cells do, mid-tick): buckets stay where they were inserted.
        for (const item of items) item.x += 5;
        const moved = ref.visit(500, 500, 80).map((item) => item.id);
        const visited: number[] = [];
        grid.forEachRadius(500, 500, 80, (item) => {
          visited.push(item.id);
        });
        assert.deepEqual(visited, moved, "after items moved");
      }
    }
  });

  test("every protocell has one object shape, with the same fields and values", () => {
    const sim = new AbiogenesisSim({ environmentVariant: "terrarium", worldWidth: 960, worldHeight: 540, dayNightMode: "off" }, 3);
    sim.applyCommand({ type: "seedProtocells", count: 30 });
    for (let tick = 0; tick < 600; tick += 1) sim.step(1);
    const cells = sim.state.protocells;
    assert.ok(cells.length > 30, `the population grew (${cells.length})`);
    const keyOrder = Object.keys(cells[0]).join(",");
    for (const cell of cells) assert.equal(Object.keys(cell).join(","), keyOrder, `cell ${cell.id} has the shared key order`);
    // Reshaping keeps every value and drops nothing a save would write.
    const cell = cells[cells.length - 1];
    assert.equal(JSON.stringify(shapeProtocell(cell)), JSON.stringify(cell));
    // Save and load gives the same shape again.
    const loaded = new AbiogenesisSim({}, 1);
    loaded.rebuildSimulationFromState(JSON.parse(JSON.stringify(sim.getSerializableSnapshot())));
    for (const other of loaded.state.protocells) assert.equal(Object.keys(other).join(","), keyOrder, "loaded cells share the key order");
  });
}
