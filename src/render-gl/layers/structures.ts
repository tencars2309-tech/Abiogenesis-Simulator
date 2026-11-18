// Structures (WP-20 first pass; WP-51 owns the polish).
// Floor and chimneys are triangulated from src/world/classicGeometry.ts (never
// from images), rebuilt once per world size. Dark mineral fill with procedural
// noise, eroded crusty edges and stubby mouth spires carved in the fragment
// shader (inside the geometry, so the physics outline is never exceeded), a
// faint rim light, ember glow at the vent mouths pulsing with vent activity,
// and two depths of far parallax chimney silhouettes.
import type { EnvironmentVentSpec } from "../../variants/deepSeaVentVisuals/environment";
import { CLASSIC_VENTS, chimneySurfacePoint, floorPolyline } from "../../world/classicGeometry";
import type { FrameInputs } from "../frameInputs";
import type { Pass, RenderContext, RenderLayer } from "../frameGraph";
import { GLSL_NOISE, GLSL_WORLD_TO_CLIP, DynamicBuffer, createBuffer, createProgram, createVertexArray, deleteProgram, type Program } from "../gl";
import { STRUCTURES, VENTS, WATER } from "../tokens";

const CHIMNEY_SAMPLES = 18;
const VERTEX_FLOATS = 10;

// Vertex: aPos (world px)
//   aShape = (kind, side -1..1, u 0..1 mouth->base, halfWidth px | floor: depth below surface px)
//   aExtra = (chimney height px, openings, waterMix, drift px)
// kind 0 = floor, 1 = chimney, 2 = far silhouette.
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
  if (aShape.x > 1.5) p.x += sin(uTime * 0.021 + aExtra.y * 1.7 + aPos.x * 0.001) * aExtra.w;
  vWorld = p;
  vRest = aPos;
  vShape = aShape;
  vExtra = aExtra;
  gl_Position = worldToClip(p);
}`;

const SOLID_FS = `#version 300 es
precision highp float;
in vec2 vWorld;
in vec2 vRest;
in vec4 vShape;
in vec4 vExtra;
uniform vec2 uWorld;
uniform float uPx;
uniform vec3 uMineral;
uniform vec3 uMineralDeep;
uniform float uNoise;
uniform vec3 uFloorRim;
uniform float uFloorRimAlpha;
uniform vec3 uRimWarm;
uniform vec3 uRimCool;
uniform float uChimneyRimAlpha;
uniform vec3 uEmber;
uniform float uThroat;
uniform vec3 uWaterTop;
uniform vec3 uWaterMid;
uniform vec3 uWaterBottom;
uniform float uWaterMidStop;
out vec4 outColor;
${GLSL_NOISE}
vec3 water(float depth) {
  if (depth < uWaterMidStop) return mix(uWaterTop, uWaterMid, smoothstep(0.0, uWaterMidStop, depth));
  return mix(uWaterMid, uWaterBottom, smoothstep(uWaterMidStop, 1.0, depth));
}

// Chimney coverage: wall erosion plus stubby spires at the mouth (one per opening).
// Returns (coverage, distance to the carved edge in px).
vec2 chimneyMask(float side, float u, float halfWidth, float heightPx, float openings, float seed) {
  float toWall = (1.0 - abs(side)) * halfWidth;
  float wallNoise = fbm(vec2(vRest.y / 7.0, sign(side) * 3.1 + seed));
  float erode = max(0.0, wallNoise - 0.42) * halfWidth * 0.5 + max(0.0, valueNoise(vec2(vRest.y / 2.5, seed + side)) - 0.6) * 2.0;
  float wallDist = toWall - erode;
  float toTop = u * heightPx;
  // Spires: the top is carved down between openings.
  float n = max(1.0, openings);
  float across = (side * 0.5 + 0.5) * n;
  float cell = fract(across) - 0.5;
  float spire = 1.0 - smoothstep(0.12, 0.5, abs(cell));
  float topNoise = fbm(vec2(vRest.x / 5.0, seed * 1.3));
  float spireHeight = hash12(vec2(floor(across), seed));
  float carve = (1.0 - spire) * halfWidth * 0.55 + spireHeight * halfWidth * 0.35 + topNoise * halfWidth * 0.25;
  float topDist = toTop - carve;
  float d = min(wallDist, topDist);
  return vec2(smoothstep(0.0, uPx, d), d);
}

