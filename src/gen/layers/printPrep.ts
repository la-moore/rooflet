import type {Manifold} from 'manifold-3d';
import type {GenerationContext} from '../pipeline.ts';
import {slope,LIP_DEPTH,PLINTH,PLINTH_HEIGHT} from '../walls.ts';
import {wallReliefCuts} from './wallRelief.ts';
import {roofReliefCuts,roofReliefReferences} from './roofRelief.ts';

const tolerance = 1e-5;

export function printPrep(ctx: GenerationContext) {
  const {g,storeys,corniceProfile,seatGap:gap} = ctx;
  if (!storeys.length) return;
  const walls = [];
  // Smooth walls without relief: the editor picks and drapes previews on these.
  const plainWalls: Manifold[] = [];
  const roofs = [];
  const boundaryCuts: Manifold[] = [];
  const hasCornice = corniceProfile!=='none';
  const topMargin = hasCornice ? 6 : 0;
  for (const storey of storeys) {
    const wallParts = [storey.solid];
    const plinthSlopeBase = storey.base+PLINTH_HEIGHT-.01;
    if (storey.plinth) {
      wallParts.push(g.extrude(storey.plinth,PLINTH_HEIGHT,storey.base),
        ...slope(g,storey.shape,storey.inside,PLINTH,0,plinthSlopeBase,storey.plinth));
    }
    const wall = g.union(wallParts);
    const reachesBelowStorey = hasCornice && storey.level>0;
    const bottom = storey.plinth ? plinthSlopeBase+PLINTH :
      reachesBelowStorey ? storey.base-LIP_DEPTH-gap : storey.base;
    const relief = wallReliefCuts(g,storey.shape,bottom,
      storey.top-topMargin,ctx.options.wallRelief,ctx.wall,
      !hasCornice && storey.upper ? boundaryCuts : undefined);
    const plain = storey.cuts.length ? g.subtract(wall,g.union(storey.cuts)) : wall;
    plainWalls.push(plain);
    let textured = plain;
    if (relief.length) {
      let cuts = g.union(relief);
      if (storey.plinth || reachesBelowStorey) cuts = g.track(cuts.trimByPlane([0,0,1],bottom));
      // The first row above the belt can span the join between two storeys.
      if (reachesBelowStorey) boundaryCuts.push(cuts);
      else textured = g.subtract(plain,cuts);
    }
    walls.push(textured);
    const style = ctx.options.roofRelief;
    const references = roofReliefReferences(storey.roofs.flatMap(roof=>roof.relief?.edges??[]),style);
    for (const roof of storey.roofs) {
      const pattern = roof.relief;
      const cuts = pattern ? roofReliefCuts(g,pattern.edges,style,pattern.eave,pattern.tan,references) : [];
      const solid = cuts.length ? g.subtract(roof.solid,g.union(cuts)) : roof.solid;
      roofs.push({name:'Крыша',kind:'roof' as const,level:storey.level,cells:roof.cells,solid,
        ...(cuts.length ? {proxy:roof.solid} : {})});
    }
  }
  let body = g.union(walls);
  if (boundaryCuts.length) body = g.subtract(body,g.union(boundaryCuts));
  const textured = walls.some((wall,i)=>wall!==plainWalls[i]) || boundaryCuts.length;
  const bodyProxy = textured ? g.union(plainWalls) : null;
  if (!body.isEmpty()) {
    const components = g.components(body);
    const printable = components.filter(part=>Math.abs(part.volume())>1e-5);
    if (printable.length<components.length) body = g.compose(printable);
  }
  for (const [index,roof] of roofs.entries()) {
    if (roofs.length>1) roof.name = 'Крыша '+(index+1);
  }
  ctx.parts.unshift({name:'Корпус',kind:'body',solid:body,...(bodyProxy ? {proxy:bodyProxy} : {})},...roofs);
  for (const [i,part] of ctx.parts.entries()) {
    for (const other of ctx.parts.slice(0,i)) {
      if (g.overlap(part.solid,other.solid)>tolerance) {
        (part.overlaps ??= []).push(other.kind);
      }
    }
  }
}
