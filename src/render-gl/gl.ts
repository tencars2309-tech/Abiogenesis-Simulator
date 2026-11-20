// Tiny WebGL2 helper (WP-20): programs with readable errors, buffers/VAOs,
// render targets, ping-pong pairs and the attribute-less full-screen triangle.
// No dependencies; deliberately thin so layer code stays explicit.

export type GL = WebGL2RenderingContext;

export class GlError extends Error {}

// ---------------------------------------------------------------- programs

export type Program = {
  readonly name: string;
  readonly handle: WebGLProgram;
  /** Cached uniform location (null if the uniform was optimised away). */
  u(name: string): WebGLUniformLocation | null;
};

function numberedSource(source: string, errorLog: string): string {
  const lines = source.split("\n");
  const wanted = new Set<number>();
  for (const match of errorLog.matchAll(/ERROR:\s*\d+:(\d+)/g)) {
    const line = Number(match[1]);
    for (let k = line - 2; k <= line + 2; k += 1) wanted.add(k);
  }
  return lines
    .map((text, index) => ({ text, line: index + 1 }))
    .filter(({ line }) => wanted.size === 0 || wanted.has(line))
    .map(({ text, line }) => `${String(line).padStart(4)}| ${text}`)
    .join("\n");
}

function compile(gl: GL, type: number, source: string, label: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new GlError(`[${label}] createShader failed (context lost?)`);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    const log = gl.getShaderInfoLog(shader) ?? "(no log)";
    gl.deleteShader(shader);
    throw new GlError(`[${label}] ${type === gl.VERTEX_SHADER ? "vertex" : "fragment"} shader failed to compile:\n${log}\n${numberedSource(source, log)}`);
  }
  return shader;
}

/**
 * Compile and link a program. `transformFeedback` names vertex outputs captured
 * with SEPARATE_ATTRIBS (one buffer per varying).
 */
export function createProgram(gl: GL, name: string, vertexSource: string, fragmentSource: string, transformFeedback?: string[]): Program {
  const vs = compile(gl, gl.VERTEX_SHADER, vertexSource, name);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fragmentSource, name);
  const handle = gl.createProgram();
  if (!handle) throw new GlError(`[${name}] createProgram failed (context lost?)`);
  gl.attachShader(handle, vs);
  gl.attachShader(handle, fs);
  if (transformFeedback) gl.transformFeedbackVaryings(handle, transformFeedback, gl.SEPARATE_ATTRIBS);
  gl.linkProgram(handle);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(handle, gl.LINK_STATUS) && !gl.isContextLost()) {
    const log = gl.getProgramInfoLog(handle) ?? "(no log)";
    gl.deleteProgram(handle);
    throw new GlError(`[${name}] program failed to link:\n${log}`);
  }
  const cache = new Map<string, WebGLUniformLocation | null>();
  return {
    name,
    handle,
    u(uniform: string) {
      let location = cache.get(uniform);
      if (location === undefined) {
        location = gl.getUniformLocation(handle, uniform);
        cache.set(uniform, location);
      }
      return location;
    }
  };
}

export function deleteProgram(gl: GL, program: Program | null): void {
  if (program) gl.deleteProgram(program.handle);
}

// ---------------------------------------------------------------- buffers & VAOs

export function createBuffer(gl: GL, target: number, dataOrSize: ArrayBufferView | number, usage: number = gl.STATIC_DRAW): WebGLBuffer {
  const buffer = gl.createBuffer();
  if (!buffer) throw new GlError("createBuffer failed (context lost?)");
  gl.bindBuffer(target, buffer);
  if (typeof dataOrSize === "number") gl.bufferData(target, dataOrSize, usage);
  else gl.bufferData(target, dataOrSize as unknown as BufferSource, usage);
  gl.bindBuffer(target, null);
  return buffer;
}

/** A growable dynamic vertex buffer for per-frame instance data. */
export class DynamicBuffer {
  readonly buffer: WebGLBuffer;
  private capacityBytes = 0;
  constructor(private readonly gl: GL, initialBytes = 4096) {
    this.buffer = createBuffer(gl, gl.ARRAY_BUFFER, initialBytes, gl.DYNAMIC_DRAW);
    this.capacityBytes = initialBytes;
  }
  /** Upload `view` (whole or the first `length` elements); reallocates on growth only. */
  upload(view: Float32Array, length = view.length): void {
    const gl = this.gl;
    const bytes = length * 4;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    if (bytes > this.capacityBytes) {
      let next = Math.max(4096, this.capacityBytes);
      while (next < bytes) next *= 2;
      gl.bufferData(gl.ARRAY_BUFFER, next, gl.DYNAMIC_DRAW);
      this.capacityBytes = next;
    }
    if (bytes > 0) gl.bufferSubData(gl.ARRAY_BUFFER, 0, view, 0, length);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }
  dispose(): void {
    this.gl.deleteBuffer(this.buffer);
  }
}

export type AttributeSpec = {
  location: number;
  size: number;
  /** Byte stride of the interleaved record (0 = tightly packed). */
  stride?: number;
  offset?: number;
  /** 1 = per instance. */
  divisor?: number;
  type?: number;
};

