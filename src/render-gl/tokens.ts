// Visual tokens for the WebGL2 renderer (WP-20). Every look knob lives here.
//
// docs/UPSCALE_PLAN.md section 5: the owner tuned a 2D sketch (1360x766 canvas)
// to these values. The "owner" numbers are the sketch sliders; the derived
// numbers next to them are what the shaders actually use. Change looks here,
// not inside layer code. Lively properties (WP-60) will map onto these.

/** Width of the owner's sketch canvas; sketch pixel sizes scale by worldWidth / this. */
export const SKETCH_WIDTH = 1360;
export const SKETCH_HEIGHT = 766;

// ---------------------------------------------------------------- owner knobs

export const OWNER = {
  glow: 38,
  saturation: 100,
  trails: 83,
  cellSize: 50,
  waterDepthTint: 26,
  ventWarmth: 36
} as const;

// ---------------------------------------------------------------- glow (38)

export const GLOW = {
  /** Cell halo radius = r x this. */
  haloRadiusScale: 2.36,
  /** Additive halo peak alpha (per 1/60 s frame, before trail accumulation). */
  haloPeakAlpha: 0.084,
  /** Membrane stroke (rim) alpha. */
  membraneStrokeAlpha: 0.66,
  /** Bloom intensity on the 0-1 token scale. */
  bloomIntensity: 0.38
} as const;

// ---------------------------------------------------------------- saturation (100)

export const SATURATION = {
  /** Owner slider 100 -> 1.0. */
  value: 1.0,
  /** Sketch formula boost: m + (c - m) * s * 1.4 around the channel mean. */
  boost: 1.4
} as const;

/** Sketch saturation formula `m + (c - m) * s * boost` on 0-1 RGB, in place. */
export function applySaturation(rgb: Float32Array | number[], offset = 0, s: number = SATURATION.value, boost: number = SATURATION.boost): void {
  const r = rgb[offset];
  const g = rgb[offset + 1];
  const b = rgb[offset + 2];
  const m = (r + g + b) / 3;
  const k = s * boost;
  rgb[offset] = clamp01(m + (r - m) * k);
  rgb[offset + 1] = clamp01(m + (g - m) * k);
  rgb[offset + 2] = clamp01(m + (b - m) * k);
}

// ---------------------------------------------------------------- trails (83)

export const TRAILS = {
  /** Owner slider 83. Sketch faded with background alpha 1 - 0.83 * 0.82 ~ 0.32 per frame. */
  owner: 0.83,
  /** Fraction of the entity trail buffer kept per 1/60 s. */
  retainPer60: 0.68,
  /** Fade bias for 8-bit trail targets so faint trails reach zero instead of sticking at 1/255. */
  rgba8FadeBias: 0.6 / 255
} as const;

/** Frame-rate independent trail retain: 0.68 ^ (dt * 60). Applied to entities only. */
export function trailRetain(dtSeconds: number, retainPer60: number = TRAILS.retainPer60): number {
  return Math.pow(retainPer60, clampDt(dtSeconds) * 60);
}

/**
 * Additive contributions (halos, motes) land once per rendered frame and then decay
 * with the trail, so their steady-state brightness is a / (1 - retain). Scaling by
 * this gain keeps that steady state equal to the owner's 60 fps sketch at any frame rate.
 */
export function trailAdditiveGain(dtSeconds: number, retainPer60: number = TRAILS.retainPer60): number {
  return (1 - trailRetain(dtSeconds, retainPer60)) / (1 - retainPer60);
}

/** Over-blended alpha a tuned at 60 fps, re-expressed for one frame of length dt. */
export function frameAlphaExponent(dtSeconds: number): number {
  return clampDt(dtSeconds) * 60;
}

// ---------------------------------------------------------------- cells (size 50)

