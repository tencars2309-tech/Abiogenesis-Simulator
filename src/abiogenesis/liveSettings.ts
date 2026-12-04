// Settings the lab pane may change while the world runs (command "setSetting").
//
// Most sim settings had no command, so they could only be set when a world was
// created. This table is the whitelist: a key that is not listed here cannot be
// changed live, and values are clamped to the range given.

import type { AbiogenesisSettings } from "./state";

export type LiveSettingKey =
  | "populationSoftCap"
  | "crowdingCostStrength"
  | "abiogenesisRate"
  | "horizontalTransferRate"
  | "endosymbiosisChance"
  | "marineSnowRate"
  | "ventDriftStrength"
  | "cellSpacingStrength"
  | "foodDissolveRate"
  | "foodSupply"
  | "matGrowth"
  | "scavengeRate"
  | "specialization"
  | "pathwayBudget"
  | "producerFirst"
  | "carbonCurrency"
  | "geneDuplication"
  | "dormantWakeRate"
  | "geneSilenceRate"
  | "stepSizeEvolution"
  | "switchingJumpRate"
  | "plasmidJumpRate"
  | "plasmidSpread"
  | "virusInfectivity"
  | "virusOriginRate"
  | "virusLatentTicks"
  | "dayLengthTicks"
  | "baseMetabolicRate"
  | "foodEnergyValue"
  | "predatorDigestionEfficiency"
  | "lyticBreachLevelUpChance"
  | "evasionStrength"
  | "wallDrag"
  | "parasiteSiphonRate";

export type LiveSetting = {
  key: LiveSettingKey;
  label: string;
  group: "Population" | "Evolution" | "Environment" | "Energy" | "Viruses";
  min: number;
  max: number;
  step: number;
  /** Value used when the world's settings do not carry the key yet. */
  fallback: number;
  hint: string;
};

