// Structures (WP-51) and far parallax silhouettes (WP-50).
//
// Everything here comes from the world geometry (src/world, never from images) and is
// rebuilt once per world size (invariant 2):
//   "farSilhouettes"  two depths of distant ridges with chimney silhouettes on
//                     them, fogged toward the water colour (darker than the water
//                     so they read, with a faint fog-lit top edge), drifting
//                     slowly per depth for parallax.
//   "structures"      chimneys (dark mineral, irregular eroded mouth spires carved
//                     inside the physics outline, warm throat, rim light on both
//                     sides), chimney micropores from generatePoreSites (tiny dark
//                     openings with a faint mineral glow), the seabed (mid-tone
//                     sediment surface: dusted top, strata, boulder relief and
//                     alcove hollows from CLASSIC_TERRAIN_FEATURES, faint mineral
//                     glints, soft ember spill around chimney bases), ember mouths
//                     pulsing with vent activity, and finally a heat-shimmer
//                     refraction of the scene just above the active mouths.
//
// Worlds with solid terrain (terrarium) draw the terrain instead of the seabed mesh:
// one quad shaded from the terrain's signed distance field plus the baked maps of
// terrainMaps.ts. It reads as four materials (pillow basalt, a sulfide mound stained
// rust and ochre, pale carbonate, and a laminated silt layer exactly sedimentDepth(x)
// thick), lit from above where the sky map allows and by the smokers' baked light,
// with caustics on lit tops, contact shadow in corners and glowing seams near vents
// and seeps. Smoker chimneys are dark banded sulfide with an ember mouth; alkaline
// towers are pale carbonate with a cool haze. Seeps and emitters are in seeps.ts,
// smoke in chemistry.ts.
//
// WP-31 hooks (mats, stromatolites, pore occupancy) are live but fed zeros:
//   - Mat heightmap: `updateMats()` reads `codec.find("habitat.mat")` (u8, any
//     length, 255 = MATS.maxHeightPx) or `source.habitat.matHeight` (0-1 floats)
//     and uploads a 1-D texture; the floor mesh already extends MATS.maxHeightPx
//     above the seabed and the floor shader raises its surface by the mat height
//     and tints the raised band as biofilm. Stromatolites are the same heightmap
//     growing slowly; give them a second channel if they need their own look.
//   - Pore occupancy: `updatePoreOccupancy()` reads `codec.find("habitat.pores")`
//     (u8 per generatePoreSites index, 255 = full) or `source.habitat.poreOccupancy`;
//     occupied pores glow teal instead of mineral amber.
import type { EnvironmentVentSpec } from "../../variants/deepSeaVentVisuals/environment";
import { MAT_MAX_BANDS } from "../../abiogenesis/env/habitat";
import { CLASSIC_TERRAIN_FEATURES, classicFloorY, floorPolyline } from "../../world/classicGeometry";
import {
  geometryChimneyPoint,
  geometryPoreSites,
  geometryVentChemistry,
  geometryVentSpecs,
  isTerrarium,
  type Terrain
} from "../../world/worldGeometry";
import type { FrameInputs } from "../frameInputs";
import type { Pass, RenderContext, RenderLayer } from "../frameGraph";
import {
  GLSL_NOISE,
  GLSL_WORLD_TO_CLIP,
  DynamicBuffer,
  bindTarget,
  bindTexture,
  createBuffer,
  createProgram,
  createRenderTarget,
  createVertexArray,
  deleteProgram,
  deleteRenderTarget,
  type Program,
  type RenderTarget
} from "../gl";
import { terrainMapsFor } from "../terrainMaps";
import { ALKALINE, CHIMNEYS, FAR_FIELD, MATS, PORES, SEDIMENT, SHIMMER, STRUCTURES, TERRAIN, VENTS, WATER } from "../tokens";
import { readEnvLight, type EnvLight } from "./envSource";

const CHIMNEY_SAMPLES = 18;
const VERTEX_FLOATS = 10;
const MAX_FEATURES = 8;
const MAX_SPILL = 12;
/** Sketch/reference world width: noise sizes are tuned in these px and scale with the world. */
const REFERENCE_WIDTH = 1280;

// Vertex: aPos (world px)
//   aShape = (kind, side -1..1, u 0..1 mouth->base, halfWidth px | floor/ridge: depth below surface px)
//   aExtra = (chimney height px, openings | depth index, darkness, drift px)
// kind 0 = floor, 1 = chimney, 2 = far silhouette chimney, 3 = far ridge.
const SOLID_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 aShape;
layout(location = 2) in vec4 aExtra;
uniform vec2 uWorld;
uniform float uTime;
out vec2 vWorld;
out vec2 vRest;
out vec4 vShape;
out vec4 vExtra;
${GLSL_WORLD_TO_CLIP}
void main() {
  vec2 p = aPos;
  // Far layers drift as a whole (one phase per depth), so chimneys stay on their ridge.
  if (aShape.x > 1.5) p.x += sin(uTime * 0.021 + aExtra.w * 0.37) * aExtra.w;
  vWorld = p;
  vRest = aPos;
  vShape = aShape;
  vExtra = aExtra;
  gl_Position = worldToClip(p);
}`;

// Glints and ember spill, shared by the seabed mesh and the terrain pass (both define vRest).
const GLSL_GLINT = `
// Tiny twinkling mineral glints on a jittered grid (p in reference px).
float glint(vec2 p) {
  vec2 cell = floor(p / uGlint.x);
  float h = hash12(cell + 0.37);
  if (h > uGlint.y) return 0.0;
  vec2 c = (cell + 0.2 + 0.6 * vec2(hash12(cell + 11.1), hash12(cell + 23.7))) * uGlint.x;
  vec2 d = (p - c) / max(0.3, 0.8 * uPx / uScale);
  float tw = 0.5 + 0.5 * sin(uTime * (0.2 + h * 7.0) + h * 61.0);
  tw *= tw;
  return exp(-dot(d, d)) * tw * tw;
}

`;

const GLSL_GLINT_SPILL = `${GLSL_GLINT}
// Soft ember light from the vents spilling onto the floor and chimney feet.
float emberSpill() {
  float spill = 0.0;
  for (int i = 0; i < ${MAX_SPILL}; i++) {
    if (i >= uSpillCount) break;
    vec4 sp = uSpill[i];
    vec2 d = (vRest - sp.xy) / sp.z;
    d.y *= 1.5;
    spill += sp.w * exp(-dot(d, d));
  }
  return spill;
}
`;

const SOLID_FS = `#version 300 es
precision highp float;
in vec2 vWorld;
in vec2 vRest;
in vec4 vShape;
in vec4 vExtra;
uniform vec2 uWorld;
uniform float uPx;
uniform float uScale;
uniform float uTime;
uniform vec3 uMineral;
uniform float uNoise;
uniform vec3 uFloorRim;
uniform float uFloorRimAlpha;
uniform vec3 uRimWarm;
uniform vec3 uRimCool;
uniform float uChimneyRimAlpha;
uniform float uDarkSide;
uniform vec3 uEmber;
uniform float uThroat;
uniform vec3 uWaterTop;
uniform vec3 uWaterMid;
uniform vec3 uWaterBottom;
uniform float uWaterMidStop;
uniform vec3 uSurface;
uniform vec3 uDust;
uniform vec3 uDeep;
uniform float uBand;
uniform float uStrata;
uniform float uRelief;
uniform vec4 uFeatures[${MAX_FEATURES}];
uniform vec2 uFeatureInfo[${MAX_FEATURES}];
uniform int uFeatureCount;
uniform vec4 uSpill[${MAX_SPILL}];
uniform int uSpillCount;
uniform float uSpillAlpha;
uniform vec3 uGlint;
uniform float uFarEdge;
uniform float uFarDark;
uniform vec3 uSmokerBody;
uniform vec3 uSmokerBand;
uniform vec3 uSmokerCrust;
uniform vec3 uTowerBody;
uniform vec3 uTowerShade;
uniform vec2 uChimney;     // stain reach (reference px), throat reach (mouth half-widths)
uniform sampler2D uMat;
uniform float uMatMax;
uniform float uMatSpan;
uniform vec3 uMatColor;
uniform vec3 uMatSheen;
uniform float uMatAlpha;
out vec4 outColor;
${GLSL_NOISE}
vec3 water(float depth) {
  if (depth < uWaterMidStop) return mix(uWaterTop, uWaterMid, smoothstep(0.0, uWaterMidStop, depth));
  return mix(uWaterMid, uWaterBottom, smoothstep(uWaterMidStop, 1.0, depth));
}

// Chimney coverage: wall erosion plus irregular spires at the mouth (about one per
// opening, varying in width, height and spacing). Returns (coverage, px to the carved edge).
vec2 chimneyMask(float side, float u, float halfWidth, float heightPx, float openings, float seed) {
  float s = uScale;
  float toWall = (1.0 - abs(side)) * halfWidth;
  float wallNoise = fbm(vec2(vRest.y / (7.0 * s), sign(side) * 3.1 + seed));
  float erode = max(0.0, wallNoise - 0.42) * halfWidth * 0.5 + max(0.0, valueNoise(vec2(vRest.y / (2.5 * s), seed + side)) - 0.6) * 2.0 * s;
  float wallDist = toWall - erode;
  float toTop = u * heightPx;
  float n = max(1.0, openings);
  float across = (side * 0.5 + 0.5) * n;
  across += (valueNoise(vec2(across * 1.7 + seed * 5.0, seed)) - 0.5) * 0.8;
  across += toTop / max(1.0, halfWidth) * 0.12 * (hash12(vec2(seed, 3.3)) - 0.5);
  float idx = floor(across);
  float cell = fract(across) - 0.5;
  float hA = hash12(vec2(idx, seed));
  float hB = hash12(vec2(idx + 7.0, seed * 1.9));
  float spire = 1.0 - smoothstep(0.05 + 0.16 * hB, 0.5, abs(cell));
  float topNoise = fbm(vec2(vRest.x / (5.0 * s), seed * 1.3));
  float jag = valueNoise(vec2(vRest.x / (1.6 * s), seed * 2.7));
  float carve = (1.0 - spire) * halfWidth * (0.35 + 0.45 * hB) + hA * halfWidth * 0.55 + topNoise * halfWidth * 0.25 + jag * halfWidth * 0.1;
  float topDist = toTop - carve;
  float d = min(wallDist, topDist);
  return vec2(smoothstep(0.0, uPx, d), d);
}

${GLSL_GLINT_SPILL}

// Boulder relief (lit from above-left) and alcove hollows; returns a shade offset.
float terrainRelief() {
  float shade = 0.0;
  // One shared outline jitter so boulders are lumpy, not perfect ellipses.
  vec2 jitter = (vec2(valueNoise(vRest / (11.0 * uScale) + 3.1), valueNoise(vRest / (11.0 * uScale) + 7.7)) - 0.5) * 0.28;
  for (int i = 0; i < ${MAX_FEATURES}; i++) {
    if (i >= uFeatureCount) break;
    vec4 f = uFeatures[i];
    vec2 info = uFeatureInfo[i];
    vec2 d = vRest - f.xy;
    float c = cos(info.x);
    float sn = sin(info.x);
    vec2 l = vec2(c * d.x + sn * d.y, -sn * d.x + c * d.y) / f.zw + jitter;
    float e = length(l);
    if (e >= 1.0) continue;
    if (info.y > 0.0) {
      vec3 nrm = normalize(vec3(l, sqrt(max(0.0, 1.0 - e * e)) * 1.1));
      float lit = dot(nrm, normalize(vec3(-0.45, -0.8, 0.5)));
      // Dome lit from above-left, a soft contact shadow at the foot (no hard outline).
      shade += uRelief * ((lit - 0.3) * smoothstep(1.0, 0.7, e) - 0.3 * smoothstep(0.6, 0.95, e) * (1.0 - smoothstep(0.95, 1.0, e)));
    } else {
      shade -= uRelief * 0.7 * (1.0 - e * e) * (1.0 - e * e);
    }
  }
  return shade;
}

