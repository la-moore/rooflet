import {createNoise2D} from 'simplex-noise';

function seededRandom(seed: number) {
  let state = seed;
  return () => {
    state = (state+0x6d2b79f5)|0;
    let value = Math.imul(state^(state>>>15),1|state);
    value ^= value+Math.imul(value^(value>>>7),61|value);
    return ((value^(value>>>14))>>>0)/4294967296;
  };
}

const edgeKey = (a: number,b: number) => a<b ? `${a}_${b}` : `${b}_${a}`;
const next = <T>(poly: T[],i: number) => poly[(i+1)%poly.length];

function relax(vertices: number[][],quads: number[][],fixed: Set<number>,targetRadius: number,iterations: number) {
  for (let iteration=0;iteration<iterations;iteration++) {
    const force = vertices.map(()=>[0,0]);
    for (const quad of quads) {
      const [a,b,c,d] = quad.map(id=>vertices[id]);
      const [cx,cy] = center([a,b,c,d]);
      // Rotate the corners back into the first quadrant before averaging the shape.
      const vx = (a[0]+b[1]-c[0]-d[1])/4;
      const vy = (a[1]-b[0]-c[1]+d[0])/4;
      const scale = .7+.3*targetRadius/Math.hypot(vx,vy);
      const x = vx*scale, y = vy*scale;
      const target = [[x,y],[-y,x],[-x,-y],[y,-x]];
      quad.forEach((id,i)=>{
        force[id][0] += cx+target[i][0]-vertices[id][0];
        force[id][1] += cy+target[i][1]-vertices[id][1];
      });
    }
    vertices.forEach((point,id)=>{
      if (fixed.has(id)) return;
      point[0] += force[id][0]*.25;
      point[1] += force[id][1]*.25;
    });
  }
}

function generateQuads(radius: number,spacing: number,seed: number,iterations: number,repairEdges=false) {
  const random = seededRandom(seed);
  const vertices: number[][] = [], index = new Map<string, number>();
  function vertex(key: string,point: number[]) {
    if (!index.has(key)) {
      index.set(key,vertices.length);
      vertices.push(point);
    }
    return index.get(key)!;
  }

  const triangles: number[][] = [];
  const inHex = (q: number,r: number) => Math.abs(q)<=radius && Math.abs(r)<=radius && Math.abs(q+r)<=radius;
  const lattice = (q: number,r: number) => vertex(`h${q},${r}`,[spacing*(q+r/2),spacing*r*Math.sqrt(3)/2]);
  for (let q=-radius;q<=radius;q++) for (let r=-radius;r<=radius;r++) {
    const up = [[q,r],[q+1,r],[q,r+1]];
    const down = [[q+1,r],[q+1,r+1],[q,r+1]];
    for (const triangle of [up,down]) {
      if (triangle.every(([q,r])=>inHex(q,r))) triangles.push(triangle.map(([q,r])=>lattice(q,r)));
    }
  }

  const edges = new Map<string, number[]>();
  triangles.forEach((triangle,id)=>triangle.forEach((a,i)=>{
    const key = edgeKey(a,next(triangle,i));
    if (!edges.has(key)) edges.set(key,[]);
    edges.get(key)!.push(id);
  }));
  const order = triangles.map((_,i)=>i);
  for (let i=order.length-1;i>0;i--) {
    const j = Math.floor(random()*(i+1));
    [order[i],order[j]] = [order[j],order[i]];
  }
  const used = new Set<number>(), polygons: number[][] = [];
  for (const id of order) {
    if (used.has(id)) continue;
    used.add(id);
    const triangle = triangles[id];
    const options = triangle.flatMap((a,i)=>edges.get(edgeKey(a,next(triangle,i)))!
      .filter(peer=>!used.has(peer)).map(peer=>[i,peer]));
    if (!options.length || random()<.08) {
      polygons.push(triangle);
      continue;
    }
    const [side,peer] = options[Math.floor(random()*options.length)];
    const b = triangle[side], c = next(triangle,side);
    const a = triangle[(side+2)%3], d = triangles[peer].find(id=>id!==b && id!==c)!;
    used.add(peer);
    polygons.push([a,b,d,c]);
  }

  const quads = polygons.flatMap((polygon,id)=>{
    const average = (axis: number) => polygon.reduce((sum,id)=>sum+vertices[id][axis],0)/polygon.length;
    const central = vertex(`c${id}`,[average(0),average(1)]);
    const mids = polygon.map((a,i)=>{
      const b = next(polygon,i);
      return vertex('m'+edgeKey(a,b),midpoint(vertices[a],vertices[b]));
    });
    return polygon.map((a,i)=>[a,mids[i],central,mids[(i+polygon.length-1)%polygon.length]]);
  });

  const uses = new Map<string, number>();
  for (const quad of quads) quad.forEach((id,i)=>{
    const key = edgeKey(id,next(quad,i));
    uses.set(key,(uses.get(key)??0)+1);
  });
  const fixed = new Set<number>();
  for (const [key,count] of uses) {
    if (count===1) for (const id of key.split('_')) fixed.add(Number(id));
  }
  const area = 1.5*Math.sqrt(3)*(spacing*radius)**2;
  relax(vertices,quads,fixed,Math.sqrt(area/(2*quads.length)),iterations);
  if (repairEdges) {
    const edges = [...uses.keys()].map(key=>key.split('_').map(Number));
    for (let iteration=0;iteration<120;iteration++) {
      for (const [a,b] of edges) {
        const [ax,ay] = vertices[a], [bx,by] = vertices[b];
        const distance = Math.hypot(bx-ax,by-ay);
        if (distance>=MIN_EDGE+.1 || distance===0) continue;
        const correction = (MIN_EDGE+.1-distance)/distance/2;
        const dx = (bx-ax)*correction, dy = (by-ay)*correction;
        if (!fixed.has(a)) vertices[a] = [ax-dx,ay-dy];
        if (!fixed.has(b)) vertices[b] = [bx+dx,by+dy];
      }
    }
  }
  return quads.map(quad=>quad.map(id=>vertices[id]));
}

