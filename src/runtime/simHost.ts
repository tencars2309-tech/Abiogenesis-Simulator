// Main-thread proxy for the sim worker (WP-11). Implements WallpaperSimHandle,
// keeps the last two snapshots and interpolates cell/food positions between
// them by production time, so motion stays smooth while the worker posts at
// <= 30 Hz.
import type { AbiogenesisCommand, AbiogenesisRenderSnapshot } from "../abiogenesis";
import type { CachedSave, InProcessSimOptions, WallpaperSimHandle } from "../wallpaper/simHandle";
import { LegacySnapshotDecoder, SnapshotView, type EncodedSnapshot } from "./snapshotCodec";
import type { HostToWorkerMessage, SimWorkerInit, WorkerPerf, WorkerToHostMessage } from "./simWorker";

// Set by scripts/build-wallpaper.mjs to the IIFE-bundled worker source.
declare const __SIM_WORKER_SOURCE__: string | undefined;

export type WorkerSimOptions = InProcessSimOptions & {
  /** Snapshot rate (Hz); the worker caps it at 30. */
  snapshotHz: number;
  /** Upper bound on the worker's fresh-save cadence for the pagehide copy (adaptive below it; see simWorker.ts). */
  saveCacheMaxIntervalMs?: number;
  /** Give up (and let the caller fall back) when the worker has not produced a snapshot by then. */
  startTimeoutMs?: number;
};

export type WorkerHostStats = {
  /** Average main-thread ms per rendered frame spent decoding + interpolating. */
  hostMsPerFrame: number;
  /** Average ms per legacy decode (once per new snapshot). */
  decodeMs: number;
  /** Average ms per interpolation pass. */
  interpolateMs: number;
  snapshotsPerSecond: number;
  /** Bytes in the latest snapshot buffer. */
  snapshotBytes: number;
  worker: WorkerPerf;
};

const DEFAULT_SAVE_CACHE_MAX_INTERVAL_MS = 60_000;
const DEFAULT_START_TIMEOUT_MS = 5_000;
/** Render this far behind the newest snapshot, beyond one snapshot interval, to absorb delivery jitter. */
const INTERPOLATION_SLACK_MS = 8;

export function spawnSimWorker(): Worker {
  if (typeof __SIM_WORKER_SOURCE__ === "string") {
    // Wallpaper build: Lively opens the page from file://, where module and
    // file-URL workers are blocked, so the worker runs from a Blob URL.
    const url = URL.createObjectURL(new Blob([__SIM_WORKER_SOURCE__], { type: "text/javascript" }));
    try {
      return new Worker(url, { name: "abiogenesis-sim" });
    } finally {
      // The worker has fetched its script by the time it runs; revoking later is safe.
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    }
  }
  return new Worker(new URL("./simWorker.ts", import.meta.url), { type: "module", name: "abiogenesis-sim" });
}

/** Starts the worker and resolves once it has produced its first snapshot. Rejects on failure or timeout. */
export function createWorkerSim(options: WorkerSimOptions): Promise<WallpaperSimHandle & { readonly stats: WorkerHostStats; dispose(): void }> {
  const worker = spawnSimWorker();
  const host = new WorkerSimHost(worker);
  const init: SimWorkerInit = {
    settings: options.settings,
    speedOverride: options.speedOverride,
    saveName: options.saveName,
    snapshotHz: options.snapshotHz,
    saveCacheMaxIntervalMs: options.saveCacheMaxIntervalMs ?? DEFAULT_SAVE_CACHE_MAX_INTERVAL_MS
  };
  return host.start(init, options.startTimeoutMs ?? DEFAULT_START_TIMEOUT_MS).then(() => host);
}

type Pending<T> = { resolve: (value: T) => void; reject: (error: unknown) => void };

class WorkerSimHost implements WallpaperSimHandle {
  readonly kind = "worker" as const;
  private readonly decoder = new LegacySnapshotDecoder();
  private current: SnapshotView | null = null;
  private previous: SnapshotView | null = null;
  private decodedSeq = -1;
  private snapshotIntervalMs = 1000 / 30;
  private renderNow = 0;
  private ticks = 0;
  private cells = 0;
  private lastStepTicks = 0;
  private nextRequestId = 1;
  private readonly pendingSerialize = new Map<number, Pending<string>>();
  private readonly pendingLoad = new Map<number, Pending<boolean>>();
  private cachedJson: CachedSave | null = null;
  private cachedBytes: { bytes: Uint8Array; ticks: number } | null = null;
  private failed: unknown = null;
  private firstSnapshot: Pending<void> | null = null;
  private workerPerf: WorkerPerf = { ticksPerSecond: 0, tickMs: 0, encodeMs: 0, loopsPerSecond: 0 };
  // host perf window
  private perfStartedAt = performance.now();
  private perfFrames = 0;
  private perfHostMs = 0;
  private perfDecodes = 0;
  private perfDecodeMs = 0;
  private perfInterpolations = 0;
  private perfInterpolateMs = 0;
  private perfSnapshots = 0;
  private hostStats: WorkerHostStats = {
    hostMsPerFrame: 0,
    decodeMs: 0,
    interpolateMs: 0,
    snapshotsPerSecond: 0,
    snapshotBytes: 0,
    worker: this.workerPerf
  };