void main() {
  float kind = vShape.x;
  float s = uScale;
  vec2 p = vRest / s;
  if (kind > 1.5) {
    // Far field: darker than the water behind it, fogged, with a faint fog-lit top edge.
    float cov;
    float edge;
    if (kind > 2.5) {
      float crest = valueNoise(vec2(p.x / 14.0, vExtra.y * 5.1)) * 0.65 + valueNoise(vec2(p.x / 5.0, vExtra.y * 3.3)) * 0.35;
      float below = vShape.w - (crest - 0.4) * 4.0 * s;
      cov = smoothstep(0.0, uPx, below);
      edge = max(below, 0.0);
    } else {
      vec2 mask = chimneyMask(vShape.y, vShape.z, vShape.w, vExtra.x, vExtra.y, vExtra.y * 7.3 + vRest.x * 0.01);
      cov = mask.x;
      edge = max(mask.y, 0.0);
    }
    if (cov <= 0.0) discard;
    vec3 w = water(vWorld.y / uWorld.y);
    float tone = 1.0 + 0.35 * (valueNoise(p / 40.0 + vExtra.w) - 0.5);
    if (uFarDark < 0.999) {
      // Worlds with solid terrain: only darken what is behind, so cave and trench shade survive.
      outColor = vec4(vec3(0.0), cov * vExtra.z * tone * uFarDark);
      return;
    }
    vec3 c = w * (1.0 - vExtra.z * tone);
    c += w * uFarEdge * exp(-edge / (2.5 * s));
    outColor = vec4(c, cov);
    return;
  }
  float grain = valueNoise(p / 3.5) - 0.5;
  if (kind < 0.5) {
    // Seabed. vShape.w = depth below the classic surface (negative in the mat band above it).
    float mat = texture(uMat, vec2(vRest.x / uMatSpan, 0.5)).r * uMatMax;
    // Crusty edge noise only matters near the surface (saves 4 noise lookups below it).
    float crust = vShape.w < 12.0 * s ? fbm(vec2(p.x / 9.0, 3.7)) : 0.35;
    float below = vShape.w + mat - (crust - 0.35) * 3.0 * s;
    float coverage = smoothstep(0.0, uPx, below);
    if (coverage <= 0.0) discard;
    float b = max(below, 0.0) / s;
    float band = exp(-b / uBand);
    float n = valueNoise(p / 22.0) * 0.6 + valueNoise(p / 9.0 + 4.1) * 0.4 - 0.5;
    float patches = valueNoise(p / 70.0 + 5.3) * 0.65 + valueNoise(p / 31.0 + 1.9) * 0.35 - 0.5;
    float warp = valueNoise(p / 45.0 + 1.7) * 3.2 + patches * 2.0;
    float strata = valueNoise(vec2(p.x / 140.0, b / (6.0 + 3.0 * valueNoise(vec2(p.x / 300.0, 2.0))) + warp)) - 0.5;
    vec3 base = mix(uDeep, uSurface, band);
    float shade = 1.0 + uNoise * (n * 0.9 + grain * 0.35) + uStrata * strata * 2.0 + patches * 0.5 + terrainRelief();
    base *= max(shade, 0.15);
    // Dusted top: settled marine snow and mineral fines, speckled.
    if (b < 24.0) {
      float dust = exp(-b / 4.0) * (0.5 + 0.5 * valueNoise(p / 1.7));
      base = mix(base, uDust, dust * 0.75);
    }
    // Mats / stromatolites (WP-31): the crust between the raised surface and the classic
    // seabed, laminated like real stromatolites, with a faint living sheen on top.
    float inMat = (1.0 - smoothstep(-uPx, uPx, vShape.w)) * step(0.001, mat);
    if (inMat > 0.0) {
      float lamina = valueNoise(vec2(p.x / 26.0, -vShape.w / (1.6 * s))) - 0.5;
      vec3 crustColor = uMatColor * (1.0 + 0.5 * lamina + 0.3 * grain);
      base = mix(base, crustColor, inMat * uMatAlpha);
      base += uMatSheen * exp(-max(below, 0.0) / max(1.0, 2.0 * uPx)) * inMat;
    }
    base += uEmber * uSpillAlpha * emberSpill() * (0.3 + 0.7 * band);
    base += vec3(0.55, 0.7, 0.78) * uGlint.z * glint(p) * (0.25 + 0.75 * band);
    float edge = exp(-max(below, 0.0) / max(1.0, 1.8 * uPx));
    float soft = exp(-max(below, 0.0) / (14.0 * s)) * 0.3;
    vec3 rim = uFloorRim * uFloorRimAlpha * (edge + soft) * (0.7 + 0.6 * valueNoise(vec2(p.x / 40.0, 1.0)));
    outColor = vec4(base + rim, coverage);
    return;
  }
  float n = fbm(p / 22.0) - 0.5;
  // Chimney.
  float side = vShape.y;
  float u = vShape.z;
  float halfWidth = vShape.w;
  vec2 mask = chimneyMask(side, u, halfWidth, vExtra.x, vExtra.y, vExtra.y * 3.7 + vExtra.x * 0.013 / s);
  if (mask.x <= 0.0) discard;
  float streak = valueNoise(vec2(p.x / 4.0, p.y / 30.0)) - 0.5;
  // Mineral banding: growth rings of the chimney, slightly warmer (iron sulfides).
  float rings = valueNoise(vec2(p.x / 25.0, p.y / 3.2)) - 0.5;
  // vExtra.z: 0 = dark sulfide smoker, 1 = pale carbonate tower (alkaline vent, no ember throat).
  float pale = vExtra.z;
  float round = sqrt(max(0.0, 1.0 - side * side));
  // Smoker: dark sulfide wall with rust and ochre growth bands, heaviest on the young top.
  float young = exp(-u * vExtra.x / (uChimney.x * s));
  float bandN = valueNoise(vec2(p.x / 26.0 + 3.0, p.y / 7.0 + valueNoise(p / 13.0) * 2.2)) * 0.6 + valueNoise(p / 9.0 + 5.0) * 0.4;
  vec3 smoker = mix(uSmokerBody, uSmokerBand, smoothstep(0.42, 0.68, bandN) * (0.12 + 0.88 * young));
  smoker = mix(smoker, uSmokerCrust, smoothstep(0.58, 0.82, valueNoise(p / 4.6 + 8.0) * 0.7 + valueNoise(p / 2.2 + 2.0) * 0.3) * smoothstep(0.5, 0.72, bandN) * (0.08 + 0.92 * young));
  // Tower: pale carbonate flowstone ribs, blue-grey in the flutes, pitted.
  float rib = valueNoise(vec2(p.x / 3.4 + valueNoise(p / 24.0) * 1.5, p.y / 70.0));
  vec3 tower = mix(uTowerShade, uTowerBody, smoothstep(0.2, 0.8, rib * 0.7 + 0.3 * valueNoise(vec2(p.x / 40.0, p.y / 6.0))));
  tower *= 1.0 - 0.3 * smoothstep(0.58, 0.82, valueNoise(p / 4.4 + 17.0) * 0.7 + valueNoise(p / 2.1 + 3.0) * 0.3);
  // Growth rings cut dark grooves into a smoker; flutes run down a tower.
  float groove = smoothstep(0.3, 0.5, abs(rings)) * (1.0 - pale);
  vec3 base = mix(smoker, tower, pale) * (1.0 + uNoise * (n * 1.1 + streak * 0.6 + grain * 0.4 + rings * 0.9)) * (1.0 - 0.45 * groove);
  // A round column, lit softly from above-left.
  base *= (0.28 + 0.72 * round) * (1.0 - 0.3 * side);
  float throat = exp(-u * vExtra.x / max(4.0 * s, halfWidth * uChimney.y));
  base += uEmber * throat * uThroat * (1.0 - pale) * (0.3 + 0.7 * round);
  base += uEmber * uSpillAlpha * 0.6 * emberSpill() * smoothstep(0.4, 1.0, u);
  base += vec3(0.6, 0.7, 0.75) * uGlint.z * 0.6 * glint(p + 17.0);
  float edgeDist = max(mask.y, 0.0);
  float rimMask = exp(-edgeDist / max(1.0, 1.5 * uPx)) + exp(-edgeDist / (6.0 * s)) * 0.25;
  vec3 rimColor = mix(mix(uRimWarm, uRimCool, pale), uRimCool, smoothstep(0.0, 0.5, u));
  float rimFade = mix(1.0, 0.4, smoothstep(0.0, 1.0, u));
  float lit = side < 0.0 ? 1.0 : uDarkSide;
  vec3 rim = rimColor * uChimneyRimAlpha * rimMask * rimFade * lit;
  outColor = vec4(base + rim, mask.x);
}`;

// Solid terrain (terrarium): the whole world rectangle, shaded from the terrain's
// signed distance field (px, > 0 in water) so cliffs, ledges and undersides get
// the same sediment look as the classic seabed, lit from above.
const TERRAIN_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
uniform vec2 uWorld;
out vec2 vRest;
${GLSL_WORLD_TO_CLIP}
void main() {
  vec2 p = (aCorner * 0.5 + 0.5) * uWorld;
  vRest = p;
  gl_Position = worldToClip(p);
}`;

