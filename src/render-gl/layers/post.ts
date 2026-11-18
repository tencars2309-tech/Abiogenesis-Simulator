// Post (WP-20 first pass; WP-55 owns the polish).
//  - "trailFade": last frame's entity buffer x retain (0.68^(dt*60)) into this frame's.
//  - "bloom": bright-pass of scene-over-trail at quarter res, separable blur, an
//    eighth-res level for the wide falloff.
//  - "composite": scene over trail + bloom (calm zone -20%), tonemap shoulder,
//    grade, vignette, dither, to the screen.
import type { FrameInputs } from "../frameInputs";
import type { Pass, RenderContext, RenderLayer } from "../frameGraph";
import { FULLSCREEN_VS, bindTarget, bindTexture, createProgram, deleteProgram, type Program, type RenderTarget } from "../gl";
import { CALM_ZONE, GLOW, POST, TRAILS, trailRetain } from "../tokens";

const FADE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uPrev;
uniform float uRetain;
uniform float uBias;
out vec4 outColor;
void main() {
  outColor = max(texture(uPrev, vUv) * uRetain - uBias, vec4(0.0));
}`;

// 4 bilinear taps = a 4x4 box: full res -> quarter res. Optionally composites
// scene + trail and applies the soft-knee bright-pass.
const DOWN_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSource;
uniform sampler2D uTrail;
uniform vec2 uTexel;       // source texel size
uniform float uComposite;  // 1 = scene over trail + bright-pass
uniform float uThreshold;
uniform float uKnee;
out vec4 outColor;
vec3 fetch(vec2 uv) {
  vec3 c = texture(uSource, uv).rgb;
  if (uComposite > 0.5) {
    vec4 t = texture(uTrail, uv);
    c = c * (1.0 - t.a) + t.rgb;
  }
  return c;
}
void main() {
  vec2 o = uTexel;
  vec3 c = 0.25 * (fetch(vUv + vec2(-o.x, -o.y)) + fetch(vUv + vec2(o.x, -o.y)) + fetch(vUv + vec2(-o.x, o.y)) + fetch(vUv + vec2(o.x, o.y)));
  if (uComposite > 0.5) {
    float l = max(c.r, max(c.g, c.b));
    float soft = clamp(l - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    soft = soft * soft / (4.0 * uKnee + 1e-5);
    float contribution = max(soft, l - uThreshold) / max(l, 1e-5);
    c *= contribution;
  }
  outColor = vec4(c, 1.0);
}`;

// 9-tap Gaussian with linear sampling (5 fetches).
const BLUR_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSource;
uniform vec2 uStep;
out vec4 outColor;
void main() {
  vec3 c = texture(uSource, vUv).rgb * 0.2270270270;
  c += texture(uSource, vUv + uStep * 1.3846153846).rgb * 0.3162162162;
  c += texture(uSource, vUv - uStep * 1.3846153846).rgb * 0.3162162162;
  c += texture(uSource, vUv + uStep * 3.2307692308).rgb * 0.0702702703;
  c += texture(uSource, vUv - uStep * 3.2307692308).rgb * 0.0702702703;
  outColor = vec4(c, 1.0);
}`;

const COMPOSITE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uTrail;
uniform sampler2D uBloomQ;
uniform sampler2D uBloomE;
uniform float uBloom;
uniform float uBloomQWeight;
uniform float uBloomEWeight;
uniform float uCalmWidth;
uniform float uCalmFeather;
uniform float uCalmBloom;
uniform float uShoulder;
uniform vec3 uLift;
uniform float uGamma;
uniform float uVignette;
uniform float uVignetteStart;
uniform float uAspect;
uniform float uDither;
uniform float uFrame;
out vec4 outColor;
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec3 shoulder(vec3 c) {
  vec3 over = max(c - uShoulder, 0.0);
  vec3 compressed = uShoulder + (1.0 - uShoulder) * (1.0 - exp(-over / (1.0 - uShoulder)));
  return mix(c, compressed, step(uShoulder, c));
}
void main() {
  vec3 scene = texture(uScene, vUv).rgb;
  vec4 trail = texture(uTrail, vUv);
  vec3 c = scene * (1.0 - trail.a) + trail.rgb;
  vec3 bloom = texture(uBloomQ, vUv).rgb * uBloomQWeight + texture(uBloomE, vUv).rgb * uBloomEWeight;
  float calm = 1.0 - smoothstep(uCalmWidth - uCalmFeather, uCalmWidth + uCalmFeather, vUv.x);
  c += bloom * uBloom * (1.0 + uCalmBloom * calm);
  c = shoulder(max(c, 0.0));
  c = c + uLift * (1.0 - c);
  c = pow(c, vec3(uGamma));
  vec2 v = (vUv - 0.5) * vec2(uAspect, 1.0) * 2.0;
  float r = length(v) / length(vec2(uAspect, 1.0));
  c *= 1.0 - uVignette * smoothstep(uVignetteStart, 1.0, r);
  // Triangular dither, +-1 LSB: the water gradient is only a few 8-bit steps tall.
  vec2 seed = gl_FragCoord.xy + fract(uFrame * 0.618) * 97.0;
  float n = hash12(seed) + hash12(seed + 19.19) - 1.0;
  c += n * uDither / 255.0;
  outColor = vec4(c, 1.0);
}`;

