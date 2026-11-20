// Evolution v4 lineage history and chart layout (docs/EVOLUTION_V4_PLAN.md, 3c).

import assert from "node:assert/strict";
import { AbiogenesisSim } from "../src/abiogenesis/sim";
import { LINEAGE_FIRST_EVERY, LINEAGE_MAX_SAMPLES, LINEAGE_SHOWN, lineageChart, normalizeLineage, recordLineage } from "../src/abiogenesis/lineage";
import { mullerLayout } from "../src/wallpaper/lineageChart";
import type { AbiogenesisSettings, AbiogenesisState, SpeciesRecord } from "../src/abiogenesis/state";

function bareState(): AbiogenesisState {
  const sim = new AbiogenesisSim({ environmentVariant: "terrarium" as AbiogenesisSettings["environmentVariant"], worldWidth: 640, worldHeight: 360, abiogenesisRate: 0 }, 2);
  return sim.state;
}

function addSpecies(state: AbiogenesisState, id: string, parent?: string): void {
  state.species[id] = { ...state.species.species_0, id, parentSpeciesId: parent, name: id, relationships: { preyConsumed: {}, eatenBy: {}, descendants: [] } } as SpeciesRecord;
}

export function registerLineageTests(test: (name: string, run: () => void) => void): void {
  test("lineage: samples keep the biggest species and count the rest in their nearest kept ancestor", () => {
    const state = bareState();
    state.lineage = undefined;
    addSpecies(state, "species_1", "species_0");
    const populations = new Map<string, number>([["species_0", 100], ["species_1", 50]]);
    // Many small species under species_1: only LINEAGE_SHOWN are kept, the rest fold into species_1.
    for (let k = 0; k < 30; k += 1) {
      addSpecies(state, `species_${10 + k}`, "species_1");
      populations.set(`species_${10 + k}`, 30 - k);
    }
    state.elapsedTicks = 1000;
    assert.ok(recordLineage(state, populations));
    const history = state.lineage!;
    const sample = history.samples[0];
    assert.equal(sample.length / 2, LINEAGE_SHOWN, "only the biggest are kept");
    let total = 0;
    for (let j = 1; j < sample.length; j += 2) total += sample[j];
    assert.equal(total, [...populations.values()].reduce((a, b) => a + b, 0), "no cell lost");
    state.elapsedTicks = 1000 + LINEAGE_FIRST_EVERY - 1;
    assert.equal(recordLineage(state, populations), false, "not due yet");
  });

  test("lineage: a full history is thinned 2:1 and keeps covering the whole run", () => {
    const state = bareState();
    state.lineage = undefined;
    const populations = new Map<string, number>([["species_0", 10]]);
    for (let k = 0; k <= LINEAGE_MAX_SAMPLES; k += 1) {
      state.elapsedTicks = k * LINEAGE_FIRST_EVERY;
      recordLineage(state, populations);
    }
    const history = state.lineage!;
    assert.ok(history.samples.length <= LINEAGE_MAX_SAMPLES / 2 + 1, `thinned to ${history.samples.length}`);
    assert.equal(history.every, LINEAGE_FIRST_EVERY * 2);
    assert.equal(history.ticks[history.ticks.length - 1], LINEAGE_MAX_SAMPLES * LINEAGE_FIRST_EVERY, "the newest sample is kept");
    assert.ok(history.ticks[0] <= LINEAGE_FIRST_EVERY, "and the start of the run");
    for (const sample of history.samples) for (let j = 0; j < sample.length; j += 2) assert.ok(sample[j] < history.ids.length);
    assert.deepEqual(normalizeLineage(JSON.parse(JSON.stringify(history))), history, "survives a save");
  });

  test("lineage: in the chart a descendant's band lies inside its ancestor's and the bands fill the height", () => {
    const state = bareState();
    state.lineage = undefined;
    addSpecies(state, "species_1", "species_0");
    addSpecies(state, "species_2", "species_1");
    const steps: Array<Array<[string, number]>> = [
      [["species_0", 100]],
      [["species_0", 80], ["species_1", 20]],
      [["species_0", 40], ["species_1", 40], ["species_2", 20]],
      [["species_1", 30], ["species_2", 70]]
    ];
    steps.forEach((step, k) => {
      state.elapsedTicks = k * LINEAGE_FIRST_EVERY;
      recordLineage(state, new Map(step));
    });
    const chart = lineageChart(state.lineage, state.species)!;
    assert.equal(chart.info[chart.ids.indexOf("species_2")].parent, chart.ids.indexOf("species_1"));
    const layout = mullerLayout(chart);
    const [a, b, c] = ["species_0", "species_1", "species_2"].map((id) => chart.ids.indexOf(id));
    for (let t = 0; t < chart.samples.length; t += 1) {
      assert.ok(Math.abs(layout.hi[a][t] - layout.lo[a][t] - 1) < 1e-6, "the root band is the whole height");
      assert.ok(layout.lo[b][t] >= layout.lo[a][t] - 1e-6 && layout.hi[b][t] <= layout.hi[a][t] + 1e-6, "child inside parent");
      assert.ok(layout.lo[c][t] >= layout.lo[b][t] - 1e-6 && layout.hi[c][t] <= layout.hi[b][t] + 1e-6, "grandchild inside child");
    }
    assert.ok(Math.abs(layout.hi[c][3] - layout.lo[c][3] - 0.7) < 1e-6, "species_2 is 70% at the end");
    assert.equal(layout.hi[c][0] - layout.lo[c][0], 0, "and absent at the start");
  });

  test("lineage: terrain worlds record it as they run; classic does not", () => {
    for (const variant of ["terrarium", "classic"] as const) {
      const sim = new AbiogenesisSim({ environmentVariant: variant as AbiogenesisSettings["environmentVariant"], worldWidth: 640, worldHeight: 360, dayNightMode: "off" }, 3);
      sim.applyCommand({ type: "seedProtocells", count: 4 });
      for (let t = 0; t < LINEAGE_FIRST_EVERY * 2 + 61; t += 1) sim.step(1);
      if (variant === "terrarium") assert.ok((sim.state.lineage?.samples.length ?? 0) >= 2, "terrarium recorded samples");
      else assert.equal(sim.state.lineage, undefined, "classic recorded nothing");
    }
  });
}
