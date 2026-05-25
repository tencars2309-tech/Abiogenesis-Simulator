import {
  GRID_HEIGHT,
  GRID_WIDTH,
  type DeathMarker,
  type FoodParticle,
  type Genome,
  type GenomeTrait,
  type Organism,
  type OrganismInspection,
  type SaveState,
  type SimulationStats,
  type Species,
  type Tile,
  type WorldEvent
} from "./types";
import { chance, clamp, makeGenome, rand, randomGenome, shiftColor } from "./utils";

const TRAITS: GenomeTrait[] = [
  "photosynthesis",
  "nutrientUptake",
  "movementSpeed",
  "chemotaxis",
  "toxinResistance",
  "heatTolerance",
  "coldTolerance",
  "reproductionSpeed",
  "reproductionThreshold",
  "mutationRate",
  "dormancy",
  "cooperation"
];

const MAX_ORGANISMS = 900;
const MAX_FOOD = 260;
const MAX_LIFESPAN = 2800;
const SAVE_VERSION = "abiogenesis-background-v1";

const SPECIES: Species[] = [
  {
    id: 1,
    name: "Moon Blobs",
    bodyPlan: "blob",
    color: "#64d7ff",
    swimStyle: "drift",
    tendency: "gentle grazers",
    genomeBias: { movementSpeed: 0.26, nutrientUptake: 0.72, reproductionThreshold: 0.5 }
  },
  {
    id: 2,
    name: "Glass Darts",
    bodyPlan: "dart",
    color: "#ffcf65",
    swimStyle: "burst",
    tendency: "fast food chasers",
    genomeBias: { movementSpeed: 0.82, chemotaxis: 0.78, reproductionSpeed: 0.36 }
  },
  {
    id: 3,
    name: "Ribbon Worms",
    bodyPlan: "worm",
    color: "#71ef9f",
    swimStyle: "wriggle",
    tendency: "bottom explorers",
    genomeBias: { movementSpeed: 0.5, dormancy: 0.22, nutrientUptake: 0.66 }
  },
  {
    id: 4,
    name: "Amber Discs",
    bodyPlan: "disc",
    color: "#ff9d7a",
    swimStyle: "float",
    tendency: "slow filter feeders",
    genomeBias: { photosynthesis: 0.72, movementSpeed: 0.2, cooperation: 0.48 }
  },
  {
    id: 5,
    name: "Star Nibblers",
    bodyPlan: "spiky",
    color: "#d998ff",
    swimStyle: "twitch",
    tendency: "hardy scavengers",
    genomeBias: { toxinResistance: 0.62, coldTolerance: 0.6, mutationRate: 0.24 }
  },
  {
    id: 6,
    name: "Shrimp Crescents",
    bodyPlan: "crescent",
    color: "#ff7fb6",
    swimStyle: "twitch",
    tendency: "jumpy hunters",
    genomeBias: { movementSpeed: 0.68, chemotaxis: 0.7, reproductionSpeed: 0.56 }
  }
];

export class Simulation {
  world: Tile[] = [];
  organisms: Organism[] = [];
  foodParticles: FoodParticle[] = [];
  deathMarkers: DeathMarker[] = [];
  selectedGenome: Genome = makeGenome();
  selectedSpeciesId = 1;
  speciesCount = 3;
  stats: SimulationStats = {
    population: 0,
    livingLineages: 0,
    livingSpecies: 0,
    highestGeneration: 0,
    births: 0,
    deaths: 0,
    dominantLineage: "none",
    dominantSpecies: "none",
    foodLevel: 0,
    currentEvent: "calm"
  };

  event: WorldEvent = this.makeCalmEvent();
  paused = false;
  private nextId = 1;
  private nextLineageId = 1;
  private nextFoodId = 1;
  private tickCount = 0;

  constructor() {
    this.resetWorld();
    this.load();
  }

  get availableSpecies(): Species[] {
    return SPECIES.slice(0, this.speciesCount);
  }

  get selectedSpecies(): Species {
    return this.speciesById(this.selectedSpeciesId);
  }