const TERRAIN_FS = `#version 300 es
precision highp float;
in vec2 vRest;
uniform vec2 uWorld;
uniform float uPx;
uniform float uScale;
uniform float uTime;
uniform vec3 uEmber;
uniform vec3 uGlint;
uniform sampler2D uMat;
uniform float uMatMax;
uniform float uMatSpan;
uniform vec3 uMatColor;
uniform vec3 uMatSheen;
uniform float uMatAlpha;
uniform sampler2D uMatBands;   // evolution v4: MAT_MAX_BANDS x bins, rgb = builder, a = layer top (share of height)
uniform int uMatBandBins;      // 0 = no band record
uniform float uMatBinWidth;
uniform vec4 uMatBand;         // tint, shade, line darkness, line width (screen px)
uniform sampler2D uSdf;
uniform vec2 uSdfSize;
uniform float uSdfCell;
uniform sampler2D uLine;
uniform float uFloorSpan;
uniform sampler2D uMaterial;
uniform sampler2D uLightMap;
uniform vec3 uBasalt;
uniform vec3 uBasaltDeep;
uniform vec3 uSulfideDark;
uniform vec3 uSulfideRust;
uniform vec3 uSulfideOchre;
uniform vec3 uSulfideYellow;
uniform vec3 uCarbonate;
uniform vec3 uCarbonateShade;
uniform vec3 uSilt;
uniform vec3 uSiltDeep;
uniform vec2 uSiltLamina;  // contrast, thickness (reference px)
uniform vec3 uPillow;      // size (reference px), relief, seam darkness
uniform float uBand;
uniform vec3 uAmbient;
uniform vec3 uShade;       // ambient kept without sky, underside light, contact shadow
uniform vec3 uSun;         // colour x strength x surface light
uniform float uLightK;
uniform float uWarm;
uniform vec2 uCaustic;     // strength, scale
uniform vec3 uFissureWarm;
uniform vec3 uFissureCool;
uniform vec2 uFissure;     // seam width, strength
uniform float uRim;
out vec4 outColor;
${GLSL_NOISE}
${GLSL_GLINT}
float sd(vec2 w) {
  return texture(uSdf, (w / uSdfCell + 0.5) / uSdfSize).r;
}
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
// Pillow lobes (cellular): x = distance to the nearest seam (0 on it), y = lobe hash,
// zw = position inside the lobe relative to its centre.
vec4 pillows(vec2 q) {
  vec2 i = floor(q);
  vec2 f = q - i;
  float f1 = 8.0;
  float f2 = 8.0;
  vec2 best = vec2(0.0);
  vec2 bestCell = vec2(0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 r = g + 0.12 + 0.76 * hash22(i + g) - f;
      float d = dot(r, r);
      if (d < f1) { f2 = f1; f1 = d; best = r; bestCell = i + g; }
      else if (d < f2) { f2 = d; }
    }
  }
  return vec4(sqrt(f2) - sqrt(f1), hash12(bestCell + 3.1), -best);
}
// Evolution v4 banded stromatolites: the layer at height share frac of bin bin (column height
// colH px): its builder colour, and the distance in px up to that layer's top (1e3 for the surface).
vec4 matBandAt(int bin, float frac, float colH) {
  for (int k = 0; k < ${MAT_MAX_BANDS}; k++) {
    vec4 tx = texelFetch(uMatBands, ivec2(k, bin), 0);
    if (tx.a <= 0.0) break;
    if (frac <= tx.a + 0.002) return vec4(tx.rgb, tx.a >= 0.999 ? 1e3 : (tx.a - frac) * colH);
  }
  return vec4(0.0, 0.0, 0.0, 1e3);
}

void main() {
  float s = uScale;
  vec2 p = vRest / s;
  float d = sd(vRest);
  // Mats rise at most uMatMax above the seabed; anything further into the water is empty.
  if (d > uMatMax + 6.0 * s) discard;
  vec2 e = vec2(uSdfCell, 0.0);
  vec2 g = vec2(sd(vRest + e.xy) - sd(vRest - e.xy), sd(vRest + e.yx) - sd(vRest - e.yx));
  vec2 nrm = normalize(g + vec2(0.0, -1e-4));
  float up = clamp(-nrm.y, 0.0, 1.0);
  float under = clamp(nrm.y, 0.0, 1.0);
  float crust = d > -12.0 * s ? valueNoise(p / 7.0 + 3.7) * 0.65 + valueNoise(p / 2.6 + 1.3) * 0.35 : 0.4;
  float rock = -d - (crust - 0.4) * 3.2 * s;
  // Mats / stromatolites grow on the seabed proper (the height line), not on ledges.
  float mat = texture(uMat, vec2(vRest.x / uMatSpan, 0.5)).r * uMatMax;
  vec2 line = texture(uLine, vec2((vRest.x + 0.5) / uFloorSpan, 0.5)).rg * uWorld.y;
  float floorY = line.r;
  float matDepth = mat > 0.001 ? vRest.y - (floorY - mat) : -1000.0;
  float below = max(rock, matDepth);
  float coverage = smoothstep(0.0, uPx, below);
  if (coverage <= 0.0) discard;

  vec2 guv = (vRest / uSdfCell + 0.5) / uSdfSize;
  vec4 mA = texture(uMaterial, guv);
  vec4 mB = texture(uLightMap, guv);
  float b = max(rock, 0.0) / s;
  float band = exp(-b / uBand);
  float grain = valueNoise(p / 3.2) - 0.5;
  float blotch = valueNoise(p / 38.0 + 2.3) * 0.6 + valueNoise(p / 13.0 + 7.1) * 0.4;
  float sulf = smoothstep(0.26, 0.6, mA.r + (blotch - 0.5) * 0.5);
  float carb = smoothstep(0.34, 0.62, mA.g + (blotch - 0.5) * 0.36);
  float zone = max(mA.a, mB.a);

  // ---- pillow basalt: lobes lit from above-left, dark seams, fading to a quiet interior.
  vec4 pv = vec4(1.0, 0.5, 0.0, 0.0);
  if (b < uBand * 2.6 || zone > 0.03) pv = pillows(p * vec2(1.0, 1.3) / uPillow.x + (vec2(valueNoise(p / 47.0), valueNoise(p / 47.0 + 19.0)) - 0.5) * 0.9);
  float seam = smoothstep(0.0, 0.16, pv.x);
  float dome = clamp(0.5 - pv.w * 0.95 - pv.z * 0.4, 0.0, 1.0);
  float strata = valueNoise(vec2(p.x / 150.0 + p.y / 420.0, b / 7.0 + blotch * 4.0)) - 0.5;
  float lobes = mix(1.0 - uPillow.z, 1.0, seam) * (1.0 + uPillow.y * (dome - 0.45)) * (0.82 + 0.36 * pv.y);
  float interior = smoothstep(uBand * 0.6, uBand * 2.2, b);
  vec3 basalt = mix(uBasalt * lobes, uBasaltDeep * (1.0 + 0.9 * strata + 0.5 * (blotch - 0.5)), interior);
  basalt *= 1.0 + 0.28 * grain;
  vec3 base = basalt;

  // ---- sulfide: rust and ochre staining over a dark matrix, sulphur-yellow crust near the surface.
  if (sulf > 0.003) {
    float stain = valueNoise(p / 17.0 + 21.0) * 0.6 + valueNoise(p / 6.0 + 4.4) * 0.4;
    float drip = valueNoise(vec2(p.x / 4.5, p.y / 46.0 + 9.0));
    vec3 c = mix(uSulfideDark, uSulfideRust, smoothstep(0.3, 0.62, stain + (drip - 0.5) * 0.3));
    c = mix(c, uSulfideOchre, smoothstep(0.5, 0.78, blotch * 0.55 + stain * 0.55) * (0.35 + 0.65 * band));
    c = mix(uSulfideDark * (1.0 + 0.8 * (stain - 0.5)), c, mix(0.3, 1.0, exp(-b / (uBand * 1.2))));
    float speck = smoothstep(0.56, 0.8, valueNoise(p / 4.2 + 31.0) * 0.7 + valueNoise(p / 2.0 + 6.0) * 0.3) * smoothstep(0.42, 0.7, stain);
    c = mix(c, uSulfideYellow, speck * band * 0.9);
    c *= mix(1.0 - uPillow.z * 0.6, 1.0, seam) * (1.0 + 0.3 * (dome - 0.45)) * (1.0 + 0.3 * grain);
    c = mix(c, uSulfideDark * (0.55 + 0.7 * strata), interior * 0.85);
    base = mix(base, c, sulf);
  }

  // ---- carbonate: pale flowstone ribs and porous crust, blue-grey in the hollows.
  if (carb > 0.003) {
    float rib = valueNoise(vec2(p.x / 5.5 + valueNoise(p / 30.0) * 2.0, p.y / 60.0 + 3.0));
    float pore = valueNoise(p / 4.6 + 17.0) * 0.7 + valueNoise(p / 2.2 + 3.0) * 0.3;
    float terrace = valueNoise(vec2(p.x / 90.0, b / 4.5 + blotch * 3.0));
    float tone = 0.3 + 0.45 * rib + 0.25 * terrace;
    vec3 c = mix(uCarbonateShade, uCarbonate, smoothstep(0.25, 0.8, tone) * (0.3 + 0.7 * band));
    c *= 1.0 - 0.32 * smoothstep(0.58, 0.82, pore);
    c *= mix(1.0 - uPillow.z * 0.35, 1.0, seam) * (1.0 + 0.2 * grain);
    c = mix(c, uCarbonateShade * (0.55 + 0.5 * strata), interior * 0.8);
    base = mix(base, c, carb);
  }

  // ---- soft sediment: a finely laminated silt layer, exactly sedimentDepth(x) thick under the seabed line.
  float sed = line.g;
  float sedDepth = vRest.y - floorY;
  float inSed = 0.0;
  if (sed > 0.6 * s && sedDepth > -6.0 * s) {
    float wav = (valueNoise(vec2(p.x / 11.0, 5.0)) - 0.5) * min(4.0 * s, sed * 0.25);
    inSed = smoothstep(0.6 * s, 3.0 * s, sed) * (1.0 - smoothstep(sed - 1.2 * s, sed + 0.6 * s, sedDepth + wav));
    float t = clamp(sedDepth / sed, 0.0, 1.0);
    float lam = valueNoise(vec2(p.x / 75.0, sedDepth / (s * uSiltLamina.y) + valueNoise(p / 48.0 + 8.0) * 3.0)) - 0.5;
    float fine = valueNoise(p / 1.5 + 40.0) - 0.5;
    float mottle = smoothstep(0.55, 0.8, valueNoise(p / 9.0 + 14.0));
    vec3 silt = mix(uSilt, uSiltDeep, smoothstep(0.0, 1.0, t) * 0.8);
    silt *= 1.0 + uSiltLamina.x * lam * 2.0 + 0.3 * fine - 0.22 * mottle;
    // A looser, paler fluff at the very top.
    silt += uSilt * 0.3 * exp(-max(sedDepth, 0.0) / (2.5 * s));
    // The bedrock under the mud sits in its shadow.
    base *= 1.0 - 0.45 * exp(-max(sedDepth - sed, 0.0) / (5.0 * s)) * smoothstep(0.6 * s, 3.0 * s, sed);
    base = mix(base, silt, inSed);
  }

  // ---- light.
  // Light from above is baked per column (sky over the top surface, fading downward), so a
  // ledge is lit from its top down with no seam along its middle.
  float sky = mA.b;
  float open = smoothstep(0.03, 0.4, mB.b);
  float depthN = vRest.y / uWorld.y;
  float sunHere = exp(-uLightK * depthN) * sky;
  float skin = exp(-b / 12.0);
  // The very surface catches more where it faces up; mud is diffuse and takes it evenly.
  float lit = mix(0.45 + 0.55 * up * skin, 0.85, inSed);
  // Ambient: open faces take the water's own dim light (less in the cave and under roofs);
  // the cut interior is not "in shadow", it just sits at a quiet constant level.
  vec3 light = uAmbient * mix(mix(uShade.x, 1.0, open), 0.62, interior);
  light += uSun * sunHere * lit;
  vec2 lv = mB.rg * 2.0 - 1.0;
  float warmMag = length(lv);
  float ndl = warmMag > 0.02 ? max(0.0, dot(nrm, lv / warmMag)) : 0.0;
  float flick = 0.86 + 0.14 * sin(uTime * 1.7 + p.x * 0.031) * sin(uTime * 0.6 + p.y * 0.017);
  float warmBand = exp(-b / (uBand * 0.55));
  vec3 warm = uEmber * uWarm * warmMag * (0.22 + 0.78 * ndl) * mix(warmBand, 1.0, inSed * 0.5) * flick;
  light += warm;
  light *= mix(1.0, uShade.y, under * exp(-b / 18.0));
  // Mud stays readable in the roofed trench and the cave: cells live in it.
  light = mix(light, max(light, uAmbient * 0.78), inSed);
  // Contact shadow where rock closes in (ledge roots, the back of the cave).
  light *= 1.0 - uShade.z * (1.0 - smoothstep(0.02, 0.26, mB.b)) * band;
  if (sunHere > 0.02 && b < 16.0) {
    // Slow caustic shimmer where light from above lands.
    float c1 = valueNoise(vec2(p.x / uCaustic.y + uTime * 0.11, b / (uCaustic.y * 0.5) + uTime * 0.06));
    float c2 = valueNoise(vec2(p.x / (uCaustic.y * 0.62) - uTime * 0.08, 5.0 + b / (uCaustic.y * 0.4) + uTime * 0.045));
    float ca = smoothstep(0.5, 0.96, 1.0 - abs(c1 - c2) * 3.2);
    light += uSun * sunHere * ca * uCaustic.x * up * exp(-b / 6.0);
  }
  vec3 color = base * light;

  if (b < 24.0) {
    // Marine snow and mineral fines settle on anything that faces up.
    float dust = exp(-b / 3.5) * (0.5 + 0.5 * valueNoise(p / 1.7)) * smoothstep(0.15, 0.6, up) * (1.0 - inSed);
    color = mix(color, (uSilt * 0.8 + 0.02) * light, dust * 0.6);
  }

  float inMat = step(0.001, mat) * step(0.0, matDepth) * (1.0 - smoothstep(-uPx, uPx, rock));
  if (inMat > 0.0) {
    float lamina = valueNoise(vec2(p.x / 26.0, (floorY - vRest.y) / (1.6 * s))) - 0.5;
    vec3 matBase = uMatColor;
    float bandLine = 1.0;
    if (uMatBandBins > 0) {
      // Banded stromatolite: which layer this point is in, blended between the two nearest bins.
      float frac = clamp((mat - matDepth) / mat, 0.0, 1.0);
      float pos = clamp(vRest.x / uMatBinWidth, 0.0, float(uMatBandBins - 1));
      int left = int(floor(pos));
      int right = min(left + 1, uMatBandBins - 1);
      vec4 a = matBandAt(left, frac, mat);
      vec4 c = matBandAt(right, frac, mat);
      float t = fract(pos);
      vec3 rgb = mix(a.rgb, c.rgb, t);
      float recorded = step(0.004, rgb.r + rgb.g + rgb.b);
      matBase = mix(uMatColor, rgb * uMatBand.y, uMatBand.x * recorded);
      float edge = t < 0.5 ? a.w : c.w;
      bandLine = 1.0 - uMatBand.z * recorded * (1.0 - smoothstep(0.0, max(uPx * uMatBand.w, 0.25), edge));
    }
    vec3 crustColor = matBase * (1.0 + 0.5 * lamina + 0.3 * grain) * bandLine;
    color = mix(color, crustColor, inMat * uMatAlpha);
    color += uMatSheen * exp(-max(matDepth, 0.0) / max(1.0, 2.0 * uPx)) * inMat;
  }

  // ---- glowing seams in the crust near vents (hot) and seeps (cold green).
  if (zone > 0.03) {
    float seamLine = 1.0 - smoothstep(0.0, uFissure.x, pv.x);
    float seamGlow = exp(-pv.x * 6.0) * 0.4;
    // Only some seams are open, and each breathes on its own slow clock.
    float pick = smoothstep(0.44, 0.6, valueNoise(p / 34.0 + 11.0)) * (0.3 + 0.7 * pv.y);
    float pulse = 0.66 + 0.34 * sin(uTime * 0.8 + pv.y * 31.0 + p.x * 0.02);
    vec3 glow = uFissureWarm * mA.a * mA.a + uFissureCool * mB.a * mB.a;
    color += glow * (seamLine + seamGlow) * pick * pulse * uFissure.y * (1.0 - inSed);
  }

  color += mix(vec3(0.55, 0.7, 0.78), vec3(0.95, 0.8, 0.4), sulf) * uGlint.z * glint(p) * (0.25 + 0.75 * band) * (1.0 + 1.5 * sulf) * (1.0 - inSed);
  // Rim light along the outline, coloured by whatever lights that place.
  float edge = exp(-max(below, 0.0) / max(1.0, 1.8 * uPx));
  float soft = exp(-max(below, 0.0) / (10.0 * s)) * 0.3;
  vec3 rimLight = uAmbient * 0.5 * mix(uShade.x, 1.0, open) + uSun * sunHere * 0.6 + warm * 1.2;
  vec3 rim = (base * 1.6 + 0.035) * rimLight * uRim * 10.0 * (edge + soft) * (0.7 + 0.6 * valueNoise(p / 40.0 + 1.0)) * mix(0.25, 1.15, up);
  outColor = vec4(color + rim, coverage);
}`;

