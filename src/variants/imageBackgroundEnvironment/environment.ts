import type { HabitatZone } from "../../abiogenesis/state";
import type {
  EnvironmentBottomSeepSpec,
  EnvironmentFoodEmitterSpec,
  EnvironmentVariantDefinition,
  EnvironmentVentSpec
} from "../deepSeaVentVisuals/environment";

const up = -Math.PI / 2;

export type ImageEnvironmentAnchorKind =
  | "mainVent"
  | "miniVent"
  | "ventPore"
  | "fissureHotspot"
  | "fissureLine"
  | "diffuseSeep"
  | "subfloorStream";

export type ImageEnvironmentAnchor = {
  id: string;
  kind: ImageEnvironmentAnchorKind;
  x: number;
  y: number;
  output?: number;
  direction?: number;
  strength?: number;
  radius?: number;
  points?: Array<{ x: number; y: number }>;
};

export type ImageBackgroundEnvironmentDefinition = EnvironmentVariantDefinition & {
  backgroundImagePath: string;
  backgroundImageAspectRatio: number;
  backgroundImageFitMode?: "contain" | "cover";
  backgroundImageVerticalAlign?: "top" | "center" | "bottom";
  terrainProfile: Array<{ x: number; y: number }>;
  anchors: ImageEnvironmentAnchor[];
};

const imageVents: EnvironmentVentSpec[] = [
  { x: 0.181, baseY: 0.798, height: 0.185, radius: 0.022, activity: 0.78, direction: -0.2, spread: 1.02, jet: 0.92, openings: 3, lean: -0.012, pulseStrength: 0.5, pulseInterval: 430, role: "main" },
  { x: 0.331, baseY: 0.758, height: 0.26, radius: 0.029, activity: 1.04, direction: -0.06, spread: 0.92, jet: 1.18, openings: 4, lean: -0.004, pulseStrength: 0.64, pulseInterval: 320, role: "main" },
  { x: 0.407, baseY: 0.8, height: 0.207, radius: 0.024, activity: 0.82, direction: 0.04, spread: 0.96, jet: 0.96, openings: 3, lean: 0.006, pulseStrength: 0.52, pulseInterval: 410, role: "main" },
  { x: 0.599, baseY: 0.79, height: 0.266, radius: 0.037, activity: 1.24, direction: 0.02, spread: 0.88, jet: 1.34, openings: 5, lean: -0.004, pulseStrength: 0.74, pulseInterval: 260, role: "main" },
  { x: 0.747, baseY: 0.782, height: 0.278, radius: 0.033, activity: 1.14, direction: 0.18, spread: 0.9, jet: 1.22, openings: 4, lean: 0.012, pulseStrength: 0.68, pulseInterval: 300, role: "main" },
  { x: 0.92, baseY: 0.81, height: 0.147, radius: 0.022, activity: 0.72, direction: 0.24, spread: 1.02, jet: 0.88, openings: 3, lean: 0.014, pulseStrength: 0.48, pulseInterval: 470, role: "main" }
];

const imageEmitters: EnvironmentFoodEmitterSpec[] = [
  { id: "image_mini_far_left", kind: "microStack", x: 0.125, y: 0.629, output: 0.08, flowStrength: 0.12, direction: up - 0.08, spread: 11, denseFraction: 0.38, activity: 0.4, pulseCoupling: 0.24 },
  { id: "image_mini_left_ridge", kind: "microStack", x: 0.25, y: 0.738, output: 0.09, flowStrength: 0.14, direction: up + 0.06, spread: 12, denseFraction: 0.4, activity: 0.42, pulseCoupling: 0.28 },
  { id: "image_mini_center_low", kind: "microStack", x: 0.475, y: 0.746, output: 0.1, flowStrength: 0.15, direction: up - 0.05, spread: 12, denseFraction: 0.4, activity: 0.44, pulseCoupling: 0.3 },
  { id: "image_mini_center_right", kind: "microStack", x: 0.649, y: 0.732, output: 0.12, flowStrength: 0.17, direction: up + 0.02, spread: 13, denseFraction: 0.38, activity: 0.48, pulseCoupling: 0.34 },
  { id: "image_mini_right_mid", kind: "microStack", x: 0.826, y: 0.743, output: 0.09, flowStrength: 0.14, direction: up + 0.08, spread: 12, denseFraction: 0.4, activity: 0.42, pulseCoupling: 0.28 },
  { id: "image_mini_far_right", kind: "microStack", x: 0.959, y: 0.757, output: 0.08, flowStrength: 0.12, direction: up, spread: 11, denseFraction: 0.4, activity: 0.38, pulseCoupling: 0.24 },
  { id: "image_fissure_hotspot_left", kind: "diffuseSeep", x: 0.25, y: 0.823, output: 0.034, flowStrength: 0.017, direction: up - 0.2, spread: 30, denseFraction: 0.72, activity: 0.36, pulseCoupling: 0.1 },
  { id: "image_fissure_hotspot_center", kind: "diffuseSeep", x: 0.519, y: 0.844, output: 0.044, flowStrength: 0.021, direction: up, spread: 38, denseFraction: 0.74, activity: 0.42, pulseCoupling: 0.12 },
  { id: "image_fissure_hotspot_lower", kind: "diffuseSeep", x: 0.684, y: 0.904, output: 0.038, flowStrength: 0.018, direction: up + 0.1, spread: 34, denseFraction: 0.74, activity: 0.38, pulseCoupling: 0.1 },
  { id: "image_fissure_hotspot_right", kind: "diffuseSeep", x: 0.831, y: 0.871, output: 0.034, flowStrength: 0.017, direction: up + 0.18, spread: 30, denseFraction: 0.72, activity: 0.36, pulseCoupling: 0.1 }
];

const imageBottomSeeps: EnvironmentBottomSeepSpec[] = [
  { id: "image_left_fissure_line", kind: "crackSeep", x: 0.05, x2: 0.37, y: 0.858, y2: 0.86, output: 0.052, spread: 24, flowStrength: 0.021, denseFraction: 0.74, floatyFraction: 0.06, hazeFraction: 0.2, activity: 0.4, pulsePhase: 0.7 },
  { id: "image_center_fissure_line", kind: "crackSeep", x: 0.25, x2: 0.644, y: 0.823, y2: 0.854, output: 0.062, spread: 26, flowStrength: 0.024, denseFraction: 0.75, floatyFraction: 0.06, hazeFraction: 0.19, activity: 0.46, pulsePhase: 2.6 },
  { id: "image_lower_fissure_line", kind: "crackSeep", x: 0.357, x2: 0.739, y: 0.864, y2: 0.926, output: 0.056, spread: 25, flowStrength: 0.022, denseFraction: 0.76, floatyFraction: 0.05, hazeFraction: 0.19, activity: 0.42, pulsePhase: 3.6 },
  { id: "image_right_fissure_line", kind: "crackSeep", x: 0.631, x2: 0.882, y: 0.804, y2: 0.943, output: 0.052, spread: 24, flowStrength: 0.021, denseFraction: 0.74, floatyFraction: 0.06, hazeFraction: 0.2, activity: 0.4, pulsePhase: 4.5 },
  { id: "image_left_diffuse_band", kind: "diffuseSeepBand", x: 0.12, x2: 0.33, y: 0.888, y2: 0.84, output: 0.023, spread: 64, flowStrength: 0.011, denseFraction: 0.2, floatyFraction: 0.06, hazeFraction: 0.74, activity: 0.31, pulsePhase: 1.4 },
  { id: "image_center_diffuse_band", kind: "diffuseSeepBand", x: 0.43, x2: 0.62, y: 0.84, y2: 0.887, output: 0.027, spread: 72, flowStrength: 0.013, denseFraction: 0.2, floatyFraction: 0.06, hazeFraction: 0.74, activity: 0.35, pulsePhase: 3.5 },
  { id: "image_right_diffuse_band", kind: "diffuseSeepBand", x: 0.68, x2: 0.88, y: 0.904, y2: 0.943, output: 0.023, spread: 64, flowStrength: 0.011, denseFraction: 0.2, floatyFraction: 0.06, hazeFraction: 0.74, activity: 0.31, pulsePhase: 5.4 }
];

