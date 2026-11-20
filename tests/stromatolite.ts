// Evolution v4 banded stromatolites: a mat's layers record which species laid each one down.
// The record never changes how mats grow; terrain worlds only (setting `matBands`).

import assert from "node:assert/strict";
import { AbiogenesisSim } from "../src/abiogenesis/sim";
import { MAT_BAND_MIN, MAT_MAX_BANDS, ensureBands, updateMats } from "../src/abiogenesis/env/habitat";
import { writeMatBands } from "../src/runtime/extensions/bioEnvSnapshot";
import type { HabitatState } from "../src/abiogenesis/state";

const COLOURS = new Map([["a", 0xff0000], ["b", 0x00ff00], ["c", 0x0000ff]]);
const colourOf = (species: string): number => COLOURS.get(species) ?? 0x808080;

function habitat(bins = 3): HabitatState {
  return { matHeight: new Array<number>(bins).fill(0) };
}

/** Grow bin 0 with `cells` anchored cells of `species` for `dt` ticks. */
function grow(h: HabitatState, species: string | undefined, dt: number, cells = 6): void {
  const anchored = new Uint16Array(h.matHeight.length);
  anchored[0] = cells;
  const builders = new Array<string | undefined>(h.matHeight.length).fill(undefined);
  builders[0] = species;
  updateMats(h, anchored, dt, builders, colourOf);
}

function total(h: HabitatState, bin = 0): number {
  return h.bands![bin].reduce((sum, band) => sum + band.thickness, 0) + (h.pending![bin]?.thickness ?? 0);
}

export function registerStromatoliteTests(test: (name: string, run: () => void) => void): void {
  test("stromatolites: each builder lays its own band once it is thick enough; layers add up to the height", () => {
    const h = habitat();
    grow(h, "a", 2000);
    assert.deepEqual(h.bands![0].map((b) => b.species), ["a"]);
    grow(h, "b", 500); // 0.15 px: too thin to count yet
    assert.equal(h.bands![0].length, 1);
    assert.equal(h.pending![0]?.species, "b");
    grow(h, "b", 2000);
    assert.deepEqual(h.bands![0].map((b) => b.species), ["a", "b"]);
    assert.equal(h.bands![0][1].rgb, 0x00ff00, "in the builder's colour");
    assert.ok(h.bands![0][1].thickness >= MAT_BAND_MIN);
    assert.ok(Math.abs(total(h) - h.matHeight[0]) < 1e-9);
    assert.equal(h.bands![1].length, 0, "a bin with no mat has no layers");
  });

  test("stromatolites: a mixed crowd does not stripe the mat; the established builder's band keeps growing", () => {
    const h = habitat();
    grow(h, "a", 2000);
    for (let k = 0; k < 200; k += 1) grow(h, k % 2 ? "a" : "b", 20);
    assert.equal(h.bands![0].length, 1);
    assert.ok(Math.abs(total(h) - h.matHeight[0]) < 1e-9);
  });

  test("stromatolites: erosion takes the newest layers first; the deepest merge past the cap", () => {
    const h = habitat();
    grow(h, "a", 2000);
    grow(h, "b", 2000);
    const anchored = new Uint16Array(3);
    const builders = new Array<string | undefined>(3).fill(undefined);
    for (let k = 0; k < 4 && h.bands![0].length > 1; k += 1) updateMats(h, anchored, 100_000, builders, colourOf);
    assert.deepEqual(h.bands![0].map((b) => b.species), ["a"], "b's layer eroded first");
    assert.ok(Math.abs(total(h) - h.matHeight[0]) < 1e-9);

    const deep = habitat();
    for (let k = 0; k < MAT_MAX_BANDS + 4; k += 1) grow(deep, ["a", "b", "c"][k % 3], 2000);
    assert.equal(deep.bands![0].length, MAT_MAX_BANDS);
    assert.ok(Math.abs(total(deep) - deep.matHeight[0]) < 1e-9);
  });

  test("stromatolites: a mat grown before bands were on becomes one unrecorded layer; the record never changes growth", () => {
    const h = habitat();
    h.matHeight[0] = 4;
    ensureBands(h);
    assert.deepEqual(h.bands![0], [{ species: "", rgb: -1, thickness: 4 }]);
    const plain = habitat();
    const banded = habitat();
    for (let k = 0; k < 50; k += 1) {
      const anchored = new Uint16Array([k % 7, 3, 0]);
      updateMats(plain, anchored, 37);
      updateMats(banded, anchored, 37, [k % 3 ? "a" : "c", "b", undefined], colourOf);
    }
    assert.deepEqual(banded.matHeight, plain.matHeight);
  });

  test("stromatolites: Mat growth multiplies how fast mats build; 0 stops new growth", () => {
    const slow = habitat();
    const fast = habitat();
    const none = habitat();
    const anchored = new Uint16Array([3, 0, 0]);
    updateMats(slow, anchored, 100);
    updateMats(fast, anchored, 100, undefined, undefined, 4);
    updateMats(none, anchored, 100, undefined, undefined, 0);
    assert.ok(Math.abs(fast.matHeight[0] - 4 * slow.matHeight[0]) < 1e-12);
    assert.equal(none.matHeight[0], 0);
  });

  test("stromatolites: the renderer gets each layer's colour and top as a share of the height", () => {
    const h = habitat(2);
    grow(h, "a", 2000);
    grow(h, "b", 2000);
    const out = new Uint8Array(2 * MAT_MAX_BANDS * 4);
    writeMatBands(h.bands!, h.pending, out);
    assert.deepEqual([...out.subarray(0, 3)], [255, 0, 0]);
    assert.ok(out[3] > 100 && out[3] < 160, `a's top is about half way (${out[3]})`);
    assert.deepEqual([...out.subarray(4, 8)], [0, 255, 0, 255], "b reaches the surface");
    assert.equal(out[11], 0, "then the bin ends");
    assert.equal(out[MAT_MAX_BANDS * 4 + 3], 0, "an empty bin");
  });

  test("stromatolites: bands survive a save in terrain worlds; classic worlds keep none", () => {
    const sim = new AbiogenesisSim({ environmentVariant: "terrarium", worldWidth: 640, worldHeight: 360, dayNightMode: "off" }, 4);
    sim.step(1);
    const h = sim.state.habitat!;
    h.matHeight[5] = 2;
    ensureBands(h);
    h.bands![5] = [{ species: "species_1", rgb: 0x123456, thickness: 1.5 }, { species: "species_2", rgb: 0x654321, thickness: 0.5 }];
    const resumed = new AbiogenesisSim({ environmentVariant: "terrarium", worldWidth: 640, worldHeight: 360 }, 1);
    resumed.rebuildSimulationFromState(JSON.parse(JSON.stringify(sim.getSerializableSnapshot())));
    assert.deepEqual(resumed.state.habitat!.bands![5], h.bands![5]);
    const classic = new AbiogenesisSim({ environmentVariant: "classic", worldWidth: 640, worldHeight: 360, dayNightMode: "off" }, 4);
    assert.equal((classic as unknown as { matBandsOn(): boolean }).matBandsOn(), false);
  });
}
