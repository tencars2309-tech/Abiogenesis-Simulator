// Cells (WP-53): section-5 cell look, drawn at true sim size into the entity trail buffer.
//
// Three instanced passes, back to front:
//  1. flagella: short beating ribbons; beat rate/amplitude follow the controller's
//     thrust output when the cell has a controller, else the flagellar impulse flash
//  2. colony bridges: soft membrane necks along each colony's minimum spanning tree
//     (CPU, per frame, only between members that are close), so attached members read
//     as one fused body
//  3. bodies: SDF quad per cell
//     - 16 membrane radii, periodic Catmull-Rom between them
//     - colour from the real metabolic guild (enzyme-weighted blend for mixotrophs),
//       lineage varies hue within +-15 deg and lightness, then the owner saturation formula
//     - a lit translucent body (bright centre, darker edge, brighter on the lit side) and a
//       rim highlight that is strong on the lit side and faint on the shadow side, so a
//       3-5 px cell reads as a glowing body rather than a ring
//     - nucleus dot (kept >= ~0.75 device px so it survives at true size), dim organelles
//       on larger cells, endosymbionts as larger tinted dots, parasite specks
//     - engulfer spiky rim, wall double rim, additive halo r x 2.36
//     - LOD: below 3 device px radius only body, rim and halo
import {
  BIO_PATHWAYS,
  CellFlag,
  MAX_FLAGELLA,
  MEMBRANE_POINTS,
  RENDER_DEBUG,
  UNKNOWN_GUILD,
  debugProbeStats,
  recordDebugProbe,
  type FrameInputs
} from "../frameInputs";
import type { Pass, RenderContext, RenderLayer } from "../frameGraph";
import { DynamicBuffer, GLSL_WORLD_TO_CLIP, createBuffer, createProgram, createVertexArray, deleteProgram, type Program } from "../gl";
import {
  CELLS,
  CELL_LOOK,
  COLONY_BRIDGES,
  GLOW,
  GUILD_BLEND,
  GUILD_COLORS,
  GUILD_PALETTE,
  LINEAGE,
  SATURATION,
  applySaturation,
  frameAlphaExponent,
  LOOK_STATE,
  trailAdditiveGain
} from "../tokens";

const BODY_FLOATS = 32;
const FLAGELLUM_FLOATS = 12;
const FLAGELLUM_SEGMENTS = 10;
const BRIDGE_FLOATS = 12;
/** Cell index bits in the colony sort key (colony id * this + index; exact in float64). */
const INDEX_RADIX = 32768;