const imageHabitats: HabitatZone[] = [
  { id: "image_left_plume_core", kind: "ventCore", x: 0.181, y: 0.67, radius: 0.14, flowMultiplier: 1.04, foodRetention: 0.02, depositBias: 0.9, turbulence: 0.14 },
  { id: "image_left_tall_plume_core", kind: "ventCore", x: 0.331, y: 0.58, radius: 0.17, flowMultiplier: 1.06, foodRetention: -0.02, depositBias: 0.84, turbulence: 0.2 },
  { id: "image_central_plume_core", kind: "ventCore", x: 0.599, y: 0.6, radius: 0.2, flowMultiplier: 1.08, foodRetention: -0.04, depositBias: 0.8, turbulence: 0.24 },
  { id: "image_right_tall_plume_core", kind: "ventCore", x: 0.747, y: 0.58, radius: 0.19, flowMultiplier: 1.07, foodRetention: -0.03, depositBias: 0.82, turbulence: 0.22 },
  { id: "image_far_right_plume_core", kind: "ventCore", x: 0.92, y: 0.72, radius: 0.14, flowMultiplier: 1.03, foodRetention: 0.02, depositBias: 0.9, turbulence: 0.14 },
  { id: "image_left_fissure_basin", kind: "basin", x: 0.25, y: 0.84, radius: 0.16, flowMultiplier: 0.68, foodRetention: 0.32, depositBias: 1.72 },
  { id: "image_center_fissure_basin", kind: "basin", x: 0.52, y: 0.86, radius: 0.18, flowMultiplier: 0.7, foodRetention: 0.3, depositBias: 1.62 },
  { id: "image_lower_right_fissure_basin", kind: "basin", x: 0.69, y: 0.91, radius: 0.17, flowMultiplier: 0.7, foodRetention: 0.3, depositBias: 1.58 },
  { id: "image_right_fissure_basin", kind: "basin", x: 0.84, y: 0.88, radius: 0.16, flowMultiplier: 0.72, foodRetention: 0.28, depositBias: 1.5 },
  { id: "image_upper_dark_water", kind: "openWater", x: 0.5, y: 0.28, radius: 0.46, flowMultiplier: 1.02, foodRetention: -0.08, depositBias: 0.8 }
];

const imageTerrainProfile = [
  { x: 0, y: 0.842 },
  { x: 0.05, y: 0.866 },
  { x: 0.1, y: 0.897 },
  { x: 0.15, y: 0.781 },
  { x: 0.2, y: 0.905 },
  { x: 0.25, y: 0.748 },
  { x: 0.3, y: 0.844 },
  { x: 0.35, y: 0.891 },
  { x: 0.4, y: 0.811 },
  { x: 0.45, y: 0.833 },
  { x: 0.5, y: 0.918 },
  { x: 0.55, y: 0.938 },
  { x: 0.6, y: 0.825 },
  { x: 0.65, y: 0.739 },
  { x: 0.7, y: 0.919 },
  { x: 0.75, y: 0.782 },
  { x: 0.8, y: 0.897 },
  { x: 0.85, y: 0.875 },
  { x: 0.9, y: 0.941 },
  { x: 0.95, y: 0.894 },
  { x: 1, y: 0.889 }
];

const basinVents: EnvironmentVentSpec[] = [
  { x: 0.195, baseY: 0.675, height: 0.365, radius: 0.032, activity: 1.06, direction: -0.22, spread: 0.95, jet: 1.12, openings: 4, lean: -0.01, pulseStrength: 0.66, pulseInterval: 330, role: "main" },
  { x: 0.522, baseY: 0.69, height: 0.455, radius: 0.044, activity: 1.28, direction: 0.02, spread: 0.86, jet: 1.34, openings: 5, lean: -0.003, pulseStrength: 0.78, pulseInterval: 260, role: "main" },
  { x: 0.85, baseY: 0.68, height: 0.31, radius: 0.033, activity: 1.02, direction: 0.22, spread: 0.96, jet: 1.12, openings: 4, lean: 0.012, pulseStrength: 0.64, pulseInterval: 350, role: "main" },
  { x: 0.342, baseY: 0.705, height: 0.205, radius: 0.019, activity: 0.58, direction: -0.08, spread: 1.02, jet: 0.72, openings: 2, lean: 0.006, pulseStrength: 0.36, pulseInterval: 520, role: "mini" },
  { x: 0.616, baseY: 0.71, height: 0.19, radius: 0.018, activity: 0.54, direction: 0.08, spread: 1.06, jet: 0.68, openings: 2, lean: -0.006, pulseStrength: 0.34, pulseInterval: 560, role: "mini" },
  { x: 0.766, baseY: 0.705, height: 0.205, radius: 0.019, activity: 0.56, direction: 0.1, spread: 1.04, jet: 0.7, openings: 2, lean: 0.006, pulseStrength: 0.34, pulseInterval: 540, role: "mini" }
];

const basinEmitters: EnvironmentFoodEmitterSpec[] = [
  { id: "basin_mini_far_left", kind: "microStack", x: 0.074, y: 0.585, output: 0.09, flowStrength: 0.13, direction: up - 0.08, spread: 12, denseFraction: 0.4, activity: 0.42, pulseCoupling: 0.22 },
  { id: "basin_mini_left_low", kind: "microStack", x: 0.111, y: 0.535, output: 0.1, flowStrength: 0.14, direction: up + 0.04, spread: 12, denseFraction: 0.38, activity: 0.44, pulseCoupling: 0.24 },
  { id: "basin_mini_left_ridge", kind: "microStack", x: 0.278, y: 0.58, output: 0.1, flowStrength: 0.14, direction: up - 0.04, spread: 12, denseFraction: 0.4, activity: 0.44, pulseCoupling: 0.24 },
  { id: "basin_mini_mid_left", kind: "microStack", x: 0.405, y: 0.578, output: 0.11, flowStrength: 0.15, direction: up + 0.02, spread: 13, denseFraction: 0.38, activity: 0.46, pulseCoupling: 0.26 },
  { id: "basin_mini_center_gap", kind: "microStack", x: 0.448, y: 0.526, output: 0.12, flowStrength: 0.16, direction: up - 0.03, spread: 13, denseFraction: 0.36, activity: 0.48, pulseCoupling: 0.28 },
  { id: "basin_mini_right_gap", kind: "microStack", x: 0.724, y: 0.59, output: 0.1, flowStrength: 0.14, direction: up + 0.08, spread: 12, denseFraction: 0.4, activity: 0.44, pulseCoupling: 0.24 },
  { id: "basin_mini_far_right", kind: "microStack", x: 0.929, y: 0.585, output: 0.09, flowStrength: 0.13, direction: up + 0.04, spread: 12, denseFraction: 0.42, activity: 0.4, pulseCoupling: 0.22 },
  { id: "basin_fissure_left_lower", kind: "diffuseSeep", x: 0.212, y: 0.79, output: 0.044, flowStrength: 0.02, direction: up - 0.14, spread: 38, denseFraction: 0.72, activity: 0.4, pulseCoupling: 0.12 },
  { id: "basin_fissure_mid_floor", kind: "diffuseSeep", x: 0.39, y: 0.81, output: 0.05, flowStrength: 0.022, direction: up, spread: 42, denseFraction: 0.74, activity: 0.43, pulseCoupling: 0.14 },
  { id: "basin_fissure_center_low", kind: "diffuseSeep", x: 0.517, y: 0.86, output: 0.06, flowStrength: 0.025, direction: up + 0.03, spread: 48, denseFraction: 0.76, activity: 0.48, pulseCoupling: 0.16 },
  { id: "basin_fissure_right_floor", kind: "diffuseSeep", x: 0.655, y: 0.81, output: 0.052, flowStrength: 0.022, direction: up - 0.04, spread: 42, denseFraction: 0.74, activity: 0.44, pulseCoupling: 0.14 },
  { id: "basin_fissure_right_lower", kind: "diffuseSeep", x: 0.83, y: 0.79, output: 0.044, flowStrength: 0.02, direction: up + 0.14, spread: 38, denseFraction: 0.72, activity: 0.4, pulseCoupling: 0.12 }
];

