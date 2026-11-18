import { TRAITS, type Simulation } from "./simulation";
import type { EnvironmentVariantId } from "./abiogenesis";
import type { GenomeTrait, OrganismInspection, SimulationStats, SpyglassSnapshotState, UpgradeType } from "./types";

const TRAIT_LABELS: Record<GenomeTrait, string> = {
  photosynthesis: "Light grazing",
  nutrientUptake: "Food uptake",
  movementSpeed: "Swim speed",
  chemotaxis: "Food seeking",
  toxinResistance: "Hardiness",
  heatTolerance: "Warm tolerance",
  coldTolerance: "Cold tolerance",
  reproductionSpeed: "Breeding speed",
  reproductionThreshold: "Breeding reserve",
  mutationRate: "Variation",
  dormancy: "Resting",
  cooperation: "Schooling"
};

const SIMULATION_SPEED_STEPS = [0.25, 0.5, 1, 2, 5, 10, 25] as const;
const ENVIRONMENT_VARIANT_LABELS: Record<EnvironmentVariantId, string> = {
  classic: "Current / Classic",
  deepSeaVentVisuals: "Deep Sea Vent Visuals",
  imageBackground: "Image Background",
  basinVentMap: "Basin Vent Map",
  ecologyVentMap: "Ecology Vent Map",
  cavernVentMap: "Cavern Vent Map",
  strataVentMap: "Strata Vent Map"
};

export type SavedSimulationSummary = {
  id: string;
  name: string;
  savedAt?: string;
  modifiedAt?: string;
  bytes?: number;
  summary?: {
    cells?: number;
    foodParticles?: number;
    foodClouds?: number;
    lineages?: number;
  };
};

export type SaveGameListResult = {
  ok: boolean;
  saves: SavedSimulationSummary[];
  message?: string;
};

export type SaveGameActionResult = {
  ok: boolean;
  message: string;
  save?: SavedSimulationSummary;
};

export interface AbiogenesisControls {
  isPaused: () => boolean;
  togglePause: () => boolean;
  pulseVents: () => void;
  triggerVolcanicEvent: () => void;
  increaseVentActivity: () => void;
  decreaseVentActivity: () => void;
  setOceanSwell: (value: number) => void;
  setBottomCurrentStrength: (value: number) => void;
  setEddyStrength: (value: number) => void;
  setFoodFlowCoupling: (value: number) => void;
  setCellFlowCoupling: (value: number) => void;
  setVentOutput: (value: number) => void;
  setOffscreenFoodInflow: (value: number) => void;
  setDenseFoodFraction: (value: number) => void;
  setFoodCloudsEnabled: (value: boolean) => void;
  setFoodCloudActivationParticleCount: (value: number) => void;
  setVisibleFoodParticleBudget: (value: number) => void;
  setChemicalHazeEnabled: (value: boolean) => void;
  setChemicalHazeOpacity: (value: number) => void;
  setBottomSeepsEnabled: (value: boolean) => void;
  setBottomSeepOutput: (value: number) => void;
  setEnvironmentVariant: (value: EnvironmentVariantId) => void;
  setBackgroundImagePath: (value: string) => void;
  setBackgroundImageScale: (value: number) => void;
  setEvolutionaryJumpRate: (value: number) => void;
  setBaseMutationRate: (value: number) => void;
  setSimulationSpeed: (value: number) => void;
  setDetailedProtocellRenderLimit: (value: number) => void;
  setSimpleProtocellRenderLimit: (value: number) => void;
  toggleMagnifier: () => boolean;
  toggleSpyglass: () => boolean;
  getSpyglassSnapshot: () => SpyglassSnapshotState;
  unpinSpyglass: () => void;
  toggleFlowDebug: () => boolean;
  toggleChemicalParticles: () => boolean;
  seedProtocells: (count: number) => void;
  seedCarnivoryTrait: () => void;
  seedRhythmicMovementTrait: () => void;
  seedCellWallTrait: () => void;
  seedLyticBreachTrait: () => void;
  seedParasitismTrait: () => void;
  saveSimulation: () => void;
  loadSimulation: () => void;
  saveNamedSimulation: (name?: string) => Promise<SaveGameActionResult>;
  loadSavedSimulation: (id: string) => Promise<SaveGameActionResult>;
  listSavedSimulations: () => Promise<SaveGameListResult>;
  resetSimulation: () => void;
  enterWallpaperMode: () => void;
  clearProtocells: () => void;
  clearChemicalParticles: () => void;
  getAbiogenesisStats: () => {
    protocells: number;
    activeFoodParticles: number;
    settledFoodParticles: number;
    floatyFoodParticles: number;
    denseFoodParticles: number;
    visibleFoodParticles: number;
    foodClouds: number;
    foodCloudEnergy: number;
    foodCloudModeActive: boolean;
    chemicalHazeEnergy: number;
    bottomSeepCount: number;
    chemicalHazeEnabled: boolean;
    chemicalHazeOpacity: number;
    bottomSeepsEnabled: boolean;
    bottomSeepOutput: number;
    environmentVariant: EnvironmentVariantId;
    backgroundImageScale: number;
    depositedFood: number;
    totalFood: number;
    replications: number;
    cellDeaths: number;
    averageCellEnergy: number;
    lowEnergyCells: number;
    averageFoodEatenSinceDivision: number;
    averagePredatorEnergy: number;
    averageMovementEnergyCost: number;
    activeSpeciesCount: number;
    extinctSpeciesCount: number;
    dominantSpeciesName: string;
    habitatZoneCount: number;
    recentHistoryEvents: string[];
    speciesRecords: Array<{
      id: string;
      name: string;
      population: number;
      currentFraction: number;
      peakPopulation: number;
      features: string[];
      parentSpeciesId?: string;
      extinct: boolean;
    }>;
    oceanSwell: number;
    bottomCurrentStrength: number;
    eddyStrength: number;
    foodFlowCoupling: number;
    cellFlowCoupling: number;
    volcanicEvent: number;
    ventOutput: number;
    offscreenFoodInflow: number;
    denseFoodFraction: number;
    foodCloudsEnabled: boolean;
    foodCloudActivationParticleCount: number;
    visibleFoodParticleBudget: number;
    upgradeParticles: number;
    evolutionaryJumpRate: number;
    baseMutationRate: number;
    simulationSpeedMultiplier: number;
    maxSimStepsPerFrame: number;
    simStepsLastFrame: number;
    averageBuoyancy: number;
    minBuoyancy: number;
    maxBuoyancy: number;
    averageSinkRate: number;
    movementCells: number;
    movementPercent: number;
    rhythmicMovementCells: number;
    averageFlagellaCount: number;
    averageMovementForce: number;
    averageMovementInterval: number;
    carnivorousCells: number;
    carnivorousPercent: number;
    parasiteCells: number;
    parasitePercent: number;
    averageParasiteLevel: number;
    parasiteResistantCells: number;
    averageParasiteResistance: number;
    predationEvents: number;
    featureGainEvents: number;
    featureLossEvents: number;
    evolutionaryJumpEvents: number;
    detailedRenderLimit: number;
    simpleRenderLimit: number;
  };
}

