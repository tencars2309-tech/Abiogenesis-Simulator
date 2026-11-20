// Wallpaper renderer selection (WP-20): `renderer=gl` (default) or `renderer=canvas`.
// WebGL2 falls back to the old Canvas2D renderer when it is unavailable, fails to
// initialise, throws while rendering, or stays context-lost.
//
// The returned object keeps the old Renderer's surface (`resize()`,
// `renderAbiogenesisSnapshot()`), so the wallpaper loop doesn't change.
import type { AbiogenesisRenderSnapshot } from "../abiogenesis/state";
import { Renderer } from "../renderer";
import { GlRenderer, type GlRendererStats, type RenderInfo } from "./glRenderer";

export type RendererKind = "gl" | "canvas";

type SnapshotRenderOptions = Parameters<Renderer["renderAbiogenesisSnapshot"]>[1];

export type WallpaperRenderer = {
  readonly kind: RendererKind;
  /** The canvas currently on screen (replaced when GL falls back to Canvas2D). */
  readonly canvas: HTMLCanvasElement;
  resize(): void;
  /** Tier, drawing-buffer size and magnifier counts (WebGL only; null on Canvas2D). */
  info(): RenderInfo | null;
  renderAbiogenesisSnapshot(snapshot: AbiogenesisRenderSnapshot, options?: SnapshotRenderOptions): void;
};

type RendererDebugHandle = {
  readonly kind: RendererKind;
  readonly fallbackReason: string | null;
  stats(): GlRendererStats | null;
};

/** Give up on a lost context after this long without a restore. */
const CONTEXT_LOSS_FALLBACK_MS = 4000;

export function parseRendererKind(value: string | null): RendererKind {
  return value?.trim().toLowerCase() === "canvas" ? "canvas" : "gl";
}

export function createWallpaperRenderer(canvasElement: HTMLCanvasElement, options: { kind: RendererKind; lowPower: boolean }): WallpaperRenderer {
  let canvas = canvasElement;
  let gl: GlRenderer | null = null;
  let legacy: Renderer | null = null;
  let fallbackReason: string | null = null;

  const fallBack = (reason: string, error?: unknown): void => {
    fallbackReason = reason;
    console.warn(`[Abiogenesis wallpaper] WebGL2 renderer unavailable (${reason}); using Canvas2D.`, error ?? "");
    if (gl) {
      try {
        gl.dispose();
      } catch {
        // The context may already be gone.
      }
      gl = null;
      // A canvas that ever had a WebGL context can't hand out a 2D one: swap in a fresh element.
      const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
      canvas.replaceWith(fresh);
      canvas = fresh;
    }
    legacy = new Renderer(canvas);
  };

  if (options.kind === "gl") {
    try {
      gl = new GlRenderer(canvas, {
        lowPower: options.lowPower,
        onFatal: (error) => fallBack("context restore failed", error)
      });
    } catch (error) {
      // getContext may have succeeded before the failure; treat the canvas as tainted.
      gl = null;
      const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
      canvas.replaceWith(fresh);
      canvas = fresh;
      fallbackReason = error instanceof Error ? error.message.split("\n")[0] : String(error);
      console.warn("[Abiogenesis wallpaper] WebGL2 renderer failed to start; using Canvas2D.", error);
      legacy = new Renderer(canvas);
    }
  } else {
    legacy = new Renderer(canvas);
  }

  const handle: WallpaperRenderer = {
    get kind(): RendererKind {
      return gl ? "gl" : "canvas";
    },
    get canvas(): HTMLCanvasElement {
      return canvas;
    },
    resize(): void {
      if (gl) gl.resize();
      else legacy?.resize();
    },
    info(): RenderInfo | null {
      return gl ? gl.info() : null;
    },
    renderAbiogenesisSnapshot(snapshot, renderOptions): void {
      if (gl) {
        try {
          gl.render(snapshot);
          if (gl.lostForMs() > CONTEXT_LOSS_FALLBACK_MS) fallBack("context lost");
          return;
        } catch (error) {
          fallBack("render threw", error);
        }
      }
      legacy?.renderAbiogenesisSnapshot(snapshot, renderOptions);
    }
  };

  const debug: RendererDebugHandle = {
    get kind() {
      return handle.kind;
    },
    get fallbackReason() {
      return fallbackReason;
    },
    stats: () => gl?.stats() ?? null
  };
  (window as unknown as { __abiogenesisRenderer: RendererDebugHandle }).__abiogenesisRenderer = debug;
  return handle;
}