const basinBottomSeeps: EnvironmentBottomSeepSpec[] = [
  { id: "basin_left_ridge_seep", kind: "crackSeep", x: 0.08, x2: 0.24, y: 0.81, y2: 0.79, output: 0.045, spread: 24, flowStrength: 0.019, denseFraction: 0.72, floatyFraction: 0.06, hazeFraction: 0.22, activity: 0.38, pulsePhase: 0.6 },
  { id: "basin_left_floor_seep", kind: "crackSeep", x: 0.23, x2: 0.43, y: 0.79, y2: 0.82, output: 0.058, spread: 26, flowStrength: 0.022, denseFraction: 0.74, floatyFraction: 0.06, hazeFraction: 0.2, activity: 0.44, pulsePhase: 1.8 },
  { id: "basin_center_floor_seep", kind: "crackSeep", x: 0.39, x2: 0.63, y: 0.83, y2: 0.83, output: 0.068, spread: 30, flowStrength: 0.026, denseFraction: 0.76, floatyFraction: 0.05, hazeFraction: 0.19, activity: 0.5, pulsePhase: 3.1 },
  { id: "basin_right_floor_seep", kind: "crackSeep", x: 0.62, x2: 0.84, y: 0.82, y2: 0.79, output: 0.058, spread: 26, flowStrength: 0.022, denseFraction: 0.74, floatyFraction: 0.06, hazeFraction: 0.2, activity: 0.44, pulsePhase: 4.5 },
  { id: "basin_far_right_seep", kind: "crackSeep", x: 0.82, x2: 0.96, y: 0.79, y2: 0.8, output: 0.044, spread: 24, flowStrength: 0.018, denseFraction: 0.72, floatyFraction: 0.06, hazeFraction: 0.22, activity: 0.38, pulsePhase: 5.6 },
  { id: "basin_low_sediment_band", kind: "diffuseSeepBand", x: 0.33, x2: 0.67, y: 0.85, y2: 0.85, output: 0.034, spread: 92, flowStrength: 0.012, denseFraction: 0.2, floatyFraction: 0.06, hazeFraction: 0.74, activity: 0.36, pulsePhase: 2.6 },
  { id: "basin_left_pocket_band", kind: "diffuseSeepBand", x: 0.12, x2: 0.28, y: 0.83, y2: 0.79, output: 0.026, spread: 72, flowStrength: 0.01, denseFraction: 0.22, floatyFraction: 0.06, hazeFraction: 0.72, activity: 0.32, pulsePhase: 1.1 },
  { id: "basin_right_pocket_band", kind: "diffuseSeepBand", x: 0.72, x2: 0.9, y: 0.8, y2: 0.79, output: 0.026, spread: 72, flowStrength: 0.01, denseFraction: 0.22, floatyFraction: 0.06, hazeFraction: 0.72, activity: 0.32, pulsePhase: 4.8 }
];

const basinHabitats: HabitatZone[] = [
  { id: "basin_left_vent_core", kind: "ventCore", x: 0.195, y: 0.46, radius: 0.16, flowMultiplier: 1.05, foodRetention: 0.02, depositBias: 0.86, turbulence: 0.18 },
  { id: "basin_center_vent_core", kind: "ventCore", x: 0.522, y: 0.43, radius: 0.2, flowMultiplier: 1.08, foodRetention: -0.04, depositBias: 0.78, turbulence: 0.24 },
  { id: "basin_right_vent_core", kind: "ventCore", x: 0.85, y: 0.48, radius: 0.16, flowMultiplier: 1.05, foodRetention: 0.02, depositBias: 0.86, turbulence: 0.18 },
  { id: "basin_main_floor", kind: "basin", x: 0.51, y: 0.84, radius: 0.24, flowMultiplier: 0.66, foodRetention: 0.36, depositBias: 1.9 },
  { id: "basin_left_pocket", kind: "basin", x: 0.24, y: 0.79, radius: 0.16, flowMultiplier: 0.72, foodRetention: 0.26, depositBias: 1.52 },
  { id: "basin_right_pocket", kind: "basin", x: 0.76, y: 0.79, radius: 0.16, flowMultiplier: 0.72, foodRetention: 0.26, depositBias: 1.52 },
  { id: "basin_left_channel", kind: "channel", x: 0.35, y: 0.75, radius: 0.15, flowMultiplier: 1.08, foodRetention: -0.1, depositBias: 0.74, channelDirection: 0.18, channelStrength: 0.032 },
  { id: "basin_right_channel", kind: "channel", x: 0.67, y: 0.75, radius: 0.15, flowMultiplier: 1.08, foodRetention: -0.1, depositBias: 0.74, channelDirection: -0.16, channelStrength: 0.032 },
  { id: "basin_center_eddy", kind: "eddy", x: 0.52, y: 0.69, radius: 0.18, flowMultiplier: 0.92, foodRetention: 0.22, depositBias: 1.1, swirlStrength: 0.026 },
  { id: "basin_open_water", kind: "openWater", x: 0.52, y: 0.3, radius: 0.44, flowMultiplier: 1.02, foodRetention: -0.08, depositBias: 0.8 }
];

const basinTerrainProfile = [
  { x: 0, y: 0.735 },
  { x: 0.06, y: 0.765 },
  { x: 0.12, y: 0.705 },
  { x: 0.18, y: 0.665 },
  { x: 0.24, y: 0.71 },
  { x: 0.3, y: 0.755 },
  { x: 0.36, y: 0.805 },
  { x: 0.43, y: 0.84 },
  { x: 0.5, y: 0.872 },
  { x: 0.57, y: 0.846 },
  { x: 0.64, y: 0.805 },
  { x: 0.71, y: 0.755 },
  { x: 0.78, y: 0.7 },
  { x: 0.85, y: 0.675 },
  { x: 0.92, y: 0.735 },
  { x: 1, y: 0.77 }
];

const cavernVents: EnvironmentVentSpec[] = [
  { x: 0.18, baseY: 0.505, height: 0.24, radius: 0.031, activity: 1.05, direction: -0.08, spread: 0.9, jet: 1.12, openings: 4, lean: -0.004, pulseStrength: 0.64, pulseInterval: 330, role: "main" },
  { x: 0.348, baseY: 0.53, height: 0.13, radius: 0.022, activity: 0.68, direction: 0.04, spread: 1.02, jet: 0.78, openings: 3, lean: 0.002, pulseStrength: 0.4, pulseInterval: 520, role: "mini" },
  { x: 0.668, baseY: 0.57, height: 0.42, radius: 0.043, activity: 1.36, direction: 0.02, spread: 0.84, jet: 1.42, openings: 6, lean: 0, pulseStrength: 0.84, pulseInterval: 250, role: "main" },
  { x: 0.777, baseY: 0.43, height: 0.12, radius: 0.02, activity: 0.7, direction: 0.1, spread: 1.04, jet: 0.76, openings: 3, lean: 0.002, pulseStrength: 0.42, pulseInterval: 560, role: "mini" },
  { x: 0.958, baseY: 0.54, height: 0.105, radius: 0.018, activity: 0.62, direction: 0.18, spread: 1.08, jet: 0.7, openings: 2, lean: 0.002, pulseStrength: 0.36, pulseInterval: 620, role: "mini" }
];

const cavernEmitters: EnvironmentFoodEmitterSpec[] = [
  { id: "cavern_left_floor_pore", kind: "diffuseSeep", x: 0.049, y: 0.505, output: 0.032, flowStrength: 0.014, direction: up - 0.04, spread: 28, denseFraction: 0.66, activity: 0.34, pulseCoupling: 0.08 },
  { id: "cavern_left_upper_pore", kind: "microStack", x: 0.096, y: 0.485, output: 0.055, flowStrength: 0.065, direction: up - 0.08, spread: 10, denseFraction: 0.42, activity: 0.36, pulseCoupling: 0.16 },
  { id: "cavern_left_basin_glow", kind: "diffuseSeep", x: 0.18, y: 0.545, output: 0.05, flowStrength: 0.018, direction: up, spread: 40, denseFraction: 0.72, activity: 0.44, pulseCoupling: 0.12 },
  { id: "cavern_mid_pillar_pore", kind: "microStack", x: 0.248, y: 0.425, output: 0.06, flowStrength: 0.072, direction: up + 0.04, spread: 10, denseFraction: 0.4, activity: 0.38, pulseCoupling: 0.18 },
  { id: "cavern_mid_low_pool", kind: "diffuseSeep", x: 0.325, y: 0.76, output: 0.045, flowStrength: 0.017, direction: up + 0.08, spread: 38, denseFraction: 0.74, activity: 0.4, pulseCoupling: 0.1 },
  { id: "cavern_center_lower_basin", kind: "diffuseSeep", x: 0.545, y: 0.81, output: 0.054, flowStrength: 0.02, direction: up - 0.04, spread: 44, denseFraction: 0.76, activity: 0.46, pulseCoupling: 0.12 },
  { id: "cavern_center_terrace_pore", kind: "microStack", x: 0.592, y: 0.37, output: 0.065, flowStrength: 0.078, direction: up - 0.02, spread: 11, denseFraction: 0.42, activity: 0.42, pulseCoupling: 0.2 },
  { id: "cavern_right_mid_pore", kind: "microStack", x: 0.708, y: 0.67, output: 0.055, flowStrength: 0.066, direction: up + 0.08, spread: 10, denseFraction: 0.44, activity: 0.36, pulseCoupling: 0.16 },
  { id: "cavern_right_lower_pool", kind: "diffuseSeep", x: 0.836, y: 0.875, output: 0.048, flowStrength: 0.018, direction: up + 0.04, spread: 42, denseFraction: 0.76, activity: 0.42, pulseCoupling: 0.1 },
  { id: "cavern_far_right_shelf", kind: "diffuseSeep", x: 0.968, y: 0.49, output: 0.035, flowStrength: 0.014, direction: up + 0.16, spread: 30, denseFraction: 0.68, activity: 0.34, pulseCoupling: 0.08 }
];