export const CELLS = {
  /** Owner "cell size 50%" = render at true sim size. Do not enlarge. */
  sizeScale: 1.0,
  /** Fill colour luminance relative to the cell colour (translucent fill at 35%). */
  fillLuminance: 0.35,
  /** Fill coverage alpha (over-blended into the trail buffer). */
  fillAlpha: 0.42,
  /** Nucleus radius as a fraction of the cell radius. */
  nucleusRadius: 0.26,
  nucleusAlpha: 0.55,
  organelleCount: 3,
  organelleRadius: 0.1,
  organelleOrbit: 0.55,
  organelleAlpha: 0.45,
  /** Below this on-screen radius (device px) cells draw halo + rim only. */
  lodRadiusPx: 3,
  /** Rim band width as a fraction of r (at least ~1 device px). */
  rimWidth: 0.12,
  /** Wall: second rim offset (fraction of r) and alpha relative to the main rim. */
  wallRimOffset: 0.24,
  wallRimAlpha: 0.55,
  /** Engulfer spiky rim: spike count and amplitude (fraction of r). */
  spikeCount: 9,
  spikeAmplitude: 0.2,
  /** Energy dims a starving cell down to this fraction. */
  minEnergyBrightness: 0.55,
  /** Flagella: length and beat amplitude (fraction of r), stroke width (world px), alpha. */
  flagellumLength: 1.7,
  flagellumAmplitude: 0.22,
  flagellumWidth: 0.7,
  flagellumAlpha: 0.5,
  /** Beat frequency (Hz) at rest and the extra rate from impulseFlash. */
  flagellumBeatHz: 1.6,
  flagellumFlashBeatHz: 5
} as const;

/**
 * Guild colours (section 5 colour language). The biology does not expose guilds
 * yet (WP-42), so cells.ts uses a proxy: carnivores read as engulfers, the rest as
 * heterotroph/grazers; lineage colour genome varies hue within +-15 deg.
 */
export const GUILD_COLORS = {
  // Pre-boost values: the 1.4x saturation formula is applied on top, so these are kept muted.
  chemolithotroph: [0.82, 0.66, 0.4],
  phototroph: [0.5, 0.76, 0.46],
  heterotroph: [0.44, 0.72, 0.7],
  engulfer: [0.82, 0.44, 0.6],
  parasite: [0.62, 0.54, 0.8]
} as const;

export const LINEAGE = {
  /** Max hue shift from the guild colour, degrees. */
  hueRange: 15,
  /** Lightness variation (+-) from the colour genome brightness. */
  lightnessRange: 0.14
} as const;

// --- cells & particles (WP-53/54) ---

/**
 * Guild palette in bio.guild / enzyme order: 0 graze (heterotroph), 1 chemolith,
 * 2 photo, 3 engulf, 4 osmotroph. Pre-boost values (the 1.4x saturation formula is
 * applied on top). Mixotrophs blend these by sharpened enzyme weights.
 */
export const GUILD_PALETTE: ReadonlyArray<readonly [number, number, number]> = [
  [0.44, 0.72, 0.7], // heterotroph / grazer: cyan-teal
  [0.86, 0.66, 0.36], // chemolithotroph: amber-gold
  [0.5, 0.8, 0.42], // phototroph: green
  [0.86, 0.4, 0.56], // engulfer: magenta-red
  [0.58, 0.54, 0.9] // osmotroph: blue-violet
];

export const GUILD_BLEND = {
  /** Enzyme weights are raised to this power before blending (keeps a clear dominant hue). */
  sharpness: 3,
  /** Per-guild emphasis before sharpening: predators graze too, so engulf is boosted to read as an engulfer. */
  emphasis: [1, 1, 1, 1.35, 1] as const,
  /** Symbiont tint when the symbiont's guild is unknown (warm green). */
  symbiontDefaultRgb: [0.66, 0.84, 0.4] as const
} as const;

