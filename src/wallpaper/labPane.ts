// Lab pane for the wallpaper: change the running world on the fly.
//
// The old lab page (index.html + src/ui.ts) had this panel; the wallpaper had no
// controls. This is a self-contained pane for the wallpaper page: plain DOM, no
// element ids from index.html, no dependency on the old renderer.
//
// Opening: a "Lab" button in the top-left corner that only shows while the pointer
// is near it, the L key (toggle), Escape (close), ?lab=1 (open at start, set by
// the caller through `open`). The open state and which sections are folded are
// remembered in localStorage.
//
// Cost: while closed nothing runs (no timer, no per-frame work) and the panel is
// not built until it is first opened. While open, the shown values re-sync from
// the sim once a second (a loaded save or a Lively property may have changed them).
import type { AbiogenesisCommand, AbiogenesisRenderSnapshot, AbiogenesisSettings, MilestoneLog } from "../abiogenesis/state";
import { LIVE_SETTINGS, type LiveSetting } from "../abiogenesis/liveSettings";
import { currentEra, formatDeepTime } from "../abiogenesis/milestones";
import { applyLook, CALM_ZONE, CELL_LOD, GLOW, LENS, RENDER_SCALE, SATURATION, TRAILS, type RuntimeLook } from "../render-gl/tokens";
import type { RenderInfo } from "../render-gl/glRenderer";
import { LENS_STATE } from "../render-gl/lensState";
import { FAMILIES, taxonomySummary, type FamilyKey, type TaxonomySummary } from "../abiogenesis/taxonomyV4";
import { lineageChart, type LineageChart } from "../abiogenesis/lineage";
import { createLineageChart } from "./lineageChart";
import type { WallpaperSimHandle } from "./simHandle";

export type LabPanePerf = {
  /** Rendered frames per second. */
  fps: number;
  /** Main-thread ms per rendered frame in the renderer. */
  renderMs: number;
  /** Worker sim: average ms per sim tick. Null when the sim runs in-process. */
  tickMs: number | null;
  /** Worker sim: ticks per second actually achieved. Null when the sim runs in-process. */
  ticksPerSecond: number | null;
};

export type LabPaneOptions = {
  sim: Pick<WallpaperSimHandle, "applyCommand" | "getRenderSnapshot" | "protocellCount" | "elapsedTicks">;
  /** Open at start (true/false, from ?lab=). Null uses the remembered state. */
  open: boolean | null;
  /** ?speed= pins the sim speed for this page, so the speed slider would do nothing. */
  speedLocked: boolean;
  /** Canvas2D fallback renderer: also show the two settings only that renderer reads. */
  canvasRenderer: boolean;
  perf?: () => LabPanePerf;
  /** WebGL renderer readout (tier, drawing size, magnifier counts); null on Canvas2D. */
  renderInfo?: () => RenderInfo | null;
};

export type LabPane = {
  readonly open: boolean;
  setOpen(open: boolean): void;
  dispose(): void;
};

type Live = Partial<AbiogenesisSettings>;
type NumericCommand = Exclude<Extract<AbiogenesisCommand, { value: number }>["type"], "setSetting">;
type ToggleCommand = Extract<AbiogenesisCommand, { value: boolean }>["type"];
/** Commands that carry nothing but their type. */
type ActionCommand = "pulseVents" | "triggerVolcanicEvent" | "seedCarnivory" | "seedRhythmicMovement" | "seedCellWall" | "seedLyticBreach" | "seedParasitism" | "clearFood";

type RangeSpec = {
  label: string;
  min: number;
  max: number;
  step: number;
  hint?: string;
  /** Slider position for the current state. */
  read(settings: Live): number;
  apply(value: number): void;
  format(value: number): string;
  /** Text shown after a sync when it should differ from format(read()). */
  display?(settings: Live): string;
  /** Set to disable the control; shown as its tooltip. */
  lockedReason?: string;
};

const STORAGE_KEY = "abiogenesis.wallpaper.labPane";
/** Set before a "New world" reload so the next page can drop fresh=1 from its address again. */
const FRESH_FLAG_KEY = "abiogenesis.wallpaper.labPane.freshOnce";
const SYNC_MS = 1000;
/** After the user changes a control, leave it alone this long (the sim echoes the new value back within a snapshot or two). */
const HOLD_MS = 1500;
const CONFIRM_MS = 4000;
const SPEED_STEPS = [0.25, 0.5, 1, 2, 5, 10, 25] as const;

const times1 = (value: number): string => `${value.toFixed(1)}x`;
const times2 = (value: number): string => `${value.toFixed(2)}x`;
const percent = (value: number): string => `${Math.round(value * 100)}%`;
const percent1 = (value: number): string => `${(value * 100).toFixed(1)}%`;
const whole = (value: number): string => Math.round(value).toLocaleString("en-US");

