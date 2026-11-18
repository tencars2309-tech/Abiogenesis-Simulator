// Snapshot extensions for the biology and chemistry layers (WP-42+).
//
// "bio.*"  per-cell phenotype data the renderer colours and decorates by,
//          in the core cell order:
//            guild      u8   best enzyme pathway (0 graze, 1 chemolith, 2 photo, 3 engulf, 4 osmotroph)
//            enzymes    u8x5 pathway efficiencies, 0..255
//            colony     u32  colony id (0 = free-living)
//            colonySize u8   members in that colony (capped at 255)
//            thrust     i8   controller thrust output, -127..127 (0 without a controller)
//            symbionts  u8   number of endosymbionts (WP-46)
//            symbiontGuild u8 pathway of the first symbiont (255 = none)
// "env.*"  chemistry grids as bytes at flow-grid resolution: T, R, O, C
//          (q = value / scale * 255; scales in snapshot.ext.env.scales).

import type { AbiogenesisSim } from "../../abiogenesis/sim";
import { ENV_C, ENV_O, ENV_R, ENV_T } from "../../abiogenesis/env/fields";
import { registerSnapshotExtension, type SectionArray } from "../snapshotCodec";

export const ENV_BYTE_SCALES = { T: 1.2, R: 1.2, O: 0.6, C: 0.5 } as const;

registerSnapshotExtension({
  name: "bio",
  layout(ctx) {
    const count = ctx.cells.length;
    return [
      { name: "guild", type: "u8", count },
      { name: "enzymes", type: "u8", count, components: 5 },
      { name: "colony", type: "u32", count },
      { name: "colonySize", type: "u8", count },
      { name: "thrust", type: "i8", count },
      { name: "symbionts", type: "u8", count },
      { name: "symbiontGuild", type: "u8", count }
    ];
  },
  write(ctx, out) {
    const guild = out.guild as Uint8Array;
    const enzymes = out.enzymes as Uint8Array;
    const colony = out.colony as Uint32Array;
    const colonySize = out.colonySize as Uint8Array;
    const thrust = out.thrust as Int8Array;
    const symbionts = out.symbionts as Uint8Array;
    const symbiontGuild = out.symbiontGuild as Uint8Array;
    ctx.cells.forEach((cell, index) => {
      const efficiencies = cell.enzymes ?? [1, 0, 0, 0, 0];
      let best = 0;
      for (let pathway = 0; pathway < 5; pathway += 1) {
        const value = efficiencies[pathway] ?? 0;
        enzymes[index * 5 + pathway] = Math.max(0, Math.min(255, Math.round(value * 255)));
        if (value > (efficiencies[best] ?? 0)) best = pathway;
      }
      guild[index] = best;
      colony[index] = cell.colonyId ?? 0;
      colonySize[index] = Math.min(255, cell.colonySize ?? 1);
      const ctl = cell.ctl;
      thrust[index] = ctl ? Math.max(-127, Math.min(127, Math.round((ctl[6] ?? 0) * 127))) : 0;
      symbionts[index] = Math.min(255, cell.symbionts?.length ?? 0);
      symbiontGuild[index] = cell.symbionts?.length ? Math.max(0, Math.min(4, Math.floor(cell.symbionts[0].pathway))) : 255;
    });
    return undefined;
  }
});

registerSnapshotExtension({
  name: "env",
  layout(ctx) {
    const sim = ctx.source as AbiogenesisSim | undefined;
    const fields = sim?.envFields;
    if (!fields || sim.settings.environmentFieldsEnabled === false) return [];
    const count = fields.width * fields.height;
    return [
      { name: "T", type: "u8", count },
      { name: "R", type: "u8", count },
      { name: "O", type: "u8", count },
      { name: "C", type: "u8", count }
    ];
  },
  write(ctx, out: Record<string, SectionArray>) {
    const sim = ctx.source as AbiogenesisSim | undefined;
    const fields = sim?.envFields;
    if (!fields || !out.T) return undefined;
    fields.quantizeToBytes(ENV_T, out.T as Uint8Array, ENV_BYTE_SCALES.T);
    fields.quantizeToBytes(ENV_R, out.R as Uint8Array, ENV_BYTE_SCALES.R);
    fields.quantizeToBytes(ENV_O, out.O as Uint8Array, ENV_BYTE_SCALES.O);
    fields.quantizeToBytes(ENV_C, out.C as Uint8Array, ENV_BYTE_SCALES.C);
    return {
      width: fields.width,
      height: fields.height,
      scales: ENV_BYTE_SCALES,
      dayFactor: fields.params.dayFactor,
      surfaceLight: fields.params.surfaceLight,
      lightAttenuation: fields.params.lightAttenuation
    };
  }
});

// "events.list": render events since the previous snapshot, f32 x4 records
// [type, x, y, value] (types: SIM_EVENT in src/abiogenesis/sim.ts).
registerSnapshotExtension({
  name: "events",
  layout(ctx) {
    const events = ctx.snapshot.events;
    return [{ name: "list", type: "f32", count: events ? events.length / 4 : 0, components: 4 }];
  },
  write(ctx, out) {
    const events = ctx.snapshot.events;
    if (events && out.list) (out.list as Float32Array).set(events);
    return undefined;
  }
});
// "habitat.*" (WP-31): mats (f32 px per 8-px floor bin), pores (f32 x3: x, y, radius)
// and poreOccupancy (u8: cells sheltering in each pore this tick).
registerSnapshotExtension({
  name: "habitat",
  layout(ctx) {
    const sim = ctx.source as AbiogenesisSim | undefined;
    const mats = sim?.state.habitat?.matHeight;
    const pores = sim?.getPoreOccupancy();
    const specs = [];
    if (mats) specs.push({ name: "mats", type: "f32" as const, count: mats.length });
    if (pores) {
      specs.push({ name: "pores", type: "f32" as const, count: pores.sites.length, components: 3 });
      specs.push({ name: "poreOccupancy", type: "u8" as const, count: pores.sites.length });
    }
    return specs;
  },
  write(ctx, out) {
    const sim = ctx.source as AbiogenesisSim | undefined;
    const mats = sim?.state.habitat?.matHeight;
    if (mats && out.mats) (out.mats as Float32Array).set(mats);
    const pores = sim?.getPoreOccupancy();
    if (pores && out.pores && out.poreOccupancy) {
      const positions = out.pores as Float32Array;
      const occupancy = out.poreOccupancy as Uint8Array;
      pores.sites.forEach((site, index) => {
        positions[index * 3] = site.x;
        positions[index * 3 + 1] = site.y;
        positions[index * 3 + 2] = site.radius;
        occupancy[index] = Math.min(255, pores.occupancy[index]);
      });
    }
    return { binWidth: 8 };
  }
});