/** Small-size cell look: soft glowing body, one-sided rim highlight, visible nucleus. */
export const CELL_LOOK = {
  /** Body fill coverage alpha (per 1/60 s, over-blended). */
  fillAlpha: 0.52,
  /** Body luminance at the centre and at the membrane (x cell colour): a lit, translucent body. */
  fillCenterLum: 0.46,
  fillEdgeLum: 0.22,
  /** Slow per-cell brightness breathing (+-fraction) so resting cells still look alive. */
  breathe: 0.07,
  /** Light direction in world space (screen y down): from above, slightly left. */
  lightDir: [-0.45, -0.89] as const,
  /** Extra body brightness on the lit side (fraction of colour). */
  litSideLum: 0.2,
  /** Rim alpha on the shadowed side as a fraction of the lit side. */
  rimShadowFactor: 0.08,
  /** Nucleus: brightness (x colour, mixed toward white) and minimum radius in device px. */
  nucleusLum: 0.95,
  nucleusWhiteMix: 0.35,
  nucleusAlpha: 0.8,
  nucleusMinPx: 0.75,
  /** Organelle dots (dim). */
  organelleAlpha: 0.32,
  /** Symbionts: up to this many tinted dots, radius and orbit (fraction of r), alpha. */
  symbiontMax: 4,
  symbiontRadius: 0.17,
  symbiontOrbit: 0.48,
  symbiontAlpha: 0.78,
  /** Flagella: beat-amplitude multiplier at zero and full drive (thrust or impulse flash). */
  flagellumIdleAmp: 0.55,
  flagellumDriveAmp: 1.7
} as const;

/** Colony membrane bridges (WP-45 colonies). */
export const COLONY_BRIDGES = {
  /** Bridge drawn only when the centre gap is below (rA + rB) x this. */
  maxGapScale: 1.9,
  /** Neck half-width at the waist as a fraction of the smaller radius. */
  waist: 0.42,
  fillAlpha: 0.5,
  rimAlpha: 0.32
} as const;

/** Detritus (dense food, lysis remains) and settled particles. */
export const DETRITUS = {
  /** Warmer, dimmer specks than food. */
  rgb: [0.62, 0.55, 0.4] as const,
  alpha: 0.15,
  sizeScale: 1.0,
  /** Settled particles are drawn with MAX blending (no pile-up); steady-state brightness. */
  settledFoodRgb: [0.3, 0.52, 0.42] as const,
  settledRgb: [0.36, 0.31, 0.22] as const,
  settledAlpha: 0.3
} as const;

/** Food clouds (merged food masses when food is abundant): very faint soft blobs. */
export const FOOD_CLOUDS = {
  /** Additive peak per 1/60 s (the trail multiplies the steady state by ~3). */
  alpha: 0.010,
  /** Blob radius = cloud radius x this. */
  radiusScale: 1.35,
  plumeRgb: [0.42, 0.78, 0.64] as const,
  sedimentRgb: [0.6, 0.54, 0.4] as const,
  mixedRgb: [0.5, 0.68, 0.54] as const,
  bloomRgb: [0.48, 0.82, 0.48] as const
} as const;

// --- end cells & particles (WP-53/54) ---

// ---------------------------------------------------------------- water (26)

export const WATER = {
  top: hexRgb("#0a1722"),
  mid: hexRgb("#030c14"),
  /** Depth (0 = top, 1 = bottom) of the mid colour stop. */
  midStop: 0.6,
  bottom: hexRgb("#020509"),
  /** God-ray alpha (barely there). Will be modulated by the light field (WP-30). */
  godRayAlpha: 0.007,
  godRayCount: 5,
  /** God-ray drift, world widths per second. */
  godRayDrift: 0.004
} as const;

// ---------------------------------------------------------------- vents (36)

export const VENTS = {
  emberRgb: [230 / 255, 140 / 255, 80 / 255] as const,
  /** Ember glow radius as a fraction of world width (for the strongest vent). */
  emberRadiusFrac: 0.05,
  /** Smallest vents still get this fraction of the full ember radius. */
  emberMinRadiusScale: 0.55,
  emberAlpha: 0.17,
  /** Ember alpha swings +-20% with vent activity / pulses. */
  emberPulse: 0.2,
  /** Hot core at the mouth itself (fraction of mouth radius) and its alpha. */
  mouthCoreScale: 0.9,
  mouthCoreAlpha: 0.1,
  /** Warm tint on the chimney body just under the mouth (added to the mineral colour). */
  throatTint: 0.025,
  chimneyRimAlpha: 0.125
} as const;

