import type {CrossSection} from 'manifold-3d';
import type {Geometry} from '../solid.ts';
import type {straightSkeleton} from '../skeleton.ts';
import {ringArea} from '../skeleton.ts';

type RoofEdge = ReturnType<typeof straightSkeleton>['edges'][number];

const DEPTH = .5;
const ABOVE = .15;
// Overlap neighboring masks slightly so rounding cannot leave a seam.
const FACE_OVERLAP = .01;
const TILE_ALIGNMENT = Math.SQRT1_2;
const dot = ([x,y]: number[],[u,v]: number[]) => x*u+y*v;

function tileCutter(g: Geometry,face: CrossSection,minU: number,minV: number,maxU: number,maxV: number,slope: number) {
  const width = 7;
  const scale = Math.hypot(1,slope);
  const rowHeight = 5/scale, bow = 1.55/scale;
  const joint = .65;
  const steps = 12;
  const profile = [[-.65/scale,ABOVE],[.1/scale,-DEPTH],[.38/scale,ABOVE]];
  const courses = [], joints = [];
  for (let row=Math.floor((minV-bow)/rowHeight); row*rowHeight<maxV+1; row++) {
    const v = row*rowHeight;
    const offset = row%2 ? width/2 : 0;
    const start = Math.floor((minU-offset-joint)/width)*width+offset;
    const count = Math.ceil((maxU+joint-start)/width);
    const points = [], faces = [[0,2,1]];
    // Sweep the bevel along the rounded lower edge of each tile.
    for (let step=0; step<=count*steps; step++) {
      const phase = step/steps;
      const u = start+width*phase;
      const nose = v+bow*(1+Math.cos(2*Math.PI*phase))/2;
      for (const [along,z] of profile) points.push([u,nose+along,z]);
      if (!step) continue;
      const from = (step-1)*3, to = step*3;
      for (let side=0; side<3; side++) {
        const next = (side+1)%3;
        faces.push([from+side,from+next,to+next],[from+side,to+next,to+side]);
      }
    }
    const last = points.length-3;
    faces.push([last,last+1,last+2]);
    courses.push(g.mesh(points,faces));
    for (let u=start; u<=maxU+joint/2; u+=width) {
      const left = u-joint/2, right = u+joint/2;
      const bottom = v+bow-.2, top = v+rowHeight+.15;
      joints.push([[left,bottom],[right,bottom],[right,top],[left,top]]);
    }
  }
  const seams = g.extrude(g.intersect(face,g.polygons(joints)),.4+ABOVE,-.4);
  const mask = g.extrude(face,DEPTH+2*ABOVE,-DEPTH-ABOVE);
  return g.union([g.intersect(g.union(courses),mask),seams]);
}

function metalCutter(g: Geometry,face: CrossSection,minU: number,minV: number,maxU: number,maxV: number) {
  const period = 3.4;
  const start = Math.floor(minU/period)*period;
  const count = Math.ceil((maxU-start)/period);
  const steps = 12;
  const profile = [[start,-ABOVE],[start+count*period,-ABOVE]];
  // Sample the rounded waves across the sheet, then sweep them uphill.
  for (let step=count*steps; step>=0; step--) {
    const phase = step/steps;
    profile.push([start+period*phase,DEPTH*(1-Math.cos(2*Math.PI*phase))/2]);
  }
  const sweep = g.extrude(g.section(profile),maxV-minV,minV);
  const cutter = g.track(sweep.warp(point=>{
    const [,depth,along] = point;
    point[1] = along;
    point[2] = -depth;
  }));
  return g.intersect(cutter,g.extrude(face,DEPTH+2*ABOVE,-DEPTH-ABOVE));
}

export function roofReliefReferences(edges: RoofEdge[],style?: string) {
  const length = ({a,b}: RoofEdge) => Math.hypot(b[0]-a[0],b[1]-a[1]);
  const ordered = edges.filter(edge=>edge.w && edge.quads.length).sort((a,b)=>length(b)-length(a));
  if (style==='metal') return ordered.slice(0,1);
  const references: RoofEdge[] = [];
  for (const edge of ordered) {
    if (!references.some(ref=>Math.abs(dot(edge.u,ref.u))>=TILE_ALIGNMENT)) references.push(edge);
  }
  return references;
}

export function roofReliefCuts(g: Geometry,edges: RoofEdge[],style: string | undefined,eave: number,tan: number,references=roofReliefReferences(edges,style)) {
  if (style!=='tile' && style!=='metal') return [];
  const tile = style==='tile';
  const cuts = [];
  for (const edge of edges) {
    const {w,quads} = edge;
    if (!w || !quads.length) continue;
    const reference = tile ?
      references.find(ref=>Math.abs(dot(edge.u,ref.u))>=TILE_ALIGNMENT) ?? edge : references[0] ?? edge;
    const {a} = reference;
    const direction = tile && dot(reference.u,edge.u)<0 ? -1 : 1;
    const u = reference.u.map(component=>component*direction);
    // Every tile course uses the same rise above the eave as it crosses a fold.
    // Metal uses one planar wavelength and phase across all roof pieces.
    const n = tile ? edge.n.map(component=>component/w) : reference.n;
    const offset = tile ? dot([edge.a[0]-a[0],edge.a[1]-a[1]],n) : 0;
    const determinant = u[0]*n[1]-u[1]*n[0];
    const rings = quads.map(quad=>{
      const ring = quad.map(([x,y])=>{
        const relative = [x-a[0],y-a[1]];
        return [dot(relative,u),dot(relative,n)-offset];
      });
      return ringArea(ring)<0 ? ring.reverse() : ring;
    });
    const face = g.offset(g.polygons(rings),FACE_OVERLAP);
    if (face.isEmpty()) continue;
    const {min:[minU,minV],max:[maxU,maxV]} = face.bounds();
    const cutter = tile ? tileCutter(g,face,minU,minV,maxU,maxV,tan) :
      metalCutter(g,face,minU,minV,maxU,maxV);
    if (cutter.isEmpty()) continue;
    cuts.push(g.track(cutter.warp(point=>{
      const [across,along,z] = point;
      const v = along+offset;
      point[0] = a[0]+(across*n[1]-v*u[1])/determinant;
      point[1] = a[1]+(v*u[0]-across*n[0])/determinant;
      const rise = dot([point[0]-edge.a[0],point[1]-edge.a[1]],edge.n)/w;
      point[2] = eave+tan*rise+z;
    })));
  }
  return cuts;
}
