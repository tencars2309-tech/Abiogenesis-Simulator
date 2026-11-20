// Particles (WP-54): food motes, detritus and food clouds, drawn into the entity trail buffer.
//  - food (floaty): dim teal-green additive motes
//  - detritus (dense food, incl. lysis remains): warmer, dimmer, slightly smaller specks
//  - settled particles (lying on the floor): drawn in a second pass with MAX blending,
//    so piles cannot accumulate additively into a bright band; their brightness is a
//    fixed steady-state level instead of the trail's a / (1 - retain)
//  - food clouds (merged food when food is abundant): very faint soft additive blobs
// The calm zone thins motes by a stable per-particle hash (no popping as they drift).
import { FoodFlag, RENDER_DEBUG, recordDebugProbe, type FrameInputs } from "../frameInputs";
import type { Pass, RenderContext, RenderLayer } from "../frameGraph";
import { DynamicBuffer, GLSL_VIEW_WORLD_TO_CLIP, IDENTITY_VIEW, createBuffer, createProgram, createVertexArray, deleteProgram, type LensView, type Program } from "../gl";
import { CALM_ZONE, DETRITUS, FOOD, FOOD_CLOUDS, TRAILS, trailAdditiveGain } from "../tokens";
import { debugGpuTime } from "./cells";

const FLOATS = 6;
const CLOUD_FLOATS = 8;

const VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aMote;  // x, y, size, energy
layout(location = 1) in vec2 aExtra; // hash 0-1, flags
uniform vec2 uWorld;
uniform float uPxPerWorld;
uniform float uMinSize;
uniform float uSizeScale;
uniform float uDetritusSize;
uniform float uAlpha;
uniform float uDetritusAlpha;
uniform float uSettledAlpha;
uniform float uGain;
uniform float uCalmWidth;
uniform float uCalmFeather;
uniform float uCalmDensity;
uniform vec3 uColor;
uniform vec3 uDetritusColor;
uniform vec3 uSettledFoodColor;
uniform vec3 uSettledDetritusColor;
out vec3 vColor;
${GLSL_VIEW_WORLD_TO_CLIP}
void main() {
  float nx = aMote.x / uWorld.x;
  float calm = 1.0 - smoothstep(uCalmWidth - uCalmFeather, uCalmWidth + uCalmFeather, nx);
  float keep = 1.0 + uCalmDensity * calm;
  float visible = clamp((keep - aExtra.x) / 0.06, 0.0, 1.0);
  bool dense = mod(aExtra.y, 2.0) >= 1.0;
  bool settled = mod(floor(aExtra.y / 2.0), 2.0) >= 1.0;
  float energy = clamp(aMote.w, 0.0, 1.5);
  float strength = 0.45 + 0.55 * min(1.0, energy);
  vec3 color;
  float alpha;
  float scale = dense ? uDetritusSize : uSizeScale;
  if (settled) {
    // MAX-blended pass: a fixed level, no trail gain.
    color = dense ? uSettledDetritusColor : uSettledFoodColor;
    alpha = uSettledAlpha * strength;
  } else {
    color = dense ? uDetritusColor : uColor;
    alpha = (dense ? uDetritusAlpha : uAlpha) * strength * uGain;
  }
  float truePx = aMote.z * scale * uPxPerWorld;
  float sizePx = max(uMinSize, truePx);
  // Sub-pixel motes keep their energy: spread alpha over the minimum footprint.
  float coverage = min(1.0, truePx / sizePx);
  vColor = color * alpha * visible * mix(0.6, 1.0, coverage);
  gl_PointSize = sizePx + 1.0;
  gl_Position = worldToClip(aMote.xy);
}`;

const FS = `#version 300 es
precision mediump float;
in vec3 vColor;
out vec4 outColor;
void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(d, d);
  float a = clamp(1.0 - r2, 0.0, 1.0);
  a *= a;
  outColor = vec4(vColor * a, 0.0);
}`;

const CLOUD_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aCloud;  // x, y, radius, alpha
layout(location = 2) in vec4 aTint;   // rgb, seed
uniform vec2 uWorld;
uniform float uTime;
out vec2 vUv;
flat out vec4 vTint;
flat out float vAlpha;
${GLSL_VIEW_WORLD_TO_CLIP}
void main() {
  vUv = aCorner;
  vTint = aTint;
  vAlpha = aCloud.w;
  // Slow breathing so the blob is not a static stamp.
  float r = aCloud.z * (1.0 + 0.06 * sin(uTime * 0.4 + aTint.w * 6.2832));
  gl_Position = worldToClip(aCloud.xy + aCorner * r);
}`;

