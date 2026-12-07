import type {CrossSection, Manifold} from 'manifold-3d';
import type {Geometry} from '../solid.ts';

const DEPTH = .4;
const OUTSIDE = .1;
const JOINT_MARGIN = 1.7;
const STONE_COURSES = [4.4, 5.8, 3.9, 5.2];

function courseGroove(g: Geometry,edges: {a: number[]; tx: number; ty: number}[],profile: number[][]) {
  const points = [];
  const faces = [];
  for (const [i,{a,tx,ty}] of edges.entries()) {
    const prev = edges[(i+edges.length-1)%edges.length];
    // Adjacent faces share a miter so the groove keeps its depth across corners.
    const divisor = 1+tx*prev.tx+ty*prev.ty;
    const mx = (ty+prev.ty)/divisor;
    const my = -(tx+prev.tx)/divisor;
    for (const [z,out] of profile) points.push([a[0]+out*mx,a[1]+out*my,z]);
    const next = (i+1)%edges.length;
    for (let j=0;j<3;j++) {
      const k = (j+1)%3;
      faces.push([3*i+j,3*i+k,3*next+k],[3*i+j,3*next+k,3*next+j]);
    }
  }
  return g.mesh(points,faces);
}

function random(seed: number) {
  let state = seed>>>0;
  return () => {
    state = state+0x6D2B79F5>>>0;
    let t = state;
    t = Math.imul(t^t>>>15,t|1);
    t ^= t+Math.imul(t^t>>>7,t|61);
    return ((t^t>>>14)>>>0)/4294967296;
  };
}

type Edge = {a: number[]; length: number; tx: number; ty: number};

// A straight joint between two points of one wall face, (u, z) in face coordinates.
function jointCut(g: Geometry,profile: CrossSection,{a,tx,ty}: Edge,u0: number,z0: number,u1: number,z1: number,extend: number) {
  const span = Math.hypot(u1-u0,z1-z0);
  const du = (u1-u0)/span, dz = (z1-z0)/span;
  return g.track(g.extrude(profile,span+2*extend).warp(point=>{
    const [across,out,along] = point;
    const x = u0+(along-extend)*du-across*dz;
    point[0] = a[0]+x*tx+out*ty;
    point[1] = a[1]+x*ty-out*tx;
    point[2] = z0+(along-extend)*dz+across*du;
  }));
}

const TOOL_SIDES = 10;