void main() {
  float kind = vShape.x;
  vec2 q = vRest / 22.0;
  float n = fbm(q) - 0.5;
  float grain = valueNoise(vRest / 3.5) - 0.5;
  if (kind > 1.5) {
    // Far silhouette: mineral fogged toward the water colour at this depth.
    vec2 mask = chimneyMask(vShape.y, vShape.z, vShape.w, vExtra.x, vExtra.y, vExtra.y * 7.3 + vRest.x * 0.01);
    float depth = vWorld.y / uWorld.y;
    vec3 c = mix(uMineral * (1.0 + n * 0.3), water(depth), vExtra.z);
    outColor = vec4(c, mask.x);
    return;
  }
  if (kind < 0.5) {
    // Floor: vShape.w = depth below the surface (world px), with a crusty top edge.
    float below = vShape.w - (fbm(vec2(vRest.x / 9.0, 3.7)) - 0.35) * 3.0;
    float coverage = smoothstep(0.0, uPx, below);
    float strata = valueNoise(vec2(vRest.x / 60.0, vRest.y / 7.0)) - 0.5;
    vec3 base = mix(uMineral, uMineralDeep, smoothstep(0.0, 160.0, below));
    base *= 1.0 + uNoise * (n * 1.2 + strata * 0.6 + grain * 0.35);
    // Faint top light on the sediment surface so the floor reads as a surface, not a slab.
    base *= 1.0 + 0.9 * exp(-max(below, 0.0) / 45.0);
    float edge = exp(-max(below, 0.0) / max(1.0, 1.8 * uPx));
    float soft = exp(-max(below, 0.0) / 14.0) * 0.3;
    vec3 rim = uFloorRim * uFloorRimAlpha * (edge + soft) * (0.7 + 0.6 * valueNoise(vec2(vRest.x / 40.0, 1.0)));
    outColor = vec4(base + rim, coverage);
    return;
  }
  // Chimney.
  float side = vShape.y;
  float u = vShape.z;
  float halfWidth = vShape.w;
  vec2 mask = chimneyMask(side, u, halfWidth, vExtra.x, vExtra.y, vExtra.y * 3.7 + vExtra.x * 0.013);
  if (mask.x <= 0.0) discard;
  float streak = valueNoise(vec2(vRest.x / 4.0, vRest.y / 30.0)) - 0.5;
  vec3 base = uMineral * (1.0 + uNoise * (n * 1.3 + streak * 0.5 + grain * 0.35));
  // Rounded column shading: darker toward the walls.
  base *= 0.7 + 0.3 * sqrt(max(0.0, 1.0 - side * side));
  // Ember-lit throat: warm tint just under the mouth.
  float throat = exp(-u * vExtra.x / max(4.0, halfWidth * 0.8));
  base += uEmber * throat * uThroat;
  float edgeDist = max(mask.y, 0.0);
  float rimMask = exp(-edgeDist / max(1.0, 1.5 * uPx)) + exp(-edgeDist / 6.0) * 0.25;
  vec3 rimColor = mix(uRimWarm, uRimCool, smoothstep(0.0, 0.5, u));
  float rimFade = mix(1.0, 0.4, smoothstep(0.0, 1.0, u));
  // Light from the left/above: the left wall catches a little more.
  float lit = side < 0.0 ? 1.0 : 0.65;
  vec3 rim = rimColor * uChimneyRimAlpha * rimMask * rimFade * lit;
  outColor = vec4(base + rim, mask.x);
}`;

// Ember sprites: one instanced quad per vent mouth, additive.
const EMBER_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aEmber; // x, y, radius, alpha
layout(location = 2) in vec2 aMouth; // mouth radius, core alpha
uniform vec2 uWorld;
out vec2 vLocal;
out float vRadius;
out float vAlpha;
out vec2 vMouth;
${GLSL_WORLD_TO_CLIP}
void main() {
  vec2 p = aEmber.xy + aCorner * aEmber.z;
  vLocal = aCorner * aEmber.z;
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
in vec2 vMouth;
uniform vec3 uEmber;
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
  float a = glow * vAlpha + core;
  outColor = vec4(uEmber * a, 0.0);
}`;

