import type { Genome } from "./types";

export function clamp(value: number, min = 0, max = 1): number {
  return Math.max(min, Math.min(max, value));
}

export function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export function chance(probability: number): boolean {
  return Math.random() < probability;
}

export function mix(a: number, b: number, amount: number): number {
  return a + (b - a) * amount;
}

export function makeGenome(overrides: Partial<Genome> = {}): Genome {
  return {
    photosynthesis: 0.48,
    nutrientUptake: 0.62,
    movementSpeed: 0.38,
    chemotaxis: 0.56,
    toxinResistance: 0.34,
    heatTolerance: 0.48,
    coldTolerance: 0.48,
    reproductionSpeed: 0.45,
    reproductionThreshold: 0.54,
    mutationRate: 0.18,
    dormancy: 0.32,
    cooperation: 0.28,
    ...overrides
  };
}

export function randomGenome(): Genome {
  return {
    photosynthesis: rand(0.12, 0.92),
    nutrientUptake: rand(0.12, 0.92),
    movementSpeed: rand(0.08, 0.86),
    chemotaxis: rand(0.05, 0.9),
    toxinResistance: rand(0.05, 0.88),
    heatTolerance: rand(0.08, 0.9),
    coldTolerance: rand(0.08, 0.9),
    reproductionSpeed: rand(0.12, 0.86),
    reproductionThreshold: rand(0.24, 0.86),
    mutationRate: rand(0.04, 0.45),
    dormancy: rand(0.05, 0.78),
    cooperation: rand(0.02, 0.8)
  };
}

export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const chroma = (1 - Math.abs(2 * l - 1)) * s;
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - chroma / 2;
  const [r, g, b] =
    hue < 60 ? [chroma, x, 0] :
    hue < 120 ? [x, chroma, 0] :
    hue < 180 ? [0, chroma, x] :
    hue < 240 ? [0, x, chroma] :
    hue < 300 ? [x, 0, chroma] : [chroma, 0, x];

  return `#${[r, g, b].map((channel) => Math.round((channel + m) * 255).toString(16).padStart(2, "0")).join("")}`;
}

export function shiftColor(color: string, amount: number): string {
  const n = Number.parseInt(color.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const drift = Math.round(amount * 42);
  return `#${[r + drift, g - drift * 0.45, b + drift * 0.65]
    .map((channel) => clamp(Math.round(channel), 0, 255).toString(16).padStart(2, "0"))
    .join("")}`;
}