const BODY_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aBody;   // x, y, radius, orientation
layout(location = 2) in vec4 aM0;
layout(location = 3) in vec4 aM1;
layout(location = 4) in vec4 aM2;
layout(location = 5) in vec4 aM3;
layout(location = 6) in vec4 aColor;  // rgb, flags
layout(location = 7) in vec4 aMisc;   // seed, energy, impulseFlash, parasite
layout(location = 8) in vec4 aSym;    // symbiont rgb, symbiont count
uniform vec2 uWorld;
uniform float uPxPerWorld;
uniform float uHaloScale;
uniform vec2 uLightDir;
out vec2 vLocal;
flat out vec4 vM0;
flat out vec4 vM1;
flat out vec4 vM2;
flat out vec4 vM3;
flat out vec4 vColor;
flat out vec4 vMisc;
flat out vec4 vSym;
flat out vec2 vLight;
flat out float vR;
${GLSL_WORLD_TO_CLIP}
void main() {
  float r = aBody.z;
  float maxM = max(max(max(aM0.x, aM0.y), max(aM0.z, aM0.w)), max(max(aM1.x, aM1.y), max(aM1.z, aM1.w)));
  maxM = max(maxM, max(max(max(aM2.x, aM2.y), max(aM2.z, aM2.w)), max(max(aM3.x, aM3.y), max(aM3.z, aM3.w))));
  float extent = max(r * uHaloScale, r * maxM * 1.45) + 2.0 / uPxPerWorld;
  vec2 offset = aCorner * extent;
  float c = cos(aBody.w);
  float s = sin(aBody.w);
  // Body frame: x along the orientation (membrane point 0).
  vLocal = vec2(c * offset.x + s * offset.y, -s * offset.x + c * offset.y);
  vLight = vec2(c * uLightDir.x + s * uLightDir.y, -s * uLightDir.x + c * uLightDir.y);
  vM0 = aM0; vM1 = aM1; vM2 = aM2; vM3 = aM3;
  vColor = aColor;
  vMisc = aMisc;
  vSym = aSym;
  vR = r;
  gl_Position = worldToClip(aBody.xy + offset);
}`;

const BODY_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
flat in vec4 vM0;
flat in vec4 vM1;
flat in vec4 vM2;
flat in vec4 vM3;
flat in vec4 vColor;
flat in vec4 vMisc;
flat in vec4 vSym;
flat in vec2 vLight;
flat in float vR;
uniform float uPxPerWorld;
uniform float uTime;
uniform float uHaloScale;
uniform float uHaloAlpha;
uniform float uRimAlpha;
uniform float uRimShadow;
uniform float uFillAlpha;
uniform float uFillCenter;
uniform float uFillEdge;
uniform float uLitSide;
uniform float uBreathe;
uniform float uNucleus;
uniform float uNucleusMinPx;
uniform float uNucleusLum;
uniform float uNucleusWhite;
uniform float uNucleusAlpha;
uniform float uOrganelleR;
uniform float uOrganelleOrbit;
uniform float uOrganelleAlpha;
uniform float uSymR;
uniform float uSymOrbit;
uniform float uSymAlpha;
uniform float uLodPx;
uniform float uRimWidth;
uniform float uWallOffset;
uniform float uWallAlpha;
uniform float uSpikeCount;
uniform float uSpikeAmp;
uniform float uMinEnergy;
uniform float uAddGain;
uniform float uAlphaExp;
out vec4 outColor;

const float TAU = 6.28318530718;

float membraneAt(float angle) {
  float m[16] = float[16](vM0.x, vM0.y, vM0.z, vM0.w, vM1.x, vM1.y, vM1.z, vM1.w,
                          vM2.x, vM2.y, vM2.z, vM2.w, vM3.x, vM3.y, vM3.z, vM3.w);
  float t = angle / TAU * 16.0;
  int i = int(floor(t));
  float f = t - float(i);
  float p0 = m[(i + 15) & 15];
  float p1 = m[i & 15];
  float p2 = m[(i + 1) & 15];
  float p3 = m[(i + 2) & 15];
  // Periodic Catmull-Rom.
  return 0.5 * ((2.0 * p1) + (-p0 + p2) * f + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * f * f + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * f * f * f);
}

// Premultiplied "over".
void over(inout vec4 dst, vec3 color, float alpha) {
  dst.rgb = color * alpha + dst.rgb * (1.0 - alpha);
  dst.a = alpha + dst.a * (1.0 - alpha);
}

float band(float x, float halfWidth, float aa) {
  return 1.0 - smoothstep(halfWidth, halfWidth + aa, abs(x));
}

float disc(vec2 p, float radius, float aa) {
  return 1.0 - smoothstep(-0.6 * aa, 0.6 * aa, length(p) - radius);
}

void main() {
  float flags = vColor.w;
  bool carnivore = mod(floor(flags / 4.0), 2.0) >= 1.0;
  bool wall = mod(floor(flags / 8.0), 2.0) >= 1.0;
  bool parasite = mod(floor(flags / 32.0), 2.0) >= 1.0;
  float seed = vMisc.x;
  float energy = mix(uMinEnergy, 1.0, clamp(vMisc.y, 0.0, 1.0));
  float flash = clamp(vMisc.z, 0.0, 1.0);
  vec3 color = vColor.rgb;

  float aa = 1.0 / uPxPerWorld;            // one device pixel in world px
  float rPx = vR * uPxPerWorld;
  bool lod = rPx < uLodPx;

  float d = length(vLocal);
  float angle = atan(vLocal.y, vLocal.x);
  if (angle < 0.0) angle += TAU;
  float R = vR * membraneAt(angle);
  if (carnivore) {
    float spikes = pow(abs(sin(angle * uSpikeCount * 0.5 + seed * TAU + uTime * 0.25)), 6.0);
    R *= 1.0 + uSpikeAmp * spikes;
  }
  // Approximate SDF (membranes are near-circular, so radial distance is close enough).
  float sd = d - R;
  float u = clamp(d / max(R, 1e-4), 0.0, 1.0);
  vec2 n = d > 1e-5 ? vLocal / d : vec2(0.0);
  float facing = dot(n, vLight);           // +1 on the lit side
  float lit = smoothstep(-0.35, 0.8, facing);

  vec4 dst = vec4(0.0);
  float inside = 1.0 - smoothstep(-0.5 * aa, 0.5 * aa, sd);

  // Lit translucent body: brighter centre, darker edge, a little brighter toward the light.
  float breathe = 1.0 + uBreathe * sin(uTime * (0.9 + 0.5 * seed) + seed * TAU);
  float lum = (mix(uFillCenter, uFillEdge, u * u) + uLitSide * facing * u) * breathe;
  over(dst, color * lum, uFillAlpha * inside * energy);

  if (!lod) {
    // Nucleus: slightly off-centre and drifting; never smaller than ~0.75 device px.
    vec2 nOff = vec2(cos(uTime * 0.21 + seed * 9.0), sin(uTime * 0.17 + seed * 5.0)) * vR * 0.08;
    float nucleusR = max(vR * uNucleus, uNucleusMinPx * aa);
    float nucleus = disc(vLocal - nOff, nucleusR, aa);
    over(dst, mix(color, vec3(1.0), uNucleusWhite) * uNucleusLum, uNucleusAlpha * nucleus * energy);
    // Organelles only where they resolve (they are sub-pixel mush on small cells).
    float organelleVis = smoothstep(5.0, 8.0, rPx);
    if (organelleVis > 0.0) {
      for (int k = 0; k < ${CELLS.organelleCount}; k++) {
        float fk = float(k);
        float a = seed * TAU + fk * 2.094 + uTime * (0.28 + 0.07 * fk) * (mod(fk, 2.0) < 1.0 ? 1.0 : -1.0);
        vec2 p = vec2(cos(a), sin(a)) * vR * uOrganelleOrbit * (0.85 + 0.15 * sin(uTime * 0.5 + fk));
        float dotMask = disc(vLocal - p, vR * uOrganelleR, aa);
        over(dst, mix(color, vec3(1.0), 0.45) * 0.85, uOrganelleAlpha * organelleVis * dotMask * inside * energy);
      }
    }
    // Endosymbionts: larger tinted dots on a slow shared orbit.
    float symCount = vSym.w;
    if (symCount > 0.5) {
      float symR = max(vR * uSymR, 0.6 * aa);
      for (int k = 0; k < ${CELL_LOOK.symbiontMax}; k++) {
        float fk = float(k);
        if (fk >= symCount) break;
        float a = seed * 11.0 + fk * TAU / min(symCount, ${CELL_LOOK.symbiontMax.toFixed(1)}) + uTime * 0.09;
        vec2 p = vec2(cos(a), sin(a)) * vR * uSymOrbit;
        float m = disc(vLocal - p, symR, aa);
        over(dst, vSym.rgb, uSymAlpha * m * inside * energy);
      }
    }
    if (parasite) {
      for (int k = 0; k < 3; k++) {
        float fk = float(k);
        float a = seed * 17.0 + fk * 2.4 + uTime * 0.12;
        vec2 p = vec2(cos(a), sin(a)) * vR * (0.3 + 0.2 * fk);
        float sp = 1.0 - smoothstep(max(vR * 0.06, 0.4 * aa), max(vR * 0.06, 0.4 * aa) + aa, length(vLocal - p));
        over(dst, vec3(0.02, 0.02, 0.03), 0.7 * sp * inside);
      }
    }
  }

  // Rim (membrane stroke) just inside the edge: strong on the lit side, faint in shadow.
  float rimHalf = max(0.5 * aa, 0.5 * vR * uRimWidth);
  float rim = band(sd + rimHalf, rimHalf, aa);
  float rimLit = mix(uRimShadow, 1.0, lit);
  vec3 rimColor = mix(color, vec3(1.0), 0.06 + 0.14 * lit + 0.35 * flash);
  over(dst, rimColor, min(1.0, uRimAlpha * rim * rimLit * energy * (1.0 + 0.3 * flash)));
  if (wall) {
    float wallRim = band(sd - vR * uWallOffset, max(0.4 * aa, rimHalf * 0.7), aa);
    over(dst, mix(color, vec3(0.85, 0.9, 1.0), 0.5), uRimAlpha * uWallAlpha * wallRim * mix(0.45, 1.0, lit) * energy);
  }

  // Additive halo (alpha stays untouched so it adds light rather than covering).
  float hr = vR * uHaloScale;
  float h = clamp(1.0 - d / hr, 0.0, 1.0);
  float halo = h * h * uHaloAlpha * energy * (1.0 + 0.6 * flash);

  // Frame-rate independent coverage: alpha tuned per 1/60 s.
  float a = dst.a;
  float aEff = a > 0.0 ? 1.0 - pow(1.0 - min(a, 0.999), uAlphaExp) : 0.0;
  vec3 rgb = a > 0.0 ? dst.rgb * (aEff / a) : vec3(0.0);
  rgb += color * halo * uAddGain;
  if (aEff <= 0.0 && halo <= 0.0) discard;
  outColor = vec4(rgb, aEff);
}`;