type Mesh = { vao: WebGLVertexArrayObject; buffer: WebGLBuffer; count: number; mode: number };

export class StructuresLayer implements RenderLayer {
  readonly name = "structures";
  readonly passes = ["farSilhouettes", "structures"] as const;
  private ctx!: RenderContext;
  private solid: Program | null = null;
  private ember: Program | null = null;
  private floor: Mesh | null = null;
  private chimneys: Mesh | null = null;
  private far: Mesh | null = null;
  private emberCorner: WebGLBuffer | null = null;
  private emberInstances: DynamicBuffer | null = null;
  private emberMouth: DynamicBuffer | null = null;
  private emberVao: WebGLVertexArrayObject | null = null;
  private emberData = new Float32Array(0);
  private mouthData = new Float32Array(0);
  private emberCount = 0;
  private smoothedSignal = new Float32Array(0);
  private worldKey = "";
  private pxPerWorld = 1;

  init(ctx: RenderContext): void {
    this.ctx = ctx;
    const gl = ctx.gl;
    this.floor = this.chimneys = this.far = null;
    this.worldKey = "";
    this.solid = createProgram(gl, "structures.solid", SOLID_VS, SOLID_FS);
    this.ember = createProgram(gl, "structures.ember", EMBER_VS, EMBER_FS);
    this.emberCorner = createBuffer(gl, gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
    this.emberInstances = new DynamicBuffer(gl, 1024);
    this.emberMouth = new DynamicBuffer(gl, 512);
    this.emberVao = createVertexArray(gl, [
      { buffer: this.emberCorner, attributes: [{ location: 0, size: 2 }] },
      { buffer: this.emberInstances.buffer, attributes: [{ location: 1, size: 4, divisor: 1 }] },
      { buffer: this.emberMouth.buffer, attributes: [{ location: 2, size: 2, divisor: 1 }] }
    ]);
  }

  resize(): void {}

  update(frame: FrameInputs): void {
    this.pxPerWorld = this.ctx.deviceWidth / Math.max(1, frame.worldWidth);
    const key = `${frame.worldWidth}x${frame.worldHeight}`;
    if (key !== this.worldKey) {
      this.worldKey = key;
      this.rebuild(frame.worldWidth, frame.worldHeight);
    }
    this.updateEmbers(frame);
  }

  draw(pass: Pass): void {
    const gl = this.ctx.gl;
    const frame = pass.frame;
    const solid = this.solid;
    if (!solid) return;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(solid.handle);
    gl.uniform2f(solid.u("uWorld"), frame.worldWidth, frame.worldHeight);
    gl.uniform1f(solid.u("uTime"), frame.timeSeconds);
    gl.uniform1f(solid.u("uPx"), 1 / Math.max(0.25, this.pxPerWorld));
    gl.uniform3fv(solid.u("uMineral"), STRUCTURES.mineral);
    gl.uniform3fv(solid.u("uMineralDeep"), STRUCTURES.mineralDeep);
    gl.uniform1f(solid.u("uNoise"), STRUCTURES.noiseContrast);
    gl.uniform3fv(solid.u("uFloorRim"), STRUCTURES.floorRimRgb);
    gl.uniform1f(solid.u("uFloorRimAlpha"), STRUCTURES.floorRimAlpha);
    gl.uniform3fv(solid.u("uRimWarm"), STRUCTURES.chimneyRimWarmRgb);
    gl.uniform3fv(solid.u("uRimCool"), STRUCTURES.chimneyRimCoolRgb);
    gl.uniform1f(solid.u("uChimneyRimAlpha"), VENTS.chimneyRimAlpha);
    gl.uniform3fv(solid.u("uEmber"), VENTS.emberRgb);
    gl.uniform1f(solid.u("uThroat"), VENTS.throatTint);
    gl.uniform3fv(solid.u("uWaterTop"), WATER.top);
    gl.uniform3fv(solid.u("uWaterMid"), WATER.mid);
    gl.uniform3fv(solid.u("uWaterBottom"), WATER.bottom);
    gl.uniform1f(solid.u("uWaterMidStop"), WATER.midStop);

    if (pass.id === "farSilhouettes") {
      this.drawMesh(this.far);
      return;
    }
    this.drawMesh(this.chimneys);
    this.drawMesh(this.floor);

    const ember = this.ember;
    if (!ember || !this.emberVao || this.emberCount === 0) return;
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(ember.handle);
    gl.uniform2f(ember.u("uWorld"), frame.worldWidth, frame.worldHeight);
    gl.uniform3fv(ember.u("uEmber"), VENTS.emberRgb);
    gl.bindVertexArray(this.emberVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.emberCount);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const gl = this.ctx?.gl;
    if (!gl) return;
    for (const mesh of [this.floor, this.chimneys, this.far]) this.deleteMesh(mesh);
    deleteProgram(gl, this.solid);
    deleteProgram(gl, this.ember);
    if (this.emberCorner) gl.deleteBuffer(this.emberCorner);
    this.emberInstances?.dispose();
    this.emberMouth?.dispose();
    if (this.emberVao) gl.deleteVertexArray(this.emberVao);
    this.floor = this.chimneys = this.far = null;
    this.solid = this.ember = null;
  }

  // ---------------------------------------------------------------- geometry

  private rebuild(width: number, height: number): void {
    for (const mesh of [this.floor, this.chimneys, this.far]) this.deleteMesh(mesh);
    this.floor = this.buildFloor(width, height);
    const chimneys: number[] = [];
    for (const vent of CLASSIC_VENTS) this.pushChimney(chimneys, vent, width, height, 1, 0, 0);
    this.chimneys = this.createMesh(new Float32Array(chimneys));
    this.far = this.buildFar(width, height);
  }

  private buildFloor(width: number, height: number): Mesh {
    const step = Math.max(2, Math.round(width / 480));
    const points = floorPolyline(width, height, step);
    const data = new Float32Array(points.length * 2 * VERTEX_FLOATS);
    let o = 0;
    for (const point of points) {
      data.set([point.x, point.y, 0, 0, 0, 0, 0, 0, 0, 0], o);
      o += VERTEX_FLOATS;
      data.set([point.x, height + 2, 0, 0, 0, height + 2 - point.y, 0, 0, 0, 0], o);
      o += VERTEX_FLOATS;
    }
    return this.createMesh(data);
  }

  /** Appends one chimney as a strip of (left, right) wall pairs, joined to the previous by degenerate triangles. */
  private pushChimney(vertices: number[], vent: EnvironmentVentSpec, width: number, height: number, kind: number, waterMix: number, drift: number): void {
    const start = vertices.length;
    const heightPx = vent.height * height;
    const openings = Math.max(1, vent.openings || 2);
    const push = (x: number, y: number, side: number, u: number, half: number): void => {
      vertices.push(x, y, kind, side, u, half, heightPx, openings, waterMix, drift);
    };
    let half = 1;
    for (let i = 0; i <= CHIMNEY_SAMPLES; i += 1) {
      const u = i / CHIMNEY_SAMPLES;
      const left = chimneySurfacePoint(vent, width, height, -1, u, 1);
      const right = chimneySurfacePoint(vent, width, height, 1, u, 1);
      half = Math.max(0.5, (right.x - left.x) * 0.5);
      push(left.x, left.y, -1, u, half);
      push(right.x, right.y, 1, u, half);
    }
    // Bury the base into the floor so no seam shows where the floor dips.
    const base = chimneySurfacePoint(vent, width, height, -1, 1, 1);
    const baseRight = chimneySurfacePoint(vent, width, height, 1, 1, 1);
    const sink = height * 0.04;
    push(base.x, base.y + sink, -1, 1 + sink / heightPx, half);
    push(baseRight.x, baseRight.y + sink, 1, 1 + sink / heightPx, half);
    if (start > 0) {
      const first = vertices.slice(start, start + VERTEX_FLOATS);
      const prevLast = vertices.slice(start - VERTEX_FLOATS, start);
      vertices.splice(start, 0, ...prevLast, ...first);
    }
  }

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
    STRUCTURES.farSilhouettes.forEach((depth, depthIndex) => {
      for (let i = 0; i < depth.count; i += 1) {
        const spec: EnvironmentVentSpec = {
          x: (i + 0.2 + random() * 0.6) / depth.count,
          baseY: depth.baseY + random() * 0.03,
          height: (0.08 + random() * 0.18) * depth.heightScale,
          radius: (0.012 + random() * 0.014) * (0.7 + depthIndex * 0.3),
          activity: 0,
          direction: 0,
          spread: 0,
          jet: 0,
          openings: 1 + Math.floor(random() * 3),
          lean: (random() - 0.5) * 0.03,
          pulseStrength: 0,
          pulseInterval: 0
        };
        this.pushChimney(vertices, spec, width, height, 2, depth.mixToWater, depth.drift * (8 + random() * 6));
      }
    });
    return this.createMesh(new Float32Array(vertices));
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

  // ---------------------------------------------------------------- embers

  private updateEmbers(frame: FrameInputs): void {
    const count = frame.ventCount;
    if (this.emberData.length < count * 4) {
      this.emberData = new Float32Array(count * 4);
      this.mouthData = new Float32Array(count * 2);
      const smoothed = new Float32Array(count);
      smoothed.set(this.smoothedSignal.subarray(0, Math.min(this.smoothedSignal.length, count)));
      this.smoothedSignal = smoothed;
    }
    let maxBase = 0;
    for (let i = 0; i < count; i += 1) maxBase = Math.max(maxBase, frame.ventBaseActivity[i]);
    const blend = 1 - Math.exp(-Math.min(0.25, frame.dtSeconds) * 2.5);
    for (let i = 0; i < count; i += 1) {
      const base = Math.max(0.05, frame.ventBaseActivity[i]);
      const swing = (frame.ventActivity[i] - base) / base;
      const flicker = Math.sin(frame.timeSeconds * (0.9 + i * 0.13) + i * 2.1) * 0.25;
      const target = Math.max(-1, Math.min(1, swing * 2 + frame.ventPulse[i] * 1.2 + flicker));
      this.smoothedSignal[i] += (target - this.smoothedSignal[i]) * blend;
      const scale = VENTS.emberMinRadiusScale + (1 - VENTS.emberMinRadiusScale) * Math.sqrt(base / Math.max(0.05, maxBase));
      const pulse = 1 + VENTS.emberPulse * this.smoothedSignal[i];
      const o = i * 4;
      this.emberData[o] = frame.ventX[i];
      this.emberData[o + 1] = frame.ventY[i];
      this.emberData[o + 2] = VENTS.emberRadiusFrac * frame.worldWidth * scale;
      this.emberData[o + 3] = VENTS.emberAlpha * pulse * (0.75 + 0.25 * scale);
      const specIndex = frame.ventSpecIndex[i];
      const mouthHalf = specIndex >= 0 ? mouthHalfWidth(CLASSIC_VENTS[specIndex], frame.worldWidth, frame.worldHeight) : frame.ventRadius[i] * 0.4;
      this.mouthData[i * 2] = mouthHalf * VENTS.mouthCoreScale;
      this.mouthData[i * 2 + 1] = VENTS.mouthCoreAlpha * pulse;
    }
    this.emberCount = count;
    this.emberInstances?.upload(this.emberData, count * 4);
    this.emberMouth?.upload(this.mouthData, count * 2);
  }
}

function mouthHalfWidth(vent: EnvironmentVentSpec, width: number, height: number): number {
  const left = chimneySurfacePoint(vent, width, height, -1, 0, 1);
  const right = chimneySurfacePoint(vent, width, height, 1, 0, 1);
  return Math.max(1, (right.x - left.x) * 0.5);
}
