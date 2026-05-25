import type { HabitatZone } from "../../abiogenesis/state";
import type {
  EnvironmentBottomSeepSpec,
  EnvironmentFoodEmitterSpec,
  EnvironmentVariantDefinition,
  EnvironmentVentSpec
} from "../deepSeaVentVisuals/environment";

const up = -Math.PI / 2;

export type ImageEnvironmentAnchorKind = "mainVent" | "miniVent" | "ventPore" | "fissureHotspot" | "fissureLine" | "diffuseSeep";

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
