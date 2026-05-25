import type { BottomSeepKind, EnvironmentVariantId, FoodEmitterKind, HabitatZone } from "../../abiogenesis/state";

export type EnvironmentVentSpec = {
  x: number;
  baseY: number;
  height: number;
  radius: number;
  activity: number;
  direction: number;
  spread: number;
  jet: number;
  openings: number;
  lean: number;
  pulseStrength: number;
  pulseInterval: number;
  role?: "main" | "mini";
};

export type EnvironmentFoodEmitterSpec = {
  id: string;
  kind: FoodEmitterKind;
  x: number;
  y?: number;
  parentVentIndex?: number;
  output: number;
  flowStrength: number;
  direction: number;
  spread: number;
  denseFraction: number;
  activity: number;
  pulseCoupling: number;
};

export type EnvironmentBottomSeepSpec = {
  id: string;
  kind: BottomSeepKind;
  x: number;
  x2?: number;
  y?: number;
  y2?: number;
  output: number;
  spread: number;
  flowStrength: number;
  denseFraction: number;
  floatyFraction: number;
  hazeFraction: number;
  activity: number;
  pulsePhase: number;
};

export type EnergyFissureSpec = {
  id: string;
  points: Array<{ x: number; y: number }>;
  width: number;
  glow: number;
  nodes: number[];
  phase: number;
};

export type EnvironmentVariantDefinition = {
  id: EnvironmentVariantId;
  label: string;
  vents: EnvironmentVentSpec[];
  emitterSpecs: EnvironmentFoodEmitterSpec[];
  bottomSeepSpecs: EnvironmentBottomSeepSpec[];
  habitatZones: HabitatZone[];
  energyFissures: EnergyFissureSpec[];
  hazeOpacity: number;
};

const up = -Math.PI / 2;

