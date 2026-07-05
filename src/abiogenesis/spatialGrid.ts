export class SpatialGrid<T extends { x: number; y: number }> {
  private readonly cells = new Map<number, T[]>();
  private readonly bucketPool: T[][] = [];

  constructor(private readonly cellSize: number) {
    if (!Number.isFinite(cellSize) || cellSize <= 0) {
      throw new Error("SpatialGrid cellSize must be a positive number.");
    }
  }

  clear(): void {
    for (const bucket of this.cells.values()) {
      bucket.length = 0;
      this.bucketPool.push(bucket);
    }
    this.cells.clear();
  }

  insert(item: T): void {
    const key = this.keyFor(item.x, item.y);
    const bucket = this.cells.get(key);
    if (bucket) {
      bucket.push(item);
      return;
    }
    const nextBucket = this.bucketPool.pop() ?? [];
    nextBucket.push(item);
    this.cells.set(key, nextBucket);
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

  forEachRadius(x: number, y: number, radius: number, visit: (item: T) => boolean | void): boolean {
    const safeRadius = Math.max(0, radius);
    const minCellX = Math.floor((x - safeRadius) / this.cellSize);
    const maxCellX = Math.floor((x + safeRadius) / this.cellSize);
    const minCellY = Math.floor((y - safeRadius) / this.cellSize);
    const maxCellY = Math.floor((y + safeRadius) / this.cellSize);
    const radiusSq = safeRadius * safeRadius;

    for (let cy = minCellY; cy <= maxCellY; cy += 1) {
      for (let cx = minCellX; cx <= maxCellX; cx += 1) {
        const bucket = this.cells.get(this.keyForCell(cx, cy));
        if (!bucket) continue;

        for (const item of bucket) {
          const dx = item.x - x;
          const dy = item.y - y;
          if (dx * dx + dy * dy <= radiusSq && visit(item) === false) return false;
        }
      }
    }

    return true;
  }

  private keyFor(x: number, y: number): number {
    return this.keyForCell(Math.floor(x / this.cellSize), Math.floor(y / this.cellSize));
  }

  private keyForCell(cellX: number, cellY: number): number {
    return cellX * 1_000_000 + cellY;
  }
}