export function createVertexArray(gl: GL, bindings: Array<{ buffer: WebGLBuffer; attributes: AttributeSpec[] }>, indexBuffer?: WebGLBuffer): WebGLVertexArrayObject {
  const vao = gl.createVertexArray();
  if (!vao) throw new GlError("createVertexArray failed (context lost?)");
  gl.bindVertexArray(vao);
  for (const binding of bindings) {
    gl.bindBuffer(gl.ARRAY_BUFFER, binding.buffer);
    for (const attribute of binding.attributes) {
      gl.enableVertexAttribArray(attribute.location);
      gl.vertexAttribPointer(attribute.location, attribute.size, attribute.type ?? gl.FLOAT, false, attribute.stride ?? 0, attribute.offset ?? 0);
      if (attribute.divisor) gl.vertexAttribDivisor(attribute.location, attribute.divisor);
    }
  }
  if (indexBuffer) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  return vao;
}

// ---------------------------------------------------------------- textures & targets

export type TextureFormat = { internalFormat: number; format: number; type: number; label: string };

export function rgba8(gl: GL): TextureFormat {
  return { internalFormat: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, label: "RGBA8" };
}

export function rgba16f(gl: GL): TextureFormat {
  return { internalFormat: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT, label: "RGBA16F" };
}

export function createTexture(gl: GL, width: number, height: number, format: TextureFormat, filter: number = gl.LINEAR, wrap: number = gl.CLAMP_TO_EDGE): WebGLTexture {
  const texture = gl.createTexture();
  if (!texture) throw new GlError("createTexture failed (context lost?)");
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, format.internalFormat, width, height, 0, format.format, format.type, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return texture;
}

export type RenderTarget = {
  readonly label: string;
  framebuffer: WebGLFramebuffer;
  texture: WebGLTexture;
  width: number;
  height: number;
  format: TextureFormat;
};

/** `filter` is the texture's min/mag filter when sampled (LINEAR by default; NEAREST for chunky upscales). */
export function createRenderTarget(gl: GL, label: string, width: number, height: number, format: TextureFormat, filter: number = gl.LINEAR): RenderTarget {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const texture = createTexture(gl, w, h, format, filter);
  const framebuffer = gl.createFramebuffer();
  if (!framebuffer) throw new GlError(`[${label}] createFramebuffer failed (context lost?)`);
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteFramebuffer(framebuffer);
    gl.deleteTexture(texture);
    throw new GlError(`[${label}] ${format.label} ${w}x${h} framebuffer incomplete (0x${status.toString(16)})`);
  }
  return { label, framebuffer, texture, width: w, height: h, format };
}

export function deleteRenderTarget(gl: GL, target: RenderTarget | null): void {
  if (!target) return;
  gl.deleteFramebuffer(target.framebuffer);
  gl.deleteTexture(target.texture);
}

export function bindTarget(gl: GL, target: RenderTarget | null, screenWidth = 0, screenHeight = 0): void {
  gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.framebuffer : null);
  if (target) gl.viewport(0, 0, target.width, target.height);
  else gl.viewport(0, 0, screenWidth, screenHeight);
}

/** Two targets that swap roles each frame (read = last frame, write = this frame). */
export class PingPong {
  constructor(public read: RenderTarget, public write: RenderTarget) {}
  swap(): void {
    const t = this.read;
    this.read = this.write;
    this.write = t;
  }
}

export function bindTexture(gl: GL, unit: number, texture: WebGLTexture | null, location: WebGLUniformLocation | null): void {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  if (location) gl.uniform1i(location, unit);
}

// ---------------------------------------------------------------- full-screen triangle

/** Vertex shader for an attribute-less full-screen triangle; outputs vUv in 0-1. */
export const FULLSCREEN_VS = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export class FullscreenTriangle {
  private readonly vao: WebGLVertexArrayObject;
  constructor(private readonly gl: GL) {
    const vao = gl.createVertexArray();
    if (!vao) throw new GlError("createVertexArray failed (context lost?)");
    this.vao = vao;
  }
  draw(): void {
    this.gl.bindVertexArray(this.vao);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
    this.gl.bindVertexArray(null);
  }
  dispose(): void {
    this.gl.deleteVertexArray(this.vao);
  }
}

// ---------------------------------------------------------------- shared GLSL

/** World px -> clip space, y down. Needs `uniform vec2 uWorld;`. */
export const GLSL_WORLD_TO_CLIP = `
vec4 worldToClip(vec2 p) {
  vec2 n = p / uWorld;
  return vec4(n.x * 2.0 - 1.0, 1.0 - n.y * 2.0, 0.0, 1.0);
}`;

/**
 * World px -> clip space through a view (the magnifier): points move away from the view
 * centre by its zoom. Needs `uniform vec2 uWorld;`; declares `uniform vec3 uView;`
 * (centre x, centre y, zoom), which must be set on every draw (IDENTITY_VIEW normally).
 */
export const GLSL_VIEW_WORLD_TO_CLIP = `
uniform vec3 uView;
vec4 worldToClip(vec2 p) {
  vec2 n = ((p - uView.xy) * uView.z + uView.xy) / uWorld;
  return vec4(n.x * 2.0 - 1.0, 1.0 - n.y * 2.0, 0.0, 1.0);
}`;

/** A magnifier view: centre in world px and zoom. */
export type LensView = { readonly x: number; readonly y: number; readonly zoom: number };
export const IDENTITY_VIEW: LensView = { x: 0, y: 0, zoom: 1 };

export const GLSL_NOISE = `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float valueNoise(vec2 p) {
  vec2 i = floor(p);
  // p - i, not fract(p): if the compiler evaluates the argument twice with different rounding,
  // floor and fract can disagree at exact lattice lines and draw one-pixel seams.
  vec2 f = p - i;
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += amp * valueNoise(p);
    p = p * 2.03 + vec2(17.1, 9.7);
    amp *= 0.5;
  }
  return sum;
}`;