const cavernBottomSeeps: EnvironmentBottomSeepSpec[] = [
  { id: "cavern_left_upper_channel", kind: "crackSeep", x: 0.0, x2: 0.25, y: 0.482, y2: 0.485, output: 0.045, spread: 22, flowStrength: 0.018, denseFraction: 0.76, floatyFraction: 0.05, hazeFraction: 0.19, activity: 0.38, pulsePhase: 0.4 },
  { id: "cavern_left_vertical_drop", kind: "crackSeep", x: 0.175, x2: 0.178, y: 0.505, y2: 0.77, output: 0.058, spread: 22, flowStrength: 0.024, denseFraction: 0.78, floatyFraction: 0.05, hazeFraction: 0.17, activity: 0.48, pulsePhase: 1.2 },
  { id: "cavern_mid_level_channel", kind: "crackSeep", x: 0.245, x2: 0.51, y: 0.705, y2: 0.695, output: 0.052, spread: 24, flowStrength: 0.022, denseFraction: 0.78, floatyFraction: 0.05, hazeFraction: 0.17, activity: 0.44, pulsePhase: 2.2 },
  { id: "cavern_low_left_channel", kind: "crackSeep", x: 0.0, x2: 0.39, y: 0.905, y2: 0.91, output: 0.06, spread: 24, flowStrength: 0.024, denseFraction: 0.8, floatyFraction: 0.04, hazeFraction: 0.16, activity: 0.48, pulsePhase: 3.0 },
  { id: "cavern_center_stack_stream", kind: "crackSeep", x: 0.668, x2: 0.668, y: 0.17, y2: 0.535, output: 0.07, spread: 26, flowStrength: 0.03, denseFraction: 0.72, floatyFraction: 0.08, hazeFraction: 0.2, activity: 0.56, pulsePhase: 3.8 },
  { id: "cavern_right_mid_channel", kind: "crackSeep", x: 0.62, x2: 0.92, y: 0.515, y2: 0.515, output: 0.054, spread: 24, flowStrength: 0.022, denseFraction: 0.78, floatyFraction: 0.05, hazeFraction: 0.17, activity: 0.44, pulsePhase: 4.6 },
  { id: "cavern_right_vertical_drop", kind: "crackSeep", x: 0.765, x2: 0.766, y: 0.515, y2: 0.92, output: 0.066, spread: 25, flowStrength: 0.027, denseFraction: 0.8, floatyFraction: 0.04, hazeFraction: 0.16, activity: 0.52, pulsePhase: 5.3 },
  { id: "cavern_lower_right_channel", kind: "crackSeep", x: 0.57, x2: 1.0, y: 0.955, y2: 0.955, output: 0.062, spread: 26, flowStrength: 0.024, denseFraction: 0.8, floatyFraction: 0.04, hazeFraction: 0.16, activity: 0.5, pulsePhase: 6.0 },
  { id: "cavern_upper_chamber_haze", kind: "diffuseSeepBand", x: 0.08, x2: 0.31, y: 0.555, y2: 0.545, output: 0.025, spread: 72, flowStrength: 0.01, denseFraction: 0.22, floatyFraction: 0.06, hazeFraction: 0.72, activity: 0.3, pulsePhase: 1.8 },
  { id: "cavern_center_chamber_haze", kind: "diffuseSeepBand", x: 0.47, x2: 0.7, y: 0.66, y2: 0.56, output: 0.03, spread: 82, flowStrength: 0.012, denseFraction: 0.22, floatyFraction: 0.06, hazeFraction: 0.72, activity: 0.34, pulsePhase: 3.2 },
  { id: "cavern_right_chamber_haze", kind: "diffuseSeepBand", x: 0.73, x2: 0.94, y: 0.69, y2: 0.69, output: 0.027, spread: 74, flowStrength: 0.011, denseFraction: 0.22, floatyFraction: 0.06, hazeFraction: 0.72, activity: 0.32, pulsePhase: 4.9 }
];

const cavernHabitats: HabitatZone[] = [
  { id: "cavern_left_tower_core", kind: "ventCore", x: 0.18, y: 0.34, radius: 0.14, flowMultiplier: 1.08, foodRetention: -0.04, depositBias: 0.78, turbulence: 0.2 },
  { id: "cavern_center_tower_core", kind: "ventCore", x: 0.668, y: 0.34, radius: 0.2, flowMultiplier: 1.1, foodRetention: -0.08, depositBias: 0.72, turbulence: 0.28 },
  { id: "cavern_left_upper_chamber", kind: "basin", x: 0.15, y: 0.56, radius: 0.15, flowMultiplier: 0.68, foodRetention: 0.34, depositBias: 1.72, swirlStrength: 0.012 },
  { id: "cavern_left_lower_basin", kind: "basin", x: 0.11, y: 0.8, radius: 0.18, flowMultiplier: 0.64, foodRetention: 0.4, depositBias: 1.95, swirlStrength: -0.014 },
  { id: "cavern_center_lower_basin", kind: "basin", x: 0.53, y: 0.82, radius: 0.2, flowMultiplier: 0.66, foodRetention: 0.38, depositBias: 1.85, swirlStrength: 0.016 },
  { id: "cavern_center_terrace", kind: "plumeEdge", x: 0.61, y: 0.52, radius: 0.17, flowMultiplier: 0.92, foodRetention: 0.12, depositBias: 1.05, swirlStrength: 0.012, turbulence: 0.06 },
  { id: "cavern_right_middle_chamber", kind: "basin", x: 0.82, y: 0.68, radius: 0.18, flowMultiplier: 0.68, foodRetention: 0.34, depositBias: 1.62, swirlStrength: -0.014 },
  { id: "cavern_right_lower_basin", kind: "basin", x: 0.83, y: 0.86, radius: 0.19, flowMultiplier: 0.64, foodRetention: 0.4, depositBias: 1.9, swirlStrength: 0.015 },
  { id: "cavern_left_mid_channel", kind: "channel", x: 0.32, y: 0.7, radius: 0.16, flowMultiplier: 1.08, foodRetention: -0.08, depositBias: 0.74, channelDirection: 0.03, channelStrength: 0.028 },
  { id: "cavern_right_mid_channel", kind: "channel", x: 0.76, y: 0.52, radius: 0.18, flowMultiplier: 1.08, foodRetention: -0.08, depositBias: 0.74, channelDirection: 0.02, channelStrength: 0.028 },
  { id: "cavern_bottom_channel", kind: "channel", x: 0.57, y: 0.92, radius: 0.28, flowMultiplier: 1.05, foodRetention: -0.04, depositBias: 0.9, channelDirection: 0, channelStrength: 0.018 },
  { id: "cavern_open_water", kind: "openWater", x: 0.52, y: 0.24, radius: 0.5, flowMultiplier: 1.02, foodRetention: -0.1, depositBias: 0.82 }
];

const cavernTerrainProfile = [
  { x: 0, y: 0.485 },
  { x: 0.06, y: 0.49 },
  { x: 0.12, y: 0.49 },
  { x: 0.18, y: 0.505 },
  { x: 0.24, y: 0.49 },
  { x: 0.31, y: 0.69 },
  { x: 0.38, y: 0.72 },
  { x: 0.45, y: 0.76 },
  { x: 0.52, y: 0.66 },
  { x: 0.6, y: 0.48 },
  { x: 0.67, y: 0.57 },
  { x: 0.74, y: 0.515 },
  { x: 0.8, y: 0.515 },
  { x: 0.86, y: 0.515 },
  { x: 0.92, y: 0.545 },
  { x: 1, y: 0.545 }
];

