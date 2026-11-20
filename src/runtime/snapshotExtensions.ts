// Snapshot extension registry (WP-11). The sim worker imports this file, so a
// module imported here can call registerSnapshotExtension() (see
// src/runtime/snapshotCodec.ts) to add its own named sections to every
// snapshot, e.g. "env.*" chemistry grids (WP-30) or "bio.*" per-cell phenotype
// data (WP-40+). Add ONE import line per job; keep the registering module in the
// job's own folder.
import "./extensions/bioEnvSnapshot";
import "./extensions/milestonesSnapshot";
import "./extensions/taxonomySnapshot";
import "./extensions/lineageSnapshot";
export {};
