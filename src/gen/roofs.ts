import type {CrossSection, Manifold} from 'manifold-3d';
import type {Edge, Roof, Storey} from './pipeline.ts';
import type {Geometry} from './solid.ts';
import {pointInPoly, type Grid} from './grid.ts';
import {flatGroup, isEnd, isPitched, opposite, rowsOf, type RoofGroup} from './roofGroups.ts';
import {groupContour} from './contours.ts';
import {ringArea, skeletonMesh, straightSkeleton} from './skeleton.ts';
import {CHAMFER, LIP_DEPTH, edgeAt, wallCornice} from './walls.ts';

type OutlineSide = {a: number[]; b: number[]; offset: number};
type RoofEnd = OutlineSide & {id: number; side: number; open: boolean; used: boolean};

export const SKIN = 2;
const EAVE = 1.4;

const dot = (a: number[],b: number[]) => a[0]*b[0]+a[1]*b[1];
function segmentDistance(p: number[],a: number[],b: number[]) {
  const d = [b[0]-a[0],b[1]-a[1]], l = dot(d,d);
  const t = l ? Math.max(0,Math.min(1,dot([p[0]-a[0],p[1]-a[1]],d)/l)) : 0;
  return Math.hypot(p[0]-a[0]-d[0]*t,p[1]-a[1]-d[1]*t);
}
const GABLE_TURN = 25*Math.PI/180;
const BEVEL = 2.5*CHAMFER;

function seam(g: Geometry,e: Pick<Edge, 'a' | 'b' | 'dx' | 'dy'>,width: number) {
  const {a,b,dx,dy} = e;
  return g.section([[a[0]+dx*width,a[1]+dy*width],[b[0]+dx*width,b[1]+dy*width],
    [b[0]-dx*width,b[1]-dy*width],[a[0]-dx*width,a[1]-dy*width]]);
}

function clean(ring: number[][]) {
  const out: number[][] = [];
  for (const p of ring) if (!out.length || Math.hypot(p[0]-out.at(-1)![0],p[1]-out.at(-1)![1])>1e-6) out.push([p[0],p[1]]);
  while (out.length>1 && Math.hypot(out[0][0]-out.at(-1)![0],out[0][1]-out.at(-1)![1])<=1e-6) out.pop();
  return out.filter((p,i)=>{
    const a = out[(i+out.length-1)%out.length], b = out[(i+1)%out.length];
    return Math.abs((p[0]-a[0])*(b[1]-p[1])-(p[1]-a[1])*(b[0]-p[0]))>1e-9;
  });
}

// A shed eave moves in twice as fast, so the single slope rises only as high
// as half a gable and leaves the upper wall mostly clear.
const SHED = 2;

