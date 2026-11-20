// Magnifier toggle for the wallpaper: a small lens icon in the top-right corner.
//
// Click the icon (or press M) to turn the lens on or off. While it is on the lens follows
// the pointer; a click on the world parks it where it is, another click lets it follow
// again. On/off and the parked spot are remembered on this computer. The lens itself is
// drawn by the WebGL renderer (src/render-gl/layers/lens.ts); this only sets LENS_STATE.
import { LENS_STATE } from "../render-gl/lensState";

const STORAGE_KEY = "abiogenesis.wallpaper.lens";

type Stored = { on: boolean; parked: boolean; x: number; y: number };

export type LensButton = {
  readonly on: boolean;
  setOn(on: boolean): void;
  dispose(): void;
};

const ICON = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
  <circle cx="10" cy="10" r="6.2" fill="none" stroke="currentColor" stroke-width="1.6"/>
  <path d="M14.6 14.6 L20 20" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
  <path d="M7.4 8.2 a3.2 3.2 0 0 1 2.4 -1.6" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" opacity="0.7"/>
</svg>`;

export function createLensButton(canvas: HTMLCanvasElement): LensButton {
  const stored = readStored();
  let parked = stored.parked;
  if (parked) {
    LENS_STATE.x = stored.x;
    LENS_STATE.y = stored.y;
  }

  const button = document.createElement("button");
  button.type = "button";
  button.className = "wp-lens-button";
  button.innerHTML = ICON;
  document.body.append(button);
  document.body.classList.add("has-lens-button");

  const save = (): void => {
    writeStored({ on: LENS_STATE.enabled, parked, x: LENS_STATE.x, y: LENS_STATE.y });
  };
  const sync = (): void => {
    const on = LENS_STATE.enabled;
    button.classList.toggle("is-active", on);
    button.setAttribute("aria-pressed", on ? "true" : "false");
    const label = on ? "Magnifier on: it follows the pointer, click the world to park it (M)" : "Magnifier (M)";
    button.title = label;
    button.setAttribute("aria-label", on ? "Turn the magnifier off" : "Turn the magnifier on");
    document.body.classList.toggle("lens-on", on);
  };
  const setOn = (on: boolean): void => {
    LENS_STATE.enabled = on;
    sync();
    save();
  };

  button.addEventListener("click", (event) => {
    event.stopPropagation();
    setOn(!LENS_STATE.enabled);
  });

  const local = (event: PointerEvent | MouseEvent): { x: number; y: number } => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const onPointerMove = (event: PointerEvent): void => {
    if (!LENS_STATE.enabled || parked) return;
    const point = local(event);
    LENS_STATE.x = point.x;
    LENS_STATE.y = point.y;
  };
  const onCanvasClick = (event: MouseEvent): void => {
    if (!LENS_STATE.enabled) return;
    const point = local(event);
    LENS_STATE.x = point.x;
    LENS_STATE.y = point.y;
    parked = !parked;
    save();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key !== "m" && event.key !== "M") return;
    const target = event.target;
    if (target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) return;
    if (target instanceof HTMLInputElement && target.type !== "range" && target.type !== "checkbox") return;
    setOn(!LENS_STATE.enabled);
  };
  window.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("click", onCanvasClick);
  window.addEventListener("keydown", onKeyDown);

  LENS_STATE.enabled = stored.on;
  sync();

  return {
    get on() {
      return LENS_STATE.enabled;
    },
    setOn,
    dispose(): void {
      window.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("click", onCanvasClick);
      window.removeEventListener("keydown", onKeyDown);
      button.remove();
      document.body.classList.remove("has-lens-button", "lens-on");
      LENS_STATE.enabled = false;
    }
  };
}

// Storage can throw on file:// pages and in locked-down webviews; the lens then just forgets.
function readStored(): Stored {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<Stored> | null) : null;
    const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
    const placed = finite(parsed?.x) && finite(parsed?.y);
    return {
      on: parsed?.on === true,
      parked: parsed?.parked === true && placed,
      x: placed ? (parsed!.x as number) : Number.NaN,
      y: placed ? (parsed!.y as number) : Number.NaN
    };
  } catch {
    return { on: false, parked: false, x: Number.NaN, y: Number.NaN };
  }
}

function writeStored(stored: Stored): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Not remembered; nothing else depends on it.
  }
}
