// Cells (WP-20 first pass; WP-53 owns the full section-5 cell look).
// Instanced quads with an SDF fragment shader, drawn at true sim size into the
// entity trail buffer:
//  - 16 membrane radii per instance, periodic Catmull-Rom between them
//  - additive halo (r x 2.36), translucent fill at 35% luminance, rim at the token alpha
//  - nucleus at 0.26 r, three orbiting organelles, parasite specks
//  - engulfer spiky rim, wall double rim
//  - LOD: below 3 device px radius only halo + rim/fill
// Flagella are a second instanced pass of short beating ribbons under the bodies.
import { CellFlag, MAX_FLAGELLA, MEMBRANE_POINTS, type FrameInputs } from "../frameInputs";
import type { Pass, RenderContext, RenderLayer } from "../frameGraph";
import { DynamicBuffer, GLSL_WORLD_TO_CLIP, createBuffer, createProgram, createVertexArray, deleteProgram, type Program } from "../gl";
import { CELLS, GLOW, GUILD_COLORS, LINEAGE, SATURATION, applySaturation, frameAlphaExponent, trailAdditiveGain } from "../tokens";

const BODY_FLOATS = 28;
const FLAGELLUM_FLOATS = 12;
const FLAGELLUM_SEGMENTS = 10;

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
uniform vec2 uWorld;
uniform float uPxPerWorld;
uniform float uHaloScale;
out vec2 vLocal;
flat out vec4 vM0;
flat out vec4 vM1;
flat out vec4 vM2;
flat out vec4 vM3;
flat out vec4 vColor;
flat out vec4 vMisc;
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
  vM0 = aM0; vM1 = aM1; vM2 = aM2; vM3 = aM3;
  vColor = aColor;
  vMisc = aMisc;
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
flat in float vR;
uniform float uPxPerWorld;
uniform float uTime;
uniform float uHaloScale;
uniform float uHaloAlpha;
uniform float uRimAlpha;
uniform float uFillLum;
uniform float uFillAlpha;
uniform float uNucleus;
uniform float uNucleusAlpha;
uniform float uOrganelleR;
uniform float uOrganelleOrbit;
uniform float uOrganelleAlpha;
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

  vec4 dst = vec4(0.0);
  float inside = 1.0 - smoothstep(-0.5 * aa, 0.5 * aa, sd);

  // Fill: translucent body at 35% luminance.
  vec3 fill = color * uFillLum;
  over(dst, fill, uFillAlpha * inside * energy);

  if (!lod) {
    // Nucleus, slightly off-centre and drifting.
    vec2 nOff = vec2(cos(uTime * 0.21 + seed * 9.0), sin(uTime * 0.17 + seed * 5.0)) * vR * 0.08;
    float nd = length(vLocal - nOff) - vR * uNucleus;
    float nucleus = 1.0 - smoothstep(-0.5 * aa, 0.5 * aa, nd);
    over(dst, mix(color, vec3(1.0), 0.15) * 0.8, uNucleusAlpha * nucleus * energy);
    // Orbiting organelles.
    for (int k = 0; k < ${CELLS.organelleCount}; k++) {
      float fk = float(k);
      float a = seed * TAU + fk * 2.094 + uTime * (0.28 + 0.07 * fk) * (mod(fk, 2.0) < 1.0 ? 1.0 : -1.0);
      vec2 p = vec2(cos(a), sin(a)) * vR * uOrganelleOrbit * (0.85 + 0.15 * sin(uTime * 0.5 + fk));
      float od = length(vLocal - p) - vR * uOrganelleR;
      float dotMask = 1.0 - smoothstep(-0.5 * aa, 0.5 * aa, od);
      over(dst, mix(color, vec3(1.0), 0.45), uOrganelleAlpha * dotMask * inside * energy);
    }
    if (parasite) {
      for (int k = 0; k < 3; k++) {
        float fk = float(k);
        float a = seed * 17.0 + fk * 2.4 + uTime * 0.12;
        vec2 p = vec2(cos(a), sin(a)) * vR * (0.3 + 0.2 * fk);
        float sp = 1.0 - smoothstep(vR * 0.06, vR * 0.06 + aa, length(vLocal - p));
        over(dst, vec3(0.02, 0.02, 0.03), 0.7 * sp * inside);
      }
    }
  }

  // Rim (membrane stroke), just inside the edge.
  float rimHalf = max(0.5 * aa, 0.5 * vR * uRimWidth);
  float rim = band(sd + rimHalf, rimHalf, aa);
  vec3 rimColor = mix(color, vec3(1.0), 0.08 + 0.35 * flash);
  over(dst, rimColor, uRimAlpha * rim * energy * (1.0 + 0.3 * flash));
  if (wall) {
    float wallRim = band(sd - vR * uWallOffset, max(0.4 * aa, rimHalf * 0.7), aa);
    over(dst, mix(color, vec3(0.85, 0.9, 1.0), 0.5), uRimAlpha * uWallAlpha * wallRim * energy);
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

const FLAGELLUM_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aStrip;      // t 0..1 along, side -1/+1
layout(location = 1) in vec4 aRoot;       // x, y, radius, absolute angle
layout(location = 2) in vec4 aTint;       // rgb, phase seed
layout(location = 3) in vec4 aBeat;       // flash, energy, membrane multiplier, rhythmic
uniform vec2 uWorld;
uniform float uPxPerWorld;
uniform float uTime;
uniform float uLength;
uniform float uAmplitude;
uniform float uWidth;
uniform float uBeatHz;
uniform float uFlashBeatHz;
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
  float flash = clamp(aBeat.x, 0.0, 1.0);
  float hz = uBeatHz * (aBeat.w > 0.5 ? 1.5 : 1.0) + uFlashBeatHz * flash;
  float phase = aTint.w * 6.2832 + uTime * hz * 6.2832;
  float len = r * uLength * (1.0 + 0.15 * flash);
  float wave = sin(t * 7.0 - phase) * uAmplitude * r * t * (1.0 + 0.8 * flash);
  vec2 p = aRoot.xy + dir * (r * aBeat.z * 0.95 + len * t) + nrm * wave;
  // Keep at least ~1.3 device px wide for AA; fade alpha by the true coverage.
  float trueWidth = uWidth * (1.0 - 0.65 * t);
  float drawWidth = max(trueWidth, 1.3 / uPxPerWorld);
  vWidthScale = trueWidth / drawWidth;
  p += nrm * aStrip.y * drawWidth * 0.5;
  vSide = aStrip.y;
  vAlpha = (1.0 - t * 0.75) * mix(0.55, 1.0, clamp(aBeat.y, 0.0, 1.0));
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

/**
 * Display colour: guild proxy hue (until WP-42 exposes guild weights), lineage
 * variation from the colour genome within +-15 deg and +-lightness, then the
 * section-5 saturation formula.
 */
export function cellDisplayColor(frame: FrameInputs, index: number, out: Float32Array, o: number, saturation: number = SATURATION.value): void {
  const flags = frame.cellFlags[index];
  const guild = flags & CellFlag.carnivore ? GUILD_COLORS.engulfer : flags & CellFlag.parasite ? GUILD_COLORS.parasite : GUILD_COLORS.heterotroph;
  out[o] = guild[0];
  out[o + 1] = guild[1];
  out[o + 2] = guild[2];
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
  const shift = ((hue * 2 - 1) * genomeWeight + lineageJitter * 0.35 * (1 - genomeWeight)) * LINEAGE.hueRange * DEG;
  rotateHue(out, o, Math.max(-LINEAGE.hueRange * DEG, Math.min(LINEAGE.hueRange * DEG, shift)));
  const lightness = 1 + (((gr + gg + gb) / 3 - 0.75) * 2 + lineageJitter * 0.3) * LINEAGE.lightnessRange;
  out[o] *= lightness;
  out[o + 1] *= lightness;
  out[o + 2] *= lightness;
  applySaturation(out, o, saturation);
}

// ---------------------------------------------------------------- layer

export class CellsLayer implements RenderLayer {
  readonly name = "cells";
  readonly passes = ["cells"] as const;
  private ctx!: RenderContext;
  private body: Program | null = null;
  private flagellum: Program | null = null;
  private corner: WebGLBuffer | null = null;
  private strip: WebGLBuffer | null = null;
  private bodyBuffer: DynamicBuffer | null = null;
  private flagBuffer: DynamicBuffer | null = null;
  private bodyVao: WebGLVertexArrayObject | null = null;
  private flagVao: WebGLVertexArrayObject | null = null;
  private bodyData = new Float32Array(0);
  private flagData = new Float32Array(0);
  private colorScratch = new Float32Array(3);
  private bodyCount = 0;
  private flagCount = 0;

  init(ctx: RenderContext): void {
    this.ctx = ctx;
    const gl = ctx.gl;
    this.body = createProgram(gl, "cells.body", BODY_VS, BODY_FS);
    this.flagellum = createProgram(gl, "cells.flagellum", FLAGELLUM_VS, FLAGELLUM_FS);
    this.corner = createBuffer(gl, gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
    const strip = new Float32Array((FLAGELLUM_SEGMENTS + 1) * 4);
    for (let i = 0; i <= FLAGELLUM_SEGMENTS; i += 1) strip.set([i / FLAGELLUM_SEGMENTS, -1, i / FLAGELLUM_SEGMENTS, 1], i * 4);
    this.strip = createBuffer(gl, gl.ARRAY_BUFFER, strip);
    this.bodyBuffer = new DynamicBuffer(gl, 256 * BODY_FLOATS * 4);
    this.flagBuffer = new DynamicBuffer(gl, 256 * FLAGELLUM_FLOATS * 4);
    const bs = BODY_FLOATS * 4;
    this.bodyVao = createVertexArray(gl, [
      { buffer: this.corner, attributes: [{ location: 0, size: 2 }] },
      {
        buffer: this.bodyBuffer.buffer,
        attributes: [1, 2, 3, 4, 5, 6, 7].map((location, k) => ({ location, size: 4, stride: bs, offset: k * 16, divisor: 1 }))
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
  }

  resize(): void {}

  update(frame: FrameInputs): void {
    const count = frame.cellCount;
    if (this.bodyData.length < count * BODY_FLOATS) this.bodyData = new Float32Array(growCapacity(this.bodyData.length / BODY_FLOATS, count) * BODY_FLOATS);
    let flagTotal = 0;
    for (let i = 0; i < count; i += 1) flagTotal += frame.cellFlagellaCount[i];
    if (this.flagData.length < flagTotal * FLAGELLUM_FLOATS) this.flagData = new Float32Array(growCapacity(this.flagData.length / FLAGELLUM_FLOATS, flagTotal) * FLAGELLUM_FLOATS);
    const body = this.bodyData;
    const flag = this.flagData;
    const color = this.colorScratch;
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
      cellDisplayColor(frame, i, color, 0);
      body[o + 20] = color[0];
      body[o + 21] = color[1];
      body[o + 22] = color[2];
      body[o + 23] = frame.cellFlags[i];
      const seed = hashUnit(frame.cellId[i]);
      body[o + 24] = seed;
      body[o + 25] = frame.cellEnergy[i];
      body[o + 26] = frame.cellImpulseFlash[i];
      body[o + 27] = frame.cellParasite[i];

      const flagella = frame.cellFlagellaCount[i];
      for (let k = 0; k < flagella; k += 1) {
        const angle = frame.cellFlagellaAngles[i * MAX_FLAGELLA + k];
        const p = f * FLAGELLUM_FLOATS;
        flag[p] = frame.cellX[i];
        flag[p + 1] = frame.cellY[i];
        flag[p + 2] = radius;
        flag[p + 3] = orientation + angle;
        flag[p + 4] = color[0];
        flag[p + 5] = color[1];
        flag[p + 6] = color[2];
        flag[p + 7] = (seed + k * 0.37) % 1;
        flag[p + 8] = frame.cellImpulseFlash[i];
        flag[p + 9] = frame.cellEnergy[i];
        flag[p + 10] = membraneMultiplierAt(frame.cellMembrane, m, angle);
        flag[p + 11] = frame.cellFlags[i] & CellFlag.rhythmic ? 1 : 0;
        f += 1;
      }
    }
    this.bodyCount = count;
    this.flagCount = f;
    this.bodyBuffer?.upload(body, count * BODY_FLOATS);
    this.flagBuffer?.upload(flag, f * FLAGELLUM_FLOATS);
  }

  draw(pass: Pass): void {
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
      gl.uniform1f(flagellum.u("uAlpha"), CELLS.flagellumAlpha);
      gl.uniform1f(flagellum.u("uAlphaExp"), alphaExp);
      gl.bindVertexArray(this.flagVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (FLAGELLUM_SEGMENTS + 1) * 2, this.flagCount);
    }

    const body = this.body;
    if (body && this.bodyVao && this.bodyCount > 0) {
      gl.useProgram(body.handle);
      gl.uniform2f(body.u("uWorld"), frame.worldWidth, frame.worldHeight);
      gl.uniform1f(body.u("uPxPerWorld"), pxPerWorld);
      gl.uniform1f(body.u("uTime"), frame.timeSeconds);
      gl.uniform1f(body.u("uHaloScale"), GLOW.haloRadiusScale);
      gl.uniform1f(body.u("uHaloAlpha"), GLOW.haloPeakAlpha);
      gl.uniform1f(body.u("uRimAlpha"), GLOW.membraneStrokeAlpha);
      gl.uniform1f(body.u("uFillLum"), CELLS.fillLuminance);
      gl.uniform1f(body.u("uFillAlpha"), CELLS.fillAlpha);
      gl.uniform1f(body.u("uNucleus"), CELLS.nucleusRadius);
      gl.uniform1f(body.u("uNucleusAlpha"), CELLS.nucleusAlpha);
      gl.uniform1f(body.u("uOrganelleR"), CELLS.organelleRadius);
      gl.uniform1f(body.u("uOrganelleOrbit"), CELLS.organelleOrbit);
      gl.uniform1f(body.u("uOrganelleAlpha"), CELLS.organelleAlpha);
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
    if (this.corner) gl.deleteBuffer(this.corner);
    if (this.strip) gl.deleteBuffer(this.strip);
    this.bodyBuffer?.dispose();
    this.flagBuffer?.dispose();
    if (this.bodyVao) gl.deleteVertexArray(this.bodyVao);
    if (this.flagVao) gl.deleteVertexArray(this.flagVao);
    this.body = this.flagellum = null;
    this.bodyVao = this.flagVao = null;
  }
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
