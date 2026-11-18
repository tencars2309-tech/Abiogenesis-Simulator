// Classic world geometry: the single source of truth (WP-10).
//
// The simulation's physics and every renderer draw the classic tank from these
// tables and functions, so visuals and physics can never drift apart. That
// mismatch is why the painted image backgrounds never fit the ecology.
//
// INVARIANT 1 (docs/UPSCALE_PLAN.md): these values define the classic flow the
// owner wants preserved. tests/golden-flow.ts pins them. Do not edit numbers or
// reorder arithmetic here.

import type { EnvironmentVentSpec } from "../variants/deepSeaVentVisuals/environment";

export const CLASSIC_VENTS: EnvironmentVentSpec[] = [
  { x: 0.49, baseY: 0.83, height: 0.28, radius: 0.034, activity: 1.16, direction: -0.08, spread: 0.78, jet: 1.24, openings: 5, lean: -0.018, pulseStrength: 0.68, pulseInterval: 250 },
  { x: 0.58, baseY: 0.85, height: 0.2, radius: 0.029, activity: 0.9, direction: 0.22, spread: 1.02, jet: 0.96, openings: 4, lean: 0.018, pulseStrength: 0.46, pulseInterval: 340 },
  { x: 0.38, baseY: 0.86, height: 0.17, radius: 0.024, activity: 0.72, direction: -0.34, spread: 0.9, jet: 0.82, openings: 3, lean: -0.012, pulseStrength: 0.54, pulseInterval: 420 },
  { x: 0.68, baseY: 0.87, height: 0.13, radius: 0.027, activity: 0.48, direction: -0.12, spread: 1.38, jet: 0.48, openings: 3, lean: 0.008, pulseStrength: 0.34, pulseInterval: 660 },
  { x: 0.76, baseY: 0.86, height: 0.15, radius: 0.021, activity: 0.55, direction: 0.26, spread: 0.74, jet: 0.66, openings: 2, lean: 0.014, pulseStrength: 0.38, pulseInterval: 520 },
  { x: 0.23, baseY: 0.88, height: 0.12, radius: 0.019, activity: 0.46, direction: -0.42, spread: 0.66, jet: 0.58, openings: 2, lean: -0.008, pulseStrength: 0.78, pulseInterval: 620 },
  { x: 0.86, baseY: 0.85, height: 0.18, radius: 0.026, activity: 0.78, direction: 0.38, spread: 0.86, jet: 0.98, openings: 3, lean: 0.026, pulseStrength: 0.58, pulseInterval: 390 },
  { x: 0.31, baseY: 0.85, height: 0.105, radius: 0.024, activity: 0.42, direction: 0.08, spread: 1.35, jet: 0.42, openings: 2, lean: -0.003, pulseStrength: 0.28, pulseInterval: 760 }
];

