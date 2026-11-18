// Sim worker entry (WP-11). Owns the AbiogenesisSim and the real-time
// fixed-step clock, runs its own timer loop, and posts packed snapshots
// (src/runtime/snapshotCodec.ts) to the host (src/runtime/simHost.ts).
//
// Built two ways:
// - Vite dev: `new Worker(new URL("./simWorker.ts", import.meta.url), { type: "module" })`.
// - Wallpaper build (file://): scripts/build-wallpaper.mjs bundles this file as
//   an IIFE and embeds the code as a string; the host starts it from a Blob URL.
import { AbiogenesisSim, CreateSaveJson, LoadSimulationFromJson, type AbiogenesisCommand, type AbiogenesisSettings } from "../abiogenesis";
import { createFixedStepClock, resetFixedStepClock } from "../abiogenesis/fixedStepClock";
import { stepSimByRealTime } from "./simClock";
import { SnapshotEncoder, snapshotNow, type EncodedSnapshot } from "./snapshotCodec";
import "./snapshotExtensions";

// ---------------------------------------------------------------- protocol

export type SimWorkerInit = {
  settings: Partial<AbiogenesisSettings>;
  speedOverride: number | null;
  saveName: string;
  /** Snapshot rate cap (Hz), at most 30. */
  snapshotHz: number;
  /**
   * Longest gap between the fresh saves the worker posts for the host's
   * pagehide copy (0 disables them). The actual gap adapts to the serialize
   * cost: SAVE_CACHE_COST_FACTOR x cost, at least SAVE_CACHE_MIN_INTERVAL_MS.
   */
  saveCacheMaxIntervalMs: number;
};

export type HostToWorkerMessage =
  | { type: "init"; init: SimWorkerInit }
  | { type: "command"; command: AbiogenesisCommand }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "resetClock" }
  | { type: "setSpeed"; value: number | null }
  | { type: "setSnapshotRate"; hz: number }
  | { type: "resize"; width: number; height: number }
  | { type: "serialize"; requestId: number }
  | { type: "load"; requestId: number; json: string; source: string }
  | { type: "requestSnapshot" }
  | { type: "requestSaveCache" }
  | { type: "recycle"; buffer: ArrayBuffer };

export type WorkerPerf = {
  /** Sim ticks per second over the last measurement window. */
  ticksPerSecond: number;
  /** Average sim step cost (ms per tick). */
  tickMs: number;
  /** Average snapshot encode cost (ms). */
  encodeMs: number;
  /** Timer loop iterations per second (target 1000 / LOOP_INTERVAL_MS). */
  loopsPerSecond: number;
};

export type WorkerToHostMessage =
  | { type: "ready"; ticks: number; cells: number }
  | { type: "snapshot"; snapshot: EncodedSnapshot; perf: WorkerPerf }
  | { type: "serialized"; requestId: number; json: string | null; ticks: number; error?: string }
  | { type: "loaded"; requestId: number; ok: boolean; message: string; ticks: number; cells: number }
  | { type: "saveCache"; bytes: Uint8Array; ticks: number }
  | { type: "error"; message: string };

// ---------------------------------------------------------------- worker

const LOOP_INTERVAL_MS = 16;
const MAX_SNAPSHOT_HZ = 30;
/** Snapshots the host has not returned yet; beyond this the worker waits (host is busy or hidden). */
const MAX_OUTSTANDING_SNAPSHOTS = 4;
const PERF_WINDOW_MS = 1000;
// A save costs ~20 ms at the usual few hundred cells and ~70 ms at 2,000 cells.
// Pauses this short are hidden by the host's interpolation delay, and at 250x
// the cost the worker spends at most 0.4% of its time serializing.
const SAVE_CACHE_MIN_INTERVAL_MS = 5_000;
const SAVE_CACHE_COST_FACTOR = 250;

type WorkerScope = {
  postMessage(message: WorkerToHostMessage, transfer?: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent<HostToWorkerMessage>) => void): void;
};

class SimWorker {
  private sim: AbiogenesisSim | null = null;
  private init: SimWorkerInit | null = null;
  private readonly clock = createFixedStepClock(performance.now());
  private readonly encoder = new SnapshotEncoder();
  private active = true;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private nextLoopAt = 0;
  private snapshotIntervalMs = 1000 / MAX_SNAPSHOT_HZ;
  private nextSnapshotAt = 0;
  private snapshotRequested = true;
  private outstanding = 0;
  private nextSaveCacheAt = Infinity;
  private readonly runStep = (): void => {
    this.sim!.step(1);
  };
  // perf window
  private perfStartedAt = performance.now();
  private perfTicks = 0;
  private perfTickMs = 0;
  private perfEncodes = 0;
  private perfEncodeMs = 0;
  private perfLoops = 0;
  private perf: WorkerPerf = { ticksPerSecond: 0, tickMs: 0, encodeMs: 0, loopsPerSecond: 0 };

