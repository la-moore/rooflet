import type {GenerationContext} from '../pipeline.ts';
import {parameterValues, type Layer} from '../../rules/default.ts';
import {CORNICE} from '../walls.ts';
import {buildStoreyRoofs} from '../roofs.ts';

import {classifyRoofs} from '../roofGroups.ts';

export function quadRoofGroups({grid,storeys}: GenerationContext,layer: Layer) {
  const grouping = layer.enabled;
  const wings = layer.rules.some(rule=>rule.id==='wings'&&rule.enabled);
  for (const storey of storeys) storey.groups = classifyRoofs(grid,storey,{grouping,wings});
}

export function quadRoofs({g,grid,storeys,wall,seatGap:gap,corniceProfile,cornerRadius,options}: GenerationContext,layer: Layer) {
  const {pitch} = parameterValues(layer.params);
  const env = {g,grid,wall,gap,cornice:corniceProfile==='none' ? 0 : CORNICE,
    params:{pitch:Number(pitch),roofRelief:options.roofRelief}};
  for (const storey of storeys) {
    const next = storeys[storey.level+1];
    const {groups,roofs,solid,nextSolid} = buildStoreyRoofs(
      storey,next,env,cornerRadius,corniceProfile,options.roofProviders
    );
    Object.assign(storey,{groups,roofs,solid});
    if (next && nextSolid) next.solid = nextSolid;
    for (const part of roofs) {
      for (const {cell,side} of part.eaveSides??[]) {
        const slot = storey.slots.find(slot=>slot.cell===cell && slot.side===side);
        if (slot) slot.roles.eaveSide = true;
      }
      for (const {cell,side} of part.gables) {
        const slot = storey.slots.find(slot=>slot.cell===cell && slot.side===side);
        if (slot) slot.roles.gableEnd = true;
      }
    }
  }
}