export class LabUI {
  private panel = document.querySelector<HTMLDivElement>("#labPanel")!;
  private showPanel = document.querySelector<HTMLButtonElement>("#showPanel")!;
  private cornerToggle = document.querySelector<HTMLButtonElement>("#cornerToggle")!;
  private genomeControls = document.querySelector<HTMLDivElement>("#genomeControls")!;
  private pauseButton = document.querySelector<HTMLButtonElement>("#pausePlay")!;
  private inspectCard: HTMLDivElement;
  private speciesSelect: HTMLSelectElement;
  private speciesCountInput: HTMLInputElement;
  private oceanSwellInput: HTMLInputElement;
  private oceanSwellOutput: HTMLOutputElement;
  private bottomCurrentInput: HTMLInputElement;
  private bottomCurrentOutput: HTMLOutputElement;
  private eddyStrengthInput: HTMLInputElement;
  private eddyStrengthOutput: HTMLOutputElement;
  private foodFlowInput: HTMLInputElement;
  private foodFlowOutput: HTMLOutputElement;
  private cellFlowInput: HTMLInputElement;
  private cellFlowOutput: HTMLOutputElement;
  private ventOutputInput: HTMLInputElement;
  private ventOutputOutput: HTMLOutputElement;
  private offscreenFoodInput: HTMLInputElement;
  private offscreenFoodOutput: HTMLOutputElement;
  private denseFoodInput: HTMLInputElement;
  private denseFoodOutput: HTMLOutputElement;
  private foodCloudsInput: HTMLInputElement;
  private foodCloudThresholdInput: HTMLInputElement;
  private foodCloudThresholdOutput: HTMLOutputElement;
  private visibleFoodBudgetInput: HTMLInputElement;
  private visibleFoodBudgetOutput: HTMLOutputElement;
  private chemicalHazeInput: HTMLInputElement;
  private chemicalHazeOpacityInput: HTMLInputElement;
  private chemicalHazeOpacityOutput: HTMLOutputElement;
  private bottomSeepsInput: HTMLInputElement;
  private bottomSeepOutputInput: HTMLInputElement;
  private bottomSeepOutputOutput: HTMLOutputElement;
  private environmentVariantSelect: HTMLSelectElement;
  private backgroundImageInput: HTMLInputElement;
  private backgroundZoomInput: HTMLInputElement;
  private backgroundZoomOutput: HTMLOutputElement;
  private innovationRateInput: HTMLInputElement;
  private innovationRateOutput: HTMLOutputElement;
  private baseMutationInput: HTMLInputElement;
  private baseMutationOutput: HTMLOutputElement;
  private simulationSpeedInput: HTMLInputElement;
  private simulationSpeedOutput: HTMLOutputElement;
  private detailedRenderInput: HTMLInputElement;
  private detailedRenderOutput: HTMLOutputElement;
  private simpleRenderInput: HTMLInputElement;
  private simpleRenderOutput: HTMLOutputElement;
  private magnifierButton: HTMLButtonElement;
  private spyglassButton: HTMLButtonElement;
  private saveGameNameInput = document.querySelector<HTMLInputElement>("#saveGameName")!;
  private createSaveGameButton = document.querySelector<HTMLButtonElement>("#createSaveGame")!;
  private refreshSaveGamesButton = document.querySelector<HTMLButtonElement>("#refreshSaveGames")!;
  private saveGameList = document.querySelector<HTMLElement>("#saveGameList")!;
  private saveGameStatus = document.querySelector<HTMLElement>("#saveGameStatus")!;
  private spyglassCard: HTMLDivElement;
  private taxonomySummary!: HTMLElement;
  private taxonomySpeciesList!: HTMLElement;
  private taxonomyHistoryList!: HTMLElement;
  private lastTaxonomySignature = "";
  private customBackgroundObjectUrl: string | null = null;
  private selectedUpgrade: UpgradeType | null = null;
  private upgradeButtons = new Map<UpgradeType, HTMLButtonElement>();
  private stats = {
    population: document.querySelector<HTMLElement>("#population")!,
    species: document.querySelector<HTMLElement>("#lineages")!,
    food: document.querySelector<HTMLElement>("#generation")!,
    births: document.querySelector<HTMLElement>("#births")!,
    deaths: document.querySelector<HTMLElement>("#deaths")!,
    dominant: document.querySelector<HTMLElement>("#dominant")!,
    cellDeaths: document.querySelector<HTMLElement>("#cellDeaths")!,
    cellEnergy: document.querySelector<HTMLElement>("#cellEnergy")!,
    movement: document.querySelector<HTMLElement>("#movementStat")!,
    movementForce: document.querySelector<HTMLElement>("#movementForce")!,
    movementInterval: document.querySelector<HTMLElement>("#movementInterval")!,
    mutationRates: document.querySelector<HTMLElement>("#mutationRates")!,
    buoyancy: document.querySelector<HTMLElement>("#buoyancyStat")!,
    sinkRate: document.querySelector<HTMLElement>("#sinkRateStat")!,
    floatyFood: document.querySelector<HTMLElement>("#floatyFoodStat")!,
    denseFood: document.querySelector<HTMLElement>("#denseFoodStat")!,
    carnivory: document.querySelector<HTMLElement>("#carnivoryStat")!,
    predation: document.querySelector<HTMLElement>("#predationStat")!,
    jumps: document.querySelector<HTMLElement>("#jumpStat")!,
    flagella: document.querySelector<HTMLElement>("#flagellaStat")!,
    eventName: document.querySelector<HTMLElement>("#eventName")!,
    ambientPopulation: document.querySelector<HTMLElement>("#ambientPopulation")!,
    ambientEvent: document.querySelector<HTMLElement>("#ambientEvent")!,
    genomeSummary: document.querySelector<HTMLElement>("#genomeSummary")!
  };
  private inputs = new Map<GenomeTrait, HTMLInputElement>();

  constructor(private simulation: Simulation, private abiogenesisControls: AbiogenesisControls) {
    this.speciesSelect = document.createElement("select");
    this.speciesCountInput = document.createElement("input");
    this.oceanSwellInput = document.createElement("input");
    this.oceanSwellOutput = document.createElement("output");
    this.bottomCurrentInput = document.createElement("input");
    this.bottomCurrentOutput = document.createElement("output");
    this.eddyStrengthInput = document.createElement("input");
    this.eddyStrengthOutput = document.createElement("output");
    this.foodFlowInput = document.createElement("input");
    this.foodFlowOutput = document.createElement("output");
    this.cellFlowInput = document.createElement("input");
    this.cellFlowOutput = document.createElement("output");
    this.ventOutputInput = document.createElement("input");
    this.ventOutputOutput = document.createElement("output");
    this.offscreenFoodInput = document.createElement("input");
    this.offscreenFoodOutput = document.createElement("output");
    this.denseFoodInput = document.createElement("input");
    this.denseFoodOutput = document.createElement("output");
    this.foodCloudsInput = document.createElement("input");
    this.foodCloudThresholdInput = document.createElement("input");
    this.foodCloudThresholdOutput = document.createElement("output");
    this.visibleFoodBudgetInput = document.createElement("input");
    this.visibleFoodBudgetOutput = document.createElement("output");
    this.chemicalHazeInput = document.createElement("input");
    this.chemicalHazeOpacityInput = document.createElement("input");
    this.chemicalHazeOpacityOutput = document.createElement("output");
    this.bottomSeepsInput = document.createElement("input");
    this.bottomSeepOutputInput = document.createElement("input");
    this.bottomSeepOutputOutput = document.createElement("output");
    this.environmentVariantSelect = document.createElement("select");
    this.backgroundImageInput = document.createElement("input");
    this.backgroundZoomInput = document.createElement("input");
    this.backgroundZoomOutput = document.createElement("output");
    this.innovationRateInput = document.createElement("input");
    this.innovationRateOutput = document.createElement("output");
    this.baseMutationInput = document.createElement("input");
    this.baseMutationOutput = document.createElement("output");
    this.simulationSpeedInput = document.createElement("input");
    this.simulationSpeedOutput = document.createElement("output");
    this.detailedRenderInput = document.createElement("input");
    this.detailedRenderOutput = document.createElement("output");
    this.simpleRenderInput = document.createElement("input");
    this.simpleRenderOutput = document.createElement("output");
    this.magnifierButton = document.createElement("button");
    this.spyglassButton = document.createElement("button");
    this.spyglassCard = this.createSpyglassCard();
    this.createSpeciesControls();
    const taxonomyPanel = this.createTaxonomyPanel();
    this.createEnvironmentControls();
    this.createUpgradeControls();
    this.createLegend();
    this.inspectCard = this.createInspectCard();
    this.buildGenomeControls();
    this.bindActions();
    this.panel.insertBefore(taxonomyPanel, this.panel.querySelector(".genome-panel"));
    this.syncSpeciesControls();
    this.syncGenomeControls();
    void this.refreshSavedSimulations();
  }

  consumeSelectedUpgrade(): UpgradeType | null {
    const selected = this.selectedUpgrade;
    this.setSelectedUpgrade(null);
    return selected;
  }

