// The wallpaper talks to the simulation only through this interface, so WP-11
// can swap the in-process implementation for a Web Worker proxy without
// touching the render loop or persistence code.
import {
  AbiogenesisSim,
  CreateSaveJson,
  LoadSimulationFromJson,
  type AbiogenesisCommand,
  type AbiogenesisRenderSnapshot,
  type AbiogenesisSettings
} from "../abiogenesis";
import {
  advanceFixedStepClock,
  createFixedStepClock,
  resetFixedStepClock
} from "../abiogenesis/fixedStepClock";

export const BASE_SIM_TICKS_PER_SECOND = 60;
// Longest real-time gap the sim will catch up on. Longer gaps (wallpaper paused,
// PC asleep) pause the world instead of fast-forwarding it.
export const SIM_MAX_FRAME_DELTA_MS = 250;

export interface WallpaperSimHandle {
  /** Advance by real elapsed time. Returns the number of ticks run. */
  step(now: number): number;
  /** Forget elapsed real time (after a pause/hide) so nothing is caught up. */
  resetClock(now: number): void;
  getRenderSnapshot(): AbiogenesisRenderSnapshot;
  applyCommand(command: AbiogenesisCommand): void;
  /** Save JSON in the lab's `CreateSaveJson` format. */
  serialize(): Promise<string>;
  /** Synchronous serialize for pagehide; a worker host may return a cached copy or null. */
  serializeNow(): string | null;
  /** Load a save JSON (lab format). Returns false and keeps the current world on failure. */
  load(json: string, source: string): boolean;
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
    step(now: number): number {
      if (sim.settings.paused) {
        resetFixedStepClock(clock, now);
        return 0;
      }
      const maxSteps = Math.max(1, Math.floor(sim.settings.maxSimStepsPerFrame));
      const result = advanceFixedStepClock(clock, {
        now,
        ticksPerSecond: BASE_SIM_TICKS_PER_SECOND,
        speedMultiplier: options.speedOverride ?? sim.settings.simulationSpeedMultiplier,
        maxSteps,
        maxCatchUpSteps: maxSteps * 2,
        maxFrameDeltaMs: SIM_MAX_FRAME_DELTA_MS,
        runStep
      });
      return result.steps;
    },
    resetClock(now: number): void {
      resetFixedStepClock(clock, now);
    },
    getRenderSnapshot: () => sim.getRenderSnapshot(),
    applyCommand: (command) => sim.applyCommand(command),
    serialize: () => Promise.resolve(CreateSaveJson(sim, options.saveName)),
    serializeNow: () => CreateSaveJson(sim, options.saveName),
    load(json: string, source: string): boolean {
      const result = LoadSimulationFromJson(sim, json, source);
      if (result.ok) console.info("[Abiogenesis wallpaper]", result.message, { bytes: result.bytes });
      else console.warn("[Abiogenesis wallpaper]", result.message, result.error);
      return result.ok;
    },
    get elapsedTicks() {
      return sim.state.elapsedTicks;
    },
    get protocellCount() {
      return sim.state.protocells.length;
    }
  };
}