// Ends of wings become gables: their outline edges stay put while the eaves
// move in, so the ridge runs out to a vertical triangle. An end is a gable
// only where the outline turns a clear corner on both sides; elsewhere it
// becomes a hip so the roof keeps one continuous surface. Outline edges along
// the storey above always stay put: the roof runs into that wall.
function weigh(rings: number[][][],ends: RoofEnd[],eaves: OutlineSide[],wall: (a: number[], b: number[]) => boolean) {
  return rings.map(ring=>{
    const n = ring.length;
    const dir = (i: number) => {
      const a = ring[i], b = ring[(i+1)%n], l = Math.hypot(b[0]-a[0],b[1]-a[1]);
      return [(b[0]-a[0])/l,(b[1]-a[1])/l];
    };
    const owned = <T extends OutlineSide>(list: T[]) => ring.map((a,i)=>{
      const b = ring[(i+1)%n], u = dir(i), normal = [-u[1],u[0]];
      const total = Math.hypot(b[0]-a[0],b[1]-a[1]);
      let covered = 0;
      const found = [];
      for (const end of list) {
        const d = [end.b[0]-end.a[0],end.b[1]-end.a[1]];
        const l = Math.hypot(...d);
        // The outline may be simplified by up to .15 mm before weighing.
        if (dot(u,d)/l<.9995 || Math.abs(dot(normal,[end.a[0]-a[0],end.a[1]-a[1]])-end.offset)>.2) continue;
        const from = Math.max(0,dot(u,[end.a[0]-a[0],end.a[1]-a[1]]));
        const to = Math.min(total,dot(u,[end.b[0]-a[0],end.b[1]-a[1]]));
        if (to-from<=1e-6) continue;
        covered += to-from;
        found.push(end);
      }
      return covered>=.95*total ? found : null;
    });
    const owners = owned(ends), sheds = owned(eaves);
    const walls = ring.map((a,i)=>wall(a,ring[(i+1)%n]));
    const weights = owners.map((found,i)=>found || walls[i] ? 0 : 1);
    const turn = (a: number[],b: number[]) => Math.atan2(a[0]*b[1]-a[1]*b[0],dot(a,b));
    // Ends of two cells meeting in an inner corner cannot stand as gables:
    // they become hips and meet in a valley.
    const cellsOf = (i: number) => new Set((owners[i]??[]).map(end=>end.id));
    for (let i=0;i<n;i++) {
      const k = (i+1)%n;
      if (!owners[i] || !owners[k] || walls[i] || walls[k] || turn(dir(i),dir(k))>-GABLE_TURN) continue;
      const other = cellsOf(k);
      if ([...cellsOf(i)].some(id=>other.has(id))) continue;
      weights[i] = weights[k] = 1;
    }
    const first = weights.findIndex(w=>w===1);
    // A ring of gable ends alone cannot stand; it hips all round. Walls
    // stay put even then: a hole around the storey above is all wall.
    if (first<0) return weights.map((_,i)=>walls[i] ? 0 : 1);
    const runs = [];
    for (let k=1;k<=n;k++) {
      const i = (first+k)%n;
      if (weights[i]!==0 || weights[(i+n-1)%n]===0) continue;
      let j = i;
      while (weights[(j+1)%n]===0) j = (j+1)%n;
      runs.push([i,j]);
    }
    const size = (i: number) => Math.hypot(ring[(i+1)%n][0]-ring[i][0],ring[(i+1)%n][1]-ring[i][1]);
    const result = ring.map((a,i)=>walls[i] ? 0 : sheds[i] ? SHED : 1);
    for (let [i,j] of runs) {
      // The chamfer bevels at the gable corners stand with the gable, so the
      // wall below and the roof edge above follow the same outline.
      const before = (i+n-1)%n, after = (j+1)%n;
      const bevelIn = size(before)<BEVEL && weights[before]===1 && turn(dir((before+n-1)%n),dir(before))>0;
      const bevelOut = size(after)<BEVEL && weights[after]===1 && turn(dir(after),dir((after+1)%n))>0;
      const into = dir(bevelIn ? (before+n-1)%n : before), out = dir(bevelOut ? (after+1)%n : after);
      let against = false;
      for (let m=i;;m=(m+1)%n) { against ||= walls[m]; if (m===j) break; }
      if (!against && (turn(into,dir(i))<GABLE_TURN || turn(dir(j),out)<GABLE_TURN)) continue;
      if (bevelIn) i = before;
      if (bevelOut) j = after;
      for (let m=i;;m=(m+1)%n) {
        result[m] = 0;
        for (const end of owners[m]??[]) end.used = true;
        if (m===j) break;
      }
    }
    // Short chamfers between lean-to eaves slope with them: at full pitch
    // their faces would widen inward and climb up the wall above.
    const shed = result.map((w,i)=>{
      if (w!==1 || owners[i] || size(i)>=BEVEL) return w;
      const along = (step: number) => {
        for (let k=1;k<n;k++) {
          const m = (i+step*k+n)%n;
          if (size(m)>=BEVEL || result[m]!==1) return result[m];
        }
        return 1;
      };
      return along(-1)===SHED && along(1)===SHED ? SHED : w;
    });
    return shed;
  });
}

// Clip a convex polygon to a convex cell (both counter-clockwise).
function clip(poly: number[][],cell: number[][]) {
  let out = poly;
  for (let i=0;i<cell.length && out.length;i++) {
    const a = cell[i], b = cell[(i+1)%cell.length];
    const side = (p: number[]) => (b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);
    const input = out;
    out = [];
    for (let k=0;k<input.length;k++) {
      const p = input[k], q = input[(k+1)%input.length];
      const sp = side(p), sq = side(q);
      if (sp>=0) out.push(p);
      if (sp>=0!==sq>=0) {
        const t = sp/(sp-sq);
        out.push([p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t]);
      }
    }
  }
  return out;
}