  resetWorld(): void {
    this.world = Array.from({ length: GRID_WIDTH * GRID_HEIGHT }, (_, index) => this.createTile(index));
    this.organisms = [];
    this.foodParticles = [];
    this.deathMarkers = [];
    this.event = this.makeCalmEvent();
    this.tickCount = 0;
    this.stats.births = 0;
    this.stats.deaths = 0;
    this.nextId = 1;
    this.nextLineageId = 1;
    this.nextFoodId = 1;
    this.updateStats();
  }

  clearWorld(): void {
    this.organisms = [];
    this.foodParticles = [];
    this.deathMarkers = [];
    this.stats.deaths = 0;
    this.stats.births = 0;
    this.updateStats();
  }

  setSelectedSpecies(id: number): void {
    this.selectedSpeciesId = this.speciesById(id).id;
  }

  setSpeciesCount(count: number): void {
    this.speciesCount = Math.max(1, Math.min(SPECIES.length, Math.round(count)));
    if (!this.availableSpecies.some((species) => species.id === this.selectedSpeciesId)) {
      this.selectedSpeciesId = this.availableSpecies[0].id;
    }
    this.updateStats();
  }

  release(count: number): void {
    const species = this.selectedSpecies;
    const genome = makeGenome({ ...this.selectedGenome, ...species.genomeBias });
    const lineageId = this.nextLineageId++;
    const centerX = rand(GRID_WIDTH * 0.34, GRID_WIDTH * 0.66);
    const centerY = rand(GRID_HEIGHT * 0.25, GRID_HEIGHT * 0.62);

    for (let i = 0; i < count && this.organisms.length < MAX_ORGANISMS; i += 1) {
      this.organisms.push(this.makeOrganism(species, genome, lineageId, centerX + rand(-6, 6), centerY + rand(-5, 5), 1));
      this.stats.births += 1;
    }
    this.updateStats();
  }

  feed(count = 55, x = rand(GRID_WIDTH * 0.18, GRID_WIDTH * 0.82)): void {
    for (let i = 0; i < count && this.foodParticles.length < MAX_FOOD; i += 1) {
      this.foodParticles.push({
        id: this.nextFoodId++,
        x: clamp(x + rand(-10, 10), 0, GRID_WIDTH - 1),
        y: rand(-6, 4),
        energy: rand(0.18, 0.38),
        age: 0,
        drift: rand(-0.035, 0.035),
        size: rand(0.45, 1.25)
      });
    }
    this.updateStats();
  }

  randomizeSelectedGenome(): void {
    this.selectedGenome = randomGenome();
  }

  updateSelectedTrait(trait: GenomeTrait, value: number): void {
    this.selectedGenome[trait] = clamp(value);
  }

  mutateExistingPopulation(): void {
    for (const organism of this.organisms) {
      const result = this.mutateGenome(organism.genome, organism.genome.mutationRate + 0.14);
      organism.genome = result.genome;
      organism.color = result.significant ? shiftColor(organism.color, rand(-0.38, 0.38)) : organism.color;
    }
  }

