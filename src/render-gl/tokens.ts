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

/**
 * Each guild owns a family of hues (degrees, in bio.guild order: graze, chemolith,
 * photo, engulf, osmotroph). The families do not overlap, so guild reads at a glance;
 * lineage picks the place inside the family. Chosen for the abyss: sea-green to azure,
 * ember to gold, lime to emerald, magenta to crimson, indigo to purple.
 */
export const GUILD_HUES: ReadonlyArray<readonly [number, number]> = [
  [168, 214],
  [30, 54],
  [84, 138],
  [308, 358],
  [236, 286]
];

export const LINEAGE = {
  /** Kept for the legacy 2D sketch mapping (max hue shift, degrees). */
  hueRange: 15,
  /** How strongly the colour genome's drift from white moves a lineage (tanh gain on a 0-1 channel difference). */
  genomeGain: 11,
  /** Shares of a guild's hue range moved by the genome drift and by the per-species offset. */
  genomeShare: 0.7,
  speciesShare: 0.75,
  /** Pre-boost lightness and saturation (the 1.4x saturation formula is applied on top) and their lineage ranges (+-). */
  lightness: 0.54,
  lightnessRange: 0.12,
  saturation: 0.52,
  saturationRange: 0.1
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

/**
 * How evolved terrain traits read (src/world/cellPose.ts). A buried cell is seen
 * through the silt: darker, tinted toward the mud, its glow mostly smothered. A
 * cell holding rock with a holdfast stands on a short tapered stalk with a
 * flared foot pressed to the surface.
 */
export const CELL_POSE = {
  /** Buried: share of the cell's own colour kept, and the silt colour mixed in. */
  buriedKeep: 0.34,
  buriedSilt: [0.5, 0.42, 0.32] as const,
  buriedSiltMix: 0.16,
  /** Buried: energy (brightness and halo) scale. */
  buriedEnergy: 0.45,
  /** Stalk: radius where it leaves the body and at the foot, as fractions of the cell radius. */
  stalkNeck: 0.34,
  stalkFoot: 0.8,
  /** The foot sits this far into the rock (world px), so no seam shows at the surface. */
  stalkEmbed: 1.2,
  /** Flagellum length (x the full length) at the weakest force: a short stub, a filopodium. */
  filopodiumLength: 0.3,
  /** Stalk colour: the cell's colour, slightly brightened so the 2 px stalk reads against rock. */
  stalkLum: 1.05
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
  /** The 2D sketch's god-ray values (alpha, count, drift). The shafts are now drawn from WATER_LIGHT; kept as the record of the sketch. */
  godRayAlpha: 0.007,
  godRayCount: 5,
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
  /** The first pass's throat tint; the wall under a mouth is now lit by CHIMNEYS.throatGlow. */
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

// --- terrarium terrain look ---
// The solid terrain reads as four materials lit from above (where the sky map says
// light arrives) and from the smokers (baked warm light map). Colours are the rock
// as seen under neutral light; the light terms multiply them, so the scene stays
// dark wherever nothing lights it.

/** World-build-time bake (terrainMaps.ts). Lengths are fractions of the world width unless noted. */
export const TERRAIN_BAKE = {
  /** Smoker light: reach of the mouth lamp and of the glow at the chimney foot, and the foot's relative strength. */
  mouthLightRadius: 0.05,
  baseLightRadius: 0.032,
  baseLightStrength: 0.7,
  /** Warm light is kept only this far into the rock from its surface. */
  lightBand: 0.06,
  /** Sulfide staining: sideways reach from each smoker, and its e-folding depth into the crust (fraction of world height). */
  sulfideReach: 0.05,
  sulfideDepth: 0.14,
  /** Carbonate crust e-folding depth (fraction of world height). */
  carbonateDepth: 0.2,
  /** Glowing-fissure zones: reach around seeps and smoker feet; distances below the source are scaled by this (cracks run down). */
  fissureReach: 0.034,
  fissureDepthStretch: 0.55,
  diffuseFissureStrength: 0.55,
  /** Neighbourhood radius of the openness (ambient and contact shadow) map. */
  opennessRadius: 0.02,
  /** How far light from above reaches down into the rock below a top surface (e-folding). */
  sunDepth: 0.026
} as const;

export const TERRAIN = {
  /** Pillow basalt (shelf, cliff, walls): surface tone and the deep interior. */
  basalt: hexRgb("#111922"),
  basaltDeep: hexRgb("#0a0e14"),
  /** Pillow lobes: size (reference px), dome relief (+-), seam darkness (0-1). */
  pillowSize: 30,
  pillowRelief: 0.55,
  pillowSeam: 0.5,
  /** Sulfide mound: dark matrix, rust and ochre staining, sulphur-yellow crust specks. */
  sulfideDark: hexRgb("#120e0c"),
  sulfideRust: hexRgb("#4a2410"),
  sulfideOchre: hexRgb("#5c4316"),
  sulfideYellow: hexRgb("#8a7424"),
  /** Carbonate (alkaline terrace, flange): pale crust and its blue-grey shade. */
  carbonate: hexRgb("#48545b"),
  carbonateShade: hexRgb("#18212a"),
  /** Soft sediment: silt at the seabed surface and the darker, organic-rich mud at the bottom of the layer. */
  silt: hexRgb("#303234"),
  siltDeep: hexRgb("#191a17"),
  /** Lamina contrast (+-) and thickness (reference px). */
  siltLamina: 0.42,
  siltLaminaPx: 1.5,
  /** Depth (reference px) over which the lit surface band fades into the interior. */
  bandDepth: 58,
  /** Ambient light on rock (multiplies the rock colour) and how much of it survives where no sky is visible. */
  ambient: [0.8, 0.9, 1.0] as const,
  shadeFloor: 0.5,
  /** Light from above on surfaces that face up: colour, strength at the surface (x surfaceLight x dayFactor x exp(-k depth) x sky). */
  sunRgb: [0.5, 0.78, 0.9] as const,
  sunStrength: 13,
  /** Rock light reaches a little deeper than the sim's own L (same softening idea as the god rays). */
  sunDepthSoftening: 0.62,
  /** Undersides keep this fraction of the light; enclosed corners lose up to this much (contact shadow). */
  undersideLight: 0.4,
  contactShadow: 0.6,
  /** Smoker light on rock (x VENTS.emberRgb). */
  warmStrength: 3.4,
  /** Slow caustic shimmer on lit tops: strength (x sun light) and feature size (reference px). */
  causticStrength: 0.9,
  causticScale: 13,
  /** Glowing seams in the crust near vents and seeps: hot and cold colours, seam width (cell units), peak strength. */
  fissureWarmRgb: [1.0, 0.42, 0.12] as const,
  fissureCoolRgb: [0.3, 0.95, 0.72] as const,
  fissureWidth: 0.05,
  fissureStrength: 0.9,
  /** Rim light along the rock outline (x the local light colour). */
  rimAlpha: 0.11
} as const;
/** Chimney walls. Smokers are dark sulfide with rust and ochre growth bands; alkaline towers are pale carbonate. */
export const CHIMNEYS = {
  smokerBody: hexRgb("#090a0d"),
  smokerBand: hexRgb("#1c130e"),
  smokerCrust: hexRgb("#3b3119"),
  /** Staining is heaviest on the young top of the chimney; e-folding distance below the mouth (reference px). */
  stainReach: 170,
  towerBody: hexRgb("#66747c"),
  towerShade: hexRgb("#1d2832"),
  /** Ember light on the wall under a smoker's mouth: strength and reach (in mouth half-widths). */
  throatGlow: 0.3,
  throatReach: 2.6,
  /** Hot core at a smoker's mouth (added to the ember colour). */
  mouthCoreRgb: [1.0, 0.8, 0.52] as const
} as const;

/** Alkaline vents: warm, clear fluid. A cool shimmering haze instead of an ember and smoke. */
export const ALKALINE = {
  hazeRgb: [0.5, 0.84, 0.96] as const,
  /** Mouth glow relative to a smoker's ember (alpha) and core. */
  glowScale: 0.5,
  coreScale: 0.35,
  /** Haze dye: injection per second at activity 1, half-life (s), alpha when drawn. */
  hazeInject: 1.3,
  hazeHalfLife: 4.5,
  hazeAlpha: 0.075
} as const;

/** Black-smoker plumes: a dark billowing smoke carried by the plume dye, lit from the mouth below. */
export const SMOKE = {
  /** Smoke dye: injection per second at activity 1 and half-life (s). */
  inject: 1.8,
  halfLife: 9,
  /** Old smoke (sooty blue-grey, just lighter than the water) and fresh smoke in the ember light. */
  coolRgb: [0.045, 0.052, 0.064] as const,
  litRgb: [0.27, 0.115, 0.045] as const,
  /** How strongly the baked smoker light (terrainMaps light map) lights the smoke, and the share lit by its own heat. */
  litGain: 1,
  heatLit: 0.12,
  /** Optical density per unit dye, and how much of the scene behind full smoke is hidden. */
  density: 2.2,
  absorb: 0.72,
  /** Billows per world width, and how fast the billow pattern rolls upward (pattern units per second). */
  billowScale: 30,
  billowRise: 0.16
} as const;
/**
 * Seeps and secondary emitters (layers/seeps.ts): small glows on the rock and streams of
 * rising motes. Lengths are reference px (1280-wide world) unless noted; alphas are additive.
 */
export const SEEPS = {
  /** Cold methane seeps, warm sediment-hosted vents, cracks and stacks on the smoker mound, pores on alkaline towers, diffuse bands. */
  coldRgb: [0.62, 0.84, 1.0] as const,
  sedimentVentRgb: [1.0, 0.68, 0.36] as const,
  hotRgb: [1.0, 0.52, 0.2] as const,
  alkalineRgb: [0.55, 0.9, 0.95] as const,
  bandRgb: [0.4, 0.86, 0.66] as const,
  /** Crack seeps: glow spacing along the crack, alpha, motes per px of crack, rise (fraction of world height). */
  crackGlowSpacing: 13,
  crackAlpha: 0.22,
  crackMotesPerPx: 0.7,
  crackRise: 0.13,
  /** Micro seeps and sediment vents. */
  microAlpha: 0.26,
  microMotes: 16,
  microRise: 0.11,
  sedimentVentRise: 0.15,
  /** Diffuse bands and diffuse seeps: wide and faint. */
  bandGlowSpacing: 34,
  bandGlowHeight: 7,
  bandAlpha: 0.075,
  bandMotesPerPx: 0.07,
  bandRise: 0.07,
  diffuseMotes: 8,
  /** Side pores on chimney walls (they flare now and then) and the crack at each chimney foot. */
  poreGlowRadius: 5,
  poreAlpha: 0.3,
  baseCrackAlpha: 0.2,
  baseCrackMotes: 5,
  baseCrackRise: 0.05,
  /** Micro-stacks: mineral colour and the glow at the tip. */
  stackRgb: [0.06, 0.05, 0.045] as const,
  stackTipAlpha: 0.9,
  /** Motes: climbs per second, size, sideways wobble, alpha. */
  moteCyclesPerSecond: 0.11,
  moteSize: 2.4,
  moteWobble: 3.5,
  moteAlpha: 0.8
} as const;
// --- end terrarium terrain look ---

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
  sheenAlpha: 0.06,
  /**
   * Evolution v4 banded stromatolites (terrain worlds): each layer takes a dark shade of the
   * colour of the species that built it (bandShade x colour, mixed in at bandTint), with a thin
   * darker line where one layer ends and the next begins.
   */
  bandTint: 0.6,
  bandShade: 0.4,
  bandLine: 0.55,
  bandLinePx: 0.9
} as const;

export const FAR_FIELD = {
  /** Silhouettes and the distant ridge: darken the water behind them by this much (0-1) per depth. */
  darkness: [0.3, 0.45] as const,
  /** Worlds with solid terrain have their own foreground: the far field there keeps only this share of its darkness. */
  terrainScale: 0.3,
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

/**
 * Light and volume in the water. Everything here is multiplied by the sim's light
 * (surfaceLight x dayFactor x exp(-k depth)) and by the terrain's sky map, so it is
 * gone at night and under rock.
 */
export const WATER_LIGHT = {
  /** In-scattered light from above: colour and alpha at the surface. */
  scatterRgb: [0.1, 0.36, 0.5] as const,
  scatterAlpha: 0.2,
  /** Water under ledges and roofs keeps this fraction of its colour (cave, roofed trench). */
  shade: 0.42,
  /** Light shafts: alpha (x GOD_RAYS.rgb), slant (world heights of sideways travel per height of depth), bands per world height, drift per second. */
  shaftAlpha: 0.2,
  shaftSlant: 0.3,
  shaftBands: 4.6,
  shaftDrift: 0.012,
  /** Shafts on the side away from the sunlit shelf keep this fraction. */
  shaftFarSide: 0.4,
  /** Slow drifting turbidity in the lit volume (+- fraction). */
  turbidity: 0.32
} as const;

export const GOD_RAYS = {
  /** Shaft colour; alpha is WATER_LIGHT.shaftAlpha x the analytic light L (surfaceLight x dayFactor x exp(-k y/H)). */
  rgb: [0.62, 0.8, 0.86] as const,
  /** L falls fast (k = 4.5); rays use exp(-k * depth * this) so they reach a little deeper than L itself. */
  depthSoftening: 0.55,
  /** Unused since the shafts moved to WATER_LIGHT (caustics are drawn on lit rock: TERRAIN.causticStrength). */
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
  poolSize: 384,
  maxRipples: 48,
  maxFlashes: 16,
  maxMotes: 96,
  maxBlooms: 12,
  maxSparks: 8,
  maxBurstRings: 16,
  maxVirions: 96,
  maxBridgeDots: 60,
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
  /** Evolution v4: a virus-infected cell bursts: a bright lime ring and a spray of virions. */
  virusRing: { life: 1.5, startScale: 0.9, endScale: 7, minRadius: 4, alpha: 0.5, rgb: [0.66, 1.0, 0.5] as const },
  virions: { count: 12, life: 2.4, speed: 16, size: 1.5, alpha: 0.5, rgb: [0.78, 1.0, 0.6] as const },
  /** Evolution v4: a plasmid crossing to a touching cell: a short gold thread of dots between them. */
  plasmid: { dots: 5, life: 1.1, size: 0.9, alpha: 0.5, rgb: [1.0, 0.82, 0.42] as const },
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
  readoutMs: 1000,
  /** The wallpaper's name in the top-left corner: first shown this long after start, held, then again every titleEveryMs. */
  titleText: "Abyss",
  titleFirstMs: 2500,
  titleHoldMs: 14000,
  titleEveryMs: 20 * 60_000
} as const;
// --- end post & moments (WP-55/56) ---

// ---------------------------------------------------------------- device

export const DEVICE = {
  /** Cap on devicePixelRatio for the backing store. */
  dprCap: 1.5,
  dprCapLowPower: 1.0
} as const;

/**
 * Live render scale (lab pane "Rendering"): the drawing buffer is the screen's own
 * resolution (devicePixelRatio, capped by DEVICE) times `resolution`. Below 1 the whole
 * picture is drawn at fewer pixels and stretched to the screen: cheaper, softer.
 * The frame graph re-reads it every frame, so a change takes effect on the next frame.
 */
export const RENDER_SCALE = {
  resolution: 1,
  minResolution: 0.3,
  maxResolution: 1
};

// ---------------------------------------------------------------- magnifier

/**
 * Magnifier lens (the original Canvas2D renderer's magnifier, rebuilt in WebGL): a
 * circle in which food and cells are drawn again at `zoom` x, always in full detail,
 * over the scene behind them. Radius and zoom are live (lab pane); the rest are looks.
 */
export const LENS = {
  /** Lens radius in CSS px (original 132), never more than 20% of the width or 24% of the height. */
  radius: 132,
  minRadius: 70,
  maxRadius: 260,
  /** Magnification (original 4.4). */
  zoom: 4.4,
  minZoom: 2,
  maxZoom: 10,
  /** At most this many cells are drawn inside the lens when the screen is in a cheaper tier (original 900). */
  maxCells: 900,
  /**
   * Inside the lens nothing has trails, so each element is drawn once at its steady-state
   * strength: additive glow x 1 / (1 - retain) and over-blended alpha with this exponent
   * (0.42 fill reaches ~0.66, close to its ~0.69 steady state in the trail).
   */
  alphaExponent: 2,
  /** Glass tint inside the lens (added, linear) and how much the edge darkens. */
  tintRgb: [0.003, 0.01, 0.011] as const,
  edgeDarken: 0.2,
  /**
   * The original lens's glass: a dark teal radial fill (rgb, alpha at the centre, 58% out
   * and the edge) laid over the magnified scene, which is soft at this zoom. `backdrop`
   * scales the fill (1 = the original's opacity, 0 = the bare magnified scene).
   */
  fillCenter: [0.071, 0.247, 0.267, 0.74] as const,
  fillMid: [0.02, 0.094, 0.122, 0.7] as const,
  fillEdge: [0.004, 0.035, 0.055, 0.84] as const,
  backdrop: 0.85,
  /** Rim: a thin bright ring at the edge and a faint outer glow out to radius x rimOuter. */
  rimRgb: [0.886, 1.0, 0.988] as const,
  rimAlpha: 0.72,
  rimWidthPx: 1.3,
  rimOuter: 1.08,
  rimGlowRgb: [0.43, 0.96, 0.85] as const,
  rimGlowAlpha: 0.22,
  /** Crosshair at the centre (half length in CSS px, alpha). */
  crossPx: 10,
  crossAlpha: 0.24
};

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

/**
 * Cell level of detail by population, the original renderer's scaling scheme:
 * full membranes up to `detailedLimit` cells, simple discs up to `simpleLimit`,
 * and beyond that every cell as a few pixels in one low-resolution buffer.
 * Mutable on purpose: the lab pane and URL parameters change it while running.
 */
export const CELL_LOD = {
  detailedLimit: 1200,
  simpleLimit: 4000,
  /** Longest side (device px) of the dense-field buffer; the screen is drawn from it by nearest-neighbour upscale. */
  denseBufferLongestSide: 980,
  /** The dense buffer is never smaller than this fraction of the screen (original clamp 0.44..1). */
  denseMinScale: 0.44,
  /** Opacity of the dense field when it is painted over the scene (original globalAlpha 0.92). */
  denseAlpha: 0.92,
  /** Dense body pixel alpha: plain cells and cells with a feature (movement / predator), per 1/60 s. */
  denseBodyAlpha: 0.52,
  denseFeatureAlpha: 0.65,
  /** A tier is left downward only below limit x this (no flicker at the boundary). */
  hysteresis: 0.9,
  /** Cross-fade between tiers, seconds. */
  fadeSeconds: 0.35
};

/**
 * URL overrides for the tier limits: ?detailLimit=N&simpleLimit=M (integers, 0 allowed).
 * `?detailLimit=0` forces the simple tier, `?detailLimit=0&simpleLimit=0` the dense one.
 * `denseSide=N` sets the dense buffer's longest side and `lodFade=S` the cross-fade in
 * seconds (0 = hard switch). Returns true when anything changed.
 */
export function applyCellLodParams(params: URLSearchParams): boolean {
  const integer = (key: string, min: number, max: number): number | null => {
    const raw = params.get(key);
    if (raw === null || raw.trim() === "") return null;
    const value = Number(raw);
    return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : null;
  };
  const detailed = integer("detailLimit", 0, 1_000_000);
  const simple = integer("simpleLimit", 0, 1_000_000);
  const side = integer("denseSide", 64, 8192);
  if (detailed !== null) CELL_LOD.detailedLimit = detailed;
  if (simple !== null) CELL_LOD.simpleLimit = simple;
  if (side !== null) CELL_LOD.denseBufferLongestSide = side;
  const fadeRaw = params.get("lodFade");
  const fade = fadeRaw === null || fadeRaw.trim() === "" ? Number.NaN : Number(fadeRaw);
  if (Number.isFinite(fade)) CELL_LOD.fadeSeconds = Math.min(60, Math.max(0, fade));
  return detailed !== null || simple !== null || side !== null || Number.isFinite(fade);
}

// Read once at load (the wallpaper page's own look-parameter parsing lives outside the renderer).
try {
  if (typeof location !== "undefined") applyCellLodParams(new URLSearchParams(location.search));
} catch {
  // Not a page (tests, tools): keep the defaults.
}