/** Spontaneous origins in minutes between origins at normal speed (60 ticks/s); the far right is off. */
const ORIGIN_TICKS_PER_MINUTE = 3600;
const ORIGIN_MINUTES_MAX = 240;
const ORIGIN_OFF = ORIGIN_MINUTES_MAX + 1;
function originsRange(setting: LiveSetting, send: (command: AbiogenesisCommand) => void): RangeSpec {
  return {
    label: setting.label,
    min: 1,
    max: ORIGIN_OFF,
    step: 1,
    hint: setting.hint,
    read: (settings) => {
      const raw = (settings as Record<string, unknown>).abiogenesisRate;
      const rate = typeof raw === "number" && Number.isFinite(raw) ? raw : setting.fallback;
      if (!(rate > 0)) return ORIGIN_OFF;
      return Math.max(1, Math.min(ORIGIN_MINUTES_MAX, Math.round(1 / (rate * ORIGIN_TICKS_PER_MINUTE))));
    },
    apply: (minutes) => send({ type: "setSetting", key: "abiogenesisRate", value: minutes >= ORIGIN_OFF ? 0 : 1 / (minutes * ORIGIN_TICKS_PER_MINUTE) }),
    format: (minutes) => (minutes >= ORIGIN_OFF ? "off" : minutes < 60 ? `every ${minutes} min` : `every ${(minutes / 60).toFixed(minutes % 60 ? 1 : 0)} h`)
  };
}

