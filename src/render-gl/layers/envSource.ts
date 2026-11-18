// Environment-field adapter for the render layers (WP-50/52).
//
// One reader for both sim modes:
//   worker mode   frame.source.codec.find("env.T"|"env.R"|"env.O"|"env.C") are byte
//                 grids (q = value / scale * 255), sizes and light params in
//                 codec.snapshot.ext.env.
//   in-process    frame.source.envFields is the live EnvironmentFields; we quantize
//                 with the same scales so the shaders see identical data.
// The four grids are interleaved into one RGBA8 buffer (R = T, G = R, B = O, A = C),
// row-major with row 0 = the top of the world. Grid node (i, j) sits at world
// (i * W / (w - 1), j * H / (h - 1)), the flow-field mapping.
import type { FrameInputs } from "../frameInputs";
import { CHEMISTRY } from "../tokens";

type EnvExt = {
  width?: number;
  height?: number;
  scales?: { T?: number; R?: number; O?: number; C?: number };
  dayFactor?: number;
  surfaceLight?: number;
  lightAttenuation?: number;
};

type LiveFields = {
  width: number;
  height: number;
  revision: number;
  temperature: Float32Array;
  reductant: Float32Array;
  oxidant: Float32Array;
  organic: Float32Array;
  params?: { dayFactor?: number; surfaceLight?: number; lightAttenuation?: number };
};

export type EnvLight = { surfaceLight: number; dayFactor: number; lightAttenuation: number };

const DEFAULT_LIGHT: EnvLight = { surfaceLight: 1, dayFactor: 1, lightAttenuation: 4.5 };

/** Light-model parameters for this frame (defaults when the fields are off). Allocation-free. */
export function readEnvLight(frame: FrameInputs, out: EnvLight): EnvLight {
  const source = frame.source;
  const ext = source?.codec?.snapshot.ext?.env as EnvExt | undefined;
  const live = source?.envFields as unknown as LiveFields | undefined;
  const params = ext ?? live?.params;
  out.surfaceLight = finite(params?.surfaceLight, DEFAULT_LIGHT.surfaceLight);
  out.dayFactor = finite(params?.dayFactor, DEFAULT_LIGHT.dayFactor);
  out.lightAttenuation = finite(params?.lightAttenuation, DEFAULT_LIGHT.lightAttenuation);
  return out;
}

export class EnvFieldSource {
  width = 0;
  height = 0;
  /** RGBA8 interleaved T, R, O, C. */
  data = new Uint8Array(0);
  /** Bumped whenever `data` changes. */
  version = 0;
  available = false;
  readonly light: EnvLight = { ...DEFAULT_LIGHT };
  private lastCodec: unknown = null;
  private lastLive: unknown = null;
  private lastRevision = -1;

  /** Refreshes from this frame's snapshot. Returns true when `data` changed. */
  update(frame: FrameInputs): boolean {
    const source = frame.source;
    readEnvLight(frame, this.light);
    const codec = source?.codec;
    if (codec) {
      if (codec === this.lastCodec) return false;
      this.lastCodec = codec;
      const ext = codec.snapshot.ext?.env as EnvExt | undefined;
      const t = codec.find("env.T");
      const r = codec.find("env.R");
      const o = codec.find("env.O");
      const c = codec.find("env.C");
      const w = ext?.width ?? 0;
      const h = ext?.height ?? 0;
      if (!t || !r || !o || !c || w < 2 || h < 2 || t.length < w * h) {
        this.available = false;
        return false;
      }
      this.resize(w, h);
      const data = this.data;
      const n = w * h;
      for (let i = 0; i < n; i += 1) {
        const k = i * 4;
        data[k] = t[i];
        data[k + 1] = r[i];
        data[k + 2] = o[i];
        data[k + 3] = c[i];
      }
      this.available = true;
      this.version += 1;
      return true;
    }
    const live = source?.envFields as unknown as LiveFields | undefined;
    if (!live || live.width < 2 || live.height < 2 || !live.temperature) {
      this.available = false;
      return false;
    }
    if (live === this.lastLive && live.revision === this.lastRevision) return false;
    this.lastLive = live;
    this.lastRevision = live.revision;
    this.resize(live.width, live.height);
    const s = CHEMISTRY.byteScales;
    quantizeInto(live.temperature, this.data, 0, s.T);
    quantizeInto(live.reductant, this.data, 1, s.R);
    quantizeInto(live.oxidant, this.data, 2, s.O);
    quantizeInto(live.organic, this.data, 3, s.C);
    this.available = true;
    this.version += 1;
    return true;
  }

  /** Bilinear byte value (0-1) of one channel at world (x, y). */
  sample(channel: number, x: number, y: number, worldWidth: number, worldHeight: number): number {
    if (!this.available) return 0;
    const w = this.width;
    const h = this.height;
    const gx = Math.min(w - 1, Math.max(0, (x / worldWidth) * (w - 1)));
    const gy = Math.min(h - 1, Math.max(0, (y / worldHeight) * (h - 1)));
    const x0 = Math.min(w - 2, Math.floor(gx));
    const y0 = Math.min(h - 2, Math.floor(gy));
    const tx = gx - x0;
    const ty = gy - y0;
    const d = this.data;
    const i00 = (y0 * w + x0) * 4 + channel;
    const top = d[i00] + (d[i00 + 4] - d[i00]) * tx;
    const bottom = d[i00 + w * 4] + (d[i00 + w * 4 + 4] - d[i00 + w * 4]) * tx;
    return (top + (bottom - top) * ty) / 255;
  }

  private resize(w: number, h: number): void {
    if (w === this.width && h === this.height && this.data.length === w * h * 4) return;
    this.width = w;
    this.height = h;
    this.data = new Uint8Array(w * h * 4);
  }
}

/** Same rule as EnvironmentFields.quantizeToBytes: q = round(clamp(v / scale, 0, 1) * 255). */
function quantizeInto(grid: Float32Array, out: Uint8Array, channel: number, scale: number): void {
  const inverse = scale > 0 ? 255 / scale : 0;
  const n = Math.min(grid.length, out.length >> 2);
  for (let i = 0; i < n; i += 1) {
    const value = grid[i] * inverse;
    out[i * 4 + channel] = value <= 0 ? 0 : value >= 255 ? 255 : Math.round(value);
  }
}

function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
