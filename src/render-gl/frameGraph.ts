// Frame graph (WP-20): pass order, render targets, resize/DPR and context loss.
//
// Pass order follows docs/UPSCALE_PLAN.md section 5 "Layer order":
//   scene target   1 background (water gradient, god rays)
//                  2 farSilhouettes (parallax chimneys)
//                  3 chemistry (haze, plume dye)            [WP-52; no layer yet]
//                  4 snowFar (marine snow, far)
//                  5 structures (floor, chimneys, ember mouths)
//   trail target   trailFade: last frame's entities x retain (0.68^(dt*60))
//                  6 particles (food)
//                  7 cells
//   bloom chain    10 bloom (bright-pass of scene-over-trail, quarter + eighth res)
//   screen         9+11 composite: scene over trail + bloom, tonemap, grade, vignette, dither
//                  8 snowNear: drawn over everything (vignetted in its own shader)
//                  lens: the magnifier, over the finished screen (only while it is on)
//                  12 DOM HUD/captions are outside WebGL.
// Entities draw straight into the faded trail buffer, which is the "entity layer":
// over-blending onto the faded copy is exactly `trail*retain + current`, without a
// separate full-res entity target and copy. Near snow goes after the composite so it
// sits in front of cells without leaving trails (trails are for entities only).
import type { FrameInputs } from "./frameInputs";
import {
  FullscreenTriangle,
  GlError,
  PingPong,
  bindTarget,
  createRenderTarget,
  deleteRenderTarget,
  rgba16f,
  rgba8,
  type GL,
  type RenderTarget,
  type TextureFormat
} from "./gl";
import { DEVICE, RENDER_SCALE } from "./tokens";

export type PassId =
  | "background"
  | "farSilhouettes"
  | "chemistry"
  | "snowFar"
  | "structures"
  | "trailFade"
  | "particles"
  | "cells"
  | "bloom"
  | "composite"
  | "snowNear"
  | "lens";

type PassTargetKind = "scene" | "trail" | "custom" | "screen";

export const PASS_ORDER: ReadonlyArray<{ id: PassId; target: PassTargetKind }> = [
  { id: "background", target: "scene" },
  { id: "farSilhouettes", target: "scene" },
  { id: "chemistry", target: "scene" },
  { id: "snowFar", target: "scene" },
  { id: "structures", target: "scene" },
  { id: "trailFade", target: "trail" },
  { id: "particles", target: "trail" },
  { id: "cells", target: "trail" },
  { id: "bloom", target: "custom" },
  { id: "composite", target: "screen" },
  { id: "snowNear", target: "screen" },
  { id: "lens", target: "custom" }
];

export type FrameTargets = {
  scene: RenderTarget;
  trail: PingPong;
  /** Quarter-res bloom pair and eighth-res bloom pair. */
  bloomQuarter: PingPong;
  bloomEighth: PingPong;
};

export type RenderCaps = {
  /** Float colour buffers (EXT_color_buffer_float): scene/trail are RGBA16F. */
  hdr: boolean;
  sceneFormat: TextureFormat;
  maxPointSize: number;
  gpuTimer: boolean;
  renderer: string;
};

export type RenderContext = {
  gl: GL;
  caps: RenderCaps;
  fullscreen: FullscreenTriangle;
  lowPower: boolean;
  /** Current targets (recreated on resize / context restore). */
  readonly targets: FrameTargets;
  /** Drawing-buffer size in device px, CSS size and the effective DPR. */
  readonly deviceWidth: number;
  readonly deviceHeight: number;
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly dpr: number;
};

export type Pass = {
  id: PassId;
  /** Bound target for this pass (null = default framebuffer). Custom passes bind their own. */
  target: RenderTarget | null;
  frame: FrameInputs;
  ctx: RenderContext;
};

