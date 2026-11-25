// Documentary captions and the optional deep-time readout (WP-48, UI half).
//
// Captions: a small, low-contrast DOM overlay in the lower left, just right of the
// desktop-icon calm zone. Each milestone the sim detects fades in, holds ~8 s and
// fades out; several queue. e.g. "First predators · 3.21 Ga" over a one-line detail.
// Readout (on by default): deep time ("3.21 Ga"), the era name from the milestones
// this world has reached (currentEra) and the population, bottom right, level with the
// captions. Above it, now and then, the wallpaper's name fades in beside a softly pulsing
// protocell, in the same faint style.
//
// Cheap by construction: observe() is called every rendered frame but returns
// immediately except every CAPTIONS.pollMs (<= 2 Hz); the DOM is touched only when
// a caption changes state or a readout string actually changes.
//
// Milestone sources: in-process `snapshot.milestones` (the log, newest last); in
// worker mode `snapshot.codec.snapshot.ext.milestones` ({ era, recent }, see
// src/runtime/extensions/milestonesSnapshot.ts). Records that predate the first
// observed frame (a restored save) are never captioned.
//
// URL params (read in main.ts): captions=0 disables captions, readout=0 hides the
// readout, title=0 hides the name, demoMoments=1 (dev only) queues two sample captions.
import type { AbiogenesisRenderSnapshot, MilestoneLog, MilestoneRecord } from "../abiogenesis/state";
import { currentEra, formatDeepTime } from "../abiogenesis/milestones";
import type { MilestonesSnapshotExt } from "../runtime/extensions/milestonesSnapshot";
import { CAPTIONS } from "../render-gl/tokens";

export type CaptionOptions = {
  captions: boolean;
  readout: boolean;
  /** The wallpaper's name with a pulsing protocell, shown now and then. */
  title: boolean;
  /** Dev only: queue sample captions at fixed times after start. */
  demo: boolean;
};

export type CaptionOverlay = {
  /** Call once per rendered frame; does real work at most every CAPTIONS.pollMs. */
  observe(snapshot: AbiogenesisRenderSnapshot, population: number): void;
  dispose(): void;
};

type Caption = { title: string; when: string; detail: string };

const DEMO_CAPTIONS: Array<{ atMs: number; title: string; detail: string }> = [
  { atMs: 4000, title: "First predators", detail: "Some cells now live by engulfing others." },
  { atMs: 22000, title: "Chemosynthesis", detail: "Cells now harvest energy where vent chemistry meets oxidant." }
];