// ---------------------------------------------------------------- structures

export const STRUCTURES = {
  /** Dark mineral body colour (sRGB 0-1). */
  mineral: hexRgb("#070a0d"),
  mineralDeep: hexRgb("#020304"),
  /** Procedural noise contrast (+-). */
  noiseContrast: 0.4,
  /** Floor surface rim light (cool) alpha. */
  floorRimAlpha: 0.07,
  floorRimRgb: [0.36, 0.52, 0.6] as const,
  /** Chimney rim light: warm near the mouth, cool lower down. */
  chimneyRimWarmRgb: [0.9, 0.55, 0.32] as const,
  chimneyRimCoolRgb: [0.35, 0.5, 0.58] as const,
  /** Far parallax silhouettes: count per depth, opacity against water, drift px/s. */
  farSilhouettes: [
    { count: 9, heightScale: 0.55, baseY: 0.79, mixToWater: 0.78, drift: 1.5, parallax: 0.006 },
    { count: 7, heightScale: 0.75, baseY: 0.83, mixToWater: 0.6, drift: 2.5, parallax: 0.012 }
  ]
} as const;

// --- environment (WP-50/51/52) ---
// Chemistry haze, plume dye, heat shimmer, sediment, pores, far silhouettes and
// god rays. All alphas are additive linear contributions on top of the water
// (top #0a1722 ~ 0.04/0.09/0.13), so 0.02 is already "second look" territory.

export const CHEMISTRY = {
  /** Byte scales the env.* codec sections use (q = value / scale * 255). Same as ENV_BYTE_SCALES. */
  byteScales: { T: 1.2, R: 1.2, O: 0.6, C: 0.5 },
  /** Ambient temperature (fields default) - only heat above this tints. */
  ambientT: 0.1,
  /** Reductant: faint sulfur-amber haze rising in plumes. */
  reductantRgb: [0.95, 0.66, 0.28] as const,
  reductantAlpha: 0.085,
  /** Oxidant: cool blue wash from above; scales with O so it strengthens over deep time. */
  oxidantRgb: [0.28, 0.52, 0.95] as const,
  oxidantAlpha: 0.06,
  /** Dissolved organic carbon: faint green murk where life is dense. */
  carbonRgb: [0.32, 0.72, 0.42] as const,
  carbonAlpha: 0.05,
  /** Temperature: ember tint near the mouths. */
  heatRgb: [0.9, 0.42, 0.18] as const,
  heatAlpha: 0.09,
  /** Calm zone (left screen strip) haze multiplier. */
  calmScale: 0.7
} as const;

export const PLUME_DYE = {
  /** Dye grid width in texels (height follows the world aspect). */
  width: 320,
  /** World px per sim tick that one flow unit carries solute (env fields' advectionScale). */
  advectionScale: 8,
  /** Sim ticks per second assumed until the measured rate settles. */
  defaultTicksPerSecond: 60,
  /** Dye half-life in seconds (R channel = reductant, G = heat). */
  reductantHalfLife: 7,
  heatHalfLife: 2.4,
  /** Mouth injection per second at activity 1, and the splat radius (fraction of world width). */
  injectRate: 1.6,
  injectRadiusFrac: 0.0065,
  /** Pull toward the coarse sim field per second (keeps the dye honest to the chemistry). */
  envPull: 0.18,
  /** Small-scale curl turbulence speed (world px/s) and feature size (world px). */
  turbulence: 22,
  turbulenceScale: 70,
  /** Hot water rises: extra upward speed (world px/s) per unit of heat dye. */
  buoyancy: 26
} as const;