export class PostLayer implements RenderLayer {
  readonly name = "post";
  readonly passes = ["trailFade", "bloom", "composite"] as const;
  private ctx!: RenderContext;
  private fade: Program | null = null;
  private down: Program | null = null;
  private blur: Program | null = null;
  private composite: Program | null = null;
  private frameIndex = 0;

  init(ctx: RenderContext): void {
    this.ctx = ctx;
    const gl = ctx.gl;
    this.fade = createProgram(gl, "post.trailFade", FULLSCREEN_VS, FADE_FS);
    this.down = createProgram(gl, "post.down", FULLSCREEN_VS, DOWN_FS);
    this.blur = createProgram(gl, "post.blur", FULLSCREEN_VS, BLUR_FS);
    this.composite = createProgram(gl, "post.composite", FULLSCREEN_VS, COMPOSITE_FS);
  }

  resize(): void {}

  update(_frame: FrameInputs): void {
    this.frameIndex += 1;
  }

  draw(pass: Pass): void {
    if (pass.id === "trailFade") this.drawFade(pass.frame);
    else if (pass.id === "bloom") this.drawBloom();
    else if (pass.id === "composite") this.drawComposite(pass.frame);
  }

  dispose(): void {
    const gl = this.ctx?.gl;
    if (!gl) return;
    deleteProgram(gl, this.fade);
    deleteProgram(gl, this.down);
    deleteProgram(gl, this.blur);
    deleteProgram(gl, this.composite);
    this.fade = this.down = this.blur = this.composite = null;
  }

  private drawFade(frame: FrameInputs): void {
    const program = this.fade;
    if (!program) return;
    const gl = this.ctx.gl;
    const targets = this.ctx.targets;
    gl.useProgram(program.handle);
    bindTexture(gl, 0, targets.trail.read.texture, program.u("uPrev"));
    gl.uniform1f(program.u("uRetain"), trailRetain(frame.dtSeconds));
    gl.uniform1f(program.u("uBias"), this.ctx.caps.hdr ? 0 : TRAILS.rgba8FadeBias);
    this.ctx.fullscreen.draw();
  }

