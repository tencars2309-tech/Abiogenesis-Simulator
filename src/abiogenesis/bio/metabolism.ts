// Metabolism (WP-42).
//
// Enzyme genes decide how a cell earns energy. Every lineage could in principle
// evolve every pathway (they all exist in the gene vocabulary), but founders only
// graze. Nothing is unlocked by script: pathways improve only by mutation and
// only pay off where the chemistry allows.
//
//   graze      food particles, clouds, haze, floor deposits (the classic diet)
//   engulf     other cells (predation; see features.ts)
//   chemolith  reductant R + oxidant -> energy. Ambient sulfate/CO2 makes it
//              viable in any vent plume; free O boosts it, so the best spot is
//              the redox interface where plumes meet oxygenated water.
//   photo      light -> energy, releasing O and a little C. Lives near the top.
//   osmotroph  dissolved organic carbon C -> energy (the cross-feeding niche).
//
// Byproducts: grazers leak what they fail to assimilate as C, phototrophs
// release O. If phototrophs spread, O builds up; cells without detox genes
// suffer in oxygenated water, which is how an oxygen crisis can emerge.
//
// Units: field values are concentrations (1 = undiluted vent fluid); uptake and
// deposit amounts are in field "mass" units (concentration x grid cells). The
// yields below convert mass to cell energy (founders divide at 100 energy).

import { ENZYME } from "./genome";
import { ENV_C, ENV_O, ENV_R, ENV_T, type EnvironmentFields } from "../env/fields";

export const METABOLISM = {
  /**
   * Energy per tick for a perfect chemolithotroph in ideal redox conditions. Ecology update:
   * 0.09 -> 0.25. Oxidant-limited, 0.09 capped a perfect chemolithotroph at about half a
   * grazer's income even at a vent mouth; now one in a typical plume earns about what a
   * grazer does, and the first weak step (0.1) is worth ~10%.
   */
  chemolithRate: 0.25,
  /** Half-saturation of the redox term R*O/(R+O+k). */
  chemolithHalf: 0.04,
  /** Energy per unit of R mass consumed. */
  chemolithYield: 20,
  /**
   * Oxidant available without free O2: sulfate, CO2 (methanogenesis) and ferric
   * iron were plentiful in Archean seawater, and the first chemolithotrophs ran
   * on them. Treated as an unlimited background pool; free O adds to it and is
   * consumed in proportion to its share. Without this, R*O at Archean O (~0.005)
   * is too small for selection to ever see a chemolith enzyme.
   */
  chemolithAmbientOxidant: 0.08,
  /** Energy per tick for a perfect phototroph in full surface light. */
  photoRate: 0.06,
  /** O mass released per unit of photosynthetic energy. */
  photoOxygen: 0.05,
  /** C mass released per unit of photosynthetic energy (leaky phototrophs feed heterotrophs). */
  photoCarbon: 0.01,
  /** Energy per tick for a perfect osmotroph at saturating C. */
  osmotrophRate: 0.05,
  osmotrophHalf: 0.08,
  osmotrophYield: 15,
  /** C mass per unit of unassimilated grazed energy. */
  grazeLeakCarbon: 0.02,
  /**
   * C mass per unit of food energy that dissolves from drifting particles and clouds
   * (ecology update). 0.04 = 60% of it reaches the water as usable carbon (osmotrophYield 15).
   */
  dissolvedFoodCarbon: 0.04,
  /**
   * Specialisation trade-off: grazing lost = this x engulf^2. Quadratic (evolution
   * v3), so a weak new engulfing pathway costs a grazer little and a lineage can
   * climb toward predation in small steps; a committed hunter (engulf 0.6+) has
   * mostly given up grazing.
   */
  engulfGrazePenalty: 1.5,
  /**
   * Ecology update: past `engulfCommitment` grazing falls off by this much per unit of
   * engulfing. Weak scavengers (up to 0.12) lose at most 2% of their grazing; a level-1 predator
   * (0.2) keeps 74%, engulfing 0.3 about 42%, 0.4 almost nothing. Without it a level-1 predator
   * kept ~94% of its grazing, so once one arose its lineage replaced the grazers (runs E-G).
   */
  engulfCommitmentFalloff: 2.5,
  engulfCommitment: 0.12,
  /** Width of an enzyme's thermal optimum (in temperature-field units). */
  thermalWidth: 0.22,
  /** O concentration every cell tolerates without detox genes. */
  baseOxygenTolerance: 0.15,
  /** Energy cost per tick per unit of O above tolerance. */
  oxygenToxicity: 0.08
} as const;

export type MetabolicProfile = {
  /** Best expressed efficiency per pathway (index = ENZYME code). */
  enzymes: number[];
  /** Thermal optimum of that best enzyme, per pathway. */
  enzymeTemp: number[];
  /** O concentration tolerated without harm. */
  oxygenTolerance: number;
};

/** Fraction of grazed food energy this cell assimilates (0 = cannot graze). */
export function grazeEfficiency(profile: Pick<MetabolicProfile, "enzymes"> | undefined): number {
  if (!profile?.enzymes) return 1;
  const graze = profile.enzymes[ENZYME.graze] ?? 0;
  const engulf = profile.enzymes[ENZYME.engulf] ?? 0;
  const committed = Math.max(0, engulf - METABOLISM.engulfCommitment);
  return Math.max(0, graze * (1 - METABOLISM.engulfGrazePenalty * engulf * engulf - METABOLISM.engulfCommitmentFalloff * committed));
}

