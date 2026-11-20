// Magnifier (the original Canvas2D renderer's lens, rebuilt for WebGL).
//
// Drawn last, over the finished screen, only while LENS_STATE.enabled:
//  1. Food and cells are drawn again through a zoomed view into a small offscreen target
//     the size of the lens. The viewport is offset so the target covers exactly the lens
//     square of the screen; the layers' own shaders do the rest. Cells are always in
//     full detail here, even when the screen draws them as discs or pixels (CellsLayer
//     keeps detailed records for the cells under the lens).
//  2. A circle on the screen shows the scene behind them, magnified from the scene
//     target (soft, like a shallow depth of field), with the cells over it, graded like
//     the main composite, plus the original's glass rim and centre crosshair.
// Cost while off: nothing. While on: one lens-sized target and a redraw of the cells and
// food near the lens (at most LENS.maxCells cells when the screen is in a cheaper tier).
import type { FrameInputs } from "../frameInputs";
import type { Pass, RenderContext, RenderLayer } from "../frameGraph";
import { bindTarget, bindTexture, createProgram, createRenderTarget, deleteProgram, deleteRenderTarget, type Program, type RenderTarget } from "../gl";
import { lensGeometry } from "../lensState";
import { LENS, POST } from "../tokens";
import type { CellsLayer } from "./cells";
import type { ParticlesLayer } from "./particles";

// A quad over the lens square, from gl_VertexID (no vertex buffer).
const LENS_VS = `#version 300 es
precision highp float;
uniform vec2 uDevice;   // drawing-buffer size
uniform vec2 uCenter;   // lens centre, device px, y up
uniform float uExtent;  // half side of the quad, device px
void main() {
  vec2 corner = vec2((gl_VertexID & 1) == 0 ? -1.0 : 1.0, (gl_VertexID & 2) == 0 ? -1.0 : 1.0);
  vec2 p = uCenter + corner * uExtent;
  gl_Position = vec4(p / uDevice * 2.0 - 1.0, 0.0, 1.0);
}`;

const LENS_FS = `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform sampler2D uCells;
uniform vec2 uDevice;
uniform vec2 uCenter;
uniform float uRadius;      // device px
uniform float uZoom;
uniform vec2 uCellsOrigin;  // lower-left of the cells target on the screen, device px
uniform vec2 uCellsSize;
uniform float uShoulder;
uniform vec3 uLift;
uniform float uGamma;
uniform vec3 uTint;
uniform vec4 uFillCenter;  // glass fill stops (rgb, alpha), as in the original lens
uniform vec4 uFillMid;
uniform vec4 uFillEdge;
uniform float uBackdrop;   // how much of that fill covers the magnified scene
uniform float uEdgeDarken;
uniform vec3 uRim;
uniform float uRimAlpha;
uniform float uRimWidth;    // device px
uniform float uRimOuter;    // in lens radii
uniform vec3 uRimGlow;
uniform float uRimGlowAlpha;
uniform float uCross;       // half length, device px
uniform float uCrossAlpha;
uniform float uDpr;
out vec4 outColor;
vec3 shoulder(vec3 c) {
  vec3 over = max(c - uShoulder, 0.0);
  vec3 compressed = uShoulder + (1.0 - uShoulder) * (1.0 - exp(-over / (1.0 - uShoulder)));
  return mix(c, compressed, step(uShoulder, c));
}
void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 d = frag - uCenter;
  float dist = length(d);
  float r = dist / uRadius;
  if (r > uRimOuter) discard;
  // Inside: the scene behind, magnified, with the redrawn cells over it, graded like the composite.
  vec3 col = vec3(0.0);
  float a = 0.0;
  float inside = clamp(uRadius - dist + 0.5, 0.0, 1.0);
  if (inside > 0.0) {
    vec3 scene = texture(uScene, (uCenter + d / uZoom) / uDevice).rgb;
    // Original glass: a dark teal radial fill lit from the upper left, over the (soft) scene.
    float g = clamp(length(d / uRadius - vec2(-0.28, 0.3)) / 1.3, 0.0, 1.0);
    vec4 fill = g < 0.58 ? mix(uFillCenter, uFillMid, g / 0.58) : mix(uFillMid, uFillEdge, (g - 0.58) / 0.42);
    scene = mix(scene, fill.rgb, fill.a * uBackdrop);
    vec4 cells = texture(uCells, (frag - uCellsOrigin) / uCellsSize);
    vec3 c = scene * (1.0 - cells.a) + cells.rgb + uTint;
    c = shoulder(max(c, 0.0));
    c = c + uLift * (1.0 - c);
    c = pow(c, vec3(uGamma));
    c *= 1.0 - uEdgeDarken * smoothstep(0.55, 1.0, r);
    float lw = 0.55 * uDpr;
    float cross = (abs(d.x) < lw && abs(d.y) < uCross) || (abs(d.y) < lw && abs(d.x) < uCross) ? uCrossAlpha : 0.0;
    c = mix(c, uRimGlow, cross);
    col = c * inside;
    a = inside;
  }
  // Glass: a faint glow on both sides of the edge, then a thin bright ring.
  float glow = r > 1.0 ? 1.0 - smoothstep(1.0, uRimOuter, r) : smoothstep(0.8, 1.0, r) * 0.5;
  glow *= uRimGlowAlpha;
  col = col * (1.0 - glow) + uRimGlow * glow;
  a = a + glow * (1.0 - a);
  float ring = (1.0 - smoothstep(uRimWidth * 0.5, uRimWidth * 0.5 + 1.0, abs(dist - uRadius))) * uRimAlpha;
  col = col * (1.0 - ring) + uRim * ring;
  a = a + ring * (1.0 - a);
  outColor = vec4(col, a);
}`;

