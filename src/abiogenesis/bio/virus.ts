// Evolution v4 viruses (docs/EVOLUTION_V4_PLAN.md, 2a): "kill the winner".
//
// A strain is a density field on a coarse grid with a host key. It infects cells whose surface
// receptor (the 16-bit `receptor` every cell already carries and that drifts a bit at a time)
// is within a few bits of its key; the closer, the likelier. An infected cell stops dividing
// and after a latent period bursts: it dies, its body becomes detritus, and the strain's
// density is deposited where it was. New strains arise on the commonest receptor in the world,
// and now and then a burst releases a mutant keyed to the host it just killed. So the more
// common a lineage's surface, the harder viruses hit it, and lineages escape by drifting their
// receptors (resistance is evolved, never granted). Viruses do not touch the main random
// stream: they draw from their own (VirusState.rng).

import type { Protocell } from "../state";

export const VIRUS = {
  /** Grid spacing (world px). */
  cell: 16,
  maxStrains: 8,
  /** Fraction of density lost per tick (half-life ~170 ticks). */
  decay: 0.004,
  /** Share exchanged with each of the 4 neighbours per grid update. */
  diffusion: 0.12,
  /** Ticks between grid updates (decay and diffusion are applied for the whole interval). */
  updateEvery: 4,
  /** Ticks between a cell's infection checks (staggered by id). */
  checkEvery: 4,
  /** Density released by one burst (spread over 3x3 nodes). */
  burst: 1,
  /** Infection weight by receptor-key mismatch in bits: 0, 1, 2, 3; more bits do not infect. */
  match: [1, 0.45, 0.12, 0.03] as readonly number[],
  /** A new strain needs at least this many cells in the world. */
  originMinCells: 300,
  /** Chance per burst that the virions released are a new strain keyed to this host. */
  mutantChance: 0.06,
  /** A strain whose total density falls below this is gone. */
  extinctBelow: 0.002
} as const;

export type VirusStrain = { id: number; key: number; born: number; kills: number };

export type VirusState = {
  rng: number;
  nextId: number;
  width: number;
  height: number;
  /** Strain per slot (null = free). */
  strains: Array<VirusStrain | null>;
  /** Density grid per slot (row-major, width x height); null for a free slot. */
  fields: Array<number[] | null>;
};

export function createVirusState(seed: number, worldWidth: number, worldHeight: number): VirusState {
  const width = Math.max(2, Math.ceil(worldWidth / VIRUS.cell));
  const height = Math.max(2, Math.ceil(worldHeight / VIRUS.cell));
  return { rng: ((seed ^ 0x5172a5) >>> 0) || 1, nextId: 1, width, height, strains: new Array(VIRUS.maxStrains).fill(null), fields: new Array(VIRUS.maxStrains).fill(null) };
}

export function virusRandom(state: VirusState): number {
  state.rng = (state.rng + 0x6d2b79f5) >>> 0;
  let value = state.rng;
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return ((value ^ (value >>> 14)) >>> 0) / 0x100000000;
}

export function bitsApart(a: number, b: number): number {
  let x = (a ^ b) & 0xffff;
  let count = 0;
  while (x) {
    x &= x - 1;
    count += 1;
  }
  return count;
}

export function matchWeight(receptor: number, key: number): number {
  const bits = bitsApart(receptor, key);
  return bits < VIRUS.match.length ? VIRUS.match[bits] : 0;
}

function nodeIndex(state: VirusState, x: number, y: number): number {
  const gx = Math.max(0, Math.min(state.width - 1, Math.floor(x / VIRUS.cell)));
  const gy = Math.max(0, Math.min(state.height - 1, Math.floor(y / VIRUS.cell)));
  return gy * state.width + gx;
}

export function densityAt(state: VirusState, slot: number, x: number, y: number): number {
  const field = state.fields[slot];
  return field ? field[nodeIndex(state, x, y)] : 0;
}

/** Add `amount` of a strain around (x, y): half on the node, half on its 8 neighbours. */
export function deposit(state: VirusState, slot: number, x: number, y: number, amount: number): void {
  const field = state.fields[slot];
  if (!field) return;
  const gx = Math.max(0, Math.min(state.width - 1, Math.floor(x / VIRUS.cell)));
  const gy = Math.max(0, Math.min(state.height - 1, Math.floor(y / VIRUS.cell)));
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const nx = gx + dx;
      const ny = gy + dy;
      if (nx < 0 || ny < 0 || nx >= state.width || ny >= state.height) continue;
      field[ny * state.width + nx] += amount * (dx === 0 && dy === 0 ? 0.5 : 0.0625);
    }
  }
}

function freeSlot(state: VirusState): number {
  return state.strains.findIndex((strain) => strain === null);
}

export function addStrain(state: VirusState, key: number, tick: number): number {
  const slot = freeSlot(state);
  if (slot < 0) return -1;
  state.strains[slot] = { id: state.nextId++, key: key & 0xffff, born: tick, kills: 0 };
  state.fields[slot] = new Array(state.width * state.height).fill(0);
  return slot;
}

