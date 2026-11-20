// Chemistry and plumes (WP-52). Pass "chemistry" (scene target, after the far
// silhouettes, before far snow and structures).
//
// The water column's chemistry (docs/UPSCALE_PLAN.md 4.1, "a Winogradsky column
// inside a black smoker") drawn as faint tinted volumes:
//   R reductant   sulfur-amber haze rising in plumes
//   O oxidant     cool blue wash from above (grows with O, i.e. over deep time)
//   C organics    green murk where life is dense
//   T heat        ember tint near the mouths
// Two sources feed it:
//   1. The sim's own fields (120 x 70 bytes, ~30 Hz) uploaded as one RGBA8
//      texture (envSource.ts adapter: worker codec or the live in-process object).
//   2. A low-res GPU dye (ping-pong, R = reductant, G = heat) injected at the vent
//      mouths in proportion to activity and the local R/T, advected by the sim's
//      flow-field texture at the fields' own transport speed plus a little curl
//      turbulence and buoyancy, decaying slowly, and pulled gently toward the
//      coarse sim field. The dye is what makes plumes curl at a finer scale than
//      the 120 x 70 sim grid; the pull keeps it honest to the chemistry.
// The same dye carries two more channels for the vents themselves (B, A): black smoke
// from the smokers, drawn as dark billows that hide what is behind them and are lit
// orange only near a mouth (the baked smoker light of terrainMaps.ts), and a pale
// shimmering haze over the alkaline towers.
// Tints are additive and toned down: the water must stay dark navy.
import type { FrameInputs } from "../frameInputs";
import type { Pass, RenderContext, RenderLayer } from "../frameGraph";
import {
  FULLSCREEN_VS,
  GLSL_NOISE,
  PingPong,
  bindTarget,
  bindTexture,
  createRenderTarget,
  createProgram,
  deleteProgram,
  deleteRenderTarget,
  rgba8,
  type Program
} from "../gl";
import { geometryVentChemistry } from "../../world/worldGeometry";
import { terrainMapsFor } from "../terrainMaps";
import { ALKALINE, CALM_ZONE, CHEMISTRY, PLUME_DYE, SMOKE } from "../tokens";
import { EnvFieldSource } from "./envSource";

const MAX_VENTS = 16;