  update(stats: SimulationStats, inspection: OrganismInspection | null): void {
    const tankStats = this.abiogenesisControls.getAbiogenesisStats();
    this.stats.population.textContent = tankStats.protocells.toLocaleString();
    this.stats.species.textContent = tankStats.activeFoodParticles.toLocaleString();
    this.stats.food.textContent = tankStats.settledFoodParticles.toLocaleString();
    this.stats.births.textContent = Math.round(tankStats.depositedFood).toLocaleString();
    this.stats.deaths.textContent = tankStats.replications.toLocaleString();
    this.stats.dominant.textContent = Math.round(tankStats.totalFood).toLocaleString();
    this.stats.cellDeaths.textContent = tankStats.cellDeaths.toLocaleString();
    this.stats.cellEnergy.textContent = `${tankStats.averageCellEnergy.toFixed(1)} avg energy · ${tankStats.averageFoodEatenSinceDivision.toFixed(1)} food eq · ${tankStats.lowEnergyCells} starving`;
    this.stats.movement.textContent = `${tankStats.movementCells} (${Math.round(tankStats.movementPercent * 100)}%) · ${tankStats.rhythmicMovementCells} rhythm`;
    this.stats.movementForce.textContent = tankStats.averageMovementForce > 0 ? tankStats.averageMovementForce.toFixed(3) : "-";
    this.stats.movementInterval.textContent = tankStats.averageMovementInterval > 0 ? `${Math.round(tankStats.averageMovementInterval)} ticks` : "-";
    this.stats.mutationRates.textContent = `J ${(tankStats.evolutionaryJumpRate * 100).toFixed(1)}% / B ${Math.round(tankStats.baseMutationRate * 100)}%`;
    this.stats.buoyancy.textContent =
      tankStats.protocells > 0
        ? `${Math.round(tankStats.averageBuoyancy * 100)}% (${Math.round(tankStats.minBuoyancy * 100)}-${Math.round(tankStats.maxBuoyancy * 100)}%)`
        : "-";
    this.stats.sinkRate.textContent = tankStats.protocells > 0 ? tankStats.averageSinkRate.toFixed(3) : "-";
    this.stats.floatyFood.textContent = tankStats.floatyFoodParticles.toLocaleString();
    this.stats.denseFood.textContent = `${tankStats.denseFoodParticles.toLocaleString()} · ${tankStats.foodClouds} clouds (${Math.round(tankStats.foodCloudEnergy).toLocaleString()}E) · haze ${Math.round(tankStats.chemicalHazeEnergy).toLocaleString()}E`;
    this.stats.carnivory.textContent = `${tankStats.carnivorousCells} pred (${Math.round(tankStats.carnivorousPercent * 100)}%) · ${tankStats.parasiteCells} par (${Math.round(tankStats.parasitePercent * 100)}%) · R ${tankStats.parasiteResistantCells}`;
    this.stats.predation.textContent = tankStats.predationEvents.toLocaleString();
    this.stats.jumps.textContent = `${tankStats.evolutionaryJumpEvents} / +${tankStats.featureGainEvents} -${tankStats.featureLossEvents}`;
    this.stats.flagella.textContent = tankStats.averageFlagellaCount > 0 ? `${tankStats.averageFlagellaCount.toFixed(1)} · ${tankStats.averageMovementEnergyCost.toFixed(4)}E/t` : "-";
    this.stats.eventName.textContent =
      tankStats.volcanicEvent > 0.15 ? "volcanic event" : tankStats.oceanSwell > 0.68 ? "high swell" : tankStats.depositedFood > 500 ? "sedimenting" : tankStats.totalFood > 300 ? "accumulating" : "forming";
    this.updateTaxonomyPanel(tankStats);
    this.stats.ambientPopulation.textContent = `${tankStats.protocells} protocells`;
    this.stats.ambientEvent.textContent = `${Math.round(tankStats.totalFood)} food units`;
    this.oceanSwellInput.value = tankStats.oceanSwell.toFixed(2);
    this.oceanSwellOutput.textContent = `${Math.round(tankStats.oceanSwell * 100)}%`;
    this.bottomCurrentInput.value = tankStats.bottomCurrentStrength.toFixed(2);
    this.bottomCurrentOutput.textContent = `${tankStats.bottomCurrentStrength.toFixed(1)}x`;
    this.eddyStrengthInput.value = tankStats.eddyStrength.toFixed(2);
    this.eddyStrengthOutput.textContent = `${tankStats.eddyStrength.toFixed(1)}x`;
    this.foodFlowInput.value = tankStats.foodFlowCoupling.toFixed(2);
    this.foodFlowOutput.textContent = `${tankStats.foodFlowCoupling.toFixed(1)}x`;
    this.cellFlowInput.value = tankStats.cellFlowCoupling.toFixed(2);
    this.cellFlowOutput.textContent = `${tankStats.cellFlowCoupling.toFixed(2)}x`;
    this.ventOutputInput.value = tankStats.ventOutput.toFixed(2);
    this.ventOutputOutput.textContent = `${tankStats.ventOutput.toFixed(1)}x`;
    this.offscreenFoodInput.value = tankStats.offscreenFoodInflow.toFixed(2);
    this.offscreenFoodOutput.textContent = `${tankStats.offscreenFoodInflow.toFixed(1)}x`;
    this.denseFoodInput.value = tankStats.denseFoodFraction.toFixed(2);
    this.denseFoodOutput.textContent = `${Math.round(tankStats.denseFoodFraction * 100)}%`;
    this.foodCloudsInput.checked = tankStats.foodCloudsEnabled;
    this.foodCloudThresholdInput.value = String(tankStats.foodCloudActivationParticleCount);
    this.foodCloudThresholdOutput.textContent = tankStats.foodCloudActivationParticleCount.toLocaleString();
    this.visibleFoodBudgetInput.value = String(tankStats.visibleFoodParticleBudget);
    this.visibleFoodBudgetOutput.textContent = `${tankStats.visibleFoodParticles.toLocaleString()} / ${tankStats.visibleFoodParticleBudget.toLocaleString()}`;
    this.chemicalHazeInput.checked = tankStats.chemicalHazeEnabled;
    this.chemicalHazeOpacityInput.value = tankStats.chemicalHazeOpacity.toFixed(2);
    this.chemicalHazeOpacityOutput.textContent = `${Math.round(tankStats.chemicalHazeOpacity * 100)}%`;
    this.bottomSeepsInput.checked = tankStats.bottomSeepsEnabled;
    this.bottomSeepOutputInput.value = tankStats.bottomSeepOutput.toFixed(2);
    this.bottomSeepOutputOutput.textContent = `${tankStats.bottomSeepOutput.toFixed(1)}x`;
    this.environmentVariantSelect.value = tankStats.environmentVariant;
    this.backgroundZoomInput.value = tankStats.backgroundImageScale.toFixed(2);
    this.backgroundZoomOutput.textContent = `${Math.round(tankStats.backgroundImageScale * 100)}%`;
    this.innovationRateInput.value = tankStats.evolutionaryJumpRate.toFixed(3);
    this.innovationRateOutput.textContent = `${(tankStats.evolutionaryJumpRate * 100).toFixed(1)}%`;
    this.baseMutationInput.value = tankStats.baseMutationRate.toFixed(2);
    this.baseMutationOutput.textContent = `${Math.round(tankStats.baseMutationRate * 100)}%`;
    const speedIndex = this.closestSimulationSpeedIndex(tankStats.simulationSpeedMultiplier);
    this.simulationSpeedInput.value = String(speedIndex);
    this.simulationSpeedOutput.textContent = this.formatSimulationSpeed(tankStats.simulationSpeedMultiplier);
    this.detailedRenderInput.value = String(tankStats.detailedRenderLimit);
    this.detailedRenderOutput.textContent = tankStats.detailedRenderLimit.toLocaleString();
    this.simpleRenderInput.value = String(tankStats.simpleRenderLimit);
    this.simpleRenderOutput.textContent = tankStats.simpleRenderLimit.toLocaleString();
    this.pauseButton.textContent = this.abiogenesisControls.isPaused() ? "Play" : "Pause";
    this.stats.genomeSummary.textContent = this.simulation.selectedSpecies.tendency;
    this.updateInspectCard(inspection);
    this.syncSpyglassCard();
  }

  syncSpyglassCard(): void {
    this.updateSpyglassCard(this.abiogenesisControls.getSpyglassSnapshot());
  }

  syncSpyglassToggle(active: boolean): void {
    this.spyglassButton.classList.toggle("is-active", active);
    this.spyglassButton.setAttribute("aria-pressed", active ? "true" : "false");
    this.spyglassButton.textContent = active ? "Spyglass On" : "Spyglass Off";
    document.body.classList.toggle("spyglass-active", active);
  }

  private createTaxonomyPanel(): HTMLElement {
    const section = document.createElement("section");
    section.className = "taxonomy-panel";
    section.setAttribute("aria-label", "Species and history");

    const title = document.createElement("div");
    title.className = "section-title";
    title.innerHTML = `<h2>Species history</h2><span>taxonomy</span>`;

    this.taxonomySummary = document.createElement("div");
    this.taxonomySummary.className = "taxonomy-summary";

    this.taxonomySpeciesList = document.createElement("div");
    this.taxonomySpeciesList.className = "taxonomy-species-list";

    this.taxonomyHistoryList = document.createElement("div");
    this.taxonomyHistoryList.className = "taxonomy-history-list";

    section.append(title, this.taxonomySummary, this.taxonomySpeciesList, this.taxonomyHistoryList);
    return section;
  }

  private updateTaxonomyPanel(tankStats: ReturnType<AbiogenesisControls["getAbiogenesisStats"]>): void {
    if (document.body.classList.contains("is-collapsed") || document.body.classList.contains("wallpaper-mode")) return;

    const summary = `${tankStats.activeSpeciesCount} active / ${tankStats.extinctSpeciesCount} extinct - dominant: ${tankStats.dominantSpeciesName} - ${tankStats.habitatZoneCount} habitats`;
    const speciesRows = tankStats.speciesRecords.slice(0, 6).map((species) => {
      const status = species.extinct ? "extinct" : `${Math.round(species.currentFraction * 100)}%`;
      const features = species.features.length ? species.features.join(", ") : "grazing";
      return {
        name: species.name,
        detail: `${species.population} cells - ${status} - peak ${species.peakPopulation} - ${features}`
      };
    });
    const historyRows = tankStats.recentHistoryEvents.slice(-5).reverse();
    const signature = [summary, ...speciesRows.flatMap((row) => [row.name, row.detail]), ...historyRows].join("\u001f");
    if (signature === this.lastTaxonomySignature) return;
    this.lastTaxonomySignature = signature;

    this.taxonomySummary.textContent = summary;
    this.taxonomySpeciesList.replaceChildren();
    const speciesFragment = document.createDocumentFragment();
    for (const species of speciesRows) {
      const row = document.createElement("div");
      row.className = "taxonomy-row";
      const name = document.createElement("strong");
      name.textContent = species.name;
      const detail = document.createElement("span");
      detail.textContent = species.detail;
      row.append(name, detail);
      speciesFragment.append(row);
    }
    this.taxonomySpeciesList.append(speciesFragment);

    this.taxonomyHistoryList.replaceChildren();
    const historyFragment = document.createDocumentFragment();
    for (const event of historyRows) {
      const row = document.createElement("div");
      row.className = "history-row";
      row.textContent = event;
      historyFragment.append(row);
    }
    this.taxonomyHistoryList.append(historyFragment);
  }