export const SHIMMER = {
  /** Height of the shimmer region above each mouth (fraction of world height). */
  heightFrac: 0.085,
  /** Half width of the region relative to the ember radius. */
  widthScale: 0.42,
  /** Peak UV displacement in device px at activity 1. */
  amplitudePx: 1.6,
  /** Ripple spatial frequency (cycles per world px) and rise speed (world px/s). */
  frequency: 0.09,
  riseSpeed: 34
} as const;

export const SEDIMENT = {
  /** Mid-tone sediment surface (sRGB 0-1), the dusted layer and the deep floor. */
  surface: hexRgb("#121920"),
  dust: hexRgb("#1b232a"),
  deep: hexRgb("#07090c"),
  /** Depth (world px below the surface, at 720 px world height) of the lit sediment band. */
  bandDepth: 110,
  /** Strata contrast (+-) and boulder relief strength. */
  strataContrast: 0.24,
  boulderRelief: 0.35,
  /** Soft ember spill on the floor around chimney bases: radius (fraction of world width) and alpha. */
  emberSpillRadiusFrac: 0.035,
  emberSpillAlpha: 0.09,
  /** Faint mineral glints: grid cell (world px), density (0-1), alpha. */
  glintCell: 9,
  glintDensity: 0.05,
  glintAlpha: 0.35,
  /** Dark-side chimney rim light relative to the lit side (was 0.65). */
  darkSideRim: 0.82
} as const;

export const PORES = {
  /** generatePoreSites seed (the sim's randomSeed is not in the snapshot). */
  seed: 0x5eed,
  /** Drawn opening radius relative to the pore-site radius; ellipse squash across the wall. */
  openingScale: 0.32,
  squash: 0.5,
  /** Faint inner glow (mineral fluid, about half the pores) and its slow pulse. */
  glowRgb: [0.95, 0.6, 0.32] as const,
  glowAlpha: 0.16,
  /** Occupied pores (WP-31 habitat.poreOccupancy): soft living glow; this many cells = full. */
  occupiedGlowAlpha: 0.16,
  occupiedRgb: [0.45, 0.85, 0.75] as const,
  fullOccupancy: 2,
  pulseHz: 0.08
} as const;

/** WP-31 mats/stromatolites: habitat.mats heightmap (world px per floor bin) drawn as a crust on the seabed. */
export const MATS = {
  /** Heights are quantised to 8 bits over this range (the sim caps growth at 60 px). */
  maxHeightPx: 64,
  /** Dark olive-brown biofilm crust and its opacity. */
  rgb: hexRgb("#151a12"),
  alpha: 0.95,
  /** Faint living sheen along the mat's top surface (additive). */
  sheenRgb: [0.4, 0.62, 0.42] as const,
  sheenAlpha: 0.06
} as const;

export const FAR_FIELD = {
  /** Silhouettes and the distant ridge: darken the water behind them by this much (0-1) per depth. */
  darkness: [0.3, 0.45] as const,
  /** Faint fog-lit top edge on each silhouette (additive, water colour). */
  edgeLight: 0.25,
  /** Distant ridge line base (fraction of world height) per depth and its relief (fraction). */
  ridgeY: [0.6, 0.655] as const,
  ridgeRelief: [0.035, 0.03] as const,
  /** Chimney silhouettes per depth (replaces STRUCTURES.farSilhouettes): base sits on that depth's ridge. */
  silhouettes: [
    { count: 10, heightScale: 0.8, drift: 1.5 },
    { count: 7, heightScale: 1.0, drift: 2.5 }
  ]
} as const;

export const GOD_RAYS = {
  /** Ray colour; alpha is WATER.godRayAlpha x the analytic light L (surfaceLight x dayFactor x exp(-k y/H)). */
  rgb: [0.62, 0.8, 0.86] as const,
  /** L falls fast (k = 4.5); rays use exp(-k * depth * this) so they reach a little deeper than L itself. */
  depthSoftening: 0.55,
  /** Slow caustic flicker amplitude near the surface (0-1). */
  caustic: 0.35
} as const;
// --- end environment (WP-50/51/52) ---