  constructor(private readonly scope: WorkerScope) {}

  handle(message: HostToWorkerMessage): void {
    switch (message.type) {
      case "init":
        this.start(message.init);
        return;
      case "recycle":
        this.outstanding = Math.max(0, this.outstanding - 1);
        this.encoder.recycle(message.buffer);
        return;
      case "pause":
        this.active = false;
        this.stopLoop();
        // The page may be about to unload; give the host an up-to-date pagehide copy.
        this.postSaveCache();
        return;
      case "resume":
        this.active = true;
        resetFixedStepClock(this.clock, performance.now());
        this.snapshotRequested = true;
        this.nextLoopAt = performance.now();
        this.scheduleLoop();
        return;
      case "resetClock":
        resetFixedStepClock(this.clock, performance.now());
        return;
      case "setSpeed":
        if (this.init) this.init.speedOverride = message.value;
        return;
      case "setSnapshotRate":
        this.snapshotIntervalMs = 1000 / clamp(message.hz, 1, MAX_SNAPSHOT_HZ);
        return;
      case "requestSnapshot":
        this.snapshotRequested = true;
        if (!this.active) this.postSnapshot(performance.now(), true);
        return;
      case "requestSaveCache":
        this.postSaveCache();
        return;
      default:
        break;
    }

    const sim = this.sim;
    if (!sim || !this.init) {
      this.scope.postMessage({ type: "error", message: `Sim worker received "${message.type}" before init.` });
      return;
    }
    switch (message.type) {
      case "command":
        sim.applyCommand(message.command);
        this.afterWorldChange();
        return;
      case "resize":
        sim.applyCommand({ type: "setWorldSize", width: message.width, height: message.height });
        this.afterWorldChange();
        return;
      case "serialize": {
        try {
          const startedAt = performance.now();
          const json = CreateSaveJson(sim, this.init.saveName);
          this.scheduleSaveCache(startedAt);
          this.scope.postMessage({ type: "serialized", requestId: message.requestId, json, ticks: sim.state.elapsedTicks });
        } catch (error) {
          this.scope.postMessage({
            type: "serialized",
            requestId: message.requestId,
            json: null,
            ticks: sim.state.elapsedTicks,
            error: describeError(error)
          });
        }
        return;
      }
      case "load": {
        const result = LoadSimulationFromJson(sim, message.json, message.source);
        resetFixedStepClock(this.clock, performance.now());
        this.afterWorldChange();
        this.scope.postMessage({
          type: "loaded",
          requestId: message.requestId,
          ok: result.ok,
          message: result.message,
          ticks: sim.state.elapsedTicks,
          cells: sim.state.protocells.length
        });
        // A freshly loaded world makes the host's cached pagehide copy stale.
        if (result.ok) this.nextSaveCacheAt = 0;
        this.postSnapshot(performance.now(), true);
        return;
      }
    }
  }

  private start(init: SimWorkerInit): void {
    if (this.sim) return;
    this.init = { ...init };
    this.snapshotIntervalMs = 1000 / clamp(init.snapshotHz, 1, MAX_SNAPSHOT_HZ);
    this.sim = new AbiogenesisSim(init.settings);
    resetFixedStepClock(this.clock, performance.now());
    this.nextSaveCacheAt = performance.now() + SAVE_CACHE_MIN_INTERVAL_MS;
    this.scope.postMessage({ type: "ready", ticks: this.sim.state.elapsedTicks, cells: this.sim.state.protocells.length });
    this.postSnapshot(performance.now(), true);
    this.nextLoopAt = performance.now() + LOOP_INTERVAL_MS;
    this.scheduleLoop();
  }

  private afterWorldChange(): void {
    this.encoder.invalidateMeta();
    this.encoder.invalidateStats();
    this.snapshotRequested = true;
  }

  /** Fixed-rate schedule: a late wake-up shortens the next delay, so timer granularity does not lower the average rate. */
  private scheduleLoop(): void {
    if (this.timer !== null || !this.active || !this.sim) return;
    this.timer = setTimeout(this.loop, Math.max(0, this.nextLoopAt - performance.now()));
  }