const CLOUD_FS = `#version 300 es
precision highp float;
in vec2 vUv;
flat in vec4 vTint;
flat in float vAlpha;
uniform float uTime;
uniform float uGain;
out vec4 outColor;
void main() {
  float r2 = dot(vUv, vUv);
  if (r2 >= 1.0) discard;
  // Soft, slightly lumpy falloff.
  float ang = atan(vUv.y, vUv.x);
  float lump = 1.0 + 0.12 * sin(ang * 3.0 + vTint.w * 17.0 + uTime * 0.15) + 0.08 * sin(ang * 5.0 - vTint.w * 9.0);
  float f = clamp(1.0 - r2 * lump, 0.0, 1.0);
  f = f * f * (3.0 - 2.0 * f) * f;
  outColor = vec4(vTint.rgb * vAlpha * uGain * f, 0.0);
}`;

function hash01(value: number): number {
  let t = (value ^ 0x9e3779b9) >>> 0;
  t = Math.imul(t ^ (t >>> 16), 0x21f0aaad);
  t = Math.imul(t ^ (t >>> 15), 0x735a2d97);
  return ((t ^ (t >>> 15)) >>> 0) / 4294967296;
}

type CloudLike = { id: number; x: number; y: number; radius: number; energy: number; age: number; kind: string };

export class ParticlesLayer implements RenderLayer {
  readonly name = "particles";
  readonly passes = ["particles"] as const;
  private ctx!: RenderContext;
  private program: Program | null = null;
  private cloudProgram: Program | null = null;
  private buffer: DynamicBuffer | null = null;
  private cloudBuffer: DynamicBuffer | null = null;
  private corner: WebGLBuffer | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private cloudVao: WebGLVertexArrayObject | null = null;
  private data = new Float32Array(0);
  private cloudData = new Float32Array(0);
  private count = 0;
  /** Motes [0, movingCount) are moving (additive); [movingCount, count) are settled (MAX). */
  private movingCount = 0;
  private cloudCount = 0;