/** Decay and diffusion for `ticks` ticks; strains that faded out free their slot. Returns strains alive. */
export function stepVirusFields(state: VirusState, ticks: number, scratch: number[]): number {
  const keep = Math.pow(1 - VIRUS.decay, ticks);
  const a = Math.min(0.2, VIRUS.diffusion);
  const w = state.width;
  const h = state.height;
  let alive = 0;
  for (let slot = 0; slot < state.fields.length; slot += 1) {
    const field = state.fields[slot];
    if (!field) continue;
    if (scratch.length !== field.length) scratch.length = field.length;
    let total = 0;
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const i = y * w + x;
        const here = field[i];
        const left = x > 0 ? field[i - 1] : here;
        const right = x < w - 1 ? field[i + 1] : here;
        const up = y > 0 ? field[i - w] : here;
        const down = y < h - 1 ? field[i + w] : here;
        const next = (here + a * (left + right + up + down - 4 * here)) * keep;
        scratch[i] = next;
        total += next;
      }
    }
    for (let i = 0; i < field.length; i += 1) field[i] = scratch[i];
    if (total < VIRUS.extinctBelow) {
      state.strains[slot] = null;
      state.fields[slot] = null;
    } else {
      alive += 1;
    }
  }
  return alive;
}

/**
 * Infection chance weight for a cell here: sum over strains of density x receptor match, and
 * the strain to infect with (picked by weight; uses the virus stream only when there is any).
 */
const WEIGHTS = new Float64Array(VIRUS.maxStrains);

export function exposure(state: VirusState, x: number, y: number, receptor: number): { weight: number; slot: number } {
  let weight = 0;
  let count = 0;
  let only = -1;
  const index = nodeIndex(state, x, y);
  for (let slot = 0; slot < state.strains.length; slot += 1) {
    WEIGHTS[slot] = 0;
    const strain = state.strains[slot];
    const field = state.fields[slot];
    if (!strain || !field) continue;
    const density = field[index];
    if (!(density > 0)) continue;
    const m = matchWeight(receptor, strain.key);
    if (m <= 0) continue;
    WEIGHTS[slot] = density * m;
    weight += WEIGHTS[slot];
    count += 1;
    only = slot;
  }
  if (weight <= 0) return { weight: 0, slot: -1 };
  if (count === 1) return { weight, slot: only };
  let roll = virusRandom(state) * weight;
  let picked = only;
  for (let slot = 0; slot < state.strains.length; slot += 1) {
    if (WEIGHTS[slot] <= 0) continue;
    picked = slot;
    roll -= WEIGHTS[slot];
    if (roll <= 0) break;
  }
  return { weight, slot: picked };
}

/** The most common receptor among `cells` and one cell that carries it (for a new strain). */
export function commonestReceptor(cells: readonly Protocell[]): { receptor: number; cell: Protocell } | null {
  const counts = new Map<number, number>();
  let bestReceptor = -1;
  let bestCount = 0;
  for (const cell of cells) {
    const receptor = (cell.receptor ?? 0) & 0xffff;
    const count = (counts.get(receptor) ?? 0) + 1;
    counts.set(receptor, count);
    if (count > bestCount) {
      bestCount = count;
      bestReceptor = receptor;
    }
  }
  if (bestReceptor < 0) return null;
  const carrier = cells.find((cell) => ((cell.receptor ?? 0) & 0xffff) === bestReceptor)!;
  return { receptor: bestReceptor, cell: carrier };
}

/** Restore a saved virus state (absent in older saves and in classic worlds). */
export function normalizeVirusState(input: unknown, worldWidth: number, worldHeight: number): VirusState | undefined {
  if (!input || typeof input !== "object") return undefined;
  const raw = input as Record<string, unknown>;
  const fresh = createVirusState(typeof raw.rng === "number" ? raw.rng : 1, worldWidth, worldHeight);
  fresh.rng = typeof raw.rng === "number" && Number.isFinite(raw.rng) ? raw.rng >>> 0 || 1 : fresh.rng;
  fresh.nextId = typeof raw.nextId === "number" && Number.isFinite(raw.nextId) ? Math.max(1, Math.floor(raw.nextId)) : 1;
  const size = fresh.width * fresh.height;
  if (raw.width !== fresh.width || raw.height !== fresh.height) return fresh;
  const strains = Array.isArray(raw.strains) ? raw.strains : [];
  const fields = Array.isArray(raw.fields) ? raw.fields : [];
  for (let slot = 0; slot < VIRUS.maxStrains; slot += 1) {
    const strain = strains[slot] as Record<string, unknown> | null | undefined;
    const field = fields[slot] as unknown;
    if (!strain || typeof strain !== "object" || !Array.isArray(field) || field.length !== size) continue;
    fresh.strains[slot] = {
      id: typeof strain.id === "number" ? strain.id : fresh.nextId++,
      key: typeof strain.key === "number" ? strain.key & 0xffff : 0,
      born: typeof strain.born === "number" ? strain.born : 0,
      kills: typeof strain.kills === "number" ? strain.kills : 0
    };
    fresh.fields[slot] = field.map((value) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0));
  }
  return fresh;
}
