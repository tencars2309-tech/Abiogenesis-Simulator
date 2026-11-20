// Evolution v4 taxonomy (docs/EVOLUTION_V4_PLAN.md, 3a + 3b): ranks, a following prototype,
// convergence and two-part names. On by default in terrain worlds (setting `taxonomyRanks`).
//
//   family   a way of life: how a lineage feeds (grazer, chemotroph, light-eater, absorber,
//            hunter, parasite, mixed feeder, switcher)
//   genus    a clade founded by an innovation (a new way of feeding or moving, a holdfast, a
//            burrow, a wall, ...); its descendants stay in it until another innovation
//   species  trait divergence inside a genus, measured against the species' living members
//
// Names are deterministic (no random draws): the genus from the family's root and the founding
// innovation ("Helio" + "monas"), the species epithet from its traits ("spinosa"), agreeing
// in gender with the genus. The old common names ("Amber Sun-eaters") are kept beside them.

import type { AbiogenesisSettings, AbiogenesisState, GenusRecord, Protocell, SpeciesRecord, TraitVector } from "./state";

export type FamilyKey = "graze" | "chemo" | "photo" | "osmo" | "hunt" | "siphon" | "mixed" | "switcher";

export const FAMILIES: Record<FamilyKey, { root: string; label: string; way: string }> = {
  graze: { root: "Detrito", label: "Grazers", way: "Grazing" },
  chemo: { root: "Chemo", label: "Chemotrophs", way: "Chemosynthesis" },
  photo: { root: "Helio", label: "Light-eaters", way: "Light-eating" },
  osmo: { root: "Sapro", label: "Absorbers", way: "Carbon absorbing" },
  hunt: { root: "Phago", label: "Hunters", way: "Hunting" },
  siphon: { root: "Siphono", label: "Parasites", way: "Parasitism" },
  mixed: { root: "Mixo", label: "Mixed feeders", way: "Mixed feeding" },
  switcher: { root: "Proteo", label: "Switchers", way: "Switching feeder" }
};

/** Pathway strength at which a way of feeding counts (the same line as "established"). */
const STRONG = 0.25;

/** Whether ranks, the following prototype and two-part names are on (default: terrain worlds). */
export function ranksOn(settings: AbiogenesisSettings): boolean {
  const value = settings.taxonomyRanks;
  if (typeof value === "number" && Number.isFinite(value)) return value > 0;
  return settings.environmentVariant !== "classic";
}

export function familyOf(cell: Protocell): FamilyKey {
  if (cell.features.carnivorous) return "hunt";
  if ((cell.parasiteLevel ?? 0) > 0) return "siphon";
  const p = cell.pathways ?? [1, 0, 0, 0, 0];
  let strong = 0;
  let only: FamilyKey = "graze";
  if (p[0] >= STRONG) {
    strong += 1;
    only = "graze";
  }
  if (p[1] >= STRONG) {
    strong += 1;
    only = "chemo";
  }
  if (p[2] >= STRONG) {
    strong += 1;
    only = "photo";
  }
  if (p[4] >= STRONG) {
    strong += 1;
    only = "osmo";
  }
  if (strong >= 2) return (cell.switching ?? 0) > 0 ? "switcher" : "mixed";
  return only;
}

type Gender = 0 | 1 | 2; // masculine, feminine, neuter

/** Genus endings by founding innovation (with their grammatical gender). */
const ENDINGS: Record<string, [string, Gender]> = {
  founder: ["bium", 2],
  movement: ["monas", 1],
  rhythmicBeating: ["cyclus", 0],
  holdfast: ["pus", 0],
  burrower: ["oryctes", 0],
  cellWall: ["cystis", 1],
  carnivorous: ["stoma", 2],
  parasitism: ["philus", 0],
  controller: ["noema", 2],
  chemolith: ["coccus", 0],
  photo: ["coccus", 0],
  osmotroph: ["coccus", 0],
  way: ["bacter", 0]
};

/** Prefixes that set apart a genus whose name is already taken (as in real taxonomy). */
const PREFIXES = ["", "Neo", "Para", "Pseudo", "Eu", "Allo", "Meta", "Proto", "Archaeo", "Hetero"];

