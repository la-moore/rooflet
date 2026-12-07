import type {Manifold} from 'manifold-3d';
import type {Anchor, Edge, GenerationContext, Roof, Slot, Storey} from '../pipeline.ts';
import type {Geometry} from '../solid.ts';
import {assets, type Asset} from '../../tiles/assets.ts';
import {PLINTH} from '../walls.ts';
import {pointInPoly} from '../grid.ts';
import {ringArea} from '../skeleton.ts';
import {cellKey} from '../quadGrid.ts';

type WallAsset = Extract<Asset, {kind: 'door' | 'window'}>;
type WallInsert = ReturnType<WallAsset['build']> & {round?: boolean; gable?: boolean; edge?: Edge};

export const catalog = <K extends Asset['kind']>(ctx: GenerationContext,kind: K) =>
  (ctx.options.assetCatalog??assets).filter((asset): asset is Extract<Asset, {kind: K}> => asset.kind===kind);
export const pick = <T>(items: T[],random: () => number) => items[Math.floor(random()*items.length)];
export const select = <K extends Asset['kind']>(ctx: GenerationContext,kind: K,set: string[]) => catalog(ctx,kind).filter(asset=>set.includes(asset.id));
export const matches = (asset: Asset,subject: Anchor | Slot | undefined) => Object.entries(asset.match??{})
  .every(([key,value])=>{
    const fields = subject as unknown as Record<string, unknown>;
    const roles = fields.roles as Record<string, unknown> | undefined;
    const actual = roles?.[key]??fields[key];
    // {min} asks for at least that much, e.g. a facade of three or more slots.
    if (value && typeof value==='object' && 'min' in value) return Number(actual)>=Number(value.min);
    return actual===value;
  });

const pieceCount = (g: Geometry,solid: Manifold) => g.pieces(solid,1e-5);

// The storey walls with every recorded opening cut, reused until another cut is recorded.
const opened = new WeakMap<Storey, {solid: Manifold; cuts: number; walls: Manifold}>();
function openedWalls({g}: GenerationContext,storey: Storey) {
  const cached = opened.get(storey);
  const same = cached?.solid===storey.solid && cached.cuts<=storey.cuts.length;
  if (same && cached.cuts===storey.cuts.length) return cached.walls;
  const [from,start] = same ? [cached.walls,cached.cuts] : [storey.solid,0];
  const added = storey.cuts.slice(start);
  const walls = added.length ? g.subtract(from,added.length===1 ? added[0] : g.union(added)) : from;
  opened.set(storey,{solid:storey.solid,cuts:storey.cuts.length,walls});
  return walls;
}

export function makeInsert(ctx: GenerationContext,storey: Storey,slot: Slot,asset: WallAsset,small=false) {
  const insert: WallInsert = asset.build({...ctx,storey,slot},{small});
  const width = insert.w+(insert.round ? 1.2 : 2.4*(small ? .34 : 1));
  if (width+2*ctx.gap>(slot.edge.usable ?? Infinity)) return {...insert,solid:null};
  const {g} = ctx;
  const remaining = g.subtract(openedWalls(ctx,storey),insert.cutter);
  const originalCount = storey.insertWallCount ??= pieceCount(g,storey.solid);
  if (pieceCount(g,remaining)>originalCount ||
      g.overlap(remaining,insert.solid)>1e-5 ||
      ctx.parts.some(part=>g.overlap(part.solid,insert.solid)>1e-5 ||
        (!!insert.glass && g.overlap(part.solid,insert.glass)>1e-5))) {
    return {...insert,solid:null};
  }
  return insert;
}

export function recordInsert(ctx: GenerationContext,storey: Storey,slot: Slot,asset: WallAsset,insert: ReturnType<typeof makeInsert>,rule: string) {
  if (!insert.solid) return;
  const {kind,title} = asset;
  slot[insert.gable?'gableWindow':kind] = asset.id;
  slot.rules.push(rule);
  slot.edge[kind] = true;
  storey.cuts.push(insert.cutter);
  if (kind==='door' && storey.plinth) {
    const {g,gap} = ctx;
    const {dx,dy} = slot.edge;
    const clearance = g.offset(g.track(insert.solid.project()),gap);
    const outside = g.track(clearance.translate(dx*PLINTH,dy*PLINTH));
    const notch = g.track(g.union2([clearance,outside]).hull());
    storey.plinth = g.subtract(storey.plinth,notch);
  }
  const index = storey.slots.indexOf(slot)+1;
  ctx.parts.push({
    name:(kind==='door'?'Дверь ':insert.gable?'Окно фронтона ':'Окно ')+index+' · '+title,kind,solid:insert.solid,
    edge:insert.edge??slot.edge,level:storey.level,z:insert.z,w:insert.w,h:insert.h,
    ...(insert.round ? {round:true} : {}),
    ...(insert.arched ? {arched:true} : {})
  });
  if (insert.glass) pushGlass(ctx,insert.glass,kind,ctx.parts.at(-1)!);
}