export type RoofPart = Roof & {
  groups?: RoofGroup[];
  eaveSides?: {cell: number; side: number}[];
  seatClearance?: Manifold;
};
export type RoofArea = {
  outline: number[][][];
  edges: ('wall' | 'free')[][];
  floor: number;
  // Optional grid and seating context supplied by the storey pipeline.
  cells?: Set<number>;
  occupied?: ReadonlySet<number>;
  slots?: Storey['slots'];
  groups?: RoofGroup[];
  storeyShape?: CrossSection;
  upperShape?: CrossSection;
  // At a step, the eave follows the lower facade through the junction.
  closed?: CrossSection;
};
export type RoofEnv = {
  g: Geometry;
  grid?: Grid;
  gap: number;
  wall: number;
  cornice: number;
  params: {pitch: number; roofRelief?: string};
};
export interface RoofProvider {
  id: string;
  accepts(area: RoofArea, env: RoofEnv): boolean;
  build(area: RoofArea, env: RoofEnv): RoofPart[];
}

function upperReservation(upperShape: CrossSection | undefined, wallEdges: number[][][], {g,cornice,gap}: RoofEnv) {
  if (upperShape) return g.offset(cornice ? g.offset(upperShape,cornice) : upperShape,gap,'Round');
  if (!wallEdges.length) return null;
  // An isolated area describes the upper wall through its directed edges.
  // Reserve each edge from the outside of the overhang to the inset line.
  const outset = EAVE*2+cornice+gap;
  const inset = cornice+gap;
  const masks = wallEdges.map(([a,b])=>{
    const length = Math.hypot(b[0]-a[0],b[1]-a[1]);
    const x = (b[0]-a[0])/length, y = (b[1]-a[1])/length;
    const at = (along: number, across: number) => [a[0]+x*along-y*across,a[1]+y*along+x*across];
    return g.section([at(-outset,-outset),at(length+outset,-outset),at(length+outset,inset),at(-outset,inset)]);
  });
  return g.union2(masks);
}