  findNearestOrganism(x: number, y: number, radius = 4.8): Organism | undefined {
    let nearest: Organism | undefined;
    let nearestDistance = radius * radius;
    for (const organism of this.organisms) {
      const distance = (organism.x - x) ** 2 + (organism.y - y) ** 2;
      if (distance <= nearestDistance) {
        nearest = organism;
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  inspectOrganism(id: number | null): OrganismInspection | null {
    if (id === null) return null;
    const organism = this.organisms.find((candidate) => candidate.id === id);
    if (!organism) return null;
    const nearestFoodDistance = this.nearestFood(organism)?.distance ?? null;
    return {
      organism,
      species: this.speciesById(organism.speciesId),
      tile: this.tileAt(Math.round(organism.x), Math.round(organism.y)),
      nearestFoodDistance,
      strongestTraits: [...TRAITS]
        .sort((a, b) => organism.genome[b] - organism.genome[a])
        .slice(0, 3)
        .map((trait) => ({ trait, value: organism.genome[trait] }))
    };
  }

  tick(steps = 1): void {
    if (this.paused) return;
    for (let i = 0; i < steps; i += 1) {
      this.tickCount += 1;
      this.updateWater();
      this.updateFood();
      this.updateOrganisms();
      this.updateDeathMarkers();
      this.updateStats();
    }
  }

  save(): void {
    const payload: SaveState & { version: string } = {
      version: SAVE_VERSION,
      world: this.world,
      organisms: this.organisms,
      foodParticles: this.foodParticles,
      selectedGenome: this.selectedGenome,
      selectedSpeciesId: this.selectedSpeciesId,
      speciesCount: this.speciesCount,
      stats: { births: this.stats.births, deaths: this.stats.deaths },
      nextId: this.nextId,
      nextLineageId: this.nextLineageId,
      event: this.event
    };
    localStorage.setItem(SAVE_VERSION, JSON.stringify(payload));
  }

  private load(): void {
    const saved = localStorage.getItem(SAVE_VERSION);
    if (!saved) return;

    try {
      const parsed = JSON.parse(saved) as SaveState & { version?: string };
      if (parsed.version !== SAVE_VERSION || parsed.world.length !== GRID_WIDTH * GRID_HEIGHT) return;
      this.world = parsed.world;
      this.organisms = parsed.organisms.slice(0, MAX_ORGANISMS);
      this.foodParticles = (parsed.foodParticles ?? []).slice(0, MAX_FOOD);
      this.selectedGenome = parsed.selectedGenome;
      this.selectedSpeciesId = parsed.selectedSpeciesId ?? 1;
      this.speciesCount = parsed.speciesCount ?? 3;
      this.stats.births = parsed.stats.births;
      this.stats.deaths = parsed.stats.deaths;
      this.nextId = parsed.nextId;
      this.nextLineageId = parsed.nextLineageId;
      this.event = parsed.event ?? this.makeCalmEvent();
      this.updateStats();
    } catch {
      localStorage.removeItem(SAVE_VERSION);
    }
  }

  private makeOrganism(species: Species, genome: Genome, lineageId: number, x: number, y: number, generation: number): Organism {
    return {
      id: this.nextId++,
      x: clamp(x, 2, GRID_WIDTH - 3),
      y: clamp(y, 5, GRID_HEIGHT - 8),
      energy: rand(0.86, 1.26),
      age: 0,
      generation,
      lineageId,
      speciesId: species.id,
      color: species.color,
      genome: { ...genome },
      dormancy: 0,
      heading: rand(0, Math.PI * 2),
      swimPhase: rand(0, Math.PI * 2)
    };
  }

  private createTile(index: number): Tile {
    const x = index % GRID_WIDTH;
    const y = Math.floor(index / GRID_WIDTH);
    const nx = x / GRID_WIDTH;
    const ny = y / GRID_HEIGHT;
    const bottom = ny > 0.78;
    return {
      nutrient: clamp(0.16 + (bottom ? 0.12 : 0) + Math.sin(nx * 8.4 + ny * 5.1) * 0.04),
      toxin: clamp(bottom ? 0.04 : 0.015),
      temperature: clamp(0.48 + ny * 0.1),
      light: clamp(0.92 - ny * 0.55),
      biome: bottom ? "ocean" : "normal"
    };
  }

  private updateWater(): void {
    for (let i = 0; i < this.world.length; i += 1) {
      const y = Math.floor(i / GRID_WIDTH);
      const ny = y / GRID_HEIGHT;
      const tile = this.world[i];
      tile.nutrient = clamp(tile.nutrient * 0.999 + (ny > 0.78 ? 0.00045 : 0.00008));
      tile.light = clamp(0.88 - ny * 0.52 + Math.sin(this.tickCount * 0.004 + i * 0.007) * 0.025);
      tile.temperature = clamp(tile.temperature + (0.47 + ny * 0.09 - tile.temperature) * 0.002);
      tile.toxin = clamp(tile.toxin * 0.9995);
    }
  }

  private updateFood(): void {
    for (const food of this.foodParticles) {
      food.age += 1;
      food.y += 0.045 + food.size * 0.016;
      food.x += food.drift + Math.sin(food.age * 0.05 + food.id) * 0.018;
      if (food.y >= 0 && food.y < GRID_HEIGHT) {
        const tile = this.tileAt(Math.round(food.x), Math.round(food.y));
        tile.nutrient = clamp(tile.nutrient + 0.0008 * food.energy);
      }
      food.energy *= food.y > GRID_HEIGHT - 8 ? 0.996 : 0.9985;
    }

    this.foodParticles = this.foodParticles.filter((food) => food.energy > 0.035 && food.y < GRID_HEIGHT + 4);
  }

  private updateOrganisms(): void {
    const newborns: Organism[] = [];

    for (const organism of this.organisms) {
      const tile = this.tileAt(Math.round(organism.x), Math.round(organism.y));
      organism.age += 1;
      organism.swimPhase += 0.08 + organism.genome.movementSpeed * 0.09;

      const hungry = organism.energy < 1.55;
      const foodTarget = hungry ? this.nearestFood(organism) : undefined;
      if (foodTarget && foodTarget.distance < 2.4) {
        organism.energy += foodTarget.food.energy * (0.72 + organism.genome.nutrientUptake * 0.7);
        foodTarget.food.energy = 0;
        tile.nutrient = clamp(tile.nutrient + 0.012);
      }

      const uptake = Math.min(tile.nutrient, organism.genome.nutrientUptake * 0.01);
      organism.energy += uptake + tile.light * organism.genome.photosynthesis * 0.0025;
      tile.nutrient = clamp(tile.nutrient - uptake * 0.48);

      const traitCost = (organism.genome.movementSpeed + organism.genome.chemotaxis + organism.genome.reproductionSpeed) * 0.0016;
      organism.energy -= 0.0038 + traitCost;
      organism.dormancy = organism.dormancy * 0.94 + (organism.energy < 0.28 ? organism.genome.dormancy * 0.08 : 0);

      this.moveOrganism(organism, foodTarget);

      const threshold = 1.22 + organism.genome.reproductionThreshold * 1.25;
      const reproductionChance = 0.008 + organism.genome.reproductionSpeed * 0.024;
      if (organism.energy > threshold && chance(reproductionChance) && this.organisms.length + newborns.length < MAX_ORGANISMS) {
        newborns.push(this.reproduce(organism));
      }
    }

    const survivors: Organism[] = [];
    for (const organism of this.organisms) {
      const diedFromEnergy = organism.energy <= 0;
      const diedFromAge = organism.age >= MAX_LIFESPAN + organism.genome.dormancy * 800;
      if (diedFromEnergy || diedFromAge) {
        this.deathMarkers.push({ x: organism.x, y: organism.y, color: organism.color, age: 0, cause: diedFromEnergy ? "energy" : "age" });
      } else {
        survivors.push(organism);
      }
    }
    this.stats.deaths += this.organisms.length - survivors.length;
    this.organisms = survivors.concat(newborns);
  }

  private moveOrganism(organism: Organism, foodTarget?: { food: FoodParticle; distance: number }): void {
    const species = this.speciesById(organism.speciesId);
    const hungerPull = foodTarget ? clamp((18 - foodTarget.distance) / 18) * organism.genome.chemotaxis : 0;
    const speed = (0.08 + organism.genome.movementSpeed * 0.24) * (1 - organism.dormancy * 0.55);
    const wander = Math.sin(this.tickCount * 0.018 + organism.swimPhase) * 0.12;

    if (foodTarget && hungerPull > 0) {
      const angleToFood = Math.atan2(foodTarget.food.y - organism.y, foodTarget.food.x - organism.x);
      organism.heading = this.lerpAngle(organism.heading, angleToFood, 0.04 + hungerPull * 0.08);
    } else {
      organism.heading += rand(-0.12, 0.12) + wander * 0.25;
    }

    let styleSpeed = speed;
    let verticalBias = Math.sin(this.tickCount * 0.012 + organism.id) * 0.03;
    if (species.swimStyle === "burst") styleSpeed *= chance(0.12) ? 2.8 : 0.52;
    if (species.swimStyle === "wriggle") organism.heading += Math.sin(organism.swimPhase * 1.8) * 0.12;
    if (species.swimStyle === "float") styleSpeed *= 0.62;
    if (species.swimStyle === "twitch") styleSpeed *= chance(0.2) ? 2.2 : 0.48;
    if (species.bodyPlan === "worm") verticalBias += 0.025;

    organism.x += Math.cos(organism.heading) * styleSpeed;
    organism.y += Math.sin(organism.heading) * styleSpeed + verticalBias;

    if (organism.x < 1 || organism.x > GRID_WIDTH - 2) {
      organism.heading = Math.PI - organism.heading;
      organism.x = clamp(organism.x, 1, GRID_WIDTH - 2);
    }
    if (organism.y < 4 || organism.y > GRID_HEIGHT - 7) {
      organism.heading = -organism.heading;
      organism.y = clamp(organism.y, 4, GRID_HEIGHT - 7);
    }

    organism.energy -= styleSpeed * 0.0045;
  }

  private reproduce(parent: Organism): Organism {
    parent.energy *= 0.55;
    const species = this.speciesById(parent.speciesId);
    const mutation = this.mutateGenome(parent.genome, parent.genome.mutationRate);
    const child = this.makeOrganism(species, mutation.genome, parent.lineageId, parent.x + rand(-2, 2), parent.y + rand(-2, 2), parent.generation + 1);
    child.energy = parent.energy * 0.82;
    child.color = mutation.significant ? shiftColor(parent.color, rand(-0.28, 0.28)) : parent.color;
    this.stats.births += 1;
    return child;
  }

  private nearestFood(organism: Organism): { food: FoodParticle; distance: number } | undefined {
    let best: { food: FoodParticle; distance: number } | undefined;
    for (const food of this.foodParticles) {
      const distance = Math.hypot(food.x - organism.x, food.y - organism.y);
      if (distance > 22) continue;
      if (!best || distance < best.distance) best = { food, distance };
    }
    return best;
  }

  private updateDeathMarkers(): void {
    for (const marker of this.deathMarkers) marker.age += 1;
    this.deathMarkers = this.deathMarkers.filter((marker) => marker.age < 160);
  }

  private mutateGenome(genome: Genome, mutationRate: number): { genome: Genome; significant: boolean } {
    const next = { ...genome };
    let totalMutation = 0;
    for (const trait of TRAITS) {
      if (!chance(0.16 + mutationRate * 0.55)) continue;
      const amount = rand(-0.12, 0.12) * mutationRate;
      next[trait] = clamp(next[trait] + amount);
      totalMutation += Math.abs(amount);
    }
    return { genome: next, significant: totalMutation > 0.12 };
  }

  private updateStats(): void {
    const speciesCounts = new Map<number, number>();
    const lineageCounts = new Map<number, number>();
    let highestGeneration = 0;

    for (const organism of this.organisms) {
      highestGeneration = Math.max(highestGeneration, organism.generation);
      speciesCounts.set(organism.speciesId, (speciesCounts.get(organism.speciesId) ?? 0) + 1);
      lineageCounts.set(organism.lineageId, (lineageCounts.get(organism.lineageId) ?? 0) + 1);
    }

    let dominantSpecies = "none";
    let dominantSpeciesCount = 0;
    for (const [speciesId, count] of speciesCounts) {
      if (count > dominantSpeciesCount) {
        dominantSpeciesCount = count;
        dominantSpecies = `${this.speciesById(speciesId).name} (${count})`;
      }
    }

    let dominantLineage = "none";
    let dominantLineageCount = 0;
    for (const [lineage, count] of lineageCounts) {
      if (count > dominantLineageCount) {
        dominantLineageCount = count;
        dominantLineage = `L${lineage} (${count})`;
      }
    }

    this.stats.population = this.organisms.length;
    this.stats.livingLineages = lineageCounts.size;
    this.stats.livingSpecies = speciesCounts.size;
    this.stats.highestGeneration = highestGeneration;
    this.stats.dominantLineage = dominantLineage;
    this.stats.dominantSpecies = dominantSpecies;
    this.stats.foodLevel = this.foodParticles.reduce((sum, food) => sum + food.energy, 0);
    this.stats.currentEvent = this.event.type;
  }

  private speciesById(id: number): Species {
    return SPECIES.find((species) => species.id === id) ?? SPECIES[0];
  }

  private tileAt(x: number, y: number): Tile {
    return this.world[this.index(x, y)];
  }

  private index(x: number, y: number): number {
    const wrappedX = Math.max(0, Math.min(GRID_WIDTH - 1, x));
    const wrappedY = Math.max(0, Math.min(GRID_HEIGHT - 1, y));
    return wrappedY * GRID_WIDTH + wrappedX;
  }

  private lerpAngle(from: number, to: number, amount: number): number {
    const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from));
    return from + delta * amount;
  }

  private makeCalmEvent(): WorldEvent {
    return { type: "calm", ticksRemaining: 0, x: GRID_WIDTH / 2, y: GRID_HEIGHT / 2, radius: 0, intensity: 0 };
  }
}

export { TRAITS, MAX_ORGANISMS };