// A clear plate for a glazed insert, listed right after its frame.
export function pushGlass(ctx: GenerationContext,solid: Manifold,host: 'window' | 'door' | 'skylight' | 'dormer',frame: GenerationContext['parts'][number]) {
  const {name,level,edge,partCell} = frame;
  ctx.parts.push({name:'Стекло · '+name,kind:'glass',host,solid,level,
    ...(edge ? {edge} : {}),...(partCell ? {partCell} : {})});
}

export function missesRoofs(ctx: GenerationContext,solid: Manifold | null) {
  return !!solid && ctx.storeys.every(storey=>storey.roofs.every(roof=>ctx.g.overlap(solid,roof.solid)<1e-5));
}

// Wall thickness of the sleeve around a roof insert's opening.
export const ROOF_SLEEVE = 1.2;

// The roof prints standing on its eaves, so a bare opening in the slope would
// hang over the hollow. Wrap the opening in a sleeve that runs down to the
// roof's lowest plane (the print bed) and keep the opening open through it.
function sleevedRoof({g}: GenerationContext,roof: Roof,cutter: Manifold) {
  const plan = g.track(cutter.project());
  const bed = roof.solid.boundingBox().min[2];
  const top = cutter.boundingBox().max[2];
  const column = g.extrude(g.offset(plan,ROOF_SLEEVE),top-bed,bed);
  const under = g.intersect(column,roof.outer);
  if (under.isEmpty()) return null;
  const floor = under.boundingBox().min[2];
  const sleeve = g.union([under,g.extrude(g.offset(plan,ROOF_SLEEVE),floor-bed+.01,bed)]);
  const opening = g.union([cutter,g.extrude(plan,top-bed+2,bed-1)]);
  return {sleeve,solid:g.subtract(g.union([roof.solid,sleeve]),opening)};
}

export function fitRoofInsert(ctx: GenerationContext,roof: Roof,solid: Manifold,cutter: Manifold,{sleeve:wrap=true}={}) {
  const {g} = ctx;
  if (g.overlap(roof.solid,cutter)<1 ||
      ctx.parts.some(part=>g.overlap(solid,part.solid)>1e-5)) return false;
  if (solid.volume()<=0 || g.components(solid).length!==1) return false;
  const sleeved = wrap ? sleevedRoof(ctx,roof,cutter) : {sleeve:null,solid:g.subtract(roof.solid,cutter)};
  if (!sleeved) return false;
  const {sleeve,solid:cut} = sleeved;
  const others = ctx.storeys.flatMap(floor=>floor.roofs.filter(other=>other!==roof).map(other=>other.solid));
  if (g.overlap(solid,cut)>1e-5 || cut.status()!=='NoError' || g.components(cut).filter(p=>p.volume()>0).length!==1 ||
      // The sleeve is part of the lifting roof: it must keep the assembly gap to the body.
      ctx.storeys.some(floor=>g.overlap(solid,floor.solid)>1e-5 ||
        (!!sleeve && (g.overlap(sleeve,floor.solid)>1e-5 || sleeve.minGap(floor.solid,ctx.seatGap)<ctx.seatGap-1e-3))) ||
      (!!sleeve && ctx.parts.some(part=>g.overlap(sleeve,part.solid)>1e-5)) ||
      others.some(other=>g.overlap(solid,other)>1e-5 || (!!sleeve && g.overlap(sleeve,other)>1e-5))) return false;
  roof.solid = cut;
  return true;
}

// Clearance between a roof insert and the ridges, hips, valleys, gable ends and eaves of its plane:
// generous, so chimneys and dormers never crowd an edge of the slope.
export const ROOF_EDGE_MARGIN = 2.5;