const ecologyVents: EnvironmentVentSpec[] = [
  { x: 0.023, baseY: 0.762, height: 0.05, radius: 0.012, activity: 0.32, direction: -0.28, spread: 1.12, jet: 0.42, openings: 1, lean: -0.002, pulseStrength: 0.2, pulseInterval: 820, role: "mini" },
  { x: 0.071, baseY: 0.742, height: 0.115, radius: 0.023, activity: 0.62, direction: -0.18, spread: 1.04, jet: 0.78, openings: 3, lean: -0.004, pulseStrength: 0.38, pulseInterval: 520, role: "mini" },
  { x: 0.241, baseY: 0.675, height: 0.24, radius: 0.047, activity: 1.12, direction: -0.08, spread: 0.94, jet: 1.18, openings: 5, lean: -0.006, pulseStrength: 0.68, pulseInterval: 310, role: "main" },
  { x: 0.333, baseY: 0.766, height: 0.11, radius: 0.02, activity: 0.58, direction: -0.04, spread: 1.04, jet: 0.72, openings: 2, lean: -0.002, pulseStrength: 0.34, pulseInterval: 560, role: "mini" },
  { x: 0.437, baseY: 0.745, height: 0.18, radius: 0.031, activity: 0.86, direction: 0.02, spread: 0.98, jet: 0.98, openings: 4, lean: 0.002, pulseStrength: 0.5, pulseInterval: 410, role: "main" },
  { x: 0.675, baseY: 0.699, height: 0.18, radius: 0.039, activity: 1.02, direction: 0.06, spread: 0.96, jet: 1.06, openings: 4, lean: 0.004, pulseStrength: 0.58, pulseInterval: 360, role: "main" },
  { x: 0.804, baseY: 0.753, height: 0.11, radius: 0.022, activity: 0.58, direction: 0.12, spread: 1.04, jet: 0.72, openings: 2, lean: 0.004, pulseStrength: 0.34, pulseInterval: 560, role: "mini" },
  { x: 0.909, baseY: 0.702, height: 0.225, radius: 0.045, activity: 1.08, direction: 0.16, spread: 0.96, jet: 1.14, openings: 5, lean: 0.008, pulseStrength: 0.64, pulseInterval: 330, role: "main" }
];

const ecologyEmitters: EnvironmentFoodEmitterSpec[] = [
  { id: "ecology_left_sediment_pocket", kind: "diffuseSeep", x: 0.14, y: 0.795, output: 0.035, flowStrength: 0.015, direction: up - 0.08, spread: 30, denseFraction: 0.64, activity: 0.34, pulseCoupling: 0.08 },
  { id: "ecology_left_plateau_pore", kind: "diffuseSeep", x: 0.304, y: 0.725, output: 0.038, flowStrength: 0.016, direction: up - 0.02, spread: 30, denseFraction: 0.64, activity: 0.36, pulseCoupling: 0.1 },
  { id: "ecology_central_basin_floor", kind: "diffuseSeep", x: 0.525, y: 0.805, output: 0.048, flowStrength: 0.02, direction: up, spread: 42, denseFraction: 0.7, activity: 0.42, pulseCoupling: 0.12 },
  { id: "ecology_center_shelf_crack", kind: "diffuseSeep", x: 0.612, y: 0.718, output: 0.034, flowStrength: 0.014, direction: up + 0.02, spread: 28, denseFraction: 0.62, activity: 0.32, pulseCoupling: 0.08 },
  { id: "ecology_right_basin_pocket", kind: "diffuseSeep", x: 0.798, y: 0.795, output: 0.04, flowStrength: 0.017, direction: up + 0.08, spread: 34, denseFraction: 0.66, activity: 0.38, pulseCoupling: 0.1 },
  { id: "ecology_far_right_sediment_lip", kind: "diffuseSeep", x: 0.978, y: 0.77, output: 0.03, flowStrength: 0.013, direction: up + 0.14, spread: 26, denseFraction: 0.62, activity: 0.3, pulseCoupling: 0.08 }
];

const ecologyBottomSeeps: EnvironmentBottomSeepSpec[] = [
  { id: "subfloor_left_stream", kind: "crackSeep", x: 0.0, x2: 0.28, y: 0.94, y2: 0.94, output: 0.048, spread: 22, flowStrength: 0.018, denseFraction: 0.72, floatyFraction: 0.07, hazeFraction: 0.21, activity: 0.38, pulsePhase: 0.5 },
  { id: "left_major_vent_root", kind: "crackSeep", x: 0.241, x2: 0.241, y: 0.94, y2: 0.675, output: 0.058, spread: 24, flowStrength: 0.023, denseFraction: 0.74, floatyFraction: 0.06, hazeFraction: 0.2, activity: 0.46, pulsePhase: 1.2 },
  { id: "central_thermal_root", kind: "crackSeep", x: 0.43, x2: 0.68, y: 0.94, y2: 0.94, output: 0.062, spread: 26, flowStrength: 0.023, denseFraction: 0.74, floatyFraction: 0.07, hazeFraction: 0.19, activity: 0.48, pulsePhase: 2.7 },
  { id: "central_basin_drop", kind: "crackSeep", x: 0.525, x2: 0.525, y: 0.94, y2: 0.805, output: 0.044, spread: 22, flowStrength: 0.018, denseFraction: 0.72, floatyFraction: 0.07, hazeFraction: 0.21, activity: 0.38, pulsePhase: 3.4 },
  { id: "right_sediment_pocket", kind: "diffuseSeepBand", x: 0.74, x2: 0.84, y: 0.79, y2: 0.79, output: 0.026, spread: 56, flowStrength: 0.008, denseFraction: 0.22, floatyFraction: 0.06, hazeFraction: 0.72, activity: 0.26, pulsePhase: 4.7 },
  { id: "far_right_root_stream", kind: "crackSeep", x: 0.72, x2: 1.0, y: 0.94, y2: 0.94, output: 0.052, spread: 24, flowStrength: 0.02, denseFraction: 0.72, floatyFraction: 0.07, hazeFraction: 0.21, activity: 0.42, pulsePhase: 5.4 },
  { id: "right_major_vent_root", kind: "crackSeep", x: 0.909, x2: 0.909, y: 0.94, y2: 0.702, output: 0.056, spread: 24, flowStrength: 0.022, denseFraction: 0.74, floatyFraction: 0.06, hazeFraction: 0.2, activity: 0.44, pulsePhase: 6.1 }
];

const ecologyHabitats: HabitatZone[] = [
  { id: "ecology_left_mini_plume", kind: "ventCore", x: 0.071, y: 0.64, radius: 0.11, flowMultiplier: 1.02, foodRetention: 0.02, depositBias: 0.92, turbulence: 0.1 },
  { id: "ecology_left_major_vent_core", kind: "ventCore", x: 0.241, y: 0.54, radius: 0.17, flowMultiplier: 1.07, foodRetention: -0.04, depositBias: 0.82, turbulence: 0.18 },
  { id: "ecology_center_vent_core", kind: "ventCore", x: 0.437, y: 0.61, radius: 0.13, flowMultiplier: 1.04, foodRetention: 0, depositBias: 0.88, turbulence: 0.14 },
  { id: "ecology_right_mid_vent_core", kind: "ventCore", x: 0.675, y: 0.56, radius: 0.15, flowMultiplier: 1.06, foodRetention: -0.03, depositBias: 0.84, turbulence: 0.16 },
  { id: "ecology_far_right_major_vent_core", kind: "ventCore", x: 0.909, y: 0.54, radius: 0.16, flowMultiplier: 1.07, foodRetention: -0.04, depositBias: 0.82, turbulence: 0.18 },
  { id: "ecology_left_settling_basin", kind: "basin", x: 0.14, y: 0.79, radius: 0.13, flowMultiplier: 0.72, foodRetention: 0.28, depositBias: 1.55 },
  { id: "ecology_central_settling_basin", kind: "basin", x: 0.525, y: 0.805, radius: 0.18, flowMultiplier: 0.68, foodRetention: 0.34, depositBias: 1.78 },
  { id: "ecology_right_settling_basin", kind: "basin", x: 0.798, y: 0.79, radius: 0.13, flowMultiplier: 0.72, foodRetention: 0.28, depositBias: 1.55 },
  { id: "ecology_left_floor_channel", kind: "channel", x: 0.31, y: 0.73, radius: 0.14, flowMultiplier: 1.06, foodRetention: -0.08, depositBias: 0.76, channelDirection: 0.08, channelStrength: 0.022 },
  { id: "ecology_center_floor_channel", kind: "channel", x: 0.58, y: 0.78, radius: 0.18, flowMultiplier: 1.06, foodRetention: -0.08, depositBias: 0.78, channelDirection: -0.04, channelStrength: 0.02 },
  { id: "ecology_right_floor_channel", kind: "channel", x: 0.86, y: 0.76, radius: 0.14, flowMultiplier: 1.06, foodRetention: -0.08, depositBias: 0.76, channelDirection: 0.06, channelStrength: 0.022 },
  { id: "ecology_midwater_particle_trap", kind: "eddy", x: 0.55, y: 0.58, radius: 0.16, flowMultiplier: 0.94, foodRetention: 0.16, depositBias: 1.05, swirlStrength: 0.016 },
  { id: "ecology_cold_open_water", kind: "openWater", x: 0.5, y: 0.25, radius: 0.5, flowMultiplier: 1.02, foodRetention: -0.1, depositBias: 0.82 }
];

