import type {CrossSection} from 'manifold-3d';
import type {Edge} from './pipeline.ts';
import type {Geometry} from './solid.ts';
import type {Storey, Slot} from './pipeline.ts';
import {midpoint, type Grid} from './grid.ts';
import {regions} from './gridEditing.ts';
import {CHAMFER, groupContour, vertexGroups} from './contours.ts';
export {CHAMFER, chamfer} from './contours.ts';

const FACADE_TURN = 35*Math.PI/180;

export type StoreyShell = Pick<Storey, 'cells' | 'level' | 'upper' | 'exposed' | 'regions'>;

export function buildStoreys(grid: Grid, keys: Iterable<string>): StoreyShell[] {
  const floors: Set<number>[] = [];
  for (const key of keys) {
    const [id,level=0] = key.split(',').map(Number);
    (floors[level] ??= new Set<number>()).add(id);
  }
  return floors.map((cells,level)=>{
    const upper = floors[level+1];
    const exposed = new Set([...cells].filter(id=>!upper?.has(id)));
    return {cells,level,upper,exposed,regions:vertexGroups(grid,regions(grid,exposed).flatMap(group=>[...group]))};
  });
}

export function edgeAt(grid: Grid,id: number,side: number,base=0) {
  const {poly} = grid.cells[id];
  const a = poly[side], b = poly[(side+1)%4];
  const length = Math.hypot(b[0]-a[0],b[1]-a[1]);
  const dx = (b[1]-a[1])/length, dy = (a[0]-b[0])/length;
  const [x,y] = midpoint(a,b);
  return {a,b,length,x,y,dx,dy,angle:Math.atan2(-dx,dy)*180/Math.PI,base,door:false,window:false};
}

function turn(a: Edge,b: Edge) {
  return Math.atan2(a.dx*b.dy-a.dy*b.dx,a.dx*b.dx+a.dy*b.dy);
}

// Inserts are centred on the original grid edge. Only the straight span
// around its centre can carry an insert, even where four sides meet a bridge.
function straightSpan(edge: Edge, rings: number[][][]) {
  const {x,y,dx,dy,length} = edge;
  const intervals = rings.flatMap(ring=>ring.flatMap((a,i)=>{
    const b = ring[(i+1)%ring.length];
    const distance = (p: number[]) => (p[0]-x)*dx+(p[1]-y)*dy;
    if (Math.abs(distance(a))>.005 || Math.abs(distance(b))>.005) return [];
    const along = (p: number[]) => -(p[0]-x)*dy+(p[1]-y)*dx;
    const [start,end] = [along(a),along(b)].sort((left,right)=>left-right);
    return [[Math.max(-length/2,start),Math.min(length/2,end)]];
  })).filter(([start,end])=>start<=end).sort(([a],[b])=>a-b);
  let start = Infinity, end = -Infinity;
  for (const [left,right] of intervals) {
    if (left>end+.005) {
      if (start<=0 && end>=0) break;
      start = left;
    }
    end = Math.max(end,right);
  }
  return start<=0 && end>=0 ? 2*Math.min(-start,end) : 0;
}

function facades(grid: Grid,storey: Storey,radius: number) {
  const {cells,level,base} = storey;
  const rings = storey.shape.toPolygons();
  const byStart = new Map<string, Slot[]>();
  for (const cell of cells) {
    for (const [side,neighbor] of grid.cells[cell].neighbors.entries()) {
      if (neighbor!==null && cells.has(neighbor)) continue;
      const edge = edgeAt(grid,cell,side,base);
      const slot: Slot = {cell,level,side,edge,roles:{gableEnd:false,eaveSide:false,upperFloor:level>0,belowLowerRoof:false},rules:[]};
      storey.slots.push(slot);
      const key = String(edge.a);
      if (!byStart.has(key)) byStart.set(key,[]);
      byStart.get(key)!.push(slot);
    }
  }
  const remaining = new Set(storey.slots);
  while (remaining.size) {
    const loop: Slot[] = [];
    let slot = remaining.values().next().value;
    while (slot && remaining.delete(slot)) {
      loop.push(slot);
      const edge = slot.edge;
      slot = byStart.get(String(edge.b))?.filter(other=>remaining.has(other))
        .sort((a,b)=>turn(edge,b.edge)-turn(edge,a.edge))[0];
    }
    const turns = loop.map(({edge},i)=>turn(loop[(i+loop.length-1)%loop.length].edge,edge));
    const first = Math.max(0,turns.findIndex(angle=>Math.abs(angle)>FACADE_TURN));
    let facade: Slot[] | undefined;
    for (let j=0;j<loop.length;j++) {
      const i = (first+j)%loop.length;
      const current = loop[i], angle = turns[i], nextAngle = turns[(i+1)%loop.length];
      if (!facade || Math.abs(angle)>FACADE_TURN) {
        facade = [];
        storey.facades.push(facade);
      }
      const trim = (angle: number) => angle>0 ? CHAMFER*Math.min(2,Math.tan(angle/2)) : radius*(Math.tan(-angle/2)-Math.tan(-angle/4));
      const start = trim(angle), end = trim(nextAngle);
      current.edge.usable = Math.max(0,Math.min(current.edge.length-2*Math.max(start,end),straightSpan(current.edge,rings)));
      current.facade = storey.facades.length-1;
      facade.push(current);
    }
  }
  for (const chain of storey.facades) {
    chain.forEach((slot,i)=>Object.assign(slot.roles,{
      corner:i===0 || i===chain.length-1,facadeIndex:i,facadeLength:chain.length
    }));
  }
}