/** Species epithets [masculine, feminine, neuter], in order of preference, with the trait that earns each. */
const EPITHETS: Array<{ forms: [string, string, string]; when: (t: TraitVector) => boolean }> = [
  { forms: ["ferox", "ferox", "ferox"], when: (t) => (t.carnivoryLevel ?? 0) >= 0.4 },
  { forms: ["obrutus", "obruta", "obrutum"], when: (t) => (t.burrower ?? 0) > 0.5 },
  { forms: ["fixus", "fixa", "fixum"], when: (t) => (t.holdfast ?? 0) > 0.5 },
  { forms: ["rhythmicus", "rhythmica", "rhythmicum"], when: (t) => (t.hasRhythmicBeating ?? 0) > 0.5 },
  { forms: ["velox", "velox", "velox"], when: (t) => (t.movementForce ?? 0) > 0.6 },
  { forms: ["vagus", "vaga", "vagum"], when: (t) => t.hasMovement > 0.5 },
  { forms: ["pelagicus", "pelagica", "pelagicum"], when: (t) => t.buoyancy > 0.8 },
  { forms: ["profundus", "profunda", "profundum"], when: (t) => t.buoyancy < 0.45 || t.sinkRate > 0.75 },
  { forms: ["spinosus", "spinosa", "spinosum"], when: (t) => (t.spikiness ?? 0) > 0.35 },
  { forms: ["elongatus", "elongata", "elongatum"], when: (t) => t.elongation > 0.35 },
  { forms: ["magnus", "magna", "magnum"], when: (t) => t.size > 0.62 },
  { forms: ["minutus", "minuta", "minutum"], when: (t) => t.size < 0.38 },
  { forms: ["asper", "aspera", "asperum"], when: (t) => t.roughness > 0.4 },
  { forms: ["rotundus", "rotunda", "rotundum"], when: (t) => t.compactness > 0.85 }
];

/** Plain epithets for a big genus once the trait and colour ones are taken (picked by species id). */
const PLAIN_EPITHETS: Array<[string, string, string]> = (
  "vulgaris vulgaris vulgare|communis communis commune|simplex simplex simplex|gracilis gracilis gracile|tenuis tenuis tenue|" +
  "brevis brevis breve|longus longa longum|latus lata latum|obscurus obscura obscurum|lucidus lucida lucidum|nitidus nitida nitidum|" +
  "fuscus fusca fuscum|niger nigra nigrum|albus alba album|flavus flava flavum|viridis viridis viride|tardus tarda tardum|" +
  "parvus parva parvum|crassus crassa crassum|levis levis leve|mollis mollis molle|tener tenera tenerum|fragilis fragilis fragile|" +
  "robustus robusta robustum|antiquus antiqua antiquum|novus nova novum|rarus rara rarum|frequens frequens frequens|" +
  "solitarius solitaria solitarium|socialis socialis sociale|errans errans errans|dubius dubia dubium|ambiguus ambigua ambiguum|" +
  "insignis insignis insigne|modestus modesta modestum|placidus placida placidum|vividus vivida vividum|primus prima primum"
)
  .split("|")
  .map((forms) => forms.split(" ") as [string, string, string]);