export const CLASSIC_TERRAIN_FEATURES = [
  { type: "ridge", x: 0.18, y: 0.77, rx: 0.18, ry: 0.06, strength: 0.9, angle: -0.18 },
  { type: "ridge", x: 0.42, y: 0.735, rx: 0.21, ry: 0.052, strength: 0.82, angle: 0.1 },
  { type: "ridge", x: 0.72, y: 0.755, rx: 0.24, ry: 0.058, strength: 0.86, angle: 0.18 },
  { type: "basin", x: 0.5, y: 0.895, rx: 0.2, ry: 0.105, strength: 1.05, angle: 0 },
  { type: "basin", x: 0.19, y: 0.91, rx: 0.12, ry: 0.076, strength: 0.72, angle: 0 },
  { type: "basin", x: 0.79, y: 0.91, rx: 0.15, ry: 0.084, strength: 0.78, angle: 0 },
  { type: "basin", x: 0.62, y: 0.93, rx: 0.105, ry: 0.055, strength: 0.58, angle: 0 },
  { type: "channel", x: 0.36, y: 0.76, rx: 0.05, ry: 0.24, strength: 1.0, angle: -0.36 },
  { type: "channel", x: 0.53, y: 0.745, rx: 0.052, ry: 0.24, strength: 0.92, angle: 0.12 },
  { type: "channel", x: 0.69, y: 0.775, rx: 0.046, ry: 0.19, strength: 0.72, angle: 0.4 },
  { type: "channel", x: 0.84, y: 0.79, rx: 0.038, ry: 0.15, strength: 0.66, angle: -0.28 },
  { type: "boulder", x: 0.12, y: 0.84, rx: 0.08, ry: 0.06, strength: 0.86, angle: -0.12 },
  { type: "boulder", x: 0.34, y: 0.81, rx: 0.065, ry: 0.048, strength: 0.72, angle: 0.22 },
  { type: "boulder", x: 0.57, y: 0.88, rx: 0.1, ry: 0.066, strength: 0.96, angle: 0.12 },
  { type: "boulder", x: 0.88, y: 0.845, rx: 0.085, ry: 0.058, strength: 0.76, angle: 0.08 },
  { type: "overhang", x: 0.28, y: 0.725, rx: 0.16, ry: 0.055, strength: 0.86, angle: -0.2 },
  { type: "overhang", x: 0.7, y: 0.725, rx: 0.18, ry: 0.05, strength: 0.78, angle: 0.16 },
  { type: "overhang", x: 0.52, y: 0.78, rx: 0.13, ry: 0.044, strength: 0.62, angle: 0.02 },
  { type: "alcove", x: 0.21, y: 0.835, rx: 0.11, ry: 0.092, strength: 0.9, angle: -0.08 },
  { type: "alcove", x: 0.76, y: 0.845, rx: 0.125, ry: 0.096, strength: 0.86, angle: 0.1 },
  { type: "alcove", x: 0.58, y: 0.805, rx: 0.095, ry: 0.068, strength: 0.68, angle: 0.16 },
  { type: "eddy", x: 0.31, y: 0.6, rx: 0.14, ry: 0.13, strength: 0.62, angle: 1 },
  { type: "eddy", x: 0.61, y: 0.56, rx: 0.16, ry: 0.14, strength: -0.58, angle: -1 },
  { type: "eddy", x: 0.79, y: 0.68, rx: 0.11, ry: 0.11, strength: -0.48, angle: -0.6 },
  { type: "eddy", x: 0.46, y: 0.78, rx: 0.1, ry: 0.085, strength: 0.38, angle: 0.7 },
  { type: "remnant", x: 0.26, y: 0.76, rx: 0.035, ry: 0.12, strength: 0.62, angle: -0.32 },
  { type: "remnant", x: 0.44, y: 0.78, rx: 0.03, ry: 0.105, strength: 0.5, angle: 0.2 },
  { type: "remnant", x: 0.64, y: 0.795, rx: 0.028, ry: 0.095, strength: 0.42, angle: -0.18 },
  { type: "remnant", x: 0.86, y: 0.78, rx: 0.034, ry: 0.115, strength: 0.54, angle: 0.24 }
] as const;

export const CLASSIC_EDDY_ZONES = [
  { x: 0.25, y: 0.62, radius: 0.16, strength: 0.55, phase: 0.4 },
  { x: 0.42, y: 0.55, radius: 0.15, strength: -0.46, phase: 2.1 },
  { x: 0.62, y: 0.58, radius: 0.18, strength: 0.5, phase: 4.2 },
  { x: 0.78, y: 0.7, radius: 0.12, strength: -0.56, phase: 5.3 },
  { x: 0.5, y: 0.8, radius: 0.13, strength: 0.42, phase: 1.6 },
  { x: 0.34, y: 0.78, radius: 0.11, strength: -0.34, phase: 3.4 },
  { x: 0.86, y: 0.64, radius: 0.1, strength: 0.36, phase: 6.1 }
] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Height of the classic seafloor surface at world x (smaller y = higher). */
export function classicFloorY(x: number, width: number, height: number): number {
  const floorTop = height * 0.69;
  const nx = x / Math.max(1, width);
  const centralBasin = Math.exp(-((nx - 0.51) ** 2) / 0.014) * 46;
  const leftPocket = Math.exp(-((nx - 0.18) ** 2) / 0.005) * 28;
  const rightPocket = Math.exp(-((nx - 0.79) ** 2) / 0.0065) * 34;
  const midPocket = Math.exp(-((nx - 0.63) ** 2) / 0.0038) * 17;
  const leftRidge = -Math.exp(-((nx - 0.3) ** 2) / 0.003) * 36;
  const centerRidge = -Math.exp(-((nx - 0.43) ** 2) / 0.004) * 22;
  const rightRidge = -Math.exp(-((nx - 0.7) ** 2) / 0.0038) * 32;
  const shelf =
    -Math.exp(-((nx - 0.09) ** 2) / 0.01) * 16 -
    Math.exp(-((nx - 0.9) ** 2) / 0.012) * 18 -
    Math.exp(-((nx - 0.55) ** 2) / 0.0022) * 12;
  const roughness = Math.sin(x * 0.014) * 8 + Math.cos(x * 0.031) * 9 + Math.sin(x * 0.0065) * 14 + Math.sin(x * 0.067) * 3;
  return clamp(floorTop + centralBasin + leftPocket + rightPocket + midPocket + leftRidge + centerRidge + rightRidge + shelf + roughness + 2, height * 0.655, height * 0.91);
}