export function createLabPane(options: LabPaneOptions): LabPane {
  const { sim } = options;
  const stored = readStored();
  /** Applies a look from the pane and remembers it for the next start. */
  const rememberLook = (look: RuntimeLook): void => {
    applyLook(look);
    stored.prefs.look = look;
    writeStored(stored);
  };
  /** Remembers the Rendering section's values for the next start. */
  const rememberRender = (): void => {
    stored.prefs.render = currentRender();
    writeStored(stored);
  };
  dropFreshParamAfterNewWorld();

  let open = false;
  let root: HTMLElement | null = null;
  let syncTimer = 0;
  /** The control under a pressed pointer; never synced while held. */
  let pressed: EventTarget | null = null;
  const syncers: Array<(settings: Live, snapshot: AbiogenesisRenderSnapshot | null) => void> = [];
  const cleanups: Array<() => void> = [];

  const send = (command: AbiogenesisCommand): void => sim.applyCommand(command);
  const numeric = (type: NumericCommand) => (value: number): void => send({ type, value } as AbiogenesisCommand);
  const toggle = (type: ToggleCommand) => (value: boolean): void => send({ type, value } as AbiogenesisCommand);

  // ---------------------------------------------------------------- launcher

  // A transparent hover zone in the corner; its button fades in while the pointer is inside.
  const launcher = element("div", "wp-lab-launch");
  const launchButton = element("button", "wp-lab-launch-button", "Lab");
  launchButton.type = "button";
  launchButton.title = "Open the lab pane (L)";
  launchButton.addEventListener("click", () => setOpen(true));
  launcher.append(launchButton);
  document.body.append(launcher);

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape") {
      if (open) setOpen(false);
      return;
    }
    if (event.key !== "l" && event.key !== "L") return;
    const target = event.target;
    // Leave type-ahead in a select (and any text field) alone.
    if (target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) return;
    if (target instanceof HTMLInputElement && target.type !== "range" && target.type !== "checkbox") return;
    setOpen(!open);
  };
  const onPointerUp = (): void => {
    pressed = null;
  };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerUp);

  // ---------------------------------------------------------------- sync

  const sync = (): void => {
    let snapshot: AbiogenesisRenderSnapshot | null = null;
    try {
      snapshot = sim.getRenderSnapshot();
    } catch {
      // The worker has not produced a snapshot yet; show fallbacks until it has.
    }
    const settings: Live = snapshot?.settings ?? {};
    for (const syncer of syncers) syncer(settings, snapshot);
  };

  function setOpen(next: boolean): void {
    if (next === open) return;
    open = next;
    if (open && !root) root = build();
    if (root) root.hidden = !open;
    launcher.hidden = open;
    window.clearInterval(syncTimer);
    syncTimer = 0;
    if (open) {
      sync();
      syncTimer = window.setInterval(sync, SYNC_MS);
    }
    stored.open = open;
    writeStored(stored);
  }

  // ---------------------------------------------------------------- controls

  /** A hold started by user input: sync skips the control until it runs out. */
  const createHold = (): { touch(): void; active(): boolean } => {
    let until = 0;
    return {
      touch: () => {
        until = performance.now() + HOLD_MS;
      },
      active: () => performance.now() < until
    };
  };

  const addRange = (parent: HTMLElement, spec: RangeSpec): HTMLInputElement => {
    const row = element("label", "wp-lab-row");
    const input = element("input", "wp-lab-range");
    const output = element("output", "wp-lab-value");
    input.type = "range";
    input.min = String(spec.min);
    input.max = String(spec.max);
    input.step = String(spec.step);
    if (spec.hint) row.title = spec.hint;
    if (spec.lockedReason) {
      input.disabled = true;
      row.title = spec.lockedReason;
      row.classList.add("is-locked");
    }
    const hold = createHold();
    input.addEventListener("input", () => {
      const value = Number(input.value);
      hold.touch();
      output.textContent = spec.format(value);
      spec.apply(value);
    });
    syncers.push((settings) => {
      if (input === pressed || hold.active()) return;
      const value = spec.read(settings);
      if (!Number.isFinite(value)) return;
      // A value outside the slider's range still shows as the true number.
      if (Number(input.value) !== value) input.value = String(value);
      const text = spec.display ? spec.display(settings) : spec.format(value);
      if (output.textContent !== text) output.textContent = text;
    });
    row.append(element("span", "wp-lab-name", spec.label), input, output);
    parent.append(row);
    return input;
  };

  const addToggle = (parent: HTMLElement, label: string, hint: string, read: (settings: Live) => boolean, apply: (value: boolean) => void): void => {
    const row = element("label", "wp-lab-row wp-lab-toggle");
    const input = element("input", "wp-lab-check");
    input.type = "checkbox";
    if (hint) row.title = hint;
    const hold = createHold();
    input.addEventListener("change", () => {
      hold.touch();
      apply(input.checked);
    });
    syncers.push((settings) => {
      if (hold.active()) return;
      const value = read(settings);
      if (input.checked !== value) input.checked = value;
    });
    row.append(element("span", "wp-lab-name", label), input);
    parent.append(row);
  };

  const addSelect = <T extends string>(
    parent: HTMLElement,
    label: string,
    hint: string,
    items: ReadonlyArray<readonly [T, string]>,
    read: (settings: Live) => string | undefined,
    apply: (value: T) => void
  ): void => {
    const row = element("label", "wp-lab-row wp-lab-choice");
    const select = element("select", "wp-lab-select");
    if (hint) row.title = hint;
    for (const [value, text] of items) {
      const option = element("option", "", text);
      option.value = value;
      select.append(option);
    }
    const hold = createHold();
    select.addEventListener("change", () => {
      hold.touch();
      apply(select.value as T);
    });
    syncers.push((settings) => {
      // Not while its list may be open.
      if (hold.active() || document.activeElement === select) return;
      const value = read(settings);
      if (value !== undefined && value !== select.value && items.some(([item]) => item === value)) select.value = value;
    });
    row.append(element("span", "wp-lab-name", label), select);
    parent.append(row);
  };

  const addButton = (parent: HTMLElement, label: string, hint: string, onClick: () => void, extraClass = ""): HTMLButtonElement => {
    const button = element("button", `wp-lab-button ${extraClass}`.trim(), label);
    button.type = "button";
    if (hint) button.title = hint;
    button.addEventListener("click", onClick);
    parent.append(button);
    return button;
  };

  /** Destructive actions take two clicks: the first arms the button for a few seconds. */
  const addConfirmButton = (parent: HTMLElement, label: string, confirmLabel: string, hint: string, run: () => void): void => {
    let armed = false;
    let timer = 0;
    const disarm = (): void => {
      armed = false;
      window.clearTimeout(timer);
      button.textContent = label;
      button.classList.remove("is-armed");
    };
    const button = addButton(
      parent,
      label,
      hint,
      () => {
        if (armed) {
          disarm();
          run();
          return;
        }
        armed = true;
        button.textContent = confirmLabel;
        button.classList.add("is-armed");
        timer = window.setTimeout(disarm, CONFIRM_MS);
      },
      "is-danger"
    );
    cleanups.push(disarm);
  };

  const liveRange = (setting: LiveSetting): RangeSpec => {
    if (setting.key === "abiogenesisRate") return originsRange(setting, send);
    const decimals = decimalsOf(setting.step);
    return {
      label: setting.label,
      min: setting.min,
      max: setting.max,
      step: setting.step,
      hint: setting.hint,
      read: (settings) => {
        const value = (settings as Record<string, unknown>)[setting.key];
        return typeof value === "number" && Number.isFinite(value) ? value : setting.fallback;
      },
      apply: (value) => send({ type: "setSetting", key: setting.key, value }),
      format: (value) => (decimals === 0 ? whole(value) : value.toFixed(decimals))
    };
  };
  const addLiveGroup = (parent: HTMLElement, group: LiveSetting["group"]): void => {
    for (const setting of LIVE_SETTINGS) if (setting.group === group) addRange(parent, liveRange(setting));
  };

  // ---------------------------------------------------------------- build (first open)

  function build(): HTMLElement {
    const pane = element("aside", "wp-lab");
    pane.setAttribute("aria-label", "Lab controls");
    pane.addEventListener("pointerdown", (event) => {
      pressed = event.target;
    });

    const header = element("header", "wp-lab-header");
    const close = element("button", "wp-lab-close", "×");
    close.type = "button";
    close.title = "Close (Esc or L)";
    close.setAttribute("aria-label", "Close the lab pane");
    close.addEventListener("click", () => setOpen(false));
    header.append(element("h2", "wp-lab-title", "Lab"), element("span", "wp-lab-keys", "L toggles · Esc closes"), close);

    const readout = element("div", "wp-lab-readout");
    const cellsLine = element("div", "wp-lab-readout-main");
    const worldLine = element("div");
    const costLine = element("div");
    readout.append(cellsLine, worldLine, costLine);
    let era: string | null = null;
    syncers.push((_settings, snapshot) => {
      const species = snapshot?.stats?.activeSpeciesCount;
      setText(cellsLine, `${whole(sim.protocellCount)} cells${species === undefined ? "" : ` · ${whole(species)} species`}`);
      const ticks = Math.floor(sim.elapsedTicks);
      // The worker sends the era only when it changes (and now and then), so keep the last one seen.
      era = (snapshot ? readEra(snapshot) : null) ?? era;
      setText(worldLine, `${era ? `${era} · ` : ""}${formatDeepTime(ticks)} · tick ${whole(ticks)}`);
      const perf = options.perf?.();
      if (!perf) return;
      const simText = perf.tickMs === null ? "sim in-process" : `sim ${perf.tickMs.toFixed(2)} ms/tick · ${Math.round(perf.ticksPerSecond ?? 0)} ticks/s`;
      setText(costLine, `${simText} · draw ${perf.renderMs.toFixed(1)} ms · ${Math.round(perf.fps)} fps`);
    });
    pane.append(header, readout);

    const section = (id: string, title: string, openByDefault: boolean): HTMLElement => {
      const details = element("details", "wp-lab-section");
      details.open = !(stored.collapsed[id] ?? !openByDefault);
      const body = element("div", "wp-lab-body");
      details.append(element("summary", "", title), body);
      details.addEventListener("toggle", () => {
        stored.collapsed[id] = !details.open;
        writeStored(stored);
      });
      pane.append(details);
      return body;
    };

    // World
    const world = section("world", "World", true);
    addSelect(
      world,
      "Environment",
      "Rebuilds the vents and the seabed. Food, deposits and mats are cleared; cells stay. Remembered on this computer (a ?environment= address parameter overrides it).",
      [
        ["terrarium", "Terrarium (vent field)"],
        ["classic", "Classic open seabed"]
      ] as const,
      (settings) => settings.environmentVariant,
      (value) => {
        stored.prefs.environment = value;
        writeStored(stored);
        send({ type: "setEnvironmentVariant", value });
      }
    );
    addSelect(
      world,
      "Daylight",
      "Surface light: follow the real clock, run on sim time, or stay constant.",
      [
        ["clock", "Real clock"],
        ["sim", "Sim time"],
        ["off", "Off (constant)"]
      ] as const,
      (settings) => settings.dayNightMode,
      (value) => {
        stored.prefs.daylight = value;
        writeStored(stored);
        send({ type: "setDayNightMode", value });
      }
    );
    addRange(world, {
      label: "Simulation speed",
      min: 0,
      max: SPEED_STEPS.length - 1,
      step: 1,
      hint: "Sim ticks per real second, as a multiple of 60.",
      read: (settings) => closestSpeedIndex(settings.simulationSpeedMultiplier ?? 1),
      apply: (index) => send({ type: "setSimulationSpeed", value: SPEED_STEPS[clampIndex(index)] }),
      format: (index) => formatSpeed(SPEED_STEPS[clampIndex(index)]),
      display: (settings) => (options.speedLocked ? "fixed" : formatSpeed(settings.simulationSpeedMultiplier ?? 1)),
      lockedReason: options.speedLocked ? "The page address fixes the speed (speed=...). Remove it to use this slider." : undefined
    });
    const worldButtons = element("div", "wp-lab-buttons");
    world.append(worldButtons);
    let paused = false;
    const pauseHold = createHold();
    const showPaused = (): void => {
      setText(pauseButton, paused ? "Resume" : "Pause");
      pauseButton.classList.toggle("is-active", paused);
      pauseButton.setAttribute("aria-pressed", paused ? "true" : "false");
    };
    const pauseButton = addButton(
      worldButtons,
      "Pause",
      "Freeze the world. It stays frozen (also after closing this pane) until resumed.",
      () => {
        paused = !paused;
        pauseHold.touch();
        send({ type: "setPaused", value: paused });
        showPaused();
      },
      "is-wide"
    );
    syncers.push((settings) => {
      if (pauseHold.active() || typeof settings.paused !== "boolean" || settings.paused === paused) return;
      paused = settings.paused;
      showPaused();
    });

    // Actions
    const actions = element("div", "wp-lab-buttons");
    section("actions", "Actions", true).append(actions);
    const action = (label: string, hint: string, type: ActionCommand): void => {
      addButton(actions, label, hint, () => send({ type }));
    };
    addButton(actions, "Seed 1", "Add one founder cell.", () => send({ type: "seedProtocells", count: 1, spot: Math.random() }));
    addButton(actions, "Seed 5", "Add five founder cells.", () => send({ type: "seedProtocells", count: 5, spot: Math.random() }));
    action("Pulse vents", "A short burst from every vent.", "pulseVents");
    action("Volcanic event", "A large eruption: a food surge and strong currents.", "triggerVolcanicEvent");
    action("Seed predator", "Give some cells the ability to engulf others.", "seedCarnivory");
    action("Seed rhythm", "Give some cells rhythmic flagella beating.", "seedRhythmicMovement");
    action("Seed shell", "Give some cells a cell wall.", "seedCellWall");
    action("Seed jaw", "Give some cells wall-breaching enzymes.", "seedLyticBreach");
    action("Seed parasite", "Give some cells the ability to siphon energy from hosts.", "seedParasitism");
    action("Clear food", "Remove all food, clouds, deposits and haze.", "clearFood");
    addConfirmButton(actions, "Clear cells", "Kill all cells?", "Remove every cell. The world's age and history stay.", () => send({ type: "clearProtocells" }));
    addConfirmButton(actions, "New world", "Erase world?", "Reload the page and start a new world from the founder cell. The current world is lost.", startNewWorld);

    // Vents & flow
    const vents = section("vents", "Vents & flow", true);
    addRange(vents, { label: "Vent output", min: 0, max: 12, step: 0.05, hint: "Food released by the vents.", read: (s) => s.ventOutput ?? 1, apply: numeric("setVentOutput"), format: times1 });
    addRange(vents, { label: "Ocean swell", min: 0, max: 1, step: 0.01, hint: "Back-and-forth surge of the whole water column.", read: (s) => s.oceanSwell ?? 0.34, apply: numeric("setOceanSwell"), format: percent });
    addRange(vents, { label: "Bottom current", min: 0, max: 3, step: 0.05, hint: "Steady flow along the seabed.", read: (s) => s.bottomCurrentStrength ?? 1, apply: numeric("setBottomCurrentStrength"), format: times1 });
    addRange(vents, { label: "Eddies", min: 0, max: 3, step: 0.05, hint: "Strength of the swirling eddies.", read: (s) => s.eddyStrength ?? 1, apply: numeric("setEddyStrength"), format: times1 });
    addRange(vents, { label: "Food flow", min: 0.1, max: 2, step: 0.05, hint: "How strongly the water carries food.", read: (s) => s.foodFlowCoupling ?? 1, apply: numeric("setFoodFlowCoupling"), format: times1 });
    addRange(vents, { label: "Cell flow", min: 0.02, max: 1, step: 0.01, hint: "How strongly the water carries cells.", read: (s) => s.cellFlowCoupling ?? 0.28, apply: numeric("setCellFlowCoupling"), format: times2 });
    addToggle(vents, "Bottom seeps", "Small food sources along the seabed.", (s) => s.bottomSeepsEnabled ?? true, toggle("setBottomSeepsEnabled"));
    addRange(vents, { label: "Seep output", min: 0, max: 4, step: 0.05, hint: "Food released by the bottom seeps.", read: (s) => s.bottomSeepOutput ?? 1, apply: numeric("setBottomSeepOutput"), format: times1 });

    // Food
    const food = section("food", "Food", false);
    addRange(food, { label: "Offscreen food", min: 0, max: 12, step: 0.05, hint: "Food drifting in from outside the view.", read: (s) => s.offscreenFoodInflow ?? 0, apply: numeric("setOffscreenFoodInflow"), format: times1 });
    addRange(food, { label: "Dense food", min: 0, max: 0.75, step: 0.01, hint: "Share of food that is heavy and sinks.", read: (s) => s.denseFoodFraction ?? 0.25, apply: numeric("setDenseFoodFraction"), format: percent });
    addToggle(food, "Food clouds", "Merge food into clouds when there is a lot of it (cheaper to simulate).", (s) => s.foodCloudsEnabled ?? true, toggle("setFoodCloudsEnabled"));
    addRange(food, { label: "Cloud threshold", min: 0, max: 50_000, step: 250, hint: "Food particle count above which food merges into clouds.", read: (s) => s.foodCloudActivationParticleCount ?? 3000, apply: numeric("setFoodCloudActivationParticleCount"), format: whole });
    addToggle(food, "Chemical haze", "Dissolved food field fed by vents and seeps.", (s) => s.chemicalHazeEnabled ?? true, toggle("setChemicalHazeEnabled"));
    if (options.canvasRenderer) {
      // Read only by the Canvas2D fallback renderer.
      addRange(food, { label: "Haze opacity", min: 0, max: 0.5, step: 0.01, hint: "How visible the haze is drawn.", read: (s) => s.chemicalHazeRenderOpacity ?? 0.18, apply: numeric("setChemicalHazeOpacity"), format: percent });
      addRange(food, { label: "Visible food", min: 250, max: 50_000, step: 250, hint: "Most food particles drawn per frame.", read: (s) => s.visibleFoodParticleBudget ?? 5000, apply: numeric("setVisibleFoodParticleBudget"), format: whole });
    }

    // Evolution
    const evolution = section("evolution", "Evolution", true);
    addRange(evolution, { label: "Base mutation", min: 0, max: 1, step: 0.01, hint: "Chance that a trait takes a small step at a division (size and shape always drift). Small steps are how a weak ability grows strong.", read: (s) => s.baseMutationRate ?? 0.18, apply: numeric("setMutationRate"), format: percent });
    addRange(evolution, { label: "Evolutionary jump", min: 0, max: 0.25, step: 0.001, hint: "Scales how often a weak new ability appears at a division: a first filopodium, a new way of feeding, a holdfast, a burrower and so on (0.8% is the original rate).", read: (s) => s.evolutionaryJumpRate ?? 0.008, apply: numeric("setInnovationRate"), format: percent1 });
    addLiveGroup(evolution, "Evolution");

    // Population
    const population = section("population", "Population", true);
    addLiveGroup(population, "Population");

    // Species (evolution v4 taxonomy: two-part names in terrain worlds; display only)
    const speciesBody = section("species", "Species", true);
    let nameStyle: NameStyle = stored.prefs.nameStyle ?? "both";
    addSelect(
      speciesBody,
      "Names",
      "How species are named here: the two-part Latin name (genus and species), the descriptive common name, or both. Worlds without ranks (classic) have common names only.",
      [
        ["both", "Latin and common"],
        ["latin", "Latin"],
        ["common", "Common"]
      ] as const,
      () => nameStyle,
      (value) => {
        nameStyle = value;
        stored.prefs.nameStyle = value;
        writeStored(stored);
        lastSpeciesKey = "";
        lastLineageKey = "";
      }
    );
    const speciesCounts = element("div", "wp-lab-note");
    const speciesList = element("div", "wp-lab-species");
    speciesBody.append(speciesCounts, speciesList);
    let lastSpeciesKey = "";
    syncers.push((_settings, snapshot) => {
      const summary = snapshot ? readTaxonomy(snapshot) : null;
      if (!summary) return;
      setText(
        speciesCounts,
        `${whole(summary.living)} living species` +
          (summary.genera > 0
            ? ` · ${whole(summary.genera)} ${summary.genera === 1 ? "genus" : "genera"} · ${whole(summary.families)} ${summary.families === 1 ? "way" : "ways"} of life`
            : "")
      );
      const key = nameStyle + summary.top.map((row) => `${row.id}:${row.population}:${row.latin ?? ""}`).join("|");
      if (key === lastSpeciesKey) return;
      lastSpeciesKey = key;
      speciesList.replaceChildren(
        ...summary.top.map((row) => {
          const line = element("div", "wp-lab-species-row");
          const swatch = element("span", "wp-lab-species-swatch");
          swatch.style.background = row.color;
          const name = element("span", "wp-lab-species-name");
          const latin = nameStyle !== "common" && row.latin ? element("i", "", row.latin) : null;
          const common = nameStyle !== "latin" || !row.latin ? element("span", latin ? "wp-lab-species-common" : "", latin ? ` (${row.common})` : row.common) : null;
          if (latin) name.append(latin);
          if (common) name.append(common);
          const family = row.family ? FAMILIES[row.family as FamilyKey]?.label ?? row.family : "";
          name.title = `${row.latin ? `${row.latin} · ` : ""}${row.common}${family ? ` · ${family}` : ""}${row.convergent ? " · evolved this way of life on its own" : ""}`;
          const count = element("span", "wp-lab-species-count", whole(row.population));
          line.append(swatch, name, count);
          return line;
        })
      );
    });

    // Lineages (evolution v4: a Muller plot of species over the whole history; terrain worlds)
    const lineageBody = section("lineages", "Lineages", true);
    const lineage = createLineageChart();
    lineageBody.append(lineage.element);
    cleanups.push(() => lineage.dispose());
    let lastLineage: LineageChart | null = null;
    let lastLineageKey = "";
    syncers.push((_settings, snapshot) => {
      const next = snapshot ? readLineage(snapshot) : null;
      if (next) lastLineage = next;
      const chart = lastLineage;
      const key = chart ? `${nameStyle}:${chart.ticks.length}:${chart.ticks[chart.ticks.length - 1]}:${chart.ids.length}` : nameStyle;
      if (key === lastLineageKey) return;
      lastLineageKey = key;
      lineage.update(chart, nameStyle);
    });

    // Rendering (drawing only: none of this changes the sim; remembered on this computer)
    const rendering = section("rendering", "Rendering", true);
    const renderLine = element("div", "wp-lab-note");
    rendering.append(renderLine);
    syncers.push(() => {
      const info = options.renderInfo?.();
      if (!info) {
        setText(renderLine, options.canvasRenderer ? "Canvas2D fallback: only the tier limits apply." : "");
        return;
      }
      const lens = LENS_STATE.enabled ? ` · lens ${info.lensDrawn < info.lensLocal ? `${whole(info.lensDrawn)}/` : ""}${whole(info.lensLocal)} cells` : "";
      setText(renderLine, `${whole(sim.protocellCount)} cells as ${TIER_WORDS[info.tier] ?? info.tier} · ${info.width}×${info.height} px${lens}`);
    });
    const renderRange = (spec: RangeSpec): void => {
      addRange(rendering, {
        ...spec,
        apply: (value) => {
          spec.apply(value);
          rememberRender();
        }
      });
    };
    renderRange({
      label: "Resolution",
      min: RENDER_SCALE.minResolution,
      max: RENDER_SCALE.maxResolution,
      step: 0.05,
      hint: "Pixels drawn, as a share of your screen's own resolution. Lower is cheaper and softer; 100% is sharpest.",
      read: () => RENDER_SCALE.resolution,
      apply: (value) => {
        RENDER_SCALE.resolution = value;
      },
      format: percent,
      lockedReason: options.canvasRenderer ? "WebGL renderer only." : undefined
    });
    renderRange({
      label: "Full detail up to",
      min: 0,
      max: 5000,
      step: 50,
      hint: "Up to this many cells, every cell is drawn with its membrane, flagella, symbionts and stalk. Above it, cells become simple discs.",
      read: () => CELL_LOD.detailedLimit,
      apply: (value) => {
        CELL_LOD.detailedLimit = Math.round(value);
        if (CELL_LOD.simpleLimit < CELL_LOD.detailedLimit) CELL_LOD.simpleLimit = CELL_LOD.detailedLimit;
      },
      format: whole
    });
    renderRange({
      label: "Discs up to",
      min: 0,
      max: 50_000,
      step: 500,
      hint: "Up to this many cells, cells are simple lit discs. Above it, the whole population is a glowing field of pixels.",
      read: () => CELL_LOD.simpleLimit,
      apply: (value) => {
        CELL_LOD.simpleLimit = Math.max(CELL_LOD.detailedLimit, Math.round(value));
      },
      format: whole
    });
    renderRange({
      label: "Pixel field",
      min: 400,
      max: 2400,
      step: 20,
      hint: "Size of the pixel field used above the disc limit (longest side, px). Smaller is chunkier; the original used 980.",
      read: () => CELL_LOD.denseBufferLongestSide,
      apply: (value) => {
        CELL_LOD.denseBufferLongestSide = Math.round(value);
      },
      format: (value) => `${whole(value)} px`
    });
    renderRange({
      label: "Magnifier zoom",
      min: LENS.minZoom,
      max: LENS.maxZoom,
      step: 0.1,
      hint: "How much the magnifier enlarges (the original was 4.4x). Turn it on with the lens icon in the top-right corner, or M.",
      read: () => LENS.zoom,
      apply: (value) => {
        LENS.zoom = value;
      },
      format: times1,
      lockedReason: options.canvasRenderer ? "WebGL renderer only." : undefined
    });
    renderRange({
      label: "Magnifier size",
      min: LENS.minRadius,
      max: LENS.maxRadius,
      step: 2,
      hint: "Radius of the magnifier (the original was 132 px). It never covers more than about a fifth of the screen.",
      read: () => LENS.radius,
      apply: (value) => {
        LENS.radius = Math.round(value);
      },
      format: (value) => `${whole(value)} px`,
      lockedReason: options.canvasRenderer ? "WebGL renderer only." : undefined
    });

    addLiveGroup(section("environment", "Environment", false), "Environment");
    addLiveGroup(section("energy", "Energy", false), "Energy");
    addLiveGroup(section("viruses", "Viruses", false), "Viruses");

    // Look (not saved with the world, but remembered on this computer; Lively's own
    // Customize properties set the same knobs and win when Lively sends them)
    const look = section("look", "Look", false);
    const lookRange = (label: string, hint: string, key: "glow" | "saturation" | "trails"): void => {
      addRange(look, {
        label,
        min: 0,
        max: 100,
        step: 1,
        hint,
        read: () => Math.round(currentLook()[key] * 100),
        apply: (value) => rememberLook({ ...currentLook(), [key]: value / 100 }),
        format: (value) => `${Math.round(value)}%`
      });
    };
    lookRange("Glow", "Halo and bloom around cells.", "glow");
    lookRange("Saturation", "Colour strength.", "saturation");
    lookRange("Trails", "How long motion trails linger.", "trails");
    addToggle(
      look,
      "Calm zone",
      "Keep the left strip quieter for desktop icons.",
      () => currentLook().calmZone,
      (value) => rememberLook({ ...currentLook(), calmZone: value })
    );

    document.body.append(pane);
    return pane;
  }

  if (options.open ?? stored.open) setOpen(true);

  return {
    get open() {
      return open;
    },
    setOpen,
    dispose(): void {
      window.clearInterval(syncTimer);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      for (const cleanup of cleanups) cleanup();
      syncers.length = 0;
      launcher.remove();
      root?.remove();
      root = null;
      open = false;
    }
  };
}