  private createSpeciesControls(): void {
    const section = document.createElement("section");
    section.className = "species-panel";
    section.setAttribute("aria-label", "Aquarium species controls");

    const title = document.createElement("div");
    title.className = "section-title";
    title.innerHTML = `<h2>Species</h2><span>tank roster</span>`;

    this.speciesSelect.className = "species-select";
    this.speciesSelect.addEventListener("change", () => {
      this.simulation.setSelectedSpecies(Number(this.speciesSelect.value));
      this.syncGenomeControls();
    });

    const countLabel = document.createElement("label");
    countLabel.className = "species-count";
    const countText = document.createElement("span");
    countText.textContent = "Species in tank";
    this.speciesCountInput.type = "range";
    this.speciesCountInput.min = "1";
    this.speciesCountInput.max = "6";
    this.speciesCountInput.step = "1";
    const countValue = document.createElement("output");
    this.speciesCountInput.addEventListener("input", () => {
      this.simulation.setSpeciesCount(Number(this.speciesCountInput.value));
      countValue.textContent = String(this.simulation.speciesCount);
      this.syncSpeciesControls();
    });
    countLabel.append(countText, this.speciesCountInput, countValue);
    section.append(title, this.speciesSelect, countLabel);
    this.panel.insertBefore(section, this.panel.querySelector(".genome-panel"));
  }

  private createEnvironmentControls(): void {
    const section = document.createElement("section");
    section.className = "environment-panel";
    section.setAttribute("aria-label", "Abiogenesis tank flow controls");

    const title = document.createElement("div");
    title.className = "section-title";
    title.innerHTML = `<h2>Environment</h2><span>currents</span>`;

    const variantLabel = document.createElement("label");
    variantLabel.className = "swell-control";
    const variantText = document.createElement("span");
    variantText.textContent = "Environment variant";
    this.environmentVariantSelect.className = "species-select";
    this.environmentVariantSelect.setAttribute("aria-label", "Environment variant");
    for (const [value, label] of Object.entries(ENVIRONMENT_VARIANT_LABELS) as Array<[EnvironmentVariantId, string]>) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      this.environmentVariantSelect.append(option);
    }
    this.environmentVariantSelect.value = "classic";
    this.environmentVariantSelect.addEventListener("change", () => {
      this.abiogenesisControls.setEnvironmentVariant(this.environmentVariantSelect.value as EnvironmentVariantId);
    });
    variantLabel.append(variantText, this.environmentVariantSelect);

    const backgroundImageLabel = document.createElement("label");
    backgroundImageLabel.className = "swell-control";
    const backgroundImageText = document.createElement("span");
    backgroundImageText.textContent = "Background image";
    this.backgroundImageInput.type = "file";
    this.backgroundImageInput.accept = "image/png,image/jpeg,image/webp,image/avif";
    this.backgroundImageInput.setAttribute("aria-label", "Load image background");
    this.backgroundImageInput.addEventListener("change", () => {
      const file = this.backgroundImageInput.files?.[0];
      if (!file) return;
      this.applyCustomBackground(file);
      this.backgroundImageInput.value = "";
    });
    backgroundImageLabel.append(backgroundImageText, this.backgroundImageInput);

    const backgroundZoomLabel = this.createRangeControl(
      "Background zoom",
      this.backgroundZoomInput,
      this.backgroundZoomOutput,
      { min: 0.75, max: 1.45, step: 0.01, value: 1, output: "100%" },
      (value) => {
        this.abiogenesisControls.setBackgroundImageScale(value);
        this.backgroundZoomOutput.textContent = `${Math.round(value * 100)}%`;
      }
    );

    const swellLabel = document.createElement("label");
    swellLabel.className = "swell-control";
    const swellText = document.createElement("span");
    swellText.textContent = "Ocean swell";
    this.oceanSwellInput.type = "range";
    this.oceanSwellInput.min = "0";
    this.oceanSwellInput.max = "1";
    this.oceanSwellInput.step = "0.01";
    this.oceanSwellInput.value = "0.34";
    this.oceanSwellInput.setAttribute("aria-label", "Ocean swell");
    this.oceanSwellOutput.textContent = "34%";
    this.oceanSwellInput.addEventListener("input", () => {
      this.abiogenesisControls.setOceanSwell(Number(this.oceanSwellInput.value));
      this.oceanSwellOutput.textContent = `${Math.round(Number(this.oceanSwellInput.value) * 100)}%`;
    });

    swellLabel.append(swellText, this.oceanSwellInput, this.oceanSwellOutput);

    const bottomCurrentLabel = this.createRangeControl(
      "Bottom current",
      this.bottomCurrentInput,
      this.bottomCurrentOutput,
      { min: 0, max: 3, step: 0.05, value: 1, output: "1.0x" },
      (value) => {
        this.abiogenesisControls.setBottomCurrentStrength(value);
        this.bottomCurrentOutput.textContent = `${value.toFixed(1)}x`;
      }
    );

    const eddyLabel = this.createRangeControl(
      "Eddies",
      this.eddyStrengthInput,
      this.eddyStrengthOutput,
      { min: 0, max: 3, step: 0.05, value: 1, output: "1.0x" },
      (value) => {
        this.abiogenesisControls.setEddyStrength(value);
        this.eddyStrengthOutput.textContent = `${value.toFixed(1)}x`;
      }
    );

    const foodFlowLabel = this.createRangeControl(
      "Food flow",
      this.foodFlowInput,
      this.foodFlowOutput,
      { min: 0.1, max: 2, step: 0.05, value: 1, output: "1.0x" },
      (value) => {
        this.abiogenesisControls.setFoodFlowCoupling(value);
        this.foodFlowOutput.textContent = `${value.toFixed(1)}x`;
      }
    );

    const cellFlowLabel = this.createRangeControl(
      "Cell flow",
      this.cellFlowInput,
      this.cellFlowOutput,
      { min: 0.02, max: 1, step: 0.01, value: 0.28, output: "0.28x" },
      (value) => {
        this.abiogenesisControls.setCellFlowCoupling(value);
        this.cellFlowOutput.textContent = `${value.toFixed(2)}x`;
      }
    );

    const outputLabel = document.createElement("label");
    outputLabel.className = "swell-control";
    const outputText = document.createElement("span");
    outputText.textContent = "Vent output";
    this.ventOutputInput.type = "range";
    this.ventOutputInput.min = "0";
    this.ventOutputInput.max = "12";
    this.ventOutputInput.step = "0.05";
    this.ventOutputInput.value = "1";
    this.ventOutputInput.setAttribute("aria-label", "Vent output");
    this.ventOutputOutput.textContent = "1.0x";
    this.ventOutputInput.addEventListener("input", () => {
      this.abiogenesisControls.setVentOutput(Number(this.ventOutputInput.value));
      this.ventOutputOutput.textContent = `${Number(this.ventOutputInput.value).toFixed(1)}x`;
    });

    outputLabel.append(outputText, this.ventOutputInput, this.ventOutputOutput);

    const offscreenFoodLabel = this.createRangeControl(
      "Offscreen food",
      this.offscreenFoodInput,
      this.offscreenFoodOutput,
      { min: 0, max: 12, step: 0.05, value: 0, output: "0.0x" },
      (value) => {
        this.abiogenesisControls.setOffscreenFoodInflow(value);
        this.offscreenFoodOutput.textContent = `${value.toFixed(1)}x`;
      }
    );

    const denseFoodLabel = this.createRangeControl(
      "Dense food",
      this.denseFoodInput,
      this.denseFoodOutput,
      { min: 0, max: 0.75, step: 0.01, value: 0.25, output: "25%" },
      (value) => {
        this.abiogenesisControls.setDenseFoodFraction(value);
        this.denseFoodOutput.textContent = `${Math.round(value * 100)}%`;
      }
    );

    const foodCloudsLabel = document.createElement("label");
    foodCloudsLabel.className = "swell-control checkbox-control";
    const foodCloudsText = document.createElement("span");
    foodCloudsText.textContent = "Enable food clouds";
    this.foodCloudsInput.type = "checkbox";
    this.foodCloudsInput.checked = true;
    this.foodCloudsInput.setAttribute("aria-label", "Enable food clouds");
    this.foodCloudsInput.addEventListener("change", () => {
      this.abiogenesisControls.setFoodCloudsEnabled(this.foodCloudsInput.checked);
    });
    foodCloudsLabel.append(foodCloudsText, this.foodCloudsInput);