/** Where a classic chimney meets the floor. */
export function ventBaseYFromGeometry(vent: EnvironmentVentSpec, width: number, height: number): number {
  const x = vent.x * width;
  return Math.min(vent.baseY * height, classicFloorY(x, width, height) - 3);
}

/** The chimney's mouth (top opening). */
export function ventMouthYFromGeometry(vent: EnvironmentVentSpec, width: number, height: number): number {
  const baseY = ventBaseYFromGeometry(vent, width, height);
  return baseY - vent.height * height;
}

/** A point on a chimney wall. topToBase 0 = mouth, 1 = base; side < 0 = left wall. */
export function chimneySurfacePoint(
  vent: EnvironmentVentSpec,
  width: number,
  height: number,
  side: number,
  topToBase: number,
  inset = 0.82
): { x: number; y: number } {
  const u = clamp(topToBase, 0, 1);
  const baseX = vent.x * width;
  const baseY = ventBaseYFromGeometry(vent, width, height);
  const topX = baseX + vent.lean * width;
  const topY = baseY - vent.height * height;
  const half = vent.radius * width;
  const centerX = topX + (baseX - topX) * u;
  const y = topY + (baseY - topY) * u;
  const sideWidth = half * (0.42 + u * 0.48 + Math.sin(u * Math.PI) * 0.05) * inset;
  return { x: centerX + Math.sign(side || 1) * sideWidth, y };
}

// ---------------------------------------------------------------------------
// Derived shapes for renderers and habitat systems (new; not used by flow).

export type Point = { x: number; y: number };

/** Closed outline of a chimney: left wall top→base, then right wall base→top. */
export function chimneyOutline(vent: EnvironmentVentSpec, width: number, height: number, samples = 14, inset = 1): Point[] {
  const left: Point[] = [];
  const right: Point[] = [];
  for (let index = 0; index <= samples; index += 1) {
    const u = index / samples;
    left.push(chimneySurfacePoint(vent, width, height, -1, u, inset));
    right.push(chimneySurfacePoint(vent, width, height, 1, u, inset));
  }
  return [...left, ...right.reverse()];
}

/** The floor surface sampled every `step` world pixels from x = 0 to width. */
export function floorPolyline(width: number, height: number, step = 8): Point[] {
  const points: Point[] = [];
  for (let x = 0; x <= width; x += step) points.push({ x, y: classicFloorY(x, width, height) });
  if (points[points.length - 1].x < width) points.push({ x: width, y: classicFloorY(width, width, height) });
  return points;
}

export type PoreSite = {
  id: number;
  ventIndex: number;
  /** World position just inside the chimney wall. */
  x: number;
  y: number;
  /** Outward wall normal (unit). */
  nx: number;
  ny: number;
  /** Pore opening radius in world pixels. */
  radius: number;
  /** 0 = mouth, 1 = base. */
  depth: number;
};

/**
 * Deterministic micropore sites along every chimney wall. Real vent chimneys are
 * porous mineral sponges; pores are refuges from flow and from larger predators.
 * Uses its own tiny PRNG so it never touches the simulation random stream.
 */
export function generatePoreSites(
  vents: readonly EnvironmentVentSpec[],
  width: number,
  height: number,
  seed: number,
  poresPerChimneyHeight = 0.12
): PoreSite[] {
  let state = (seed ^ 0x9e3779b9) >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000;
  };
  const sites: PoreSite[] = [];
  vents.forEach((vent, ventIndex) => {
    const chimneyHeight = vent.height * height;
    const count = Math.max(2, Math.round(chimneyHeight * poresPerChimneyHeight));
    for (let index = 0; index < count; index += 1) {
      const depth = 0.12 + next() * 0.8;
      const side = next() < 0.5 ? -1 : 1;
      const wall = chimneySurfacePoint(vent, width, height, side, depth, 0.9);
      const above = chimneySurfacePoint(vent, width, height, side, Math.max(0, depth - 0.02), 0.9);
      const tx = wall.x - above.x;
      const ty = wall.y - above.y;
      const length = Math.max(1e-6, Math.hypot(tx, ty));
      // Outward normal: rotate the downward tangent toward the wall's side.
      let nx = -ty / length;
      let ny = tx / length;
      if (Math.sign(nx || side) !== side) {
        nx = -nx;
        ny = -ny;
      }
      sites.push({
        id: sites.length,
        ventIndex,
        x: wall.x,
        y: wall.y,
        nx,
        ny,
        radius: Math.max(2, vent.radius * width * (0.12 + next() * 0.14)),
        depth
      });
    }
  });
  return sites;
}