// ---------------------------------------------------------------- helpers

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

/**
 * Choices made in the lab pane that outlive a reload: environment, daylight and
 * look. main.ts applies them at start where the address names no value of its own.
 */
export type LabPreferences = {
  environment?: "terrarium" | "classic";
  daylight?: "clock" | "sim" | "off";
  look?: RuntimeLook;
  render?: RenderPreferences;
  nameStyle?: NameStyle;
};

/** How the Species list names species. */
export type NameStyle = "both" | "latin" | "common";

/** The Rendering section's values. */
export type RenderPreferences = {
  resolution: number;
  detailedLimit: number;
  simpleLimit: number;
  denseSide: number;
  lensZoom: number;
  lensRadius: number;
};

const TIER_WORDS: Record<string, string> = { detailed: "full detail", simple: "discs", dense: "pixel field" };

function currentRender(): RenderPreferences {
  return {
    resolution: RENDER_SCALE.resolution,
    detailedLimit: CELL_LOD.detailedLimit,
    simpleLimit: CELL_LOD.simpleLimit,
    denseSide: CELL_LOD.denseBufferLongestSide,
    lensZoom: LENS.zoom,
    lensRadius: LENS.radius
  };
}

/**
 * At start: put back the Rendering section's remembered values. Tier limits named in the
 * address (?detailLimit=, ?simpleLimit=, ?denseSide=) win over the remembered ones.
 */