  init(ctx: RenderContext): void {
    this.ctx = ctx;
    const gl = ctx.gl;
    this.program = createProgram(gl, "particles.food", VS, FS);
    this.cloudProgram = createProgram(gl, "particles.clouds", CLOUD_VS, CLOUD_FS);
    this.buffer = new DynamicBuffer(gl, 64 * 1024);
    this.cloudBuffer = new DynamicBuffer(gl, 64 * CLOUD_FLOATS * 4);
    this.corner = createBuffer(gl, gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
    const stride = FLOATS * 4;
    this.vao = createVertexArray(gl, [
      {
        buffer: this.buffer.buffer,
        attributes: [
          { location: 0, size: 4, stride, offset: 0 },
          { location: 1, size: 2, stride, offset: 16 }
        ]
      }
    ]);
    const cs = CLOUD_FLOATS * 4;
    this.cloudVao = createVertexArray(gl, [
      { buffer: this.corner, attributes: [{ location: 0, size: 2 }] },
      {
        buffer: this.cloudBuffer.buffer,
        attributes: [
          { location: 1, size: 4, stride: cs, offset: 0, divisor: 1 },
          { location: 2, size: 4, stride: cs, offset: 16, divisor: 1 }
        ]
      }
    ]);
  }

  resize(): void {}

  update(frame: FrameInputs): void {
    const t0 = RENDER_DEBUG.probe ? performance.now() : 0;
    const count = frame.foodCount;
    if (this.data.length < count * FLOATS) {
      let capacity = Math.max(1024, this.data.length / FLOATS);
      while (capacity < count) capacity *= 2;
      this.data = new Float32Array(capacity * FLOATS);
    }
    const data = this.data;
    let front = 0;
    let back = count;
    for (let i = 0; i < count; i += 1) {
      const flags = frame.foodFlags[i] & (FoodFlag.dense | FoodFlag.settled);
      const slot = flags & FoodFlag.settled ? --back : front++;
      const o = slot * FLOATS;
      data[o] = frame.foodX[i];
      data[o + 1] = frame.foodY[i];
      data[o + 2] = frame.foodSize[i];
      data[o + 3] = frame.foodEnergy[i];
      data[o + 4] = hash01(frame.foodId[i]);
      data[o + 5] = flags;
    }
    this.count = count;
    this.movingCount = front;
    this.buffer?.upload(data, count * FLOATS);
    this.updateClouds(frame);
    if (RENDER_DEBUG.probe) recordDebugProbe("particlesUpdateMs", performance.now() - t0);
  }

  private updateClouds(frame: FrameInputs): void {
    const clouds = (frame.source?.foodClouds ?? null) as CloudLike[] | null;
    const n = clouds ? clouds.length : 0;
    this.cloudCount = 0;
    if (n === 0) return;
    if (this.cloudData.length < n * CLOUD_FLOATS) this.cloudData = new Float32Array(Math.max(64, n * 2) * CLOUD_FLOATS);
    const data = this.cloudData;
    let k = 0;
    for (let i = 0; i < n; i += 1) {
      const cloud = clouds![i];
      if (!(cloud.radius > 0) || !(cloud.energy > 0)) continue;
      const o = k * CLOUD_FLOATS;
      const strength = Math.min(1, Math.max(0.25, Math.sqrt(cloud.energy) / 6));
      const fadeIn = Math.min(1, (cloud.age ?? 60) / 60);
      const rgb =
        cloud.kind === "sedimentCloud"
          ? FOOD_CLOUDS.sedimentRgb
          : cloud.kind === "bloomCloud"
            ? FOOD_CLOUDS.bloomRgb
            : cloud.kind === "mixedCloud"
              ? FOOD_CLOUDS.mixedRgb
              : FOOD_CLOUDS.plumeRgb;
      data[o] = cloud.x;
      data[o + 1] = cloud.y;
      data[o + 2] = cloud.radius * FOOD_CLOUDS.radiusScale;
      data[o + 3] = FOOD_CLOUDS.alpha * strength * fadeIn;
      data[o + 4] = rgb[0];
      data[o + 5] = rgb[1];
      data[o + 6] = rgb[2];
      data[o + 7] = hash01(cloud.id >>> 0);
      k += 1;
    }
    this.cloudCount = k;
    this.cloudBuffer?.upload(data, k * CLOUD_FLOATS);
  }

  draw(pass: Pass): void {
    if (RENDER_DEBUG.probe) debugGpuTime(this.ctx.gl, "particlesGpuMs", () => this.drawParticles(pass));
    else this.drawParticles(pass);
  }

  /** The magnifier: food through `view` at its steady-state strength (no trails in the lens). */
  drawLens(frame: FrameInputs, view: LensView): void {
    this.drawWith(frame, view, 1 / (1 - TRAILS.retainPer60));
  }

  private drawParticles(pass: Pass): void {
    this.drawWith(pass.frame, IDENTITY_VIEW, trailAdditiveGain(pass.frame.dtSeconds));
  }

  private drawWith(frame: FrameInputs, view: LensView, gain: number): void {
    const gl = this.ctx.gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const clouds = this.cloudProgram;
    if (clouds && this.cloudVao && this.cloudCount > 0) {
      gl.useProgram(clouds.handle);
      gl.uniform2f(clouds.u("uWorld"), frame.worldWidth, frame.worldHeight);
      gl.uniform3f(clouds.u("uView"), view.x, view.y, view.zoom);
      gl.uniform1f(clouds.u("uTime"), frame.timeSeconds);
      gl.uniform1f(clouds.u("uGain"), gain);
      gl.bindVertexArray(this.cloudVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.cloudCount);
    }

    const program = this.program;
    if (program && this.vao && this.count > 0) {
      gl.useProgram(program.handle);
      gl.uniform2f(program.u("uWorld"), frame.worldWidth, frame.worldHeight);
      gl.uniform3f(program.u("uView"), view.x, view.y, view.zoom);
      gl.uniform1f(program.u("uPxPerWorld"), (this.ctx.deviceWidth / Math.max(1, frame.worldWidth)) * view.zoom);
      gl.uniform1f(program.u("uMinSize"), FOOD.minSizePx);
      gl.uniform1f(program.u("uSizeScale"), FOOD.sizeScale);
      gl.uniform1f(program.u("uDetritusSize"), FOOD.sizeScale * DETRITUS.sizeScale);
      gl.uniform1f(program.u("uAlpha"), FOOD.alpha);
      gl.uniform1f(program.u("uDetritusAlpha"), DETRITUS.alpha);
      gl.uniform1f(program.u("uSettledAlpha"), DETRITUS.settledAlpha);
      gl.uniform1f(program.u("uGain"), gain);
      gl.uniform1f(program.u("uCalmWidth"), CALM_ZONE.widthFrac);
      gl.uniform1f(program.u("uCalmFeather"), CALM_ZONE.featherFrac);
      gl.uniform1f(program.u("uCalmDensity"), CALM_ZONE.particleDensity);
      gl.uniform3fv(program.u("uColor"), FOOD.rgb);
      gl.uniform3fv(program.u("uDetritusColor"), DETRITUS.rgb);
      gl.uniform3fv(program.u("uSettledFoodColor"), DETRITUS.settledFoodRgb);
      gl.uniform3fv(program.u("uSettledDetritusColor"), DETRITUS.settledRgb);
      gl.bindVertexArray(this.vao);
      if (this.movingCount > 0) gl.drawArrays(gl.POINTS, 0, this.movingCount);
      if (this.count > this.movingCount) {
        // Settled: per-pixel max, so piles on the floor never add up into a bright band.
        gl.blendEquation(gl.MAX);
        gl.drawArrays(gl.POINTS, this.movingCount, this.count - this.movingCount);
        gl.blendEquation(gl.FUNC_ADD);
      }
    }
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const gl = this.ctx?.gl;
    if (!gl) return;
    deleteProgram(gl, this.program);
    deleteProgram(gl, this.cloudProgram);
    this.buffer?.dispose();
    this.cloudBuffer?.dispose();
    if (this.corner) gl.deleteBuffer(this.corner);
    if (this.vao) gl.deleteVertexArray(this.vao);
    if (this.cloudVao) gl.deleteVertexArray(this.cloudVao);
    this.program = this.cloudProgram = null;
    this.buffer = this.cloudBuffer = null;
    this.vao = this.cloudVao = null;
  }
}