    const foodCloudThresholdLabel = this.createRangeControl(
      "Food cloud threshold",
      this.foodCloudThresholdInput,
      this.foodCloudThresholdOutput,
      { min: 0, max: 50_000, step: 250, value: 3000, output: "3,000" },
      (value) => {
        const next = Math.round(value);
        this.abiogenesisControls.setFoodCloudActivationParticleCount(next);
        this.foodCloudThresholdOutput.textContent = next.toLocaleString();
      }
    );

    const visibleFoodBudgetLabel = this.createRangeControl(
      "Visible food budget",
      this.visibleFoodBudgetInput,
      this.visibleFoodBudgetOutput,
      { min: 250, max: 50_000, step: 250, value: 5000, output: "5,000" },
      (value) => {
        const next = Math.round(value);
        this.abiogenesisControls.setVisibleFoodParticleBudget(next);
        this.visibleFoodBudgetOutput.textContent = next.toLocaleString();
      }
    );

    const chemicalHazeLabel = document.createElement("label");
    chemicalHazeLabel.className = "swell-control checkbox-control";
    const chemicalHazeText = document.createElement("span");
    chemicalHazeText.textContent = "Chemical haze";
    this.chemicalHazeInput.type = "checkbox";
    this.chemicalHazeInput.checked = true;
    this.chemicalHazeInput.setAttribute("aria-label", "Enable chemical haze");
    this.chemicalHazeInput.addEventListener("change", () => {
      this.abiogenesisControls.setChemicalHazeEnabled(this.chemicalHazeInput.checked);
    });
    chemicalHazeLabel.append(chemicalHazeText, this.chemicalHazeInput);

    const chemicalHazeOpacityLabel = this.createRangeControl(
      "Haze opacity",
      this.chemicalHazeOpacityInput,
      this.chemicalHazeOpacityOutput,
      { min: 0, max: 0.5, step: 0.01, value: 0.18, output: "18%" },
      (value) => {
        this.abiogenesisControls.setChemicalHazeOpacity(value);
        this.chemicalHazeOpacityOutput.textContent = `${Math.round(value * 100)}%`;
      }
    );

    const bottomSeepsLabel = document.createElement("label");
    bottomSeepsLabel.className = "swell-control checkbox-control";
    const bottomSeepsText = document.createElement("span");
    bottomSeepsText.textContent = "Bottom seeps";
    this.bottomSeepsInput.type = "checkbox";
    this.bottomSeepsInput.checked = true;
    this.bottomSeepsInput.setAttribute("aria-label", "Enable bottom seeps");
    this.bottomSeepsInput.addEventListener("change", () => {
      this.abiogenesisControls.setBottomSeepsEnabled(this.bottomSeepsInput.checked);
    });
    bottomSeepsLabel.append(bottomSeepsText, this.bottomSeepsInput);

    const bottomSeepOutputLabel = this.createRangeControl(
      "Seep output",
      this.bottomSeepOutputInput,
      this.bottomSeepOutputOutput,
      { min: 0, max: 4, step: 0.05, value: 1, output: "1.0x" },
      (value) => {
        this.abiogenesisControls.setBottomSeepOutput(value);
        this.bottomSeepOutputOutput.textContent = `${value.toFixed(1)}x`;
      }
    );

    const innovationLabel = document.createElement("label");
    innovationLabel.className = "swell-control innovation-control";
    const innovationText = document.createElement("span");
    innovationText.textContent = "Evolutionary jump";
    this.innovationRateInput.type = "range";
    this.innovationRateInput.min = "0";
    this.innovationRateInput.max = "0.25";
    this.innovationRateInput.step = "0.001";
    this.innovationRateInput.value = "0.008";
    this.innovationRateInput.setAttribute("aria-label", "Evolutionary jump rate");
    this.innovationRateOutput.textContent = "0.8%";
    this.innovationRateInput.addEventListener("input", () => {
      const value = Number(this.innovationRateInput.value);
      this.abiogenesisControls.setEvolutionaryJumpRate(value);
      this.innovationRateOutput.textContent = `${(value * 100).toFixed(1)}%`;
    });

    innovationLabel.append(innovationText, this.innovationRateInput, this.innovationRateOutput);

    const baseMutationLabel = this.createRangeControl(
      "Base mutation",
      this.baseMutationInput,
      this.baseMutationOutput,
      { min: 0, max: 1, step: 0.01, value: 0.18, output: "18%" },
      (value) => {
        this.abiogenesisControls.setBaseMutationRate(value);
        this.baseMutationOutput.textContent = `${Math.round(value * 100)}%`;
      }
    );

    const simulationSpeedLabel = this.createRangeControl(
      "Simulation speed",
      this.simulationSpeedInput,
      this.simulationSpeedOutput,
      { min: 0, max: SIMULATION_SPEED_STEPS.length - 1, step: 1, value: 2, output: "1x" },
      (value) => {
        const index = this.clampSpeedIndex(Math.round(value));
        const speed = SIMULATION_SPEED_STEPS[index];
        this.abiogenesisControls.setSimulationSpeed(speed);
        this.simulationSpeedInput.value = String(index);
        this.simulationSpeedOutput.textContent = this.formatSimulationSpeed(speed);
      }
    );

    const detailedRenderLabel = this.createRangeControl(
      "Detailed render",
      this.detailedRenderInput,
      this.detailedRenderOutput,
      { min: 100, max: 20_000, step: 100, value: 1200, output: "1,200" },
      (value) => {
        const next = Math.round(value);
        this.abiogenesisControls.setDetailedProtocellRenderLimit(next);
        this.detailedRenderOutput.textContent = next.toLocaleString();
        if (Number(this.simpleRenderInput.value) < next) {
          this.simpleRenderInput.value = String(next);
          this.simpleRenderOutput.textContent = next.toLocaleString();
        }
      }
    );

    const simpleRenderLabel = this.createRangeControl(
      "Dense render",
      this.simpleRenderInput,
      this.simpleRenderOutput,
      { min: 500, max: 150_000, step: 500, value: 4000, output: "4,000" },
      (value) => {
        const detailedLimit = Number(this.detailedRenderInput.value);
        const next = Math.max(detailedLimit, Math.round(value));
        this.abiogenesisControls.setSimpleProtocellRenderLimit(next);
        this.simpleRenderInput.value = String(next);
        this.simpleRenderOutput.textContent = next.toLocaleString();
      }
    );

    this.magnifierButton.type = "button";
    this.magnifierButton.className = "lens-toggle";
    this.magnifierButton.setAttribute("aria-pressed", "false");
    this.magnifierButton.textContent = "Magnifier Off";
    this.magnifierButton.addEventListener("click", () => {
      const active = this.abiogenesisControls.toggleMagnifier();
      this.magnifierButton.classList.toggle("is-active", active);
      this.magnifierButton.setAttribute("aria-pressed", active ? "true" : "false");
      this.magnifierButton.textContent = active ? "Magnifier On" : "Magnifier Off";
      document.body.classList.toggle("magnifier-active", active);
    });

    this.spyglassButton.type = "button";
    this.spyglassButton.className = "lens-toggle spyglass-toggle";
    this.spyglassButton.setAttribute("aria-pressed", "false");
    this.spyglassButton.textContent = "Spyglass Off";
    this.spyglassButton.addEventListener("click", () => {
      const active = this.abiogenesisControls.toggleSpyglass();
      this.syncSpyglassToggle(active);
      this.syncSpyglassCard();
    });

