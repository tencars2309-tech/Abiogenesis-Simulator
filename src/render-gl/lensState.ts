// Magnifier state shared by the page (corner button, pointer) and the renderer.
//
// The page sets LENS_STATE (on/off and where the pointer put the lens, in CSS px);
// the renderer reads it every frame. Nothing here touches the sim.
import { LENS } from "./tokens";

export const LENS_STATE = {
  enabled: false,
  /** Lens centre in CSS px from the top-left of the canvas. NaN = not placed yet (a default spot is used). */
  x: Number.NaN,
  y: Number.NaN
};

export type LensGeometry = {
  /** Lens centre and radius in CSS px (centre clamped so the whole lens stays on screen). */
  cssX: number;
  cssY: number;
  cssRadius: number;
  /** The world point under the centre, and the radius of world seen through the lens. */
  worldX: number;
  worldY: number;
  worldRadius: number;
  zoom: number;
  /** Centre (from the top-left) and radius in drawing-buffer px. */
  deviceX: number;
  deviceY: number;
  deviceRadius: number;
};

/** Where the lens is this frame, or null when it is off or the canvas is too small for it. */
export function lensGeometry(cssWidth: number, cssHeight: number, dpr: number, worldWidth: number, worldHeight: number): LensGeometry | null {
  if (!LENS_STATE.enabled) return null;
  const cssRadius = Math.min(LENS.radius, cssWidth * 0.2, cssHeight * 0.24);
  if (!(cssRadius > 8)) return null;
  const margin = cssRadius * LENS.rimOuter + 6;
  // The original's default spot, a little right of centre.
  const rawX = Number.isFinite(LENS_STATE.x) ? LENS_STATE.x : cssWidth * 0.58;
  const rawY = Number.isFinite(LENS_STATE.y) ? LENS_STATE.y : cssHeight * 0.46;
  const cssX = clamp(rawX, margin, cssWidth - margin);
  const cssY = clamp(rawY, margin, cssHeight - margin);
  const zoom = clamp(LENS.zoom, 1, 32);
  const worldPerCssX = worldWidth / Math.max(1, cssWidth);
  const worldPerCssY = worldHeight / Math.max(1, cssHeight);
  return {
    cssX,
    cssY,
    cssRadius,
    worldX: cssX * worldPerCssX,
    worldY: cssY * worldPerCssY,
    worldRadius: (cssRadius * Math.max(worldPerCssX, worldPerCssY)) / zoom,
    zoom,
    deviceX: cssX * dpr,
    deviceY: cssY * dpr,
    deviceRadius: cssRadius * dpr
  };
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return (min + max) / 2;
  return value < min ? min : value > max ? max : value;
}