const DYE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uPrev;
uniform sampler2D uFlow;
uniform sampler2D uEnv;
uniform vec2 uWorld;
uniform vec2 uFlowSize;
uniform vec2 uEnvSize;
uniform float uHasEnv;
uniform float uDt;
uniform float uFlowScale;
uniform vec4 uDecay;
uniform float uPull;
uniform float uAmbientT;
uniform float uTurb;
uniform float uTurbScale;
uniform float uBuoy;
uniform float uTime;
uniform float uInjectRadius;
uniform vec4 uVents[${MAX_VENTS}];
uniform vec2 uVentExtra[${MAX_VENTS}]; // smoke, cool haze (per second)
uniform int uVentCount;
uniform float uBias;
out vec4 outColor;
${GLSL_NOISE}
// Divergence-free turbulence from a scalar potential.
vec2 curl(vec2 p) {
  float e = 0.35;
  vec2 q = p + vec2(uTime * 0.05, -uTime * 0.11);
  float n1 = valueNoise(q + vec2(0.0, e));
  float n2 = valueNoise(q - vec2(0.0, e));
  float n3 = valueNoise(q + vec2(e, 0.0));
  float n4 = valueNoise(q - vec2(e, 0.0));
  return vec2(n1 - n2, n3 - n4) / (2.0 * e);
}
void main() {
  // Dye rows follow the world: row 0 = top (y down), like the flow and env grids.
  vec2 world = vUv * uWorld;
  vec2 flowUv = (vUv * (uFlowSize - 1.0) + 0.5) / uFlowSize;
  vec2 flow = texture(uFlow, flowUv).xy * uFlowScale;
  vec4 here = texture(uPrev, vUv);
  vec2 vel = flow + curl(world / uTurbScale) * uTurb + vec2(0.0, -uBuoy * (here.g + here.b * 0.4));
  vec2 back = (world - vel * uDt) / uWorld;
  vec4 d = texture(uPrev, back);
  // Past the sides or the top is open ocean: nothing flows back in.
  if (back.x < 0.0 || back.x > 1.0 || back.y < 0.0) d = vec4(0.0);
  d *= exp(-uDecay * uDt);
  if (uHasEnv > 0.5) {
    vec4 env = texture(uEnv, (vUv * (uEnvSize - 1.0) + 0.5) / uEnvSize);
    float envR = env.g * ${CHEMISTRY.byteScales.R.toFixed(3)};
    float envT = max(0.0, env.r * ${CHEMISTRY.byteScales.T.toFixed(3)} - uAmbientT);
    d.r += max(0.0, envR - d.r) * uPull * uDt;
    d.g += max(0.0, envT - d.g) * uPull * uDt;
  }
  for (int i = 0; i < ${MAX_VENTS}; i++) {
    if (i >= uVentCount) break;
    vec4 v = uVents[i];
    vec2 o = (world - v.xy) / uInjectRadius;
    o.y *= 0.8;
    float g = exp(-dot(o, o));
    d.r += g * v.z * uDt;
    d.g += g * v.w * uDt;
    // Smoke and haze leave the mouth as a wider puff than the solute.
    d.ba += exp(-dot(o, o) * 0.5) * uVentExtra[i] * uDt;
  }
  outColor = max(min(d, vec4(1.6)) - uBias, vec4(0.0));
}`;

const HAZE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uEnv;
uniform sampler2D uDye;
uniform vec2 uWorld;
uniform vec2 uEnvSize;
uniform float uHasEnv;
uniform float uTime;
uniform float uAmbientT;
uniform vec3 uRColor;
uniform vec3 uOColor;
uniform vec3 uCColor;
uniform vec3 uTColor;
uniform vec4 uAlpha; // R, O, C, T
uniform float uCalmWidth;
uniform float uCalmFeather;
uniform float uCalmScale;
uniform vec3 uSmokeCool;
uniform vec3 uSmokeLit;
uniform vec4 uSmoke;  // density, absorb, billows per world width, roll speed
uniform vec3 uCoolHaze; // colour x alpha
uniform sampler2D uLightMap;
uniform vec3 uLightGrid; // cols, rows, cell (world px); cols = 0 without solid terrain
uniform vec2 uSmokeLight; // gain of the baked smoker light, share lit by the smoke's own heat
out vec4 outColor;
${GLSL_NOISE}
float soft(float x, float k) { return 1.0 - exp(-max(x, 0.0) * k); }
void main() {
  // Scene rows: row 0 = bottom of the screen.
  vec2 n = vec2(vUv.x, 1.0 - vUv.y);
  vec2 world = n * uWorld;
  vec4 dye4 = texture(uDye, n);
  vec2 dye = dye4.rg;
  vec4 env = vec4(0.0);
  if (uHasEnv > 0.5) env = texture(uEnv, (n * (uEnvSize - 1.0) + 0.5) / uEnvSize);
  float R = env.g * ${CHEMISTRY.byteScales.R.toFixed(3)};
  float O = env.b * ${CHEMISTRY.byteScales.O.toFixed(3)};
  float C = env.a * ${CHEMISTRY.byteScales.C.toFixed(3)};
  float T = max(0.0, env.r * ${CHEMISTRY.byteScales.T.toFixed(3)} - uAmbientT);
  // Slow volumetric breakup so the tints read as water, not as a gradient.
  vec2 q = world / (uWorld.x / 9.0);
  float vol = 0.7 + 0.6 * valueNoise(q + vec2(uTime * 0.013, -uTime * 0.021));
  float amber = soft(dye.r * 0.75 + R * 0.25, 2.2);
  float heat = soft(dye.g * 0.7 + T * 0.3, 3.0);
  // O: normalised to its byte scale (0.6); Archean levels (~0.05) give a faint wash.
  float ox = soft(O / 0.6, 4.0);
  float murk = soft(C / 0.5, 3.0) * vol;
  vec3 c = uRColor * amber * uAlpha.x * vol
         + uOColor * ox * uAlpha.y
         + uCColor * murk * uAlpha.z
         + uTColor * heat * uAlpha.w;
  // Alkaline vents and cold seeps: a pale haze that shimmers as the fluids mix.
  float shimmer = valueNoise(world / (uWorld.x / 60.0) + vec2(uTime * 0.21, -uTime * 0.9));
  c += uCoolHaze * soft(dye4.a, 2.2) * (0.55 + 0.9 * shimmer);
  // Black smoke: dense billows that hide what is behind them, orange where the mouth still lights them.
  float absorb = 0.0;
  if (dye4.b > 0.003) {
    vec2 sq = world / (uWorld.x / uSmoke.z);
    float billow = fbm(sq + vec2(dye.r * 0.7, uTime * uSmoke.w + dye.g * 0.9));
    float dens = soft(dye4.b * (0.2 + 1.7 * billow), uSmoke.x);
    // Lit by the smoker mouths (baked light map): orange near a mouth, sooty and dark above it.
    float lit = soft(dye.g, 2.4) * uSmokeLight.y;
    if (uLightGrid.x > 0.5) {
      vec2 lv = texture(uLightMap, (world / uLightGrid.z + 0.5) / uLightGrid.xy).rg * 2.0 - 1.0;
      lit = clamp(lit + smoothstep(0.45, 0.95, length(lv)) * uSmokeLight.x, 0.0, 1.0);
    } else {
      lit = soft(dye.g, 2.4) * 0.6;
    }
    vec3 smoke = mix(uSmokeCool, uSmokeLit, lit) * (0.3 + 1.6 * billow * billow + 0.4 * billow);
    absorb = dens * uSmoke.y;
    c = c * (1.0 - absorb) + smoke * dens;
  }
  float calm = 1.0 - smoothstep(uCalmWidth - uCalmFeather, uCalmWidth + uCalmFeather, n.x);
  c *= mix(1.0, uCalmScale, calm);
  outColor = vec4(c, absorb);
}`;

