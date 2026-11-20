// Evolution v4 lineage chart for the lab pane (docs/EVOLUTION_V4_PLAN.md, 3c): a Muller plot.
// Time runs left to right; the height is the whole population. Each species is a band of its
// share, drawn inside its parent's band (descendants appear out of their ancestor), so
// takeovers, radiations and extinctions read at a glance. Hover for names and counts.

import type { LineageChart } from "../abiogenesis/lineage";
import { FAMILIES, type FamilyKey } from "../abiogenesis/taxonomyV4";
import { formatDeepTime } from "../abiogenesis/milestones";

export type NameStyle = "both" | "latin" | "common";

/** Band edges per species (0 = top, 1 = bottom) at each sample, and the order to draw them in (parents first). */
export type MullerLayout = { lo: Float32Array[]; hi: Float32Array[]; total: Float32Array[]; grand: Float32Array; order: number[] };

export function mullerLayout(chart: LineageChart): MullerLayout {
  const n = chart.samples.length;
  const m = chart.ids.length;
  const own = Array.from({ length: m }, () => new Float32Array(n));
  chart.samples.forEach((sample, t) => {
    for (let j = 0; j < sample.length; j += 2) own[sample[j]][t] += sample[j + 1];
  });
  const children: number[][] = Array.from({ length: m }, () => []);
  const roots: number[] = [];
  chart.info.forEach((info, i) => (info.parent >= 0 && info.parent !== i ? children[info.parent].push(i) : roots.push(i)));
  // Totals: a band holds its own cells and all its descendants'.
  const total = own.map((values) => Float32Array.from(values));
  const order: number[] = [];
  const visit = (i: number, depth: number): void => {
    if (depth > 10_000) return;
    order.push(i);
    for (const child of children[i]) visit(child, depth + 1);
  };
  for (const root of roots) visit(root, 0);
  for (let k = order.length - 1; k >= 0; k -= 1) {
    const i = order[k];
    const parent = chart.info[i].parent;
    if (parent >= 0 && parent !== i) for (let t = 0; t < n; t += 1) total[parent][t] += total[i][t];
  }
  const grand = new Float32Array(n);
  for (const root of roots) for (let t = 0; t < n; t += 1) grand[t] += total[root][t];
  const lo = Array.from({ length: m }, () => new Float32Array(n));
  const hi = Array.from({ length: m }, () => new Float32Array(n));
  for (let t = 0; t < n; t += 1) {
    const scale = grand[t] > 0 ? 1 / grand[t] : 0;
    const place = (i: number, start: number, depth: number): void => {
      lo[i][t] = start;
      hi[i][t] = start + total[i][t] * scale;
      // Descendants sit in the middle of their parent's band, oldest first.
      let cursor = start + own[i][t] * scale * 0.5;
      if (depth > 10_000) return;
      for (const child of children[i]) {
        place(child, cursor, depth + 1);
        cursor += total[child][t] * scale;
      }
    };
    let cursor = 0;
    for (const root of roots) {
      place(root, cursor, 0);
      cursor += total[root][t] * scale;
    }
  }
  return { lo, hi, total, grand, order };
}

function shade(hex: string, seed: string): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!match) return hex;
  const value = parseInt(match[1], 16);
  let hash = 0;
  for (let k = 0; k < seed.length; k += 1) hash = (hash * 31 + seed.charCodeAt(k)) | 0;
  // Siblings often share a colour: vary the brightness a little per species.
  const f = 0.72 + ((Math.abs(hash) % 7) / 6) * 0.42;
  const channel = (shift: number) => Math.max(0, Math.min(255, Math.round(((value >> shift) & 255) * f)));
  return `rgb(${channel(16)}, ${channel(8)}, ${channel(0)})`;
}

/** "tick 12,600 (3.49 Ga)": ticks are exact on a young world, where deep time barely moves. */
function when(tick: number): string {
  return `tick ${Math.round(tick).toLocaleString("en-US")} (${formatDeepTime(tick)})`;
}

export function speciesName(info: { latin?: string; common: string }, style: NameStyle): string {
  if (!info.latin || style === "common") return info.common;
  return style === "latin" ? info.latin : `${info.latin} (${info.common})`;
}

export type LineageChartView = {
  readonly element: HTMLElement;
  update(chart: LineageChart | null, style: NameStyle): void;
  dispose(): void;
};

const HEIGHT = 150;