export function applyRenderPreferences(prefs: LabPreferences, params: URLSearchParams): void {
  const render = prefs.render;
  if (!render) return;
  RENDER_SCALE.resolution = render.resolution;
  if (!params.has("detailLimit")) CELL_LOD.detailedLimit = render.detailedLimit;
  if (!params.has("simpleLimit")) CELL_LOD.simpleLimit = Math.max(CELL_LOD.detailedLimit, render.simpleLimit);
  if (!params.has("denseSide")) CELL_LOD.denseBufferLongestSide = render.denseSide;
  LENS.zoom = render.lensZoom;
  LENS.radius = render.lensRadius;
}

export function readLabPreferences(): LabPreferences {
  return readStored().prefs;
}

/** The look as the renderer tokens currently have it (Lively or URL parameters may have changed it). */
function currentLook(): RuntimeLook {
  return {
    glow: GLOW.bloomIntensity,
    saturation: SATURATION.value,
    trails: TRAILS.owner,
    calmZone: (CALM_ZONE.particleDensity as number) !== 0
  };
}

/** Lineage chart: the worker sends it when a sample is recorded (and now and then); in-process it is built here. */
function readLineage(snapshot: AbiogenesisRenderSnapshot): LineageChart | null {
  const ext = snapshot.codec?.snapshot.ext?.lineage as LineageChart | undefined;
  if (ext && Array.isArray(ext.samples)) return ext;
  return snapshot.lineage && snapshot.species ? lineageChart(snapshot.lineage, snapshot.species) : null;
}

