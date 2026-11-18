// Static geometry for the flow-field update (WP-13).
//
// The classic flow field recomputes, at every grid point and every update, many
// values that depend only on world geometry: terrain-feature shapes and eddy-zone
// falloffs. This module evaluates those once per world size and stores the
// results as compact operation lists.
//
// BIT-EXACTNESS RULE: every stored number is produced by the *identical*
// floating-point expression, in the identical order, that the original per-point
// code used (see applyTerrainFlow / applyEddyZones in sim.ts). Only the time at
// which it is evaluated changes. The golden flow test (tests/golden-flow.ts)
// enforces this; never "simplify" an expression here.

export type TerrainFeatureLike = {
  readonly type: string;
  readonly x: number;
  readonly y: number;
  readonly rx: number;
  readonly ry: number;
  readonly strength: number;
  readonly angle: number;
};

export type EddyZoneLike = {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly strength: number;
  readonly phase: number;
};

/** nextVx *= a; nextVy *= b; nextVx += c; nextVy += d */
export const TERRAIN_OP_STATIC = 0;
/** TERRAIN_OP_STATIC, then nextVx += e; nextVy += f (boulder-family wake below the crest) */
export const TERRAIN_OP_STATIC_WAKE = 1;
/** nextVx += channelA[feature] * c; nextVy -= channelB[feature] * c */
export const TERRAIN_OP_CHANNEL = 2;
/** spin = c * eddySpin[feature]; nextVx += -e * spin; nextVy += d * spin  (c = strength*influence, d = localX, e = localY) */
export const TERRAIN_OP_EDDY = 3;

/** Record layout: [code, featureIndex, a, b, c, d, e, f] */
export const TERRAIN_OP_STRIDE = 8;
/** Record layout: [zoneIndex, influence, localX, localY, pocket] */
export const EDDY_OP_STRIDE = 5;

export type StaticFlowGeometry = {
  key: string;
  gridWidth: number;
  gridHeight: number;
  worldWidth: number;
  worldHeight: number;
  /** World x of each grid column, ny/nx normalised coordinates, exactly as updateFlowField computes them. */
  xs: Float64Array;
  ys: Float64Array;
  nxs: Float64Array;
  nys: Float64Array;
  /** Per grid point: [terrainStart[i], terrainStart[i + 1]) indexes records in terrainOps. Empty when terrain is off. */
  terrainStart: Int32Array;
  terrainOps: Float64Array;
  eddyStart: Int32Array;
  eddyOps: Float64Array;
};

export function staticFlowGeometryKey(
  gridWidth: number,
  gridHeight: number,
  worldWidth: number,
  worldHeight: number,
  includeTerrain: boolean
): string {
  return `${gridWidth}x${gridHeight}@${worldWidth}x${worldHeight}:${includeTerrain ? "terrain" : "open"}`;
}

export function buildStaticFlowGeometry(
  gridWidth: number,
  gridHeight: number,
  worldWidth: number,
  worldHeight: number,
  terrainFeatures: readonly TerrainFeatureLike[] | null,
  eddyZones: readonly EddyZoneLike[]
): StaticFlowGeometry {
  const xs = new Float64Array(gridWidth);
  const nxs = new Float64Array(gridWidth);
  const ys = new Float64Array(gridHeight);
  const nys = new Float64Array(gridHeight);
  for (let gx = 0; gx < gridWidth; gx += 1) {
    const x = (gx / Math.max(1, gridWidth - 1)) * worldWidth;
    xs[gx] = x;
    nxs[gx] = x / Math.max(1, worldWidth);
  }
  for (let gy = 0; gy < gridHeight; gy += 1) {
    const y = (gy / Math.max(1, gridHeight - 1)) * worldHeight;
    ys[gy] = y;
    nys[gy] = y / Math.max(1, worldHeight);
  }

  const pointCount = gridWidth * gridHeight;
  const terrainStart = new Int32Array(pointCount + 1);
  const eddyStart = new Int32Array(pointCount + 1);
  const terrainRecords: number[] = [];
  const eddyRecords: number[] = [];

  // Mirrors prepareTerrainFlowFeatures() in sim.ts.
  const prepared = (terrainFeatures ?? []).map((feature) => ({
    feature,
    cx: feature.x * worldWidth,
    cy: feature.y * worldHeight,
    rx: feature.rx * worldWidth,
    ry: feature.ry * worldHeight,
    cos: Math.cos(feature.angle),
    sin: Math.sin(feature.angle)
  }));

  for (let gy = 0; gy < gridHeight; gy += 1) {
    const py = ys[gy];
    for (let gx = 0; gx < gridWidth; gx += 1) {
      const px = xs[gx];
      const index = gy * gridWidth + gx;
      terrainStart[index] = terrainRecords.length / TERRAIN_OP_STRIDE;
      eddyStart[index] = eddyRecords.length / EDDY_OP_STRIDE;

      if (terrainFeatures) {
        for (let featureIndex = 0; featureIndex < prepared.length; featureIndex += 1) {
          appendTerrainRecord(terrainRecords, featureIndex, prepared[featureIndex], px, py);
        }
        for (let zoneIndex = 0; zoneIndex < eddyZones.length; zoneIndex += 1) {
          appendEddyRecord(eddyRecords, zoneIndex, eddyZones[zoneIndex], px, py, worldWidth, worldHeight);
        }
      }
    }
  }
  terrainStart[pointCount] = terrainRecords.length / TERRAIN_OP_STRIDE;
  eddyStart[pointCount] = eddyRecords.length / EDDY_OP_STRIDE;

  return {
    key: staticFlowGeometryKey(gridWidth, gridHeight, worldWidth, worldHeight, Boolean(terrainFeatures)),
    gridWidth,
    gridHeight,
    worldWidth,
    worldHeight,
    xs,
    ys,
    nxs,
    nys,
    terrainStart,
    terrainOps: Float64Array.from(terrainRecords),
    eddyStart,
    eddyOps: Float64Array.from(eddyRecords)
  };
}