const BRIDGE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aSeg;    // ax, ay, bx, by
layout(location = 2) in vec4 aRad;    // rA, rB, energy, unused
layout(location = 3) in vec4 aTint;   // rgb, unused
uniform vec2 uWorld;
uniform float uPxPerWorld;
out vec2 vP;                           // along (world px from A), across
flat out float vLen;
flat out vec4 vRad;
flat out vec3 vColor;
${GLSL_WORLD_TO_CLIP}
void main() {
  vec2 a = aSeg.xy;
  vec2 b = aSeg.zw;
  vec2 axis = b - a;
  float len = max(length(axis), 1e-4);
  vec2 dir = axis / len;
  vec2 nrm = vec2(-dir.y, dir.x);
  float half_ = max(aRad.x, aRad.y) + 1.5 / uPxPerWorld;
  float along = (aCorner.x * 0.5 + 0.5) * len;
  float across = aCorner.y * half_;
  vP = vec2(along, across);
  vLen = len;
  vRad = aRad;
  vColor = aTint.rgb;
  gl_Position = worldToClip(a + dir * along + nrm * across);
}`;

const BRIDGE_FS = `#version 300 es
precision highp float;
in vec2 vP;
flat in float vLen;
flat in vec4 vRad;
flat in vec3 vColor;
uniform float uPxPerWorld;
uniform float uWaist;
uniform float uFillAlpha;
uniform float uFillLum;
uniform float uRimAlpha;
uniform float uMinEnergy;
uniform float uAlphaExp;
out vec4 outColor;
void main() {
  float aa = 1.0 / uPxPerWorld;
  float rA = vRad.x;
  float rB = vRad.y;
  float t = clamp(vP.x / vLen, 0.0, 1.0);
  // Hourglass neck: full radius at the centres, narrow waist between them.
  float waist = min(rA, rB) * uWaist;
  float k = 2.0 * t - 1.0;
  float w = mix(waist, mix(rA, rB, t) * 0.92, k * k);
  float e = abs(vP.y) - w;
  float inside = 1.0 - smoothstep(-0.5 * aa, 0.5 * aa, e);
  // Only the part outside both bodies (the bodies draw on top, translucent).
  float dA = length(vP) - rA * 0.92;
  float dB = length(vec2(vP.x - vLen, vP.y)) - rB * 0.92;
  float outside = smoothstep(-0.5 * aa, 0.5 * aa, min(dA, dB));
  float energy = mix(uMinEnergy, 1.0, clamp(vRad.z, 0.0, 1.0));
  float rimHalf = max(0.5 * aa, 0.06 * min(rA, rB));
  float rim = 1.0 - smoothstep(rimHalf, rimHalf + aa, abs(e + rimHalf));
  vec4 dst = vec4(vColor * uFillLum, 1.0) * (uFillAlpha * inside * outside * energy);
  float ra = uRimAlpha * rim * outside * energy;
  dst = vec4(mix(vColor, vec3(1.0), 0.1) * ra, ra) + dst * (1.0 - ra);
  float a = dst.a;
  if (a <= 0.001) discard;
  float aEff = 1.0 - pow(1.0 - min(a, 0.999), uAlphaExp);
  outColor = vec4(dst.rgb * (aEff / a), aEff);
}`;

const FLAGELLUM_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aStrip;      // t 0..1 along, side -1/+1
layout(location = 1) in vec4 aRoot;       // x, y, radius, absolute angle
layout(location = 2) in vec4 aTint;       // rgb, phase seed
layout(location = 3) in vec4 aBeat;       // drive (thrust or flash), energy, membrane multiplier, rhythmic
uniform vec2 uWorld;
uniform float uPxPerWorld;
uniform float uTime;
uniform float uLength;
uniform float uAmplitude;
uniform float uWidth;
uniform float uBeatHz;
uniform float uFlashBeatHz;
uniform float uIdleAmp;
uniform float uDriveAmp;
out float vSide;
out float vAlpha;
out vec3 vColor;
out float vWidthScale;
${GLSL_WORLD_TO_CLIP}
void main() {
  float t = aStrip.x;
  float r = aRoot.z;
  vec2 dir = vec2(cos(aRoot.w), sin(aRoot.w));
  vec2 nrm = vec2(-dir.y, dir.x);
  float drive = clamp(aBeat.x, 0.0, 1.0);
  float hz = uBeatHz * (aBeat.w > 0.5 ? 1.5 : 1.0) + uFlashBeatHz * drive;
  float phase = aTint.w * 6.2832 + uTime * hz * 6.2832;
  float len = r * uLength * (1.0 + 0.15 * drive);
  float wave = sin(t * 7.0 - phase) * uAmplitude * r * t * mix(uIdleAmp, uDriveAmp, drive);
  vec2 p = aRoot.xy + dir * (r * aBeat.z * 0.95 + len * t) + nrm * wave;
  // Keep at least ~1.3 device px wide for AA; fade alpha by the true coverage.
  float trueWidth = uWidth * (1.0 - 0.65 * t);
  float drawWidth = max(trueWidth, 1.3 / uPxPerWorld);
  vWidthScale = trueWidth / drawWidth;
  p += nrm * aStrip.y * drawWidth * 0.5;
  vSide = aStrip.y;
  vAlpha = (1.0 - t * 0.75) * mix(0.55, 1.0, clamp(aBeat.y, 0.0, 1.0)) * (0.8 + 0.2 * drive);
  vColor = aTint.rgb;
  gl_Position = worldToClip(p);
}`;