export function pointInPoly([x,y]: number[],poly: number[][]) {
  let inside = false;
  for (let i=0,j=poly.length-1;i<poly.length;j=i++) {
    const [xi,yi] = poly[i], [xj,yj] = poly[j];
    if ((yi>y)!==(yj>y) && x<(xj-xi)*(y-yi)/(yj-yi)+xi) inside = !inside;
  }
  return inside;
}

export const MIN_EDGE = 18;
export const MAX_CELLS = 24;
export const MAX_LEVEL = 3;
export const cellKey = (id: number,level=0) => level ? `${id},${level}` : String(id);
export const midpoint = (a: number[],b: number[]) => [(a[0]+b[0])/2,(a[1]+b[1])/2];
export const cross = (a: number[],b: number[],c: number[]) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
export const center = (poly: number[][]) => midpoint(midpoint(poly[0],poly[2]),midpoint(poly[1],poly[3]));

function makeGrid(id: string, seed: number | null, polygons: number[][][]) {
  const cells = polygons.map((poly,id)=>({id,poly,neighbors:Array<number | null>(4).fill(null)}));
  const edges = new Map<string, {cell: typeof cells[number]; side: number}>();
  for (const cell of cells) {
    for (const [side,a] of cell.poly.entries()) {
      const b = cell.poly[(side+1)%4];
      const peer = edges.get(`${b};${a}`);
      if (peer) {
        cell.neighbors[side] = peer.cell.id;
        peer.cell.neighbors[peer.side] = cell.id;
      } else {
        edges.set(`${a};${b}`,{cell,side});
      }
    }
  }
  const vertices = polygons.flat();
  const bounds = {
    min:[0,1].map(axis=>Math.min(...vertices.map(p=>p[axis]))),
    max:[0,1].map(axis=>Math.max(...vertices.map(p=>p[axis])))
  };
  return {id,seed,cells,bounds};
}

export type Grid = ReturnType<typeof makeGrid>;

export function squareGrid(n=7) {
  const polygons = [];
  for (let y=0;y<n;y++) for (let x=0;x<n;x++) {
    polygons.push([[x,y],[x+1,y],[x+1,y+1],[x,y+1]].map(p=>p.map(v=>(v-Math.floor(n/2))*32)));
  }
  return makeGrid(`square:${n}`,null,polygons);
}

// Noise-warped lattice: wavelength and amplitude are in mean cell sizes.
const WARP_WAVELENGTH = 6;
const WARP_AMPLITUDE = .8;
// Distance from the bed edge, in cells, over which the normal shift fades in.
const WARP_EDGE_FADE = 3;
const WARP_ATTEMPTS = 24;
// Shape limits that keep every cell close to a usable rectangle.
const MIN_CORNER = 62*Math.PI/180;
const MIN_SPAN = .76;

function cellQuality(poly: number[][],dx: number,dy: number) {
  const span = (a: number,b: number) => Math.hypot(...[0,1].map(axis=>
    (poly[a][axis]+poly[(a+1)%4][axis]-poly[b][axis]-poly[(b+1)%4][axis])/2));
  if (span(0,2)<MIN_SPAN*dy || span(1,3)<MIN_SPAN*dx) return false;
  return poly.every((b,i)=>{
    const a = poly[(i+3)%4], c = next(poly,i);
    const u = [a[0]-b[0],a[1]-b[1]], v = [c[0]-b[0],c[1]-b[1]];
    const corner = Math.atan2(u[0]*v[1]-u[1]*v[0],u[0]*v[0]+u[1]*v[1]);
    // Clockwise in (u,v) means convex for counter-clockwise cells.
    return cross(b,c,poly[(i+2)%4])>0 && Math.hypot(v[0],v[1])>=MIN_EDGE
      && -corner>=MIN_CORNER && -corner<=Math.PI-MIN_CORNER;
  });
}