export class ChemistryLayer implements RenderLayer {
  readonly name = "chemistry";
  readonly passes = ["chemistry"] as const;
  private ctx!: RenderContext;
  private dyeProgram: Program | null = null;
  private hazeProgram: Program | null = null;
  private envTexture: WebGLTexture | null = null;
  private flowTexture: WebGLTexture | null = null;
  private dye: PingPong | null = null;
  private dyeFloat = false;
  private readonly env = new EnvFieldSource();
  private envSize = { width: 0, height: 0 };
  private envUploaded = -1;
  private flowSize = { width: 0, height: 0 };
  private flowScratch = new Float32Array(0);
  private uploadedFlowVersion = -1;
  private framesSinceFlow = 0;
  private dyeKey = "";
  private readonly vents = new Float32Array(MAX_VENTS * 4);
  private readonly ventExtra = new Float32Array(MAX_VENTS * 2);
  /** Baked smoker light (terrainMaps light map): lights the smoke. Null without solid terrain. */
  private lightTexture: WebGLTexture | null = null;
  private readonly lightFor = { variant: "", width: 0, height: 0 };
  private readonly lightGrid = { cols: 0, rows: 0, cell: 1 };
  private ventCount = 0;
  private lastTicks = Number.NaN;
  private ticksPerSecond: number = PLUME_DYE.defaultTicksPerSecond;
  private dt = 1 / 60;

