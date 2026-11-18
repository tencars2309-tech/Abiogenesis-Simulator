// Simulation random source.
//
// Sim code must call `random()` instead of `Math.random()`. While the simulation
// is stepping, `withRandomSource` points `random()` at the sim's seeded PRNG, so
// the same seed always produces the same world. Outside a scope it falls back to
// Math.random (used only by non-deterministic callers such as UI seeding).
//
// This replaces the old approach of temporarily overwriting the global
// Math.random, which leaked the seeded stream into any unrelated code that ran
// during a step and allocated an object per random number.

export type RandomSource = () => number;

let activeSource: RandomSource = Math.random;

export function random(): number {
  return activeSource();
}

export function withRandomSource<T>(source: RandomSource, operation: () => T): T {
  const previous = activeSource;
  activeSource = source;
  try {
    return operation();
  } finally {
    activeSource = previous;
  }
}

/**
 * One mulberry32 step. Returns the new 32-bit state; read the matching value
 * with `mulberry32Value(state)`. Split in two so hot callers avoid allocating.
 */
export function mulberry32Next(state: number): number {
  return (state + 0x6d2b79f5) >>> 0;
}

export function mulberry32Value(state: number): number {
  let value = state;
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return ((value ^ (value >>> 14)) >>> 0) / 0x100000000;
}
