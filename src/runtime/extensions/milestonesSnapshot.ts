// Milestones over the worker snapshot (WP-48 captions + era clock).
//
// The packed codec carries no milestone data, so the wallpaper's captions and
// corner readout could not see them in worker mode. This extension adds a tiny
// JSON value, `snapshot.ext.milestones = { era, recent }`, with the deep-time era
// name (currentEra over the full log, including "reached") and the newest few
// records. It is sent only when the log changes, repeated for a short window so a
// snapshot the host skips cannot lose it, and refreshed every few seconds so a
// freshly started page learns the era. No sections, no per-cell data.
import type { AbiogenesisSim } from "../../abiogenesis/sim";
import type { MilestoneRecord } from "../../abiogenesis/state";
import { currentEra } from "../../abiogenesis/milestones";
import { registerSnapshotExtension } from "../snapshotCodec";

export type MilestonesSnapshotExt = {
  era: string;
  /** Newest last. */
  recent: MilestoneRecord[];
};

const RECENT = 6;
/** Snapshots to repeat a change for (~1.5 s at 30 Hz). */
const REPEAT_SNAPSHOTS = 45;
/** Refresh at least this often (~5 s at 30 Hz). */
const REFRESH_SNAPSHOTS = 150;

let lastKey = "";
let repeatLeft = 0;
let sinceSent = REFRESH_SNAPSHOTS;

registerSnapshotExtension({
  name: "milestones",
  layout() {
    return [];
  },
  write(ctx) {
    const sim = ctx.source as AbiogenesisSim | undefined;
    const log = sim?.state?.milestones;
    const records = log?.log ?? ctx.snapshot.milestones ?? [];
    const last = records.length > 0 ? records[records.length - 1] : null;
    const key = `${records.length}:${last?.id ?? ""}`;
    if (key !== lastKey) {
      lastKey = key;
      repeatLeft = REPEAT_SNAPSHOTS;
    }
    sinceSent += 1;
    if (repeatLeft <= 0 && sinceSent < REFRESH_SNAPSHOTS) return undefined;
    if (repeatLeft > 0) repeatLeft -= 1;
    sinceSent = 0;
    const value: MilestonesSnapshotExt = { era: currentEra(log), recent: records.slice(-RECENT) };
    return value;
  }
});
