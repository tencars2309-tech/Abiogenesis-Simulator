// WebGL2 wallpaper renderer (WP-20): frame graph + first-pass layers, fed from
// the legacy snapshot through FrameInputs. Times its own main-thread cost.
import type { AbiogenesisRenderSnapshot } from "../abiogenesis/state";
import { FrameGraph, type FrameGraphOptions } from "./frameGraph";
import { createFrameInputs, fromLegacySnapshot, type FrameInputs } from "./frameInputs";
import { BackgroundLayer } from "./layers/background";
import { CellsLayer } from "./layers/cells";
import { ChemistryLayer } from "./layers/chemistry";
import { MomentsLayer } from "./layers/moments";
import { ParticlesLayer } from "./layers/particles";
import { PostLayer } from "./layers/post";
import { StructuresLayer } from "./layers/structures";

const SAMPLE_WINDOW = 600;

class RollingSamples {
  private readonly values: Float64Array;
  private count = 0;
  private next = 0;
  constructor(size: number) {
    this.values = new Float64Array(size);
  }
  push(value: number): void {
    this.values[this.next] = value;
    this.next = (this.next + 1) % this.values.length;
    this.count = Math.min(this.values.length, this.count + 1);
  }
  summary(): { n: number; p50: number; p95: number; max: number } {
    const sorted = Array.from(this.values.subarray(0, this.count)).sort((a, b) => a - b);
    const q = (p: number): number => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : 0);
    return { n: sorted.length, p50: q(0.5), p95: q(0.95), max: sorted.length ? sorted[sorted.length - 1] : 0 };
  }
}

export type GlRendererStats = ReturnType<GlRenderer["stats"]>;

export class GlRenderer {
  readonly graph: FrameGraph;
  private readonly frame: FrameInputs = createFrameInputs();
  private readonly startedAt = performance.now();
  private lastAt = 0;
  private readonly buildMs = new RollingSamples(SAMPLE_WINDOW);
  private readonly submitMs = new RollingSamples(SAMPLE_WINDOW);
  private readonly intervalMs = new RollingSamples(SAMPLE_WINDOW);
  private lostSince = 0;

  constructor(canvas: HTMLCanvasElement, options: FrameGraphOptions) {
    this.graph = new FrameGraph(canvas, options);
    this.graph.addLayer(new BackgroundLayer());
    this.graph.addLayer(new ChemistryLayer());
    this.graph.addLayer(new StructuresLayer());
    this.graph.addLayer(new ParticlesLayer());
    this.graph.addLayer(new MomentsLayer()); // WP-56: draws in the "particles" pass, after food and before cells
    this.graph.addLayer(new CellsLayer());
    this.graph.addLayer(new PostLayer());
  }

  /** Render a snapshot. Returns false while the context is lost. */
  render(snapshot: AbiogenesisRenderSnapshot): boolean {
    const now = performance.now();
    const dt = this.lastAt === 0 ? 1 / 60 : Math.min(0.25, Math.max(0, (now - this.lastAt) / 1000));
    if (this.lastAt !== 0) this.intervalMs.push(now - this.lastAt);
    this.lastAt = now;
    const t0 = performance.now();
    fromLegacySnapshot(snapshot, this.frame, this.graph.cssWidth, this.graph.cssHeight, (now - this.startedAt) / 1000, dt);
    const t1 = performance.now();
    const drawn = this.graph.render(this.frame);
    const t2 = performance.now();
    this.buildMs.push(t1 - t0);
    if (drawn) {
      this.submitMs.push(t2 - t1);
      this.lostSince = 0;
    } else if (this.lostSince === 0) {
      this.lostSince = now;
    }
    return drawn;
  }

  /** Milliseconds the context has been lost (0 when healthy). */
  lostForMs(now = performance.now()): number {
    return this.lostSince === 0 ? 0 : now - this.lostSince;
  }

  resize(): void {
    this.graph.markSizeDirty();
  }

  dispose(): void {
    this.graph.dispose();
  }

  stats() {
    const gpu = this.graph.stats.gpuSamples.slice().sort((a, b) => a - b);
    const gq = (p: number): number => (gpu.length ? gpu[Math.min(gpu.length - 1, Math.floor(p * gpu.length))] : Number.NaN);
    return {
      caps: this.graph.caps,
      device: { width: this.graph.deviceWidth, height: this.graph.deviceHeight, dpr: this.graph.dpr },
      frames: this.graph.stats.frames,
      contextLosses: this.graph.stats.contextLosses,
      cells: this.frame.cellCount,
      food: this.frame.foodCount,
      /** Main thread: legacy snapshot -> FrameInputs. */
      frameInputBuildMs: this.buildMs.summary(),
      /** Main thread: layer updates/uploads + GL command submission. */
      submitMs: this.submitMs.summary(),
      /** Interval between rendered frames. */
      frameIntervalMs: this.intervalMs.summary(),
      /** GPU time per frame (EXT_disjoint_timer_query_webgl2), NaN when unavailable. */
      gpuMs: { n: gpu.length, p50: gq(0.5), p95: gq(0.95) }
    };
  }
}