export const DEEP_SEA_VENT_VISUALS: EnvironmentVariantDefinition = {
  id: "deepSeaVentVisuals",
  label: "Deep Sea Vent Visuals",
  hazeOpacity: 0.22,
  vents: [
    { x: 0.13, baseY: 0.86, height: 0.24, radius: 0.026, activity: 0.72, direction: -0.28, spread: 1.05, jet: 0.88, openings: 3, lean: -0.018, pulseStrength: 0.52, pulseInterval: 440, role: "main" },
    { x: 0.22, baseY: 0.84, height: 0.19, radius: 0.029, activity: 0.86, direction: -0.18, spread: 0.98, jet: 1.0, openings: 4, lean: -0.008, pulseStrength: 0.56, pulseInterval: 390, role: "main" },
    { x: 0.31, baseY: 0.82, height: 0.28, radius: 0.032, activity: 1.02, direction: -0.08, spread: 0.92, jet: 1.14, openings: 4, lean: 0.012, pulseStrength: 0.62, pulseInterval: 330, role: "main" },
    { x: 0.43, baseY: 0.83, height: 0.38, radius: 0.039, activity: 1.24, direction: 0.03, spread: 0.86, jet: 1.34, openings: 5, lean: -0.004, pulseStrength: 0.72, pulseInterval: 260, role: "main" },
    { x: 0.56, baseY: 0.84, height: 0.22, radius: 0.03, activity: 0.92, direction: 0.1, spread: 0.96, jet: 0.98, openings: 4, lean: 0.018, pulseStrength: 0.5, pulseInterval: 370, role: "main" },
    { x: 0.66, baseY: 0.835, height: 0.2, radius: 0.028, activity: 0.78, direction: 0.22, spread: 1.0, jet: 0.9, openings: 3, lean: -0.014, pulseStrength: 0.48, pulseInterval: 470, role: "main" },
    { x: 0.75, baseY: 0.83, height: 0.21, radius: 0.03, activity: 0.88, direction: 0.16, spread: 0.94, jet: 1.02, openings: 3, lean: 0.012, pulseStrength: 0.54, pulseInterval: 430, role: "main" },
    { x: 0.88, baseY: 0.835, height: 0.25, radius: 0.03, activity: 0.95, direction: 0.3, spread: 0.98, jet: 1.08, openings: 4, lean: 0.026, pulseStrength: 0.6, pulseInterval: 350, role: "main" }
  ],
  emitterSpecs: [
    { id: "deep_mini_left_gap", kind: "microStack", x: 0.16, y: 0.85, output: 0.18, flowStrength: 0.24, direction: up - 0.12, spread: 18, denseFraction: 0.34, activity: 0.58, pulseCoupling: 0.5 },
    { id: "deep_mini_low_left", kind: "microStack", x: 0.25, y: 0.82, output: 0.14, flowStrength: 0.2, direction: up + 0.08, spread: 16, denseFraction: 0.38, activity: 0.5, pulseCoupling: 0.42 },
    { id: "deep_mini_central_left", kind: "microStack", x: 0.36, y: 0.84, output: 0.26, flowStrength: 0.3, direction: up - 0.02, spread: 22, denseFraction: 0.34, activity: 0.7, pulseCoupling: 0.62 },
    { id: "deep_mini_central_floor", kind: "microStack", x: 0.49, y: 0.86, output: 0.16, flowStrength: 0.22, direction: up + 0.14, spread: 18, denseFraction: 0.42, activity: 0.54, pulseCoupling: 0.45 },
    { id: "deep_mini_bridge", kind: "microStack", x: 0.61, y: 0.84, output: 0.22, flowStrength: 0.28, direction: up - 0.06, spread: 20, denseFraction: 0.36, activity: 0.64, pulseCoupling: 0.56 },
    { id: "deep_mini_right_low", kind: "microStack", x: 0.71, y: 0.86, output: 0.15, flowStrength: 0.2, direction: up + 0.1, spread: 16, denseFraction: 0.42, activity: 0.52, pulseCoupling: 0.44 },
    { id: "deep_mini_right_gap", kind: "microStack", x: 0.81, y: 0.83, output: 0.2, flowStrength: 0.26, direction: up - 0.18, spread: 18, denseFraction: 0.36, activity: 0.6, pulseCoupling: 0.52 },
    { id: "deep_mini_far_right", kind: "microStack", x: 0.95, y: 0.86, output: 0.11, flowStrength: 0.16, direction: up + 0.04, spread: 14, denseFraction: 0.44, activity: 0.46, pulseCoupling: 0.36 },
    { id: "deep_left_fissure_hotspot", kind: "diffuseSeep", x: 0.2, y: 0.88, output: 0.08, flowStrength: 0.04, direction: up - 0.2, spread: 46, denseFraction: 0.66, activity: 0.56, pulseCoupling: 0.18 },
    { id: "deep_central_fissure_hotspot", kind: "diffuseSeep", x: 0.45, y: 0.89, output: 0.1, flowStrength: 0.05, direction: up + 0.02, spread: 54, denseFraction: 0.68, activity: 0.64, pulseCoupling: 0.22 },
    { id: "deep_right_fissure_hotspot", kind: "diffuseSeep", x: 0.78, y: 0.88, output: 0.08, flowStrength: 0.04, direction: up + 0.18, spread: 48, denseFraction: 0.64, activity: 0.56, pulseCoupling: 0.18 }
  ],
  bottomSeepSpecs: [
    { id: "deep_left_sinuous_fissure", kind: "crackSeep", x: 0.12, x2: 0.2, y: 0.88, y2: 0.875, output: 0.08, spread: 26, flowStrength: 0.035, denseFraction: 0.68, floatyFraction: 0.1, hazeFraction: 0.22, activity: 0.56, pulsePhase: 0.5 },
    { id: "deep_central_sinuous_fissure", kind: "crackSeep", x: 0.38, x2: 0.5, y: 0.885, y2: 0.875, output: 0.11, spread: 30, flowStrength: 0.045, denseFraction: 0.7, floatyFraction: 0.08, hazeFraction: 0.22, activity: 0.64, pulsePhase: 2.2 },
    { id: "deep_right_sinuous_fissure", kind: "crackSeep", x: 0.72, x2: 0.84, y: 0.875, y2: 0.86, output: 0.09, spread: 28, flowStrength: 0.04, denseFraction: 0.66, floatyFraction: 0.1, hazeFraction: 0.24, activity: 0.58, pulsePhase: 4.1 },
    { id: "deep_left_low_band", kind: "diffuseSeepBand", x: 0.11, x2: 0.27, y: 0.91, y2: 0.88, output: 0.05, spread: 90, flowStrength: 0.018, denseFraction: 0.18, floatyFraction: 0.08, hazeFraction: 0.74, activity: 0.5, pulsePhase: 1.3 },
    { id: "deep_mid_low_band", kind: "diffuseSeepBand", x: 0.43, x2: 0.57, y: 0.9, y2: 0.9, output: 0.06, spread: 96, flowStrength: 0.022, denseFraction: 0.2, floatyFraction: 0.08, hazeFraction: 0.72, activity: 0.56, pulsePhase: 3.4 },
    { id: "deep_right_low_band", kind: "diffuseSeepBand", x: 0.73, x2: 0.92, y: 0.88, y2: 0.86, output: 0.052, spread: 88, flowStrength: 0.02, denseFraction: 0.2, floatyFraction: 0.08, hazeFraction: 0.72, activity: 0.52, pulsePhase: 5.2 },
    { id: "deep_micro_seep_1", kind: "microSeep", x: 0.34, y: 0.84, output: 0.06, spread: 12, flowStrength: 0.04, denseFraction: 0.36, floatyFraction: 0.3, hazeFraction: 0.34, activity: 0.54, pulsePhase: 0.9 },
    { id: "deep_micro_seep_2", kind: "microSeep", x: 0.53, y: 0.87, output: 0.07, spread: 14, flowStrength: 0.045, denseFraction: 0.38, floatyFraction: 0.28, hazeFraction: 0.34, activity: 0.58, pulsePhase: 2.8 },
    { id: "deep_micro_seep_3", kind: "microSeep", x: 0.68, y: 0.86, output: 0.055, spread: 12, flowStrength: 0.038, denseFraction: 0.36, floatyFraction: 0.28, hazeFraction: 0.36, activity: 0.52, pulsePhase: 4.6 }
  ],
  habitatZones: [
    { id: "deep_left_vent_core", kind: "ventCore", x: 0.22, y: 0.62, radius: 0.15, flowMultiplier: 1.05, foodRetention: 0.02, depositBias: 0.86, turbulence: 0.18 },
    { id: "deep_central_vent_core", kind: "ventCore", x: 0.43, y: 0.56, radius: 0.18, flowMultiplier: 1.08, foodRetention: -0.02, depositBias: 0.78, turbulence: 0.22 },
    { id: "deep_right_vent_core", kind: "ventCore", x: 0.76, y: 0.58, radius: 0.18, flowMultiplier: 1.04, foodRetention: 0.02, depositBias: 0.84, turbulence: 0.18 },
    { id: "deep_left_basin", kind: "basin", x: 0.18, y: 0.91, radius: 0.17, flowMultiplier: 0.66, foodRetention: 0.32, depositBias: 1.72 },
    { id: "deep_mid_basin", kind: "basin", x: 0.51, y: 0.9, radius: 0.2, flowMultiplier: 0.7, foodRetention: 0.28, depositBias: 1.55 },
    { id: "deep_right_basin", kind: "basin", x: 0.82, y: 0.89, radius: 0.18, flowMultiplier: 0.72, foodRetention: 0.26, depositBias: 1.48 },
    { id: "deep_luminous_channel_left", kind: "channel", x: 0.28, y: 0.86, radius: 0.16, flowMultiplier: 1.08, foodRetention: -0.12, depositBias: 0.68, channelDirection: 0.15, channelStrength: 0.035 },
    { id: "deep_luminous_channel_right", kind: "channel", x: 0.7, y: 0.86, radius: 0.18, flowMultiplier: 1.1, foodRetention: -0.14, depositBias: 0.64, channelDirection: -0.08, channelStrength: 0.04 },
    { id: "deep_open_water", kind: "openWater", x: 0.52, y: 0.32, radius: 0.42, flowMultiplier: 1.04, foodRetention: -0.08, depositBias: 0.82 },
    { id: "deep_mid_eddy", kind: "eddy", x: 0.56, y: 0.66, radius: 0.18, flowMultiplier: 0.94, foodRetention: 0.22, depositBias: 1.12, swirlStrength: 0.024 }
  ],
  energyFissures: [
    { id: "deep-left-basin-seam", points: [{ x: 0.105, y: 0.885 }, { x: 0.145, y: 0.872 }, { x: 0.205, y: 0.884 }], width: 0.5, glow: 0.42, nodes: [0.58], phase: 0.6 },
    { id: "deep-left-vent-foot-seam", points: [{ x: 0.265, y: 0.842 }, { x: 0.315, y: 0.852 }, { x: 0.355, y: 0.836 }], width: 0.46, glow: 0.36, nodes: [0.4, 0.82], phase: 1.7 },
    { id: "deep-central-basin-seam", points: [{ x: 0.385, y: 0.895 }, { x: 0.45, y: 0.878 }, { x: 0.515, y: 0.887 }], width: 0.56, glow: 0.46, nodes: [0.5], phase: 2.8 },
    { id: "deep-central-low-seam", points: [{ x: 0.53, y: 0.914 }, { x: 0.59, y: 0.897 }, { x: 0.65, y: 0.91 }], width: 0.4, glow: 0.34, nodes: [0.45], phase: 3.6 },
    { id: "deep-right-basin-seam", points: [{ x: 0.715, y: 0.878 }, { x: 0.77, y: 0.862 }, { x: 0.84, y: 0.874 }], width: 0.52, glow: 0.42, nodes: [0.62], phase: 4.4 },
    { id: "deep-far-right-seam", points: [{ x: 0.87, y: 0.845 }, { x: 0.92, y: 0.832 }, { x: 0.96, y: 0.842 }], width: 0.38, glow: 0.3, nodes: [0.55], phase: 5.2 }
  ]
};