export function rayBlocked(storey: Storey,{edge:{x,y,dx,dy}}: Slot) {
  return storey.slots.some(({edge:{a,b}})=>{
    const ax = a[0]-x, ay = a[1]-y;
    const ex = b[0]-a[0], ey = b[1]-a[1];
    const denominator = dx*ey-dy*ex;
    if (Math.abs(denominator)<1e-8) return false;
    const distance = (ax*ey-ay*ex)/denominator;
    const fraction = (ax*dy-ay*dx)/denominator;
    return distance>1e-5 && fraction>=0 && fraction<=1;
  });
}

// A smooth 45° slope between two outward offsets of a wall: the outline offset
// by `from` at height z, its vertices sliding along their miter direction to
// the offset `to` one storey of |to-from| higher, minus the hollow inside.
export function slope(g: Geometry,shape: CrossSection,inside: CrossSection,from: number,to: number,z: number,clip?: CrossSection) {
  const height = Math.abs(to-from);
  const miters = new Map<string, number[]>();
  const key = (x: number,y: number) => x.toFixed(4)+','+y.toFixed(4);
  const contours = shape.toPolygons().map(contour=>contour.map((v,i)=>{
    const prev = contour[(i+contour.length-1)%contour.length], next = contour[(i+1)%contour.length];
    const normal = (a: number[],b: number[]) => {
      const length = Math.hypot(b[0]-a[0],b[1]-a[1]);
      return [(b[1]-a[1])/length,(a[0]-b[0])/length];
    };
    const n1 = normal(prev,v), n2 = normal(v,next);
    const k = 1/(1+n1[0]*n2[0]+n1[1]*n2[1]);
    const m = [(n1[0]+n2[0])*k,(n1[1]+n2[1])*k];
    const point = [v[0]+m[0]*from,v[1]+m[1]*from];
    miters.set(key(point[0],point[1]),m);
    return point;
  }));
  let solid = g.extrude(g.polygons(contours),height,z);
  solid = g.track(solid.warp(v=>{
    const m = miters.get(key(v[0],v[1]));
    if (!m) return;
    const shift = (to-from)*(v[2]-z)/height;
    v[0] += m[0]*shift;
    v[1] += m[1]*shift;
  }));
  solid = g.subtract(solid,g.extrude(inside,height+.02,z-.01));
  return [clip ? g.intersect(solid,g.extrude(clip,height+.02,z-.01)) : solid];
}

// How far the roof's locating lip and outer skirt reach below the top of the wall.
export const LIP_DEPTH = 1.8;

export const CORNICE = 1.4, PLINTH = 1.6, PLINTH_HEIGHT = 3.5;
// Ground floor plate thickness, independent of the wall setting.
export const FLOOR = 2;

export function wallCornice(g: Geometry,shape: CrossSection,inside: CrossSection,top: number,gap: number,profile: string,clip?: CrossSection) {
  if (profile==='none') return [];
  if (profile==='stepped') {
    const tiers = [[.45,.5,top-4-CORNICE],[.9,.9,top-4-.9],[CORNICE,4-LIP_DEPTH-gap,top-4]];
    return tiers.map(([width,height,z])=>{
      const band = g.subtract(g.offset(shape,width),inside);
      return g.extrude(clip ? g.intersect(band,clip) : band,height,z);
    });
  }
  const band = g.subtract(g.offset(shape,CORNICE),inside);
  return [
    g.extrude(clip ? g.intersect(band,clip) : band,4-LIP_DEPTH-gap,top-4),
    // Slope under the cornice so it prints without supports.
    ...slope(g,shape,inside,0,CORNICE,top-4-CORNICE,clip)
  ];
}

