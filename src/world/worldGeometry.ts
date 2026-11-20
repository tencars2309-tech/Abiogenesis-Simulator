// Geometry by environment variant.
//
// The sim and the renderer ask here instead of importing one world's tables, so
// both draw and simulate the same world. "classic" delegates to classicGeometry
// unchanged (the golden flow test pins it); "terrarium" has solid terrain.

import type { EnvironmentVentSpec } from "../variants/deepSeaVentVisuals/environment";
import {
  CLASSIC_VENTS,
  chimneySurfacePoint,
  classicFloorY,
  generatePoreSites,
  ventBaseYFromGeometry,
  ventMouthYFromGeometry,
  type PoreSite
} from "./classicGeometry";
import {
  TERRARIUM_VARIANT,
  TERRARIUM_VENTS,
  generateTerrariumPoreSites,
  terrariumChimneySurfacePoint,
  terrariumFloorY,
  terrariumTerrain,
  terrariumVentBaseY,
  terrariumVentChemistry,
  terrariumVentMouthY,
  type Terrain,
  type VentChemistry
} from "./terrariumGeometry";

export { TERRARIUM_VARIANT } from "./terrariumGeometry";
export type { Terrain, TerrainProbe, VentChemistry } from "./terrariumGeometry";

export function isTerrarium(variant: string | undefined): boolean {
  return variant === TERRARIUM_VARIANT;
}

/** Chimney specs for worlds built from geometry tables (classic for anything else). */
export function geometryVentSpecs(variant: string | undefined): readonly EnvironmentVentSpec[] {
  return isTerrarium(variant) ? TERRARIUM_VENTS : CLASSIC_VENTS;
}

export function geometryFloorY(variant: string | undefined, x: number, width: number, height: number): number {
  return isTerrarium(variant) ? terrariumFloorY(x, width, height) : classicFloorY(x, width, height);
}

export function geometryVentBaseY(variant: string | undefined, vent: EnvironmentVentSpec, width: number, height: number): number {
  return isTerrarium(variant) ? terrariumVentBaseY(vent, width, height) : ventBaseYFromGeometry(vent, width, height);
}

export function geometryVentMouthY(variant: string | undefined, vent: EnvironmentVentSpec, width: number, height: number): number {
  return isTerrarium(variant) ? terrariumVentMouthY(vent, width, height) : ventMouthYFromGeometry(vent, width, height);
}

export function geometryChimneyPoint(
  variant: string | undefined,
  vent: EnvironmentVentSpec,
  width: number,
  height: number,
  side: number,
  topToBase: number,
  inset?: number
): { x: number; y: number } {
  return isTerrarium(variant)
    ? terrariumChimneySurfacePoint(vent, width, height, side, topToBase, inset)
    : chimneySurfacePoint(vent, width, height, side, topToBase, inset);
}

export function geometryPoreSites(variant: string | undefined, width: number, height: number, seed: number): PoreSite[] {
  return isTerrarium(variant) ? generateTerrariumPoreSites(width, height, seed) : generatePoreSites(CLASSIC_VENTS, width, height, seed);
}

/** Solid terrain for the variant, or null where the world has only a floor height. */
export function geometryTerrain(variant: string | undefined, width: number, height: number): Terrain | null {
  return isTerrarium(variant) ? terrariumTerrain(width, height) : null;
}

const CLASSIC_CHEMISTRY: VentChemistry = { kind: "smoker", heat: 1, reductant: 1, glow: 0 };

/** What a vent releases, by spec index (classic vents are all alike). */
export function geometryVentChemistry(variant: string | undefined, index: number): VentChemistry {
  return isTerrarium(variant) ? terrariumVentChemistry(index) : CLASSIC_CHEMISTRY;
}