export function createCaptionOverlay(options: CaptionOptions): CaptionOverlay | null {
  if (!options.captions && !options.readout && !options.title) return null;
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number): void => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
  };

  // ---------------------------------------------------------------- captions

  let captionRoot: HTMLDivElement | null = null;
  let titleEl: HTMLSpanElement | null = null;
  let whenEl: HTMLSpanElement | null = null;
  let detailEl: HTMLDivElement | null = null;
  if (options.captions) {
    captionRoot = document.createElement("div");
    captionRoot.className = "wp-caption";
    captionRoot.setAttribute("aria-live", "polite");
    captionRoot.style.setProperty("--wp-caption-in", `${CAPTIONS.fadeInMs}ms`);
    captionRoot.style.setProperty("--wp-caption-out", `${CAPTIONS.fadeOutMs}ms`);
    const line = document.createElement("div");
    line.className = "wp-caption-line";
    titleEl = document.createElement("span");
    titleEl.className = "wp-caption-title";
    whenEl = document.createElement("span");
    whenEl.className = "wp-caption-when";
    line.append(titleEl, whenEl);
    detailEl = document.createElement("div");
    detailEl.className = "wp-caption-detail";
    captionRoot.append(line, detailEl);
    document.body.append(captionRoot);
  }

  const queue: Caption[] = [];
  let showing = false;
  const showNext = (): void => {
    const caption = queue.shift();
    if (!caption || !captionRoot || !titleEl || !whenEl || !detailEl) {
      showing = false;
      return;
    }
    showing = true;
    titleEl.textContent = caption.title;
    whenEl.textContent = caption.when ? ` · ${caption.when}` : "";
    detailEl.textContent = caption.detail;
    // Start from transparent: flush styles before turning the fade on.
    void captionRoot.offsetWidth;
    captionRoot.classList.add("is-visible");
    later(() => {
      captionRoot?.classList.remove("is-visible");
      later(showNext, CAPTIONS.fadeOutMs + CAPTIONS.gapMs);
    }, CAPTIONS.fadeInMs + CAPTIONS.holdMs);
  };
  const enqueue = (caption: Caption): void => {
    if (!captionRoot) return;
    if (queue.length >= CAPTIONS.maxQueue) return;
    queue.push(caption);
    if (!showing) showNext();
  };

  // ---------------------------------------------------------------- readout

  // Bottom-right corner: the name (now and then) over the readout. The name keeps its line while
  // faded out, so the readout never jumps.
  let cornerRoot: HTMLDivElement | null = null;
  let readoutRoot: HTMLDivElement | null = null;
  let timeEl: HTMLDivElement | null = null;
  let eraEl: HTMLDivElement | null = null;
  if (options.readout || options.title) {
    cornerRoot = document.createElement("div");
    cornerRoot.className = "wp-corner";
    document.body.append(cornerRoot);
  }
  if (cornerRoot && options.title) {
    const title = document.createElement("div");
    title.className = "wp-title";
    title.style.setProperty("--wp-caption-in", `${CAPTIONS.fadeInMs}ms`);
    title.style.setProperty("--wp-caption-out", `${CAPTIONS.fadeOutMs}ms`);
    const cell = document.createElement("span");
    cell.className = "wp-title-cell";
    cell.setAttribute("aria-hidden", "true");
    const name = document.createElement("span");
    name.className = "wp-title-name";
    name.textContent = CAPTIONS.titleText;
    title.append(cell, name);
    cornerRoot.append(title);
    const showTitle = (): void => {
      void title.offsetWidth;
      title.classList.add("is-visible");
      later(() => title.classList.remove("is-visible"), CAPTIONS.fadeInMs + CAPTIONS.titleHoldMs);
      later(showTitle, CAPTIONS.titleEveryMs);
    };
    later(showTitle, CAPTIONS.titleFirstMs);
  }
  if (cornerRoot && options.readout) {
    readoutRoot = document.createElement("div");
    readoutRoot.className = "wp-readout";
    timeEl = document.createElement("div");
    timeEl.className = "wp-readout-time";
    eraEl = document.createElement("div");
    eraEl.className = "wp-readout-era";
    readoutRoot.append(timeEl, eraEl);
    cornerRoot.append(readoutRoot);
  }

  // ---------------------------------------------------------------- polling

  const seen = new Set<string>();
  let baselineTick = Number.NaN;
  let lastPollAt = 0;
  let lastReadoutAt = 0;
  let lastTicks = 0;
  let era = currentEra(undefined);
  let lastTimeText = "";
  let lastEraText = "";

  const observe = (snapshot: AbiogenesisRenderSnapshot, population: number): void => {
    const now = performance.now();
    if (now - lastPollAt < CAPTIONS.pollMs) return;
    lastPollAt = now;
    const ticks = Number.isFinite(snapshot.time) ? (snapshot.time as number) : lastTicks;
    lastTicks = ticks;
    if (!Number.isFinite(baselineTick)) baselineTick = ticks;

    const ext = snapshot.codec?.snapshot.ext?.milestones as MilestonesSnapshotExt | undefined;
    const records: readonly MilestoneRecord[] | undefined = ext?.recent ?? snapshot.milestones;
    if (ext?.era) era = ext.era;
    else if (records) era = eraFromRecords(records);
    if (records && records.length > 0) {
      // Newest last: walk back to the first unseen record, then caption in order.
      let start = records.length;
      while (start > 0 && !seen.has(records[start - 1].id)) start -= 1;
      for (let i = start; i < records.length; i += 1) {
        const record = records[i];
        seen.add(record.id);
        if (record.tick >= baselineTick) enqueue({ title: record.title, when: record.when || formatDeepTime(record.tick), detail: record.detail });
      }
    }

    if (readoutRoot && timeEl && eraEl && now - lastReadoutAt >= CAPTIONS.readoutMs) {
      lastReadoutAt = now;
      const timeText = formatDeepTime(ticks);
      const eraText = `${era} · ${Math.max(0, Math.round(population)).toLocaleString()} cells`;
      if (timeText !== lastTimeText) timeEl.textContent = lastTimeText = timeText;
      if (eraText !== lastEraText) eraEl.textContent = lastEraText = eraText;
    }
  };

  if (options.demo && options.captions) {
    for (const demo of DEMO_CAPTIONS) {
      later(() => enqueue({ title: demo.title, when: formatDeepTime(lastTicks), detail: demo.detail }), demo.atMs);
    }
  }

  return {
    observe,
    dispose(): void {
      for (const id of timers) window.clearTimeout(id);
      timers.clear();
      captionRoot?.remove();
      cornerRoot?.remove();
    }
  };
}

/** Era from log records alone (in-process mode has the log but not `reached`). */
function eraFromRecords(records: readonly MilestoneRecord[]): string {
  const reached: Record<string, number> = {};
  for (const record of records) {
    const at = record.id.indexOf("@");
    reached[at >= 0 ? record.id.slice(0, at) : record.id] = record.tick;
  }
  return currentEra({ reached } as unknown as MilestoneLog);
}