/** Species summary: the worker sends it ready-made; in-process it is built from the species records. */
function readTaxonomy(snapshot: AbiogenesisRenderSnapshot): TaxonomySummary | null {
  const ext = snapshot.codec?.snapshot.ext?.taxonomy as TaxonomySummary | undefined;
  if (ext && Array.isArray(ext.top)) return ext;
  return snapshot.species && Object.keys(snapshot.species).length > 0 ? taxonomySummary(snapshot.species, undefined, 10) : null;
}

/** Era name: the worker sends it ready-made; in-process it is derived from the milestone records. */
function readEra(snapshot: AbiogenesisRenderSnapshot): string | null {
  const ext = snapshot.codec?.snapshot.ext?.milestones as { era?: string } | undefined;
  if (ext?.era) return ext.era;
  const records = snapshot.milestones;
  if (!records) return null;
  const reached: Record<string, number> = {};
  for (const record of records) {
    const at = record.id.indexOf("@");
    reached[at >= 0 ? record.id.slice(0, at) : record.id] = record.tick;
  }
  return currentEra({ reached } as unknown as MilestoneLog);
}

function closestSpeedIndex(speed: number): number {
  let best = 0;
  for (let i = 1; i < SPEED_STEPS.length; i += 1) {
    if (Math.abs(SPEED_STEPS[i] - speed) < Math.abs(SPEED_STEPS[best] - speed)) best = i;
  }
  return best;
}