// Rubble masonry: wavy bed joints and crooked head joints, all reproducible from the outline.
// Every joint is a polyline on the wall surface, engraved by a 45° conical tool: each segment
// is the hull of the tool at both ends, so bends and junctions stay clean.
function stoneCuts(g: Geometry,shape: CrossSection,bottom: number,top: number,triangle: number[][],depth: number,width: number,boundaryCuts?: Manifold[]) {
  const count = Math.round((top-bottom)/5);
  if (count < 1) return [];
  const heights = Array.from({length:count},(_,i)=>STONE_COURSES[i%STONE_COURSES.length]);
  const scale = (top-bottom)/heights.reduce((sum,height)=>sum+height,0);
  const levels = [bottom];
  for (const height of heights) levels.push(levels.at(-1)!+height*scale);
  levels[count] = top;
  const cuts: Manifold[] = [];

  for (const [index,contour] of shape.toPolygons().entries()) {
    const edges: Edge[] = contour.map((a,i)=>{
      const b = contour[(i+1)%contour.length];
      const length = Math.hypot(b[0]-a[0],b[1]-a[1]);
      return {a,length,tx:(b[0]-a[0])/length,ty:(b[1]-a[1])/length};
    });
    const starts = edges.map((_,i)=>edges.slice(0,i).reduce((sum,edge)=>sum+edge.length,0));
    const perimeter = starts.at(-1)!+edges.at(-1)!.length;
    const rand = random(Math.round(perimeter*1000)^Math.round(bottom*7919)^index*104729);
    const between = (min: number,max: number) => min+(max-min)*rand();

    if (boundaryCuts) boundaryCuts.push(g.move(courseGroove(g,edges,triangle),0,0,top));

    // The tool at a point of the outline: on a corner it follows the miter of both faces.
    const tool = (i: number,u: number,z: number) => {
      const edge = edges[i];
      let nx = edge.ty, ny = -edge.tx;
      if (u < 1e-6) {
        const prev = edges[(i+edges.length-1)%edges.length];
        const divisor = 1+edge.tx*prev.tx+edge.ty*prev.ty;
        nx = (edge.ty+prev.ty)/divisor;
        ny = -(edge.tx+prev.tx)/divisor;
      }
      const x = edge.a[0]+u*edge.tx, y = edge.a[1]+u*edge.ty;
      const length = Math.hypot(nx,ny);
      const sx = -ny/length, sy = nx/length;
      const points = [[x-nx*depth,y-ny*depth,z]];
      for (let k=0; k<TOOL_SIDES; k++) {
        const angle = 2*Math.PI*k/TOOL_SIDES;
        const c = Math.cos(angle)*width, s = Math.sin(angle)*width;
        points.push([x+nx*OUTSIDE+sx*c,y+ny*OUTSIDE+sy*c,z+s]);
      }
      return points;
    };
    const engrave = (path: number[][][]) => {
      for (let k=1; k<path.length; k++) cuts.push(g.hull([...path[k-1],...path[k]]));
    };

    // Bed joints: knots every few millimetres with random height offsets.
    const beds: {s: number; z: number}[][] = [];
    for (let row=1; row<count; row++) {
      const amplitude = Math.min(.9,.2*Math.min(levels[row]-levels[row-1],levels[row+1]-levels[row]));
      const knots: {s: number; z: number}[] = [];
      for (let s=between(0,2); s<perimeter-2; s+=between(2.5,5)) knots.push({s,z:levels[row]+between(-amplitude,amplitude)});
      beds[row] = knots;
      const path: number[][][] = [];
      for (const [i,edge] of edges.entries()) {
        path.push(tool(i,0,bedHeight(knots,perimeter,starts[i])));
        for (const knot of knots) {
          const u = knot.s-starts[i];
          if (u>.3 && u<edge.length-.3) path.push(tool(i,u,knot.z));
        }
      }
      path.push(path[0]);
      engrave(path);
    }

    const bedAt = (row: number,s: number) => row<=0 ? levels[0] : row>=count ? levels[count] :
      bedHeight(beds[row],perimeter,s);
    // Head joints: irregular spacing, a lean and a kink partway up.
    for (let row=0; row<count; row++) {
      let s = between(1,6);
      while (s < perimeter) {
        const i = starts.findLastIndex(start=>start<=s);
        const edge = edges[i];
        const u0 = s-starts[i];
        const u1 = u0+between(-1.2,1.2);
        const um = (u0+u1)/2+between(-.8,.8);
        s += between(5,12);
        if (Math.min(u0,u1,um) < JOINT_MARGIN || Math.max(u0,u1,um) > edge.length-JOINT_MARGIN) continue;
        const z0 = bedAt(row,starts[i]+u0), z1 = bedAt(row+1,starts[i]+u1);
        const zm = z0+(z1-z0)*between(.35,.65);
        engrave([tool(i,u0,z0),tool(i,um,zm),tool(i,u1,z1)]);
      }
    }
  }
  return cuts;
}

function bedHeight(knots: {s: number; z: number}[],perimeter: number,s: number) {
  const next = knots.findIndex(knot=>knot.s>s);
  const after = next<0 ? {s:knots[0].s+perimeter,z:knots[0].z} : knots[next];
  const before = next>0 ? knots[next-1] : {s:knots.at(-1)!.s-perimeter,z:knots.at(-1)!.z};
  return before.z+(after.z-before.z)*(s-before.s)/(after.s-before.s);
}

export function wallReliefCuts(g: Geometry, shape: CrossSection, bottom: number, top: number, style: string | undefined, wall: number, boundaryCuts?: Manifold[]) {
  if (style !== 'brick' && style !== 'stone') return [];
  const depth = Math.min(DEPTH, wall/4);
  // The triangular profile widens by exactly 1 mm per mm of outward travel.
  const width = depth+OUTSIDE;
  const triangle = [[-width,OUTSIDE],[0,-depth],[width,OUTSIDE]];
  if (style === 'stone') return stoneCuts(g,shape,bottom,top,triangle,depth,width,boundaryCuts);
  const count = Math.round((top-bottom)/3.6);
  if (count < 1) return [];
  const profile = g.section(triangle);
  const rise = (top-bottom)/count;
  const cuts = [];

  for (const contour of shape.toPolygons()) {
    const edges: Edge[] = contour.map((a,index)=>{
      const b = contour[(index+1)%contour.length];
      const length = Math.hypot(b[0]-a[0],b[1]-a[1]);
      return {a,length,tx:(b[0]-a[0])/length,ty:(b[1]-a[1])/length};
    });
    const course = count>1 || boundaryCuts ? courseGroove(g,edges,triangle) : null;
    if (boundaryCuts) boundaryCuts.push(g.move(course!,0,0,top));

    for (let row=0; row<count; row++) {
      const z = bottom+row*rise;
      if (row) cuts.push(g.move(course!,0,0,z));
      let distance = row%2 ? 4 : 8, start = 0;
      for (const edge of edges) {
        const end = start+edge.length;
        for (; distance < end; distance += 8) {
          const u = distance-start;
          if (u < JOINT_MARGIN || u > edge.length-JOINT_MARGIN) continue;
          cuts.push(jointCut(g,profile,edge,u,z,u,z+rise,0));
        }
        start = end;
      }
    }
  }
  return cuts;
}
