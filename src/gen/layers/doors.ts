import type {GenerationContext, Slot, Storey} from '../pipeline.ts';
import type {Layer} from '../../rules/default.ts';
import {rayBlocked} from '../walls.ts';
import {SKIN} from '../roofs.ts';
import {runRules} from '../../rules/runner.ts';
import {catalog, makeInsert, matches, missesRoofs, pick, recordInsert, select} from './inserts.ts';

type DoorSubject = {ctx: GenerationContext; storey: Storey; doors: Slot[]; onlySlots?: Set<Slot>; lift?: number};

function place({ctx,storey,doors,onlySlots,lift=0}: DoorSubject, {set}: {set: string[]}, rule: string, secondary: boolean) {
  const choices = select(ctx,'door',set);
  if (!choices.length) return;
  const candidates = storey.slots.flatMap(slot => {
    if (onlySlots && !onlySlots.has(slot)) return [];
    if (slot.door || secondary && slot.facade===doors[0].facade) return [];
    if (rayBlocked(storey,slot)) return [];
    const {gableEnd,facadeLength=0,facadeIndex=0} = slot.roles;
    return [{slot,gableEnd,facadeLength,distance:Math.abs(2*facadeIndex-facadeLength+1),tie:ctx.random()}];
  }).sort((a,b)=>Number(b.gableEnd)-Number(a.gableEnd) || b.facadeLength-a.facadeLength || a.distance-b.distance || a.tie-b.tie);
  for (const {slot} of candidates) {
    const asset = pick(choices.filter(asset=>matches(asset,slot)),ctx.random);
    if (!asset) continue;
    // The upper door sits at the height of the removable terrace deck.
    slot.edge.base += lift;
    const insert = makeInsert(ctx,storey,slot,asset);
    if (!missesRoofs(ctx,insert.solid)) { slot.edge.base -= lift; continue; }
    doors.push(slot);
    recordInsert(ctx,storey,slot,asset,insert,rule);
    break;
  }
}

export const mainDoor = (subject: DoorSubject,params: {set: string[]},rule: string) => place(subject,params,rule,false);
export const secondDoor = (subject: DoorSubject,params: {set: string[]},rule: string) => place(subject,params,rule,true);
export const terraceDoor = (subject: DoorSubject,params: {set: string[]},rule: string) => place(subject,params,rule,false);

// Slots of an upper storey that open onto a terrace of the storey below.
function terraceSlots(ctx: GenerationContext,storey: Storey) {
  const lower = ctx.storeys[storey.level-1];
  const terrace = new Set(lower.groups.flatMap(group=>group.kind==='flat' ? group.cells : []));
  return new Set(storey.slots.filter(slot=>{
    const neighbor = ctx.grid.cells[slot.cell].neighbors[slot.side];
    return neighbor!==null && terrace.has(neighbor);
  }));
}

export function doors(ctx: GenerationContext, layer: Layer) {
  if (!layer.enabled) return;
  const [storey] = ctx.storeys;
  if (!storey) return;
  const explicit = ctx.options.assets;
  if (explicit) {
    for (const slot of storey.slots) {
      const entry = explicit.get(String(slot.cell));
      if (entry?.door!==slot.side) continue;
      const asset = catalog(ctx,'door')[entry.doorVariant??0];
      if (!asset) continue;
      const insert = makeInsert(ctx,storey,slot,asset);
      if (missesRoofs(ctx,insert.solid)) recordInsert(ctx,storey,slot,asset,insert,'explicit');
    }
    return;
  }
  const ground = layer.rules.filter(rule=>rule.apply!=='terraceDoor');
  runRules({...layer,rules:ground},{ctx,storey,doors:[],cells:ctx.cells});
  const upper = layer.rules.filter(rule=>rule.apply==='terraceDoor');
  for (const level of ctx.storeys.slice(1)) {
    const onlySlots = terraceSlots(ctx,level);
    if (onlySlots.size) runRules({...layer,rules:upper},{ctx,storey:level,doors:[],cells:ctx.cells,onlySlots,lift:ctx.seatGap+SKIN});
  }
}