// ---------------------------------------------------------------- food & snow

export const FOOD = {
  /** Dim teal-green motes. */
  rgb: [0.42, 0.8, 0.62] as const,
  denseRgb: [0.38, 0.7, 0.48] as const,
  alpha: 0.19,
  /** Minimum on-screen mote diameter (device px). */
  minSizePx: 1.4,
  sizeScale: 1.2
} as const;

export const MARINE_SNOW = {
  /** Cool grey-blue. */
  rgb: [0.55, 0.64, 0.74] as const,
  far: { countPerMegapixel: 260, size: 1.1, alpha: 0.07, sink: 2.2, flowCoupling: 0.25 },
  near: { countPerMegapixel: 70, size: 2.0, alpha: 0.1, sink: 4.5, flowCoupling: 0.45 },
  /** Flow-field velocities are world px per sim tick; snow advects at this many ticks/s. */
  flowTicksPerSecond: 60,
  /** Upload the flow texture every N rendered frames (the sim refreshes it every 3 ticks). */
  flowUploadEveryFrames: 2
} as const;

// ---------------------------------------------------------------- calm zone

export const CALM_ZONE = {
  /** Left fraction of the screen kept calm for desktop icons. */
  widthFrac: 0.18,
  /** Soft edge width (fraction of screen width). */
  featherFrac: 0.05,
  particleDensity: -0.3,
  bloom: -0.2
} as const;

// ---------------------------------------------------------------- post

export const POST = {
  /** Bright-pass threshold and soft knee (sRGB-space luminance). */
  bloomThreshold: 0.1,
  bloomKnee: 0.12,
  /** Mix of the quarter-res and eighth-res bloom levels. */
  bloomQuarterWeight: 0.6,
  bloomEighthWeight: 0.55,
  /** Vignette: strength at the corners and radius where it starts. */
  vignetteStrength: 0.42,
  vignetteStart: 0.35,
  /** Tonemap shoulder: values above this compress smoothly toward 1. */
  tonemapShoulder: 0.72,
  /** Final grade: gentle lift of the blacks toward the water tint, and gamma. */
  gradeLift: [0.0015, 0.003, 0.005] as const,
  gradeGamma: 1.0,
  /** Ordered dither amplitude (in 1/255 units) to kill banding in the dark gradient. */
  ditherAmplitude: 1.0
} as const;

// --- post & moments (WP-55/56) ---

/**
 * Bloom bright-pass (WP-55), split by source so structures never bloom harshly:
 * entities (the trail buffer: cells, food, moments) bloom from a low threshold;
 * the static scene (ember mouths, rim light, haze) only from a high one, at a
 * reduced weight. Thresholds are max-channel values in the linear working space.
 */
export const BLOOM = {
  entityThreshold: 0.07,
  entityKnee: 0.09,
  sceneThreshold: 0.3,
  sceneKnee: 0.14,
  /** Scene bright-pass contribution relative to entities (0 = entity-only bloom). */
  sceneWeight: 0.4,
  /** Low-power path: quarter-res level only (no eighth-res level); its weight. */
  lowPowerQuarterWeight: 0.95
} as const;