const ecologyTerrainProfile = [
  { x: 0, y: 0.765 },
  { x: 0.04, y: 0.762 },
  { x: 0.08, y: 0.742 },
  { x: 0.12, y: 0.795 },
  { x: 0.16, y: 0.805 },
  { x: 0.22, y: 0.682 },
  { x: 0.26, y: 0.676 },
  { x: 0.3, y: 0.73 },
  { x: 0.34, y: 0.766 },
  { x: 0.39, y: 0.788 },
  { x: 0.44, y: 0.745 },
  { x: 0.49, y: 0.805 },
  { x: 0.54, y: 0.812 },
  { x: 0.58, y: 0.785 },
  { x: 0.62, y: 0.715 },
  { x: 0.67, y: 0.699 },
  { x: 0.72, y: 0.735 },
  { x: 0.76, y: 0.775 },
  { x: 0.8, y: 0.753 },
  { x: 0.85, y: 0.788 },
  { x: 0.89, y: 0.712 },
  { x: 0.93, y: 0.702 },
  { x: 0.97, y: 0.77 },
  { x: 1, y: 0.763 }
];

const strataVents: EnvironmentVentSpec[] = [
  { x: 0.087, baseY: 0.702, height: 0.365, radius: 0.027, activity: 0.7, direction: -0.18, spread: 1.16, jet: 0.68, openings: 2, lean: -0.006, pulseStrength: 0.4, pulseInterval: 430, role: "main" },
  { x: 0.208, baseY: 0.735, height: 0.145, radius: 0.021, activity: 0.3, direction: -0.08, spread: 1.2, jet: 0.3, openings: 1, lean: -0.003, pulseStrength: 0.2, pulseInterval: 660, role: "mini" },
  { x: 0.347, baseY: 0.782, height: 0.145, radius: 0.018, activity: 0.24, direction: -0.02, spread: 1.24, jet: 0.24, openings: 1, lean: 0.001, pulseStrength: 0.16, pulseInterval: 760, role: "mini" },
  { x: 0.438, baseY: 0.82, height: 0.19, radius: 0.02, activity: 0.3, direction: 0.03, spread: 1.22, jet: 0.3, openings: 1, lean: 0.002, pulseStrength: 0.18, pulseInterval: 700, role: "mini" },
  { x: 0.542, baseY: 0.742, height: 0.145, radius: 0.022, activity: 0.34, direction: 0.02, spread: 1.18, jet: 0.34, openings: 1, lean: -0.002, pulseStrength: 0.22, pulseInterval: 620, role: "mini" },
  { x: 0.67, baseY: 0.606, height: 0.014, radius: 0.036, activity: 0.5, direction: 0.02, spread: 1.16, jet: 0.38, openings: 2, lean: 0, pulseStrength: 0.3, pulseInterval: 560, role: "main" },
  { x: 0.854, baseY: 0.744, height: 0.335, radius: 0.03, activity: 0.58, direction: 0.12, spread: 1.12, jet: 0.54, openings: 2, lean: 0.006, pulseStrength: 0.34, pulseInterval: 510, role: "main" },
  { x: 0.956, baseY: 0.78, height: 0.145, radius: 0.019, activity: 0.3, direction: 0.16, spread: 1.2, jet: 0.3, openings: 1, lean: 0.004, pulseStrength: 0.19, pulseInterval: 690, role: "main" }
];

const strataEmitters: EnvironmentFoodEmitterSpec[] = [
  { id: "strata_left_terrace_micro", kind: "microStack", x: 0.104, y: 0.695, output: 0.021, flowStrength: 0.044, direction: up - 0.18, spread: 20, denseFraction: 0.38, activity: 0.22, pulseCoupling: 0.08 },
  { id: "strata_left_mid_micro", kind: "microStack", x: 0.208, y: 0.724, output: 0.022, flowStrength: 0.046, direction: up + 0.05, spread: 20, denseFraction: 0.4, activity: 0.24, pulseCoupling: 0.08 },
  { id: "strata_low_center_micro", kind: "microStack", x: 0.347, y: 0.778, output: 0.02, flowStrength: 0.04, direction: up - 0.08, spread: 19, denseFraction: 0.42, activity: 0.2, pulseCoupling: 0.07 },
  { id: "strata_center_spire_micro", kind: "microStack", x: 0.438, y: 0.806, output: 0.021, flowStrength: 0.043, direction: up + 0.02, spread: 20, denseFraction: 0.4, activity: 0.22, pulseCoupling: 0.08 },
  { id: "strata_mid_spire_micro", kind: "microStack", x: 0.542, y: 0.735, output: 0.02, flowStrength: 0.041, direction: up + 0.05, spread: 20, denseFraction: 0.42, activity: 0.21, pulseCoupling: 0.07 },
  { id: "strata_plateau_top_pool", kind: "diffuseSeep", x: 0.67, y: 0.607, output: 0.017, flowStrength: 0.018, direction: up - 0.03, spread: 42, denseFraction: 0.54, activity: 0.24, pulseCoupling: 0.05 },
  { id: "strata_right_shelf_micro", kind: "microStack", x: 0.814, y: 0.772, output: 0.019, flowStrength: 0.041, direction: up + 0.11, spread: 20, denseFraction: 0.42, activity: 0.21, pulseCoupling: 0.08 },
  { id: "strata_far_right_micro", kind: "microStack", x: 0.956, y: 0.779, output: 0.017, flowStrength: 0.036, direction: up + 0.14, spread: 19, denseFraction: 0.42, activity: 0.18, pulseCoupling: 0.06 },
  { id: "strata_left_cave_pool", kind: "diffuseSeep", x: 0.066, y: 0.888, output: 0.021, flowStrength: 0.016, direction: up - 0.1, spread: 48, denseFraction: 0.62, activity: 0.3, pulseCoupling: 0.05 },
  { id: "strata_left_valley_pool", kind: "diffuseSeep", x: 0.195, y: 0.895, output: 0.019, flowStrength: 0.015, direction: up - 0.04, spread: 46, denseFraction: 0.62, activity: 0.27, pulseCoupling: 0.05 },
  { id: "strata_center_basin_pool", kind: "diffuseSeep", x: 0.45, y: 0.918, output: 0.022, flowStrength: 0.017, direction: up + 0.02, spread: 50, denseFraction: 0.64, activity: 0.32, pulseCoupling: 0.05 },
  { id: "strata_right_basin_pool", kind: "diffuseSeep", x: 0.735, y: 0.895, output: 0.019, flowStrength: 0.015, direction: up + 0.1, spread: 46, denseFraction: 0.62, activity: 0.28, pulseCoupling: 0.05 },
  { id: "strata_far_right_cave_lip", kind: "diffuseSeep", x: 0.925, y: 0.895, output: 0.015, flowStrength: 0.013, direction: up + 0.14, spread: 42, denseFraction: 0.62, activity: 0.24, pulseCoupling: 0.04 }
];

const strataBottomSeeps: EnvironmentBottomSeepSpec[] = [
  { id: "strata_left_surface_fissure", kind: "crackSeep", x: 0, x2: 0.24, y: 0.708, y2: 0.744, output: 0.03, spread: 30, flowStrength: 0.018, denseFraction: 0.58, floatyFraction: 0.22, hazeFraction: 0.2, activity: 0.34, pulsePhase: 0.5 },
  { id: "strata_left_vent_root_stream", kind: "crackSeep", x: 0.087, x2: 0.087, y: 0.89, y2: 0.702, output: 0.032, spread: 28, flowStrength: 0.019, denseFraction: 0.58, floatyFraction: 0.2, hazeFraction: 0.22, activity: 0.35, pulsePhase: 1.1 },
  { id: "strata_mid_surface_fissure", kind: "crackSeep", x: 0.24, x2: 0.56, y: 0.758, y2: 0.748, output: 0.034, spread: 34, flowStrength: 0.019, denseFraction: 0.6, floatyFraction: 0.2, hazeFraction: 0.2, activity: 0.37, pulsePhase: 2.3 },
  { id: "strata_center_root_stream", kind: "crackSeep", x: 0.438, x2: 0.438, y: 0.918, y2: 0.82, output: 0.028, spread: 28, flowStrength: 0.017, denseFraction: 0.62, floatyFraction: 0.16, hazeFraction: 0.22, activity: 0.33, pulsePhase: 3 },
  { id: "strata_plateau_root_stream", kind: "crackSeep", x: 0.67, x2: 0.67, y: 0.895, y2: 0.606, output: 0.03, spread: 28, flowStrength: 0.018, denseFraction: 0.58, floatyFraction: 0.2, hazeFraction: 0.22, activity: 0.34, pulsePhase: 3.7 },
  { id: "strata_right_surface_fissure", kind: "crackSeep", x: 0.56, x2: 0.89, y: 0.748, y2: 0.758, output: 0.032, spread: 32, flowStrength: 0.019, denseFraction: 0.6, floatyFraction: 0.2, hazeFraction: 0.2, activity: 0.35, pulsePhase: 4.5 },
  { id: "strata_right_vent_root_stream", kind: "crackSeep", x: 0.854, x2: 0.854, y: 0.91, y2: 0.744, output: 0.031, spread: 28, flowStrength: 0.018, denseFraction: 0.58, floatyFraction: 0.2, hazeFraction: 0.22, activity: 0.34, pulsePhase: 5.2 },
  { id: "strata_lower_subfloor_stream", kind: "crackSeep", x: 0.18, x2: 0.56, y: 0.91, y2: 0.918, output: 0.026, spread: 30, flowStrength: 0.014, denseFraction: 0.68, floatyFraction: 0.1, hazeFraction: 0.22, activity: 0.3, pulsePhase: 5.8 },
  { id: "strata_far_right_subfloor_stream", kind: "crackSeep", x: 0.73, x2: 1, y: 0.9, y2: 0.895, output: 0.023, spread: 28, flowStrength: 0.013, denseFraction: 0.66, floatyFraction: 0.1, hazeFraction: 0.24, activity: 0.28, pulsePhase: 6.4 },
  { id: "strata_left_cave_pocket_band", kind: "diffuseSeepBand", x: 0.045, x2: 0.22, y: 0.895, y2: 0.895, output: 0.016, spread: 58, flowStrength: 0.01, denseFraction: 0.42, floatyFraction: 0.24, hazeFraction: 0.34, activity: 0.24, pulsePhase: 1.7 },
  { id: "strata_center_cave_pocket_band", kind: "diffuseSeepBand", x: 0.42, x2: 0.62, y: 0.91, y2: 0.9, output: 0.018, spread: 62, flowStrength: 0.011, denseFraction: 0.42, floatyFraction: 0.24, hazeFraction: 0.34, activity: 0.26, pulsePhase: 3.4 },
  { id: "strata_right_cave_pocket_band", kind: "diffuseSeepBand", x: 0.72, x2: 0.96, y: 0.895, y2: 0.895, output: 0.016, spread: 58, flowStrength: 0.01, denseFraction: 0.42, floatyFraction: 0.24, hazeFraction: 0.34, activity: 0.24, pulsePhase: 5.1 }
];