export interface RenderLayer {
  readonly name: string;
  /** Passes this layer draws in. */
  readonly passes: readonly PassId[];
  /** Create GPU resources. Called again after a context restore (old handles are dead). */
  init(ctx: RenderContext): void;
  /** Drawing-buffer size in device px and the DPR used. */
  resize(width: number, height: number, dpr: number): void;
  /** Per-frame CPU work and uploads (once per frame, before any pass). */
  update(frame: FrameInputs): void;
  draw(pass: Pass): void;
  /** Free GPU resources (skipped when the context is lost). */
  dispose(): void;
}

export type FrameGraphOptions = {
  lowPower: boolean;
  dprCap?: number;
  /** Called when the context is lost for good or a restore fails. */
  onFatal?: (error: unknown) => void;
};

export type FrameGraphStats = {
  frames: number;
  /** GPU time per frame (ms), from EXT_disjoint_timer_query_webgl2 when available. */
  gpuMsLast: number;
  gpuSamples: number[];
  contextLosses: number;
};

const TIMER_SAMPLES = 240;

export class FrameGraph implements RenderContext {
  readonly gl: GL;
  caps!: RenderCaps;
  fullscreen!: FullscreenTriangle;
  readonly lowPower: boolean;
  deviceWidth = 1;
  deviceHeight = 1;
  cssWidth = 1;
  cssHeight = 1;
  dpr = 1;
  readonly stats: FrameGraphStats = { frames: 0, gpuMsLast: 0, gpuSamples: [], contextLosses: 0 };

  private readonly layers: RenderLayer[] = [];
  private currentTargets: FrameTargets | null = null;
  private sizeDirty = true;
  private lost = false;
  private disposed = false;
  private readonly dprCap: number;
  /** RENDER_SCALE.resolution as of the last resize (a live change from the lab pane resizes the targets). */
  private seenResolution = Number.NaN;
  private dprQuery: MediaQueryList | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private timerExt: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null = null;
  private pendingQueries: WebGLQuery[] = [];
  private readonly passScratch: Pass;

