// Evolution v4 lineage chart over the worker snapshot: `snapshot.ext.lineage` is the chart data
// (lineageChart: sample ticks, species ids, flat [index, cells] samples, and each species'
// parent band, colour and names). It is sent when a new sample is recorded (repeated for a short
// window so a skipped snapshot cannot lose it) and refreshed every ~10 s. No sections.
import type { AbiogenesisSim } from "../../abiogenesis/sim";
import { lineageChart } from "../../abiogenesis/lineage";
import { registerSnapshotExtension } from "../snapshotCodec";

/** Snapshots to repeat a new sample for (~1.5 s at 30 Hz). */
const REPEAT_SNAPSHOTS = 45;
/** Refresh at least this often (~10 s at 30 Hz), so a fresh page and name changes catch up. */
const REFRESH_SNAPSHOTS = 300;

let lastKey = "";
let repeatLeft = 0;
let sinceSent = REFRESH_SNAPSHOTS;

registerSnapshotExtension({
  name: "lineage",
  layout() {
    return [];
  },
  write(ctx) {
    const sim = ctx.source as AbiogenesisSim | undefined;
    const history = sim?.state?.lineage;
    if (!history || history.ticks.length === 0) return undefined;
    const key = `${history.ticks.length}:${history.ticks[history.ticks.length - 1]}`;
    if (key !== lastKey) {
      lastKey = key;
      repeatLeft = REPEAT_SNAPSHOTS;
    }
    sinceSent += 1;
    if (repeatLeft <= 0 && sinceSent < REFRESH_SNAPSHOTS) return undefined;
    if (repeatLeft > 0) repeatLeft -= 1;
    sinceSent = 0;
    return lineageChart(history, sim!.state.species);
  }
});