const strataHabitats: HabitatZone[] = [
  { id: "strata_left_tall_vent_core", kind: "ventCore", x: 0.087, y: 0.49, radius: 0.17, flowMultiplier: 1.03, foodRetention: 0.01, depositBias: 0.9, turbulence: 0.08 },
  { id: "strata_center_spire_core", kind: "ventCore", x: 0.542, y: 0.62, radius: 0.14, flowMultiplier: 1.03, foodRetention: 0.02, depositBias: 0.92, turbulence: 0.06 },
  { id: "strata_plateau_core", kind: "ventCore", x: 0.67, y: 0.61, radius: 0.16, flowMultiplier: 1.02, foodRetention: 0.04, depositBias: 0.96, turbulence: 0.05 },
  { id: "strata_right_tall_vent_core", kind: "ventCore", x: 0.854, y: 0.5, radius: 0.18, flowMultiplier: 1.03, foodRetention: 0.01, depositBias: 0.9, turbulence: 0.08 },
  { id: "strata_far_right_vent_core", kind: "ventCore", x: 0.956, y: 0.67, radius: 0.1, flowMultiplier: 1.02, foodRetention: 0.04, depositBias: 0.98, turbulence: 0.04 },
  { id: "strata_left_settling_basin", kind: "basin", x: 0.19, y: 0.82, radius: 0.17, flowMultiplier: 0.7, foodRetention: 0.24, depositBias: 1.45, swirlStrength: 0.003 },
  { id: "strata_center_settling_basin", kind: "basin", x: 0.42, y: 0.85, radius: 0.2, flowMultiplier: 0.68, foodRetention: 0.25, depositBias: 1.5, swirlStrength: -0.003 },
  { id: "strata_plateau_settling_shelf", kind: "basin", x: 0.67, y: 0.77, radius: 0.18, flowMultiplier: 0.74, foodRetention: 0.2, depositBias: 1.35 },
  { id: "strata_right_settling_basin", kind: "basin", x: 0.82, y: 0.83, radius: 0.19, flowMultiplier: 0.7, foodRetention: 0.24, depositBias: 1.45, swirlStrength: 0.003 },
  { id: "strata_left_cave_shelter", kind: "shelter", x: 0.095, y: 0.895, radius: 0.13, flowMultiplier: 0.52, foodRetention: 0.22, depositBias: 1.18 },
  { id: "strata_center_cave_shelter", kind: "shelter", x: 0.51, y: 0.91, radius: 0.15, flowMultiplier: 0.5, foodRetention: 0.24, depositBias: 1.2 },
  { id: "strata_right_cave_shelter", kind: "shelter", x: 0.865, y: 0.895, radius: 0.13, flowMultiplier: 0.52, foodRetention: 0.22, depositBias: 1.18 },
  { id: "strata_left_fissure_channel", kind: "channel", x: 0.25, y: 0.77, radius: 0.16, flowMultiplier: 1.02, foodRetention: 0.04, depositBias: 0.96, channelDirection: 0.1, channelStrength: 0.011 },
  { id: "strata_center_fissure_channel", kind: "channel", x: 0.52, y: 0.78, radius: 0.18, flowMultiplier: 1.02, foodRetention: 0.04, depositBias: 0.96, channelDirection: -0.04, channelStrength: 0.011 },
  { id: "strata_right_fissure_channel", kind: "channel", x: 0.79, y: 0.78, radius: 0.17, flowMultiplier: 1.02, foodRetention: 0.04, depositBias: 0.96, channelDirection: 0.08, channelStrength: 0.011 },
  { id: "strata_midwater_eddy", kind: "eddy", x: 0.52, y: 0.5, radius: 0.205, flowMultiplier: 1, foodRetention: 0.02, depositBias: 0.92, swirlStrength: 0.005 },
  { id: "strata_cold_open_water", kind: "openWater", x: 0.5, y: 0.24, radius: 0.555, flowMultiplier: 1.02, foodRetention: 0.01, depositBias: 0.83 }
];

const strataTerrainProfile = [
  { x: 0, y: 0.71 },
  { x: 0.035, y: 0.705 },
  { x: 0.07, y: 0.695 },
  { x: 0.105, y: 0.695 },
  { x: 0.14, y: 0.71 },
  { x: 0.18, y: 0.742 },
  { x: 0.205, y: 0.724 },
  { x: 0.24, y: 0.746 },
  { x: 0.29, y: 0.768 },
  { x: 0.34, y: 0.78 },
  { x: 0.385, y: 0.833 },
  { x: 0.425, y: 0.82 },
  { x: 0.465, y: 0.755 },
  { x: 0.505, y: 0.73 },
  { x: 0.545, y: 0.748 },
  { x: 0.59, y: 0.774 },
  { x: 0.625, y: 0.735 },
  { x: 0.655, y: 0.61 },
  { x: 0.7, y: 0.608 },
  { x: 0.735, y: 0.73 },
  { x: 0.78, y: 0.778 },
  { x: 0.815, y: 0.772 },
  { x: 0.85, y: 0.746 },
  { x: 0.885, y: 0.76 },
  { x: 0.925, y: 0.79 },
  { x: 0.958, y: 0.78 },
  { x: 1, y: 0.78 }
];

export const IMAGE_BACKGROUND_ENVIRONMENT: ImageBackgroundEnvironmentDefinition = {
  id: "imageBackground",
  label: "Image Background Environment",
  backgroundImagePath: "/backgrounds/Deep-sea-vent-image3.png",
  backgroundImageAspectRatio: 1.3333333333333333,
  terrainProfile: imageTerrainProfile,
  hazeOpacity: 0.18,
  vents: imageVents,
  emitterSpecs: imageEmitters,
  bottomSeepSpecs: imageBottomSeeps,
  habitatZones: imageHabitats,
  energyFissures: [],
  anchors: [
    ...imageVents.map((vent, index) => ({ id: `image_main_vent_${index + 1}`, kind: "mainVent" as const, x: vent.x, y: vent.baseY - vent.height, output: vent.activity, direction: vent.direction, radius: vent.radius })),
    ...imageEmitters.filter((emitter) => emitter.kind === "microStack").map((emitter) => ({ id: emitter.id, kind: "miniVent" as const, x: emitter.x, y: emitter.y ?? 0.82, output: emitter.output, direction: emitter.direction, radius: emitter.spread / 1280 })),
    ...imageEmitters.filter((emitter) => emitter.kind === "diffuseSeep").map((emitter) => ({ id: emitter.id, kind: "fissureHotspot" as const, x: emitter.x, y: emitter.y ?? 0.84, output: emitter.output, direction: emitter.direction, radius: emitter.spread / 1280 })),
    ...imageBottomSeeps.map((seep) => ({
      id: seep.id,
      kind: seep.kind === "crackSeep" ? ("fissureLine" as const) : ("diffuseSeep" as const),
      x: seep.x,
      y: seep.y ?? 0.86,
      output: seep.output,
      strength: seep.activity,
      points: seep.x2 !== undefined ? [{ x: seep.x, y: seep.y ?? 0.86 }, { x: seep.x2, y: seep.y2 ?? seep.y ?? 0.86 }] : undefined
    }))
  ]
};