const FLAGELLUM_FS = `#version 300 es
precision mediump float;
in float vSide;
in float vAlpha;
in vec3 vColor;
in float vWidthScale;
uniform float uAlpha;
uniform float uAlphaExp;
out vec4 outColor;
void main() {
  float edge = 1.0 - smoothstep(0.4, 1.0, abs(vSide));
  float a = uAlpha * vAlpha * edge * vWidthScale;
  float aEff = 1.0 - pow(1.0 - min(a, 0.999), uAlphaExp);
  outColor = vec4(mix(vColor, vec3(1.0), 0.2) * aEff, aEff);
}`;

// ---------------------------------------------------------------- colour

const DEG = Math.PI / 180;
const HUE_LIMIT = LINEAGE.hueRange * DEG;

function hashUnit(value: number): number {
  let t = (value * 0x9e3779b1) >>> 0;
  t = Math.imul(t ^ (t >>> 15), 0x2c1b3c6d);
  t = Math.imul(t ^ (t >>> 12), 0x297a2d39);
  return ((t ^ (t >>> 15)) >>> 0) / 4294967296;
}

/** Rotate an RGB colour's hue by `angle` radians around the grey axis (in place). */
function rotateHue(rgb: Float32Array, o: number, angle: number): void {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const k = (1 - c) / 3;
  const q = Math.sqrt(1 / 3) * s;
  const r = rgb[o];
  const g = rgb[o + 1];
  const b = rgb[o + 2];
  rgb[o] = r * (c + k) + g * (k - q) + b * (k + q);
  rgb[o + 1] = r * (k + q) + g * (c + k) + b * (k - q);
  rgb[o + 2] = r * (k - q) + g * (k + q) + b * (c + k);
}

/** Guild base colour: enzyme-weighted blend of the guild palette (mixotrophs blend). */
function guildBaseColor(frame: FrameInputs, index: number, out: Float32Array, o: number): void {
  if (frame.bioSource === "none") {
    // No bio data (old saves): legacy trait proxy.
    const flags = frame.cellFlags[index];
    const proxy = flags & CellFlag.carnivore ? GUILD_COLORS.engulfer : flags & CellFlag.parasite ? GUILD_COLORS.parasite : GUILD_COLORS.heterotroph;
    out[o] = proxy[0];
    out[o + 1] = proxy[1];
    out[o + 2] = proxy[2];
    return;
  }
  const base = index * BIO_PATHWAYS;
  const enzymes = frame.cellEnzymes;
  let r = 0;
  let g = 0;
  let b = 0;
  let total = 0;
  for (let k = 0; k < BIO_PATHWAYS; k += 1) {
    const e = enzymes[base + k] * GUILD_BLEND.emphasis[k];
    if (e <= 0) continue;
    const w = Math.pow(e, GUILD_BLEND.sharpness);
    const c = GUILD_PALETTE[k];
    r += c[0] * w;
    g += c[1] * w;
    b += c[2] * w;
    total += w;
  }
  if (total <= 1e-6) {
    const c = GUILD_PALETTE[0];
    out[o] = c[0];
    out[o + 1] = c[1];
    out[o + 2] = c[2];
    return;
  }
  out[o] = r / total;
  out[o + 1] = g / total;
  out[o + 2] = b / total;
}

/**
 * Display colour: guild hue (enzyme-weighted), lineage variation from the colour
 * genome within +-15 deg and +-lightness, then the section-5 saturation formula.
 */
export function cellDisplayColor(frame: FrameInputs, index: number, out: Float32Array, o: number, saturation: number = SATURATION.value): void {
  guildBaseColor(frame, index, out, o);
  const gr = frame.cellColor[index * 3];
  const gg = frame.cellColor[index * 3 + 1];
  const gb = frame.cellColor[index * 3 + 2];
  // Colour-genome hue drives the lineage shift; near-white genomes fall back to a lineage hash.
  const max = Math.max(gr, gg, gb);
  const min = Math.min(gr, gg, gb);
  const chroma = max - min;
  let hue = 0;
  if (chroma > 1e-4) {
    if (max === gr) hue = ((gg - gb) / chroma + 6) % 6;
    else if (max === gg) hue = (gb - gr) / chroma + 2;
    else hue = (gr - gg) / chroma + 4;
    hue /= 6;
  }
  const lineageJitter = hashUnit(frame.cellLineage[index]) * 2 - 1;
  const genomeWeight = Math.min(1, chroma * 3);
  const shift = ((hue * 2 - 1) * genomeWeight + lineageJitter * 0.6 * (1 - genomeWeight)) * HUE_LIMIT;
  rotateHue(out, o, shift < -HUE_LIMIT ? -HUE_LIMIT : shift > HUE_LIMIT ? HUE_LIMIT : shift);
  const lightness = 1 + (((gr + gg + gb) / 3 - 0.75) * 2 + lineageJitter * 0.3) * LINEAGE.lightnessRange;
  out[o] *= lightness;
  out[o + 1] *= lightness;
  out[o + 2] *= lightness;
  applySaturation(out, o, saturation);
}

/** Symbiont tint: its guild colour brightened, or warm green when the guild is unknown. */
function symbiontColor(guild: number, out: Float32Array, o: number): void {
  const c = guild !== UNKNOWN_GUILD && guild < BIO_PATHWAYS ? GUILD_PALETTE[guild] : GUILD_BLEND.symbiontDefaultRgb;
  out[o] = Math.min(1, c[0] * 1.1);
  out[o + 1] = Math.min(1, c[1] * 1.1);
  out[o + 2] = Math.min(1, c[2] * 1.1);
  applySaturation(out, o);
}

/**
 * Per-cell display-colour cache keyed by cell id (open addressing, typed arrays).
 * A cell's colour only changes when its enzymes, colour genome, lineage or flags
 * change, so most frames are a signature check and a copy. Entries of dead cells
 * are dropped wholesale when the table fills up.
 */
class ColorCache {
  private size = 0;
  private mask = 0;
  private keys = new Uint32Array(0); // id + 1 (0 = empty)
  private sigs = new Float64Array(0);
  private rgb = new Float32Array(0);
  private used = 0;

