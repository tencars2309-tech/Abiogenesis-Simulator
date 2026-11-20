// Evolution v4 taxonomy over the worker snapshot: `snapshot.ext.taxonomy` is a small JSON
// summary (taxonomySummary: the biggest living species with their Latin and common names,
// way of life and colour, plus living species / genera / family counts) for the lab pane.
// Sent about once a second; no sections, no per-cell data.
import type { AbiogenesisSim } from "../../abiogenesis/sim";
import { taxonomySummary } from "../../abiogenesis/taxonomyV4";
import { registerSnapshotExtension } from "../snapshotCodec";

/** Snapshots between summaries (~1 s at 30 Hz). */
const EVERY_SNAPSHOTS = 30;
let since = EVERY_SNAPSHOTS;

registerSnapshotExtension({
  name: "taxonomy",
  layout() {
    return [];
  },
  write(ctx) {
    since += 1;
    if (since < EVERY_SNAPSHOTS) return undefined;
    const sim = ctx.source as AbiogenesisSim | undefined;
    const state = sim?.state;
    if (!state?.species) return undefined;
    since = 0;
    return taxonomySummary(state.species, state.genera, 10);
  }
});