// Ember sprites: one instanced quad per vent mouth, additive.
const EMBER_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aEmber; // x, y, radius, alpha
layout(location = 2) in vec3 aMouth; // mouth radius, core alpha, 0 = ember / 1 = cool alkaline haze
uniform vec2 uWorld;
out vec2 vLocal;
out float vRadius;
out float vAlpha;
out vec3 vMouth;
${GLSL_WORLD_TO_CLIP}
void main() {
  // The glow is stretched upward (y < 0 is above the mouth), so the quad reaches
  // 1.4 radii up; otherwise the glow is cut by a hard edge at the quad's top.
  vec2 corner = vec2(aCorner.x, aCorner.y < 0.0 ? aCorner.y * 1.4 : aCorner.y);
  vec2 p = aEmber.xy + corner * aEmber.z;
  vLocal = corner * aEmber.z;
  vRadius = aEmber.z;
  vAlpha = aEmber.w;
  vMouth = aMouth;
  gl_Position = worldToClip(p);
}`;

const EMBER_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
in float vRadius;
in float vAlpha;
in vec3 vMouth;
uniform vec3 uEmber;
uniform vec3 uCore;
uniform vec3 uCool;
uniform float uTime;
out vec4 outColor;
void main() {
  // Glow is squashed below the mouth and stretched above it: it vents into the water.
  vec2 l = vLocal;
  l.y = l.y < 0.0 ? l.y * 0.75 : l.y * 1.5;
  float d = length(l) / vRadius;
  float glow = exp(-d * d * 4.0) * (1.0 - smoothstep(0.85, 1.0, d));
  vec2 c = vLocal / max(1.0, vMouth.x);
  c.y *= 1.8;
  float core = exp(-dot(c, c) * 1.4) * vMouth.y;
  // Hard guarantee that nothing reaches the quad border (x: +-r, y: -1.4r .. +r).
  vec2 q = vec2(abs(vLocal.x), vLocal.y < 0.0 ? -vLocal.y / 1.4 : vLocal.y) / vRadius;
  float window = 1.0 - smoothstep(0.9, 0.98, max(q.x, q.y));
  vec3 warm = uEmber * glow * vAlpha + (uEmber + uCore) * core;
  // Alkaline mouths: no ember, a cool haze that shimmers as the warm fluid mixes.
  float shimmer = 0.84 + 0.16 * sin(uTime * 1.9 + vLocal.y * 0.05 + sin(uTime * 0.9 + vLocal.x * 0.06) * 1.3);
  vec3 cool = uCool * (glow * vAlpha + core) * shimmer;
  outColor = vec4(mix(warm, cool, vMouth.z) * window, 0.0);
}`;

// Pores: instanced ellipses on the chimney walls, premultiplied over-blend.
const PORE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aPore; // x, y, outward normal
layout(location = 2) in vec4 aInfo; // drawn radius, phase, occupancy 0-1, depth 0 (mouth) - 1 (base)
uniform vec2 uWorld;
uniform float uSquash;
out vec2 vLocal;
out vec4 vInfo;
${GLSL_WORLD_TO_CLIP}
void main() {
  vec2 n = aPore.zw;
  vec2 t = vec2(-n.y, n.x);
  vec2 l = aCorner * (aInfo.z > 0.0 ? 2.4 : 1.05);
  vec2 p = aPore.xy + (t * l.y + n * l.x * uSquash) * aInfo.x;
  vLocal = l;
  vInfo = aInfo;
  gl_Position = worldToClip(p);
}`;

const PORE_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
in vec4 vInfo;
uniform float uTime;
uniform vec3 uGlow;
uniform float uGlowAlpha;
uniform vec3 uOccupied;
uniform float uOccupiedAlpha;
uniform float uPulseHz;
out vec4 outColor;
void main() {
  float d = length(vLocal);
  float hole = 1.0 - smoothstep(0.7, 1.0, d);
  if (hole <= 0.0 && vInfo.z <= 0.0) discard;
  float pulse = 0.7 + 0.3 * sin(uTime * 6.2832 * uPulseHz * (0.7 + vInfo.y) + vInfo.y * 40.0);
  // A dark opening; about half of them hold a faint ember of mineral fluid deep inside,
  // warmer near the mouth where the fluid is hottest.
  float inner = exp(-d * d * 3.5) * pulse;
  float lit = step(vInfo.y, 0.5) * mix(1.0, 0.5, vInfo.w);
  vec3 glow = uGlow * uGlowAlpha * lit * inner * hole;
  // Occupied pores (WP-31): a soft living glow that spills just past the lip.
  vec3 life = uOccupied * uOccupiedAlpha * vInfo.z * (inner + 0.35 * exp(-d * d * 0.9));
  float a = hole * 0.8;
  outColor = vec4(vec3(0.002, 0.003, 0.004) * a + glow + life, a);
}`;

// Heat shimmer: re-draws the scene band above each active mouth from a copy, displaced.
const SHIMMER_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;   // -1..1
layout(location = 1) in vec4 aRegion;   // mouth x, mouth y, half width, height (world px)
layout(location = 2) in float aStrength;
uniform vec2 uWorld;
out vec2 vLocal;
out float vStrength;
${GLSL_WORLD_TO_CLIP}
void main() {
  float y01 = aCorner.y * 0.575 + 0.425; // -0.15 .. 1.0 (fraction of the height above the mouth)
  vec2 p = vec2(aRegion.x + aCorner.x * aRegion.z, aRegion.y - y01 * aRegion.w);
  vLocal = vec2(aCorner.x, y01);
  vStrength = aStrength;
  gl_Position = worldToClip(p);
}`;

const SHIMMER_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
in float vStrength;
uniform sampler2D uCopy;
uniform vec2 uCopyOrigin;
uniform vec2 uCopySize;
uniform float uAmp;
uniform float uFreq;
uniform float uRise;
uniform float uTime;
out vec4 outColor;
${GLSL_NOISE}
void main() {
  float mask = (1.0 - smoothstep(0.45, 1.0, abs(vLocal.x))) * smoothstep(-0.15, 0.08, vLocal.y) * (1.0 - smoothstep(0.35, 1.0, vLocal.y));
  mask *= vStrength;
  if (mask <= 0.002) discard;
  vec2 f = gl_FragCoord.xy;
  float wob = valueNoise(vec2(f.x * uFreq * 0.25, f.y * uFreq * 0.5 - uTime * uRise * uFreq * 0.5));
  float ph = f.y * uFreq - uTime * uRise * uFreq + wob * 4.0;
  vec2 off = vec2(sin(ph + f.x * uFreq * 0.3), 0.4 * sin(ph * 1.37 + 1.7)) * uAmp * mask;
  vec2 uv = (f + off - uCopyOrigin) / uCopySize;
  outColor = vec4(texture(uCopy, uv).rgb, clamp(mask * 4.0, 0.0, 1.0));
}`;

type Mesh = { vao: WebGLVertexArrayObject; buffer: WebGLBuffer; count: number; mode: number };