function buildRoof(area: RoofArea, env: RoofEnv, wingGroups: RoofGroup[]): RoofPart[] {
  const {g,grid,gap,cornice,params:{pitch,roofRelief}} = env;
  const {cells:region = new Set<number>(),floor,slots = [],occupied = region} = area;
  const shape = g.polygons(area.outline);
  const storeyShape = area.storeyShape ?? shape;
  const top = floor-gap;
  const tan = Math.tan(pitch*Math.PI/180);
  const low = floor+SKIN*Math.hypot(1,tan);
  const reserved = cornice+gap;
  const wallEdges = area.outline.flatMap((ring,i)=>ring.flatMap((a,j)=>
    area.edges[i][j]==='wall' ? [[a,ring[(j+1)%ring.length]]] : []));
  const upperMask = upperReservation(area.upperShape,wallEdges,env);
  const reserve = (solid: Manifold) => upperMask ? g.subtract(solid,g.extrude(upperMask,160,top-5)) : solid;
  const upperRings = area.upperShape?.toPolygons() ?? [];
  const againstUpper = (a: number[],b: number[]) => {
    const m = [(a[0]+b[0])/2,(a[1]+b[1])/2];
    return wallEdges.some(([p,q])=>segmentDistance(m,p,q)<reserved+.4 &&
      Math.abs((q[0]-p[0])*(b[1]-a[1])-(q[1]-p[1])*(b[0]-a[0]))<.01) ||
      upperRings.some(ring=>ring.some((p,i)=>segmentDistance(m,p,ring[(i+1)%ring.length])<reserved+.4));
  };
  const brim = area.upperShape ? g.intersect(g.offset(area.closed??shape,EAVE),g.offset(storeyShape,EAVE)) :
    g.offset(shape,EAVE);
  const pieces: Manifold[] = [], outer: Manifold[] = [], cavities: Manifold[] = [];
  const anchors: Roof['anchors'] = [], gables: Roof['gables'] = [], seams: CrossSection[] = [];
  const ends: RoofEnd[] = [], eaves: OutlineSide[] = [];
  const eaveSides: NonNullable<RoofPart['eaveSides']> = [];
  let relief: Roof['relief'];
  let eaveBrim = brim;
  if (grid) for (const group of wingGroups) for (const cell of rowsOf(group).flat()) {
    for (const side of [0,1,2,3]) {
      const peer = grid.cells[cell.id].neighbors[side];
      if (group.kind==='hip' || !isEnd(cell,side)) {
        const slot = slots.find(slot=>slot.cell===cell.id&&slot.side===side);
        if (slot) eaveSides.push({cell:cell.id,side});
        if (slot && (group.lean || group.kind==='shed' && side===opposite(cell.wall!))) {
          const {poly} = grid.cells[cell.id];
          eaves.push({a:poly[side],b:poly[(side+1)%4],offset:EAVE});
        }
        continue;
      }
      if (peer!==null && region.has(peer)) continue;
      const {poly} = grid.cells[cell.id];
      const open = peer===null || !occupied.has(peer);
      // An end against an upper storey stops where the roof is reserved for it.
      ends.push({a:poly[side],b:poly[(side+1)%4],id:cell.id,side,open,offset:open ? EAVE : -reserved,used:false});
    }
  }
  if (!wingGroups.length) {
    const deck = g.extrude(brim,SKIN,floor);
    pieces.push(deck);
    outer.push(deck);
  }
  if (wingGroups.length && grid) {
    let plan = upperMask ? g.subtract(brim,upperMask) : brim;
    if (upperMask) {
      // Clipping and joining eaves can leave nearly collinear slivers
      // that destabilize the wavefront. Carry the simplified outline
      // through the fascia while keeping the locating shoulder intact.
      const tolerance = .15;
      plan = g.track(plan.simplify(tolerance));
      eaveBrim = g.intersect(brim,g.union2([plan,g.offset(brim,-2*tolerance)]));
    }
    const rings = plan.toPolygons().map(clean).filter(ring=>ring.length>=3 && Math.abs(ringArea(ring))>=1);
    const weights = weigh(rings,ends,eaves,againstUpper);
    const skeleton = straightSkeleton(rings,weights);
    for (const end of ends) {
      if (!end.used || !end.open) continue;
      seams.push(seam(g,edgeAt(grid,end.id,end.side),SKIN));
      const slot = slots.find(slot=>slot.cell===end.id&&slot.side===end.side);
      if (slot) {
        const edge = slot.edge;
        gables.push({...edge,cell:end.id,side:end.side,
          x:edge.x+edge.dx*end.offset,y:edge.y+edge.dy*end.offset});
      }
    }
    // Close the hollow along the actual vertical roof edges, including
    // their bevels and the back wall beside the upper storey.
    for (const [index,ring] of rings.entries()) for (const [i,a] of ring.entries()) {
      const b = ring[(i+1)%ring.length];
      if (weights[index][i]) continue;
      const l = Math.hypot(b[0]-a[0],b[1]-a[1]);
      seams.push(seam(g,{a,b,dx:(b[1]-a[1])/l,dy:(a[0]-b[0])/l},SKIN));
    }
    const keepWall = seams.length ? ((solid: Manifold) => g.subtract(solid,g.extrude(g.union2(seams),200,floor-4))) : ((solid: Manifold) => solid);
    const cells = [...region].map(id=>grid.cells[id]);
    for (const e of skeleton.edges) {
      if (!e.w) continue;
      const height = (p: number[]) => low+tan*(dot(e.n,p)-e.c)/e.w;
      for (const quad of e.quads) for (const cell of cells) {
        const part = clip(quad,cell.poly);
        for (let k=1;k+1<part.length;k++) {
          const [a,b,c] = [part[0],part[k],part[k+1]];
          const area = Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]));
          if (area<1) continue;
          const x = (a[0]+b[0]+c[0])/3, y = (a[1]+b[1]+c[1])/3;
          anchors.push({cell:cell.id,x,y,z:height([x,y]),dx:tan*e.n[0]/e.w,dy:tan*e.n[1]/e.w,area,triangle:[a,b,c],face:e.quads});
        }
      }
    }
    anchors.sort((a,b)=>b.area-a.area);
    const reach = Math.max(0,...skeleton.edges.flatMap(e=>e.w ? e.quads.flat().map(p=>dot(e.n,p)-e.c) : []));
    const solidOf = (bottom: number,eave: number) => {
      const {points,faces} = skeletonMesh(skeleton,bottom,eave,tan,g.triangulate);
      try {
        return g.mesh(points,faces);
      } catch {
        // Fallback for a wavefront that did not close into one surface:
        // the same faces as prisms under their planes, joined by booleans.
        return g.union(skeleton.edges.filter(e=>e.w && e.quads.length).map(e=>{
          const slope = tan/e.w, norm = Math.hypot(slope,1);
          return g.track(g.extrude(g.polygons(e.quads),reach*tan+eave-bottom+4,bottom)
            .trimByPlane([slope*e.n[0]/norm,slope*e.n[1]/norm,-1/norm],(slope*e.c-eave)/norm));
        }));
      }
    };
    const shell = solidOf(floor,low);
    if (roofRelief==='tile' || roofRelief==='metal') {
      relief = {edges:skeleton.edges,eave:low,tan};
    }
    // The hollow is the same surface lowered by the vertical thickness.
    cavities.push(keepWall(solidOf(floor-3,floor)));
    pieces.push(g.subtract(shell,cavities[0]));
    outer.push(shell);
  }
  // A perimeter shoulder joins the shell to its continuous locating lip.
  const inner = g.intersect(g.offset(shape,-(env.wall+gap),'Round'),g.offset(g.offset(storeyShape,-env.wall),-gap));
  const collar = g.subtract(inner,g.offset(inner,-1.6));
  const shoulder = g.subtract(eaveBrim,g.offset(inner,-1.6));
  const depth = LIP_DEPTH;
  // An outer skirt along the eave reaches as low as the lip, so the roof
  // stands level on the print bed instead of leaving the eave overhanging.
  const skirt = g.subtract(eaveBrim,g.offset(storeyShape,gap,'Round'));
  const shoulderSolid = g.union([g.extrude(shoulder,SKIN,floor),g.extrude(skirt,depth+gap+SKIN,top-depth)]);
  // Beside the storey above no lower wall carries the shoulder, so the lip
  // fills it out to the wall reservation: printed standing on the lip, the
  // roof keeps no ledge hanging over the bed along that wall.
  const seatPlan = area.upperShape ?
    g.union2([collar,g.intersect(shoulder,g.offset(g.offset(storeyShape,-env.wall),-gap))]) : collar;
  const seat = g.extrude(seatPlan,depth+gap+.2,top-depth);
  const solid = reserve(g.union([...pieces,seat,shoulderSolid]));
  const outerSolid = reserve(g.union([...outer,shoulderSolid]));
  const cavity = g.union(cavities);
  const seatClearance = area.upperShape ?
    g.extrude(g.offset(seatPlan,gap),depth+gap+.05,top-depth-gap) : undefined;
  const groups = wingGroups.length ? wingGroups : [flatGroup(area.groups?.[0]?.region??0,region)];
  const components = g.components(solid);
  const printable = components.filter(part=>part.volume()>1e-5);
  if (printable.length===1) return [{
    solid:components.every(part=>Math.abs(part.volume())>1e-5) ? solid :
      g.compose(components.filter(part=>Math.abs(part.volume())>1e-5)),cells:[...region],outer:outerSolid,cavity,anchors,gables,relief,groups,eaveSides,seatClearance
  }];
  return printable.flatMap(part=>{
    const plan = g.track(part.project());
    const cells = grid ? [...region].filter(id=>g.intersect(plan,g.section(grid.cells[id].poly)).area()>1) : [];
    // No removable piece should consist solely of a clipped overhang.
    if (region.size && !cells.length) return [];
    const bounds = part.boundingBox();
    const mask = g.extrude(plan,bounds.max[2]-bounds.min[2]+3,bounds.min[2]-3);
    const rings = plan.toPolygons();
    const onPiece = (point: {x: number; y: number}) => {
      const inside = rings.reduce((winding,ring)=>
        winding+(pointInPoly([point.x,point.y],ring) ? Math.sign(ringArea(ring)) : 0),0);
      return inside!==0;
    };
    return [{
      solid:part,cells,outer:g.intersect(outerSolid,mask),cavity:g.intersect(cavity,mask),
      anchors:anchors.filter(onPiece),gables:gables.filter(onPiece),relief,groups,eaveSides,seatClearance
    }];
  });
}