function thermalFactor(temperature: number, optimum: number): number {
  const d = temperature - optimum;
  return Math.exp(-(d * d) / (2 * METABOLISM.thermalWidth * METABOLISM.thermalWidth));
}

/**
 * Evolution v4, switching on demand: income per tick that pathway `k` would give at full
 * strength at (x, y) for a cell of this size, from what the cell can sense (reductant, oxidant,
 * light, dissolved carbon, temperature). Reads the fields only; takes nothing.
 */
export function pathwayPotential(k: number, enzymeTemp: number, x: number, y: number, sizeFactor: number, env: EnvironmentFields, ambientOxidant: number = METABOLISM.chemolithAmbientOxidant, chemolithRate: number = METABOLISM.chemolithRate): number {
  const temperature = env.sample(ENV_T, x, y);
  const thermal = thermalFactor(temperature, enzymeTemp);
  if (k === ENZYME.chemolith) {
    const r = env.sample(ENV_R, x, y);
    const oxidant = Math.max(0, env.sample(ENV_O, x, y)) + ambientOxidant;
    return thermal * chemolithRate * ((r * oxidant) / (r + oxidant + METABOLISM.chemolithHalf)) * sizeFactor;
  }
  if (k === ENZYME.photo) return thermal * METABOLISM.photoRate * env.light(x, y) * sizeFactor;
  if (k === ENZYME.osmotroph) {
    const c = env.sample(ENV_C, x, y);
    return thermal * METABOLISM.osmotrophRate * (c / (c + METABOLISM.osmotrophHalf)) * sizeFactor;
  }
  return 0;
}

export type MetabolismResult = {
  energy: number;
  chemolith: number;
  photo: number;
  osmotroph: number;
  oxygenDamage: number;
};

const result: MetabolismResult = { energy: 0, chemolith: 0, photo: 0, osmotroph: 0, oxygenDamage: 0 };

/**
 * One tick of chemistry-driven metabolism for a cell at (x, y). Uptakes and
 * releases go through the environment fields (mass is conserved there).
 * Returns a shared result object (do not keep it).
 */
export function metabolize(
  profile: MetabolicProfile,
  x: number,
  y: number,
  sizeFactor: number,
  dt: number,
  env: EnvironmentFields,
  ambientOxidant: number = METABOLISM.chemolithAmbientOxidant,
  chemolithRate: number = METABOLISM.chemolithRate,
  waterOnly = false
): MetabolismResult {
  result.energy = 0;
  result.chemolith = 0;
  result.photo = 0;
  result.osmotroph = 0;
  result.oxygenDamage = 0;
  const enzymes = profile.enzymes;
  const temperature = env.sample(ENV_T, x, y);

  const chem = enzymes[ENZYME.chemolith] ?? 0;
  if (chem > 0.02) {
    // Producer-first worlds: a cell against rock reads (and draws on) the water it touches.
    const r = waterOnly ? env.sampleWater(ENV_R, x, y) : env.sample(ENV_R, x, y);
    const o = env.sample(ENV_O, x, y);
    const oxidant = Math.max(0, o) + ambientOxidant;
    const redox = (r * oxidant) / (r + oxidant + METABOLISM.chemolithHalf);
    const wanted = chem * thermalFactor(temperature, profile.enzymeTemp[ENZYME.chemolith] ?? 0.5) * chemolithRate * redox * sizeFactor * dt;
    if (wanted > 0) {
      const mass = wanted / METABOLISM.chemolithYield;
      const takenR = waterOnly ? env.uptakeWater(ENV_R, x, y, mass) : env.uptake(ENV_R, x, y, mass);
      // Free O supplies its share of the oxidant; the ambient pool covers the rest.
      if (o > 0) env.uptake(ENV_O, x, y, takenR * (o / oxidant));
      result.chemolith = takenR * METABOLISM.chemolithYield;
    }
  }

  const photo = enzymes[ENZYME.photo] ?? 0;
  if (photo > 0.02) {
    const light = env.light(x, y);
    const gained = photo * thermalFactor(temperature, profile.enzymeTemp[ENZYME.photo] ?? 0.5) * METABOLISM.photoRate * light * sizeFactor * dt;
    if (gained > 0) {
      env.deposit(ENV_O, x, y, gained * METABOLISM.photoOxygen);
      env.deposit(ENV_C, x, y, gained * METABOLISM.photoCarbon);
      result.photo = gained;
    }
  }

  const osmo = enzymes[ENZYME.osmotroph] ?? 0;
  if (osmo > 0.02) {
    const c = waterOnly ? env.sampleWater(ENV_C, x, y) : env.sample(ENV_C, x, y);
    const wanted = osmo * thermalFactor(temperature, profile.enzymeTemp[ENZYME.osmotroph] ?? 0.5) * METABOLISM.osmotrophRate * (c / (c + METABOLISM.osmotrophHalf)) * sizeFactor * dt;
    if (wanted > 0) {
      const taken = waterOnly ? env.uptakeWater(ENV_C, x, y, wanted / METABOLISM.osmotrophYield) : env.uptake(ENV_C, x, y, wanted / METABOLISM.osmotrophYield);
      result.osmotroph = taken * METABOLISM.osmotrophYield;
    }
  }

  const oxygen = env.sample(ENV_O, x, y);
  const excess = oxygen - profile.oxygenTolerance;
  if (excess > 0) result.oxygenDamage = excess * METABOLISM.oxygenToxicity * dt;

  result.energy = result.chemolith + result.photo + result.osmotroph - result.oxygenDamage;
  return result;
}