/** Moments (WP-56): subtle, event-driven accents. Alphas are per 1/60 s frame before trail accumulation. */
export const MOMENTS = {
  /** Instance pool size (all kinds) and per-kind live caps. */
  poolSize: 256,
  maxRipples: 48,
  maxFlashes: 16,
  maxMotes: 96,
  maxBlooms: 12,
  maxSparks: 8,
  /** New ripples per rendered frame (divisions can arrive in bursts). */
  maxNewRipplesPerFrame: 4,
  /** Calm zone: moments dim by this much on the left (desktop icons). */
  calmDim: -0.35,
  ripple: { life: 1.1, startScale: 1.3, endScale: 4.2, minRadius: 3, width: 0.055, alpha: 0.05, rgb: [0.62, 0.86, 0.92] as const },
  flash: { life: 0.42, radiusScale: 3.2, minRadius: 6, alpha: 0.2, rgb: [1.0, 0.86, 0.74] as const },
  /** Predation burst of C motes (dissolved organics). */
  motes: { count: 6, life: 1.6, speed: 9, size: 1.1, alpha: 0.12, rgb: [0.86, 0.68, 0.46] as const },
  bloom: { life: 1.8, radiusScale: 6, minRadius: 14, alpha: 0.09, rgb: [0.84, 0.8, 1.0] as const },
  spark: { life: 2.8, radius: 12, alpha: 0.2, rgb: [1.0, 0.66, 0.38] as const },
  /** Milestone: slow global light swell (seconds) and its strength. */
  swell: { rise: 2.5, hold: 1.5, fall: 6, exposure: 0.09, bloom: 0.35 },
  /** Volcanic: low-frequency shake (device px, <= 3) and brief warmth. Duration comes from the event (ticks / 60). */
  volcanic: { shakePx: 2.6, shakeHz: [0.55, 0.9] as const, attack: 0.8, release: 1.6, maxSeconds: 10, warmth: 0.07, warmthSeconds: 5, warmRgb: [1.0, 0.62, 0.36] as const },
  /** Optional slow camera drift (plan section 5): default off. */
  cameraDrift: false
} as const;

/** Wallpaper DOM overlay (WP-48 captions + optional corner readout). */
export const CAPTIONS = {
  fadeInMs: 1600,
  holdMs: 8000,
  fadeOutMs: 2400,
  gapMs: 900,
  maxQueue: 6,
  /** DOM refresh cadence for the readout and milestone polling (<= 2 Hz). */
  pollMs: 500,
  readoutMs: 1000
} as const;
// --- end post & moments (WP-55/56) ---

// ---------------------------------------------------------------- device

export const DEVICE = {
  /** Cap on devicePixelRatio for the backing store. */
  dprCap: 1.5,
  dprCapLowPower: 1.0
} as const;

// ---------------------------------------------------------------- helpers

export function hexRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.replace("#", ""), 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function clampDt(dt: number): number {
  return Number.isFinite(dt) ? Math.min(0.25, Math.max(0, dt)) : 1 / 60;
}

// ---------------------------------------------------------------- runtime look (WP-60)
//
// Lively's Customize panel (and URL params) adjust the owner knobs at runtime.
// applyLook() re-derives the dependent tokens with the same formulas as the sketch
// (section 5) and bumps LOOK_STATE.version so caches (cell colours) refresh.

export const LOOK_STATE = { version: 0 };

export type RuntimeLook = {
  /** 0..1 (owner 0.38) */
  glow: number;
  /** 0..1 (owner 1.0) */
  saturation: number;
  /** 0..1 (owner 0.83) */
  trails: number;
  calmZone: boolean;
};

export function applyLook(look: RuntimeLook): void {
  const glow = clamp01(look.glow);
  const glowTokens = GLOW as unknown as { haloRadiusScale: number; haloPeakAlpha: number; membraneStrokeAlpha: number; bloomIntensity: number };
  glowTokens.haloRadiusScale = 1.6 + 2 * glow;
  glowTokens.haloPeakAlpha = 0.22 * glow;
  glowTokens.membraneStrokeAlpha = 0.55 + 0.3 * glow;
  glowTokens.bloomIntensity = glow;
  (SATURATION as unknown as { value: number }).value = clamp01(look.saturation);
  const trails = clamp01(look.trails);
  const trailTokens = TRAILS as unknown as { owner: number; retainPer60: number };
  trailTokens.owner = trails;
  // Sketch: background faded with alpha 1 - t * 0.82 per frame, i.e. keep t * 0.82.
  trailTokens.retainPer60 = Math.min(0.95, trails * 0.82);
  const calm = CALM_ZONE as unknown as { particleDensity: number; bloom: number };
  calm.particleDensity = look.calmZone ? -0.3 : 0;
  calm.bloom = look.calmZone ? -0.2 : 0;
  LOOK_STATE.version += 1;
}