type WallParams = {height: number; wall: number; gap: number; profile: string; radius: number; openings?: boolean};

// Openings in the upper storey's walls that run down through the open storey
// below: posts stay at corners and junctions, a lintel carries the wall above.
export const OPENING_POST = 4, OPENING_LINTEL = 7, OPENING_MIN = 6;

function interiorOpenings(g: Geometry,shape: CrossSection,lowerInside: CrossSection,wall: number) {
  const usable = g.offset(lowerInside,-OPENING_POST);
  const slots = shape.toPolygons().flatMap(ring=>ring.flatMap((a,i)=>{
    const b = ring[(i+1)%ring.length];
    const length = Math.hypot(b[0]-a[0],b[1]-a[1]);
    if (length<2*OPENING_POST+OPENING_MIN) return [];
    const tx = (b[0]-a[0])/length, ty = (b[1]-a[1])/length;
    const nx = ty*(wall+1), ny = -tx*(wall+1);
    const p = [a[0]+tx*OPENING_POST,a[1]+ty*OPENING_POST], q = [b[0]-tx*OPENING_POST,b[1]-ty*OPENING_POST];
    return [g.section([[p[0]+nx,p[1]+ny],[q[0]+nx,q[1]+ny],[q[0]-nx,q[1]-ny],[p[0]-nx,p[1]-ny]])];
  }));
  if (!slots.length) return null;
  // Keep only stretches with room for a real opening between the posts.
  const cut = g.intersect(g.union2(slots),usable);
  const pieces = g.components(cut).filter(piece=>{
    const {min,max} = piece.bounds();
    return Math.hypot(max[0]-min[0],max[1]-min[1])>=OPENING_MIN;
  });
  return pieces.length ? g.union2(pieces) : null;
}

export function buildWalls(g: Geometry, grid: Grid, shell: StoreyShell, {height,wall,gap,profile,radius,openings=true}: WallParams, lower?: Storey) {
  let lowerSolid = lower?.solid;
  const {cells,level,upper} = shell;
  const base = level*height, top = base+height;
  const groups = vertexGroups(grid,cells);
  const outlines = groups.map(group=>groupContour(g,grid,group,radius).shape);
  const shape = outlines.length===1 ? outlines[0] : g.union2(outlines);
  const inside = g.offset(shape,-wall);
  const band = g.subtract(shape,inside);
  const plinth = level===0 ? g.subtract(g.offset(shape,PLINTH),inside) : null;
  // Overlap the walls below so the body merges across storeys.
  const overlap = level ? .01 : 0;
  const solids = [g.extrude(band,height+overlap,base-overlap),...wallCornice(g,shape,inside,top,gap,profile)];
  if (level===0) solids.push(g.extrude(shape,FLOOR,base));
  if (lower) {
    if (level===1) {
      // Keep the extension just inside the upper band so the boolean union
      // does not retriangulate the full-height facade up to the roof seat.
      const interiorBand = g.intersect(g.offset(band,-.001),lower.inside);
      let interior = g.extrude(interiorBand,height,lower.base);
      const cut = openings ? interiorOpenings(g,shape,lower.inside,wall) : null;
      if (cut) interior = g.subtract(interior,g.extrude(cut,height-FLOOR-OPENING_LINTEL,lower.base+FLOOR));
      lowerSolid = g.union([lower.solid,interior]);
    }
    for (const component of g.components(band)) {
      if (g.intersect(component,lower.band).area()>1e-5) continue;
      // A recessed upper wall needs a narrow brace below the roof's locating lip.
      const {min,max} = component.bounds();
      const y = (min[1]+max[1])/2;
      const left = grid.bounds.min[0], right = grid.bounds.max[0];
      const strip = g.section([[left,y-wall/2],[right,y-wall/2],[right,y+wall/2],[left,y+wall/2]]);
      const brace = g.intersect(strip,lower.shape);
      const joint = g.intersect(component,brace);
      solids.push(g.extrude(brace,wall,base-3-wall),g.extrude(joint,3.02,base-3-.01));
    }
  }
  if (!upper && !level && g.components(band).length>1) solids.push(g.extrude(shape,wall,top-7));
  const storey: Storey = {...shell,base,top,shape,inside,band,plinth,solid:g.union(solids),
    slots:[],facades:[],cuts:[],roofs:[],groups:[]};
  facades(grid,storey,radius);
  return {storey,lowerSolid};
}
