// Moments (WP-56): subtle, event-driven accents read from the sim's render events.
//
//  - division   (1): a faint ripple ring expanding from the parent
//  - predation  (2): a short warm flash at the prey plus a small burst of C motes
//  - speciation (4): a brief soft bloom pulse on the founder
//  - origin     (7): a faint warm spark at the chimney pore where life arose
//  - virusBurst (8): evolution v4: a bright lime ring and a spray of virions where an infected cell bursts
//  - plasmidTransfer (9): evolution v4: a short gold thread of dots from donor to recipient
//  - milestone  (5): slow global light swell            -> applied by post (composite)
//  - volcanic   (6): low-frequency shake <= 3 px + brief warmth -> applied by post
// Lysis (3) is deliberately not drawn (too frequent; detritus already shows it).
//
// Local accents are pooled instanced quads drawn additively into the entity trail
// buffer between particles and cells (register this layer right after
// ParticlesLayer; it draws in the "particles" pass). Global accents are published
// per frame graph through momentGlobalsFor(ctx), which PostLayer reads.
//
// Events: worker mode reads `source.codec.find("events.list")`, deduped by the codec
// snapshot seq; in-process mode reads `source.events`, deduped by array identity
// (the renderer may draw the same snapshot more than once).
//
// Dev-only: `?demoMoments=1` synthesizes a steady trickle of events for review.
import type { FrameInputs } from "../frameInputs";
import type { Pass, RenderContext, RenderLayer } from "../frameGraph";
import { DynamicBuffer, GLSL_WORLD_TO_CLIP, createProgram, createVertexArray, deleteProgram, type Program } from "../gl";
import { CALM_ZONE, MOMENTS, trailAdditiveGain } from "../tokens";
import { CLASSIC_VENTS, generatePoreSites, type PoreSite } from "../../world/classicGeometry";

const EVENT = { division: 1, predation: 2, lysis: 3, speciation: 4, milestone: 5, volcanic: 6, origin: 7, virusBurst: 8, plasmidTransfer: 9 } as const;

const KIND = { ripple: 0, flash: 1, mote: 2, bloom: 3, spark: 4, virusRing: 5, virion: 6, bridgeDot: 7 } as const;
type Kind = (typeof KIND)[keyof typeof KIND];
const KIND_COUNT = 8;

/** Per-instance floats: x, y, half, t | kind, intensity, seed, param. */
const FLOATS = 8;

const VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aA; // x, y, half-size (world px), t 0-1
layout(location = 1) in vec4 aB; // kind, intensity, seed, param
uniform vec2 uWorld;
uniform float uPxPerWorld;
uniform float uGain;
uniform vec3 uColors[${KIND_COUNT}];
uniform float uAlphas[${KIND_COUNT}];
out vec2 vUv;
out vec4 vB;
out float vT;
out float vPx;
out vec3 vColor;
${GLSL_WORLD_TO_CLIP}
void main() {
  int id = gl_VertexID;
  vec2 corner = vec2(float(id & 1), float(id >> 1)) * 2.0 - 1.0;
  // At least ~2.5 device px across so sub-pixel accents still land.
  float hs = max(aA.z, 1.25 / uPxPerWorld);
  vUv = corner;
  vB = aB;
  vT = aA.w;
  vPx = 1.0 / (hs * uPxPerWorld);
  int kind = int(aB.x + 0.5);
  vColor = uColors[kind] * uAlphas[kind] * aB.y * uGain;
  gl_Position = worldToClip(aA.xy + corner * hs);
}`;

const FS = `#version 300 es
precision mediump float;
in vec2 vUv;
in vec4 vB;
in float vT;
in float vPx;
in vec3 vColor;
uniform float uRippleWidth;
out vec4 outColor;
void main() {
  float d = length(vUv);
  if (d >= 1.0) discard;
  float t = clamp(vT, 0.0, 1.0);
  int kind = int(vB.x + 0.5);
  float a = 0.0;
  if (kind == 0 || kind == 5) {
    // Ripple (and a virus burst's ring): thin ring easing outward, fading as it grows.
    float grow = 1.0 - pow(1.0 - t, 3.0);
    float rr = mix(vB.w, 0.94, grow);
    float w = max(uRippleWidth, 1.1 * vPx);
    a = 1.0 - smoothstep(0.0, w, abs(d - rr));
    a *= (1.0 - t) * (1.0 - t) * smoothstep(0.0, 0.08, t);
  } else if (kind == 1) {
    // Flash: tight core inside a soft glow, quick decay.
    float glow = exp(-d * d * 7.0);
    float core = exp(-d * d * 60.0);
    a = (glow * 0.55 + core) * pow(1.0 - t, 2.2) * smoothstep(0.0, 0.05, t);
  } else if (kind == 2 || kind == 6 || kind == 7) {
    // Mote (and a virion, and a plasmid thread's dot): soft dot.
    float m = clamp(1.0 - d * d, 0.0, 1.0);
    a = m * m * (1.0 - t) * smoothstep(0.0, 0.1, t);
  } else if (kind == 3) {
    // Bloom pulse: wide soft halo, ease in and out.
    float s = sin(3.14159265 * t);
    a = exp(-d * d * 4.0) * s * s;
  } else {
    // Spark: pinpoint core + faint glow with a gentle flicker.
    float flicker = 0.8 + 0.2 * sin(vB.z * 6.2831 + t * 37.0) * sin(t * 11.0 + vB.z * 3.0);
    float core = exp(-d * d * 90.0);
    float glow = exp(-d * d * 7.0) * 0.45;
    a = (core + glow) * flicker * smoothstep(0.0, 0.12, t) * pow(1.0 - t, 1.4);
  }
  outColor = vec4(vColor * a, 0.0);
}`;

/** Global accents for post (composite), per frame graph. */
export type MomentGlobals = {
  /** 0-1 milestone light swell. */
  swell: number;
  /** Screen shake in device px. */
  shakeX: number;
  shakeY: number;
  /** 0-1 volcanic warmth. */
  warmth: number;
};

const globalsByContext = new WeakMap<object, MomentGlobals>();

export function momentGlobalsFor(ctx: RenderContext): MomentGlobals {
  let globals = globalsByContext.get(ctx);
  if (!globals) {
    globals = { swell: 0, shakeX: 0, shakeY: 0, warmth: 0 };
    globalsByContext.set(ctx, globals);
  }
  return globals;
}

type EventSource = {
  events?: Float32Array;
  codec?: { find(name: string): ArrayLike<number> | null; snapshot: { seq?: number } };
};

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function readDemoFlag(): boolean {
  try {
    if (typeof window === "undefined" || !window.location) return false;
    const value = new URLSearchParams(window.location.search).get("demoMoments");
    return value !== null && !["0", "false", "no", "off"].includes(value.trim().toLowerCase());
  } catch {
    return false;
  }
}

export class MomentsLayer implements RenderLayer {
  readonly name = "moments";
  readonly passes = ["particles"] as const;
  private ctx!: RenderContext;
  private program: Program | null = null;
  private buffer: DynamicBuffer | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private readonly instanceData = new Float32Array(MOMENTS.poolSize * FLOATS);
  private drawCount = 0;

  // Pool (struct of arrays); live entries are packed in [0, live).
  private live = 0;
  private readonly kind = new Uint8Array(MOMENTS.poolSize);
  private readonly x = new Float32Array(MOMENTS.poolSize);
  private readonly y = new Float32Array(MOMENTS.poolSize);
  private readonly vx = new Float32Array(MOMENTS.poolSize);
  private readonly vy = new Float32Array(MOMENTS.poolSize);
  private readonly half = new Float32Array(MOMENTS.poolSize);
  private readonly param = new Float32Array(MOMENTS.poolSize);
  private readonly age = new Float32Array(MOMENTS.poolSize);
  private readonly life = new Float32Array(MOMENTS.poolSize);
  private readonly intensity = new Float32Array(MOMENTS.poolSize);
  private readonly seed = new Float32Array(MOMENTS.poolSize);
  private readonly kindLive = new Int32Array(KIND_COUNT);
  private readonly kindCap = [MOMENTS.maxRipples, MOMENTS.maxFlashes, MOMENTS.maxMotes, MOMENTS.maxBlooms, MOMENTS.maxSparks, MOMENTS.maxBurstRings, MOMENTS.maxVirions, MOMENTS.maxBridgeDots];
  private newRipplesThisFrame = 0;

  // Event dedupe.
  private lastSeq = -1;
  private lastEvents: Float32Array | null = null;

  // Global accents.
  private swellAge = Number.POSITIVE_INFINITY;
  private shakeAge = Number.POSITIVE_INFINITY;
  private shakeDuration = 0;
  private warmthAge = Number.POSITIVE_INFINITY;
  private shakePhase = 0;
  private time = 0;
  private rng = 0x2545f491;
  private worldWidth = 1;
  private worldHeight = 1;

  // Demo.
  private readonly demo = readDemoFlag();
  private demoClock = 0;
  private demoNext = { division: 0.5, predation: 1.5, speciation: 2.5, origin: 1.0, milestone: [4, 22, 46], volcanic: [6, 27] };
  private demoPores: PoreSite[] = [];
  private demoPoreKey = "";
  private readonly demoEvents: number[] = [];
  /** Demo only: last event per type ({x, y, at} in world px / layer seconds), for review scripts. */
  private readonly demoLast: Record<number, { x: number; y: number; at: number }> = {};

  constructor() {
    if (this.demo && typeof window !== "undefined") {
      (window as unknown as { __abiogenesisMoments: unknown }).__abiogenesisMoments = {
        live: () => ({ total: this.live, byKind: Array.from(this.kindLive) }),
        last: () => ({ now: this.time, events: { ...this.demoLast } })
      };
    }
  }

  init(ctx: RenderContext): void {
    this.ctx = ctx;
    const gl = ctx.gl;
    this.program = createProgram(gl, "moments", VS, FS);
    this.buffer = new DynamicBuffer(gl, MOMENTS.poolSize * FLOATS * 4);
    const stride = FLOATS * 4;
    this.vao = createVertexArray(gl, [
      {
        buffer: this.buffer.buffer,
        attributes: [
          { location: 0, size: 4, stride, offset: 0, divisor: 1 },
          { location: 1, size: 4, stride, offset: 16, divisor: 1 }
        ]
      }
    ]);
  }

  resize(): void {}

  update(frame: FrameInputs): void {
    const dt = Math.min(0.1, Math.max(0, frame.dtSeconds));
    this.time += dt;
    this.worldWidth = Math.max(1, frame.worldWidth);
    this.worldHeight = Math.max(1, frame.worldHeight);
    this.newRipplesThisFrame = 0;

    this.ingest(frame);
    if (this.demo) this.runDemo(frame, dt);

    this.advance(dt);
    this.updateGlobals(dt);
    this.pack();
  }

  draw(pass: Pass): void {
    const program = this.program;
    if (!program || !this.vao || this.drawCount === 0) return;
    const gl = this.ctx.gl;
    const frame = pass.frame;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(program.handle);
    gl.uniform2f(program.u("uWorld"), frame.worldWidth, frame.worldHeight);
    gl.uniform1f(program.u("uPxPerWorld"), this.ctx.deviceWidth / Math.max(1, frame.worldWidth));
    gl.uniform1f(program.u("uGain"), trailAdditiveGain(frame.dtSeconds));
    gl.uniform1f(program.u("uRippleWidth"), MOMENTS.ripple.width);
    gl.uniform3fv(program.u("uColors"), COLORS);
    gl.uniform1fv(program.u("uAlphas"), ALPHAS);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.drawCount);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const gl = this.ctx?.gl;
    if (!gl) return;
    deleteProgram(gl, this.program);
    this.buffer?.dispose();
    if (this.vao) gl.deleteVertexArray(this.vao);
    this.program = null;
    this.buffer = null;
    this.vao = null;
  }

  // ---------------------------------------------------------------- events

  private ingest(frame: FrameInputs): void {
    const source = frame.source as (EventSource & object) | null;
    if (!source) return;
    const codec = source.codec;
    if (codec) {
      const seq = codec.snapshot.seq ?? -1;
      if (seq === this.lastSeq) return;
      // A restarted worker starts its seq again; accept and resync.
      this.lastSeq = seq;
      const list = codec.find("events.list");
      if (list) this.applyEvents(list, list.length);
      return;
    }
    const events = source.events;
    if (!events || events === this.lastEvents) return;
    this.lastEvents = events;
    this.applyEvents(events, events.length);
  }

  private applyEvents(list: ArrayLike<number>, length: number): void {
    for (let i = 0; i + 3 < length; i += 4) this.onEvent(list[i], list[i + 1], list[i + 2], list[i + 3]);
  }

  private onEvent(type: number, x: number, y: number, value: number): void {
    if (this.demo) this.demoLast[Math.round(type)] = { x, y, at: this.time };
    switch (Math.round(type)) {
      case EVENT.division:
        this.spawnRipple(x, y, value);
        return;
      case EVENT.predation:
        this.spawnPredation(x, y, value);
        return;
      case EVENT.speciation:
        this.spawnBloom(x, y, value);
        return;
      case EVENT.origin:
        this.spawnSpark(x, y);
        return;
      case EVENT.virusBurst:
        this.spawnVirusBurst(x, y, value);
        return;
      case EVENT.plasmidTransfer:
        this.spawnPlasmidThread(x, y, value);
        return;
      case EVENT.milestone:
        this.triggerSwell();
        return;
      case EVENT.volcanic:
        this.triggerVolcanic(value);
        return;
      default:
        return;
    }
  }

  private spawnRipple(x: number, y: number, size: number): void {
    if (this.newRipplesThisFrame >= MOMENTS.maxNewRipplesPerFrame) return;
    const spec = MOMENTS.ripple;
    const r = Number.isFinite(size) && size > 0 ? size : 3.7;
    const outer = Math.max(spec.minRadius * 2, r * spec.endScale);
    const inner = Math.max(spec.minRadius, r * spec.startScale);
    if (this.spawn(KIND.ripple, x, y, outer, inner / outer, spec.life, 1) >= 0) this.newRipplesThisFrame += 1;
  }

  private spawnPredation(x: number, y: number, size: number): void {
    const flash = MOMENTS.flash;
    const r = Number.isFinite(size) && size > 0 ? size : 3.7;
    this.spawn(KIND.flash, x, y, Math.max(flash.minRadius, r * flash.radiusScale), 0, flash.life, 1);
    const motes = MOMENTS.motes;
    const base = this.random() * Math.PI * 2;
    for (let k = 0; k < motes.count; k += 1) {
      const angle = base + (k / motes.count) * Math.PI * 2 + (this.random() - 0.5) * 0.8;
      const speed = motes.speed * (0.55 + this.random() * 0.7);
      const index = this.spawn(KIND.mote, x + Math.cos(angle) * r * 0.5, y + Math.sin(angle) * r * 0.5, motes.size, 0, motes.life * (0.7 + this.random() * 0.5), 0.7 + this.random() * 0.3);
      if (index < 0) break;
      this.vx[index] = Math.cos(angle) * speed;
      this.vy[index] = Math.sin(angle) * speed;
    }
  }

  private spawnVirusBurst(x: number, y: number, size: number): void {
    const ring = MOMENTS.virusRing;
    const r = Number.isFinite(size) && size > 0 ? size : 3.7;
    const outer = Math.max(ring.minRadius * 2, r * ring.endScale);
    this.spawn(KIND.virusRing, x, y, outer, Math.max(ring.minRadius, r * ring.startScale) / outer, ring.life, 1);
    const virions = MOMENTS.virions;
    const base = this.random() * Math.PI * 2;
    for (let k = 0; k < virions.count; k += 1) {
      const angle = base + (k / virions.count) * Math.PI * 2 + (this.random() - 0.5) * 0.5;
      const speed = virions.speed * (0.6 + this.random() * 0.8);
      const index = this.spawn(KIND.virion, x + Math.cos(angle) * r * 0.4, y + Math.sin(angle) * r * 0.4, virions.size, 0, virions.life * (0.7 + this.random() * 0.5), 0.75 + this.random() * 0.25);
      if (index < 0) break;
      this.vx[index] = Math.cos(angle) * speed;
      this.vy[index] = Math.sin(angle) * speed;
    }
  }

  private spawnPlasmidThread(x: number, y: number, packed: number): void {
    const spec = MOMENTS.plasmid;
    const dx = Math.floor(packed / 256) - 128;
    const dy = (Math.round(packed) % 256) - 128;
    for (let k = 0; k < spec.dots; k += 1) {
      const f = (k + 0.5) / spec.dots;
      // Dots light up in order from donor to recipient (later ones live a little longer).
      if (this.spawn(KIND.bridgeDot, x + dx * f, y + dy * f, spec.size, 0, spec.life * (0.75 + 0.35 * f), 1) < 0) break;
    }
  }

  private spawnBloom(x: number, y: number, size: number): void {
    const spec = MOMENTS.bloom;
    const r = Number.isFinite(size) && size > 0 ? size : 3.7;
    this.spawn(KIND.bloom, x, y, Math.max(spec.minRadius, r * spec.radiusScale), 0, spec.life, 1);
  }

  private spawnSpark(x: number, y: number): void {
    const spec = MOMENTS.spark;
    this.spawn(KIND.spark, x, y, spec.radius, 0, spec.life, 1);
  }

  private triggerSwell(): void {
    const s = MOMENTS.swell;
    const current = this.swellEnvelope();
    // Already rising or holding: keep it. Falling: rise again from the current level.
    if (this.swellAge < s.rise + s.hold) return;
    this.swellAge = s.rise * current;
  }

  private triggerVolcanic(durationTicks: number): void {
    const v = MOMENTS.volcanic;
    const seconds = Math.min(v.maxSeconds, Math.max(1.5, (Number.isFinite(durationTicks) ? durationTicks : 250) / 60));
    const active = this.shakeAge < this.shakeDuration;
    this.shakeDuration = active ? Math.max(this.shakeDuration - this.shakeAge, seconds) : seconds;
    this.shakeAge = active ? Math.min(this.shakeAge, v.attack) : 0;
    if (!active) this.shakePhase = this.random() * 100;
    this.warmthAge = 0;
  }

  /** Returns the pool index, or -1 when the kind is at its cap or the pool is full. */
  private spawn(kind: Kind, x: number, y: number, half: number, param: number, life: number, intensity: number): number {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return -1;
    if (this.kindLive[kind] >= this.kindCap[kind] || this.live >= MOMENTS.poolSize) return -1;
    const i = this.live;
    this.live += 1;
    this.kindLive[kind] += 1;
    const w = CALM_ZONE.widthFrac;
    const f = CALM_ZONE.featherFrac;
    const calm = 1 - smoothstep(w - f, w + f, x / this.worldWidth);
    this.kind[i] = kind;
    this.x[i] = x;
    this.y[i] = y;
    this.vx[i] = 0;
    this.vy[i] = 0;
    this.half[i] = half;
    this.param[i] = param;
    this.age[i] = 0;
    this.life[i] = Math.max(0.05, life);
    this.intensity[i] = intensity * (1 + MOMENTS.calmDim * calm);
    this.seed[i] = this.random();
    return i;
  }

  // ---------------------------------------------------------------- simulation

  private advance(dt: number): void {
    let i = 0;
    const drag = Math.exp(-2.2 * dt);
    while (i < this.live) {
      const age = this.age[i] + dt;
      if (age >= this.life[i]) {
        this.kindLive[this.kind[i]] -= 1;
        this.removeAt(i);
        continue;
      }
      this.age[i] = age;
      if (this.kind[i] === KIND.mote || this.kind[i] === KIND.virion) {
        this.x[i] += this.vx[i] * dt;
        this.y[i] += this.vy[i] * dt;
        this.vx[i] *= drag;
        this.vy[i] = this.vy[i] * drag - 1.2 * dt; // dissolved organics rise faintly
      }
      i += 1;
    }
  }

  private removeAt(i: number): void {
    const last = this.live - 1;
    if (i !== last) {
      this.kind[i] = this.kind[last];
      this.x[i] = this.x[last];
      this.y[i] = this.y[last];
      this.vx[i] = this.vx[last];
      this.vy[i] = this.vy[last];
      this.half[i] = this.half[last];
      this.param[i] = this.param[last];
      this.age[i] = this.age[last];
      this.life[i] = this.life[last];
      this.intensity[i] = this.intensity[last];
      this.seed[i] = this.seed[last];
    }
    this.live = last;
  }

  private swellEnvelope(): number {
    const s = MOMENTS.swell;
    const a = this.swellAge;
    if (!Number.isFinite(a)) return 0;
    if (a < s.rise) return smoothstep(0, 1, a / s.rise);
    if (a < s.rise + s.hold) return 1;
    const fall = (a - s.rise - s.hold) / s.fall;
    return fall >= 1 ? 0 : 1 - smoothstep(0, 1, fall);
  }

  private updateGlobals(dt: number): void {
    const globals = momentGlobalsFor(this.ctx);
    if (Number.isFinite(this.swellAge)) {
      this.swellAge += dt;
      const s = MOMENTS.swell;
      if (this.swellAge > s.rise + s.hold + s.fall) this.swellAge = Number.POSITIVE_INFINITY;
    }
    globals.swell = this.swellEnvelope();

    const v = MOMENTS.volcanic;
    globals.shakeX = 0;
    globals.shakeY = 0;
    if (Number.isFinite(this.shakeAge)) {
      this.shakeAge += dt;
      const total = this.shakeDuration + v.release;
      if (this.shakeAge >= total) {
        this.shakeAge = Number.POSITIVE_INFINITY;
      } else {
        const env = smoothstep(0, v.attack, this.shakeAge) * (1 - smoothstep(this.shakeDuration, total, this.shakeAge));
        // Low-frequency, smooth: two incommensurate sines per axis (a slow heave, not a jitter).
        const t = this.time + this.shakePhase;
        const [f1, f2] = v.shakeHz;
        const sx = 0.6 * Math.sin(t * f1 * 6.2832) + 0.4 * Math.sin(t * f2 * 6.2832 + 1.7);
        const sy = 0.6 * Math.sin(t * f2 * 6.2832 + 0.4) + 0.4 * Math.sin(t * f1 * 6.2832 + 2.9);
        const amp = Math.min(3, v.shakePx) * env;
        globals.shakeX = sx * amp;
        globals.shakeY = sy * amp;
      }
    }
    globals.warmth = 0;
    if (Number.isFinite(this.warmthAge)) {
      this.warmthAge += dt;
      if (this.warmthAge >= v.warmthSeconds) {
        this.warmthAge = Number.POSITIVE_INFINITY;
      } else {
        const w = this.warmthAge / v.warmthSeconds;
        globals.warmth = smoothstep(0, 0.15, w) * (1 - smoothstep(0.3, 1, w));
      }
    }
  }

  private pack(): void {
    const data = this.instanceData;
    for (let i = 0; i < this.live; i += 1) {
      const o = i * FLOATS;
      data[o] = this.x[i];
      data[o + 1] = this.y[i];
      data[o + 2] = this.half[i];
      data[o + 3] = this.age[i] / this.life[i];
      data[o + 4] = this.kind[i];
      data[o + 5] = this.intensity[i];
      data[o + 6] = this.seed[i];
      data[o + 7] = this.param[i];
    }
    this.drawCount = this.live;
    if (this.live > 0) this.buffer?.upload(data, this.live * FLOATS);
  }

  private random(): number {
    // xorshift32: renderer-local, never touches the sim's random stream.
    let s = this.rng;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    this.rng = s >>> 0;
    return this.rng / 4294967296;
  }

  // ---------------------------------------------------------------- demo (dev only)

  /** ?demoMoments=1: a steady trickle of synthetic events on real cells, for review. */
  private runDemo(frame: FrameInputs, dt: number): void {
    this.demoClock += dt;
    const t = this.demoClock;
    const next = this.demoNext;
    const out = this.demoEvents;
    out.length = 0;
    const pickCell = (): number => (frame.cellCount > 0 ? Math.floor(this.random() * frame.cellCount) : -1);
    const atCell = (type: number): void => {
      const i = pickCell();
      if (i >= 0) out.push(type, frame.cellX[i], frame.cellY[i], frame.cellRadius[i]);
    };
    if (t >= next.division) {
      atCell(EVENT.division);
      next.division = t + 0.12 + this.random() * 0.25;
    }
    if (t >= next.predation) {
      atCell(EVENT.predation);
      next.predation = t + 1.6 + this.random() * 1.8;
    }
    if (t >= next.speciation) {
      atCell(EVENT.speciation);
      next.speciation = t + 3 + this.random() * 2;
    }
    if (t >= next.origin) {
      const key = `${frame.worldWidth}x${frame.worldHeight}`;
      if (key !== this.demoPoreKey) {
        this.demoPoreKey = key;
        this.demoPores = generatePoreSites(CLASSIC_VENTS, frame.worldWidth, frame.worldHeight, 1);
      }
      if (this.demoPores.length > 0) {
        const pore = this.demoPores[Math.floor(this.random() * this.demoPores.length)];
        out.push(EVENT.origin, pore.x, pore.y, 3);
      }
      next.origin = t + 2.5 + this.random() * 2.5;
    }
    if (next.milestone.length > 0 && t >= next.milestone[0]) {
      next.milestone.shift();
      out.push(EVENT.milestone, -1, -1, 0);
    }
    if (next.volcanic.length > 0 && t >= next.volcanic[0]) {
      next.volcanic.shift();
      out.push(EVENT.volcanic, -1, -1, 360);
    }
    if (out.length > 0) this.applyEvents(out, out.length);
  }
}

const COLORS = new Float32Array([
  ...MOMENTS.ripple.rgb,
  ...MOMENTS.flash.rgb,
  ...MOMENTS.motes.rgb,
  ...MOMENTS.bloom.rgb,
  ...MOMENTS.spark.rgb,
  ...MOMENTS.virusRing.rgb,
  ...MOMENTS.virions.rgb,
  ...MOMENTS.plasmid.rgb
]);
const ALPHAS = new Float32Array([MOMENTS.ripple.alpha, MOMENTS.flash.alpha, MOMENTS.motes.alpha, MOMENTS.bloom.alpha, MOMENTS.spark.alpha, MOMENTS.virusRing.alpha, MOMENTS.virions.alpha, MOMENTS.plasmid.alpha]);