  init(ctx: RenderContext): void {
    this.ctx = ctx;
    const gl = ctx.gl;
    this.dye = null;
    this.dyeKey = "";
    this.lightTexture = null;
    this.lightFor.width = 0;
    this.envUploaded = -1;
    this.envSize = { width: 0, height: 0 };
    this.flowSize = { width: 0, height: 0 };
    this.uploadedFlowVersion = -1;
    this.dyeProgram = createProgram(gl, "chemistry.dye", FULLSCREEN_VS, DYE_FS);
    this.hazeProgram = createProgram(gl, "chemistry.haze", FULLSCREEN_VS, HAZE_FS);
    this.envTexture = makeDataTexture(gl);
    gl.bindTexture(gl.TEXTURE_2D, this.envTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.flowTexture = makeDataTexture(gl);
    gl.bindTexture(gl.TEXTURE_2D, this.flowTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, 1, 1, 0, gl.RG, gl.FLOAT, new Float32Array(2));
    gl.bindTexture(gl.TEXTURE_2D, null);
    // Force a re-upload of the env grid after a context restore.
    this.env.version += 1;
  }

  resize(): void {}

  update(frame: FrameInputs): void {
    const gl = this.ctx.gl;
    this.dt = Math.min(0.1, Math.max(0, frame.dtSeconds));
    this.measureTickRate(frame);
    this.env.update(frame);
    this.uploadEnv();
    this.uploadFlow(frame);
    this.ensureDye(frame);
    this.updateVents(frame);
    this.stepDye(frame);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  draw(pass: Pass): void {
    const program = this.hazeProgram;
    if (!program || !this.dye) return;
    const gl = this.ctx.gl;
    const frame = pass.frame;
    gl.enable(gl.BLEND);
    // Premultiplied: tints add, smoke also hides what is behind it.
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(program.handle);
    bindTexture(gl, 0, this.envTexture, program.u("uEnv"));
    bindTexture(gl, 1, this.dye.read.texture, program.u("uDye"));
    gl.uniform2f(program.u("uWorld"), frame.worldWidth, frame.worldHeight);
    gl.uniform2f(program.u("uEnvSize"), Math.max(2, this.envSize.width), Math.max(2, this.envSize.height));
    gl.uniform1f(program.u("uHasEnv"), this.env.available ? 1 : 0);
    gl.uniform1f(program.u("uTime"), frame.timeSeconds);
    gl.uniform1f(program.u("uAmbientT"), CHEMISTRY.ambientT);
    gl.uniform3fv(program.u("uRColor"), CHEMISTRY.reductantRgb);
    gl.uniform3fv(program.u("uOColor"), CHEMISTRY.oxidantRgb);
    gl.uniform3fv(program.u("uCColor"), CHEMISTRY.carbonRgb);
    gl.uniform3fv(program.u("uTColor"), CHEMISTRY.heatRgb);
    gl.uniform4f(program.u("uAlpha"), CHEMISTRY.reductantAlpha, CHEMISTRY.oxidantAlpha, CHEMISTRY.carbonAlpha, CHEMISTRY.heatAlpha);
    gl.uniform1f(program.u("uCalmWidth"), CALM_ZONE.widthFrac);
    gl.uniform1f(program.u("uCalmFeather"), CALM_ZONE.featherFrac);
    gl.uniform1f(program.u("uCalmScale"), CHEMISTRY.calmScale);
    gl.uniform3fv(program.u("uSmokeCool"), SMOKE.coolRgb);
    gl.uniform3fv(program.u("uSmokeLit"), SMOKE.litRgb);
    gl.uniform4f(program.u("uSmoke"), SMOKE.density, SMOKE.absorb, SMOKE.billowScale, SMOKE.billowRise);
    gl.uniform3f(program.u("uCoolHaze"), ALKALINE.hazeRgb[0] * ALKALINE.hazeAlpha, ALKALINE.hazeRgb[1] * ALKALINE.hazeAlpha, ALKALINE.hazeRgb[2] * ALKALINE.hazeAlpha);
    this.uploadLightMap(frame);
    bindTexture(gl, 2, this.lightTexture, program.u("uLightMap"));
    gl.uniform3f(program.u("uLightGrid"), this.lightTexture ? this.lightGrid.cols : 0, this.lightGrid.rows, this.lightGrid.cell);
    gl.uniform2f(program.u("uSmokeLight"), SMOKE.litGain, SMOKE.heatLit);
    this.ctx.fullscreen.draw();
    bindTexture(gl, 2, null, null);
    bindTexture(gl, 1, null, null);
    bindTexture(gl, 0, null, null);
  }

  dispose(): void {
    const gl = this.ctx?.gl;
    if (!gl) return;
    deleteProgram(gl, this.dyeProgram);
    deleteProgram(gl, this.hazeProgram);
    if (this.envTexture) gl.deleteTexture(this.envTexture);
    if (this.flowTexture) gl.deleteTexture(this.flowTexture);
    if (this.lightTexture) gl.deleteTexture(this.lightTexture);
    this.lightTexture = null;
    if (this.dye) {
      deleteRenderTarget(gl, this.dye.read);
      deleteRenderTarget(gl, this.dye.write);
    }
    this.dyeProgram = this.hazeProgram = null;
    this.envTexture = this.flowTexture = null;
    this.dye = null;
  }

  // ---------------------------------------------------------------- inputs

  /** Sim ticks per second actually advancing (speed multiplier, pauses), smoothed. */
  private measureTickRate(frame: FrameInputs): void {
    const ticks = frame.simTicks;
    if (Number.isFinite(this.lastTicks) && this.dt > 0) {
      const delta = ticks - this.lastTicks;
      if (delta >= 0 && delta < 600) {
        const rate = delta / this.dt;
        const blend = 1 - Math.exp(-this.dt / 0.8);
        this.ticksPerSecond += (rate - this.ticksPerSecond) * blend;
      }
    }
    this.lastTicks = ticks;
  }

  private uploadLightMap(frame: FrameInputs): void {
    const built = this.lightFor;
    if (built.variant === frame.variant && built.width === frame.worldWidth && built.height === frame.worldHeight) return;
    built.variant = frame.variant;
    built.width = frame.worldWidth;
    built.height = frame.worldHeight;
    const gl = this.ctx.gl;
    const maps = terrainMapsFor(frame.variant, frame.worldWidth, frame.worldHeight);
    if (!maps) {
      if (this.lightTexture) gl.deleteTexture(this.lightTexture);
      this.lightTexture = null;
      this.lightGrid.cols = 0;
      return;
    }
    if (!this.lightTexture) this.lightTexture = makeDataTexture(gl);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.lightTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, maps.cols, maps.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, maps.light);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.lightGrid.cols = maps.cols;
    this.lightGrid.rows = maps.rows;
    this.lightGrid.cell = maps.cell;
  }

  private uploadEnv(): void {
    const env = this.env;
    if (!env.available || env.version === this.envUploaded || !this.envTexture) return;
    const gl = this.ctx.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.envTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (env.width !== this.envSize.width || env.height !== this.envSize.height) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, env.width, env.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, env.data);
      this.envSize = { width: env.width, height: env.height };
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, env.width, env.height, gl.RGBA, gl.UNSIGNED_BYTE, env.data);
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.envUploaded = env.version;
  }

  private uploadFlow(frame: FrameInputs): void {
    this.framesSinceFlow += 1;
    if (frame.flowWidth <= 0 || frame.flowVersion === this.uploadedFlowVersion || !this.flowTexture) return;
    const sizeChanged = frame.flowWidth !== this.flowSize.width || frame.flowHeight !== this.flowSize.height;
    // The sim refreshes flow every 3 ticks; every other frame is plenty.
    if (!sizeChanged && this.framesSinceFlow < 2) return;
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
    this.framesSinceFlow = 0;
  }

  private ensureDye(frame: FrameInputs): void {
    const width = PLUME_DYE.width;
    const height = Math.max(8, Math.round((width * frame.worldHeight) / Math.max(1, frame.worldWidth)));
    const key = `${width}x${height}`;
    if (key === this.dyeKey && this.dye) return;
    const gl = this.ctx.gl;
    if (this.dye) {
      deleteRenderTarget(gl, this.dye.read);
      deleteRenderTarget(gl, this.dye.write);
    }
    // Half-float when renderable (smooth slow decay); RGBA8 with a fade bias otherwise.
    const format = this.ctx.caps.hdr ? this.ctx.caps.sceneFormat : rgba8(gl);
    this.dyeFloat = this.ctx.caps.hdr;
    const a = createRenderTarget(gl, "chemistry.dyeA", width, height, format);
    const b = createRenderTarget(gl, "chemistry.dyeB", width, height, format);
    for (const target of [a, b]) {
      bindTarget(gl, target);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    this.dye = new PingPong(a, b);
    this.dyeKey = key;
  }

  /** Injection per vent mouth: activity x the sim's local R/T (falls back to activity alone). */
  private updateVents(frame: FrameInputs): void {
    const count = Math.min(MAX_VENTS, frame.ventCount);
    const env = this.env;
    const scale = frame.worldWidth / 1280;
    for (let i = 0; i < count; i += 1) {
      const x = frame.ventX[i];
      // Inject a little above the mouth so the jet carries it, like the sim's emit.
      const y = frame.ventY[i] - 6 * scale;
      const activity = Math.max(0, frame.ventActivity[i]) * (1 + frame.ventPulse[i] * 0.8);
      // Puffs: the mouth breathes, so the plume breaks into wisps.
      const puff = 0.55 + 0.45 * Math.sin(frame.timeSeconds * (0.7 + i * 0.11) + i * 1.9) * Math.sin(frame.timeSeconds * 0.23 + i);
      let r = 1;
      let t = 1;
      if (env.available) {
        r = 0.35 + 0.65 * Math.min(1, env.sample(1, x, y - 10 * scale, frame.worldWidth, frame.worldHeight) * CHEMISTRY.byteScales.R * 2.2);
        t = 0.35 + 0.65 * Math.min(1, Math.max(0, env.sample(0, x, y - 10 * scale, frame.worldWidth, frame.worldHeight) * CHEMISTRY.byteScales.T - CHEMISTRY.ambientT) * 4);
      }
      const o = i * 4;
      this.vents[o] = x;
      this.vents[o + 1] = y;
      this.vents[o + 2] = PLUME_DYE.injectRate * activity * puff * r;
      this.vents[o + 3] = PLUME_DYE.injectRate * activity * (0.6 + 0.4 * puff) * t;
      // Smokers billow black smoke; alkaline vents release a clear fluid that only shimmers.
      const alkaline = geometryVentChemistry(frame.variant, frame.ventSpecIndex[i]).kind === "alkaline";
      this.ventExtra[i * 2] = alkaline ? 0 : SMOKE.inject * activity * (0.45 + 0.55 * puff);
      this.ventExtra[i * 2 + 1] = alkaline ? ALKALINE.hazeInject * activity : 0;
    }
    this.ventCount = count;
  }

  private stepDye(frame: FrameInputs): void {
    const program = this.dyeProgram;
    const dye = this.dye;
    if (!program || !dye || this.dt <= 0) return;
    const gl = this.ctx.gl;
    const scale = frame.worldWidth / 1280;
    bindTarget(gl, dye.write);
    gl.disable(gl.BLEND);
    gl.useProgram(program.handle);
    bindTexture(gl, 0, dye.read.texture, program.u("uPrev"));
    bindTexture(gl, 1, this.flowTexture, program.u("uFlow"));
    bindTexture(gl, 2, this.envTexture, program.u("uEnv"));
    gl.uniform2f(program.u("uWorld"), frame.worldWidth, frame.worldHeight);
    gl.uniform2f(program.u("uFlowSize"), Math.max(2, this.flowSize.width), Math.max(2, this.flowSize.height));
    gl.uniform2f(program.u("uEnvSize"), Math.max(2, this.envSize.width), Math.max(2, this.envSize.height));
    gl.uniform1f(program.u("uHasEnv"), this.env.available ? 1 : 0);
    gl.uniform1f(program.u("uDt"), this.dt);
    // Flow is world px per tick per unit at the fields' advection scale.
    gl.uniform1f(program.u("uFlowScale"), this.flowSize.width > 0 ? PLUME_DYE.advectionScale * Math.max(0, this.ticksPerSecond) : 0);
    gl.uniform4f(program.u("uDecay"), Math.LN2 / PLUME_DYE.reductantHalfLife, Math.LN2 / PLUME_DYE.heatHalfLife, Math.LN2 / SMOKE.halfLife, Math.LN2 / ALKALINE.hazeHalfLife);
    gl.uniform1f(program.u("uPull"), PLUME_DYE.envPull);
    gl.uniform1f(program.u("uAmbientT"), CHEMISTRY.ambientT);
    // Turbulence scales with how fast the sim runs (a paused tank holds still).
    const running = Math.min(1.5, this.ticksPerSecond / 60);
    gl.uniform1f(program.u("uTurb"), PLUME_DYE.turbulence * scale * running);
    gl.uniform1f(program.u("uTurbScale"), PLUME_DYE.turbulenceScale * scale);
    gl.uniform1f(program.u("uBuoy"), PLUME_DYE.buoyancy * scale * running);
    gl.uniform1f(program.u("uTime"), frame.timeSeconds);
    gl.uniform1f(program.u("uInjectRadius"), PLUME_DYE.injectRadiusFrac * frame.worldWidth);
    gl.uniform4fv(program.u("uVents"), this.vents);
    gl.uniform2fv(program.u("uVentExtra"), this.ventExtra);
    gl.uniform1i(program.u("uVentCount"), this.ventCount);
    gl.uniform1f(program.u("uBias"), this.dyeFloat ? 0 : 0.6 / 255);
    this.ctx.fullscreen.draw();
    for (let unit = 2; unit >= 0; unit -= 1) bindTexture(gl, unit, null, null);
    dye.swap();
  }
}

function makeDataTexture(gl: WebGL2RenderingContext): WebGLTexture | null {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return texture;
}