  get(frame: FrameInputs, index: number, out: Float32Array, o: number): void {
    if (this.size < frame.cellCount * 4) this.reset(frame.cellCount * 4);
    const key = (frame.cellId[index] + 1) >>> 0;
    const e = index * BIO_PATHWAYS;
    const enz = frame.cellEnzymes;
    const col = frame.cellColor;
    const sig =
      enz[e] + enz[e + 1] * 3.1 + enz[e + 2] * 9.7 + enz[e + 3] * 29.3 + enz[e + 4] * 87.1 +
      col[index * 3] * 263.9 + col[index * 3 + 1] * 797.3 + col[index * 3 + 2] * 2399.1 +
      frame.cellFlags[index] * 7211.0 + (frame.bioSource === "none" ? 0.5 : 0);
    let slot = Math.imul(key, 0x9e3779b1) >>> 0 & this.mask;
    for (;;) {
      const k = this.keys[slot];
      if (k === key) {
        const p = slot * 3;
        if (this.sigs[slot] !== sig) {
          cellDisplayColor(frame, index, this.rgb, p);
          this.sigs[slot] = sig;
        }
        out[o] = this.rgb[p];
        out[o + 1] = this.rgb[p + 1];
        out[o + 2] = this.rgb[p + 2];
        return;
      }
      if (k === 0) break;
      slot = (slot + 1) & this.mask;
    }
    if (this.used * 2 >= this.size) {
      // Mostly dead ids: start over (live cells refill over the next frame).
      this.keys.fill(0);
      this.used = 0;
      slot = Math.imul(key, 0x9e3779b1) >>> 0 & this.mask;
    }
    const p = slot * 3;
    this.keys[slot] = key;
    this.sigs[slot] = sig;
    this.used += 1;
    cellDisplayColor(frame, index, this.rgb, p);
    out[o] = this.rgb[p];
    out[o + 1] = this.rgb[p + 1];
    out[o + 2] = this.rgb[p + 2];
  }

  private reset(minSize: number): void {
    let size = 1024;
    while (size < minSize) size *= 2;
    this.size = size;
    this.mask = size - 1;
    this.keys = new Uint32Array(size);
    this.sigs = new Float64Array(size);
    this.rgb = new Float32Array(size * 3);
    this.used = 0;
  }
}

// ---------------------------------------------------------------- layer

export class CellsLayer implements RenderLayer {
  readonly name = "cells";
  readonly passes = ["cells"] as const;
  private ctx!: RenderContext;
  private body: Program | null = null;
  private flagellum: Program | null = null;
  private bridge: Program | null = null;
  private corner: WebGLBuffer | null = null;
  private strip: WebGLBuffer | null = null;
  private bodyBuffer: DynamicBuffer | null = null;
  private flagBuffer: DynamicBuffer | null = null;
  private bridgeBuffer: DynamicBuffer | null = null;
  private bodyVao: WebGLVertexArrayObject | null = null;
  private flagVao: WebGLVertexArrayObject | null = null;
  private bridgeVao: WebGLVertexArrayObject | null = null;
  private bodyData = new Float32Array(0);
  private flagData = new Float32Array(0);
  private bridgeData = new Float32Array(0);
  /** Display colour per cell this frame (3 per cell), shared by bodies, flagella and bridges. */
  private colors = new Float32Array(0);
  private symScratch = new Float32Array(3);
  private colorCache = new ColorCache();
  private lookVersion = LOOK_STATE.version;
  // Colony MST scratch (pooled).
  private colonyKeys = new Float64Array(0);
  private members = new Int32Array(0);
  private inTree = new Uint8Array(0);
  private best = new Float32Array(0);
  private parent = new Int32Array(0);
  private bodyCount = 0;
  private flagCount = 0;
  private bridgeCount = 0;

