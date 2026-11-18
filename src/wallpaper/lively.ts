// Lively Wallpaper bridge (WP-60).
//
// Lively calls two globals on the page:
//   livelyPropertyListener(name, value)   once per property at load, and on every change
//                                         (values from lively/LivelyProperties.json)
//   livelyWallpaperPlaybackChanged(json)  '{"IsPaused":true}' when a fullscreen app or
//                                         battery saver pauses the wallpaper
// This module installs both and turns them into typed callbacks. Outside Lively
// nothing calls them, so the page behaves exactly as in a browser.

export type LivelyLook = {
  /** 0..1 */
  glow: number;
  /** 0..1 */
  saturation: number;
  /** 0..1 */
  trails: number;
  calmZone: boolean;
};

export type LivelyHandlers = {
  look(look: LivelyLook): void;
  simSpeed(speed: number): void;
  fps(fps: number): void;
  dayNight(mode: "clock" | "sim" | "off"): void;
  captions(enabled: boolean): void;
  readout(enabled: boolean): void;
  lowPower(enabled: boolean): void;
  paused(paused: boolean): void;
};

export const DEFAULT_LIVELY_LOOK: LivelyLook = { glow: 0.38, saturation: 1, trails: 0.83, calmZone: true };

const DAY_NIGHT_ITEMS = ["clock", "sim", "off"] as const;

declare global {
  interface Window {
    livelyPropertyListener?: (name: string, value: unknown) => void;
    livelyWallpaperPlaybackChanged?: (data: string) => void;
  }
}

/** Install the Lively globals. Look changes are coalesced into one callback per frame. */
export function installLivelyBridge(handlers: Partial<LivelyHandlers>): void {
  const look: LivelyLook = { ...DEFAULT_LIVELY_LOOK };
  let lookPending = false;
  const flushLook = (): void => {
    lookPending = false;
    handlers.look?.({ ...look });
  };
  const queueLook = (): void => {
    if (lookPending) return;
    lookPending = true;
    requestAnimationFrame(flushLook);
  };
  const number = (value: unknown, fallback: number): number => {
    const parsed = typeof value === "number" ? value : Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  const bool = (value: unknown): boolean => value === true || value === "true" || value === 1;

  window.livelyPropertyListener = (name: string, value: unknown): void => {
    try {
      switch (name) {
        case "glow":
          look.glow = Math.max(0, Math.min(1, number(value, 38) / 100));
          queueLook();
          break;
        case "saturation":
          look.saturation = Math.max(0, Math.min(1, number(value, 100) / 100));
          queueLook();
          break;
        case "trails":
          look.trails = Math.max(0, Math.min(1, number(value, 83) / 100));
          queueLook();
          break;
        case "calmZone":
          look.calmZone = bool(value);
          queueLook();
          break;
        case "simSpeed":
          handlers.simSpeed?.(Math.max(0.25, Math.min(4, number(value, 1))));
          break;
        case "fps":
          handlers.fps?.(Math.max(10, Math.min(60, number(value, 30))));
          break;
        case "dayNight":
          handlers.dayNight?.(DAY_NIGHT_ITEMS[Math.max(0, Math.min(2, Math.floor(number(value, 0))))]);
          break;
        case "captions":
          handlers.captions?.(bool(value));
          break;
        case "readout":
          handlers.readout?.(bool(value));
          break;
        case "lowPower":
          handlers.lowPower?.(bool(value));
          break;
        default:
          break;
      }
    } catch (error) {
      console.warn("[Abiogenesis Lively] property failed", name, error);
    }
  };

  window.livelyWallpaperPlaybackChanged = (data: string): void => {
    try {
      const parsed = JSON.parse(data) as { IsPaused?: boolean };
      handlers.paused?.(Boolean(parsed.IsPaused));
    } catch {
      // Ignore malformed payloads.
    }
  };
}

/** True when the page appears to be running inside Lively (it injects its listener calls after load). */
export function looksLikeLively(): boolean {
  return /Lively/i.test(navigator.userAgent);
}