const positive = (ring: number[][]) => ringArea(ring)<0 ? [...ring].reverse() : ring;

function closestPoint(rings: number[][][],[x,y]: number[]) {
  const inside = rings.reduce((winding,ring)=>winding+(pointInPoly([x,y],ring) ? Math.sign(ringArea(ring)) : 0),0);
  if (inside>0) return [x,y];
  let best = [x,y], distance = Infinity;
  for (const ring of rings) for (const [i,a] of ring.entries()) {
    const b = ring[(i+1)%ring.length];
    const ux = b[0]-a[0], uy = b[1]-a[1];
    const t = Math.max(0,Math.min(1,((x-a[0])*ux+(y-a[1])*uy)/(ux*ux+uy*uy||1)));
    const p = [a[0]+t*ux,a[1]+t*uy];
    const d = Math.hypot(p[0]-x,p[1]-y);
    if (d<distance) [best,distance] = [p,d];
  }
  return best;
}

// Moves an anchor within its cell (or anywhere on its plane when wholePlane is
// set) to the nearest point where the whole plan footprint lies on the anchor's
// roof plane, clear of its edges by the margin. Returns null without such room.
export function onRoofPlane(ctx: GenerationContext,anchor: Anchor,footprint: number[][],{wholePlane=false}={}): (Anchor & {depth?: number}) | null {
  if (!anchor.face?.length) return anchor;
  const {g} = ctx;
  const plane = g.offset(g.polygons(anchor.face.map(positive)),-ROOF_EDGE_MARGIN);
  if (plane.isEmpty()) return null;
  // Erode the plane by the footprint: every corner must stay on it.
  let room = wholePlane ? null : g.section(positive(ctx.grid.cells[anchor.cell].poly));
  for (const [u,v] of footprint) {
    const shifted = g.track(plane.translate([-u,-v]));
    room = room ? g.intersect(room,shifted) : shifted;
  }
  if (!room || room.isEmpty()) return null;
  // Prefer the deepest part of the room, so the insert keeps away from the edges
  // whenever the plane is wide enough rather than settling on the margin.
  let depth = 0;
  for (const step of [6,4.5,3,1.5]) {
    const inner = g.offset(room,-step,'Round');
    if (!inner.isEmpty()) { room = inner; depth = step; break; }
  }
  const [x,y] = closestPoint(room.toPolygons(),[anchor.x,anchor.y]);
  // A reflex corner of the plane can still poke between footprint corners.
  const outline = g.section(positive(footprint.map(([u,v])=>[x+u,y+v])));
  if (g.subtract(outline,plane).area()>1e-3) return null;
  return {...anchor,x,y,z:anchor.z+(x-anchor.x)*anchor.dx+(y-anchor.y)*anchor.dy,depth};
}

export const ROOF_INSERTS = new Set(['chimney','skylight','dormer']);

// Key of the roof cell a point of the roof lands in, or null when another
// chimney, skylight or dormer already booked it: one roof insert per cell.
export function freeRoofCell(ctx: GenerationContext,storey: Storey,roof: Roof,point: number[] | null,cell: number) {
  const key = cellKey((point && roof.cells.find(id=>pointInPoly(point,ctx.grid.cells[id].poly))) ?? cell,storey.level);
  return ctx.parts.some(part=>ROOF_INSERTS.has(part.kind) && part.partCell===key) ? null : key;
}

// How many more chimneys, skylights and dormers the roofs may take: the
// density share of the roof cells (sloped planes and gable ends), minus those placed.
export function roofQuota(ctx: GenerationContext) {
  const cells = new Set<string>();
  for (const storey of ctx.storeys) for (const roof of storey.roofs) {
    for (const {cell} of [...roof.anchors,...roof.gables]) cells.add(cellKey(cell,storey.level));
  }
  const placed = ctx.parts.filter(part=>ROOF_INSERTS.has(part.kind)).length;
  return Math.round(ctx.density*cells.size)-placed;
}

// A second and later roof insert of one kind carries its number.
export function numbered(ctx: GenerationContext,kind: 'skylight' | 'dormer',title: string) {
  const count = ctx.parts.filter(part=>part.kind===kind).length;
  return count ? title+' '+(count+1) : title;
}