    section.append(
      title,
      variantLabel,
      backgroundImageLabel,
      backgroundZoomLabel,
      swellLabel,
      bottomCurrentLabel,
      eddyLabel,
      foodFlowLabel,
      cellFlowLabel,
      outputLabel,
      offscreenFoodLabel,
      denseFoodLabel,
      foodCloudsLabel,
      foodCloudThresholdLabel,
      visibleFoodBudgetLabel,
      chemicalHazeLabel,
      chemicalHazeOpacityLabel,
      bottomSeepsLabel,
      bottomSeepOutputLabel,
      innovationLabel,
      baseMutationLabel,
      simulationSpeedLabel,
      detailedRenderLabel,
      simpleRenderLabel,
      this.magnifierButton,
      this.spyglassButton
    );
    this.panel.insertBefore(section, this.panel.querySelector(".genome-panel"));
  }

  private closestSimulationSpeedIndex(value: number): number {
    let bestIndex = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const [index, speed] of SIMULATION_SPEED_STEPS.entries()) {
      const distance = Math.abs(speed - value);
      if (distance >= bestDistance) continue;
      bestDistance = distance;
      bestIndex = index;
    }
    return bestIndex;
  }

  private clampSpeedIndex(index: number): number {
    return Math.max(0, Math.min(SIMULATION_SPEED_STEPS.length - 1, index));
  }

  private formatSimulationSpeed(value: number): string {
    return value < 1 ? `${value.toFixed(2).replace(/0$/, "")}x` : `${Math.round(value)}x`;
  }

  private createRangeControl(
    labelText: string,
    input: HTMLInputElement,
    output: HTMLOutputElement,
    config: { min: number; max: number; step: number; value: number; output: string },
    onInput: (value: number) => void
  ): HTMLLabelElement {
    const label = document.createElement("label");
    label.className = "swell-control";
    const text = document.createElement("span");
    text.textContent = labelText;
    input.type = "range";
    input.min = String(config.min);
    input.max = String(config.max);
    input.step = String(config.step);
    input.value = String(config.value);
    input.setAttribute("aria-label", labelText);
    output.textContent = config.output;
    input.addEventListener("input", () => onInput(Number(input.value)));
    label.append(text, input, output);
    return label;
  }

  private createUpgradeControls(): void {
    const section = document.createElement("section");
    section.className = "upgrade-panel";
    section.setAttribute("aria-label", "Directed evolution upgrades");

    const title = document.createElement("div");
    title.className = "section-title";
    title.innerHTML = `<h2>Upgrades</h2><span>directed evolution</span>`;

    const upgradeGrid = document.createElement("div");
    upgradeGrid.className = "upgrade-grid";
    const upgrades: Array<{ type: UpgradeType; label: string; description: string }> = [
      { type: "movement", label: "Movement", description: "flagellum twitch upgrade" },
      { type: "rhythmicBeating", label: "Rhythm", description: "sequence flagella pulses" },
      { type: "carnivorous", label: "Predator", description: "add or level predator" },
      { type: "parasitism", label: "Parasite", description: "siphon host energy" },
      { type: "cellWall", label: "Shell", description: "add or level cell wall" },
      { type: "lyticBreach", label: "Jaw", description: "add or level breach enzymes" }
    ];

    for (const upgrade of upgrades) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "upgrade-chip";
      button.draggable = true;
      button.dataset.upgrade = upgrade.type;
      button.setAttribute("aria-pressed", "false");
      button.innerHTML = `
        <i class="upgrade-glyph" aria-hidden="true"></i>
        <span>
          <strong>${upgrade.label}</strong>
          <small>${upgrade.description}</small>
        </span>
      `;
      button.addEventListener("click", () => {
        this.setSelectedUpgrade(this.selectedUpgrade === upgrade.type ? null : upgrade.type);
      });
      button.addEventListener("dragstart", (event) => {
        if (event.dataTransfer) {
          event.dataTransfer.setData("application/x-abiogenesis-upgrade", upgrade.type);
          event.dataTransfer.setData("text/plain", upgrade.type);
          event.dataTransfer.effectAllowed = "copy";
        }
        this.setSelectedUpgrade(upgrade.type);
      });
      button.addEventListener("dragend", () => this.setSelectedUpgrade(null));
      this.upgradeButtons.set(upgrade.type, button);
      upgradeGrid.append(button);
    }

    const quickActions = document.createElement("div");
    quickActions.className = "upgrade-actions";
    const predatorButton = this.createUpgradeActionButton("Seed Predator", () => this.abiogenesisControls.seedCarnivoryTrait());
    const rhythmButton = this.createUpgradeActionButton("Seed Rhythm", () => this.abiogenesisControls.seedRhythmicMovementTrait());
    const shellButton = this.createUpgradeActionButton("Seed Shell", () => this.abiogenesisControls.seedCellWallTrait());
    const jawButton = this.createUpgradeActionButton("Seed Jaw", () => this.abiogenesisControls.seedLyticBreachTrait());
    const parasiteButton = this.createUpgradeActionButton("Seed Parasite", () => this.abiogenesisControls.seedParasitismTrait());
    quickActions.append(predatorButton, rhythmButton, parasiteButton, shellButton, jawButton);

    const hint = document.createElement("p");
    hint.className = "upgrade-hint";
    hint.textContent = "Drag an upgrade into the tank, select one and click the water, or seed a trait directly.";

    section.append(title, upgradeGrid, quickActions, hint);
    this.panel.insertBefore(section, this.panel.querySelector(".genome-panel"));
  }

  private createUpgradeActionButton(label: string, onClick: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "upgrade-action";
    button.textContent = label;
    button.addEventListener("click", onClick);
    return button;
  }

  private createLegend(): void {
    const section = document.createElement("section");
    section.className = "legend-panel";
    section.setAttribute("aria-label", "Aquarium legend");
    section.innerHTML = `
      <div class="section-title">
        <h2>Legend</h2>
        <span>aquarium</span>
      </div>
      <div class="legend-grid">
        <span><i class="swatch food"></i>green pixels = chemical food</span>
        <span><i class="glyph blob"></i>membrane blob = protocell</span>
        <span><i class="glyph energy"></i>larger cell = has eaten</span>
        <span><i class="glyph pulse"></i>3 meals = split</span>
        <span><i class="glyph upgrade"></i>upgrade chips = directed traits</span>
        <span><i class="glyph predator"></i>crimson = carnivory</span>
        <span>cyan rim = shell</span>
        <span>violet marks = jaw</span>
        <span><i class="swatch substrate"></i>bottom = settled material</span>
      </div>
    `;
    this.panel.insertBefore(section, this.panel.querySelector(".genome-panel"));
  }

  private buildGenomeControls(): void {
    this.genomeControls.innerHTML = "";
    for (const trait of TRAITS) {
      const label = document.createElement("label");
      const name = document.createElement("span");
      const value = document.createElement("output");
      const input = document.createElement("input");
      name.textContent = TRAIT_LABELS[trait];
      value.textContent = "0.50";
      input.type = "range";
      input.min = "0";
      input.max = "1";
      input.step = "0.01";
      input.value = String(this.simulation.selectedGenome[trait]);
      input.addEventListener("input", () => {
        this.simulation.updateSelectedTrait(trait, Number(input.value));
        value.textContent = Number(input.value).toFixed(2);
      });
      label.append(name, input, value);
      this.genomeControls.append(label);
      this.inputs.set(trait, input);
    }
  }

  private bindActions(): void {
    document.querySelector<HTMLButtonElement>("#releaseOne")!.addEventListener("click", () => this.abiogenesisControls.seedProtocells(1));
    document.querySelector<HTMLButtonElement>("#releaseHundred")!.addEventListener("click", () => this.abiogenesisControls.seedProtocells(5));
    document.querySelector<HTMLButtonElement>("#feedTank")!.addEventListener("click", () => this.abiogenesisControls.pulseVents());
    document.querySelector<HTMLButtonElement>("#seedCarnivory")!.addEventListener("click", () => this.abiogenesisControls.seedCarnivoryTrait());
    document.querySelector<HTMLButtonElement>("#volcanicEvent")!.addEventListener("click", () => this.abiogenesisControls.triggerVolcanicEvent());
    document.querySelector<HTMLButtonElement>("#saveSimulation")!.addEventListener("click", () => this.abiogenesisControls.saveSimulation());
    document.querySelector<HTMLButtonElement>("#loadSimulation")!.addEventListener("click", () => this.abiogenesisControls.loadSimulation());
    this.createSaveGameButton.addEventListener("click", () => void this.saveNamedSimulationFromPanel());
    this.refreshSaveGamesButton.addEventListener("click", () => void this.refreshSavedSimulations());
    this.saveGameNameInput.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      void this.saveNamedSimulationFromPanel();
    });
    this.saveGameList.addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-save-id]");
      if (!button) return;
      void this.loadSavedSimulationFromPanel(button.dataset.saveId ?? "");
    });
    document.querySelector<HTMLButtonElement>("#resetSimulation")!.addEventListener("click", () => this.abiogenesisControls.resetSimulation());
    document.querySelector<HTMLButtonElement>("#clearWorld")!.addEventListener("click", () => this.abiogenesisControls.clearProtocells());
    document.querySelector<HTMLButtonElement>("#resetWorld")!.addEventListener("click", () => this.abiogenesisControls.clearChemicalParticles());
    document.querySelector<HTMLButtonElement>("#mutatePopulation")!.addEventListener("click", (event) => {
      const visible = this.abiogenesisControls.toggleChemicalParticles();
      (event.currentTarget as HTMLButtonElement).textContent = visible ? "Hide Chemical Particles" : "Show Chemical Particles";
    });
    document.querySelector<HTMLButtonElement>("#randomizeGenome")!.addEventListener("click", (event) => {
      const active = this.abiogenesisControls.toggleFlowDebug();
      (event.currentTarget as HTMLButtonElement).textContent = active ? "Hide Flow Debug" : "Show Flow Debug";
    });
    this.pauseButton.addEventListener("click", () => {
      this.abiogenesisControls.togglePause();
      this.update(this.simulation.stats, null);
    });

    document.querySelector<HTMLButtonElement>("#collapsePanel")!.addEventListener("click", () => this.setCollapsed(true));
    this.showPanel.addEventListener("click", () => this.setCollapsed(false));
    document.querySelector<HTMLButtonElement>("#toggleUi")!.addEventListener("click", () => this.toggleUi());
    document.querySelector<HTMLButtonElement>("#wallpaperMode")!.addEventListener("click", () => this.abiogenesisControls.enterWallpaperMode());
    this.cornerToggle.addEventListener("click", () => this.setWallpaperMode(false));

    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        this.setWallpaperMode(false);
        this.setSelectedUpgrade(null);
        this.abiogenesisControls.unpinSpyglass();
        this.syncSpyglassCard();
      }
      if (event.key === " " && !this.shouldIgnoreGlobalShortcut(event)) {
        event.preventDefault();
        this.abiogenesisControls.togglePause();
      }
    });
    window.addEventListener("pagehide", (event) => {
      if (!event.persisted) this.releaseCustomBackgroundObjectUrl();
    });
  }

  private shouldIgnoreGlobalShortcut(event: KeyboardEvent): boolean {
    if (event.defaultPrevented || event.isComposing || event.repeat) return true;

    return event.composedPath().some((target) => {
      if (!(target instanceof Element)) return false;
      if (target instanceof HTMLElement && target.isContentEditable) return true;
      return target.matches(
        'input, textarea, select, option, button, a[href], summary, [contenteditable]:not([contenteditable="false"]), [role="button"], [role="textbox"], [role="combobox"], [role="listbox"], [role="menuitem"], [role="option"], [role="slider"], [role="spinbutton"], [role="switch"], [role="tab"]'
      );
    });
  }

  private applyCustomBackground(file: File): void {
    const nextUrl = URL.createObjectURL(file);
    const previousUrl = this.customBackgroundObjectUrl;
    try {
      this.abiogenesisControls.setBackgroundImagePath(nextUrl);
      this.abiogenesisControls.setEnvironmentVariant("imageBackground");
      this.environmentVariantSelect.value = "imageBackground";
      this.customBackgroundObjectUrl = nextUrl;
    } catch (error) {
      URL.revokeObjectURL(nextUrl);
      console.warn("Could not apply the selected background image.", error);
      return;
    }

    if (previousUrl && previousUrl !== nextUrl) URL.revokeObjectURL(previousUrl);
  }

  private releaseCustomBackgroundObjectUrl(): void {
    if (!this.customBackgroundObjectUrl) return;
    URL.revokeObjectURL(this.customBackgroundObjectUrl);
    this.customBackgroundObjectUrl = null;
  }

  private async saveNamedSimulationFromPanel(): Promise<void> {
    const name = this.saveGameNameInput.value.trim();
    this.setSaveGameStatus("saving");
    this.createSaveGameButton.disabled = true;
    try {
      const result = await this.abiogenesisControls.saveNamedSimulation(name || undefined);
      this.setSaveGameStatus(result.ok ? "saved" : "error");
      if (result.ok) {
        this.saveGameNameInput.value = "";
        await this.refreshSavedSimulations(result.save?.id);
        return;
      }
      this.renderSaveGameMessage(result.message);
    } finally {
      this.createSaveGameButton.disabled = false;
    }
  }

  private async loadSavedSimulationFromPanel(id: string): Promise<void> {
    if (!id) return;
    this.setSaveGameStatus("opening");
    const result = await this.abiogenesisControls.loadSavedSimulation(id);
    this.setSaveGameStatus(result.ok ? "opened" : "error");
    if (!result.ok) {
      this.renderSaveGameMessage(result.message);
      return;
    }
    await this.refreshSavedSimulations(id);
  }

  private async refreshSavedSimulations(selectedId?: string): Promise<void> {
    this.setSaveGameStatus("loading");
    const result = await this.abiogenesisControls.listSavedSimulations();
    if (!result.ok) {
      this.setSaveGameStatus("offline");
      this.renderSaveGameMessage(result.message ?? "Save list unavailable.");
      return;
    }

    this.setSaveGameStatus(`${result.saves.length} saves`);
    this.renderSaveGameList(result.saves, selectedId);
  }

  private renderSaveGameList(saves: SavedSimulationSummary[], selectedId?: string): void {
    this.saveGameList.textContent = "";
    if (saves.length === 0) {
      this.renderSaveGameMessage("No saved games yet.");
      return;
    }

    for (const save of saves) {
      const row = document.createElement("div");
      row.className = "save-game-row";
      row.classList.toggle("is-selected", save.id === selectedId);

      const meta = document.createElement("div");
      const title = document.createElement("strong");
      const detail = document.createElement("span");
      title.textContent = save.name || "Abiogenesis save";
      detail.textContent = this.formatSaveGameDetail(save);
      meta.append(title, detail);

      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Open";
      button.dataset.saveId = save.id;

      row.append(meta, button);
      this.saveGameList.append(row);
    }
  }

  private renderSaveGameMessage(message: string): void {
    this.saveGameList.textContent = "";
    const row = document.createElement("div");
    row.className = "save-game-empty";
    row.textContent = message;
    this.saveGameList.append(row);
  }

  private formatSaveGameDetail(save: SavedSimulationSummary): string {
    const savedAt = this.formatSaveGameDate(save.savedAt ?? save.modifiedAt);
    const cells = save.summary?.cells;
    const lineages = save.summary?.lineages;
    const size = save.bytes ? `${Math.max(1, Math.round(save.bytes / 1024)).toLocaleString()} KB` : "";
    const details = [
      savedAt,
      Number.isFinite(cells) ? `${cells} cells` : "",
      Number.isFinite(lineages) ? `${lineages} species` : "",
      size
    ].filter(Boolean);
    return details.join(" - ");
  }

  private formatSaveGameDate(value?: string): string {
    if (!value) return "unsaved";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit"
    });
  }

  private setSaveGameStatus(value: string): void {
    this.saveGameStatus.textContent = value;
  }

  private createSpyglassCard(): HTMLDivElement {
    const card = document.createElement("div");
    card.className = "spyglass-card is-hidden";
    card.setAttribute("aria-live", "polite");
    card.addEventListener("click", (event) => {
      const target = event.target as HTMLElement;
      if (!target.closest("[data-spyglass-close]")) return;
      this.abiogenesisControls.unpinSpyglass();
      this.syncSpyglassCard();
    });
    document.body.append(card);
    return card;
  }

  private updateSpyglassCard(state: SpyglassSnapshotState): void {
    const snapshot = state.snapshot;
    if (!snapshot) {
      this.spyglassCard.className = "spyglass-card is-hidden";
      return;
    }

    const pinned = state.mode === "pinned";
    this.spyglassCard.className = `spyglass-card${pinned ? " is-pinned" : ""}${snapshot.status !== "live" ? " is-lost" : ""}`;
    if (!pinned) {
      const left = Math.max(10, Math.min(window.innerWidth - 316, state.x + 18));
      const top = Math.max(10, Math.min(window.innerHeight - 360, state.y + 18));
      this.spyglassCard.style.left = `${left}px`;
      this.spyglassCard.style.top = `${top}px`;
      this.spyglassCard.style.right = "auto";
      this.spyglassCard.style.bottom = "auto";
    } else {
      this.spyglassCard.style.left = "auto";
      this.spyglassCard.style.top = "auto";
      this.spyglassCard.style.right = "16px";
      this.spyglassCard.style.bottom = "16px";
    }

    const movement = snapshot.movement;
    const morphology = snapshot.morphology;
    const local = snapshot.local;
    const features = snapshot.features.join(", ");
    const title = pinned ? "Pinned Protocell" : "Spyglass";
    const armsRaceRows = [
      snapshot.carnivorous
        ? `<span>Predator <b>level ${snapshot.carnivorous.level} (${snapshot.carnivorous.maintenanceCost.toFixed(4)}E/t, x${snapshot.carnivorous.divisionMultiplier.toFixed(2)} division, ${Math.round(snapshot.carnivorous.costMultiplier * 100)}% cost)</b></span>`
        : "",
      snapshot.cellWall
        ? `<span>Cell Wall <b>level ${snapshot.cellWall.level} (+${snapshot.cellWall.divisionCost.toFixed(0)} division, ${snapshot.cellWall.maintenanceCost.toFixed(4)}E/t, ${Math.round(snapshot.cellWall.costMultiplier * 100)}% cost)</b></span>`
        : "",
      snapshot.lyticBreach
        ? `<span>Lytic Breach <b>level ${snapshot.lyticBreach.level} (+${snapshot.lyticBreach.divisionCost.toFixed(0)} division, ${snapshot.lyticBreach.maintenanceCost.toFixed(4)}E/t, ${Math.round(snapshot.lyticBreach.costMultiplier * 100)}% cost)</b></span>`
        : "",
      snapshot.parasitism
        ? `<span>Parasitism <b>level ${snapshot.parasitism.level} / resist ${snapshot.parasitism.resistance} (+${snapshot.parasitism.divisionCost.toFixed(0)} division, ${snapshot.parasitism.maintenanceCost.toFixed(4)}E/t, siphon ${snapshot.parasitism.siphonRate.toFixed(3)}E/t)</b></span>`
        : ""
    ].join("");

    this.spyglassCard.innerHTML = `
      <div class="spyglass-header">
        <div>
          <strong>${title}</strong>
          <span>${snapshot.status === "live" ? `cell ${snapshot.id}` : `cell ${snapshot.id} lost`}</span>
        </div>
        ${pinned ? `<button type="button" aria-label="Close pinned protocell" data-spyglass-close>x</button>` : ""}
      </div>
      <div class="spyglass-grid">
        <span>Lineage <b>${snapshot.lineageId}</b></span>
        <span>Species <b>${snapshot.speciesName}</b></span>
        <span>Species ID <b>${snapshot.speciesId}</b></span>
        <span>Parent species <b>${snapshot.parentSpeciesName ?? snapshot.parentSpeciesId ?? "-"}</b></span>
        <span>Species pop <b>${snapshot.speciesPopulation}</b></span>
        <span>Dominant <b>${snapshot.speciesIsDominant ? "yes" : "no"}</b></span>
        <span>Lineage color <b>RGB ${Math.round(snapshot.colorGenome.r)}, ${Math.round(snapshot.colorGenome.g)}, ${Math.round(snapshot.colorGenome.b)}</b></span>
        <span>Generation <b>${snapshot.generation}</b></span>
        <span>Size <b>${snapshot.size.toFixed(2)}</b></span>
        <span>Energy <b>${snapshot.energy.toFixed(1)} / ${snapshot.maxEnergy.toFixed(0)}</b></span>
        <span>Energy progress <b>${Math.round((snapshot.energy / Math.max(1, snapshot.maxEnergy)) * 100)}%</b></span>
        <span>Metabolism <b>${snapshot.metabolismCost.toFixed(4)}</b></span>
        <span>Speed <b>${snapshot.speed.toFixed(3)}</b></span>
        <span>Buoyancy <b>${Math.round(snapshot.buoyancy * 100)}%</b></span>
        <span>Sink <b>${snapshot.sinkRate.toFixed(3)}</b></span>
        <span>Predator <b>${snapshot.carnivorous ? `level ${snapshot.carnivorous.level}` : "no"}</b></span>
      </div>
      <div class="spyglass-row"><span>Features</span><b>${features}</b></div>
      ${armsRaceRows ? `<div class="spyglass-grid">${armsRaceRows}</div>` : ""}
      ${
        movement
          ? `<div class="spyglass-grid">
              <span>Move dir <b>${this.formatDegrees(movement.direction)}</b></span>
              <span>Force <b>${movement.force.toFixed(3)}</b></span>
              <span>Interval <b>${Math.round(movement.interval)}</b></span>
              <span>Cooldown <b>${Math.max(0, Math.round(movement.cooldown))}</b></span>
              <span>Flagella <b>${movement.flagella}</b></span>
              <span>Rhythm <b>${movement.rhythmicBeating ? "yes" : "no"}</b></span>
              <span>Pulse <b>${movement.pulseMode}</b></span>
              <span>Drift <b>${movement.headingDrift.toFixed(3)} rad</b></span>
              <span>Jitter <b>${movement.pulseJitter.toFixed(2)} rad</b></span>
              <span>Tumble <b>${Math.round(movement.tumbleChance * 100)}%</b></span>
              <span>Tumble angle <b>${movement.tumbleStrength.toFixed(2)} rad</b></span>
              <span>Offset <b>${this.formatDegrees(movement.headingOffset)}</b></span>
              <span>Pattern <b>${movement.rhythmicBeating ? `${movement.patternIndex + 1}/${movement.patternLength} ${this.formatPulsePattern(movement.pulsePattern)}` : "-"}</b></span>
            </div>`
          : ""
      }
      ${
        morphology
          ? `<div class="spyglass-grid">
              <span>Rough <b>${morphology.roughness.toFixed(2)}</b></span>
              <span>Spikes <b>${morphology.spikiness.toFixed(2)}</b></span>
              <span>Asym <b>${morphology.asymmetry.toFixed(2)}</b></span>
              <span>Compact <b>${morphology.compactness.toFixed(2)}</b></span>
              <span>Elong <b>${morphology.elongation.toFixed(2)}</b></span>
              <span>Surface <b>${morphology.surfaceArea.toFixed(2)}</b></span>
              <span>Drag <b>${morphology.drag.toFixed(2)}</b></span>
              <span>Feed <b>${morphology.feedingEfficiency.toFixed(2)}x</b></span>
              <span>Division <b>${morphology.divisionCostMultiplier.toFixed(2)}x</b></span>
              <span>Maintain <b>${morphology.maintenanceMultiplier.toFixed(2)}x</b></span>
              <span>Swim <b>${morphology.swimmingEfficiency.toFixed(2)}x</b></span>
              <span>Turn <b>${morphology.turningEfficiency.toFixed(2)}x</b></span>
              <span>Contact <b>${morphology.contactFactor.toFixed(2)}x</b></span>
              <span>Shape sink <b>${morphology.sinkRate.toFixed(3)}</b></span>
              <span>Flow <b>${morphology.flowCoupling.toFixed(3)}</b></span>
            </div>`
          : ""
      }
      ${
        local
          ? `<div class="spyglass-grid">
              <span>Local flow <b>${local.flowMagnitude.toFixed(3)}</b></span>
              <span>Habitat <b>${this.formatHabitatKind(local.habitatKind)}</b></span>
              <span>Nearby food <b>${local.nearbyFood}</b></span>
              <span>Deposit <b>${local.depositAmount.toFixed(1)}</b></span>
              <span>Haze <b>${local.hazeEnergy.toFixed(2)}</b></span>
            </div>`
          : ""
      }
    `;
  }

  private formatDegrees(radians: number): string {
    const degrees = Math.round(((radians * 180) / Math.PI + 360) % 360);
    return `${degrees} deg`;
  }

  private formatPulsePattern(pattern: number[]): string {
    if (!pattern.length) return "";
    const labels = pattern.slice(0, 20).map((index) => String.fromCharCode(65 + Math.max(0, Math.min(25, Math.floor(index)))));
    return `[${labels.join(",")}]`;
  }

  private formatHabitatKind(kind?: string): string {
    if (!kind) return "-";
    return kind.replace(/([A-Z])/g, " $1").toLowerCase();
  }

  private createInspectCard(): HTMLDivElement {
    const card = document.createElement("div");
    card.className = "inspect-card";
    card.setAttribute("aria-live", "polite");
    card.innerHTML = `<strong>Protocell layer</strong><span>Seed membrane bubbles, then watch them absorb green food flecks and split after 3 meals.</span>`;
    this.panel.insertBefore(card, this.panel.querySelector(".actions"));
    return card;
  }

  private updateInspectCard(inspection: OrganismInspection | null): void {
    if (!inspection) {
      this.inspectCard.innerHTML = `<strong>Protocell layer</strong><span>Seed membrane bubbles, then watch them absorb green food flecks and split after 3 meals.</span>`;
      return;
    }

    const { organism, species, tile, nearestFoodDistance, strongestTraits } = inspection;
    this.inspectCard.innerHTML = `
      <div class="inspect-header">
        <strong style="--lineage-color: ${species.color}">${species.name}</strong>
        <span>gen ${organism.generation}</span>
      </div>
      <div class="inspect-grid">
        <span>Energy <b>${organism.energy.toFixed(2)}</b></span>
        <span>Age <b>${organism.age}</b></span>
        <span>Food <b>${nearestFoodDistance === null ? "none" : nearestFoodDistance.toFixed(1)}</b></span>
        <span>Light <b>${tile.light.toFixed(2)}</b></span>
        <span>Depth <b>${Math.round(organism.y)}</b></span>
        <span>Species <b>${species.bodyPlan}</b></span>
      </div>
      <p>${strongestTraits.map(({ trait, value }) => `${TRAIT_LABELS[trait]} ${value.toFixed(2)}`).join(" | ")}</p>
    `;
  }

  private setSelectedUpgrade(type: UpgradeType | null): void {
    this.selectedUpgrade = type;
    for (const [upgradeType, button] of this.upgradeButtons) {
      const active = type === upgradeType;
      button.classList.toggle("is-selected", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    }
  }

  private syncSpeciesControls(): void {
    this.speciesSelect.innerHTML = "";
    for (const species of this.simulation.availableSpecies) {
      const option = document.createElement("option");
      option.value = String(species.id);
      option.textContent = `${species.name} - ${species.bodyPlan}`;
      this.speciesSelect.append(option);
    }
    this.speciesSelect.value = String(this.simulation.selectedSpeciesId);
    this.speciesCountInput.value = String(this.simulation.speciesCount);
    const output = this.speciesCountInput.parentElement?.querySelector("output");
    if (output) output.textContent = String(this.simulation.speciesCount);
  }

  private syncGenomeControls(): void {
    for (const [trait, input] of this.inputs) {
      input.value = String(this.simulation.selectedGenome[trait]);
      const output = input.parentElement?.querySelector("output");
      if (output) output.textContent = this.simulation.selectedGenome[trait].toFixed(2);
    }
  }

  private setCollapsed(collapsed: boolean): void {
    document.body.classList.toggle("is-collapsed", collapsed);
    document.body.classList.remove("wallpaper-mode");
  }

  private toggleUi(): void {
    if (document.body.classList.contains("wallpaper-mode")) {
      this.setWallpaperMode(false);
    } else {
      this.setCollapsed(!document.body.classList.contains("is-collapsed"));
    }
  }

  private setWallpaperMode(active: boolean): void {
    document.body.classList.toggle("wallpaper-mode", active);
    document.body.classList.remove("is-collapsed");
  }
}