function appendTerrainRecord(
  out: number[],
  featureIndex: number,
  prepared: { feature: TerrainFeatureLike; cx: number; cy: number; rx: number; ry: number; cos: number; sin: number },
  px: number,
  py: number
): void {
  // Expressions below are copied verbatim from applyTerrainFlow() in sim.ts.
  const { feature, cx, cy, rx, ry, cos, sin } = prepared;
  const localX = ((px - cx) * cos + (py - cy) * sin) / Math.max(1, rx);
  const localY = (-(px - cx) * sin + (py - cy) * cos) / Math.max(1, ry);
  const influence = Math.exp(-(localX * localX + localY * localY));
  if (influence < 0.015) return;

  if (feature.type === "boulder" || feature.type === "ridge" || feature.type === "remnant") {
    const wake = localY < 0.55 ? Math.exp(-(localX * localX * 1.35 + localY * localY * 0.32)) : influence * 0.22;
    const damping = 1 - wake * 0.2 * feature.strength;
    const aroundX = -localY * cos - localX * sin;
    const aroundY = localX * cos - localY * sin;
    const ridgeSplit = feature.type === "ridge" ? 1.35 : 1;
    const addX = aroundX * 0.0125 * ridgeSplit * feature.strength * influence;
    const addY = aroundY * 0.008 * ridgeSplit * feature.strength * influence;
    if (localY < 0.2) {
      const wakeX = -localX * 0.0075 * ridgeSplit * feature.strength * wake;
      const wakeY = 0.007 * feature.strength * wake;
      out.push(TERRAIN_OP_STATIC_WAKE, featureIndex, damping, damping, addX, addY, wakeX, wakeY);
    } else {
      out.push(TERRAIN_OP_STATIC, featureIndex, damping, damping, addX, addY, 0, 0);
    }
  } else if (feature.type === "basin") {
    const basin = Math.exp(-(localX * localX * 1.3 + localY * localY * 0.72));
    const mulX = 1 - basin * 0.32 * feature.strength;
    const mulY = 1 - basin * 0.36 * feature.strength;
    const addX = -localX * 0.008 * feature.strength * basin - localY * 0.005 * feature.strength * influence;
    const addY = 0.011 * feature.strength * basin + localX * 0.0045 * feature.strength * influence;
    out.push(TERRAIN_OP_STATIC, featureIndex, mulX, mulY, addX, addY, 0, 0);
  } else if (feature.type === "channel") {
    const channel = Math.exp(-(localX * localX * 2.8 + localY * localY * 0.35));
    out.push(TERRAIN_OP_CHANNEL, featureIndex, 0, 0, channel, 0, 0, 0);
  } else if (feature.type === "eddy") {
    const strengthInfluence = feature.strength * influence;
    out.push(TERRAIN_OP_EDDY, featureIndex, 0, 0, strengthInfluence, localX, localY, 0);
  } else if (feature.type === "overhang") {
    const pocket = Math.exp(-(localX * localX * 1.5 + (localY - 0.65) * (localY - 0.65) * 1.8));
    const mulX = 1 - pocket * 0.36 * feature.strength;
    const mulY = 1 - pocket * 0.44 * feature.strength;
    const addX = -localX * 0.004 * pocket * feature.strength;
    const addY = 0.008 * pocket * feature.strength;
    out.push(TERRAIN_OP_STATIC, featureIndex, mulX, mulY, addX, addY, 0, 0);
  } else if (feature.type === "alcove") {
    const pocket = Math.exp(-(localX * localX * 1.1 + localY * localY * 0.95));
    const spin = feature.strength * pocket * 0.0085;
    const mulX = 1 - pocket * 0.28 * feature.strength;
    const mulY = 1 - pocket * 0.38 * feature.strength;
    const addX = -localX * 0.006 * pocket + -localY * spin;
    const addY = 0.008 * pocket + localX * spin;
    out.push(TERRAIN_OP_STATIC, featureIndex, mulX, mulY, addX, addY, 0, 0);
  }
}

