/**
 * Uniform-grid neighbour index.
 *
 * Items are bucketed by the cell they were in when inserted (positions read at
 * query time, as before). The buckets live in one dense typed-array table,
 * built lazily by a stable counting sort on the first query after an insert, so
 * a query visits exactly the items, in exactly the order, that the previous
 * Map-of-arrays version did: buckets row by row, items in insertion order.
 * That keeps every caller whose visit has side effects (first food eaten, first
 * prey caught) bit-for-bit unchanged.
 */
const MAX_DENSE_BUCKETS = 1 << 22;

export class SpatialGrid<T extends { x: number; y: number }> {
  private items: T[] = [];
  private keyX = new Int32Array(64);
  private keyY = new Int32Array(64);
  private dirty = false;
  // Dense table (valid when !dirty and !sparse).
  private minCellX = 0;
  private minCellY = 0;
  private cols = 0;
  private rows = 0;
  private start = new Int32Array(1);
  private order = new Int32Array(0);
  private counts = new Int32Array(0);
  // Fallback for absurd extents (an item far outside the world): bucket key -> item indices.
  private sparse: Map<number, number[]> | null = null;

  constructor(private readonly cellSize: number) {
    if (!Number.isFinite(cellSize) || cellSize <= 0) {
      throw new Error("SpatialGrid cellSize must be a positive number.");
    }
  }

  clear(): void {
    this.items.length = 0;
    this.dirty = true;
  }

  insert(item: T): void {
    const index = this.items.length;
    if (index >= this.keyX.length) {
      const grownX = new Int32Array(this.keyX.length * 2);
      const grownY = new Int32Array(this.keyY.length * 2);
      grownX.set(this.keyX);
      grownY.set(this.keyY);
      this.keyX = grownX;
      this.keyY = grownY;
    }
    const cellX = Math.floor(item.x / this.cellSize);
    const cellY = Math.floor(item.y / this.cellSize);
    // Non-finite positions can never pass a finite distance test; keep them out of the table.
    if (!Number.isFinite(cellX) || !Number.isFinite(cellY) || Math.abs(cellX) > 1e8 || Math.abs(cellY) > 1e8) {
      this.items.push(item);
      this.keyX[index] = 0x7fffffff;
      this.keyY[index] = 0x7fffffff;
    } else {
      this.items.push(item);
      this.keyX[index] = cellX;
      this.keyY[index] = cellY;
    }
    this.dirty = true;
  }

  queryRadius(x: number, y: number, radius: number): T[] {
    const result: T[] = [];
    this.queryRadiusInto(x, y, radius, result);
    return result;
  }

  queryRadiusInto(x: number, y: number, radius: number, result: T[]): T[] {
    result.length = 0;
    this.forEachRadius(x, y, radius, (item) => {
      result.push(item);
    });
    return result;
  }

  /**
   * Items within `radius`, in the same order forEachRadius visits them, written
   * into `out` (reused, not reallocated). Returns how many. For hot loops: the
   * caller iterates inline instead of paying a closure call per neighbour.
   */
  gatherRadius(x: number, y: number, radius: number, out: T[]): number {
    if (this.dirty) this.build();
    if (this.sparse) {
      let n = 0;
      this.forEachRadius(x, y, radius, (item) => {
        out[n++] = item;
      });
      return n;
    }
    const safeRadius = Math.max(0, radius);
    const size = this.cellSize;
    let minCellX = Math.floor((x - safeRadius) / size);
    let maxCellX = Math.floor((x + safeRadius) / size);
    let minCellY = Math.floor((y - safeRadius) / size);
    let maxCellY = Math.floor((y + safeRadius) / size);
    const radiusSq = safeRadius * safeRadius;
    if (minCellX < this.minCellX) minCellX = this.minCellX;
    if (minCellY < this.minCellY) minCellY = this.minCellY;
    if (maxCellX > this.minCellX + this.cols - 1) maxCellX = this.minCellX + this.cols - 1;
    if (maxCellY > this.minCellY + this.rows - 1) maxCellY = this.minCellY + this.rows - 1;
    const items = this.items;
    const start = this.start;
    const order = this.order;
    const cols = this.cols;
    let n = 0;
    for (let cy = minCellY; cy <= maxCellY; cy += 1) {
      const rowBase = (cy - this.minCellY) * cols - this.minCellX;
      for (let cx = minCellX; cx <= maxCellX; cx += 1) {
        const bucket = rowBase + cx;
        const end = start[bucket + 1];
        for (let k = start[bucket]; k < end; k += 1) {
          const item = items[order[k]];
          const dx = item.x - x;
          const dy = item.y - y;
          if (dx * dx + dy * dy <= radiusSq) out[n++] = item;
        }
      }
    }
    return n;
  }

