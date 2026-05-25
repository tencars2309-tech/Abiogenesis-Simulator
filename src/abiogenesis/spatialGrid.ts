export class SpatialGrid<T extends { x: number; y: number }> {
  private readonly cells = new Map<string, T[]>();

  constructor(private readonly cellSize: number) {
    if (!Number.isFinite(cellSize) || cellSize <= 0) {
      throw new Error("SpatialGrid cellSize must be a positive number.");
    }
  }

  clear(): void {
    this.cells.clear();
  }

  insert(item: T): void {
    const key = this.keyFor(item.x, item.y);
    const bucket = this.cells.get(key);
    if (bucket) {
      bucket.push(item);
      return;
    }
    this.cells.set(key, [item]);
  }

  queryRadius(x: number, y: number, radius: number): T[] {
    const safeRadius = Math.max(0, radius);
    const minCellX = Math.floor((x - safeRadius) / this.cellSize);
    const maxCellX = Math.floor((x + safeRadius) / this.cellSize);
    const minCellY = Math.floor((y - safeRadius) / this.cellSize);
    const maxCellY = Math.floor((y + safeRadius) / this.cellSize);
    const radiusSq = safeRadius * safeRadius;
    const result: T[] = [];

    for (let cy = minCellY; cy <= maxCellY; cy += 1) {
      for (let cx = minCellX; cx <= maxCellX; cx += 1) {
        const bucket = this.cells.get(`${cx},${cy}`);
        if (!bucket) continue;

        for (const item of bucket) {
          const dx = item.x - x;
          const dy = item.y - y;
          if (dx * dx + dy * dy <= radiusSq) result.push(item);
        }
      }
    }

    return result;
  }

  private keyFor(x: number, y: number): string {
    return `${Math.floor(x / this.cellSize)},${Math.floor(y / this.cellSize)}`;
  }
}
