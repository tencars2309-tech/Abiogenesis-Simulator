// The wallpaper talks to the simulation only through this interface. The
// default implementation is the Web Worker proxy in src/runtime/simHost.ts
// (WP-11); the in-process implementation below is the fallback when a worker
// cannot be started (and the `worker=false` URL option).
import {
  AbiogenesisSim,
  CreateSaveJson,
  LoadSimulationFromJson,
  type AbiogenesisCommand,
  type AbiogenesisRenderSnapshot,
  type AbiogenesisSettings
} from "../abiogenesis";
import { createFixedStepClock, resetFixedStepClock } from "../abiogenesis/fixedStepClock";
import { stepSimByRealTime } from "../runtime/simClock";

export { BASE_SIM_TICKS_PER_SECOND, SIM_MAX_FRAME_DELTA_MS } from "../runtime/simClock";

/** A serialized save plus the world tick it was taken at. */
export type CachedSave = { json: string; ticks: number };

export interface WallpaperSimHandle {
  readonly kind: "worker" | "in-process";
  /**
   * Called once per animation frame with the frame time. The in-process handle
   * advances the sim by real elapsed time; the worker handle only records the
   * time used to interpolate between snapshots. Returns ticks advanced since the
   * previous call.
   */
  step(now: number): number;
  /** Forget elapsed real time (after a pause/hide) so nothing is caught up. */
  resetClock(now: number): void;
  /** Page visible (true) or hidden/paused (false). A hidden worker stops stepping. */
  setActive(active: boolean): void;
  getRenderSnapshot(): AbiogenesisRenderSnapshot;
  applyCommand(command: AbiogenesisCommand): void;
  /** Save JSON in the lab's `CreateSaveJson` format. */
  serialize(): Promise<string>;
  /**
   * Synchronous save for pagehide. In-process: the current world. Worker: the
   * most recent save the worker posted (it refreshes one periodically and on
   * pause), or null when none has arrived yet.
   */
  serializeNow(): CachedSave | null;
  /** Load a save JSON (lab format). Resolves false and keeps the current world on failure. */
  load(json: string, source: string): Promise<boolean>;
  readonly elapsedTicks: number;
  readonly protocellCount: number;
}

export type InProcessSimOptions = {
  settings: Partial<AbiogenesisSettings>;
  /** Overrides the saved simulationSpeedMultiplier without writing it into the save. */
  speedOverride: number | null;
  saveName: string;
};

export function createInProcessSim(options: InProcessSimOptions): WallpaperSimHandle {
  const sim = new AbiogenesisSim(options.settings);
  const clock = createFixedStepClock(performance.now());
  const runStep = (): void => sim.step(1);

  return {
    kind: "in-process",
    step: (now: number): number => stepSimByRealTime(sim, clock, now, options.speedOverride, runStep),
    resetClock(now: number): void {
      resetFixedStepClock(clock, now);
    },
    setActive(active: boolean): void {
      if (active) resetFixedStepClock(clock, performance.now());
    },
    getRenderSnapshot: () => sim.getRenderSnapshot(),
    applyCommand: (command) => sim.applyCommand(command),
    serialize: () => Promise.resolve(CreateSaveJson(sim, options.saveName)),
    serializeNow: () => ({ json: CreateSaveJson(sim, options.saveName), ticks: sim.state.elapsedTicks }),
    load(json: string, source: string): Promise<boolean> {
      const result = LoadSimulationFromJson(sim, json, source);
      if (result.ok) console.info("[Abiogenesis wallpaper]", result.message, { bytes: result.bytes });
      else console.warn("[Abiogenesis wallpaper]", result.message, result.error);
      return Promise.resolve(result.ok);
    },
    get elapsedTicks() {
      return sim.state.elapsedTicks;
    },
    get protocellCount() {
      return sim.state.protocells.length;
    }
  };
}