export class StructuresLayer implements RenderLayer {
  readonly name = "structures";
  readonly passes = ["farSilhouettes", "structures"] as const;
  private ctx!: RenderContext;
  private solid: Program | null = null;
  private ember: Program | null = null;
  private pore: Program | null = null;
  private shimmer: Program | null = null;
  private terrainProgram: Program | null = null;
  /** Solid terrain of the current world (terrarium), or null for the classic seabed mesh. */
  private terrain: Terrain | null = null;
  private terrainTexture: WebGLTexture | null = null;
  private lineTexture: WebGLTexture | null = null;
  private lineSpan = 1;
  private materialTexture: WebGLTexture | null = null;
  private lightTexture: WebGLTexture | null = null;
  private readonly light: EnvLight = { surfaceLight: 1, dayFactor: 1, lightAttenuation: 4.5 };
  private terrainVao: WebGLVertexArrayObject | null = null;
  private variant = "classic";
  private floor: Mesh | null = null;
  private chimneys: Mesh | null = null;
  private far: Mesh | null = null;
  private corner: WebGLBuffer | null = null;
  private emberInstances: DynamicBuffer | null = null;
  private emberMouth: DynamicBuffer | null = null;
  private emberVao: WebGLVertexArrayObject | null = null;
  private emberData = new Float32Array(0);
  private mouthData = new Float32Array(0);
  private emberCount = 0;
  private smoothedSignal = new Float32Array(0);
  // Pores.
  private poreStatic: DynamicBuffer | null = null;
  private poreSignature = "";
  private poreInfo: DynamicBuffer | null = null;
  private poreVao: WebGLVertexArrayObject | null = null;
  private poreInfoData = new Float32Array(0);
  private poreCount = 0;
  private poreOccupancyKey: unknown = null;
  // Shimmer.
  private shimmerRegions: DynamicBuffer | null = null;
  private shimmerStrength: DynamicBuffer | null = null;
  private shimmerVao: WebGLVertexArrayObject | null = null;
  private shimmerData = new Float32Array(0);
  private shimmerStrengthData = new Float32Array(0);
  private shimmerCount = 0;
  private copy: RenderTarget | null = null;
  private copyRows = { y0: 0, height: 0 };
  // Floor uniforms.
  private readonly features = new Float32Array(MAX_FEATURES * 4);
  private readonly featureInfo = new Float32Array(MAX_FEATURES * 2);
  private featureCount = 0;
  private readonly spill = new Float32Array(MAX_SPILL * 4);
  private spillCount = 0;
  // Mats (WP-31 hook).
  private matTexture: WebGLTexture | null = null;
  private matData = new Uint8Array(1);
  private matKey: unknown = null;
  private matBins = 0;
  private matSpan = 1;
  private matEmpty = true;
  private matBandTexture: WebGLTexture | null = null;
  private matBandBins = 0;
  private worldKey = "";
  private pxPerWorld = 1;
  private worldWidth = 1;
  private worldHeight = 1;

