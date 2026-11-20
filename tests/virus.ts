// Evolution v4 viruses (docs/EVOLUTION_V4_PLAN.md, 2a): strains keyed to cell receptors,
// infection by match, no division while infected, bursts that kill and spread, fading fields,
// new strains on the commonest receptor. Terrain worlds only; their own random stream.

import assert from "node:assert/strict";
import { AbiogenesisSim, SIM_EVENT } from "../src/abiogenesis/sim";
import { VIRUS, addStrain, bitsApart, commonestReceptor, createVirusState, deposit, densityAt, matchWeight, normalizeVirusState, stepVirusFields } from "../src/abiogenesis/bio/virus";
import type { AbiogenesisSettings, Protocell } from "../src/abiogenesis/state";

type Internals = { virusState(): ReturnType<typeof createVirusState>; burstCell(cell: Protocell, dead: Set<number>): void; stepViruses(dt: number): void };

function terrarium(settings: Partial<AbiogenesisSettings> = {}): AbiogenesisSim {
  const sim = new AbiogenesisSim({ environmentVariant: "terrarium", worldWidth: 640, worldHeight: 360, abiogenesisRate: 0, dayNightMode: "off", virusOriginRate: 0, ...settings }, 9);
  sim.applyCommand({ type: "seedProtocells", count: 2 });
  return sim;
}