function clampIndex(index: number): number {
  return Math.max(0, Math.min(SPEED_STEPS.length - 1, Math.round(index)));
}

function formatSpeed(speed: number): string {
  return `${Number(speed.toFixed(2))}x`;
}

function decimalsOf(step: number): number {
  const text = String(step);
  const exponent = text.indexOf("e-");
  if (exponent >= 0) return Number(text.slice(exponent + 2));
  const dot = text.indexOf(".");
  return dot < 0 ? 0 : text.length - dot - 1;
}

type Stored = { open: boolean; collapsed: Record<string, boolean>; prefs: LabPreferences };

function readPrefs(raw: unknown): LabPreferences {
  const prefs: LabPreferences = {};
  if (!raw || typeof raw !== "object") return prefs;
  const value = raw as Record<string, unknown>;
  if (value.environment === "terrarium" || value.environment === "classic") prefs.environment = value.environment;
  if (value.daylight === "clock" || value.daylight === "sim" || value.daylight === "off") prefs.daylight = value.daylight;
  if (value.nameStyle === "both" || value.nameStyle === "latin" || value.nameStyle === "common") prefs.nameStyle = value.nameStyle;
  const look = value.look as Record<string, unknown> | undefined;
  const unit = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 1;
  if (look && unit(look.glow) && unit(look.saturation) && unit(look.trails) && typeof look.calmZone === "boolean") {
    prefs.look = { glow: look.glow, saturation: look.saturation, trails: look.trails, calmZone: look.calmZone };
  }
  const render = value.render as Record<string, unknown> | undefined;
  const within = (x: unknown, min: number, max: number): x is number => typeof x === "number" && Number.isFinite(x) && x >= min && x <= max;
  if (
    render &&
    within(render.resolution, RENDER_SCALE.minResolution, RENDER_SCALE.maxResolution) &&
    within(render.detailedLimit, 0, 1_000_000) &&
    within(render.simpleLimit, 0, 1_000_000) &&
    within(render.denseSide, 64, 8192) &&
    within(render.lensZoom, LENS.minZoom, LENS.maxZoom) &&
    within(render.lensRadius, LENS.minRadius, LENS.maxRadius)
  ) {
    prefs.render = {
      resolution: render.resolution,
      detailedLimit: Math.round(render.detailedLimit),
      simpleLimit: Math.round(render.simpleLimit),
      denseSide: Math.round(render.denseSide),
      lensZoom: render.lensZoom,
      lensRadius: render.lensRadius
    };
  }
  return prefs;
}

