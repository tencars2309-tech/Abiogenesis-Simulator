// Seeps and secondary emitters: every place the sim releases food and chemistry
// besides the big chimney mouths, drawn so nothing appears from nowhere.
//
// Drawn in the "structures" pass, after the terrain (this layer is added after
// StructuresLayer), from `snapshot.bottomSeeps` and `snapshot.foodEmitters`:
//   crack seeps       a line of small glows along the crack and a curtain of rising motes
//   micro seeps       one small bright source with a thin stream
//   diffuse bands     a wide faint shimmer on the seabed with sparse motes
//   side pores        tiny glows on the chimney walls that flare now and then
//   base cracks       a low glow at the chimney foot
//   micro-stacks      a little mineral stack with a glowing tip
//   diffuse seeps     a soft patch of shimmer
// Cold seeps (ids starting "cold") are pale blue-white, sediment vents and anything on
// a smoker warm, emitters on alkaline towers pale cyan, diffuse bands a quiet teal.
//
// Everything is static geometry: instances are rebuilt only when the emitter set or the
// world changes, and the motes are animated in the vertex shader from the clock alone
// (no per-frame CPU work, no state).
import type { BottomSeepEmitter, FoodEmitter } from "../../abiogenesis/state";
import { TERRARIUM_BOTTOM_SEEPS } from "../../world/terrariumGeometry";
import { geometryTerrain, geometryVentChemistry, isTerrarium, type Terrain } from "../../world/worldGeometry";
import type { FrameInputs } from "../frameInputs";
import type { Pass, RenderContext, RenderLayer } from "../frameGraph";
import { GLSL_WORLD_TO_CLIP, createBuffer, createProgram, createVertexArray, deleteProgram, type Program } from "../gl";
import { SEEPS } from "../tokens";

const REFERENCE_WIDTH = 1280;
const GLOW_FLOATS = 12;
const MOTE_FLOATS = 12;

// Instanced quads. aInfo.w: 0 = steady glow, 1 = intermittent flare (side pores), 2 = micro-stack.
const GLOW_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aPlace;  // x, y, half width, half height
layout(location = 2) in vec4 aColor;  // rgb, alpha
layout(location = 3) in vec4 aInfo;   // phase, pulse Hz, tangent angle, kind
uniform vec2 uWorld;
out vec2 vLocal;
out vec4 vColor;
out vec4 vInfo;
${GLSL_WORLD_TO_CLIP}
void main() {
  float c = cos(aInfo.z);
  float s = sin(aInfo.z);
  vec2 l = aCorner * aPlace.zw;
  vLocal = aCorner;
  vColor = aColor;
  vInfo = aInfo;
  gl_Position = worldToClip(aPlace.xy + vec2(c * l.x - s * l.y, s * l.x + c * l.y));
}`;

const GLOW_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
in vec4 vColor;
in vec4 vInfo;
uniform float uTime;
uniform vec3 uStack;
out vec4 outColor;
void main() {
  float kind = vInfo.w;
  float wave = sin(uTime * 6.2832 * vInfo.y + vInfo.x * 40.0);
  if (kind > 1.5) {
    // Micro-stack: a tapered mineral column (base at the bottom of the quad) with a glowing tip.
    float t = clamp((1.0 - vLocal.y) * 0.5, 0.0, 1.0);
    float lump = 0.05 * sin(vLocal.y * 11.0 + vInfo.x * 20.0);
    float halfWidth = mix(0.62, 0.2, t) + lump;
    float body = (1.0 - smoothstep(halfWidth - 0.1, halfWidth, abs(vLocal.x))) * (1.0 - smoothstep(0.78, 0.9, t));
    float shade = (0.55 + 0.6 * t) * (1.0 - 0.3 * vLocal.x);
    vec2 tip = (vLocal - vec2(0.0, -0.72)) * vec2(1.0, 0.6);
    float glow = exp(-dot(tip, tip) * 9.0) * (0.75 + 0.25 * wave);
    outColor = vec4(uStack * shade * body + vColor.rgb * vColor.a * glow * (0.4 + 0.9 * body), body * 0.94);
    return;
  }
  float r2 = dot(vLocal, vLocal);
  float g = exp(-r2 * 3.4) * (1.0 - smoothstep(0.75, 1.0, sqrt(r2)));
  // Steady sources breathe; side pores sit dim and flare now and then.
  float pulse = kind > 0.5 ? 0.22 + 0.78 * smoothstep(0.45, 1.0, wave * sin(uTime * 0.37 + vInfo.x * 17.0)) : 0.74 + 0.26 * wave;
  outColor = vec4(vColor.rgb * vColor.a * g * pulse, 0.0);
}`;

