// Food motes (WP-20 first pass; WP-54 owns detritus and polish).
// Dim teal-green additive points drawn into the entity trail buffer. The calm
// zone thins them by a stable per-particle hash (no popping as they drift).
import { FoodFlag, type FrameInputs } from "../frameInputs";
import type { Pass, RenderContext, RenderLayer } from "../frameGraph";
import { DynamicBuffer, GLSL_WORLD_TO_CLIP, createProgram, createVertexArray, deleteProgram, type Program } from "../gl";
import { CALM_ZONE, FOOD, trailAdditiveGain } from "../tokens";

const FLOATS = 6;

const VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aMote;  // x, y, size, energy
layout(location = 1) in vec2 aExtra; // hash 0-1, flags
uniform vec2 uWorld;
uniform float uPxPerWorld;
uniform float uMinSize;
uniform float uSizeScale;
uniform float uAlpha;
uniform float uGain;
uniform float uCalmWidth;
uniform float uCalmFeather;
uniform float uCalmDensity;
uniform vec3 uColor;
uniform vec3 uDenseColor;
out vec3 vColor;
${GLSL_WORLD_TO_CLIP}
void main() {
  float nx = aMote.x / uWorld.x;
  float calm = 1.0 - smoothstep(uCalmWidth - uCalmFeather, uCalmWidth + uCalmFeather, nx);
  float keep = 1.0 + uCalmDensity * calm;
  float visible = clamp((keep - aExtra.x) / 0.06, 0.0, 1.0);
  bool dense = mod(aExtra.y, 2.0) >= 1.0;
  bool settled = mod(floor(aExtra.y / 2.0), 2.0) >= 1.0;
  float energy = clamp(aMote.w, 0.0, 1.5);
  float alpha = uAlpha * (0.45 + 0.55 * min(1.0, energy)) * (settled ? 0.6 : 1.0) * visible;
  float sizePx = max(uMinSize, aMote.z * uSizeScale * uPxPerWorld);
  // Sub-pixel motes keep their energy: spread alpha over the minimum footprint.
  float coverage = min(1.0, (aMote.z * uSizeScale * uPxPerWorld) / sizePx);
  vColor = (dense ? uDenseColor : uColor) * alpha * mix(0.6, 1.0, coverage) * uGain;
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

function hash01(value: number): number {
  let t = (value ^ 0x9e3779b9) >>> 0;
  t = Math.imul(t ^ (t >>> 16), 0x21f0aaad);
  t = Math.imul(t ^ (t >>> 15), 0x735a2d97);
  return ((t ^ (t >>> 15)) >>> 0) / 4294967296;
}

export class ParticlesLayer implements RenderLayer {
  readonly name = "particles";
  readonly passes = ["particles"] as const;
  private ctx!: RenderContext;
  private program: Program | null = null;
  private buffer: DynamicBuffer | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private data = new Float32Array(0);
  private count = 0;

  init(ctx: RenderContext): void {
    this.ctx = ctx;
    const gl = ctx.gl;
    this.program = createProgram(gl, "particles.food", VS, FS);
    this.buffer = new DynamicBuffer(gl, 64 * 1024);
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
  }

  resize(): void {}

  update(frame: FrameInputs): void {
    const count = frame.foodCount;
    if (this.data.length < count * FLOATS) {
      let capacity = Math.max(1024, this.data.length / FLOATS);
      while (capacity < count) capacity *= 2;
      this.data = new Float32Array(capacity * FLOATS);
    }
    const data = this.data;
    for (let i = 0; i < count; i += 1) {
      const o = i * FLOATS;
      data[o] = frame.foodX[i];
      data[o + 1] = frame.foodY[i];
      data[o + 2] = frame.foodSize[i];
      data[o + 3] = frame.foodEnergy[i];
      data[o + 4] = hash01(frame.foodId[i]);
      data[o + 5] = frame.foodFlags[i] & (FoodFlag.dense | FoodFlag.settled);
    }
    this.count = count;
    this.buffer?.upload(data, count * FLOATS);
  }

  draw(pass: Pass): void {
    const program = this.program;
    if (!program || !this.vao || this.count === 0) return;
    const gl = this.ctx.gl;
    const frame = pass.frame;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(program.handle);
    gl.uniform2f(program.u("uWorld"), frame.worldWidth, frame.worldHeight);
    gl.uniform1f(program.u("uPxPerWorld"), this.ctx.deviceWidth / Math.max(1, frame.worldWidth));
    gl.uniform1f(program.u("uMinSize"), FOOD.minSizePx);
    gl.uniform1f(program.u("uSizeScale"), FOOD.sizeScale);
    gl.uniform1f(program.u("uAlpha"), FOOD.alpha);
    gl.uniform1f(program.u("uGain"), trailAdditiveGain(frame.dtSeconds));
    gl.uniform1f(program.u("uCalmWidth"), CALM_ZONE.widthFrac);
    gl.uniform1f(program.u("uCalmFeather"), CALM_ZONE.featherFrac);
    gl.uniform1f(program.u("uCalmDensity"), CALM_ZONE.particleDensity);
    gl.uniform3fv(program.u("uColor"), FOOD.rgb);
    gl.uniform3fv(program.u("uDenseColor"), FOOD.denseRgb);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.POINTS, 0, this.count);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const gl = this.ctx?.gl;
    if (!gl) return;
    deleteProgram(gl, this.program);
    this.buffer?.dispose();
    if (this.vao) gl.deleteVertexArray(this.vao);
    this.program = null;
    this.buffer = null;
    this.vao = null;
  }
}