// Storage can throw on file:// pages and in locked-down webviews; the pane then just forgets its state.
function readStored(): Stored {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<Stored> | null) : null;
    const collapsed: Record<string, boolean> = {};
    if (parsed?.collapsed && typeof parsed.collapsed === "object") {
      for (const [id, value] of Object.entries(parsed.collapsed)) if (typeof value === "boolean") collapsed[id] = value;
    }
    return { open: parsed?.open === true, collapsed, prefs: readPrefs(parsed?.prefs) };
  } catch {
    return { open: false, collapsed: {}, prefs: {} };
  }
}

function writeStored(stored: Stored): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Not remembered; nothing else depends on it.
  }
}

/** Reloads the page with fresh=1, which makes main.ts skip the saved world. */
function startNewWorld(): void {
  const url = new URL(window.location.href);
  const hadFresh = url.searchParams.has("fresh");
  url.searchParams.set("fresh", "1");
  try {
    // Without this the address would keep fresh=1 and every later reload would discard the world again.
    if (!hadFresh) window.sessionStorage.setItem(FRESH_FLAG_KEY, "1");
  } catch {
    // The parameter then stays in the address.
  }
  if (url.href === window.location.href) window.location.reload();
  else window.location.assign(url.href);
}

/** After a "New world" reload: take fresh=1 out of the address again (main.ts has already read it). */
function dropFreshParamAfterNewWorld(): void {
  try {
    if (window.sessionStorage.getItem(FRESH_FLAG_KEY) !== "1") return;
    window.sessionStorage.removeItem(FRESH_FLAG_KEY);
    const url = new URL(window.location.href);
    url.searchParams.delete("fresh");
    window.history.replaceState(window.history.state, "", url.href);
  } catch {
    // Some hosts refuse to rewrite a file:// address; the parameter then stays.
  }
}