  forEachRadius(x: number, y: number, radius: number, visit: (item: T) => boolean | void): boolean {
    if (this.dirty) this.build();
    const safeRadius = Math.max(0, radius);
    const size = this.cellSize;
    let minCellX = Math.floor((x - safeRadius) / size);
    let maxCellX = Math.floor((x + safeRadius) / size);
    let minCellY = Math.floor((y - safeRadius) / size);
    let maxCellY = Math.floor((y + safeRadius) / size);
    const radiusSq = safeRadius * safeRadius;
    const items = this.items;

    if (this.sparse) {
      for (let cy = minCellY; cy <= maxCellY; cy += 1) {
        for (let cx = minCellX; cx <= maxCellX; cx += 1) {
          const bucket = this.sparse.get(cx * 1_000_000 + cy);
          if (!bucket) continue;
          for (let k = 0; k < bucket.length; k += 1) {
            const item = items[bucket[k]];
            const dx = item.x - x;
            const dy = item.y - y;
            if (dx * dx + dy * dy <= radiusSq && visit(item) === false) return false;
          }
        }
      }
      return true;
    }

    // Buckets outside the table are empty: clip the scan to it.
    if (minCellX < this.minCellX) minCellX = this.minCellX;
    if (minCellY < this.minCellY) minCellY = this.minCellY;
    if (maxCellX > this.minCellX + this.cols - 1) maxCellX = this.minCellX + this.cols - 1;
    if (maxCellY > this.minCellY + this.rows - 1) maxCellY = this.minCellY + this.rows - 1;
    const start = this.start;
    const order = this.order;
    const cols = this.cols;
    for (let cy = minCellY; cy <= maxCellY; cy += 1) {
      const rowBase = (cy - this.minCellY) * cols - this.minCellX;
      for (let cx = minCellX; cx <= maxCellX; cx += 1) {
        const bucket = rowBase + cx;
        const end = start[bucket + 1];
        for (let k = start[bucket]; k < end; k += 1) {
          const item = items[order[k]];
          const dx = item.x - x;
          const dy = item.y - y;
          if (dx * dx + dy * dy <= radiusSq && visit(item) === false) return false;
        }
      }
    }

    return true;
  }

  private build(): void {
    this.dirty = false;
    this.sparse = null;
    const count = this.items.length;
    const keyX = this.keyX;
    const keyY = this.keyY;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < count; i += 1) {
      const kx = keyX[i];
      if (kx === 0x7fffffff) continue;
      const ky = keyY[i];
      if (kx < minX) minX = kx;
      if (kx > maxX) maxX = kx;
      if (ky < minY) minY = ky;
      if (ky > maxY) maxY = ky;
    }
    if (minX > maxX) {
      // Nothing indexable: an empty 1x1 table.
      this.minCellX = 0;
      this.minCellY = 0;
      this.cols = 1;
      this.rows = 1;
      if (this.start.length < 2) this.start = new Int32Array(2);
      this.start[0] = 0;
      this.start[1] = 0;
      return;
    }
    const cols = maxX - minX + 1;
    const rows = maxY - minY + 1;
    if (cols * rows > MAX_DENSE_BUCKETS) {
      const sparse = new Map<number, number[]>();
      for (let i = 0; i < count; i += 1) {
        if (keyX[i] === 0x7fffffff) continue;
        const key = keyX[i] * 1_000_000 + keyY[i];
        const bucket = sparse.get(key);
        if (bucket) bucket.push(i);
        else sparse.set(key, [i]);
      }
      this.sparse = sparse;
      return;
    }
    this.minCellX = minX;
    this.minCellY = minY;
    this.cols = cols;
    this.rows = rows;
    const buckets = cols * rows;
    if (this.counts.length < buckets) this.counts = new Int32Array(Math.max(buckets, this.counts.length * 2));
    if (this.start.length < buckets + 1) this.start = new Int32Array(Math.max(buckets + 1, this.start.length * 2));
    if (this.order.length < count) this.order = new Int32Array(Math.max(count, this.order.length * 2));
    const counts = this.counts;
    counts.fill(0, 0, buckets);
    for (let i = 0; i < count; i += 1) {
      if (keyX[i] === 0x7fffffff) continue;
      counts[(keyY[i] - minY) * cols + (keyX[i] - minX)] += 1;
    }
    const start = this.start;
    let running = 0;
    for (let b = 0; b < buckets; b += 1) {
      start[b] = running;
      running += counts[b];
      counts[b] = start[b];
    }
    start[buckets] = running;
    // Stable placement: items keep insertion order inside each bucket.
    const order = this.order;
    for (let i = 0; i < count; i += 1) {
      if (keyX[i] === 0x7fffffff) continue;
      const b = (keyY[i] - minY) * cols + (keyX[i] - minX);
      order[counts[b]] = i;
      counts[b] += 1;
    }
  }
}