export class LensLayer implements RenderLayer {
  readonly name = "lens";
  readonly passes = ["lens"] as const;
  private ctx!: RenderContext;
  private program: Program | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private target: RenderTarget | null = null;
  private targetUnavailable = false;

  constructor(
    private readonly particles: ParticlesLayer,
    private readonly cells: CellsLayer
  ) {}

  init(ctx: RenderContext): void {
    this.ctx = ctx;
    const gl = ctx.gl;
    this.target = null;
    this.targetUnavailable = false;
    this.program = createProgram(gl, "lens", LENS_VS, LENS_FS);
    this.vao = gl.createVertexArray();
  }

  resize(): void {
    this.dropTarget();
  }

  update(_frame: FrameInputs): void {}

  draw(pass: Pass): void {
    const program = this.program;
    if (!program) return;
    const ctx = this.ctx;
    const frame = pass.frame;
    const lens = lensGeometry(ctx.cssWidth, ctx.cssHeight, ctx.dpr, frame.worldWidth, frame.worldHeight);
    if (!lens) return;
    const gl = ctx.gl;
    const deviceWidth = ctx.deviceWidth;
    const deviceHeight = ctx.deviceHeight;
    // Lens square on the screen, in whole device px, y up.
    const centerX = lens.deviceX;
    const centerY = deviceHeight - lens.deviceY;
    const radius = lens.deviceRadius;
    const left = Math.floor(centerX - radius) - 1;
    const bottom = Math.floor(centerY - radius) - 1;
    const side = Math.ceil(radius * 2) + 3;
    const target = this.ensureTarget(side);
    if (!target) return;

    // 1. Food and cells through the zoomed view, into the lens-sized target.
    bindTarget(gl, target);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.viewport(-left, -bottom, deviceWidth, deviceHeight);
    const view = { x: lens.worldX, y: lens.worldY, zoom: lens.zoom };
    this.particles.drawLens(frame, view);
    this.cells.drawLens(frame, view);

    // 2. The lens itself, over the finished screen.
    bindTarget(gl, null, deviceWidth, deviceHeight);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(program.handle);
    bindTexture(gl, 0, ctx.targets.scene.texture, program.u("uScene"));
    bindTexture(gl, 1, target.texture, program.u("uCells"));
    gl.uniform2f(program.u("uDevice"), deviceWidth, deviceHeight);
    gl.uniform2f(program.u("uCenter"), centerX, centerY);
    gl.uniform1f(program.u("uExtent"), radius * LENS.rimOuter + 2);
    gl.uniform1f(program.u("uRadius"), radius);
    gl.uniform1f(program.u("uZoom"), lens.zoom);
    gl.uniform2f(program.u("uCellsOrigin"), left, bottom);
    gl.uniform2f(program.u("uCellsSize"), target.width, target.height);
    gl.uniform1f(program.u("uShoulder"), POST.tonemapShoulder);
    gl.uniform3fv(program.u("uLift"), POST.gradeLift);
    gl.uniform1f(program.u("uGamma"), POST.gradeGamma);
    gl.uniform3fv(program.u("uTint"), LENS.tintRgb);
    gl.uniform4fv(program.u("uFillCenter"), LENS.fillCenter);
    gl.uniform4fv(program.u("uFillMid"), LENS.fillMid);
    gl.uniform4fv(program.u("uFillEdge"), LENS.fillEdge);
    gl.uniform1f(program.u("uBackdrop"), LENS.backdrop);
    gl.uniform1f(program.u("uEdgeDarken"), LENS.edgeDarken);
    gl.uniform3fv(program.u("uRim"), LENS.rimRgb);
    gl.uniform1f(program.u("uRimAlpha"), LENS.rimAlpha);
    gl.uniform1f(program.u("uRimWidth"), LENS.rimWidthPx * ctx.dpr);
    gl.uniform1f(program.u("uRimOuter"), LENS.rimOuter);
    gl.uniform3fv(program.u("uRimGlow"), LENS.rimGlowRgb);
    gl.uniform1f(program.u("uRimGlowAlpha"), LENS.rimGlowAlpha);
    gl.uniform1f(program.u("uCross"), LENS.crossPx * ctx.dpr);
    gl.uniform1f(program.u("uCrossAlpha"), LENS.crossAlpha);
    gl.uniform1f(program.u("uDpr"), ctx.dpr);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    bindTexture(gl, 1, null, null);
    bindTexture(gl, 0, null, null);
  }

  dispose(): void {
    const gl = this.ctx?.gl;
    if (!gl) return;
    deleteProgram(gl, this.program);
    if (this.vao) gl.deleteVertexArray(this.vao);
    this.dropTarget();
    this.program = null;
    this.vao = null;
  }

  /** A square target of at least `side` px (grown in steps so moving or resizing the lens rarely reallocates). */
  private ensureTarget(side: number): RenderTarget | null {
    if (this.targetUnavailable) return null;
    const current = this.target;
    if (current && current.width >= side && current.width <= side * 1.5) {
      return current;
    }
    this.dropTarget();
    const size = Math.ceil(side / 32) * 32;
    try {
      this.target = createRenderTarget(this.ctx.gl, "lens", size, size, this.ctx.caps.sceneFormat);
    } catch (error) {
      this.targetUnavailable = true;
      console.warn("[render-gl] Magnifier target unavailable.", error);
      return null;
    }
    return this.target;
  }

  private dropTarget(): void {
    const gl = this.ctx?.gl;
    if (gl && this.target && !gl.isContextLost()) deleteRenderTarget(gl, this.target);
    this.target = null;
  }
}
