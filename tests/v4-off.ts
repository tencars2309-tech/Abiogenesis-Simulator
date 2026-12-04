// Evolution v4 off = v3 (docs/EVOLUTION_V4_PLAN.md, section 0).
//
// Every v4 piece draws from its own random stream and is gated by a setting. With all of them
// switched off, a seeded terrarium run must follow exactly the trajectory it followed before
// v4 existed. The hash below was captured from the pre-v4 code (2026-11-19). If this fails, a
// v4 change leaks into worlds that have it switched off: fix the change, don't update the hash.
// When a new v4 setting is added, add its "off" value to V4_OFF.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { AbiogenesisSim } from "../src/abiogenesis/sim";
import type { AbiogenesisSettings } from "../src/abiogenesis/state";

/** The "off" value of every v4 setting. */
export const V4_OFF: Record<string, unknown> = {
  geneDuplication: 0,
  dormantWakeRate: 0,
  geneSilenceRate: 0,
  stepSizeEvolution: 0,
  switchingJumpRate: 0,
  taxonomyRanks: 0,
  matBands: 0,
  virusInfectivity: 0,
  virusOriginRate: 0,
  plasmidJumpRate: 0,
  plasmidSpread: 0
};

// Ecology settings pinned explicitly so that changing their terrain defaults doesn't move the hash.
const PINNED: Partial<AbiogenesisSettings> = {
  environmentVariant: "terrarium",
  worldWidth: 1280,
  worldHeight: 720,
  dayNightMode: "off",
  foodSupply: 1,
  foodDissolveRate: 0.0012,
  scavengeRate: 0.08,
  specialization: 0.35,
  pathwayBudget: 0,
  producerFirst: 0,
  carbonCurrency: 0,
  evolutionaryJumpRate: 0.05,
  abiogenesisRate: 1 / 4000,
  lyticBreachLevelUpChance: 0.02,
  evasionStrength: 0,
  wallDrag: 0
};

export const V4_OFF_TICKS = 1500;
export const V4_OFF_HASH = "977908ea7dff4209efb3bd78bf7d7a1a";

export function v4OffHash(extra: Record<string, unknown> = V4_OFF, ticks = V4_OFF_TICKS): string {
  const sim = new AbiogenesisSim({ ...PINNED, ...(extra as Partial<AbiogenesisSettings>) }, 0x5eed4);
  sim.applyCommand({ type: "seedProtocells", count: 16 });
  for (let t = 0; t < ticks; t += 1) sim.step(1);
  const hash = createHash("sha256");
  hash.update(String(sim.state.randomState));
  for (const c of sim.state.protocells) {
    hash.update(`${c.id},${c.x.toFixed(6)},${c.y.toFixed(6)},${c.energy.toFixed(6)},${c.generation},${(c.pathways ?? []).map((v) => v.toFixed(6)).join("/")},${c.speciesId};`);
  }
  hash.update(`n${sim.state.protocells.length} jumps${sim.state.counters.evolutionaryJumpEvents}`);
  return hash.digest("hex").slice(0, 32);
}

export function registerV4OffTests(test: (name: string, run: () => void) => void): void {
  test("evolution v4: with every v4 setting off, a terrarium run is exactly v3", () => {
    const got = v4OffHash();
    assert.equal(got, V4_OFF_HASH, `trajectory hash ${got}`);
  });
}
