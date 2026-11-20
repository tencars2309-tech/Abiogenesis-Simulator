// Baked terrain maps for the terrarium look.
//
// Everything the terrain, water and plume shaders need to know about a place but
// that is too expensive to work out per pixel (which rock it is, how much sky it
// sees, where the smokers' light falls, where the crust is cracked) is computed
// once per world size on the terrain's own grid and uploaded as two small RGBA8
// textures plus one 1-D line texture. The shaders then pay three texture fetches
// instead of loops over vents and seeps.
//
//   material  R sulfide weight (smoker mound, dead stack)
//             G carbonate weight (alkaline terrace, flange, right wall)
//             B light from above: in water the sky transmission (Terrain.skyGrid: 1 in open
//               water, dim under rock); in rock the sky over that column's top surface,
//               fading with depth below it (so a ledge is lit from its top down, smoothly)
//             A warm fissure zone (hot cracks near smokers and warm seeps)
//   light     RG warm light vector toward the smokers, 0.5 + 0.5 * v (|v| = strength);
//                in open water it is the light at that point (it lights the smoke),
//                in rock the light at the nearest surface point
//             B  openness: how much open, sky-lit water is around (about 0.5 on a flat
//                seabed in open water, low in corners, under ledges and in the cave:
//                ambient light and contact shadow)
//             A  cool fissure zone (cold seeps and diffuse bands)
//   line      R seabed height / world height, G sediment depth / world height
//
// CPU only: each layer that needs a map uploads its own texture, so context loss
// and disposal stay local to the layer.
import type { EnvironmentVentSpec } from "../variants/deepSeaVentVisuals/environment";
import { TERRARIUM_BOTTOM_SEEPS, TERRARIUM_EMITTERS } from "../world/terrariumGeometry";
import { geometryTerrain, geometryVentBaseY, geometryVentChemistry, geometryVentMouthY, geometryVentSpecs, type Terrain } from "../world/worldGeometry";
import { TERRAIN_BAKE } from "./tokens";

export type TerrainMaps = {
  key: string;
  terrain: Terrain;
  cols: number;
  rows: number;
  cell: number;
  material: Uint8Array;
  light: Uint8Array;
  lineSamples: number;
  /** World px covered by the line texture's texel centres (for the sampling uniform). */
  lineSpan: number;
  line: Float32Array;
};

let cached: TerrainMaps | null = null;

/** Maps for the variant's solid terrain, or null where the world has only a floor height. The last world size is cached. */
export function terrainMapsFor(variant: string, width: number, height: number): TerrainMaps | null {
  const terrain = geometryTerrain(variant, width, height);
  if (!terrain) return null;
  const key = `${variant}:${terrain.worldWidth}x${terrain.worldHeight}`;
  if (cached && cached.key === key && cached.terrain === terrain) return cached;
  cached = bake(key, terrain, variant);
  return cached;
}

/** A lamp's light is followed out to this many radii (it has faded to nothing there). */
const LAMP_REACH = 3.2;

type Source = { ax: number; ay: number; bx: number; by: number; radius: number; strength: number };

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function segmentDistance(px: number, py: number, s: Source, yStretch: number): number {
  const abx = s.bx - s.ax;
  const aby = s.by - s.ay;
  const t = clamp(((px - s.ax) * abx + (py - s.ay) * aby) / Math.max(1e-6, abx * abx + aby * aby), 0, 1);
  const dx = px - (s.ax + abx * t);
  let dy = py - (s.ay + aby * t);
  // Cracks run down into the crust: distances below the source count for less.
  if (dy > 0) dy *= yStretch;
  return Math.sqrt(dx * dx + dy * dy);
}