const ROMAN = ["II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

/** Latin colour words for the common names' colours (Pale, Amber, Crimson, Blue, Violet, Teal, Silver, Gold). */
const COLOUR_EPITHETS: Array<[string, string, string]> = [
  ["pallidus", "pallida", "pallidum"],
  ["succineus", "succinea", "succineum"],
  ["coccineus", "coccinea", "coccineum"],
  ["caeruleus", "caerulea", "caeruleum"],
  ["violaceus", "violacea", "violaceum"],
  ["thalassinus", "thalassina", "thalassinum"],
  ["argenteus", "argentea", "argenteum"],
  ["aureus", "aurea", "aureum"]
];

/** A lineage founded by an innovation becomes its own genus once it has this many cells. */
export const GENUS_MIN_POPULATION = 20;

function genderOf(genusName: string): Gender {
  const base = genusName.replace(/\s\d+$/, "");
  for (const [ending, gender] of Object.values(ENDINGS)) if (base.endsWith(ending)) return gender;
  return 2;
}

function joinRoot(root: string, ending: string): string {
  // "Sapro" + "oryctes" -> "Saproryctes" (drop the root's last vowel before a vowel).
  return /[aeiou]$/.test(root) && /^[aeiou]/.test(ending) ? root.slice(0, -1) + ending : root + ending;
}

function genusName(state: AbiogenesisState, family: FamilyKey, innovation: string): string {
  const [ending] = ENDINGS[innovation] ?? ENDINGS.way;
  const base = joinRoot(FAMILIES[family].root, ending);
  const taken = new Set<string>();
  for (const genus of Object.values(state.genera ?? {})) taken.add(genus.name);
  for (const prefix of PREFIXES) {
    const name = prefix ? prefix + base.toLowerCase() : base;
    if (!taken.has(name)) return name;
  }
  for (let n = 2; ; n += 1) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}

/**
 * Latin name in `genus`: the first fitting trait epithet not yet used in the genus, else the
 * Latin for the species' colour (so it echoes the common name), else a plain one, else numbered.
 */
function speciesEpithet(state: AbiogenesisState, genus: GenusRecord, species: SpeciesRecord): string {
  const gender = genderOf(genus.name);
  const used = new Set<string>();
  // Names of living species only: in a long-lived genus thousands of species come and go, and keeping
  // every extinct name reserved ran out of epithets ("Paradetritomonas vaga 2558").
  for (const other of Object.values(state.species)) if (other !== species && !other.extinct && other.genusId === genus.id && other.latinName) used.add(other.latinName);
  const index = Number(species.id.replace("species_", "")) || 0;
  const candidates: Array<[string, string, string]> = EPITHETS.filter((epithet) => epithet.when(species.prototypeTraits)).map((epithet) => epithet.forms);
  candidates.push(COLOUR_EPITHETS[index % COLOUR_EPITHETS.length]);
  for (let k = 0; k < PLAIN_EPITHETS.length; k += 1) candidates.push(PLAIN_EPITHETS[(index * 7 + k) % PLAIN_EPITHETS.length]);
  for (const forms of candidates) {
    const name = `${genus.name} ${forms[gender]}`;
    if (!used.has(name)) return name;
  }
  for (const numeral of ROMAN) {
    for (const forms of candidates) {
      const name = `${genus.name} ${forms[gender]} ${numeral}`;
      if (!used.has(name)) return name;
    }
  }
  return `${genus.name} ${candidates[0][gender]} ${used.size + 1}`;
}

/** "Heliomonas spinosa (Amber Sun-eaters)" when ranked, else the common name. */
export function speciesLabel(species: Pick<SpeciesRecord, "name" | "latinName">): string {
  return species.latinName ? `${species.latinName} (${species.name})` : species.name;
}

function ancestorsHaveFamily(state: AbiogenesisState, genus: GenusRecord, family: FamilyKey): boolean {
  let id = genus.parentGenusId;
  const genera = state.genera ?? {};
  for (let guard = 0; id && guard < 10_000; guard += 1) {
    const ancestor = genera[id];
    if (!ancestor) return false;
    if (ancestor.family === family) return true;
    id = ancestor.parentGenusId;
  }
  return false;
}

function newGenusRecord(state: AbiogenesisState, family: FamilyKey, founder: SpeciesRecord, parent: GenusRecord | undefined, innovation: string): GenusRecord {
  state.genera ??= {};
  state.counters.nextGenusIndex ??= 1;
  const id = `genus_${state.counters.nextGenusIndex++}`;
  const genus: GenusRecord = {
    id,
    name: genusName(state, family, innovation),
    family,
    founderSpeciesId: founder.id,
    ...(parent ? { parentGenusId: parent.id } : {}),
    innovation,
    createdAtTimeYears: state.elapsedTicks
  };
  state.genera[id] = genus;
  return genus;
}

/**
 * Give a new species its way of life, genus and Latin name. A species founded by an innovation
 * (`innovation` not null) starts in its parent's genus and is marked; it becomes a genus of its
 * own only if its lineage takes hold (promoteGenera), so a feature that flickers on and off
 * does not found genus after genus.
 */
export function rankNewSpecies(state: AbiogenesisState, species: SpeciesRecord, parent: SpeciesRecord | undefined, cell: Protocell | undefined, innovation: string | null): void {
  const family = cell ? familyOf(cell) : (parent?.family as FamilyKey | undefined) ?? "graze";
  species.family = family;
  let genus = parent?.genusId ? state.genera?.[parent.genusId] : undefined;
  if (!genus) genus = newGenusRecord(state, family, species, undefined, "founder");
  else if (innovation !== null) species.pendingInnovation = innovation;
  species.genusId = genus.id;
  species.latinName = speciesEpithet(state, genus, species);
}

export type Promotion = { genus: GenusRecord; species: SpeciesRecord; convergentWith: GenusRecord[] };

/**
 * Species founded by an innovation whose lineage reached GENUS_MIN_POPULATION become genera:
 * the species and the descendants still in the old genus move in and are renamed. A new genus
 * whose way of life none of its ancestors had, while another genus has it, is convergent.
 */
export function promoteGenera(state: AbiogenesisState): Promotion[] {
  const promotions: Promotion[] = [];
  for (const species of Object.values(state.species)) {
    if (!species.pendingInnovation || species.extinct || species.population < GENUS_MIN_POPULATION) continue;
    const oldGenus = species.genusId ? state.genera?.[species.genusId] : undefined;
    const family = (species.family as FamilyKey | undefined) ?? "graze";
    const genus = newGenusRecord(state, family, species, oldGenus, species.pendingInnovation);
    species.pendingInnovation = undefined;
    const convergentWith: GenusRecord[] = [];
    if (family !== "graze" && !ancestorsHaveFamily(state, genus, family)) {
      for (const other of Object.values(state.genera ?? {})) {
        if (other.id === genus.id || other.family !== family) continue;
        convergentWith.push(other);
        if (convergentWith.length >= 3) break;
      }
      if (convergentWith.length > 0) genus.convergentWith = convergentWith.map((other) => other.id);
    }
    // Move the founding species and its descendants that are still in the old genus.
    const queue = [species];
    for (let guard = 0; queue.length > 0 && guard < 100_000; guard += 1) {
      const member = queue.pop()!;
      if (member !== species && member.genusId !== oldGenus?.id) continue;
      member.genusId = genus.id;
      member.latinName = speciesEpithet(state, genus, member);
      for (const id of member.relationships.descendants) {
        const child = state.species[id];
        if (child) queue.push(child);
      }
    }
    promotions.push({ genus, species, convergentWith });
  }
  return promotions;
}

/** The family and genus a daughter's way of life calls for when it no longer matches its genus. */
export function familyShift(state: AbiogenesisState, parent: Protocell, daughter: Protocell, species: SpeciesRecord): FamilyKey | null {
  const genus = species.genusId ? state.genera?.[species.genusId] : undefined;
  if (!genus) return null;
  const family = familyOf(daughter);
  // Two generations in a row in the new way of life, so a pathway hovering at the line does not flicker.
  return family !== genus.family && familyOf(parent) === family ? family : null;
}

const NUMERIC_TRAITS: Array<keyof TraitVector> = [
  "size", "buoyancy", "roughness", "compactness", "elongation", "asymmetry", "spikiness", "surfaceArea", "sinkRate", "flowCoupling",
  "captureEfficiency", "hasMovement", "hasCarnivory", "carnivoryLevel", "parasiteLevel", "parasiteResistance", "hasRhythmicBeating",
  "movementForce", "movementInterval", "chemolith", "photo", "osmotroph", "holdfast", "burrower", "hasController"
];

/** How far a species' prototype moves toward its living members' mean at each stats refresh. */
export const PROTOTYPE_FOLLOW = 0.1;

/** Move each species' prototype a step toward the mean traits of its living members. */
export function followPrototypes(state: AbiogenesisState, means: Map<string, { count: number; sum: Record<string, number> }>): void {
  for (const [id, entry] of means) {
    const species = state.species[id];
    if (!species || entry.count === 0) continue;
    const prototype = species.prototypeTraits as Record<string, number | undefined>;
    for (const key of NUMERIC_TRAITS) {
      const mean = (entry.sum[key] ?? 0) / entry.count;
      const current = prototype[key] ?? 0;
      prototype[key] = current + (mean - current) * PROTOTYPE_FOLLOW;
    }
  }
}

export function addTraits(sum: Record<string, number>, traits: TraitVector): void {
  const values = traits as Record<string, number | undefined>;
  for (const key of NUMERIC_TRAITS) sum[key] = (sum[key] ?? 0) + (values[key] ?? 0);
}

/** What the lab pane shows: the biggest living species and how many species, genera and ways of life are alive. */
export type TaxonomySummary = {
  living: number;
  genera: number;
  families: number;
  top: Array<{ id: string; latin?: string; common: string; family?: string; color: string; population: number; convergent?: boolean }>;
};

export function taxonomySummary(species: Record<string, SpeciesRecord>, genera: Record<string, GenusRecord> | undefined, limit = 10): TaxonomySummary {
  const living: SpeciesRecord[] = [];
  const liveGenera = new Set<string>();
  const liveFamilies = new Set<string>();
  for (const record of Object.values(species)) {
    if (record.extinct || record.population <= 0) continue;
    living.push(record);
    if (record.genusId) liveGenera.add(record.genusId);
    if (record.family) liveFamilies.add(record.family);
  }
  living.sort((a, b) => b.population - a.population);
  return {
    living: living.length,
    genera: liveGenera.size,
    families: liveFamilies.size,
    top: living.slice(0, limit).map((record) => ({
      id: record.id,
      ...(record.latinName ? { latin: record.latinName } : {}),
      common: record.name,
      ...(record.family ? { family: record.family } : {}),
      color: record.color,
      population: record.population,
      ...(record.genusId && genera?.[record.genusId]?.convergentWith?.length ? { convergent: true } : {})
    }))
  };
}
