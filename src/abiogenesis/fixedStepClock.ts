export type FixedStepClock = {
  accumulator: number;
  lastFrameAt: number | null;
  measuredTicksPerSecond: number;
  measurementStartedAt: number;
  measurementSteps: number;
};

export type FixedStepAdvanceResult = {
  steps: number;
  droppedBacklogSteps: number;
};

export function createFixedStepClock(now = 0): FixedStepClock {
  return {
    accumulator: 0,
    lastFrameAt: null,
    measuredTicksPerSecond: 0,
    measurementStartedAt: now,
    measurementSteps: 0
  };
}

export function resetFixedStepClock(clock: FixedStepClock, now: number): void {
  clock.accumulator = 0;
  clock.lastFrameAt = now;
  clock.measuredTicksPerSecond = 0;
  clock.measurementStartedAt = now;
  clock.measurementSteps = 0;
}

export function advanceFixedStepClock(
  clock: FixedStepClock,
  options: {
    now: number;
    ticksPerSecond: number;
    speedMultiplier: number;
    maxSteps: number;
    maxCatchUpSteps?: number;
    maxFrameDeltaMs: number;
    runStep: () => void;
  }
): FixedStepAdvanceResult {
  const now = Number.isFinite(options.now) ? options.now : clock.lastFrameAt ?? 0;
  const previousFrameAt = clock.lastFrameAt ?? now;
  const elapsedMs = clamp(now - previousFrameAt, 0, Math.max(0, options.maxFrameDeltaMs));
  clock.lastFrameAt = now;
  const accruedSteps =
    (elapsedMs / 1000) * Math.max(0, options.ticksPerSecond) * Math.max(0, options.speedMultiplier);
  clock.accumulator += accruedSteps;

  const configuredMaxSteps = Math.max(1, Math.floor(options.maxSteps));
  const hardMaxSteps = Math.max(
    1,
    Math.floor(options.maxCatchUpSteps ?? configuredMaxSteps)
  );
  // A per-frame cap must not turn a lower display refresh rate into a lower
  // simulation rate. Permit enough work for this frame's elapsed time while
  // retaining a separate hard ceiling for stalls and overloaded devices.
  const maxSteps = Math.min(
    hardMaxSteps,
    Math.max(configuredMaxSteps, Math.ceil(clock.accumulator))
  );
  let steps = 0;
  while (clock.accumulator >= 1 && steps < maxSteps) {
    options.runStep();
    clock.accumulator -= 1;
    steps += 1;
  }

  const maximumBacklog = maxSteps * 2;
  const droppedBacklogSteps = Math.max(0, clock.accumulator - maximumBacklog);
  if (droppedBacklogSteps > 0) clock.accumulator = maximumBacklog;

  clock.measurementSteps += steps;
  const measurementElapsedMs = now - clock.measurementStartedAt;
  if (measurementElapsedMs >= 1000) {
    clock.measuredTicksPerSecond = (clock.measurementSteps * 1000) / measurementElapsedMs;
    clock.measurementStartedAt = now;
    clock.measurementSteps = 0;
  }

  return { steps, droppedBacklogSteps };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