export const BASIN_VENT_MAP_ENVIRONMENT: ImageBackgroundEnvironmentDefinition = {
  id: "basinVentMap",
  label: "Basin Vent Map",
  backgroundImagePath: "/backgrounds/deep-sea-basin-vent-map.png",
  backgroundImageAspectRatio: 1672 / 941,
  terrainProfile: basinTerrainProfile,
  hazeOpacity: 0.16,
  vents: basinVents,
  emitterSpecs: basinEmitters,
  bottomSeepSpecs: basinBottomSeeps,
  habitatZones: basinHabitats,
  energyFissures: [],
  anchors: [
    ...basinVents.map((vent, index) => ({
      id: `basin_vent_${index + 1}`,
      kind: vent.role === "mini" ? ("miniVent" as const) : ("mainVent" as const),
      x: vent.x,
      y: vent.baseY - vent.height,
      output: vent.activity,
      direction: vent.direction,
      radius: vent.radius
    })),
    ...basinEmitters.filter((emitter) => emitter.kind === "microStack").map((emitter) => ({
      id: emitter.id,
      kind: "miniVent" as const,
      x: emitter.x,
      y: emitter.y ?? 0.78,
      output: emitter.output,
      direction: emitter.direction,
      radius: emitter.spread / 1280
    })),
    ...basinEmitters.filter((emitter) => emitter.kind === "diffuseSeep").map((emitter) => ({
      id: emitter.id,
      kind: "fissureHotspot" as const,
      x: emitter.x,
      y: emitter.y ?? 0.82,
      output: emitter.output,
      direction: emitter.direction,
      radius: emitter.spread / 1280
    })),
    ...basinBottomSeeps.map((seep) => ({
      id: seep.id,
      kind: seep.kind === "crackSeep" ? ("fissureLine" as const) : ("diffuseSeep" as const),
      x: seep.x,
      y: seep.y ?? 0.82,
      output: seep.output,
      strength: seep.activity,
      points: seep.x2 !== undefined ? [{ x: seep.x, y: seep.y ?? 0.82 }, { x: seep.x2, y: seep.y2 ?? seep.y ?? 0.82 }] : undefined
    }))
  ]
};

export const CAVERN_VENT_MAP_ENVIRONMENT: ImageBackgroundEnvironmentDefinition = {
  id: "cavernVentMap",
  label: "Cavern Vent Map",
  backgroundImagePath: "/backgrounds/deep-sea-cavern-vent-map-v1.png",
  backgroundImageAspectRatio: 1672 / 941,
  terrainProfile: cavernTerrainProfile,
  hazeOpacity: 0.12,
  vents: cavernVents,
  emitterSpecs: cavernEmitters,
  bottomSeepSpecs: cavernBottomSeeps,
  habitatZones: cavernHabitats,
  energyFissures: [],
  anchors: [
    ...cavernVents.map((vent, index) => ({
      id: `cavern_${vent.role === "main" ? "main" : "mini"}_vent_${index + 1}`,
      kind: vent.role === "main" ? ("mainVent" as const) : ("miniVent" as const),
      x: vent.x,
      y: vent.baseY - vent.height,
      output: vent.activity,
      direction: vent.direction,
      radius: vent.radius
    })),
    ...cavernEmitters.map((emitter) => ({
      id: emitter.id,
      kind: emitter.kind === "microStack" ? ("miniVent" as const) : ("fissureHotspot" as const),
      x: emitter.x,
      y: emitter.y ?? 0.7,
      output: emitter.output,
      direction: emitter.direction,
      radius: emitter.spread / 1672
    })),
    ...cavernBottomSeeps.map((seep) => ({
      id: seep.id,
      kind: seep.kind === "crackSeep" ? ("fissureLine" as const) : ("diffuseSeep" as const),
      x: seep.x,
      y: seep.y ?? 0.72,
      output: seep.output,
      strength: seep.activity,
      points: seep.x2 !== undefined ? [{ x: seep.x, y: seep.y ?? 0.72 }, { x: seep.x2, y: seep.y2 ?? seep.y ?? 0.72 }] : undefined
    }))
  ]
};

export const ECOLOGY_VENT_MAP_ENVIRONMENT: ImageBackgroundEnvironmentDefinition = {
  id: "ecologyVentMap",
  label: "Ecology Vent Map",
  backgroundImagePath: "/backgrounds/deep-sea-ecology-classic-map-v2.png",
  backgroundImageAspectRatio: 16 / 9,
  terrainProfile: ecologyTerrainProfile,
  hazeOpacity: 0.14,
  vents: ecologyVents,
  emitterSpecs: ecologyEmitters,
  bottomSeepSpecs: ecologyBottomSeeps,
  habitatZones: ecologyHabitats,
  energyFissures: [],
  anchors: [
    ...ecologyVents.map((vent, index) => ({
      id: `ecology_${vent.role === "main" ? "main" : "mini"}_vent_${index + 1}`,
      kind: vent.role === "main" ? ("mainVent" as const) : ("miniVent" as const),
      x: vent.x,
      y: vent.baseY - vent.height,
      output: vent.activity,
      direction: vent.direction,
      radius: vent.radius
    })),
    ...ecologyEmitters.map((emitter) => ({
      id: emitter.id,
      kind: emitter.kind === "microStack" ? ("miniVent" as const) : ("fissureHotspot" as const),
      x: emitter.x,
      y: emitter.y ?? 0.72,
      output: emitter.output,
      direction: emitter.direction,
      radius: emitter.spread / 2048
    })),
    ...ecologyBottomSeeps.map((seep) => ({
      id: seep.id,
      kind: seep.id.includes("subfloor") || seep.id.includes("root") || seep.id.includes("stream") ? ("subfloorStream" as const) : seep.kind === "crackSeep" ? ("fissureLine" as const) : ("diffuseSeep" as const),
      x: seep.x,
      y: seep.y ?? 0.76,
      output: seep.output,
      strength: seep.activity,
      points: seep.x2 !== undefined ? [{ x: seep.x, y: seep.y ?? 0.76 }, { x: seep.x2, y: seep.y2 ?? seep.y ?? 0.76 }] : undefined
    }))
  ]
};

export const STRATA_VENT_MAP_ENVIRONMENT: ImageBackgroundEnvironmentDefinition = {
  id: "strataVentMap",
  label: "Strata Vent Map",
  backgroundImagePath: "/backgrounds/strata-vent-map-v2.png",
  backgroundImageAspectRatio: 1672 / 941,
  backgroundImageFitMode: "cover",
  backgroundImageVerticalAlign: "bottom",
  terrainProfile: strataTerrainProfile,
  hazeOpacity: 0.18,
  vents: strataVents,
  emitterSpecs: strataEmitters,
  bottomSeepSpecs: strataBottomSeeps,
  habitatZones: strataHabitats,
  energyFissures: [],
  anchors: [
    ...strataVents.map((vent, index) => ({
      id: `strata_${vent.role === "main" ? "main" : "mini"}_vent_${index + 1}`,
      kind: vent.role === "main" ? ("mainVent" as const) : ("miniVent" as const),
      x: vent.x,
      y: vent.baseY - vent.height,
      output: vent.activity,
      direction: vent.direction,
      radius: vent.radius
    })),
    ...strataEmitters.map((emitter) => ({
      id: emitter.id,
      kind: emitter.kind === "microStack" ? ("miniVent" as const) : ("fissureHotspot" as const),
      x: emitter.x,
      y: emitter.y ?? 0.78,
      output: emitter.output,
      direction: emitter.direction,
      radius: emitter.spread / 1672
    })),
    ...strataBottomSeeps.map((seep) => ({
      id: seep.id,
      kind: seep.id.includes("subfloor") || seep.id.includes("root") || seep.id.includes("stream") ? ("subfloorStream" as const) : seep.kind === "crackSeep" ? ("fissureLine" as const) : ("diffuseSeep" as const),
      x: seep.x,
      y: seep.y ?? 0.86,
      output: seep.output,
      strength: seep.activity,
      points: seep.x2 !== undefined ? [{ x: seep.x, y: seep.y ?? 0.86 }, { x: seep.x2, y: seep.y2 ?? seep.y ?? 0.86 }] : undefined
    }))
  ]
};