export function rectangularGrid({width,depth,columns,rows,seed,curvature=1}: {width: number; depth: number; columns: number; rows: number; seed: number; curvature?: number}) {
  const dx=width/columns, dy=depth/rows, unit=(dx+dy)/2;
  const base=(row: number,col: number)=>[
    col===columns?width/2:col*dx-width/2,
    row===rows?depth/2:row*dy-depth/2
  ];
  // Normal shift fades out towards the bed edge; boundary vertices slide along it.
  const fade=(index: number,count: number)=>Math.sin(Math.PI/2*Math.min(1,Math.min(index,count-index)/WARP_EDGE_FADE));

  function warp(attempt: number) {
    const random=seededRandom((seed+Math.imul(attempt,0x9e3779b9))>>>0);
    const noiseX=createNoise2D(random), noiseY=createNoise2D(random);
    return Array.from({length:rows+1},(_,row)=>Array.from({length:columns+1},(_,col)=>{
      const [x,y]=base(row,col);
      const px=x/(unit*WARP_WAVELENGTH), py=y/(unit*WARP_WAVELENGTH);
      return [
        WARP_AMPLITUDE*dx*fade(col,columns)*noiseX(px,py),
        WARP_AMPLITUDE*dy*fade(row,rows)*noiseY(px,py)
      ];
    }));
  }
  function polygonsAt(shifts: number[][][],scale: number) {
    const vertices=shifts.map((rowShifts,row)=>rowShifts.map(([sx,sy],col)=>{
      const [x,y]=base(row,col);
      return [x+scale*sx,y+scale*sy];
    }));
    const polygons: number[][][] = [];
    for (let row=0;row<rows;row++) for (let col=0;col<columns;col++) {
      polygons.push([vertices[row][col],vertices[row][col+1],vertices[row+1][col+1],vertices[row+1][col]]);
    }
    return polygons;
  }

  // Try several noise fields at full strength, then weaken the warp until every cell is well shaped.
  let shifts=warp(0), scale=0;
  search: for (let amplitude=1;amplitude>.05;amplitude*=.8) {
    for (let attempt=0;attempt<WARP_ATTEMPTS;attempt++) {
      const candidate=warp(attempt);
      if (polygonsAt(candidate,amplitude).every(poly=>cellQuality(poly,dx,dy))) {
        shifts=candidate;
        scale=amplitude;
        break search;
      }
    }
  }
  const polygons=polygonsAt(shifts,scale*curvature);
  const id=`rectangular:${width}:${depth}:${columns}:${rows}:${seed}`;
  return makeGrid(curvature===1?id:`${id}:${curvature}`,seed,polygons);
}

export function irregularGrid({radius=3,spacing=64,seed=1}={}) {
  if (!Number.isInteger(radius) || radius<1 || !Number.isFinite(spacing) || spacing<2*MIN_EDGE) {
    throw new RangeError('Grid requires a positive radius and spacing of at least twice MIN_EDGE');
  }
  for (let attempt=0;attempt<144;attempt++) {
    const candidate = (seed+Math.imul(attempt,0x9e3779b9))>>>0;
    const polygons = generateQuads(radius,spacing,candidate,220,attempt>=128);
    if (polygons.every(poly=>poly.every((a,i)=>{
      const b=poly[(i+1)%4];
      return cross(a,b,poly[(i+2)%4])>0 && Math.hypot(b[0]-a[0],b[1]-a[1])>=MIN_EDGE;
    }))) return makeGrid(`irregular:${radius}:${spacing}:${seed}`,seed,polygons);
  }
  throw new RangeError('Could not generate a convex grid with the required minimum edge length');
}

export function nearestCell(grid: Grid,point: number[],ids: Iterable<number> = grid.cells.keys()) {
  let nearest: number | null = null, distance = Infinity;
  for (const id of ids) {
    const poly = grid.cells[id].poly;
    if (pointInPoly(point,poly)) return id;
    for (const [i,a] of poly.entries()) {
      const b = poly[(i+1)%4], dx = b[0]-a[0], dy = b[1]-a[1];
      const t = Math.min(1,Math.max(0,((point[0]-a[0])*dx+(point[1]-a[1])*dy)/(dx*dx+dy*dy)));
      const d = Math.hypot(point[0]-a[0]-t*dx,point[1]-a[1]-t*dy);
      if (d<distance) { nearest=id; distance=d; }
    }
  }
  return nearest;
}
