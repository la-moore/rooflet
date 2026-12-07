import type {Anchor, GenerationContext, Roof, Storey} from '../pipeline.ts';
import type {Layer} from '../../rules/default.ts';
import {apply,applies} from '../../rules/runner.ts';
import {fitRoofInsert,freeRoofCell,matches,numbered,onRoofPlane,pushGlass,roofQuota,select} from './inserts.ts';
import {roofFootprint} from '../../tiles/assets.ts';

export function placeDormer({ctx,storey,roof,anchor}: {ctx: GenerationContext; storey: Storey; roof: Roof; anchor: Anchor}, {set}: {set: string[]}) {
  const {g} = ctx;
  const spot = onRoofPlane(ctx,anchor,roofFootprint('dormer',anchor),{wholePlane:true});
  if (!spot) return false;
  // The dormer may slide across cells of its plane: book the cell it ends in,
  // which must not hold another roof insert.
  const cell = freeRoofCell(ctx,storey,roof,[spot.x,spot.y],anchor.cell);
  if (!cell) return false;
  for (const asset of select(ctx,'dormer',set)) {
    if (!matches(asset,anchor)) continue;
    const {solid,cutter,seat,glass} = asset.build({...ctx,roof,anchor:spot});
    // Require the entire seat to land on the slope, clear of edges and previous openings.
    if (g.overlap(roof.solid,seat)<seat.volume()-1e-5) continue;
    if (!fitRoofInsert(ctx,roof,solid,cutter)) continue;
    ctx.parts.push({
      name:numbered(ctx,'dormer',asset.title),kind:'dormer',solid,level:storey.level,
      partCell:cell
    });
    if (glass) pushGlass(ctx,glass,'dormer',ctx.parts.at(-1)!);
    return true;
  }
  return false;
}

// Plan area and area-weighted centroid of one roof plane.
function planeCenter(face: number[][][]) {
  let area = 0, x = 0, y = 0;
  for (const ring of face) for (const [i,a] of ring.entries()) {
    const b = ring[(i+1)%ring.length];
    const c = a[0]*b[1]-b[0]*a[1];
    area += c/2; x += (a[0]+b[0])*c/6; y += (a[1]+b[1])*c/6;
  }
  return area ? {area:Math.abs(area),x:x/area,y:y/area} : {area:0,x:face[0][0][0],y:face[0][0][1]};
}

const inTriangle = ([a,b,c]: number[][],[x,y]: number[]) => {
  const s = (p: number[],q: number[]) => (q[0]-p[0])*(y-p[1])-(q[1]-p[1])*(x-p[0]);
  const [u,v,w] = [s(a,b),s(b,c),s(c,a)];
  return (u>=-1e-8&&v>=-1e-8&&w>=-1e-8) || (u<=1e-8&&v<=1e-8&&w<=1e-8);
};

// Candidates aimed at the centre of the largest roof plane first: the anchor
// containing that centre (or the nearest one) is moved onto it. Then each
// anchor at its own spot, so a long plane can carry more than one dormer.
function candidates(ctx: GenerationContext) {
  const planes = new Map<unknown, {storey: Storey; roof: Roof; anchors: Anchor[]; area: number; x: number; y: number}>();
  for (const storey of ctx.storeys) for (const roof of storey.roofs) for (const anchor of roof.anchors) {
    const key = anchor.face ?? anchor;
    let plane = planes.get(key);
    if (!plane) {
      const center = anchor.face?.length ? planeCenter(anchor.face) : {area:anchor.area,x:anchor.x,y:anchor.y};
      planes.set(key,plane = {storey,roof,anchors:[],...center});
    }
    plane.anchors.push(anchor);
  }
  const ordered = [...planes.values()].sort((a,b)=>b.area-a.area || b.storey.level-a.storey.level);
  const centred = ordered.flatMap(({storey,roof,anchors,x,y})=>{
    const distance = (anchor: Anchor) => inTriangle(anchor.triangle,[x,y]) ? -1 : Math.hypot(anchor.x-x,anchor.y-y);
    return [...anchors].sort((a,b)=>distance(a)-distance(b)).map(anchor=>({
      storey,roof,anchor:{...anchor,x,y,z:anchor.z+(x-anchor.x)*anchor.dx+(y-anchor.y)*anchor.dy}
    }));
  });
  return [...centred,...ordered.flatMap(({storey,roof,anchors})=>anchors.map(anchor=>({storey,roof,anchor})))];
}

// Fills roof planes, largest first, while the asset density leaves room on the roofs.
export function dormers(ctx: GenerationContext, layer: Layer) {
  if (roofQuota(ctx)<1) return;
  for (const {storey,roof,anchor} of candidates(ctx)) {
    const subject = {ctx,storey,roof,anchor};
    if (layer.rules.some(rule=>applies(rule,subject,layer) && apply(rule,subject,layer)) && roofQuota(ctx)<1) return;
  }
}