  init(ctx: RenderContext): void {
    this.ctx = ctx;
    const gl = ctx.gl;
    this.body = createProgram(gl, "cells.body", BODY_VS, BODY_FS);
    this.flagellum = createProgram(gl, "cells.flagellum", FLAGELLUM_VS, FLAGELLUM_FS);
    this.bridge = createProgram(gl, "cells.bridge", BRIDGE_VS, BRIDGE_FS);
    this.corner = createBuffer(gl, gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
    const strip = new Float32Array((FLAGELLUM_SEGMENTS + 1) * 4);
    for (let i = 0; i <= FLAGELLUM_SEGMENTS; i += 1) strip.set([i / FLAGELLUM_SEGMENTS, -1, i / FLAGELLUM_SEGMENTS, 1], i * 4);
    this.strip = createBuffer(gl, gl.ARRAY_BUFFER, strip);
    this.bodyBuffer = new DynamicBuffer(gl, 256 * BODY_FLOATS * 4);
    this.flagBuffer = new DynamicBuffer(gl, 256 * FLAGELLUM_FLOATS * 4);
    this.bridgeBuffer = new DynamicBuffer(gl, 256 * BRIDGE_FLOATS * 4);
    const bs = BODY_FLOATS * 4;
    this.bodyVao = createVertexArray(gl, [
      { buffer: this.corner, attributes: [{ location: 0, size: 2 }] },
      {
        buffer: this.bodyBuffer.buffer,
        attributes: [1, 2, 3, 4, 5, 6, 7, 8].map((location, k) => ({ location, size: 4, stride: bs, offset: k * 16, divisor: 1 }))
      }
    ]);
    const fs = FLAGELLUM_FLOATS * 4;
    this.flagVao = createVertexArray(gl, [
      { buffer: this.strip, attributes: [{ location: 0, size: 2 }] },
      {
        buffer: this.flagBuffer.buffer,
        attributes: [1, 2, 3].map((location, k) => ({ location, size: 4, stride: fs, offset: k * 16, divisor: 1 }))
      }
    ]);
    const brs = BRIDGE_FLOATS * 4;
    this.bridgeVao = createVertexArray(gl, [
      { buffer: this.corner, attributes: [{ location: 0, size: 2 }] },
      {
        buffer: this.bridgeBuffer.buffer,
        attributes: [1, 2, 3].map((location, k) => ({ location, size: 4, stride: brs, offset: k * 16, divisor: 1 }))
      }
    ]);
  }

  resize(): void {}

  update(frame: FrameInputs): void {
    const t0 = RENDER_DEBUG.probe ? performance.now() : 0;
    const count = frame.cellCount;
    if (this.bodyData.length < count * BODY_FLOATS) this.bodyData = new Float32Array(growCapacity(this.bodyData.length / BODY_FLOATS, count) * BODY_FLOATS);
    if (this.colors.length < count * 3) this.colors = new Float32Array(growCapacity(this.colors.length / 3, count) * 3);
    let flagTotal = 0;
    for (let i = 0; i < count; i += 1) flagTotal += frame.cellFlagellaCount[i];
    if (this.flagData.length < flagTotal * FLAGELLUM_FLOATS) this.flagData = new Float32Array(growCapacity(this.flagData.length / FLAGELLUM_FLOATS, flagTotal) * FLAGELLUM_FLOATS);
    const body = this.bodyData;
    const flag = this.flagData;
    const colors = this.colors;
    const sym = this.symScratch;
    let f = 0;
    for (let i = 0; i < count; i += 1) {
      const o = i * BODY_FLOATS;
      const radius = frame.cellRadius[i] * CELLS.sizeScale;
      const orientation = frame.cellOrientation[i];
      body[o] = frame.cellX[i];
      body[o + 1] = frame.cellY[i];
      body[o + 2] = radius;
      body[o + 3] = orientation;
      const m = i * MEMBRANE_POINTS;
      for (let k = 0; k < MEMBRANE_POINTS; k += 1) body[o + 4 + k] = frame.cellMembrane[m + k];
      const c = i * 3;
      if (this.lookVersion !== LOOK_STATE.version) {
        // Saturation changed at runtime (Lively): recompute every cell colour.
        this.colorCache = new ColorCache();
        this.lookVersion = LOOK_STATE.version;
      }
      this.colorCache.get(frame, i, colors, c);
      body[o + 20] = colors[c];
      body[o + 21] = colors[c + 1];
      body[o + 22] = colors[c + 2];
      body[o + 23] = frame.cellFlags[i];
      const seed = hashUnit(frame.cellId[i]);
      body[o + 24] = seed;
      body[o + 25] = frame.cellEnergy[i];
      body[o + 26] = frame.cellImpulseFlash[i];
      body[o + 27] = frame.cellParasite[i];
      const symbionts = frame.cellSymbionts[i];
      if (symbionts > 0) {
        symbiontColor(frame.cellSymbiontGuild[i], sym, 0);
        body[o + 28] = sym[0];
        body[o + 29] = sym[1];
        body[o + 30] = sym[2];
        body[o + 31] = Math.min(CELL_LOOK.symbiontMax, symbionts);
      } else {
        body[o + 28] = body[o + 29] = body[o + 30] = body[o + 31] = 0;
      }

      const flagella = frame.cellFlagellaCount[i];
      if (flagella > 0) {
        // Controller thrust drives the beat when the cell has a controller; else the impulse flash.
        const flash = frame.cellImpulseFlash[i];
        const thrust = frame.cellHasController[i] ? Math.abs(frame.cellThrust[i]) : 0;
        const drive = thrust > flash ? thrust : flash;
        for (let k = 0; k < flagella; k += 1) {
          const angle = frame.cellFlagellaAngles[i * MAX_FLAGELLA + k];
          const p = f * FLAGELLUM_FLOATS;
          flag[p] = frame.cellX[i];
          flag[p + 1] = frame.cellY[i];
          flag[p + 2] = radius;
          flag[p + 3] = orientation + angle;
          flag[p + 4] = colors[c];
          flag[p + 5] = colors[c + 1];
          flag[p + 6] = colors[c + 2];
          flag[p + 7] = (seed + k * 0.37) % 1;
          flag[p + 8] = drive;
          flag[p + 9] = frame.cellEnergy[i];
          flag[p + 10] = membraneMultiplierAt(frame.cellMembrane, m, angle);
          flag[p + 11] = frame.cellFlags[i] & CellFlag.rhythmic ? 1 : 0;
          f += 1;
        }
      }
    }
    this.bodyCount = count;
    this.flagCount = f;
    const t1 = RENDER_DEBUG.probe ? performance.now() : 0;
    this.bridgeCount = this.buildBridges(frame);
    const t2 = RENDER_DEBUG.probe ? performance.now() : 0;
    this.bodyBuffer?.upload(body, count * BODY_FLOATS);
    this.flagBuffer?.upload(flag, f * FLAGELLUM_FLOATS);
    this.bridgeBuffer?.upload(this.bridgeData, this.bridgeCount * BRIDGE_FLOATS);
    if (RENDER_DEBUG.probe) {
      recordDebugProbe("cellsInstanceMs", t1 - t0);
      recordDebugProbe("cellsBridgeMs", t2 - t1);
      recordDebugProbe("cellsUploadMs", performance.now() - t2);
      recordDebugProbe("cellsUpdateMs", performance.now() - t0);
      recordDebugProbe("cells", count);
      debugProbeStats.bioSource = frame.bioSource === "codec" ? 1 : frame.bioSource === "cells" ? 2 : frame.bioSource === "debug" ? 3 : 0;
      recordDebugProbe("bridges", this.bridgeCount);
    }
  }

  /**
   * Colony bridges: group colony members (sort by colony id), then per colony a
   * Prim minimum spanning tree over member centres (colonies are small: cap 32 in
   * the sim, so O(k^2) is cheap). An edge becomes a bridge only when the two
   * members are close enough to be attached.
   */
  private buildBridges(frame: FrameInputs): number {
    const count = frame.cellCount;
    if (frame.bioSource === "none" || count < 2 || count >= INDEX_RADIX) return 0;
    if (this.colonyKeys.length < count) {
      const cap = growCapacity(this.colonyKeys.length, count);
      this.colonyKeys = new Float64Array(cap);
      this.members = new Int32Array(cap);
    }
    const keys = this.colonyKeys;
    const colony = frame.cellColony;
    let m = 0;
    for (let i = 0; i < count; i += 1) {
      const id = colony[i];
      if (id !== 0) keys[m++] = id * INDEX_RADIX + i;
    }
    if (m < 2) return 0;
    const sorted = keys.subarray(0, m).sort();
    if (this.bridgeData.length < m * BRIDGE_FLOATS) this.bridgeData = new Float32Array(growCapacity(this.bridgeData.length / BRIDGE_FLOATS, m) * BRIDGE_FLOATS);
    const xs = frame.cellX;
    const ys = frame.cellY;
    const rs = frame.cellRadius;
    const members = this.members;
    const maxGap = COLONY_BRIDGES.maxGapScale * CELLS.sizeScale;
    let bridges = 0;
    let start = 0;
    while (start < m) {
      const colonyId = Math.floor(sorted[start] / INDEX_RADIX);
      let end = start + 1;
      while (end < m && Math.floor(sorted[end] / INDEX_RADIX) === colonyId) end += 1;
      const k = end - start;
      if (k >= 2) {
        for (let j = 0; j < k; j += 1) members[j] = sorted[start + j] - colonyId * INDEX_RADIX;
        bridges = this.colonyTree(frame, members, k, xs, ys, rs, maxGap, bridges);
      }
      start = end;
    }
    return bridges;
  }

  private colonyTree(
    frame: FrameInputs,
    members: Int32Array,
    k: number,
    xs: Float32Array,
    ys: Float32Array,
    rs: Float32Array,
    maxGap: number,
    bridges: number
  ): number {
    if (this.inTree.length < k) {
      const cap = growCapacity(this.inTree.length, k);
      this.inTree = new Uint8Array(cap);
      this.best = new Float32Array(cap);
      this.parent = new Int32Array(cap);
    }
    const inTree = this.inTree;
    const best = this.best;
    const parent = this.parent;
    const first = members[0];
    inTree[0] = 1;
    for (let j = 1; j < k; j += 1) {
      const c = members[j];
      const dx = xs[c] - xs[first];
      const dy = ys[c] - ys[first];
      inTree[j] = 0;
      best[j] = dx * dx + dy * dy;
      parent[j] = 0;
    }
    const data = this.bridgeData;
    const colors = this.colors;
    const energy = frame.cellEnergy;
    for (let step = 1; step < k; step += 1) {
      let pick = -1;
      let pickD = Infinity;
      for (let j = 1; j < k; j += 1) {
        if (!inTree[j] && best[j] < pickD) {
          pickD = best[j];
          pick = j;
        }
      }
      if (pick < 0) break;
      inTree[pick] = 1;
      const a = members[parent[pick]];
      const b = members[pick];
      const reach = (rs[a] + rs[b]) * maxGap;
      if (pickD < reach * reach && pickD > 1e-6) {
        const o = bridges * BRIDGE_FLOATS;
        data[o] = xs[a];
        data[o + 1] = ys[a];
        data[o + 2] = xs[b];
        data[o + 3] = ys[b];
        data[o + 4] = rs[a] * CELLS.sizeScale;
        data[o + 5] = rs[b] * CELLS.sizeScale;
        data[o + 6] = Math.min(energy[a], energy[b]);
        data[o + 7] = 0;
        data[o + 8] = (colors[a * 3] + colors[b * 3]) * 0.5;
        data[o + 9] = (colors[a * 3 + 1] + colors[b * 3 + 1]) * 0.5;
        data[o + 10] = (colors[a * 3 + 2] + colors[b * 3 + 2]) * 0.5;
        data[o + 11] = 0;
        bridges += 1;
      }
      const px = xs[b];
      const py = ys[b];
      for (let j = 1; j < k; j += 1) {
        if (inTree[j]) continue;
        const c = members[j];
        const dx = xs[c] - px;
        const dy = ys[c] - py;
        const d2 = dx * dx + dy * dy;
        if (d2 < best[j]) {
          best[j] = d2;
          parent[j] = pick;
        }
      }
    }
    return bridges;
  }

  draw(pass: Pass): void {
    if (RENDER_DEBUG.probe) debugGpuTime(this.ctx.gl, "cellsGpuMs", () => this.drawCells(pass));
    else this.drawCells(pass);
  }

  private drawCells(pass: Pass): void {
    const gl = this.ctx.gl;
    const frame = pass.frame;
    const pxPerWorld = this.ctx.deviceWidth / Math.max(1, frame.worldWidth);
    const alphaExp = frameAlphaExponent(frame.dtSeconds);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const flagellum = this.flagellum;
    if (flagellum && this.flagVao && this.flagCount > 0) {
      gl.useProgram(flagellum.handle);
      gl.uniform2f(flagellum.u("uWorld"), frame.worldWidth, frame.worldHeight);
      gl.uniform1f(flagellum.u("uPxPerWorld"), pxPerWorld);
      gl.uniform1f(flagellum.u("uTime"), frame.timeSeconds);
      gl.uniform1f(flagellum.u("uLength"), CELLS.flagellumLength);
      gl.uniform1f(flagellum.u("uAmplitude"), CELLS.flagellumAmplitude);
      gl.uniform1f(flagellum.u("uWidth"), CELLS.flagellumWidth);
      gl.uniform1f(flagellum.u("uBeatHz"), CELLS.flagellumBeatHz);
      gl.uniform1f(flagellum.u("uFlashBeatHz"), CELLS.flagellumFlashBeatHz);
      gl.uniform1f(flagellum.u("uIdleAmp"), CELL_LOOK.flagellumIdleAmp);
      gl.uniform1f(flagellum.u("uDriveAmp"), CELL_LOOK.flagellumDriveAmp);
      gl.uniform1f(flagellum.u("uAlpha"), CELLS.flagellumAlpha);
      gl.uniform1f(flagellum.u("uAlphaExp"), alphaExp);
      gl.bindVertexArray(this.flagVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (FLAGELLUM_SEGMENTS + 1) * 2, this.flagCount);
    }

    const bridge = this.bridge;
    if (bridge && this.bridgeVao && this.bridgeCount > 0) {
      gl.useProgram(bridge.handle);
      gl.uniform2f(bridge.u("uWorld"), frame.worldWidth, frame.worldHeight);
      gl.uniform1f(bridge.u("uPxPerWorld"), pxPerWorld);
      gl.uniform1f(bridge.u("uWaist"), COLONY_BRIDGES.waist);
      gl.uniform1f(bridge.u("uFillAlpha"), COLONY_BRIDGES.fillAlpha);
      gl.uniform1f(bridge.u("uFillLum"), CELL_LOOK.fillEdgeLum);
      gl.uniform1f(bridge.u("uRimAlpha"), COLONY_BRIDGES.rimAlpha);
      gl.uniform1f(bridge.u("uMinEnergy"), CELLS.minEnergyBrightness);
      gl.uniform1f(bridge.u("uAlphaExp"), alphaExp);
      gl.bindVertexArray(this.bridgeVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.bridgeCount);
    }

    const body = this.body;
    if (body && this.bodyVao && this.bodyCount > 0) {
      gl.useProgram(body.handle);
      gl.uniform2f(body.u("uWorld"), frame.worldWidth, frame.worldHeight);
      gl.uniform1f(body.u("uPxPerWorld"), pxPerWorld);
      gl.uniform1f(body.u("uTime"), frame.timeSeconds);
      gl.uniform1f(body.u("uHaloScale"), GLOW.haloRadiusScale);
      gl.uniform1f(body.u("uHaloAlpha"), GLOW.haloPeakAlpha);
      gl.uniform2f(body.u("uLightDir"), CELL_LOOK.lightDir[0], CELL_LOOK.lightDir[1]);
      gl.uniform1f(body.u("uRimAlpha"), GLOW.membraneStrokeAlpha);
      gl.uniform1f(body.u("uRimShadow"), CELL_LOOK.rimShadowFactor);
      gl.uniform1f(body.u("uFillAlpha"), CELL_LOOK.fillAlpha);
      gl.uniform1f(body.u("uFillCenter"), CELL_LOOK.fillCenterLum);
      gl.uniform1f(body.u("uFillEdge"), CELL_LOOK.fillEdgeLum);
      gl.uniform1f(body.u("uLitSide"), CELL_LOOK.litSideLum);
      gl.uniform1f(body.u("uBreathe"), CELL_LOOK.breathe);
      gl.uniform1f(body.u("uNucleus"), CELLS.nucleusRadius);
      gl.uniform1f(body.u("uNucleusMinPx"), CELL_LOOK.nucleusMinPx);
      gl.uniform1f(body.u("uNucleusLum"), CELL_LOOK.nucleusLum);
      gl.uniform1f(body.u("uNucleusWhite"), CELL_LOOK.nucleusWhiteMix);
      gl.uniform1f(body.u("uNucleusAlpha"), CELL_LOOK.nucleusAlpha);
      gl.uniform1f(body.u("uOrganelleR"), CELLS.organelleRadius);
      gl.uniform1f(body.u("uOrganelleOrbit"), CELLS.organelleOrbit);
      gl.uniform1f(body.u("uOrganelleAlpha"), CELL_LOOK.organelleAlpha);
      gl.uniform1f(body.u("uSymR"), CELL_LOOK.symbiontRadius);
      gl.uniform1f(body.u("uSymOrbit"), CELL_LOOK.symbiontOrbit);
      gl.uniform1f(body.u("uSymAlpha"), CELL_LOOK.symbiontAlpha);
      gl.uniform1f(body.u("uLodPx"), CELLS.lodRadiusPx);
      gl.uniform1f(body.u("uRimWidth"), CELLS.rimWidth);
      gl.uniform1f(body.u("uWallOffset"), CELLS.wallRimOffset);
      gl.uniform1f(body.u("uWallAlpha"), CELLS.wallRimAlpha);
      gl.uniform1f(body.u("uSpikeCount"), CELLS.spikeCount);
      gl.uniform1f(body.u("uSpikeAmp"), CELLS.spikeAmplitude);
      gl.uniform1f(body.u("uMinEnergy"), CELLS.minEnergyBrightness);
      gl.uniform1f(body.u("uAddGain"), trailAdditiveGain(frame.dtSeconds));
      gl.uniform1f(body.u("uAlphaExp"), alphaExp);
      gl.bindVertexArray(this.bodyVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.bodyCount);
    }
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const gl = this.ctx?.gl;
    if (!gl) return;
    deleteProgram(gl, this.body);
    deleteProgram(gl, this.flagellum);
    deleteProgram(gl, this.bridge);
    if (this.corner) gl.deleteBuffer(this.corner);
    if (this.strip) gl.deleteBuffer(this.strip);
    this.bodyBuffer?.dispose();
    this.flagBuffer?.dispose();
    this.bridgeBuffer?.dispose();
    if (this.bodyVao) gl.deleteVertexArray(this.bodyVao);
    if (this.flagVao) gl.deleteVertexArray(this.flagVao);
    if (this.bridgeVao) gl.deleteVertexArray(this.bridgeVao);
    this.body = this.flagellum = this.bridge = null;
    this.bodyVao = this.flagVao = this.bridgeVao = null;
  }
}

/**
 * debugProbe=1 only: block until the GPU has finished all submitted work by reading
 * one pixel of the bound framebuffer (gl.finish does not wait in Chrome). Timing
 * pairs of these brackets a layer's GPU cost (plus one IPC round trip).
 */
export function debugGpuSync(gl: WebGL2RenderingContext): void {
  const format = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_FORMAT) as number;
  const type = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) as number;
  const buffer = type === gl.FLOAT ? new Float32Array(4) : type === gl.HALF_FLOAT ? new Uint16Array(4) : new Uint8Array(4);
  gl.readPixels(0, 0, 1, 1, format, type, buffer);
}

/** debugProbe=1 only: GPU ms of `draw` (sync-bracketed, minus an empty bracket). */
export function debugGpuTime(gl: WebGL2RenderingContext, key: string, draw: () => void): void {
  debugGpuSync(gl);
  const a = performance.now();
  debugGpuSync(gl);
  const b = performance.now();
  draw();
  debugGpuSync(gl);
  const c = performance.now();
  recordDebugProbe(key, Math.max(0, c - b - (b - a)));
}

function growCapacity(current: number, needed: number): number {
  let capacity = Math.max(256, current);
  while (capacity < needed) capacity *= 2;
  return capacity;
}

/** Linear membrane multiplier at a body-relative angle (for flagellum roots). */
function membraneMultiplierAt(membrane: Float32Array, base: number, angle: number): number {
  const turns = angle / (Math.PI * 2);
  const t = (turns - Math.floor(turns)) * MEMBRANE_POINTS;
  const i = Math.floor(t);
  const f = t - i;
  return membrane[base + (i % MEMBRANE_POINTS)] * (1 - f) + membrane[base + ((i + 1) % MEMBRANE_POINTS)] * f;
}