  private stopLoop(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private readonly loop = (): void => {
    this.timer = null;
    const sim = this.sim;
    if (!sim || !this.init || !this.active) return;
    const startedAt = performance.now();
    this.nextLoopAt += LOOP_INTERVAL_MS;
    // After a stall (or a long first frame) resync instead of looping back-to-back.
    if (startedAt - this.nextLoopAt > LOOP_INTERVAL_MS * 4) this.nextLoopAt = startedAt + LOOP_INTERVAL_MS;
    this.perfLoops += 1;
    try {
      const steps = stepSimByRealTime(sim, this.clock, startedAt, this.init.speedOverride, this.runStep);
      const steppedAt = performance.now();
      this.perfTicks += steps;
      this.perfTickMs += steppedAt - startedAt;
      if (steps > 0 || this.snapshotRequested) this.postSnapshot(steppedAt, false);
      if (this.init.saveCacheMaxIntervalMs > 0 && steppedAt >= this.nextSaveCacheAt) {
        this.postSaveCache();
      }
      this.updatePerf(performance.now());
    } catch (error) {
      console.error("[Abiogenesis worker] Loop failed.", error);
      this.scope.postMessage({ type: "error", message: describeError(error) });
    }
    this.scheduleLoop();
  };

  private postSnapshot(now: number, force: boolean): void {
    const sim = this.sim;
    if (!sim) return;
    // Deadline-based: post on the loop iteration nearest each due time, so loop
    // jitter does not turn a 30 Hz rate into 20 Hz.
    if (!force && (now < this.nextSnapshotAt - LOOP_INTERVAL_MS / 2 || this.outstanding >= MAX_OUTSTANDING_SNAPSHOTS)) return;
    const encodeStartedAt = performance.now();
    const { snapshot, transfer } = this.encoder.encode(sim.getRenderSnapshot(), {
      source: sim,
      tick: sim.state.elapsedTicks,
      producedAt: snapshotNow()
    });
    this.perfEncodeMs += performance.now() - encodeStartedAt;
    this.perfEncodes += 1;
    // Keep the average rate but never post two snapshots closer than half an interval.
    this.nextSnapshotAt = force ? now + this.snapshotIntervalMs : Math.max(this.nextSnapshotAt + this.snapshotIntervalMs, now + this.snapshotIntervalMs / 2);
    this.snapshotRequested = false;
    this.outstanding += 1;
    this.scope.postMessage({ type: "snapshot", snapshot, perf: this.perf }, transfer);
  }

  /** Posts a fresh save as UTF-8 bytes (transferred, so the host pays nothing until pagehide). */
  private postSaveCache(): void {
    const sim = this.sim;
    if (!sim || !this.init) return;
    try {
      const startedAt = performance.now();
      const json = CreateSaveJson(sim, this.init.saveName);
      const bytes = new TextEncoder().encode(json);
      this.scheduleSaveCache(startedAt);
      this.scope.postMessage({ type: "saveCache", bytes, ticks: sim.state.elapsedTicks }, [bytes.buffer]);
    } catch (error) {
      console.warn("[Abiogenesis worker] Save cache failed.", error);
    }
  }

  private scheduleSaveCache(serializeStartedAt: number): void {
    const now = performance.now();
    const max = Math.max(SAVE_CACHE_MIN_INTERVAL_MS, this.init?.saveCacheMaxIntervalMs ?? 0);
    const adaptive = (now - serializeStartedAt) * SAVE_CACHE_COST_FACTOR;
    this.nextSaveCacheAt = now + Math.min(max, Math.max(SAVE_CACHE_MIN_INTERVAL_MS, adaptive));
  }

  private updatePerf(now: number): void {
    const elapsed = now - this.perfStartedAt;
    if (elapsed < PERF_WINDOW_MS) return;
    this.perf = {
      ticksPerSecond: (this.perfTicks * 1000) / elapsed,
      tickMs: this.perfTicks > 0 ? this.perfTickMs / this.perfTicks : 0,
      encodeMs: this.perfEncodes > 0 ? this.perfEncodeMs / this.perfEncodes : 0,
      loopsPerSecond: (this.perfLoops * 1000) / elapsed
    };
    this.perfStartedAt = now;
    this.perfTicks = 0;
    this.perfTickMs = 0;
    this.perfEncodes = 0;
    this.perfEncodeMs = 0;
    this.perfLoops = 0;
  }
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return max;
  return Math.min(max, Math.max(min, value));
}

function describeError(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

// Only install when actually running as a dedicated worker.
const workerGlobalScope = (globalThis as unknown as { WorkerGlobalScope?: abstract new () => unknown }).WorkerGlobalScope;
if (workerGlobalScope !== undefined && globalThis instanceof workerGlobalScope) {
  const scope = globalThis as unknown as WorkerScope;
  const worker = new SimWorker(scope);
  scope.addEventListener("message", (event) => {
    try {
      worker.handle(event.data);
    } catch (error) {
      console.error("[Abiogenesis worker] Message failed.", error);
      scope.postMessage({ type: "error", message: describeError(error) });
    }
  });
}
