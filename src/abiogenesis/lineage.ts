// Evolution v4 lineage history (docs/EVOLUTION_V4_PLAN.md, 3c): what the lab's lineage chart
// (a Muller plot) draws. Terrain worlds only (with the taxonomy ranks).
//
// Every `every` ticks the sim records how many cells each species has. To stay small, a sample
// keeps only the biggest LINEAGE_SHOWN species; every other living species is counted in its
// nearest kept ancestor, so totals and nesting stay right. When the buffer fills, every other
// sample is dropped and `every` doubles: the chart always covers the whole history, coarser
// the longer the world has run. Recording never touches the simulation.

import type { AbiogenesisState, LineageHistory, SpeciesRecord } from "./state";

/** Species kept per sample (the rest are counted in their nearest kept ancestor). */
export const LINEAGE_SHOWN = 16;
/** Samples kept before the history is thinned 2:1. */
export const LINEAGE_MAX_SAMPLES = 240;
/** Ticks between samples in a new world. */
export const LINEAGE_FIRST_EVERY = 600;

const ROOT = "species_0";

export function createLineageHistory(): LineageHistory {
  return { every: LINEAGE_FIRST_EVERY, ticks: [], ids: [], samples: [] };
}

/** Record a sample if one is due. `populations`: living cells per species id. */
export function recordLineage(state: AbiogenesisState, populations: Map<string, number>): boolean {
  const history = (state.lineage ??= createLineageHistory());
  const tick = state.elapsedTicks;
  const last = history.ticks.length > 0 ? history.ticks[history.ticks.length - 1] : -Infinity;
  if (tick - last < history.every) return false;
  const ranked = [...populations.entries()].filter(([, count]) => count > 0).sort((a, b) => b[1] - a[1]);
  const shown = new Set<string>([ROOT]);
  for (const [id] of ranked) {
    if (shown.size >= LINEAGE_SHOWN) break;
    shown.add(id);
  }
  const counts = new Map<string, number>();
  for (const [id, count] of ranked) {
    const into = nearestShown(state.species, id, shown);
    counts.set(into, (counts.get(into) ?? 0) + count);
  }
  const index = new Map(history.ids.map((id, i) => [id, i]));
  const sample: number[] = [];
  for (const [id, count] of counts) {
    let i = index.get(id);
    if (i === undefined) {
      i = history.ids.length;
      history.ids.push(id);
      index.set(id, i);
    }
    sample.push(i, count);
  }
  history.ticks.push(tick);
  history.samples.push(sample);
  if (history.samples.length > LINEAGE_MAX_SAMPLES) thin(history);
  return true;
}

function nearestShown(species: Record<string, SpeciesRecord>, id: string, shown: Set<string>): string {
  let current: string | undefined = id;
  for (let guard = 0; current && guard < 100_000; guard += 1) {
    if (shown.has(current)) return current;
    current = species[current]?.parentSpeciesId;
  }
  return ROOT;
}

/** Keep every other sample (the newest always), double the interval, drop ids no sample uses. */
function thin(history: LineageHistory): void {
  const keepFrom = (history.samples.length - 1) % 2;
  const ticks: number[] = [];
  const samples: number[][] = [];
  for (let k = keepFrom; k < history.samples.length; k += 2) {
    ticks.push(history.ticks[k]);
    samples.push(history.samples[k]);
  }
  const used = new Map<number, number>();
  const ids: string[] = [];
  for (const sample of samples) {
    for (let j = 0; j < sample.length; j += 2) {
      let next = used.get(sample[j]);
      if (next === undefined) {
        next = ids.length;
        ids.push(history.ids[sample[j]]);
        used.set(sample[j], next);
      }
      sample[j] = next;
    }
  }
  history.ticks = ticks;
  history.samples = samples;
  history.ids = ids;
  history.every *= 2;
}

/** One species in the chart: its band's parent (index into ids, -1 for the root), colour and names. */
export type LineageInfo = { parent: number; color: string; common: string; latin?: string; family?: string; extinct?: boolean };

/** Everything the chart needs, ready to send to the page. */
export type LineageChart = {
  every: number;
  ticks: number[];
  ids: string[];
  samples: number[][];
  info: LineageInfo[];
};

export function lineageChart(history: LineageHistory | undefined, species: Record<string, SpeciesRecord>): LineageChart | null {
  if (!history || history.samples.length === 0) return null;
  const index = new Map(history.ids.map((id, i) => [id, i]));
  const info = history.ids.map((id): LineageInfo => {
    const record = species[id];
    let parent = -1;
    let ancestor = record?.parentSpeciesId;
    for (let guard = 0; ancestor && guard < 100_000; guard += 1) {
      const at = index.get(ancestor);
      if (at !== undefined) {
        parent = at;
        break;
      }
      ancestor = species[ancestor]?.parentSpeciesId;
    }
    return {
      parent,
      color: record?.color ?? "#b8fff0",
      common: record?.name ?? id,
      ...(record?.latinName ? { latin: record.latinName } : {}),
      ...(record?.family ? { family: record.family } : {}),
      ...(record?.extinct ? { extinct: true } : {})
    };
  });
  return { every: history.every, ticks: history.ticks, ids: history.ids, samples: history.samples, info };
}

/** Restore a saved history (absent in older saves and in classic worlds). */
export function normalizeLineage(input: unknown): LineageHistory | undefined {
  if (!input || typeof input !== "object") return undefined;
  const raw = input as Record<string, unknown>;
  const ticks = Array.isArray(raw.ticks) ? raw.ticks.filter((tick): tick is number => typeof tick === "number" && Number.isFinite(tick)) : [];
  const ids = Array.isArray(raw.ids) ? raw.ids.filter((id): id is string => typeof id === "string") : [];
  const samples = Array.isArray(raw.samples)
    ? raw.samples.map((sample) => (Array.isArray(sample) ? sample.filter((value): value is number => typeof value === "number" && Number.isFinite(value)) : []))
    : [];
  if (samples.length !== ticks.length) return createLineageHistory();
  for (const sample of samples) for (let j = 0; j < sample.length; j += 2) if (!(sample[j] >= 0 && sample[j] < ids.length)) return createLineageHistory();
  const every = typeof raw.every === "number" && Number.isFinite(raw.every) && raw.every >= 1 ? raw.every : LINEAGE_FIRST_EVERY;
  return { every, ticks, ids, samples };
}