  constructor(private readonly worker: Worker) {
    worker.addEventListener("message", (event: MessageEvent<WorkerToHostMessage>) => this.onMessage(event.data));
    worker.addEventListener("error", (event) => this.fail(event.error ?? new Error(event.message || "Sim worker error.")));
    worker.addEventListener("messageerror", () => this.fail(new Error("Sim worker message could not be deserialized.")));
  }

  start(init: SimWorkerInit, timeoutMs: number): Promise<void> {
    this.snapshotIntervalMs = 1000 / Math.min(30, Math.max(1, init.snapshotHz));
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.firstSnapshot = null;
        this.dispose();
        reject(new Error(`Sim worker produced no snapshot within ${timeoutMs} ms.`));
      }, timeoutMs);
      this.firstSnapshot = {
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject: (error) => {
          clearTimeout(timer);
          this.dispose();
          reject(error);
        }
      };
      this.post({ type: "init", init });
    });
  }

  get stats(): WorkerHostStats {
    return this.hostStats;
  }

  get elapsedTicks(): number {
    return this.ticks;
  }

  get protocellCount(): number {
    return this.cells;
  }

  step(now: number): number {
    this.renderNow = now;
    const advanced = this.ticks - this.lastStepTicks;
    this.lastStepTicks = this.ticks;
    return Math.max(0, Math.round(advanced));
  }

  resetClock(): void {
    this.post({ type: "resetClock" });
  }

  setActive(active: boolean): void {
    this.post({ type: active ? "resume" : "pause" });
  }

  getRenderSnapshot(): AbiogenesisRenderSnapshot {
    const current = this.current;
    if (!current) throw new Error("Sim worker has not produced a snapshot yet.");
    const startedAt = performance.now();
    if (current.snapshot.seq !== this.decodedSeq) {
      this.decoder.decode(current, this.previous);
      this.decodedSeq = current.snapshot.seq;
      this.perfDecodes += 1;
      this.perfDecodeMs += performance.now() - startedAt;
    }
    const interpolateStartedAt = performance.now();
    this.decoder.interpolate(this.interpolationAlpha());
    const finishedAt = performance.now();
    this.perfInterpolations += 1;
    this.perfInterpolateMs += finishedAt - interpolateStartedAt;
    this.perfFrames += 1;
    this.perfHostMs += finishedAt - startedAt;
    this.updatePerf(finishedAt);
    // Extension sections (bio.*, env.*) are read straight from the packed view.
    this.decoder.result.codec = current;
    return this.decoder.result;
  }

  applyCommand(command: AbiogenesisCommand): void {
    if (command.type === "setWorldSize") {
      this.post({ type: "resize", width: command.width, height: command.height });
      return;
    }
    this.post({ type: "command", command });
  }

  serialize(): Promise<string> {
    if (this.failed) return Promise.reject(this.failed);
    const requestId = this.nextRequestId++;
    return new Promise<string>((resolve, reject) => {
      this.pendingSerialize.set(requestId, { resolve, reject });
      this.post({ type: "serialize", requestId });
    });
  }

  serializeNow(): CachedSave | null {
    const bytes = this.cachedBytes;
    if (bytes && (!this.cachedJson || bytes.ticks > this.cachedJson.ticks)) {
      try {
        this.cachedJson = { json: new TextDecoder().decode(bytes.bytes), ticks: bytes.ticks };
      } catch (error) {
        console.warn("[Abiogenesis sim host] Cached save could not be decoded.", error);
      }
      this.cachedBytes = null;
    }
    return this.cachedJson;
  }

  load(json: string, source: string): Promise<boolean> {
    if (this.failed) return Promise.resolve(false);
    const requestId = this.nextRequestId++;
    return new Promise<boolean>((resolve, reject) => {
      this.pendingLoad.set(requestId, { resolve, reject });
      this.post({ type: "load", requestId, json, source });
    });
  }

  dispose(): void {
    this.worker.terminate();
  }

  private post(message: HostToWorkerMessage, transfer?: Transferable[]): void {
    if (transfer) this.worker.postMessage(message, transfer);
    else this.worker.postMessage(message);
  }

  /** Render time = now - one snapshot interval - slack, mapped onto [previous, current] production times. */
  private interpolationAlpha(): number {
    const current = this.current;
    const previous = this.previous;
    if (!current || !previous) return 1;
    const span = current.snapshot.producedAt - previous.snapshot.producedAt;
    if (!(span > 0)) return 1;
    const renderAt = performance.timeOrigin + this.renderNow - this.snapshotIntervalMs - INTERPOLATION_SLACK_MS;
    return Math.min(1, Math.max(0, (renderAt - previous.snapshot.producedAt) / span));
  }

  private onMessage(message: WorkerToHostMessage): void {
    switch (message.type) {
      case "ready":
        this.ticks = message.ticks;
        this.cells = message.cells;
        return;
      case "snapshot":
        this.acceptSnapshot(message.snapshot, message.perf);
        return;
      case "serialized": {
        const pending = this.pendingSerialize.get(message.requestId);
        this.pendingSerialize.delete(message.requestId);
        if (message.json !== null) {
          if (!this.cachedJson || message.ticks >= this.cachedJson.ticks) this.cachedJson = { json: message.json, ticks: message.ticks };
          pending?.resolve(message.json);
        } else {
          pending?.reject(new Error(message.error ?? "Sim worker could not serialize the world."));
        }
        return;
      }
      case "loaded": {
        const pending = this.pendingLoad.get(message.requestId);
        this.pendingLoad.delete(message.requestId);
        this.ticks = message.ticks;
        this.lastStepTicks = message.ticks;
        this.cells = message.cells;
        if (message.ok) {
          console.info("[Abiogenesis wallpaper]", message.message);
          // A loaded world makes earlier pagehide copies stale.
          this.cachedJson = null;
          this.cachedBytes = null;
        } else {
          console.warn("[Abiogenesis wallpaper]", message.message);
        }
        pending?.resolve(message.ok);
        return;
      }
      case "saveCache":
        if (!this.cachedJson || message.ticks >= this.cachedJson.ticks) this.cachedBytes = { bytes: message.bytes, ticks: message.ticks };
        return;
      case "error":
        console.error("[Abiogenesis sim worker]", message.message);
        return;
    }
  }

  private acceptSnapshot(snapshot: EncodedSnapshot, perf: WorkerPerf): void {
    let view: SnapshotView;
    try {
      view = new SnapshotView(snapshot);
    } catch (error) {
      this.post({ type: "recycle", buffer: snapshot.buffer }, [snapshot.buffer]);
      this.fail(error);
      return;
    }
    this.decoder.ingest(snapshot);
    const dropped = this.previous;
    // Keep the newest two; if the latest was never decoded it is still a valid "previous".
    this.previous = this.current;
    this.current = view;
    if (dropped) this.post({ type: "recycle", buffer: dropped.snapshot.buffer }, [dropped.snapshot.buffer]);
    this.ticks = snapshot.tick;
    this.cells = snapshot.counts.cells;
    this.workerPerf = perf;
    this.perfSnapshots += 1;
    this.hostStats.snapshotBytes = snapshot.byteLength;
    if (this.firstSnapshot) {
      const pending = this.firstSnapshot;
      this.firstSnapshot = null;
      pending.resolve();
    }
  }

  private fail(error: unknown): void {
    console.error("[Abiogenesis sim host] Worker failed.", error);
    this.failed = error ?? new Error("Sim worker failed.");
    if (this.firstSnapshot) {
      const pending = this.firstSnapshot;
      this.firstSnapshot = null;
      pending.reject(this.failed);
    }
    for (const pending of this.pendingSerialize.values()) pending.reject(this.failed);
    this.pendingSerialize.clear();
    for (const pending of this.pendingLoad.values()) pending.resolve(false);
    this.pendingLoad.clear();
  }

  private updatePerf(now: number): void {
    const elapsed = now - this.perfStartedAt;
    if (elapsed < 1000) return;
    this.hostStats = {
      hostMsPerFrame: this.perfFrames > 0 ? this.perfHostMs / this.perfFrames : 0,
      decodeMs: this.perfDecodes > 0 ? this.perfDecodeMs / this.perfDecodes : 0,
      interpolateMs: this.perfInterpolations > 0 ? this.perfInterpolateMs / this.perfInterpolations : 0,
      snapshotsPerSecond: (this.perfSnapshots * 1000) / elapsed,
      snapshotBytes: this.hostStats.snapshotBytes,
      worker: this.workerPerf
    };
    this.perfStartedAt = now;
    this.perfFrames = 0;
    this.perfHostMs = 0;
    this.perfDecodes = 0;
    this.perfDecodeMs = 0;
    this.perfInterpolations = 0;
    this.perfInterpolateMs = 0;
    this.perfSnapshots = 0;
  }
}
