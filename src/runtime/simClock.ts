// Real-time sim clock shared by the in-process wallpaper handle and the sim
// worker (WP-11), so both run the world at exactly the same rate.
import type { AbiogenesisSim } from "../abiogenesis";
import { advanceFixedStepClock, resetFixedStepClock, type FixedStepClock } from "../abiogenesis/fixedStepClock";

export const BASE_SIM_TICKS_PER_SECOND = 60;
// Longest real-time gap the sim will catch up on. Longer gaps (wallpaper paused,
// PC asleep) pause the world instead of fast-forwarding it.
export const SIM_MAX_FRAME_DELTA_MS = 250;

/**
 * Advances `sim` by the real time elapsed since the clock's last call: 60
 * ticks/s times the speed multiplier (`speedOverride` or the saved setting).
 * A paused world only resets the clock. Returns the number of ticks run.
 */
export function stepSimByRealTime(
  sim: AbiogenesisSim,
  clock: FixedStepClock,
  now: number,
  speedOverride: number | null,
  runStep: () => void
): number {
  if (sim.settings.paused) {
    resetFixedStepClock(clock, now);
    return 0;
  }
  const maxSteps = Math.max(1, Math.floor(sim.settings.maxSimStepsPerFrame));
  const result = advanceFixedStepClock(clock, {
    now,
    ticksPerSecond: BASE_SIM_TICKS_PER_SECOND,
    speedMultiplier: speedOverride ?? sim.settings.simulationSpeedMultiplier,
    maxSteps,
    maxCatchUpSteps: maxSteps * 2,
    maxFrameDeltaMs: SIM_MAX_FRAME_DELTA_MS,
    runStep
  });
  return result.steps;
}
