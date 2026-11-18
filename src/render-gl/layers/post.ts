// Post (WP-20 first pass, WP-55 polish).
//  - "trailFade": last frame's entity buffer x retain (0.68^(dt*60)) into this frame's.
//  - "bloom": split bright-pass at quarter res: entities (trail buffer) from a low
//    threshold, the static scene (ember mouths, rims) only from a high one at a
//    reduced weight, so structures never bloom harshly. Separable blur, plus an
//    eighth-res level for the wide falloff (skipped on the low-power path).
//  - "composite": scene over trail + bloom (calm zone -20%), moment accents (WP-56:
//    milestone light swell, volcanic shake <= 3 px and warmth), tonemap shoulder,
//    grade, vignette, dither, to the screen.
//
// Low power (`lowPower`): bloom uses the quarter-res level only (no eighth-res
// downsample/blur, one fewer texture fetch per pixel in the composite). The frame
// graph already caps DPR at 1 there; trails stay full-res because the trail buffer
// holds the cells themselves (a half-res trail would blur them).
import type { FrameInputs } from "../frameInputs";
import type { Pass, RenderContext, RenderLayer } from "../frameGraph";
import { FULLSCREEN_VS, bindTarget, bindTexture, createProgram, deleteProgram, type Program, type RenderTarget } from "../gl";
import { BLOOM, CALM_ZONE, GLOW, MOMENTS, POST, TRAILS, trailRetain } from "../tokens";
import { momentGlobalsFor } from "./moments";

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