// Rising motes (points). Position comes from the clock: no state.
const MOTE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aStart; // x, y, rise (world px), phase 0-1
layout(location = 1) in vec4 aInfo;  // cycles per second, size (world px), wobble (world px), alpha
layout(location = 2) in vec4 aColor; // rgb, lean (world px of sideways travel over the rise)
uniform vec2 uWorld;
uniform float uTime;
uniform float uPxPerWorld;
out vec4 vColor;
${GLSL_WORLD_TO_CLIP}
void main() {
  float life = fract(uTime * aInfo.x + aStart.w);
  float seed = aStart.w * 91.7;
  // Slows as it rises and mixes into the water.
  float climb = 1.0 - (1.0 - life) * (1.0 - life);
  vec2 p = vec2(aStart.x + sin(life * 8.0 + seed) * aInfo.z * (0.25 + life) + aColor.a * climb, aStart.y - climb * aStart.z);
  float fade = smoothstep(0.0, 0.07, life) * (1.0 - smoothstep(0.5, 1.0, life));
  float twinkle = 0.65 + 0.35 * sin(uTime * 3.1 + seed * 7.0);
  vColor = vec4(aColor.rgb, aInfo.w * fade * twinkle);
  gl_PointSize = max(1.6, aInfo.y * uPxPerWorld * (1.0 - 0.35 * life));
  gl_Position = worldToClip(p);
}`;

const MOTE_FS = `#version 300 es
precision mediump float;
in vec4 vColor;
out vec4 outColor;
void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float a = clamp(1.0 - dot(d, d), 0.0, 1.0);
  outColor = vec4(vColor.rgb * vColor.a * a * a, 0.0);
}`;

type Rgb = readonly [number, number, number];

const NO_SEEPS: readonly BottomSeepEmitter[] = [];
const NO_EMITTERS: readonly FoodEmitter[] = [];

export class SeepsLayer implements RenderLayer {
  readonly name = "seeps";
  readonly passes = ["structures"] as const;
  private ctx!: RenderContext;
  private glow: Program | null = null;
  private mote: Program | null = null;
  private corner: WebGLBuffer | null = null;
  private glowBuffer: WebGLBuffer | null = null;
  private glowVao: WebGLVertexArrayObject | null = null;
  private glowCount = 0;
  private moteBuffer: WebGLBuffer | null = null;
  private moteVao: WebGLVertexArrayObject | null = null;
  private moteCount = 0;
  /** What the instance buffers were last built from. */
  private readonly seen = { variant: "", width: 0, height: 0, seeps: -1, emitters: -1, vents: -1, seepId: "", seepX: 0, seepY: 0, emitterId: "", emitterX: 0, emitterY: 0 };
  private seepsEnabled = true;
  private emittersEnabled = true;
  private pxPerWorld = 1;

  init(ctx: RenderContext): void {
    this.ctx = ctx;
    const gl = ctx.gl;
    this.glow = createProgram(gl, "seeps.glow", GLOW_VS, GLOW_FS);
    this.mote = createProgram(gl, "seeps.mote", MOTE_VS, MOTE_FS);
    this.corner = createBuffer(gl, gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
    this.glowBuffer = this.moteBuffer = null;
    this.glowVao = this.moteVao = null;
    this.glowCount = this.moteCount = 0;
    this.seen.seeps = -1;
  }

  resize(): void {}

  update(frame: FrameInputs): void {
    this.pxPerWorld = this.ctx.deviceWidth / Math.max(1, frame.worldWidth);
    const source = frame.source;
    // Settings ride on the snapshot meta, which is not in every frame: keep the last known switches.
    const settings = source?.settings;
    if (settings) {
      this.seepsEnabled = settings.bottomSeepsEnabled !== false;
      this.emittersEnabled = settings.secondaryEmittersEnabled !== false;
    }
    const seeps = this.seepsEnabled ? (source?.bottomSeeps ?? NO_SEEPS) : NO_SEEPS;
    const emitters = this.emittersEnabled ? (source?.foodEmitters ?? NO_EMITTERS) : NO_EMITTERS;
    // Cheap identity of the emitter set, compared field by field so a steady frame allocates
    // nothing: counts, world, and the ends of each list (ids arrive with the snapshot meta).
    const first = seeps.length > 0 ? seeps[0] : null;
    const last = emitters.length > 0 ? emitters[emitters.length - 1] : null;
    const seen = this.seen;
    if (
      seen.variant === frame.variant &&
      seen.width === frame.worldWidth &&
      seen.height === frame.worldHeight &&
      seen.seeps === seeps.length &&
      seen.emitters === emitters.length &&
      seen.vents === frame.ventCount &&
      seen.seepId === (first ? first.id : "") &&
      seen.seepX === (first ? first.x : 0) &&
      seen.seepY === (first ? first.y : 0) &&
      seen.emitterId === (last ? last.id : "") &&
      seen.emitterX === (last ? last.x : 0) &&
      seen.emitterY === (last ? last.y : 0)
    ) {
      return;
    }
    seen.variant = frame.variant;
    seen.width = frame.worldWidth;
    seen.height = frame.worldHeight;
    seen.seeps = seeps.length;
    seen.emitters = emitters.length;
    seen.vents = frame.ventCount;
    seen.seepId = first ? first.id : "";
    seen.seepX = first ? first.x : 0;
    seen.seepY = first ? first.y : 0;
    seen.emitterId = last ? last.id : "";
    seen.emitterX = last ? last.x : 0;
    seen.emitterY = last ? last.y : 0;
    this.rebuild(frame, seeps, emitters);
  }

  draw(pass: Pass): void {
    const gl = this.ctx.gl;
    const frame = pass.frame;
    gl.enable(gl.BLEND);
    // Premultiplied: glows add (alpha 0), the micro-stack body covers what is behind it.
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const glow = this.glow;
    if (glow && this.glowVao && this.glowCount > 0) {
      gl.useProgram(glow.handle);
      gl.uniform2f(glow.u("uWorld"), frame.worldWidth, frame.worldHeight);
      gl.uniform1f(glow.u("uTime"), frame.timeSeconds);
      gl.uniform3fv(glow.u("uStack"), SEEPS.stackRgb);
      gl.bindVertexArray(this.glowVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.glowCount);
    }
    const mote = this.mote;
    if (mote && this.moteVao && this.moteCount > 0) {
      gl.useProgram(mote.handle);
      gl.uniform2f(mote.u("uWorld"), frame.worldWidth, frame.worldHeight);
      gl.uniform1f(mote.u("uTime"), frame.timeSeconds);
      gl.uniform1f(mote.u("uPxPerWorld"), this.pxPerWorld);
      gl.bindVertexArray(this.moteVao);
      gl.drawArrays(gl.POINTS, 0, this.moteCount);
    }
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const gl = this.ctx?.gl;
    if (!gl) return;
    deleteProgram(gl, this.glow);
    deleteProgram(gl, this.mote);
    for (const buffer of [this.corner, this.glowBuffer, this.moteBuffer]) if (buffer) gl.deleteBuffer(buffer);
    for (const vao of [this.glowVao, this.moteVao]) if (vao) gl.deleteVertexArray(vao);
    this.glow = this.mote = null;
    this.corner = this.glowBuffer = this.moteBuffer = null;
    this.glowVao = this.moteVao = null;
    this.glowCount = this.moteCount = 0;
    this.seen.seeps = -1;
  }

  // ---------------------------------------------------------------- geometry

  private rebuild(frame: FrameInputs, seeps: readonly BottomSeepEmitter[], emitters: readonly FoodEmitter[]): void {
    const W = frame.worldWidth;
    const H = frame.worldHeight;
    const s = W / REFERENCE_WIDTH;
    const terrain = geometryTerrain(frame.variant, W, H);
    const glows: number[] = [];
    const motes: number[] = [];
    let state = 0x7f4a7c15;
    const random = (): number => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pushGlow = (x: number, y: number, halfWidth: number, halfHeight: number, rgb: Rgb, alpha: number, pulseHz: number, angle: number, kind: number): void => {
      glows.push(x, y, halfWidth, halfHeight, rgb[0], rgb[1], rgb[2], alpha, random(), pulseHz, angle, kind);
    };
    /** Clear water above (x, y): how far a mote can rise before it meets rock, up to `wanted`. */
    const clearance = (x: number, y: number, wanted: number): number => {
      if (!terrain) return wanted;
      const step = Math.max(3, terrain.cell);
      let risen = step * 2;
      while (risen < wanted && terrain.distance(x, y - risen) > step * 0.5) risen += step;
      return Math.min(wanted, risen);
    };
    const pushMotes = (count: number, x0: number, y0: number, x1: number, y1: number, rise: number, rgb: Rgb, alpha: number, lean: number): void => {
      for (let k = 0; k < count; k += 1) {
        const t = count > 1 ? (k + random()) / count : 0.5;
        const x = x0 + (x1 - x0) * t + (random() - 0.5) * 3 * s;
        const y = surfaceY(terrain, x, y0 + (y1 - y0) * t);
        const wanted = rise * (0.45 + 0.75 * random());
        const reach = clearance(x, y, wanted);
        // Keep the same climbing speed when a roof shortens the path.
        const cycles = (SEEPS.moteCyclesPerSecond * (0.7 + 0.6 * random()) * wanted) / Math.max(1, reach);
        motes.push(x, y - 1, reach, random(), cycles, SEEPS.moteSize * s * (0.7 + 0.7 * random()), SEEPS.moteWobble * s, alpha * (0.5 + 0.5 * random()), rgb[0], rgb[1], rgb[2], lean * (0.4 + random()));
      }
    };

    for (const seep of seeps) {
      const identity = seepIdentity(seep, frame.variant, W);
      const activity = Math.max(0.2, Math.min(1.4, seep.activity));
      const x2 = seep.x2 ?? seep.x;
      const y2 = seep.y2 ?? seep.y;
      const length = Math.abs(x2 - seep.x);
      const cold = identity.startsWith("cold");
      const sedimentVent = identity.startsWith("sediment_vent");
      if (seep.kind === "diffuseSeepBand") {
        const rgb = SEEPS.bandRgb;
        const count = Math.max(1, Math.round(length / (SEEPS.bandGlowSpacing * s)));
        for (let k = 0; k < count; k += 1) {
          const x = seep.x + ((k + 0.5) / count) * (x2 - seep.x);
          const y = surfaceY(terrain, x, seep.y);
          pushGlow(x, y - 2 * s, SEEPS.bandGlowSpacing * s * 0.95, SEEPS.bandGlowHeight * s, rgb, SEEPS.bandAlpha * activity, 0.07, slopeAngle(terrain, x, s), 0);
        }
        pushMotes(Math.round((length / s) * SEEPS.bandMotesPerPx), seep.x, seep.y, x2, y2, SEEPS.bandRise * H, rgb, SEEPS.moteAlpha * 0.7, 6 * s);
        continue;
      }
      const rgb = cold ? SEEPS.coldRgb : sedimentVent ? SEEPS.sedimentVentRgb : SEEPS.hotRgb;
      if (seep.kind === "crackSeep") {
        const count = Math.max(2, Math.round(length / (SEEPS.crackGlowSpacing * s)));
        for (let k = 0; k < count; k += 1) {
          const x = seep.x + ((k + 0.5 + (random() - 0.5) * 0.6) / count) * (x2 - seep.x);
          const y = surfaceY(terrain, x, seep.y);
          const size = SEEPS.crackGlowSpacing * s * (0.55 + 0.6 * random());
          pushGlow(x, y - 1 * s, size, size * 0.42, rgb, SEEPS.crackAlpha * activity * (0.6 + 0.6 * random()), 0.11 + 0.1 * random(), slopeAngle(terrain, x, s), 0);
        }
        pushMotes(Math.round((length / s) * SEEPS.crackMotesPerPx), seep.x, seep.y, x2, y2, SEEPS.crackRise * H, rgb, SEEPS.moteAlpha, (cold ? 2 : 8) * s);
      } else {
        // Micro seep / sediment-hosted vent: one small bright source and a thin stream.
        const y = surfaceY(terrain, seep.x, seep.y);
        const radius = Math.max(8 * s, seep.spread * (W / REFERENCE_WIDTH) * 0.9);
        pushGlow(seep.x, y - 2 * s, radius * 1.5, radius, rgb, SEEPS.microAlpha * activity, 0.13, 0, 0);
        pushGlow(seep.x, y - 1 * s, radius * 0.45, radius * 0.32, rgb, SEEPS.microAlpha * 2.2 * activity, 0.21, 0, 0);
        pushMotes(SEEPS.microMotes, seep.x - 3 * s, seep.y, seep.x + 3 * s, seep.y, (sedimentVent ? SEEPS.sedimentVentRise : SEEPS.microRise) * H, rgb, SEEPS.moteAlpha * 1.15, (cold ? 1 : 6) * s);
      }
    }

    const ventIndexById = new Map<string, number>();
    const vents = frame.source?.vents ?? [];
    vents.forEach((vent, index) => ventIndexById.set(`vent_${vent.id}`, index));
    for (const emitter of emitters) {
      let ventIndex = emitter.parentVentId !== undefined ? (ventIndexById.get(emitter.parentVentId) ?? -1) : -1;
      if (ventIndex < 0 && (emitter.kind === "sidePore" || emitter.kind === "baseCrack")) {
        let best = Number.POSITIVE_INFINITY;
        vents.forEach((vent, index) => {
          const distance = Math.abs(vent.x - emitter.x);
          if (distance < best) {
            best = distance;
            ventIndex = index;
          }
        });
      }
      const alkaline = ventIndex >= 0 && isTerrarium(frame.variant) && geometryVentChemistry(frame.variant, ventIndex).kind === "alkaline";
      const rgb = alkaline ? SEEPS.alkalineRgb : SEEPS.hotRgb;
      const activity = Math.max(0.2, Math.min(1.4, emitter.activity));
      if (emitter.kind === "sidePore") {
        const radius = SEEPS.poreGlowRadius * s;
        pushGlow(emitter.x, emitter.y, radius, radius, rgb, SEEPS.poreAlpha * activity, 0.05 + 0.09 * random(), 0, 1);
      } else if (emitter.kind === "baseCrack") {
        const half = Math.max(8 * s, emitter.spread * 0.45);
        pushGlow(emitter.x, emitter.y + 1 * s, half, half * 0.36, rgb, SEEPS.baseCrackAlpha * activity, 0.1 + 0.08 * random(), slopeAngle(terrain, emitter.x, s), 0);
        pushMotes(SEEPS.baseCrackMotes, emitter.x - half * 0.6, emitter.y, emitter.x + half * 0.6, emitter.y, SEEPS.baseCrackRise * H, rgb, SEEPS.moteAlpha * 0.8, 5 * s);
      } else if (emitter.kind === "microStack") {
        const foot = surfaceY(terrain, emitter.x, emitter.y + 0.032 * H) + 4 * s;
        const half = Math.max(6 * s, (foot - emitter.y) * 0.5 + 3 * s);
        pushGlow(emitter.x, foot - half, half * 0.55, half, SEEPS.hotRgb, SEEPS.stackTipAlpha * activity, 0.17, 0, 2);
        pushGlow(emitter.x, foot - half * 1.9, half * 1.6, half * 1.3, SEEPS.hotRgb, SEEPS.microAlpha * activity, 0.12, 0, 0);
        pushMotes(SEEPS.microMotes, emitter.x - 2 * s, foot - half * 1.8, emitter.x + 2 * s, foot - half * 1.8, SEEPS.microRise * H, SEEPS.hotRgb, SEEPS.moteAlpha, 8 * s);
      } else {
        // Diffuse seep: a soft patch of shimmer on the seabed.
        const y = surfaceY(terrain, emitter.x, emitter.y + 5);
        const half = Math.max(16 * s, emitter.spread * (W / REFERENCE_WIDTH) * 0.9);
        const cold = terrain !== null && isColdPlace(emitter.x, frame.variant, W);
        const tint = cold ? SEEPS.coldRgb : SEEPS.bandRgb;
        pushGlow(emitter.x, y - 2 * s, half, half * 0.3, tint, SEEPS.bandAlpha * 1.3 * activity, 0.09, slopeAngle(terrain, emitter.x, s), 0);
        pushMotes(SEEPS.diffuseMotes, emitter.x - half * 0.7, y, emitter.x + half * 0.7, y, SEEPS.bandRise * H, tint, SEEPS.moteAlpha * 0.8, 4 * s);
      }
    }

    const gl = this.ctx.gl;
    if (this.glowVao) gl.deleteVertexArray(this.glowVao);
    if (this.moteVao) gl.deleteVertexArray(this.moteVao);
    if (this.glowBuffer) gl.deleteBuffer(this.glowBuffer);
    if (this.moteBuffer) gl.deleteBuffer(this.moteBuffer);
    this.glowVao = this.moteVao = null;
    this.glowBuffer = this.moteBuffer = null;
    this.glowCount = glows.length / GLOW_FLOATS;
    this.moteCount = motes.length / MOTE_FLOATS;
    if (this.glowCount > 0 && this.corner) {
      this.glowBuffer = createBuffer(gl, gl.ARRAY_BUFFER, new Float32Array(glows));
      const stride = GLOW_FLOATS * 4;
      this.glowVao = createVertexArray(gl, [
        { buffer: this.corner, attributes: [{ location: 0, size: 2 }] },
        {
          buffer: this.glowBuffer,
          attributes: [
            { location: 1, size: 4, stride, offset: 0, divisor: 1 },
            { location: 2, size: 4, stride, offset: 16, divisor: 1 },
            { location: 3, size: 4, stride, offset: 32, divisor: 1 }
          ]
        }
      ]);
    }
    if (this.moteCount > 0) {
      this.moteBuffer = createBuffer(gl, gl.ARRAY_BUFFER, new Float32Array(motes));
      const stride = MOTE_FLOATS * 4;
      this.moteVao = createVertexArray(gl, [
        {
          buffer: this.moteBuffer,
          attributes: [
            { location: 0, size: 4, stride, offset: 0 },
            { location: 1, size: 4, stride, offset: 16 },
            { location: 2, size: 4, stride, offset: 32 }
          ]
        }
      ]);
    }
  }
}

/** The seabed under x where the world has solid terrain; the sim's own y otherwise. */
function surfaceY(terrain: Terrain | null, x: number, fallback: number): number {
  return terrain ? terrain.floorY(x) : fallback;
}

/** Seabed slope at x as a rotation (radians, screen y down). */
function slopeAngle(terrain: Terrain | null, x: number, s: number): number {
  if (!terrain) return 0;
  const span = 6 * s;
  return Math.atan2(terrain.floorY(x + span) - terrain.floorY(x - span), span * 2);
}

/**
 * The seep's table id. Worker snapshots carry ids in their meta, which can arrive after
 * the first frames; until then the terrarium table is matched by position.
 */
function seepIdentity(seep: BottomSeepEmitter, variant: string, worldWidth: number): string {
  if (!/^seep_\d+$/.test(seep.id) || !isTerrarium(variant)) return seep.id;
  for (const spec of TERRARIUM_BOTTOM_SEEPS) {
    if (Math.abs(spec.x * worldWidth - seep.x) < 1.5) return spec.id;
  }
  return seep.id;
}

/** Diffuse emitters carry no chemistry of their own: one in a cold seep's stretch of seabed takes its colour. */
function isColdPlace(x: number, variant: string, worldWidth: number): boolean {
  if (!isTerrarium(variant)) return false;
  for (const spec of TERRARIUM_BOTTOM_SEEPS) {
    if (!spec.id.startsWith("cold")) continue;
    const from = Math.min(spec.x, spec.x2 ?? spec.x) * worldWidth - 0.02 * worldWidth;
    const to = Math.max(spec.x, spec.x2 ?? spec.x) * worldWidth + 0.02 * worldWidth;
    if (x >= from && x <= to) return true;
  }
  return false;
}