function bake(key: string, terrain: Terrain, variant: string): TerrainMaps {
  const { cols, rows, cell, rockSdf, skyGrid } = terrain;
  const W = terrain.worldWidth;
  const H = terrain.worldHeight;
  const count = cols * rows;
  const material = new Uint8Array(count * 4);
  const light = new Uint8Array(count * 4);
  const specs = geometryVentSpecs(variant);

  // ---- sources
  type Lamp = { x: number; y: number; radius: number; strength: number };
  const lamps: Lamp[] = [];
  const smokers: Array<{ x: number; reach: number; strength: number; top: number }> = [];
  const warm: Source[] = [];
  const cool: Source[] = [];
  specs.forEach((vent: EnvironmentVentSpec, index: number) => {
    const chemistry = geometryVentChemistry(variant, index);
    if (chemistry.kind !== "smoker") return;
    const baseX = vent.x * W;
    const baseY = geometryVentBaseY(variant, vent, W, H);
    const mouthY = geometryVentMouthY(variant, vent, W, H);
    const glow = Math.max(0.35, chemistry.glow) * Math.min(1.2, 0.5 + vent.activity * 0.5);
    lamps.push({ x: baseX + vent.lean * W, y: mouthY, radius: TERRAIN_BAKE.mouthLightRadius * W, strength: glow });
    lamps.push({ x: baseX, y: baseY - 4, radius: TERRAIN_BAKE.baseLightRadius * W, strength: glow * TERRAIN_BAKE.baseLightStrength });
    // Staining stops a little above the chimney's own height (the cave smoker must not stain the awning).
    smokers.push({ x: baseX, reach: TERRAIN_BAKE.sulfideReach * W * (0.7 + vent.height * 2.2), strength: 0.75 + 0.25 * glow, top: baseY - (vent.height * 1.15 + 0.02) * H });
    warm.push({ ax: baseX - vent.radius * W, ay: baseY, bx: baseX + vent.radius * W, by: baseY, radius: TERRAIN_BAKE.fissureReach * W, strength: glow });
  });
  for (const seep of TERRARIUM_BOTTOM_SEEPS) {
    const ax = seep.x * W;
    const bx = (seep.x2 ?? seep.x) * W;
    const source: Source = { ax, ay: terrain.floorY(ax), bx, by: terrain.floorY(bx), radius: TERRAIN_BAKE.fissureReach * W, strength: 1 };
    const cold = seep.id.startsWith("cold");
    if (seep.kind === "diffuseSeepBand") {
      source.strength = TERRAIN_BAKE.diffuseFissureStrength;
      cool.push(source);
    } else if (cold) {
      cool.push(source);
    } else {
      source.strength = seep.kind === "microSeep" ? 0.8 : 1;
      warm.push(source);
    }
  }
  for (const emitter of TERRARIUM_EMITTERS) {
    if (emitter.kind !== "microStack") continue;
    const x = emitter.x * W;
    warm.push({ ax: x, ay: terrain.floorY(x), bx: x, by: terrain.floorY(x), radius: TERRAIN_BAKE.fissureReach * W * 0.7, strength: 0.8 });
  }

  // ---- openness: box-blurred sky-lit water fraction (separable running sums).
  const solid = new Float32Array(count);
  for (let i = 0; i < count; i += 1) solid[i] = rockSdf[i] < 0 ? 0 : skyGrid[i];
  const scratch = new Float32Array(count);
  const radius = Math.max(1, Math.round((TERRAIN_BAKE.opennessRadius * W) / cell));
  const span = radius * 2 + 1;
  for (let j = 0; j < rows; j += 1) {
    const row = j * cols;
    let sum = 0;
    for (let i = -radius; i <= radius; i += 1) sum += solid[row + clamp(i, 0, cols - 1)];
    for (let i = 0; i < cols; i += 1) {
      scratch[row + i] = sum / span;
      sum += solid[row + Math.min(cols - 1, i + radius + 1)] - solid[row + Math.max(0, i - radius)];
    }
  }
  const enclosure = new Float32Array(count);
  for (let i = 0; i < cols; i += 1) {
    let sum = 0;
    for (let j = -radius; j <= radius; j += 1) sum += scratch[clamp(j, 0, rows - 1) * cols + i];
    for (let j = 0; j < rows; j += 1) {
      enclosure[j * cols + i] = sum / span;
      sum += scratch[Math.min(rows - 1, j + radius + 1) * cols + i] - scratch[Math.max(0, j - radius) * cols + i];
    }
  }

  // ---- light from above inside the rock: per column, the sky over the top surface fading downward.
  const sunDepth = TERRAIN_BAKE.sunDepth * W;
  const skyLit = new Float32Array(count);
  for (let i = 0; i < cols; i += 1) {
    let above = 1;
    let depthIn = 0;
    for (let j = 0; j < rows; j += 1) {
      const index = j * cols + i;
      if (rockSdf[index] >= 0) {
        above = skyGrid[index];
        depthIn = 0;
        skyLit[index] = above;
      } else {
        depthIn += cell;
        skyLit[index] = above * Math.exp(-depthIn / sunDepth);
      }
    }
  }

  const sample = (gx: number, gy: number): number => {
    const x = clamp(gx, 0, cols - 1.001);
    const y = clamp(gy, 0, rows - 1.001);
    const i = Math.floor(x);
    const j = Math.floor(y);
    const tx = x - i;
    const ty = y - j;
    const index = j * cols + i;
    const top = rockSdf[index] + (rockSdf[index + 1] - rockSdf[index]) * tx;
    const bottom = rockSdf[index + cols] + (rockSdf[index + cols + 1] - rockSdf[index + cols]) * tx;
    return top + (bottom - top) * ty;
  };

  // Each source writes only the grid nodes it can reach (its bounding box), so the bake
  // costs the sum of the sources' areas, not sources x nodes.
  const column = (x: number): number => clamp(Math.round(x / cell), 0, cols - 1);
  const rowOf = (y: number): number => clamp(Math.round(y / cell), 0, rows - 1);

  // ---- sulfide: staining spreads from each smoker along the mound.
  const sulfideField = new Float32Array(count);
  for (const smoker of smokers) {
    const j0 = rowOf(smoker.top - 0.03 * H);
    for (let i = column(smoker.x - smoker.reach * 3), i1 = column(smoker.x + smoker.reach * 3); i <= i1; i += 1) {
      const dx = (i * cell - smoker.x) / smoker.reach;
      const across = smoker.strength * Math.exp(-dx * dx);
      for (let j = j0; j < rows; j += 1) {
        const w = across * smoothstep(smoker.top - 0.03 * H, smoker.top + 0.03 * H, j * cell);
        const index = j * cols + i;
        if (w > sulfideField[index]) sulfideField[index] = w;
      }
    }
  }

  // ---- fissure zones around seeps and smoker feet.
  const zone = (sources: readonly Source[]): Float32Array => {
    const field = new Float32Array(count);
    const stretch = TERRAIN_BAKE.fissureDepthStretch;
    for (const source of sources) {
      const reach = source.radius * 3;
      const i1 = column(Math.max(source.ax, source.bx) + reach);
      const j0 = rowOf(Math.min(source.ay, source.by) - reach);
      const j1 = rowOf(Math.max(source.ay, source.by) + reach / stretch);
      for (let j = j0; j <= j1; j += 1) {
        for (let i = column(Math.min(source.ax, source.bx) - reach); i <= i1; i += 1) {
          const q = segmentDistance(i * cell, j * cell, source, stretch) / source.radius;
          const w = source.strength * Math.exp(-q * q);
          const index = j * cols + i;
          if (w > field[index]) field[index] = w;
        }
      }
    }
    return field;
  };
  const warmField = zone(warm);
  const coolField = zone(cool);

  // ---- warm light. Rock nodes take the light of the surface above them (the point one
  // step out along the normal); open water takes its own, which is what lights the smoke.
  const lightBand = TERRAIN_BAKE.lightBand * W;
  const lightX = new Float32Array(count);
  const lightY = new Float32Array(count);
  for (const lamp of lamps) {
    const reach = lamp.radius * LAMP_REACH;
    const i0 = column(lamp.x - reach - lightBand);
    const i1 = column(lamp.x + reach + lightBand);
    const j1 = rowOf(lamp.y + reach + lightBand);
    for (let j = rowOf(lamp.y - reach - lightBand); j <= j1; j += 1) {
      for (let i = i0; i <= i1; i += 1) {
        const index = j * cols + i;
        const d = rockSdf[index];
        if (-d >= lightBand) continue;
        let sx = i * cell;
        let sy = j * cell;
        if (d <= cell * 1.5) {
          let nrmX = sample(i + 1, j) - sample(i - 1, j);
          let nrmY = sample(i, j + 1) - sample(i, j - 1);
          const nrmLength = Math.sqrt(nrmX * nrmX + nrmY * nrmY);
          if (nrmLength > 1e-5) {
            nrmX /= nrmLength;
            nrmY /= nrmLength;
          } else {
            nrmX = 0;
            nrmY = -1;
          }
          const lift = Math.max(0, -d) + cell * 1.5;
          sx = clamp(sx + nrmX * lift, 0, W);
          sy = clamp(sy + nrmY * lift, 0, H);
        }
        const dx = lamp.x - sx;
        const dy = lamp.y - sy;
        const squared = dx * dx + dy * dy;
        if (squared > reach * reach) continue;
        const distance = Math.sqrt(squared);
        // Coarse march on the nearest grid nodes: this is soft light, not a hard shadow.
        const steps = Math.max(1, Math.ceil(distance / (cell * 4)));
        const stepX = dx / (steps * cell);
        const stepY = dy / (steps * cell);
        let gx = sx / cell + 0.5;
        let gy = sy / cell + 0.5;
        let open = 1;
        for (let k = 1; k < steps && open > 0.02; k += 1) {
          gx += stepX;
          gy += stepY;
          const rock = rockSdf[(gy | 0) * cols + (gx | 0)];
          if (rock < 0) open *= Math.max(0, 1 + rock / (cell * 2));
        }
        if (open <= 0.02) continue;
        const q = distance / lamp.radius;
        // Fades to nothing at the reach, so the cut-off never shows as an arc in the water.
        const power = ((lamp.strength * open) / (1 + q * q)) * (1 - smoothstep(reach * 0.45, reach, distance));
        const inverse = power / Math.max(1e-3, distance);
        lightX[index] += dx * inverse;
        lightY[index] += dy * inverse;
      }
    }
  }

  // ---- pack.
  const carbonateFade = TERRAIN_BAKE.carbonateDepth * H;
  const sulfideFade = TERRAIN_BAKE.sulfideDepth * H;
  for (let j = 0; j < rows; j += 1) {
    const ny = (j * cell) / H;
    // Carbonate: the terrace, its edge reaching over the trench, the flange and the right wall.
    const edge = 0.7 - 0.085 * smoothstep(0.8, 0.7, ny);
    for (let i = 0; i < cols; i += 1) {
      const index = j * cols + i;
      const o = index * 4;
      const inside = Math.max(0, -rockSdf[index]);
      // Staining and crust fade into the rock below the surface.
      const sulfide = sulfideField[index] * (0.3 + 0.7 * Math.exp(-inside / sulfideFade));
      const carbonate = smoothstep(edge, edge + 0.05, (i * cell) / W) * (0.35 + 0.65 * Math.exp(-inside / carbonateFade));
      let lx = lightX[index];
      let ly = lightY[index];
      const magnitude = Math.sqrt(lx * lx + ly * ly);
      if (magnitude > 1) {
        lx /= magnitude;
        ly /= magnitude;
      }
      material[o] = Math.round(clamp(sulfide, 0, 1) * 255);
      material[o + 1] = Math.round(clamp(carbonate, 0, 1) * 255);
      material[o + 2] = Math.round(clamp(skyLit[index], 0, 1) * 255);
      material[o + 3] = Math.round(clamp(warmField[index], 0, 1) * 255);
      light[o] = Math.round((0.5 + 0.5 * lx) * 255);
      light[o + 1] = Math.round((0.5 + 0.5 * ly) * 255);
      light[o + 2] = Math.round(clamp(enclosure[index], 0, 1) * 255);
      light[o + 3] = Math.round(clamp(coolField[index], 0, 1) * 255);
    }
  }

  const lineSamples = Math.min(2048, Math.max(2, Math.ceil(W)));
  const line = new Float32Array(lineSamples * 2);
  for (let i = 0; i < lineSamples; i += 1) {
    const x = (i / (lineSamples - 1)) * W;
    line[i * 2] = terrain.floorY(x) / H;
    line[i * 2 + 1] = terrain.sedimentDepth(x) / H;
  }
  return { key, terrain, cols, rows, cell, material, light, lineSamples, lineSpan: (W * lineSamples) / (lineSamples - 1), line };
}