  init(ctx: RenderContext): void {
    this.ctx = ctx;
    const gl = ctx.gl;
    this.floor = this.chimneys = this.far = null;
    this.copy = null;
    this.worldKey = "";
    this.matKey = null;
    this.poreOccupancyKey = null;
    this.solid = createProgram(gl, "structures.solid", SOLID_VS, SOLID_FS);
    this.ember = createProgram(gl, "structures.ember", EMBER_VS, EMBER_FS);
    this.pore = createProgram(gl, "structures.pore", PORE_VS, PORE_FS);
    this.shimmer = createProgram(gl, "structures.shimmer", SHIMMER_VS, SHIMMER_FS);
    this.terrainProgram = createProgram(gl, "structures.terrain", TERRAIN_VS, TERRAIN_FS);
    this.terrain = null;
    this.terrainTexture = null;
    this.lineTexture = this.materialTexture = this.lightTexture = null;
    this.corner = createBuffer(gl, gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
    this.terrainVao = createVertexArray(gl, [{ buffer: this.corner, attributes: [{ location: 0, size: 2 }] }]);
    this.emberInstances = new DynamicBuffer(gl, 1024);
    this.emberMouth = new DynamicBuffer(gl, 512);
    this.emberVao = createVertexArray(gl, [
      { buffer: this.corner, attributes: [{ location: 0, size: 2 }] },
      { buffer: this.emberInstances.buffer, attributes: [{ location: 1, size: 4, divisor: 1 }] },
      { buffer: this.emberMouth.buffer, attributes: [{ location: 2, size: 3, divisor: 1 }] }
    ]);
    this.poreInfo = new DynamicBuffer(gl, 4096);
    this.poreStatic = null;
    this.poreVao = null;
    this.poreSignature = "";
    this.shimmerRegions = new DynamicBuffer(gl, 1024);
    this.shimmerStrength = new DynamicBuffer(gl, 256);
    this.shimmerVao = createVertexArray(gl, [
      { buffer: this.corner, attributes: [{ location: 0, size: 2 }] },
      { buffer: this.shimmerRegions.buffer, attributes: [{ location: 1, size: 4, divisor: 1 }] },
      { buffer: this.shimmerStrength.buffer, attributes: [{ location: 2, size: 1, divisor: 1 }] }
    ]);
    this.matBandTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.matBandTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.matBandBins = 0;
    this.matTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.matTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.matData = new Uint8Array(1);
    this.matBins = 1;
    this.matEmpty = true;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, this.matData);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  resize(): void {
    // The shimmer copy band depends on the device size; rebuilt lazily.
    if (this.copy && this.ctx) deleteRenderTarget(this.ctx.gl, this.copy);
    this.copy = null;
  }

  update(frame: FrameInputs): void {
    this.pxPerWorld = this.ctx.deviceWidth / Math.max(1, frame.worldWidth);
    this.worldWidth = frame.worldWidth;
    this.worldHeight = frame.worldHeight;
    const key = `${frame.worldWidth}x${frame.worldHeight}:${frame.variant}`;
    if (key !== this.worldKey) {
      this.worldKey = key;
      this.variant = frame.variant;
      this.rebuild(frame.worldWidth, frame.worldHeight);
    }
    this.updateEmbers(frame);
    this.updatePores(frame);
    this.updateMats(frame);
  }

  draw(pass: Pass): void {
    const gl = this.ctx.gl;
    const frame = pass.frame;
    const solid = this.solid;
    if (!solid) return;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(solid.handle);
    this.setSolidUniforms(solid, frame);

    if (pass.id === "farSilhouettes") {
      this.drawMesh(this.far);
      bindTexture(gl, 0, null, null);
      return;
    }
    this.drawMesh(this.chimneys);
    this.drawPores(frame);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(solid.handle);
    this.drawMesh(this.floor);
    this.drawTerrain(frame);
    bindTexture(gl, 0, null, null);

    const ember = this.ember;
    if (ember && this.emberVao && this.emberCount > 0) {
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(ember.handle);
      gl.uniform2f(ember.u("uWorld"), frame.worldWidth, frame.worldHeight);
      gl.uniform3fv(ember.u("uEmber"), VENTS.emberRgb);
      gl.uniform3fv(ember.u("uCore"), CHIMNEYS.mouthCoreRgb);
      gl.uniform3fv(ember.u("uCool"), ALKALINE.hazeRgb);
      gl.uniform1f(ember.u("uTime"), frame.timeSeconds);
      gl.bindVertexArray(this.emberVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.emberCount);
      gl.bindVertexArray(null);
    }
    this.drawShimmer(pass);
  }

  dispose(): void {
    const gl = this.ctx?.gl;
    if (!gl) return;
    for (const mesh of [this.floor, this.chimneys, this.far]) this.deleteMesh(mesh);
    deleteProgram(gl, this.solid);
    deleteProgram(gl, this.ember);
    deleteProgram(gl, this.pore);
    deleteProgram(gl, this.shimmer);
    deleteProgram(gl, this.terrainProgram);
    if (this.terrainTexture) gl.deleteTexture(this.terrainTexture);
    for (const texture of [this.lineTexture, this.materialTexture, this.lightTexture]) if (texture) gl.deleteTexture(texture);
    if (this.terrainVao) gl.deleteVertexArray(this.terrainVao);
    this.terrainProgram = null;
    this.terrainTexture = this.lineTexture = this.materialTexture = this.lightTexture = null;
    this.terrainVao = null;
    this.terrain = null;
    if (this.corner) gl.deleteBuffer(this.corner);
    this.emberInstances?.dispose();
    this.emberMouth?.dispose();
    this.poreInfo?.dispose();
    this.shimmerRegions?.dispose();
    this.shimmerStrength?.dispose();
    this.poreStatic?.dispose();
    for (const vao of [this.emberVao, this.poreVao, this.shimmerVao]) if (vao) gl.deleteVertexArray(vao);
    if (this.matTexture) gl.deleteTexture(this.matTexture);
    if (this.matBandTexture) gl.deleteTexture(this.matBandTexture);
    deleteRenderTarget(gl, this.copy);
    this.floor = this.chimneys = this.far = null;
    this.solid = this.ember = this.pore = this.shimmer = null;
    this.copy = null;
  }

  // ---------------------------------------------------------------- drawing

  private setSolidUniforms(solid: Program, frame: FrameInputs): void {
    const gl = this.ctx.gl;
    const scale = frame.worldWidth / REFERENCE_WIDTH;
    gl.uniform2f(solid.u("uWorld"), frame.worldWidth, frame.worldHeight);
    gl.uniform1f(solid.u("uTime"), frame.timeSeconds);
    gl.uniform1f(solid.u("uPx"), 1 / Math.max(0.25, this.pxPerWorld));
    gl.uniform1f(solid.u("uScale"), scale);
    gl.uniform3fv(solid.u("uMineral"), STRUCTURES.mineral);
    gl.uniform1f(solid.u("uNoise"), STRUCTURES.noiseContrast);
    gl.uniform3fv(solid.u("uFloorRim"), STRUCTURES.floorRimRgb);
    gl.uniform1f(solid.u("uFloorRimAlpha"), STRUCTURES.floorRimAlpha);
    gl.uniform3fv(solid.u("uRimWarm"), STRUCTURES.chimneyRimWarmRgb);
    gl.uniform3fv(solid.u("uRimCool"), STRUCTURES.chimneyRimCoolRgb);
    gl.uniform1f(solid.u("uChimneyRimAlpha"), VENTS.chimneyRimAlpha);
    gl.uniform1f(solid.u("uDarkSide"), SEDIMENT.darkSideRim);
    gl.uniform3fv(solid.u("uEmber"), VENTS.emberRgb);
    gl.uniform1f(solid.u("uThroat"), CHIMNEYS.throatGlow);
    gl.uniform3fv(solid.u("uSmokerBody"), CHIMNEYS.smokerBody);
    gl.uniform3fv(solid.u("uSmokerBand"), CHIMNEYS.smokerBand);
    gl.uniform3fv(solid.u("uSmokerCrust"), CHIMNEYS.smokerCrust);
    gl.uniform3fv(solid.u("uTowerBody"), CHIMNEYS.towerBody);
    gl.uniform3fv(solid.u("uTowerShade"), CHIMNEYS.towerShade);
    gl.uniform2f(solid.u("uChimney"), CHIMNEYS.stainReach, CHIMNEYS.throatReach);
    gl.uniform1f(solid.u("uFarDark"), this.terrain ? FAR_FIELD.terrainScale : 1);
    gl.uniform3fv(solid.u("uWaterTop"), WATER.top);
    gl.uniform3fv(solid.u("uWaterMid"), WATER.mid);
    gl.uniform3fv(solid.u("uWaterBottom"), WATER.bottom);
    gl.uniform1f(solid.u("uWaterMidStop"), WATER.midStop);
    gl.uniform3fv(solid.u("uSurface"), SEDIMENT.surface);
    gl.uniform3fv(solid.u("uDust"), SEDIMENT.dust);
    gl.uniform3fv(solid.u("uDeep"), SEDIMENT.deep);
    gl.uniform1f(solid.u("uBand"), SEDIMENT.bandDepth);
    gl.uniform1f(solid.u("uStrata"), SEDIMENT.strataContrast);
    gl.uniform1f(solid.u("uRelief"), SEDIMENT.boulderRelief);
    gl.uniform4fv(solid.u("uFeatures"), this.features);
    gl.uniform2fv(solid.u("uFeatureInfo"), this.featureInfo);
    gl.uniform1i(solid.u("uFeatureCount"), this.featureCount);
    gl.uniform4fv(solid.u("uSpill"), this.spill);
    gl.uniform1i(solid.u("uSpillCount"), this.spillCount);
    gl.uniform1f(solid.u("uSpillAlpha"), SEDIMENT.emberSpillAlpha);
    gl.uniform3f(solid.u("uGlint"), SEDIMENT.glintCell, SEDIMENT.glintDensity, SEDIMENT.glintAlpha);
    gl.uniform1f(solid.u("uFarEdge"), FAR_FIELD.edgeLight);
    gl.uniform1f(solid.u("uMatMax"), MATS.maxHeightPx);
    gl.uniform1f(solid.u("uMatSpan"), this.matSpan > 1 ? this.matSpan : frame.worldWidth);
    gl.uniform3fv(solid.u("uMatColor"), MATS.rgb);
    gl.uniform3f(solid.u("uMatSheen"), MATS.sheenRgb[0] * MATS.sheenAlpha, MATS.sheenRgb[1] * MATS.sheenAlpha, MATS.sheenRgb[2] * MATS.sheenAlpha);
    gl.uniform1f(solid.u("uMatAlpha"), MATS.alpha);
    bindTexture(gl, 0, this.matTexture, solid.u("uMat"));
  }

  /** Terrarium: the solid terrain, drawn over the chimney feet like the classic seabed. */
  private drawTerrain(frame: FrameInputs): void {
    const program = this.terrainProgram;
    const terrain = this.terrain;
    if (!program || !terrain || !this.terrainTexture || !this.lineTexture || !this.materialTexture || !this.lightTexture || !this.terrainVao) return;
    const gl = this.ctx.gl;
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(program.handle);
    // Shared look uniforms (names match the seabed shader; ones this program lacks are skipped).
    this.setSolidUniforms(program, frame);
    bindTexture(gl, 1, this.terrainTexture, program.u("uSdf"));
    bindTexture(gl, 2, this.lineTexture, program.u("uLine"));
    bindTexture(gl, 3, this.materialTexture, program.u("uMaterial"));
    bindTexture(gl, 4, this.lightTexture, program.u("uLightMap"));
    gl.uniform2f(program.u("uSdfSize"), terrain.cols, terrain.rows);
    gl.uniform1f(program.u("uSdfCell"), terrain.cell);
    gl.uniform1f(program.u("uFloorSpan"), this.lineSpan);
    gl.uniform3fv(program.u("uBasalt"), TERRAIN.basalt);
    gl.uniform3fv(program.u("uBasaltDeep"), TERRAIN.basaltDeep);
    gl.uniform3fv(program.u("uSulfideDark"), TERRAIN.sulfideDark);
    gl.uniform3fv(program.u("uSulfideRust"), TERRAIN.sulfideRust);
    gl.uniform3fv(program.u("uSulfideOchre"), TERRAIN.sulfideOchre);
    gl.uniform3fv(program.u("uSulfideYellow"), TERRAIN.sulfideYellow);
    gl.uniform3fv(program.u("uCarbonate"), TERRAIN.carbonate);
    gl.uniform3fv(program.u("uCarbonateShade"), TERRAIN.carbonateShade);
    gl.uniform3fv(program.u("uSilt"), TERRAIN.silt);
    gl.uniform3fv(program.u("uSiltDeep"), TERRAIN.siltDeep);
    gl.uniform2f(program.u("uSiltLamina"), TERRAIN.siltLamina, TERRAIN.siltLaminaPx);
    gl.uniform3f(program.u("uPillow"), TERRAIN.pillowSize, TERRAIN.pillowRelief, TERRAIN.pillowSeam);
    gl.uniform1f(program.u("uBand"), TERRAIN.bandDepth);
    gl.uniform3fv(program.u("uAmbient"), TERRAIN.ambient);
    gl.uniform3f(program.u("uShade"), TERRAIN.shadeFloor, TERRAIN.undersideLight, TERRAIN.contactShadow);
    const light = readEnvLight(frame, this.light);
    const sun = Math.max(0, light.surfaceLight * light.dayFactor) * TERRAIN.sunStrength;
    gl.uniform3f(program.u("uSun"), TERRAIN.sunRgb[0] * sun, TERRAIN.sunRgb[1] * sun, TERRAIN.sunRgb[2] * sun);
    gl.uniform1f(program.u("uLightK"), light.lightAttenuation * TERRAIN.sunDepthSoftening);
    gl.uniform1f(program.u("uWarm"), TERRAIN.warmStrength);
    gl.uniform2f(program.u("uCaustic"), TERRAIN.causticStrength, TERRAIN.causticScale);
    gl.uniform3fv(program.u("uFissureWarm"), TERRAIN.fissureWarmRgb);
    gl.uniform3fv(program.u("uFissureCool"), TERRAIN.fissureCoolRgb);
    gl.uniform2f(program.u("uFissure"), TERRAIN.fissureWidth, TERRAIN.fissureStrength);
    gl.uniform1f(program.u("uRim"), TERRAIN.rimAlpha);
    bindTexture(gl, 5, this.matBandTexture, program.u("uMatBands"));
    gl.uniform1i(program.u("uMatBandBins"), this.matBandBins);
    gl.uniform1f(program.u("uMatBinWidth"), this.matBins > 0 ? this.matSpan / this.matBins : 8);
    gl.uniform4f(program.u("uMatBand"), MATS.bandTint, MATS.bandShade, MATS.bandLine, MATS.bandLinePx);
    gl.bindVertexArray(this.terrainVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    for (let unit = 5; unit >= 1; unit -= 1) bindTexture(gl, unit, null, null);
    gl.activeTexture(gl.TEXTURE0);
  }

  /** Uploads the terrain's distance field, baked material/light maps and seabed lines (once per world size). */
  private buildTerrain(width: number, height: number): void {
    const gl = this.ctx.gl;
    const maps = terrainMapsFor(this.variant, width, height);
    const terrain = maps ? maps.terrain : null;
    this.terrain = terrain;
    if (!terrain || !maps) return;
    if (!this.terrainTexture) this.terrainTexture = gl.createTexture();
    if (!this.lineTexture) this.lineTexture = gl.createTexture();
    if (!this.materialTexture) this.materialTexture = gl.createTexture();
    if (!this.lightTexture) this.lightTexture = gl.createTexture();
    const setParameters = (): void => {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    };
    // Half floats filter linearly in WebGL2; clamp far distances so precision stays near the surface.
    const distances = new Float32Array(terrain.rockSdf.length);
    for (let i = 0; i < distances.length; i += 1) distances[i] = Math.max(-400, Math.min(400, terrain.rockSdf[i]));
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.bindTexture(gl.TEXTURE_2D, this.terrainTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, terrain.cols, terrain.rows, 0, gl.RED, gl.FLOAT, distances);
    setParameters();
    this.lineSpan = maps.lineSpan;
    gl.bindTexture(gl.TEXTURE_2D, this.lineTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, maps.lineSamples, 1, 0, gl.RG, gl.FLOAT, maps.line);
    setParameters();
    gl.bindTexture(gl.TEXTURE_2D, this.materialTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, maps.cols, maps.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, maps.material);
    setParameters();
    gl.bindTexture(gl.TEXTURE_2D, this.lightTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, maps.cols, maps.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, maps.light);
    setParameters();
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  private drawPores(frame: FrameInputs): void {
    const program = this.pore;
    if (!program || !this.poreVao || this.poreCount === 0) return;
    const gl = this.ctx.gl;
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(program.handle);
    gl.uniform2f(program.u("uWorld"), frame.worldWidth, frame.worldHeight);
    gl.uniform1f(program.u("uSquash"), PORES.squash);
    gl.uniform1f(program.u("uTime"), frame.timeSeconds);
    gl.uniform3fv(program.u("uGlow"), PORES.glowRgb);
    gl.uniform1f(program.u("uGlowAlpha"), PORES.glowAlpha);
    gl.uniform3fv(program.u("uOccupied"), PORES.occupiedRgb);
    gl.uniform1f(program.u("uOccupiedAlpha"), PORES.occupiedGlowAlpha);
    gl.uniform1f(program.u("uPulseHz"), PORES.pulseHz);
    gl.bindVertexArray(this.poreVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.poreCount);
    gl.bindVertexArray(null);
  }

  /**
   * Heat shimmer: copy the scene band above the mouths (blit, same format) and
   * re-draw it displaced inside a soft region over each active mouth.
   */
  private drawShimmer(pass: Pass): void {
    const program = this.shimmer;
    const scene = pass.target;
    if (!program || !scene || !this.shimmerVao || this.shimmerCount === 0) return;
    const gl = this.ctx.gl;
    const band = this.copyRows;
    if (band.height <= 0) return;
    const width = this.ctx.deviceWidth;
    if (!this.copy || this.copy.width !== width || this.copy.height !== band.height || this.copy.format !== scene.format) {
      deleteRenderTarget(gl, this.copy);
      this.copy = createRenderTarget(gl, "structures.shimmerCopy", width, band.height, scene.format);
    }
    const copy = this.copy;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, scene.framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, copy.framebuffer);
    gl.blitFramebuffer(0, band.y0, width, band.y0 + band.height, 0, 0, width, band.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    bindTarget(gl, scene);

    const frame = pass.frame;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(program.handle);
    bindTexture(gl, 0, copy.texture, program.u("uCopy"));
    gl.uniform2f(program.u("uWorld"), frame.worldWidth, frame.worldHeight);
    gl.uniform2f(program.u("uCopyOrigin"), 0, band.y0);
    gl.uniform2f(program.u("uCopySize"), width, band.height);
    gl.uniform1f(program.u("uAmp"), SHIMMER.amplitudePx * Math.max(1, this.ctx.dpr));
    gl.uniform1f(program.u("uFreq"), SHIMMER.frequency / (Math.max(0.25, this.pxPerWorld) * (frame.worldWidth / REFERENCE_WIDTH)));
    gl.uniform1f(program.u("uRise"), SHIMMER.riseSpeed * this.pxPerWorld * (frame.worldWidth / REFERENCE_WIDTH));
    gl.uniform1f(program.u("uTime"), frame.timeSeconds);
    gl.bindVertexArray(this.shimmerVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.shimmerCount);
    gl.bindVertexArray(null);
    bindTexture(gl, 0, null, null);
  }

  // ---------------------------------------------------------------- geometry

  private rebuild(width: number, height: number): void {
    for (const mesh of [this.floor, this.chimneys, this.far]) this.deleteMesh(mesh);
    const variant = this.variant;
    this.buildTerrain(width, height);
    // Solid terrain replaces the seabed mesh and its boulder relief.
    this.floor = this.terrain ? null : this.buildFloor(width, height);
    const chimneys: number[] = [];
    geometryVentSpecs(variant).forEach((vent, index) => {
      const pale = geometryVentChemistry(variant, index).kind === "alkaline" ? 1 : 0;
      this.pushChimney(chimneys, vent, width, height, 1, pale, 0, variant);
    });
    this.chimneys = this.createMesh(new Float32Array(chimneys));
    this.far = this.buildFar(width, height);
    if (this.terrain) this.featureCount = 0;
    else this.buildFeatures(width, height);
    this.buildPores(width, height);
  }

  private buildFloor(width: number, height: number): Mesh {
    const step = Math.max(2, Math.round(width / 480));
    const points = floorPolyline(width, height, step);
    // The top edge sits MATS.maxHeightPx above the seabed so mats can rise into it (WP-31).
    const matBand = MATS.maxHeightPx + 2;
    const data = new Float32Array(points.length * 2 * VERTEX_FLOATS);
    let o = 0;
    for (const point of points) {
      data.set([point.x, point.y - matBand, 0, 0, 0, -matBand, 0, 0, 0, 0], o);
      o += VERTEX_FLOATS;
      data.set([point.x, height + 2, 0, 0, 0, height + 2 - point.y, 0, 0, 0, 0], o);
      o += VERTEX_FLOATS;
    }
    return this.createMesh(data);
  }

  /** Appends one chimney as a strip of (left, right) wall pairs, joined to the previous by degenerate triangles. */
  private pushChimney(vertices: number[], vent: EnvironmentVentSpec, width: number, height: number, kind: number, darkness: number, drift: number, variant = "classic"): void {
    const strip: number[] = [];
    const heightPx = vent.height * height;
    const openings = Math.max(1, vent.openings || 2);
    const push = (x: number, y: number, side: number, u: number, half: number): void => {
      strip.push(x, y, kind, side, u, half, heightPx, openings, darkness, drift);
    };
    let half = 1;
    for (let i = 0; i <= CHIMNEY_SAMPLES; i += 1) {
      const u = i / CHIMNEY_SAMPLES;
      const left = geometryChimneyPoint(variant, vent, width, height, -1, u, 1);
      const right = geometryChimneyPoint(variant, vent, width, height, 1, u, 1);
      half = Math.max(0.5, (right.x - left.x) * 0.5);
      push(left.x, left.y, -1, u, half);
      push(right.x, right.y, 1, u, half);
    }
    // Bury the base into the floor so no seam shows where the floor dips.
    const base = geometryChimneyPoint(variant, vent, width, height, -1, 1, 1);
    const baseRight = geometryChimneyPoint(variant, vent, width, height, 1, 1, 1);
    const sink = height * 0.04;
    push(base.x, base.y + sink, -1, 1 + sink / heightPx, half);
    push(baseRight.x, baseRight.y + sink, 1, 1 + sink / heightPx, half);
    appendStrip(vertices, strip);
  }

  /** Two depths of distant ridge lines with chimney silhouettes standing on them. */
  private buildFar(width: number, height: number): Mesh {
    const vertices: number[] = [];
    let state = 0x2545f491;
    const random = (): number => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    FAR_FIELD.silhouettes.forEach((depth, depthIndex) => {
      const darkness = FAR_FIELD.darkness[depthIndex];
      const drift = depth.drift * (8 + depthIndex * 4) * (width / REFERENCE_WIDTH);
      const phases = [random() * 6.28, random() * 6.28, random() * 6.28, random() * 6.28];
      const ridgeBase = FAR_FIELD.ridgeY[depthIndex] * height;
      const relief = FAR_FIELD.ridgeRelief[depthIndex] * height;
      const ridgeY = (x: number): number => {
        const n = x / width;
        const wave = 0.45 * Math.sin(n * 7.1 + phases[0]) + 0.3 * Math.sin(n * 15.3 + phases[1]) + 0.17 * Math.sin(n * 33.7 + phases[2]) + 0.08 * Math.sin(n * 71 + phases[3]);
        return ridgeBase - relief * (0.5 + wave);
      };
      for (let i = 0; i < depth.count; i += 1) {
        const x = (i + 0.15 + random() * 0.7) / depth.count;
        const spec: EnvironmentVentSpec = {
          x,
          baseY: ridgeY(x * width) / height + 0.012,
          height: (0.07 + random() * 0.17) * depth.heightScale,
          radius: (0.011 + random() * 0.013) * (0.75 + depthIndex * 0.3),
          activity: 0,
          direction: 0,
          spread: 0,
          jet: 0,
          openings: 1 + Math.floor(random() * 3),
          lean: (random() - 0.5) * 0.03,
          pulseStrength: 0,
          pulseInterval: 0
        };
        this.pushChimney(vertices, spec, width, height, 2, darkness, drift);
      }
      // The ridge goes over the silhouettes' feet.
      const strip: number[] = [];
      const margin = width * 0.05;
      const steps = 160;
      for (let k = 0; k <= steps; k += 1) {
        const x = -margin + ((width + margin * 2) * k) / steps;
        const y = ridgeY(x);
        strip.push(x, y - 3, 3, 0, 0, -3, 0, depthIndex, darkness, drift);
        const bottom = Math.max(y + 8, classicFloorY(Math.max(0, Math.min(width, x)), width, height) + 6);
        strip.push(x, bottom, 3, 0, 0, bottom - y, 0, depthIndex, darkness, drift);
      }
      appendStrip(vertices, strip);
    });
    return this.createMesh(new Float32Array(vertices));
  }

  /** Boulders (lit relief) and alcoves (hollows) from the terrain table, in world px. */
  private buildFeatures(width: number, height: number): void {
    let count = 0;
    for (const feature of CLASSIC_TERRAIN_FEATURES) {
      if (count >= MAX_FEATURES) break;
      const type = feature.type === "boulder" ? 1 : feature.type === "alcove" ? -1 : 0;
      if (type === 0) continue;
      const o = count * 4;
      this.features[o] = feature.x * width;
      this.features[o + 1] = feature.y * height;
      this.features[o + 2] = feature.rx * width * (type > 0 ? 0.5 : 0.45);
      this.features[o + 3] = feature.ry * height * (type > 0 ? 0.5 : 0.45);
      this.featureInfo[count * 2] = feature.angle;
      this.featureInfo[count * 2 + 1] = type;
      count += 1;
    }
    this.featureCount = count;
  }

  /** Fallback pore sites (in-process mode, or before the habitat extension arrives). */
  private buildPores(width: number, height: number): void {
    const sites = geometryPoreSites(this.variant, width, height, PORES.seed);
    this.setPores(
      sites.length,
      (i) => sites[i],
      width,
      height
    );
    this.poreSignature = "generated";
  }

  /** Fills the pore instance buffers; the sim's sites carry no normal, so it is derived from the chimney geometry. */
  private setPores(count: number, site: (i: number) => { x: number; y: number; radius: number; nx?: number; ny?: number; depth?: number }, width: number, height: number): void {
    const gl = this.ctx.gl;
    if (!this.poreStatic) this.poreStatic = new DynamicBuffer(gl, 4096);
    if (this.poreInfoData.length !== count * 4) this.poreInfoData = new Float32Array(count * 4);
    const data = new Float32Array(count * 4);
    for (let i = 0; i < count; i += 1) {
      const s = site(i);
      let nx = s.nx;
      let ny = s.ny;
      let depth = s.depth;
      if (nx === undefined || ny === undefined || depth === undefined) {
        const frame = poreWallFrame(s.x, s.y, width, height, this.variant);
        nx = frame.nx;
        ny = frame.ny;
        depth = frame.depth;
      }
      const radius = s.radius * PORES.openingScale;
      // Sit the opening on the chimney face, just inside the wall the site lies on.
      const inset = radius * 1.4;
      data[i * 4] = s.x - nx * inset;
      data[i * 4 + 1] = s.y - ny * inset;
      data[i * 4 + 2] = nx;
      data[i * 4 + 3] = ny;
      this.poreInfoData[i * 4] = radius;
      this.poreInfoData[i * 4 + 1] = hashUnit(i * 7919 + 13);
      this.poreInfoData[i * 4 + 2] = 0;
      this.poreInfoData[i * 4 + 3] = depth;
    }
    this.poreStatic.upload(data);
    this.poreInfo?.upload(this.poreInfoData);
    if (!this.poreVao) {
      this.poreVao = createVertexArray(gl, [
        { buffer: this.corner as WebGLBuffer, attributes: [{ location: 0, size: 2 }] },
        { buffer: this.poreStatic.buffer, attributes: [{ location: 1, size: 4, divisor: 1 }] },
        { buffer: (this.poreInfo as DynamicBuffer).buffer, attributes: [{ location: 2, size: 4, divisor: 1 }] }
      ]);
    }
    this.poreCount = count;
    this.poreOccupancyKey = null;
  }

  private createMesh(data: Float32Array): Mesh {
    const gl = this.ctx.gl;
    const buffer = createBuffer(gl, gl.ARRAY_BUFFER, data);
    const stride = VERTEX_FLOATS * 4;
    const vao = createVertexArray(gl, [
      {
        buffer,
        attributes: [
          { location: 0, size: 2, stride, offset: 0 },
          { location: 1, size: 4, stride, offset: 8 },
          { location: 2, size: 4, stride, offset: 24 }
        ]
      }
    ]);
    return { vao, buffer, count: data.length / VERTEX_FLOATS, mode: gl.TRIANGLE_STRIP };
  }

  private drawMesh(mesh: Mesh | null): void {
    if (!mesh || mesh.count === 0) return;
    const gl = this.ctx.gl;
    gl.bindVertexArray(mesh.vao);
    gl.drawArrays(mesh.mode, 0, mesh.count);
    gl.bindVertexArray(null);
  }

  private deleteMesh(mesh: Mesh | null): void {
    if (!mesh || !this.ctx) return;
    this.ctx.gl.deleteVertexArray(mesh.vao);
    this.ctx.gl.deleteBuffer(mesh.buffer);
  }

  // ---------------------------------------------------------------- per frame

  private updateEmbers(frame: FrameInputs): void {
    const count = frame.ventCount;
    if (this.emberData.length < count * 4) {
      this.emberData = new Float32Array(count * 4);
      this.mouthData = new Float32Array(count * 3);
      this.shimmerData = new Float32Array(count * 4);
      this.shimmerStrengthData = new Float32Array(count);
      const smoothed = new Float32Array(count);
      smoothed.set(this.smoothedSignal.subarray(0, Math.min(this.smoothedSignal.length, count)));
      this.smoothedSignal = smoothed;
    }
    let maxBase = 0;
    for (let i = 0; i < count; i += 1) maxBase = Math.max(maxBase, frame.ventBaseActivity[i]);
    const blend = 1 - Math.exp(-Math.min(0.25, frame.dtSeconds) * 2.5);
    const W = frame.worldWidth;
    const H = frame.worldHeight;
    const shimmerHeight = SHIMMER.heightFrac * H;
    let spill = 0;
    let shimmer = 0;
    let bandTop = Number.POSITIVE_INFINITY;
    let bandBottom = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < count; i += 1) {
      const base = Math.max(0.05, frame.ventBaseActivity[i]);
      const swing = (frame.ventActivity[i] - base) / base;
      const flicker = Math.sin(frame.timeSeconds * (0.9 + i * 0.13) + i * 2.1) * 0.25;
      const target = Math.max(-1, Math.min(1, swing * 2 + frame.ventPulse[i] * 1.2 + flicker));
      this.smoothedSignal[i] += (target - this.smoothedSignal[i]) * blend;
      const scale = VENTS.emberMinRadiusScale + (1 - VENTS.emberMinRadiusScale) * Math.sqrt(base / Math.max(0.05, maxBase));
      const pulse = 1 + VENTS.emberPulse * this.smoothedSignal[i];
      const o = i * 4;
      const radius = VENTS.emberRadiusFrac * W * scale;
      this.emberData[o] = frame.ventX[i];
      this.emberData[o + 1] = frame.ventY[i];
      this.emberData[o + 2] = radius;
      this.emberData[o + 3] = VENTS.emberAlpha * pulse * (0.75 + 0.25 * scale);
      const specIndex = frame.ventSpecIndex[i];
      const spec = specIndex >= 0 ? (geometryVentSpecs(this.variant)[specIndex] ?? null) : null;
      const mouthHalf = spec ? mouthHalfWidth(spec, W, H, this.variant) : frame.ventRadius[i] * 0.4;
      // Alkaline towers are warm, not incandescent: a faint glow instead of an ember.
      const cool = isTerrarium(this.variant) && geometryVentChemistry(this.variant, specIndex).kind === "alkaline";
      if (cool) this.emberData[o + 3] *= ALKALINE.glowScale;
      this.mouthData[i * 3] = mouthHalf * VENTS.mouthCoreScale;
      this.mouthData[i * 3 + 1] = VENTS.mouthCoreAlpha * pulse * (cool ? ALKALINE.coreScale : 1);
      this.mouthData[i * 3 + 2] = cool ? 1 : 0;

      // Ember spill around the chimney base (geometry), breathing with the vent.
      if (spec && spill < MAX_SPILL) {
        const left = geometryChimneyPoint(this.variant, spec, W, H, -1, 1, 1);
        const right = geometryChimneyPoint(this.variant, spec, W, H, 1, 1, 1);
        const s = spill * 4;
        this.spill[s] = (left.x + right.x) * 0.5;
        this.spill[s + 1] = left.y;
        this.spill[s + 2] = W * SEDIMENT.emberSpillRadiusFrac * (0.6 + 0.4 * scale);
        this.spill[s + 3] = scale * pulse * Math.min(1.6, frame.ventActivity[i] / base) * (cool ? 0.15 : 1);
        spill += 1;
      }

      // Shimmer region over the mouth; strength from activity and pulses.
      const strength = Math.max(0, Math.min(1.2, (frame.ventActivity[i] / Math.max(0.05, maxBase)) * (0.8 + 0.2 * pulse) + frame.ventPulse[i] * 0.5)) * (cool ? 0.4 : 1);
      if (strength > 0.05) {
        const k = shimmer * 4;
        this.shimmerData[k] = frame.ventX[i];
        this.shimmerData[k + 1] = frame.ventY[i];
        this.shimmerData[k + 2] = Math.max(mouthHalf * 1.6, radius * SHIMMER.widthScale);
        this.shimmerData[k + 3] = shimmerHeight * (0.7 + 0.3 * scale);
        this.shimmerStrengthData[shimmer] = strength;
        bandTop = Math.min(bandTop, frame.ventY[i] - shimmerHeight);
        bandBottom = Math.max(bandBottom, frame.ventY[i] + shimmerHeight * 0.15);
        shimmer += 1;
      }
    }
    this.spillCount = spill;
    this.emberCount = count;
    this.shimmerCount = shimmer;
    this.emberInstances?.upload(this.emberData, count * 4);
    this.emberMouth?.upload(this.mouthData, count * 3);
    if (shimmer > 0) {
      this.shimmerRegions?.upload(this.shimmerData, shimmer * 4);
      this.shimmerStrength?.upload(this.shimmerStrengthData, shimmer);
      // Device rows (row 0 = bottom of the screen), padded for the displacement.
      const deviceHeight = this.ctx.deviceHeight;
      const pad = 8;
      const y0 = Math.max(0, Math.floor((1 - bandBottom / H) * deviceHeight) - pad);
      const y1 = Math.min(deviceHeight, Math.ceil((1 - bandTop / H) * deviceHeight) + pad);
      // Quantise the height so the copy target is not recreated every frame.
      const height = Math.min(deviceHeight - y0, Math.ceil((y1 - y0) / 32) * 32);
      this.copyRows.y0 = y0;
      this.copyRows.height = Math.max(0, height);
    } else {
      this.copyRows.height = 0;
    }
  }

  /**
   * WP-31 pores. Worker mode: the sim's real sites (`habitat.pores`, f32 x3: x, y,
   * radius) and occupancy (`habitat.poreOccupancy`, u8 cells sheltering per pore);
   * occupied pores glow. In-process mode (or before the first habitat snapshot) the
   * generatePoreSites fallback from rebuild() stays, with no occupancy.
   */
  private updatePores(frame: FrameInputs): void {
    const codec = frame.source?.codec;
    if (!codec || codec === this.poreOccupancyKey) return;
    const sites = codec.find("habitat.pores");
    if (!sites || sites.length < 3) return;
    const count = Math.floor(sites.length / 3);
    const signature = `${frame.worldWidth}x${frame.worldHeight}:${count}:${sites[0]}:${sites[1]}:${sites[(count - 1) * 3]}`;
    if (signature !== this.poreSignature) {
      this.setPores(count, (i) => ({ x: sites[i * 3], y: sites[i * 3 + 1], radius: sites[i * 3 + 2] }), frame.worldWidth, frame.worldHeight);
      this.poreSignature = signature;
    }
    this.poreOccupancyKey = codec;
    const occupancy = codec.find("habitat.poreOccupancy");
    if (!occupancy) return;
    const n = Math.min(this.poreCount, occupancy.length);
    let changed = false;
    for (let i = 0; i < n; i += 1) {
      // One sheltering cell already reads; two or more is full brightness.
      const value = Math.min(1, occupancy[i] / PORES.fullOccupancy);
      if (value !== this.poreInfoData[i * 4 + 2]) {
        this.poreInfoData[i * 4 + 2] = value;
        changed = true;
      }
    }
    if (changed) this.poreInfo?.upload(this.poreInfoData);
  }

  /**
   * WP-31 mats/stromatolites: `habitat.mats` is f32 px of growth per floor bin
   * (bin i covers x in [binWidth*i, binWidth*(i+1)), binWidth in ext.habitat).
   * Uploaded as an R8 texture normalised by MATS.maxHeightPx (worker mode only).
   */
  /** Evolution v4 banded stromatolites: upload the layer record (MAT_MAX_BANDS x bins, RGBA). */
  private updateMatBands(bands: Uint8Array | null | undefined, bins: number): void {
    const gl = this.ctx.gl;
    if (!bands || bins === 0 || bands.length !== bins * MAT_MAX_BANDS * 4) {
      this.matBandBins = 0;
      return;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.matBandTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (this.matBandBins !== bins) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, MAT_MAX_BANDS, bins, 0, gl.RGBA, gl.UNSIGNED_BYTE, bands);
    else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, MAT_MAX_BANDS, bins, gl.RGBA, gl.UNSIGNED_BYTE, bands);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.matBandBins = bins;
  }

  private updateMats(frame: FrameInputs): void {
    const codec = frame.source?.codec;
    if (!codec || codec === this.matKey) return;
    this.matKey = codec;
    const mats = codec.find("habitat.mats");
    this.updateMatBands(codec.find("habitat.matBands") as Uint8Array | null | undefined, mats ? mats.length : 0);
    const ext = codec.snapshot.ext?.habitat as { binWidth?: number } | undefined;
    const binWidth = typeof ext?.binWidth === "number" && ext.binWidth > 0 ? ext.binWidth : 8;
    const gl = this.ctx.gl;
    if (!mats || mats.length === 0) {
      if (this.matBins === 0) return;
      this.matData.fill(0);
    } else {
      if (mats.length !== this.matBins || this.matData.length !== mats.length) {
        this.matData = new Uint8Array(mats.length);
      }
      const inverse = 255 / MATS.maxHeightPx;
      let any = 0;
      for (let i = 0; i < mats.length; i += 1) {
        const q = Math.round(Math.max(0, Math.min(255, mats[i] * inverse)));
        this.matData[i] = q;
        any |= q;
      }
      this.matSpan = mats.length * binWidth;
      if (any === 0 && this.matBins === mats.length && this.matEmpty) return;
      this.matEmpty = any === 0;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.matTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (this.matData.length !== this.matBins) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, this.matData.length, 1, 0, gl.RED, gl.UNSIGNED_BYTE, this.matData);
      this.matBins = this.matData.length;
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.matData.length, 1, gl.RED, gl.UNSIGNED_BYTE, this.matData);
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
}

/** Joins a triangle strip onto `vertices` with two degenerate vertices. */
function appendStrip(vertices: number[], strip: number[]): void {
  if (strip.length === 0) return;
  if (vertices.length > 0) {
    const end = vertices.length;
    for (let k = end - VERTEX_FLOATS; k < end; k += 1) vertices.push(vertices[k]);
    for (let k = 0; k < VERTEX_FLOATS; k += 1) vertices.push(strip[k]);
  }
  for (const value of strip) vertices.push(value);
}

function mouthHalfWidth(vent: EnvironmentVentSpec, width: number, height: number, variant: string): number {
  const left = geometryChimneyPoint(variant, vent, width, height, -1, 0, 1);
  const right = geometryChimneyPoint(variant, vent, width, height, 1, 0, 1);
  return Math.max(1, (right.x - left.x) * 0.5);
}

/**
 * Outward wall normal and depth (0 mouth - 1 base) for a pore at world (x, y): the
 * nearest classic chimney wall at that height, tangent from two surface samples.
 */
function poreWallFrame(x: number, y: number, width: number, height: number, variant: string): { nx: number; ny: number; depth: number } {
  let best = Number.POSITIVE_INFINITY;
  let result = { nx: 1, ny: 0, depth: 0.5 };
  const chimneySurfacePoint = (vent: EnvironmentVentSpec, w: number, h: number, side: number, u: number, inset: number): { x: number; y: number } =>
    geometryChimneyPoint(variant, vent, w, h, side, u, inset);
  for (const vent of geometryVentSpecs(variant)) {
    const top = chimneySurfacePoint(vent, width, height, -1, 0, 1).y;
    const base = chimneySurfacePoint(vent, width, height, -1, 1, 1).y;
    if (y < top - 4 || y > base + 4) continue;
    const u = Math.max(0, Math.min(1, (y - top) / Math.max(1, base - top)));
    const left = chimneySurfacePoint(vent, width, height, -1, u, 1);
    const right = chimneySurfacePoint(vent, width, height, 1, u, 1);
    const cx = (left.x + right.x) * 0.5;
    const half = Math.max(1, (right.x - left.x) * 0.5);
    const score = Math.abs(Math.abs(x - cx) / half - 0.9);
    if (score >= best) continue;
    best = score;
    const side = x < cx ? -1 : 1;
    const wall = side < 0 ? left : right;
    const above = chimneySurfacePoint(vent, width, height, side, Math.max(0, u - 0.02), 1);
    const tx = wall.x - above.x;
    const ty = wall.y - above.y;
    const length = Math.max(1e-6, Math.hypot(tx, ty));
    let nx = -ty / length;
    let ny = tx / length;
    if (Math.sign(nx || side) !== side) {
      nx = -nx;
      ny = -ny;
    }
    result = { nx, ny, depth: u };
  }
  return result;
}

function hashUnit(n: number): number {
  let t = (n + 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