  private drawBloom(): void {
    const down = this.down;
    const blur = this.blur;
    if (!down || !blur) return;
    const gl = this.ctx.gl;
    const t = this.ctx.targets;
    const q0 = t.bloomQuarter.read;
    const q1 = t.bloomQuarter.write;
    const e0 = t.bloomEighth.read;
    const e1 = t.bloomEighth.write;

    // Full -> quarter, bright-pass of the composited image.
    bindTarget(gl, q0);
    gl.useProgram(down.handle);
    bindTexture(gl, 0, t.scene.texture, down.u("uSource"));
    bindTexture(gl, 1, t.trail.write.texture, down.u("uTrail"));
    gl.uniform2f(down.u("uTexel"), 1 / t.scene.width, 1 / t.scene.height);
    gl.uniform1f(down.u("uComposite"), 1);
    gl.uniform1f(down.u("uThreshold"), POST.bloomThreshold);
    gl.uniform1f(down.u("uKnee"), POST.bloomKnee);
    this.ctx.fullscreen.draw();
    this.blurPair(q0, q1);

    // Quarter -> eighth for the wide falloff.
    bindTarget(gl, e0);
    gl.useProgram(down.handle);
    bindTexture(gl, 0, q0.texture, down.u("uSource"));
    bindTexture(gl, 1, null, down.u("uTrail"));
    gl.uniform2f(down.u("uTexel"), 0.5 / q0.width, 0.5 / q0.height);
    gl.uniform1f(down.u("uComposite"), 0);
    this.ctx.fullscreen.draw();
    this.blurPair(e0, e1);
  }

  /** Separable blur: a -> b horizontally, b -> a vertically. */
  private blurPair(a: RenderTarget, b: RenderTarget): void {
    const blur = this.blur;
    if (!blur) return;
    const gl = this.ctx.gl;
    gl.useProgram(blur.handle);
    bindTarget(gl, b);
    bindTexture(gl, 0, a.texture, blur.u("uSource"));
    gl.uniform2f(blur.u("uStep"), 1 / a.width, 0);
    this.ctx.fullscreen.draw();
    bindTarget(gl, a);
    bindTexture(gl, 0, b.texture, blur.u("uSource"));
    gl.uniform2f(blur.u("uStep"), 0, 1 / b.height);
    this.ctx.fullscreen.draw();
  }

  private drawComposite(frame: FrameInputs): void {
    const program = this.composite;
    if (!program) return;
    const gl = this.ctx.gl;
    const t = this.ctx.targets;
    gl.useProgram(program.handle);
    bindTexture(gl, 0, t.scene.texture, program.u("uScene"));
    bindTexture(gl, 1, t.trail.write.texture, program.u("uTrail"));
    bindTexture(gl, 2, t.bloomQuarter.read.texture, program.u("uBloomQ"));
    bindTexture(gl, 3, t.bloomEighth.read.texture, program.u("uBloomE"));
    gl.uniform1f(program.u("uBloom"), GLOW.bloomIntensity);
    gl.uniform1f(program.u("uBloomQWeight"), POST.bloomQuarterWeight);
    gl.uniform1f(program.u("uBloomEWeight"), POST.bloomEighthWeight);
    gl.uniform1f(program.u("uCalmWidth"), CALM_ZONE.widthFrac);
    gl.uniform1f(program.u("uCalmFeather"), CALM_ZONE.featherFrac);
    gl.uniform1f(program.u("uCalmBloom"), CALM_ZONE.bloom);
    gl.uniform1f(program.u("uShoulder"), POST.tonemapShoulder);
    gl.uniform3fv(program.u("uLift"), POST.gradeLift);
    gl.uniform1f(program.u("uGamma"), POST.gradeGamma);
    gl.uniform1f(program.u("uVignette"), POST.vignetteStrength);
    gl.uniform1f(program.u("uVignetteStart"), POST.vignetteStart);
    gl.uniform1f(program.u("uAspect"), frame.worldWidth / Math.max(1, frame.worldHeight));
    gl.uniform1f(program.u("uDither"), POST.ditherAmplitude);
    gl.uniform1f(program.u("uFrame"), this.frameIndex % 4096);
    this.ctx.fullscreen.draw();
    // Leave no textures bound that a later pass might render into.
    for (let unit = 3; unit >= 0; unit -= 1) bindTexture(gl, unit, null, null);
  }
}
