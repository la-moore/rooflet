import type {GenerationContext, Roof, Slot, Storey} from '../pipeline.ts';
import type {Layer} from '../../rules/default.ts';
import {cellKey} from '../quadGrid.ts';
import {apply,applies} from '../../rules/runner.ts';
import {fitRoofInsert,matches,numbered,pushGlass,roofQuota,select} from './inserts.ts';

type Gable = Roof['gables'][number] & {center?: number};

// Height range of the vertical gable face at a point of its outline.
function gableProfile({g}: GenerationContext,roof: Roof,{x,y,dx,dy}: Gable) {
  const probe = g.cube(1,1,400,x-dx,y-dy,0);
  const hit = g.intersect(roof.solid,probe);
  if (hit.isEmpty()) return null;
  const {min,max} = hit.boundingBox();
  return {bottom:min[2],top:max[2]};
}

export function placeSkylight({ctx,storey,roof,gable,slot}: {ctx: GenerationContext; storey: Storey; roof: Roof; gable: Gable; slot?: Slot}, {set}: {set: string[]}) {
  const {g} = ctx;
  for (const asset of select(ctx,'skylight',set)) {
    if (!matches(asset,slot)) continue;
    const height = asset.size[1];
    const base = storey.top+ctx.seatGap;
    const lowest = base+height/2+2;
    const highest = roof.solid.boundingBox().max[2]-height/2-1;
    // Aim at the centroid of the gable triangle, then try heights around it.
    const target = gable.center ?? lowest;
    const heights: number[] = [];
    for (let z=lowest;z<=highest;z+=1) heights.push(z);
    heights.sort((a,b)=>Math.abs(a-target)-Math.abs(b-target) || a-b);
    for (const z of heights) {
      const {solid,cutter,seat,glass} = asset.build({...ctx,gable,z});
      // The full frame must sit within the vertical gable.
      if (g.overlap(roof.solid,seat)<seat.volume()-1e-5) continue;
      if (!fitRoofInsert(ctx,roof,solid,cutter,{sleeve:false})) continue;
      const {center:_,...edge} = gable;
      ctx.parts.push({
        name:numbered(ctx,'skylight',asset.title),kind:'skylight',solid,level:storey.level,
        partCell:cellKey(gable.cell,storey.level),side:gable.side,
        edge:{...edge,base:0},z,w:asset.size[0],h:height,round:true
      });
      if (glass) pushGlass(ctx,glass,'skylight',ctx.parts.at(-1)!);
      return true;
    }
  }
  return false;
}

const along = (gable: Gable,[x,y]: number[]) => -gable.dy*x+gable.dx*y;

// Joins the per-cell gable ends lying on one straight line into gable faces.
function gableFaces(gables: Gable[]) {
  const faces: Gable[][] = [];
  for (const gable of gables) {
    const face = faces.find(face=>face.some(other=>
      gable.dx*other.dx+gable.dy*other.dy>.999 &&
      Math.abs(gable.dx*(gable.x-other.x)+gable.dy*(gable.y-other.y))<.5 &&
      [gable.a,gable.b].some(p=>[other.a,other.b].some(q=>Math.hypot(p[0]-q[0],p[1]-q[1])<1e-6))));
    if (face) face.push(gable);
    else faces.push([gable]);
  }
  return faces;
}

// Gable positions ordered from the centre of the largest gable face down.
function candidates(ctx: GenerationContext) {
  const faces = ctx.storeys.flatMap(storey=>storey.roofs.flatMap(roof=>gableFaces(roof.gables).map(face=>{
    const ends = face.flatMap(gable=>[gable.a,gable.b].map(p=>along(gable,p)));
    const [from,to] = [Math.min(...ends),Math.max(...ends)];
    const middle = (from+to)/2;
    const first = face[0];
    const shift = middle-along(first,[first.x,first.y]);
    const owner = face.find(gable=>{
      const [s,e] = [along(gable,gable.a),along(gable,gable.b)].sort((a,b)=>a-b);
      return middle>=s-1e-6 && middle<=e+1e-6;
    }) ?? first;
    const center: Gable = {...owner,x:first.x-first.dy*shift,y:first.y+first.dx*shift};
    const profile = gableProfile(ctx,roof,center);
    if (profile) center.center = profile.bottom+(profile.top-profile.bottom)/3;
    const area = (to-from)*(profile ? profile.top-profile.bottom : 0)/2;
    return {storey,roof,area,positions:[center,...face]};
  })));
  faces.sort((a,b)=>b.area-a.area || b.storey.level-a.storey.level);
  return faces.flatMap(({storey,roof,positions})=>positions.map(gable=>({storey,roof,gable})));
}

// Fills gable ends, largest first, while the asset density leaves room on the roofs.
export function skylights(ctx: GenerationContext, layer: Layer) {
  if (roofQuota(ctx)<1) return;
  for (const {storey,roof,gable} of candidates(ctx)) {
    const slot = storey.slots.find(slot=>slot.cell===gable.cell&&slot.side===gable.side);
    const subject = {ctx,storey,roof,gable,slot};
    if (layer.rules.some(rule=>applies(rule,subject,layer) && apply(rule,subject,layer)) && roofQuota(ctx)<1) return;
  }
}