// ---------------------------------------------------------------------------
// Circle buckets: which circles can possibly contain a point.
//
// The world is cut into a coarse grid. A circle is listed in every bucket that
// its bounding box touches (edge buckets extend to infinity, so out-of-world
// points are covered too). A point outside a circle's bounding box is farther
// than the radius on one axis, so `Math.hypot(dx, dy) > radius` and the original
// loop would have skipped that circle anyway. Lists keep the original circle
// order, so first-wins and tie-break behaviour is unchanged.

export type CircleBuckets = {
  key: string;
  cols: number;
  rows: number;
  cellWidth: number;
  cellHeight: number;
  /** Candidates for bucket b are items[start[b] .. start[b + 1]). */
  start: Int32Array;
  items: Int32Array;
};

export function buildCircleBuckets(
  key: string,
  circles: ReadonlyArray<{ cx: number; cy: number; radius: number }>,
  worldWidth: number,
  worldHeight: number,
  cols = 24,
  rows = 16
): CircleBuckets {
  const cellWidth = Math.max(1, worldWidth) / cols;
  const cellHeight = Math.max(1, worldHeight) / rows;
  // Generous slack absorbs any floating-point disagreement about which bucket a
  // boundary point falls in; extra candidates only cost a few cycles.
  const slack = 2;
  const lists: number[][] = [];
  for (let row = 0; row < rows; row += 1) {
    const top = row === 0 ? -Infinity : row * cellHeight - slack;
    const bottom = row === rows - 1 ? Infinity : (row + 1) * cellHeight + slack;
    for (let col = 0; col < cols; col += 1) {
      const left = col === 0 ? -Infinity : col * cellWidth - slack;
      const right = col === cols - 1 ? Infinity : (col + 1) * cellWidth + slack;
      const list: number[] = [];
      for (let index = 0; index < circles.length; index += 1) {
        const { cx, cy, radius } = circles[index];
        if (cx + radius >= left && cx - radius <= right && cy + radius >= top && cy - radius <= bottom) list.push(index);
      }
      lists.push(list);
    }
  }
  const start = new Int32Array(lists.length + 1);
  const flat: number[] = [];
  for (let bucket = 0; bucket < lists.length; bucket += 1) {
    start[bucket] = flat.length;
    flat.push(...lists[bucket]);
  }
  start[lists.length] = flat.length;
  return { key, cols, rows, cellWidth, cellHeight, start, items: Int32Array.from(flat) };
}

/** Bucket index for a point, or -1 when the point is not finite (callers then scan every circle). */
export function circleBucketIndex(buckets: CircleBuckets, x: number, y: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return -1;
  const col = Math.min(buckets.cols - 1, Math.max(0, Math.floor(x / buckets.cellWidth)));
  const row = Math.min(buckets.rows - 1, Math.max(0, Math.floor(y / buckets.cellHeight)));
  return row * buckets.cols + col;
}

function appendEddyRecord(
  out: number[],
  zoneIndex: number,
  eddy: EddyZoneLike,
  px: number,
  py: number,
  width: number,
  height: number
): void {
  // Expressions below are copied verbatim from applyEddyZones() in sim.ts.
  const localX = (px - eddy.x * width) / Math.max(1, eddy.radius * width);
  const localY = (py - eddy.y * height) / Math.max(1, eddy.radius * height);
  const distanceSq = localX * localX + localY * localY;
  if (distanceSq > 3.8) return;
  const influence = Math.exp(-distanceSq * 1.45);
  const pocket = influence * 0.0018;
  out.push(zoneIndex, influence, localX, localY, pocket);
}
