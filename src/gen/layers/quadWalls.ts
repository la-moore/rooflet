import type {GenerationContext} from '../pipeline.ts';
import type {Layer} from '../../rules/default.ts';
import {buildStoreys, buildWalls} from '../walls.ts';

export function quadMassing(ctx: GenerationContext) {
  ctx.shells = buildStoreys(ctx.grid,ctx.cells);
}

export function quadWalls(ctx: GenerationContext, layer: Layer) {
  const {grid,g,height,wall,seatGap:gap,cornerRadius,shells,storeys} = ctx;
  const profile = (layer.params?.cornice?.value as string | undefined) ?? 'triangular';
  ctx.corniceProfile = profile;
  const openings = (layer.params?.openings?.value as boolean | undefined) ?? true;
  for (const shell of shells) {
    const lower = storeys[shell.level-1];
    const {storey,lowerSolid} = buildWalls(g,grid,shell,{height,wall,gap,profile,radius:cornerRadius,openings},lower);
    storeys[shell.level] = storey;
    if (lower && lowerSolid) lower.solid = lowerSolid;
  }
}
