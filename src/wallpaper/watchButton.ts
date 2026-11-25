// Watch mode for the wallpaper in a browser: fullscreen with nothing on screen but the world.
//
// Click the corner icon (or press F) to go fullscreen; the lab button, magnifier icon and
// this icon hide, and the pointer hides once it rests. Moving the pointer brings back only
// this icon for a moment, to leave by. F, Escape or the icon leave watch mode. Captions stay,
// as part of the show. Where the page cannot go fullscreen (some webviews), watch mode still
// hides the controls.

export type WatchButton = {
  readonly on: boolean;
  setOn(on: boolean): void;
  dispose(): void;
};

/** The pointer and the exit icon hide after this long without movement (ms). */
const IDLE_MS = 2500;

const ICON_ENTER = `<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" focusable="false">
  <path d="M4 9 V4 H9 M15 4 H20 V9 M20 15 V20 H15 M9 20 H4 V15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;
const ICON_EXIT = `<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" focusable="false">
  <path d="M9 4 V9 H4 M20 9 H15 V4 M15 20 V15 H20 M4 15 H9 V20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

export function createWatchButton(): WatchButton {
  let on = false;
  let idleTimer = 0;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "wp-watch-button";
  document.body.append(button);
  document.body.classList.add("has-watch-button");

  const sync = (): void => {
    button.innerHTML = on ? ICON_EXIT : ICON_ENTER;
    button.classList.toggle("is-active", on);
    button.setAttribute("aria-pressed", on ? "true" : "false");
    button.title = on ? "Leave watch mode (F or Esc)" : "Watch fullscreen (F)";
    button.setAttribute("aria-label", on ? "Leave watch mode" : "Watch fullscreen");
    document.body.classList.toggle("watching", on);
  };

  const wake = (): void => {
    if (!on) return;
    document.body.classList.remove("watch-idle");
    window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(() => {
      if (on) document.body.classList.add("watch-idle");
    }, IDLE_MS);
  };

  const fullscreenElement = (): Element | null => document.fullscreenElement ?? null;

  const setOn = (next: boolean): void => {
    if (next === on) return;
    on = next;
    sync();
    if (on) {
      wake();
      const root = document.documentElement;
      if (!fullscreenElement() && typeof root.requestFullscreen === "function") {
        // Refused outside a click or key press, or by the host: watch mode then only hides the controls.
        root.requestFullscreen({ navigationUI: "hide" }).catch(() => undefined);
      }
    } else {
      window.clearTimeout(idleTimer);
      document.body.classList.remove("watch-idle");
      if (fullscreenElement() && typeof document.exitFullscreen === "function") document.exitFullscreen().catch(() => undefined);
    }
  };

  button.addEventListener("click", (event) => {
    event.stopPropagation();
    setOn(!on);
  });

  // Leaving fullscreen by the browser's own means (Escape, F11, a system dialog) ends watch mode too.
  const onFullscreenChange = (): void => {
    if (!fullscreenElement() && on) setOn(false);
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target;
    if (target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) return;
    if (target instanceof HTMLInputElement && target.type !== "range" && target.type !== "checkbox") return;
    if (event.key === "f" || event.key === "F") {
      event.preventDefault();
      setOn(!on);
    } else if (event.key === "Escape" && on) {
      setOn(false);
    }
  };
  document.addEventListener("fullscreenchange", onFullscreenChange);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("pointermove", wake);
  window.addEventListener("pointerdown", wake);

  sync();

  return {
    get on() {
      return on;
    },
    setOn,
    dispose(): void {
      setOn(false);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("pointerdown", wake);
      button.remove();
      document.body.classList.remove("has-watch-button", "watching", "watch-idle");
    }
  };
}