export const pitched: RoofProvider = {
  id:'pitched',
  accepts:(area,{grid})=>!!(grid && area.cells && area.groups?.length && area.groups.every(isPitched)),
  build:(area,env)=>area.groups?.length && env.grid ? buildRoof(area,env,area.groups) : []
};
export const veranda: RoofProvider = {
  id:'veranda',
  accepts:()=>true,
  build:(area,env)=>buildRoof(area,env,[])
};
export const roofProviders: readonly RoofProvider[] = [pitched,veranda];

export function buildRoofs(area: RoofArea, env: RoofEnv, providers = roofProviders) {
  for (const provider of providers) {
    if (provider.accepts(area,env)) return {provider,parts:provider.build(area,env)};
  }
  return {provider:undefined,parts:[]};
}

function markWallEdges(rings: number[][][], sides: number[][][]) {
  const marked = rings.map(ring=>ring.flatMap((a,i)=>{
    const b = ring[(i+1)%ring.length], d = [b[0]-a[0],b[1]-a[1]];
    const length = Math.hypot(...d);
    const intervals = sides.flatMap(([start,end])=>{
      const off = (p: number[]) => ((p[0]-a[0])*d[1]-(p[1]-a[1])*d[0])/length;
      if (Math.abs(off(start))>.005 || Math.abs(off(end))>.005) return [];
      const project = (p: number[]) => ((p[0]-a[0])*d[0]+(p[1]-a[1])*d[1])/length;
      const [min,max] = [project(start),project(end)].sort((left,right)=>left-right);
      const from = Math.max(0,min), to = Math.min(length,max);
      return to-from>.005 ? [[from,to]] : [];
    });
    const offsets = [0,...intervals.flat(),length].sort((left,right)=>left-right);
    return offsets.slice(0,-1).flatMap((from,j)=>{
      const to = offsets[j+1];
      if (to-from<1e-7) return [];
      const middle = (from+to)/2;
      const kind = intervals.some(([min,max])=>middle>=min && middle<=max) ? 'wall' as const : 'free' as const;
      return [{point:[a[0]+d[0]*(from/length),a[1]+d[1]*(from/length)],kind}];
    });
  }));
  return {outline:marked.map(ring=>ring.map(edge=>edge.point)),edges:marked.map(ring=>ring.map(edge=>edge.kind))};
}