export function registerVirusTests(test: (name: string, run: () => void) => void): void {
  test("viruses: a strain matches receptors within a few bits, closer is likelier", () => {
    assert.equal(bitsApart(0b1011, 0b0010), 2);
    assert.equal(matchWeight(0x1234, 0x1234), 1);
    assert.ok(matchWeight(0x1234, 0x1235) > matchWeight(0x1234, 0x1237));
    assert.equal(matchWeight(0x1234, 0x1234 ^ 0b1111), 0, "four bits apart is safe");
  });

  test("viruses: a matching cell is infected, stops dividing and bursts; a distant one is spared", () => {
    const sim = terrarium({ virusInfectivity: 0.05, virusLatentTicks: 50 });
    const internals = sim as unknown as Internals;
    const viruses = internals.virusState();
    const [target, other] = sim.state.protocells;
    target.receptor = 0x0f0f;
    other.receptor = 0xf0f0;
    const slot = addStrain(viruses, 0x0f0f, 0);
    viruses.fields[slot]!.fill(5);
    let infectedAt = -1;
    for (let t = 0; t < 400 && infectedAt < 0; t += 1) {
      sim.step(1);
      if (target.virusTimer !== undefined) infectedAt = t;
      viruses.fields[slot]!.fill(5);
    }
    assert.ok(infectedAt >= 0, "the matching cell caught it");
    assert.equal(other.virusTimer, undefined, "the distant one did not");
    target.energy = target.maxEnergy;
    assert.equal((sim as unknown as { canDivide(cell: Protocell): boolean }).canDivide(target), false, "an infected cell does not divide");
    const deaths = sim.state.deathsByCause?.virus ?? 0;
    for (let t = 0; t < 80 && sim.state.protocells.includes(target); t += 1) sim.step(1);
    assert.ok(!sim.state.protocells.includes(target), "it burst");
    assert.equal(sim.state.deathsByCause?.virus, deaths + 1);
    assert.ok(viruses.strains[slot]!.kills >= 1);
  });

  test("viruses: a burst spreads virions and shows a burst event; sometimes a mutant strain keyed to the host", () => {
    const sim = terrarium({ virusInfectivity: 0.02 });
    const internals = sim as unknown as Internals;
    const viruses = internals.virusState();
    const cell = sim.state.protocells[0];
    const slot = addStrain(viruses, 0x00ff, 0);
    cell.receptor = 0x00ff;
    cell.virusStrain = viruses.strains[slot]!.id;
    cell.virusTimer = 1;
    const before = densityAt(viruses, slot, cell.x, cell.y);
    internals.burstCell(cell, new Set());
    assert.ok(densityAt(viruses, slot, cell.x, cell.y) > before, "virions where it burst");
    const events = sim.getRenderSnapshot().events!;
    let burst = false;
    for (let i = 0; i + 3 < events.length; i += 4) if (events[i] === SIM_EVENT.virusBurst) burst = true;
    assert.ok(burst, "a burst event for the renderer");
    // Hosts that differ from the key: over many bursts some release a new strain keyed to them.
    let mutants = 0;
    for (let k = 0; k < 400; k += 1) {
      const host = { ...cell, id: 50_000 + k, receptor: 0x01ff, virusStrain: viruses.strains[slot]!.id } as Protocell;
      const alive = viruses.strains.filter(Boolean).length;
      internals.burstCell(host, new Set());
      if (viruses.strains.filter(Boolean).length > alive) mutants += 1;
      for (let s = 0; s < viruses.strains.length; s += 1) if (s !== slot) { viruses.strains[s] = null; viruses.fields[s] = null; }
    }
    assert.ok(mutants > 5 && mutants < 60, `mutant strains at about ${VIRUS.mutantChance * 100}% of bursts (${mutants} of 400)`);
  });

  test("viruses: fields spread and fade; a faded strain frees its slot", () => {
    const state = createVirusState(1, 640, 360);
    const slot = addStrain(state, 0x1111, 0);
    deposit(state, slot, 320, 180, 1);
    const scratch: number[] = [];
    stepVirusFields(state, VIRUS.updateEvery, scratch);
    assert.ok(densityAt(state, slot, 320 + VIRUS.cell * 2, 180) > 0, "it spreads");
    for (let k = 0; k < 2000 && state.strains[slot]; k += 1) stepVirusFields(state, VIRUS.updateEvery, scratch);
    assert.equal(state.strains[slot], null, "and fades out");
    assert.equal(state.fields[slot], null);
  });

  test("viruses: a new strain arises on the commonest receptor; classic worlds have none", () => {
    const cells = [{ receptor: 5 }, { receptor: 7 }, { receptor: 7 }, { receptor: 9 }] as Protocell[];
    assert.equal(commonestReceptor(cells)!.receptor, 7);
    const sim = terrarium({ virusOriginRate: 1 });
    for (let k = 0; k < VIRUS.originMinCells; k += 1) sim.state.protocells.push({ ...sim.state.protocells[0], id: 90_000 + k, receptor: 0x0abc });
    (sim as unknown as Internals).stepViruses(1);
    assert.ok(sim.state.viruses!.strains.some((strain) => strain?.key === 0x0abc), "keyed to the commonest surface");
    const classic = new AbiogenesisSim({ environmentVariant: "classic", worldWidth: 640, worldHeight: 360, dayNightMode: "off" }, 9);
    classic.applyCommand({ type: "seedProtocells", count: 4 });
    for (let t = 0; t < 50; t += 1) classic.step(1);
    assert.equal(classic.state.viruses, undefined);
  });

  test("viruses: strains, fields and infected cells survive a save, and the world resumes exactly", () => {
    const sim = terrarium({ virusInfectivity: 0.05, virusLatentTicks: 120 });
    const viruses = (sim as unknown as Internals).virusState();
    const slot = addStrain(viruses, sim.state.protocells[0].receptor ?? 0, 0);
    viruses.fields[slot]!.fill(3);
    for (let t = 0; t < 60; t += 1) sim.step(1);
    const saved = JSON.parse(JSON.stringify(sim.getSerializableSnapshot()));
    assert.deepEqual(normalizeVirusState(saved.viruses, 640, 360), sim.state.viruses);
    const resumed = new AbiogenesisSim({ environmentVariant: "terrarium", worldWidth: 640, worldHeight: 360 }, 1);
    resumed.rebuildSimulationFromState(saved);
    for (let t = 0; t < 120; t += 1) {
      sim.step(1);
      resumed.step(1);
    }
    assert.deepEqual(resumed.getSerializableSnapshot(), sim.getSerializableSnapshot());
  });
}
