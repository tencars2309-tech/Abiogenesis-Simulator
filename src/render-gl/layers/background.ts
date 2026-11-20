// Background and water (WP-50).
//  - "background": vertical depth gradient (section 5 water tokens), then light and volume
//    driven by the sim light model L = surfaceLight x dayFactor x exp(-k y / H) (read from
//    the env snapshot, so it all goes at night): soft in-scattered light with drifting
//    turbidity and slanted shafts, strongest over the sunlit shelf. Where the world has
//    solid terrain its baked sky map (terrainMaps.ts) darkens the water under ledges and
//    roofs and stops the light there, so the cave and the roofed trench read as dark water.
//    Far parallax silhouettes live in structures.ts (they share the chimney mesh code).
//  - "snowFar" / "snowNear": two depths of marine snow, GPU points advected by the
//    sim's flow field (uploaded as an RG16F texture) with transform feedback.
import type { FrameInputs } from "../frameInputs";
import type { Pass, RenderContext, RenderLayer } from "../frameGraph";
import {
  FULLSCREEN_VS,
  GLSL_NOISE,
  GLSL_WORLD_TO_CLIP,
  bindTexture,
  createBuffer,
  createProgram,
  createVertexArray,
  deleteProgram,
  type GL,
  type Program
} from "../gl";
import { terrainMapsFor } from "../terrainMaps";
import { CALM_ZONE, GOD_RAYS, MARINE_SNOW, POST, WATER, WATER_LIGHT } from "../tokens";
import { readEnvLight, type EnvLight } from "./envSource";

const BACKGROUND_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform vec3 uTop;
uniform vec3 uMid;
uniform vec3 uBottom;
uniform float uMidStop;
uniform float uTime;
uniform float uAspect;
uniform float uLight;
uniform float uLightK;
uniform vec3 uRayColor;   // colour x alpha
uniform vec3 uScatter;    // colour x alpha
uniform vec4 uShaft;      // slant, bands per world height, drift, share kept away from the lit side
uniform vec2 uVolume;     // turbidity (+-), water kept under rock
uniform sampler2D uSky;
uniform vec3 uSkyGrid;    // cols, rows, cell (world px); cols = 0 without solid terrain
uniform vec2 uWorld;
out vec4 outColor;
${GLSL_NOISE}

vec3 water(float depth) {
  if (depth < uMidStop) return mix(uTop, uMid, smoothstep(0.0, uMidStop, depth));
  return mix(uMid, uBottom, smoothstep(uMidStop, 1.0, depth));
}

void main() {
  float depth = 1.0 - vUv.y;
  vec3 color = water(depth);
  // Sky transmission from the terrain bake: water under ledges and roofs is darker.
  float sky = 1.0;
  if (uSkyGrid.x > 0.5) sky = texture(uSky, (vec2(vUv.x, depth) * uWorld / uSkyGrid.z + 0.5) / uSkyGrid.xy).b;
  color *= mix(uVolume.y, 1.0, sky);
  // The sim's light model: L = surfaceLight x dayFactor x exp(-k depth).
  float fall = exp(-uLightK * depth);
  float open = sky * sky;
  vec2 q = vec2(vUv.x * uAspect, depth);
  // In-scattered light: a soft volume, thicker and thinner where particulate drifts.
  float vol = valueNoise(q * 3.1 + vec2(uTime * 0.011, -uTime * 0.006)) * 0.6 + valueNoise(q * 7.3 + vec2(-uTime * 0.017, uTime * 0.004) + 5.0) * 0.4;
  color += uScatter * uLight * fall * open * (1.0 + uVolume.x * (vol - 0.5) * 2.0);
  // Light shafts: slanted soft bands from the surface, drifting slowly, strongest over the lit shelf.
  float u = q.x + depth * uShaft.x;
  float bands = valueNoise(vec2(u * uShaft.y + uTime * uShaft.z, uTime * 0.021)) * 0.62
              + valueNoise(vec2(u * uShaft.y * 2.7 - uTime * uShaft.z * 1.7, 9.0 + uTime * 0.013)) * 0.38;
  float shaft = smoothstep(0.5, 0.74, bands);
  float side = mix(uShaft.w, 1.0, 1.0 - smoothstep(0.1, 0.6, vUv.x));
  color += uRayColor * shaft * uLight * fall * open * side * (0.7 + 0.6 * vol);
  outColor = vec4(color, 1.0);
}`;

const SNOW_UPDATE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 aSeed;
uniform sampler2D uFlow;
uniform vec2 uWorld;
uniform float uDt;
uniform float uTime;
uniform float uSink;
uniform float uCouple;
uniform float uFlowTicks;
uniform vec2 uFlowSize;
out vec2 vPos;
void main() {
  // The sim's flow grid is node-centred: node (i, j) sits at (i / (w - 1), j / (h - 1)).
  vec2 n = clamp(aPos / uWorld, 0.0, 1.0);
  vec2 flow = texture(uFlow, (n * (uFlowSize - 1.0) + 0.5) / uFlowSize).xy;
  vec2 wobble = vec2(sin(uTime * 0.31 + aSeed.w * 6.2832), cos(uTime * 0.23 + aSeed.z * 6.2832)) * 1.6;
  vec2 velocity = flow * uFlowTicks * uCouple + vec2(0.0, uSink * (0.55 + 0.9 * aSeed.x)) + wobble;
  vec2 p = aPos + velocity * uDt;
  float margin = 6.0;
  if (p.y > uWorld.y + margin) { p.y = -margin; p.x = aSeed.y * uWorld.x; }
  if (p.y < -margin * 2.0) p.y = uWorld.y + margin;
  p.x = mod(p.x + margin, uWorld.x + margin * 2.0) - margin;
  vPos = p;
  gl_Position = vec4(0.0);
}`;