export function buildStoreyRoofs(storey: Storey, next: Storey | undefined, env: RoofEnv & {grid: Grid}, radius: number, corniceProfile: string, providers = roofProviders) {
  const {g,grid,gap,cornice} = env;
  const groups = [...storey.groups];
  const roofs: RoofPart[] = [];
  let solid = storey.solid;
  let nextSolid = next?.solid;
  for (const [index,cells] of storey.regions.entries()) {
    const {shape,closed} = groupContour(g,grid,cells,radius);
    const wallSides = [...cells].flatMap(id=>grid.cells[id].neighbors.flatMap((peer,side)=>{
      if (peer===null || !next?.cells.has(peer)) return [];
      const {poly} = grid.cells[id];
      return [[poly[side],poly[(side+1)%4]]];
    }));
    const {outline,edges} = markWallEdges(shape.toPolygons(),wallSides);
    const area: RoofArea = {outline,edges,closed,cells,occupied:storey.cells,floor:storey.top+gap,
      slots:storey.slots,groups:groups.filter(group=>group.region===index),
      storeyShape:storey.shape,upperShape:next?.shape};
    const {parts} = buildRoofs(area,env,providers);
    const metadata = parts[0];
    if (metadata?.groups || !parts.length) {
      const first = groups.findIndex(group=>group.region===index);
      if (first>=0) groups.splice(first,area.groups?.length??0,...(metadata?.groups??[]));
    }
    if (metadata?.seatClearance) solid = g.subtract(solid,metadata.seatClearance);
    roofs.push(...parts);
  }
  if (next && roofs.length) {
    const covered = new Set(roofs.flatMap(part=>part.cells));
    const approach = g.offset(g.footprint([...storey.exposed].filter(id=>covered.has(id))),cornice+.2,'Round');
    const support = g.intersect(next.band,approach);
    nextSolid = g.union([next.solid,g.extrude(support,4.02,storey.top-4),
      ...wallCornice(g,next.shape,next.inside,storey.top,gap,corniceProfile,approach)]);
  }
  return {groups,roofs,solid,nextSolid};
}