export function createLineageChart(): LineageChartView {
  const root = document.createElement("div");
  root.className = "wp-lab-lineage";
  const canvas = document.createElement("canvas");
  canvas.className = "wp-lab-lineage-canvas";
  const axis = document.createElement("div");
  axis.className = "wp-lab-lineage-axis";
  const start = document.createElement("span");
  const end = document.createElement("span");
  axis.append(start, end);
  const tip = document.createElement("div");
  tip.className = "wp-lab-lineage-tip";
  tip.hidden = true;
  const empty = document.createElement("div");
  empty.className = "wp-lab-note";
  empty.textContent = "The chart starts after the first sample (terrain worlds only).";
  root.append(canvas, axis, tip, empty);

  let chart: LineageChart | null = null;
  let layout: MullerLayout | null = null;
  let style: NameStyle = "both";

  const draw = (): void => {
    const width = Math.max(120, root.clientWidth || 300);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(HEIGHT * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(HEIGHT * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${HEIGHT}px`;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, HEIGHT);
    if (!chart || !layout) return;
    const n = chart.samples.length;
    const x = (t: number): number => (n <= 1 ? (t === 0 ? 0 : width) : (t / (n - 1)) * width);
    const columns = n <= 1 ? [0, 1] : null;
    ctx.lineWidth = 0.6;
    ctx.strokeStyle = "rgba(0, 0, 0, 0.35)";
    for (const i of layout.order) {
      const lo = layout.lo[i];
      const hi = layout.hi[i];
      let any = false;
      for (let t = 0; t < n; t += 1) if (hi[t] - lo[t] > 1e-6) any = true;
      if (!any) continue;
      ctx.beginPath();
      if (columns) {
        ctx.rect(0, lo[0] * HEIGHT, width, (hi[0] - lo[0]) * HEIGHT);
      } else {
        ctx.moveTo(x(0), hi[0] * HEIGHT);
        for (let t = 1; t < n; t += 1) ctx.lineTo(x(t), hi[t] * HEIGHT);
        for (let t = n - 1; t >= 0; t -= 1) ctx.lineTo(x(t), lo[t] * HEIGHT);
        ctx.closePath();
      }
      ctx.fillStyle = shade(chart.info[i].color, chart.ids[i]);
      ctx.globalAlpha = 0.88;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
    }
  };

  const onMove = (event: PointerEvent): void => {
    if (!chart || !layout) return;
    const rect = canvas.getBoundingClientRect();
    const n = chart.samples.length;
    const t = n <= 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((event.clientX - rect.left) / rect.width) * (n - 1))));
    const y = (event.clientY - rect.top) / rect.height;
    let hit = -1;
    for (const i of layout.order) if (y >= layout.lo[i][t] && y <= layout.hi[i][t] && layout.hi[i][t] > layout.lo[i][t]) hit = i;
    if (hit < 0) {
      tip.hidden = true;
      return;
    }
    const info = chart.info[hit];
    const cells = Math.round(layout.total[hit][t]);
    const share = layout.grand[t] > 0 ? Math.round((100 * layout.total[hit][t]) / layout.grand[t]) : 0;
    const family = info.family ? FAMILIES[info.family as FamilyKey]?.label ?? info.family : "";
    tip.textContent = `${speciesName(info, style)}${family ? ` · ${family}` : ""}\n${cells.toLocaleString("en-US")} cells with descendants (${share}%) at ${when(chart.ticks[t])}${info.extinct ? " · now extinct" : ""}`;
    tip.hidden = false;
    const left = Math.min(rect.width - 200, Math.max(0, event.clientX - rect.left + 10));
    tip.style.left = `${left}px`;
    tip.style.top = `${Math.max(0, event.clientY - rect.top - 44)}px`;
  };
  const onLeave = (): void => {
    tip.hidden = true;
  };
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerleave", onLeave);
  const onResize = (): void => draw();
  window.addEventListener("resize", onResize);

  return {
    element: root,
    update(next, nextStyle) {
      style = nextStyle;
      chart = next;
      layout = next ? mullerLayout(next) : null;
      empty.hidden = !!next;
      canvas.hidden = !next;
      axis.hidden = !next;
      if (next) {
        start.textContent = when(next.ticks[0]);
        end.textContent = when(next.ticks[next.ticks.length - 1]);
      }
      draw();
    },
    dispose() {
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("resize", onResize);
    }
  };
}