export const LIVE_SETTINGS: readonly LiveSetting[] = [
  { key: "populationSoftCap", label: "Population cap", group: "Population", min: 100, max: 20000, step: 100, fallback: 2500, hint: "Where crowding stress starts. Higher holds more cells but each tick costs more." },
  { key: "crowdingCostStrength", label: "Crowding stress", group: "Population", min: 0, max: 10, step: 0.1, fallback: 1.5, hint: "How hard upkeep rises once the population passes the cap." },
  { key: "cellSpacingStrength", label: "Cell spacing", group: "Population", min: 0, max: 0.6, step: 0.01, fallback: 0.22, hint: "Push between overlapping cells (terrain worlds). 0 lets cells stack." },
  { key: "abiogenesisRate", label: "Spontaneous origins", group: "Evolution", min: 0, max: 0.01, step: 0.0000001, fallback: 1 / 108_000, hint: "How often a new protocell arises on its own in a vent pore, at normal speed (faster sim speeds make it sooner). Default about once every half hour; far right is off. A saved world set to exactly once a minute (the old default) is moved to the new default when it loads." },
  { key: "horizontalTransferRate", label: "Gene transfer", group: "Evolution", min: 0, max: 0.001, step: 0.00001, fallback: 0, hint: "Chance per cell per tick of picking up an ability (a pathway, a flagellum, a holdfast...) from a touching neighbour. Off by default: it short-cuts gradual evolution." },
  { key: "scavengeRate", label: "Weak engulfing", group: "Evolution", min: 0, max: 0.5, step: 0.01, fallback: 0.08, hint: "How often a grazer with a weak engulfing pathway tries to swallow a much smaller neighbour (per tick). This small payoff is what lets a lineage climb toward predation step by step; 0 turns it off." },
  { key: "specialization", label: "Specialist advantage", group: "Evolution", min: 0, max: 1, step: 0.01, fallback: 0.35, hint: "How much each feeding pathway weakens the others a cell carries. Higher favours specialists (pure grazers, light-feeders, chemotrophs, hunters) over mixed feeders; 0 lets one cell do everything at no cost. Applies to cells as they are born." },
  { key: "pathwayBudget", label: "Pathway budget", group: "Evolution", min: 0, max: 2, step: 0.05, fallback: 0, hint: "Feeding pathways share one budget: once a cell's pathways add up to more than one full pathway, each works at its share (total to the minus this power). At 1 a second pathway only pays where its food is richer; above 1 specialists beat cells that do everything. A weak new pathway is barely penalised, so grazing can be traded away step by step. 0 uses Specialist advantage instead. Applies to cells as they are born." },
  { key: "geneDuplication", label: "Gene duplication", group: "Evolution", min: 0, max: 1, step: 0.05, fallback: 0.5, hint: "Share of new feeding pathways (chemosynthesis, light, dissolved carbon) that arise as a silent copy of the cell's strongest pathway instead of a weak working one. The copy waits, costing nothing, until it switches on. 0 is the old rule. On by default in terrain worlds." },
  { key: "dormantWakeRate", label: "Waking dormant genes", group: "Evolution", min: 0, max: 0.05, step: 0.001, fallback: 0.01, hint: "Chance per division that a silent pathway switches on and starts working (and costing). Higher tries new ways of feeding more often." },
  { key: "geneSilenceRate", label: "Silencing genes", group: "Evolution", min: 0, max: 0.05, step: 0.0005, fallback: 0.01, hint: "Chance per division that a working pathway goes silent (a cell always keeps one). This is how a mixed feeder becomes a specialist in one step, and can switch back later." },
  { key: "stepSizeEvolution", label: "Mutation size evolution", group: "Evolution", min: 0, max: 0.4, step: 0.01, fallback: 0.15, hint: "How fast each lineage's own mutation size changes. Lineages under pressure can evolve bigger steps, settled ones smaller. 0 fixes every lineage at the standard size." },
  { key: "switchingJumpRate", label: "Switching on demand", group: "Evolution", min: 0, max: 0.1, step: 0.0005, fallback: 0.02, hint: "Chance per division that a cell with two or more feeding pathways gains a weak regulator. A regulated cell runs whichever pathway pays best where it is and turns the others down, so it escapes most of the specialist trade-off, but the regulator costs upkeep and always lags behind a change. 0 turns it off." },
  { key: "plasmidJumpRate", label: "New plasmids", group: "Evolution", min: 0, max: 0.05, step: 0.0005, fallback: 0.002, hint: "Chance per division that a cell copies one of its working chemistry pathways (chemosynthesis, light, dissolved carbon) onto a plasmid: a small loop of genes it can pass to touching cells, which then work that pathway too and pay its upkeep. 0 turns new plasmids off." },
  { key: "plasmidSpread", label: "Plasmid spread", group: "Evolution", min: 0, max: 0.02, step: 0.0001, fallback: 0.001, hint: "How readily plasmids cross to touching cells (times each plasmid's own evolving transfer rate). Each crossing costs the donor energy, and a gold thread marks it. Higher values let plasmids spread whether or not they pay; 0 stops spreading." },
  { key: "lyticBreachLevelUpChance", label: "Wall-breaker evolution", group: "Evolution", min: 0, max: 0.2, step: 0.005, fallback: 0.06, hint: "Chance per division that a predator's wall-breaker (lytic breach) climbs a level; it drops a level at 0.06. Walls climb and drop at 0.06 too, so at the default predators and walled prey race on even terms. Lower lets walls win. A saved world set to exactly 0.02 (the old default) is moved to the new default when it loads." },
  { key: "evasionStrength", label: "Escape by speed", group: "Evolution", min: 0, max: 1, step: 0.05, fallback: 0.6, hint: "How often a prey cell faster than its predator slips away (this share at twice the predator's speed, less when closer, none when slower). Makes speed a defence that rivals a wall; predators answer with stronger flagella. 0 turns it off." },
  { key: "wallDrag", label: "Wall weight", group: "Evolution", min: 0, max: 0.5, step: 0.01, fallback: 0.15, hint: "How much each wall level slows a cell's swimming. With escape by speed this is the trade-off between armour and speed: walled prey are safe from weak predators but easy to catch. 0 makes walls weightless." },
  { key: "endosymbiosisChance", label: "Endosymbiosis", group: "Evolution", min: 0, max: 0.01, step: 0.0001, fallback: 0.0004, hint: "Chance that an engulfed cell is kept alive as a symbiont." },
  { key: "matGrowth", label: "Mat growth", group: "Environment", min: 0, max: 20, step: 0.5, fallback: 1, hint: "How fast cells that grip the seabed build mats and stromatolites (times the normal rate). In terrain worlds each layer is coloured by the species that laid it down, so faster growth shows those bands sooner. Mats raise the seabed for cells, up to 60 px. 0 stops new growth; old mats still slowly erode." },
  { key: "producerFirst", label: "Producer-first world", group: "Environment", min: 0, max: 1, step: 1, fallback: 0, hint: "1: new founders and spontaneous origins are weak chemical feeders that cannot graze, vent and snow food shrink to a twentieth (scarce abiotic organics; Vent food still scales it), and producers leak dissolved carbon. Grazing then has to evolve, on what producers make. Existing cells are not changed: use New world." },
  { key: "carbonCurrency", label: "Carbon needed to divide", group: "Environment", min: 0, max: 1, step: 1, fallback: 0, hint: "1: a cell needs biomass carbon as well as energy to divide. Food, prey and dissolved carbon bring it; chemistry and light do not, so those cells fix their own at an energy cost and leak some. Meant to be used with Producer-first world." },
  { key: "foodSupply", label: "Vent food", group: "Environment", min: 0, max: 2, step: 0.05, fallback: 1, hint: "Food particles, clouds and haze from vents and seeps, without changing their heat, chemistry or currents. Lower makes chemosynthesis, light and dissolved carbon matter more; too low and the world starves." },
  { key: "foodDissolveRate", label: "Food dissolving", group: "Environment", min: 0, max: 0.01, step: 0.0001, fallback: 0.0012, hint: "Share of drifting food that dissolves into the water as organic carbon each tick. Higher keeps food near the vents and feeds carbon absorbers; 0 is the old world, where food drifts everywhere until eaten." },
  { key: "virusInfectivity", label: "Virus infectiousness", group: "Viruses", min: 0, max: 0.1, step: 0.001, fallback: 0.02, hint: "How readily a virus infects a cell whose surface it matches. Viruses hit the commonest surfaces hardest, so no lineage stays on top for long; cells escape by changing their surface. 0 turns infection off. On by default in terrain worlds." },
  { key: "virusOriginRate", label: "New virus strains", group: "Viruses", min: 0, max: 0.001, step: 0.00001, fallback: 1 / 15000, hint: "Chance per tick that a new strain appears, keyed to the most common cell surface in the world (only with 300 or more cells)." },
  { key: "virusLatentTicks", label: "Latent period (ticks)", group: "Viruses", min: 30, max: 2000, step: 10, fallback: 300, hint: "Ticks from infection to burst. An infected cell keeps feeding but cannot divide; when it bursts, a lime flash marks the spot." },
  { key: "marineSnowRate", label: "Marine snow", group: "Environment", min: 0, max: 0.3, step: 0.005, fallback: 0.02, hint: "Organic particles falling from the surface, per tick." },
  { key: "ventDriftStrength", label: "Vent drift", group: "Environment", min: 0, max: 1, step: 0.01, fallback: 0.35, hint: "How far each vent's long-term activity wanders." },
  { key: "dayLengthTicks", label: "Day length (ticks)", group: "Environment", min: 3600, max: 864000, step: 3600, fallback: 216000, hint: "Length of a day/night cycle in sim-time mode." },
  { key: "baseMetabolicRate", label: "Base metabolism", group: "Energy", min: 0.0005, max: 0.01, step: 0.0001, fallback: 0.0025, hint: "Energy every cell burns per tick just to stay alive." },
  { key: "foodEnergyValue", label: "Food energy", group: "Energy", min: 2, max: 40, step: 0.5, fallback: 12, hint: "Energy in one food particle." },
  { key: "predatorDigestionEfficiency", label: "Predator digestion", group: "Energy", min: 0.1, max: 1, step: 0.01, fallback: 0.55, hint: "Share of a prey's energy a predator keeps." },
  { key: "parasiteSiphonRate", label: "Parasite siphon", group: "Energy", min: 0, max: 0.2, step: 0.005, fallback: 0.035, hint: "Energy a parasite drains from its host per tick." }
];

const BY_KEY = new Map<string, LiveSetting>(LIVE_SETTINGS.map((setting) => [setting.key, setting]));

/** Applies one live setting to `settings`. Returns false (and changes nothing) for unknown keys or non-numbers. */
export function applyLiveSetting(settings: AbiogenesisSettings, key: string, value: number): boolean {
  const setting = BY_KEY.get(key);
  if (!setting || typeof value !== "number" || !Number.isFinite(value)) return false;
  (settings as unknown as Record<string, number>)[setting.key] = Math.max(setting.min, Math.min(setting.max, value));
  return true;
}
