import {MIN_EDGE,rectangularGrid} from './gen/quadGrid.ts';

function cellCount(span: number) {
  return Math.min(32,Math.floor(span/MIN_EDGE),Math.round(span/32)||1);
}

export function printArea(width: number,depth: number,margin: number,seed: number,layout?: {columns: number; rows: number},curvature=1) {
  if (![width,depth,margin].every(Number.isFinite) || margin<0) return null;
  const innerWidth=width-2*margin;
  const innerDepth=depth-2*margin;
  const columns=layout?.columns??cellCount(innerWidth);
  const rows=layout?.rows??cellCount(innerDepth);
  if (innerWidth<MIN_EDGE*Math.max(1,columns) || innerDepth<MIN_EDGE*Math.max(1,rows)) return null;

  const topology=rectangularGrid({width:innerWidth,depth:innerDepth,columns,rows,seed,curvature});
  return {width,depth,margin,innerWidth,innerDepth,columns,rows,topology};
}
