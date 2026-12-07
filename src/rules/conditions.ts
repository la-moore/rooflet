import type {Anchor, AssetLayout, GenerationContext, Roof, Slot, Storey} from '../gen/pipeline.ts';
import {cellKey} from '../gen/quadGrid.ts';
import {ROOF_INSERTS} from '../gen/layers/inserts.ts';

// Cells covered by the sloped part of one roof.
const roofCells = (roof: Roof) => new Set(roof.anchors.map(anchor => anchor.cell)).size;

export const conditions = {
  noDoors: ({doors}: {doors: Slot[]}) => doors.length === 0,
  hasDoor: ({doors}: {doors: Slot[]}) => doors.length > 0,
  fourCells: ({cells}: {cells: Set<string>}) => cells.size >= 4,
  wallSlot: ({slot}: {slot?: Slot}) => Boolean(slot),
  notDoor: ({slot}: {slot: Slot}) => !slot.door,
  clearOfLowerRoof: ({slot}: {slot: Slot}) => !slot.roles.belowLowerRoof,
  chimneyAnchor: ({anchor}: {anchor?: Anchor}) => Boolean(anchor),
  // A placement the user made by hand is never limited by roof size.
  largeRoof: ({roof, explicit}: {roof: Roof; explicit?: AssetLayout}, {minCells = 1}: {minCells?: number}) => Boolean(explicit) || roofCells(roof) >= minCells,
  // At most one chimney, skylight or dormer per roof cell.
  freeRoofCell: ({ctx, storey, anchor, gable}: {ctx: GenerationContext; storey: Storey; anchor?: Anchor; gable?: Roof['gables'][number]}) => {
    const key = cellKey((anchor ?? gable)!.cell, storey.level);
    return !ctx.parts.some(part => ROOF_INSERTS.has(part.kind) && part.partCell === key);
  }
};
