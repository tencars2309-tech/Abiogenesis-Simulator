// Environmental forcing over deep time (WP-32).
//
// Slow, external change keeps evolution from settling into one stable answer:
//   - day/night: surface light follows a sim-time cycle, the real clock, or is constant;
//   - vent drift: each vent's long-term activity wanders (mean-reverting random walk),
//     so vents weaken, go nearly dormant and revive. Positions never move (invariant 1);
//   - marine snow: organic detritus falls from the surface in seasonal pulses;
//   - volcanic recovery: ocean swell relaxes back to its pre-event value afterwards;
//   - epochs: ambient temperature drifts very slowly.
// All randomness comes from the forcing's own seeded stream, never the sim's.
// The golden flow test runs with forcing disabled.

import type { AbiogenesisSettings, ForcingState } from "../state";

export const DAY_NIGHT_MODES = ["sim", "clock", "off"] as const;
export type DayNightMode = (typeof DAY_NIGHT_MODES)[number];

export function createForcingState(seed: number, ventCount: number): ForcingState {
  return {
    rng: (seed ^ 0x51f15e) >>> 0 || 1,
    ventDrift: new Array<number>(ventCount).fill(1),
    snowAccumulator: 0
  };
}

function next(state: ForcingState): number {
  state.rng = (state.rng + 0x6d2b79f5) >>> 0;
  let value = state.rng;
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return ((value ^ (value >>> 14)) >>> 0) / 0x100000000;
}

function gaussian(state: ForcingState): number {
  const u = Math.max(1e-12, next(state));
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next(state));
}

/** Surface light multiplier for the current moment. */
export function dayFactorFor(mode: DayNightMode, ticks: number, dayLengthTicks: number, now: Date | null): number {
  if (mode === "off") return 1;
  let phase: number;
  if (mode === "clock" && now) {
    phase = (now.getHours() + now.getMinutes() / 60) / 24;
  } else {
    // Worlds begin at noon.
    phase = ((ticks / Math.max(1, dayLengthTicks) + 0.5) % 1 + 1) % 1;
  }
  // 0 at midnight, 1 at noon, smooth; nights keep a little light (moonlight / never fully dark visuals).
  const sun = Math.max(0, Math.sin((phase - 0.25) * 2 * Math.PI));
  return 0.12 + 0.88 * Math.sqrt(sun);
}

export type MarineSnowSpawn = { x: number; y: number; energy: number };

/**
 * Advance forcing by dt ticks. Mutates `state` and returns marine-snow particles to
 * spawn this step (positions only; the sim creates the particles).
 */
export function stepForcing(
  state: ForcingState,
  settings: AbiogenesisSettings,
  ticks: number,
  dt: number,
  ventCount: number
): MarineSnowSpawn[] {
  while (state.ventDrift.length < ventCount) state.ventDrift.push(1);
  if (state.ventDrift.length > ventCount) state.ventDrift.length = ventCount;

  // Mean-reverting drift: time constant ~ 1 / theta ticks, stationary spread ~ ventDriftStrength.
  const theta = 1 / 50_000;
  const sigma = settings.ventDriftStrength * Math.sqrt(2 * theta);
  for (let index = 0; index < state.ventDrift.length; index += 1) {
    const drift = state.ventDrift[index];
    const nextDrift = drift + (1 - drift) * theta * dt + sigma * Math.sqrt(dt) * gaussian(state);
    state.ventDrift[index] = Math.max(0.15, Math.min(1.8, nextDrift));
  }

  const spawns: MarineSnowSpawn[] = [];
  if (settings.marineSnowRate > 0) {
    // Seasons: a slow pulse (~4 real hours at 60 ticks/s) between quiet and blooming.
    const season = 0.5 + 0.5 * Math.sin((ticks / 864_000) * 2 * Math.PI);
    state.snowAccumulator += settings.marineSnowRate * (0.25 + 1.5 * season * season) * dt;
    while (state.snowAccumulator >= 1) {
      state.snowAccumulator -= 1;
      spawns.push({
        x: next(state) * settings.worldWidth,
        y: -4 - next(state) * 20,
        energy: 0.35 + next(state) * 0.3
      });
    }
  }
  return spawns;
}

/** Slow epoch drift of ambient temperature (~17 real hours per cycle at 60 ticks/s). */
export function ambientTemperatureFor(ticks: number): number {
  return 0.1 + 0.025 * Math.sin((ticks / 3_600_000) * 2 * Math.PI);
}