  constructor(readonly canvas: HTMLCanvasElement, private readonly options: FrameGraphOptions) {
    this.lowPower = options.lowPower;
    this.dprCap = options.dprCap ?? (options.lowPower ? DEVICE.dprCapLowPower : DEVICE.dprCap);
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      powerPreference: options.lowPower ? "low-power" : "high-performance"
    });
    if (!gl) throw new GlError("WebGL2 is unavailable.");
    this.gl = gl;
    this.passScratch = { id: "background", target: null, frame: null as unknown as FrameInputs, ctx: this };
    this.initGpu();
    canvas.addEventListener("webglcontextlost", this.onContextLost, false);
    canvas.addEventListener("webglcontextrestored", this.onContextRestored, false);
    this.watchSize();
  }

  get targets(): FrameTargets {
    if (!this.currentTargets) throw new GlError("Render targets requested before resize.");
    return this.currentTargets;
  }

  get isContextLost(): boolean {
    return this.lost;
  }

  addLayer(layer: RenderLayer): void {
    this.layers.push(layer);
    if (!this.lost) {
      layer.init(this);
      if (this.currentTargets) layer.resize(this.deviceWidth, this.deviceHeight, this.dpr);
    }
  }

  /** Render one frame. Returns false when nothing was drawn (context lost). */
  render(frame: FrameInputs): boolean {
    if (this.lost || this.disposed) return false;
    const gl = this.gl;
    if (this.sizeDirty || RENDER_SCALE.resolution !== this.seenResolution) this.applySize();
    const targets = this.targets;

    this.pollTimer();
    let query: WebGLQuery | null = null;
    if (this.timerExt && this.pendingQueries.length < 4) {
      query = gl.createQuery();
      if (query) gl.beginQuery(this.timerExt.TIME_ELAPSED_EXT, query);
    }

    for (const layer of this.layers) layer.update(frame);

    const pass = this.passScratch;
    pass.frame = frame;
    let boundKind: PassTargetKind | null = null;
    for (const step of PASS_ORDER) {
      if (step.target !== boundKind || step.target === "custom") {
        if (step.target === "scene") bindTarget(gl, targets.scene);
        else if (step.target === "trail") bindTarget(gl, targets.trail.write);
        else if (step.target === "screen") bindTarget(gl, null, this.deviceWidth, this.deviceHeight);
        boundKind = step.target;
      }
      pass.id = step.id;
      pass.target = step.target === "scene" ? targets.scene : step.target === "trail" ? targets.trail.write : null;
      for (const layer of this.layers) {
        if (!layer.passes.includes(step.id)) continue;
        gl.disable(gl.BLEND);
        layer.draw(pass);
        if (step.target === "custom") boundKind = null;
      }
      if (step.target === "custom") {
        // Custom passes leave arbitrary bindings; force a rebind next step.
        boundKind = null;
      }
    }
    gl.disable(gl.BLEND);
    targets.trail.swap();

    if (query && this.timerExt) {
      gl.endQuery(this.timerExt.TIME_ELAPSED_EXT);
      this.pendingQueries.push(query);
    }
    this.stats.frames += 1;
    return true;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener("webglcontextlost", this.onContextLost, false);
    this.canvas.removeEventListener("webglcontextrestored", this.onContextRestored, false);
    this.resizeObserver?.disconnect();
    this.dprQuery?.removeEventListener("change", this.onDprChange);
    window.removeEventListener("resize", this.markSizeDirty);
    if (!this.lost) {
      for (const layer of this.layers) layer.dispose();
      this.deleteTargets();
      this.fullscreen?.dispose();
    }
  }

  /** Force a size re-read (e.g. from the wallpaper's own resize handler). */
  markSizeDirty = (): void => {
    this.sizeDirty = true;
  };

  // ---------------------------------------------------------------- GPU setup

  private initGpu(): void {
    const gl = this.gl;
    const hdr = Boolean(gl.getExtension("EXT_color_buffer_float"));
    // Half-float blending needs no extra extension once float colour buffers are renderable.
    const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
    const rendererName = debugInfo ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
    const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2") as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
    this.timerExt = timer;
    this.pendingQueries = [];
    const pointRange = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) as Float32Array | null;
    this.caps = {
      hdr,
      sceneFormat: hdr ? rgba16f(gl) : rgba8(gl),
      maxPointSize: pointRange ? pointRange[1] : 1,
      gpuTimer: Boolean(timer),
      renderer: rendererName
    };
    this.fullscreen = new FullscreenTriangle(gl);
    this.currentTargets = null;
    this.sizeDirty = true;
    this.applySize();
    for (const layer of this.layers) {
      layer.init(this);
      layer.resize(this.deviceWidth, this.deviceHeight, this.dpr);
    }
  }

  private createTargets(width: number, height: number): FrameTargets {
    const gl = this.gl;
    const format = this.caps.sceneFormat;
    const make = (label: string, w: number, h: number): RenderTarget => {
      try {
        return createRenderTarget(gl, label, w, h, format);
      } catch (error) {
        // Some drivers expose the extension but refuse a size/format; fall back to RGBA8.
        if (format.internalFormat === gl.RGBA8) throw error;
        this.caps.hdr = false;
        this.caps.sceneFormat = rgba8(gl);
        return createRenderTarget(gl, label, w, h, this.caps.sceneFormat);
      }
    };
    const scene = make("scene", width, height);
    const trailA = make("trailA", width, height);
    const trailB = make("trailB", width, height);
    const qw = Math.max(1, Math.round(width / 4));
    const qh = Math.max(1, Math.round(height / 4));
    const ew = Math.max(1, Math.round(width / 8));
    const eh = Math.max(1, Math.round(height / 8));
    const targets: FrameTargets = {
      scene,
      trail: new PingPong(trailA, trailB),
      bloomQuarter: new PingPong(make("bloomQ0", qw, qh), make("bloomQ1", qw, qh)),
      bloomEighth: new PingPong(make("bloomE0", ew, eh), make("bloomE1", ew, eh))
    };
    // Trails start empty.
    for (const target of [trailA, trailB]) {
      bindTarget(gl, target);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    bindTarget(gl, null, width, height);
    return targets;
  }

  private deleteTargets(): void {
    const t = this.currentTargets;
    if (!t) return;
    const gl = this.gl;
    for (const target of [t.scene, t.trail.read, t.trail.write, t.bloomQuarter.read, t.bloomQuarter.write, t.bloomEighth.read, t.bloomEighth.write]) {
      deleteRenderTarget(gl, target);
    }
    this.currentTargets = null;
  }

  // ---------------------------------------------------------------- size & DPR

  private watchSize(): void {
    window.addEventListener("resize", this.markSizeDirty);
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(this.markSizeDirty);
      this.resizeObserver.observe(this.canvas);
    }
    this.watchDpr();
  }

  private watchDpr(): void {
    this.dprQuery?.removeEventListener("change", this.onDprChange);
    if (typeof window.matchMedia !== "function") return;
    this.dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    this.dprQuery.addEventListener("change", this.onDprChange);
  }

  private onDprChange = (): void => {
    this.sizeDirty = true;
    this.watchDpr();
  };

  private measureCss(): { width: number; height: number } {
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.round(rect.width || this.canvas.clientWidth || 0);
    const height = Math.round(rect.height || this.canvas.clientHeight || 0);
    if (width < 32 || height < 32) {
      return { width: Math.max(1, Math.round(window.innerWidth || 1)), height: Math.max(1, Math.round(window.innerHeight || 1)) };
    }
    return { width, height };
  }

  private applySize(): void {
    this.sizeDirty = false;
    const css = this.measureCss();
    // The screen's own resolution (capped), times the live render scale.
    const resolution = Math.min(RENDER_SCALE.maxResolution, Math.max(RENDER_SCALE.minResolution, RENDER_SCALE.resolution || 1));
    this.seenResolution = RENDER_SCALE.resolution;
    const dpr = Math.max(0.25, Math.min(window.devicePixelRatio || 1, this.dprCap) * resolution);
    const deviceWidth = Math.max(1, Math.round(css.width * dpr));
    const deviceHeight = Math.max(1, Math.round(css.height * dpr));
    const changed = deviceWidth !== this.deviceWidth || deviceHeight !== this.deviceHeight || dpr !== this.dpr || !this.currentTargets;
    this.cssWidth = css.width;
    this.cssHeight = css.height;
    if (!changed) return;
    this.dpr = dpr;
    this.deviceWidth = deviceWidth;
    this.deviceHeight = deviceHeight;
    this.canvas.width = deviceWidth;
    this.canvas.height = deviceHeight;
    this.deleteTargets();
    this.currentTargets = this.createTargets(deviceWidth, deviceHeight);
    for (const layer of this.layers) layer.resize(deviceWidth, deviceHeight, dpr);
  }

  // ---------------------------------------------------------------- context loss

  private onContextLost = (event: Event): void => {
    event.preventDefault();
    this.lost = true;
    this.stats.contextLosses += 1;
    this.currentTargets = null;
    this.pendingQueries = [];
    console.warn("[render-gl] WebGL context lost; waiting for restore.");
  };

  private onContextRestored = (): void => {
    try {
      this.lost = false;
      this.initGpu();
      console.info("[render-gl] WebGL context restored.");
    } catch (error) {
      this.lost = true;
      console.error("[render-gl] Context restore failed.", error);
      this.options.onFatal?.(error);
    }
  };

  // ---------------------------------------------------------------- GPU timer

  private pollTimer(): void {
    const ext = this.timerExt;
    if (!ext || this.pendingQueries.length === 0) return;
    const gl = this.gl;
    const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT) as boolean;
    while (this.pendingQueries.length > 0) {
      const query = this.pendingQueries[0];
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) break;
      const ns = gl.getQueryParameter(query, gl.QUERY_RESULT) as number;
      gl.deleteQuery(query);
      this.pendingQueries.shift();
      if (disjoint) continue;
      const ms = ns / 1e6;
      this.stats.gpuMsLast = ms;
      this.stats.gpuSamples.push(ms);
      if (this.stats.gpuSamples.length > TIMER_SAMPLES) this.stats.gpuSamples.shift();
    }
  }
}