const SNOW_UPDATE_FS = `#version 300 es
precision mediump float;
out vec4 outColor;
void main() { outColor = vec4(0.0); }`;

const SNOW_DRAW_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 aSeed;
uniform vec2 uWorld;
uniform float uDpr;
uniform float uSize;
uniform float uAlpha;
uniform float uTime;
uniform float uCalmWidth;
uniform float uCalmFeather;
uniform float uCalmDensity;
uniform float uVignette;
uniform float uVignetteStart;
out float vAlpha;
${GLSL_WORLD_TO_CLIP}
void main() {
  vec4 clip = worldToClip(aPos);
  float nx = aPos.x / uWorld.x;
  float calm = 1.0 - smoothstep(uCalmWidth - uCalmFeather, uCalmWidth + uCalmFeather, nx);
  float keep = 1.0 + uCalmDensity * calm;
  float visible = clamp((keep - aSeed.y) / 0.06, 0.0, 1.0);
  float twinkle = 0.75 + 0.25 * sin(uTime * (0.4 + aSeed.z) + aSeed.w * 6.2832);
  float vignette = 1.0;
  if (uVignette > 0.0) {
    vec2 c = clip.xy * vec2(uWorld.x / uWorld.y, 1.0);
    float r = length(c) / length(vec2(uWorld.x / uWorld.y, 1.0));
    vignette = 1.0 - uVignette * smoothstep(uVignetteStart, 1.0, r);
  }
  vAlpha = uAlpha * visible * twinkle * vignette * (0.6 + 0.4 * aSeed.x);
  gl_PointSize = max(1.0, uSize * uDpr * (0.7 + 0.6 * aSeed.z));
  gl_Position = clip;
}`;

const SNOW_DRAW_FS = `#version 300 es
precision mediump float;
uniform vec3 uColor;
in float vAlpha;
out vec4 outColor;
void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float a = vAlpha * clamp(1.0 - dot(d, d), 0.0, 1.0);
  outColor = vec4(uColor * a, 0.0);
}`;

type SnowDepth = { countPerMegapixel: number; size: number; alpha: number; sink: number; flowCoupling: number };

class SnowSet {
  count = 0;
  private positions: [WebGLBuffer, WebGLBuffer] | null = null;
  private seeds: WebGLBuffer | null = null;
  private vaos: [WebGLVertexArrayObject, WebGLVertexArrayObject] | null = null;
  private current = 0;
  private tf: WebGLTransformFeedback | null = null;

  constructor(readonly depth: SnowDepth, private readonly salt: number) {}

  rebuild(gl: GL, worldWidth: number, worldHeight: number): void {
    this.dispose(gl);
    const megapixels = (worldWidth * worldHeight) / 1e6;
    const count = Math.max(16, Math.round(this.depth.countPerMegapixel * megapixels));
    let state = (0x51ed270b ^ this.salt) >>> 0;
    const random = (): number => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pos = new Float32Array(count * 2);
    const seed = new Float32Array(count * 4);
    for (let i = 0; i < count; i += 1) {
      pos[i * 2] = random() * worldWidth;
      pos[i * 2 + 1] = random() * worldHeight;
      seed[i * 4] = random();
      seed[i * 4 + 1] = random();
      seed[i * 4 + 2] = random();
      seed[i * 4 + 3] = random();
    }
    const a = createBuffer(gl, gl.ARRAY_BUFFER, pos, gl.DYNAMIC_COPY);
    const b = createBuffer(gl, gl.ARRAY_BUFFER, pos, gl.DYNAMIC_COPY);
    const seeds = createBuffer(gl, gl.ARRAY_BUFFER, seed, gl.STATIC_DRAW);
    const seedAttr = { buffer: seeds, attributes: [{ location: 1, size: 4 }] };
    this.positions = [a, b];
    this.seeds = seeds;
    this.vaos = [
      createVertexArray(gl, [{ buffer: a, attributes: [{ location: 0, size: 2 }] }, seedAttr]),
      createVertexArray(gl, [{ buffer: b, attributes: [{ location: 0, size: 2 }] }, seedAttr])
    ];
    this.tf = gl.createTransformFeedback();
    this.current = 0;
    this.count = count;
  }

  advance(gl: GL): void {
    if (!this.vaos || !this.positions || !this.tf) return;
    const next = 1 - this.current;
    gl.bindVertexArray(this.vaos[this.current]);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, this.tf);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, this.positions[next]);
    gl.enable(gl.RASTERIZER_DISCARD);
    gl.beginTransformFeedback(gl.POINTS);
    gl.drawArrays(gl.POINTS, 0, this.count);
    gl.endTransformFeedback();
    gl.disable(gl.RASTERIZER_DISCARD);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
    gl.bindVertexArray(null);
    this.current = next;
  }

  draw(gl: GL): void {
    if (!this.vaos) return;
    gl.bindVertexArray(this.vaos[this.current]);
    gl.drawArrays(gl.POINTS, 0, this.count);
    gl.bindVertexArray(null);
  }

  dispose(gl: GL): void {
    if (this.positions) for (const buffer of this.positions) gl.deleteBuffer(buffer);
    if (this.seeds) gl.deleteBuffer(this.seeds);
    if (this.vaos) for (const vao of this.vaos) gl.deleteVertexArray(vao);
    if (this.tf) gl.deleteTransformFeedback(this.tf);
    this.positions = null;
    this.seeds = null;
    this.vaos = null;
    this.tf = null;
    this.count = 0;
  }

  /** Forget GPU handles after a context loss without touching the dead context. */
  forget(): void {
    this.positions = null;
    this.seeds = null;
    this.vaos = null;
    this.tf = null;
    this.count = 0;
  }
}

export class BackgroundLayer implements RenderLayer {
  readonly name = "background";
  readonly passes = ["background", "snowFar", "snowNear"] as const;
  private ctx!: RenderContext;
  private gradient: Program | null = null;
  private snowUpdate: Program | null = null;
  private snowDraw: Program | null = null;
  private flowTexture: WebGLTexture | null = null;
  private flowScratch = new Float32Array(0);
  private flowSize = { width: 0, height: 0 };
  private uploadedFlowVersion = -1;
  private framesSinceFlowUpload = 0;
  private readonly far = new SnowSet(MARINE_SNOW.far, 0x0f);
  private readonly near = new SnowSet(MARINE_SNOW.near, 0xa7);
  private worldKey = "";
  /** Sky transmission of the solid terrain (terrainMaps material map), for water shade and shafts. */
  private skyTexture: WebGLTexture | null = null;
  private readonly skyFor = { variant: "", width: 0, height: 0 };
  private readonly skyGrid = { cols: 0, rows: 0, cell: 1 };
  private dpr = 1;
  private readonly light: EnvLight = { surfaceLight: 1, dayFactor: 1, lightAttenuation: 4.5 };

  init(ctx: RenderContext): void {
    this.ctx = ctx;
    const gl = ctx.gl;
    // A restored context invalidated everything; drop stale handles.
    this.far.forget();
    this.near.forget();
    this.worldKey = "";
    this.skyTexture = null;
    this.skyFor.width = 0;
    this.skyGrid.cols = 0;
    this.uploadedFlowVersion = -1;
    this.flowSize = { width: 0, height: 0 };
    this.gradient = createProgram(gl, "background.gradient", FULLSCREEN_VS, BACKGROUND_FS);
    this.snowUpdate = createProgram(gl, "background.snowUpdate", SNOW_UPDATE_VS, SNOW_UPDATE_FS, ["vPos"]);
    this.snowDraw = createProgram(gl, "background.snowDraw", SNOW_DRAW_VS, SNOW_DRAW_FS);
    this.flowTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.flowTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, 1, 1, 0, gl.RG, gl.FLOAT, new Float32Array(2));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  resize(_width: number, _height: number, dpr: number): void {
    this.dpr = dpr;
  }

  update(frame: FrameInputs): void {
    const gl = this.ctx.gl;
    const key = `${frame.worldWidth}x${frame.worldHeight}`;
    if (key !== this.worldKey) {
      this.worldKey = key;
      this.far.rebuild(gl, frame.worldWidth, frame.worldHeight);
      this.near.rebuild(gl, frame.worldWidth, frame.worldHeight);
    }
    this.uploadSky(frame);
    this.uploadFlow(frame);
    const program = this.snowUpdate;
    if (!program) return;
    gl.useProgram(program.handle);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.flowTexture);
    gl.uniform1i(program.u("uFlow"), 0);
    gl.uniform2f(program.u("uWorld"), frame.worldWidth, frame.worldHeight);
    gl.uniform1f(program.u("uDt"), Math.min(0.1, frame.dtSeconds));
    gl.uniform1f(program.u("uTime"), frame.timeSeconds);
    gl.uniform1f(program.u("uFlowTicks"), MARINE_SNOW.flowTicksPerSecond);
    gl.uniform2f(program.u("uFlowSize"), Math.max(2, this.flowSize.width), Math.max(2, this.flowSize.height));
    for (const set of [this.far, this.near]) {
      gl.uniform1f(program.u("uSink"), set.depth.sink);
      gl.uniform1f(program.u("uCouple"), set.depth.flowCoupling);
      set.advance(gl);
    }
  }

  draw(pass: Pass): void {
    const gl = this.ctx.gl;
    const frame = pass.frame;
    if (pass.id === "background") {
      const program = this.gradient;
      if (!program) return;
      gl.useProgram(program.handle);
      gl.uniform3fv(program.u("uTop"), WATER.top);
      gl.uniform3fv(program.u("uMid"), WATER.mid);
      gl.uniform3fv(program.u("uBottom"), WATER.bottom);
      gl.uniform1f(program.u("uMidStop"), WATER.midStop);
      gl.uniform1f(program.u("uTime"), frame.timeSeconds);
      gl.uniform1f(program.u("uAspect"), frame.worldWidth / Math.max(1, frame.worldHeight));
      const light = readEnvLight(frame, this.light);
      gl.uniform1f(program.u("uLight"), Math.max(0, light.surfaceLight * light.dayFactor));
      gl.uniform1f(program.u("uLightK"), light.lightAttenuation * GOD_RAYS.depthSoftening);
      const ray = WATER_LIGHT.shaftAlpha;
      gl.uniform3f(program.u("uRayColor"), GOD_RAYS.rgb[0] * ray, GOD_RAYS.rgb[1] * ray, GOD_RAYS.rgb[2] * ray);
      const scatter = WATER_LIGHT.scatterAlpha;
      gl.uniform3f(program.u("uScatter"), WATER_LIGHT.scatterRgb[0] * scatter, WATER_LIGHT.scatterRgb[1] * scatter, WATER_LIGHT.scatterRgb[2] * scatter);
      gl.uniform4f(program.u("uShaft"), WATER_LIGHT.shaftSlant, WATER_LIGHT.shaftBands, WATER_LIGHT.shaftDrift, WATER_LIGHT.shaftFarSide);
      gl.uniform2f(program.u("uVolume"), WATER_LIGHT.turbidity, WATER_LIGHT.shade);
      gl.uniform2f(program.u("uWorld"), frame.worldWidth, frame.worldHeight);
      gl.uniform3f(program.u("uSkyGrid"), this.skyTexture ? this.skyGrid.cols : 0, this.skyGrid.rows, this.skyGrid.cell);
      bindTexture(gl, 0, this.skyTexture, program.u("uSky"));
      this.ctx.fullscreen.draw();
      bindTexture(gl, 0, null, null);
      return;
    }
    const set = pass.id === "snowFar" ? this.far : this.near;
    const program = this.snowDraw;
    if (!program) return;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(program.handle);
    gl.uniform2f(program.u("uWorld"), frame.worldWidth, frame.worldHeight);
    gl.uniform1f(program.u("uDpr"), (this.ctx.deviceWidth / Math.max(1, frame.worldWidth)) || this.dpr);
    gl.uniform1f(program.u("uSize"), set.depth.size);
    gl.uniform1f(program.u("uAlpha"), set.depth.alpha);
    gl.uniform1f(program.u("uTime"), frame.timeSeconds);
    gl.uniform1f(program.u("uCalmWidth"), CALM_ZONE.widthFrac);
    gl.uniform1f(program.u("uCalmFeather"), CALM_ZONE.featherFrac);
    gl.uniform1f(program.u("uCalmDensity"), CALM_ZONE.particleDensity);
    // Near snow is drawn after the composite, so it applies the vignette itself.
    gl.uniform1f(program.u("uVignette"), pass.id === "snowNear" ? POST.vignetteStrength : 0);
    gl.uniform1f(program.u("uVignetteStart"), POST.vignetteStart);
    gl.uniform3fv(program.u("uColor"), MARINE_SNOW.rgb);
    set.draw(gl);
  }

  dispose(): void {
    const gl = this.ctx?.gl;
    if (!gl) return;
    this.far.dispose(gl);
    this.near.dispose(gl);
    deleteProgram(gl, this.gradient);
    deleteProgram(gl, this.snowUpdate);
    deleteProgram(gl, this.snowDraw);
    if (this.flowTexture) gl.deleteTexture(this.flowTexture);
    if (this.skyTexture) gl.deleteTexture(this.skyTexture);
    this.skyTexture = null;
    this.gradient = this.snowUpdate = this.snowDraw = null;
    this.flowTexture = null;
  }

  /** Terrain sky map (once per world size and variant); worlds without solid terrain have none. */
  private uploadSky(frame: FrameInputs): void {
    const built = this.skyFor;
    if (built.variant === frame.variant && built.width === frame.worldWidth && built.height === frame.worldHeight) return;
    built.variant = frame.variant;
    built.width = frame.worldWidth;
    built.height = frame.worldHeight;
    const gl = this.ctx.gl;
    const maps = terrainMapsFor(frame.variant, frame.worldWidth, frame.worldHeight);
    if (!maps) {
      if (this.skyTexture) gl.deleteTexture(this.skyTexture);
      this.skyTexture = null;
      this.skyGrid.cols = 0;
      return;
    }
    if (!this.skyTexture) this.skyTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.skyTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, maps.cols, maps.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, maps.material);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.skyGrid.cols = maps.cols;
    this.skyGrid.rows = maps.rows;
    this.skyGrid.cell = maps.cell;
  }

  private uploadFlow(frame: FrameInputs): void {
    this.framesSinceFlowUpload += 1;
    if (frame.flowWidth <= 0 || frame.flowVersion === this.uploadedFlowVersion) return;
    const sizeChanged = frame.flowWidth !== this.flowSize.width || frame.flowHeight !== this.flowSize.height;
    if (!sizeChanged && this.framesSinceFlowUpload < MARINE_SNOW.flowUploadEveryFrames) return;
    const gl = this.ctx.gl;
    const n = frame.flowWidth * frame.flowHeight;
    if (this.flowScratch.length !== n * 2) this.flowScratch = new Float32Array(n * 2);
    const data = this.flowScratch;
    for (let i = 0; i < n; i += 1) {
      data[i * 2] = frame.flowVx[i];
      data[i * 2 + 1] = frame.flowVy[i];
    }
    gl.bindTexture(gl.TEXTURE_2D, this.flowTexture);
    if (sizeChanged) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, frame.flowWidth, frame.flowHeight, 0, gl.RG, gl.FLOAT, data);
      this.flowSize = { width: frame.flowWidth, height: frame.flowHeight };
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, frame.flowWidth, frame.flowHeight, gl.RG, gl.FLOAT, data);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.uploadedFlowVersion = frame.flowVersion;
    this.framesSinceFlowUpload = 0;
  }
}