// 4 bilinear taps = a 4x4 box: full res -> quarter res. In composite mode it reads
// the scene and the entity trail separately and applies a soft-knee bright-pass to
// each: entities from a low threshold, the scene from a high one at a lower weight.
const DOWN_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSource;
uniform sampler2D uTrail;
uniform vec2 uTexel;       // source texel size
uniform float uComposite;  // 1 = split bright-pass of scene + trail
uniform vec2 uEntityPass;  // threshold, knee
uniform vec3 uScenePass;   // threshold, knee, weight
out vec4 outColor;
vec3 brightPass(vec3 c, float threshold, float knee) {
  float l = max(c.r, max(c.g, c.b));
  float soft = clamp(l - threshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 1e-5);
  return c * (max(soft, l - threshold) / max(l, 1e-5));
}
void main() {
  vec2 o = uTexel;
  vec2 uv0 = vUv + vec2(-o.x, -o.y);
  vec2 uv1 = vUv + vec2(o.x, -o.y);
  vec2 uv2 = vUv + vec2(-o.x, o.y);
  vec2 uv3 = vUv + vec2(o.x, o.y);
  if (uComposite < 0.5) {
    outColor = vec4(0.25 * (texture(uSource, uv0).rgb + texture(uSource, uv1).rgb + texture(uSource, uv2).rgb + texture(uSource, uv3).rgb), 1.0);
    return;
  }
  vec4 t0 = texture(uTrail, uv0);
  vec4 t1 = texture(uTrail, uv1);
  vec4 t2 = texture(uTrail, uv2);
  vec4 t3 = texture(uTrail, uv3);
  // The scene as seen behind the entities (occluded where cells cover it).
  vec3 scene = 0.25 * (texture(uSource, uv0).rgb * (1.0 - t0.a) + texture(uSource, uv1).rgb * (1.0 - t1.a)
    + texture(uSource, uv2).rgb * (1.0 - t2.a) + texture(uSource, uv3).rgb * (1.0 - t3.a));
  vec3 entity = 0.25 * (t0.rgb + t1.rgb + t2.rgb + t3.rgb);
  vec3 c = brightPass(entity, uEntityPass.x, uEntityPass.y) + brightPass(scene, uScenePass.x, uScenePass.y) * uScenePass.z;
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
// WP-56 moment accents.
uniform vec2 uShake;       // uv offset (volcanic, <= 3 px)
uniform float uExposure;   // 1 + milestone swell
uniform float uSwellBloom; // bloom gain during a swell
uniform vec3 uSwellLift;   // light from above during a swell
uniform vec3 uWarm;        // volcanic warmth (rgb x strength x envelope)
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
  vec2 uv = vUv + uShake;
  vec3 scene = texture(uScene, uv).rgb;
  vec4 trail = texture(uTrail, uv);
  vec3 c = scene * (1.0 - trail.a) + trail.rgb;
#ifdef LOW_POWER
  vec3 bloom = texture(uBloomQ, uv).rgb * uBloomQWeight;
#else
  vec3 bloom = texture(uBloomQ, uv).rgb * uBloomQWeight + texture(uBloomE, uv).rgb * uBloomEWeight;
#endif
  float calm = 1.0 - smoothstep(uCalmWidth - uCalmFeather, uCalmWidth + uCalmFeather, vUv.x);
  c += bloom * uBloom * uSwellBloom * (1.0 + uCalmBloom * calm);
  // vUv.y is 0 at the bottom: the swell comes from above, the warmth from below.
  c = c * uExposure + uSwellLift * (0.3 + 0.7 * vUv.y);
  c = c * (1.0 + uWarm * 1.6) + uWarm * 0.1 * (1.0 - vUv.y);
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

/** Top-water tint for the milestone swell's light from above (x swell). */
const SWELL_LIFT_RGB = [0.01, 0.022, 0.032] as const;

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
    const compositeSource = ctx.lowPower ? COMPOSITE_FS.replace("#version 300 es\n", "#version 300 es\n#define LOW_POWER 1\n") : COMPOSITE_FS;
    this.composite = createProgram(gl, "post.composite", FULLSCREEN_VS, compositeSource);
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

    // Full -> quarter, split bright-pass of entities and scene.
    bindTarget(gl, q0);
    gl.useProgram(down.handle);
    bindTexture(gl, 0, t.scene.texture, down.u("uSource"));
    bindTexture(gl, 1, t.trail.write.texture, down.u("uTrail"));
    gl.uniform2f(down.u("uTexel"), 1 / t.scene.width, 1 / t.scene.height);
    gl.uniform1f(down.u("uComposite"), 1);
    gl.uniform2f(down.u("uEntityPass"), BLOOM.entityThreshold, BLOOM.entityKnee);
    gl.uniform3f(down.u("uScenePass"), BLOOM.sceneThreshold, BLOOM.sceneKnee, BLOOM.sceneWeight);
    this.ctx.fullscreen.draw();
    this.blurPair(q0, q1);
    if (this.ctx.lowPower) return;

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
    const lowPower = this.ctx.lowPower;
    gl.useProgram(program.handle);
    bindTexture(gl, 0, t.scene.texture, program.u("uScene"));
    bindTexture(gl, 1, t.trail.write.texture, program.u("uTrail"));
    bindTexture(gl, 2, t.bloomQuarter.read.texture, program.u("uBloomQ"));
    bindTexture(gl, 3, lowPower ? null : t.bloomEighth.read.texture, program.u("uBloomE"));
    gl.uniform1f(program.u("uBloom"), GLOW.bloomIntensity);
    gl.uniform1f(program.u("uBloomQWeight"), lowPower ? BLOOM.lowPowerQuarterWeight : POST.bloomQuarterWeight);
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
    // WP-56 moment accents, published by MomentsLayer for this frame graph (zero without it).
    const moments = momentGlobalsFor(this.ctx);
    const swell = moments.swell;
    // Shake is in device px, y down; uv is y up.
    gl.uniform2f(program.u("uShake"), moments.shakeX / Math.max(1, this.ctx.deviceWidth), -moments.shakeY / Math.max(1, this.ctx.deviceHeight));
    gl.uniform1f(program.u("uExposure"), 1 + MOMENTS.swell.exposure * swell);
    gl.uniform1f(program.u("uSwellBloom"), 1 + MOMENTS.swell.bloom * swell);
    gl.uniform3f(program.u("uSwellLift"), SWELL_LIFT_RGB[0] * swell, SWELL_LIFT_RGB[1] * swell, SWELL_LIFT_RGB[2] * swell);
    const warm = MOMENTS.volcanic.warmth * moments.warmth;
    const warmRgb = MOMENTS.volcanic.warmRgb;
    gl.uniform3f(program.u("uWarm"), warmRgb[0] * warm, warmRgb[1] * warm, warmRgb[2] * warm);
    this.ctx.fullscreen.draw();
    // Leave no textures bound that a later pass might render into.
    for (let unit = 3; unit >= 0; unit -= 1) bindTexture(gl, unit, null, null);
  }
}
