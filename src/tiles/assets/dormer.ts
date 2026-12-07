import type {Manifold} from 'manifold-3d';
import type {Anchor, Roof} from '../../gen/pipeline.ts';
import {faceRecess, glassThickness, minRailWidth, type BuildBase} from './common.ts';

// The dormer is one solid piece printed face-down on its front: the gable wall,
// hood and window all start in the front plane, and the body is a prism along
// the print direction. Everything that ends it faces away from the bed: the
// roof plane below, a sloping hip that sinks the rear into the roof, and the
// locating peg whose front is cut back at 45 degrees.
export function dormer({g,anchor,gap,seatGap=gap,windowGlazing=false}: BuildBase & {anchor: Anchor; roof?: Roof}) {
 const {cube,subtract,union} = g;
 const {x,y,z,dx,dy} = anchor;
 const slope = Math.hypot(dx,dy);
 const angle = Math.atan2(-dx,dy)*180/Math.PI;
 const align = (solid: Manifold) => g.move(g.turn(solid,0,0,angle),x,y,z);
 // Keep the half-space a*y+b*z >= offset (local y points uphill, z up).
 const keep = (solid: Manifold,a: number,b: number,offset: number) => {
  const length = Math.hypot(a,b);
  return g.track(solid.trimByPlane([0,a/length,b/length],offset/length));
 };
 // Above (or below) the main roof plane z = slope*y, shifted by `height`.
 const above = (solid: Manifold,height: number) => keep(solid,-slope,1,height);
 const below = (solid: Manifold,height: number) => keep(solid,slope,-1,-height);
 const front = -4.8, rearStart = 1, rearEnd = 7, ridge = 10.1;
 // Gable wall with the hood's eaves, in the front plane (x, z).
 const profile = g.union2([
  g.section([[-5,-12],[5,-12],[5,5.2],[0,8.7],[-5,5.2]]),
  g.section([[-5.8,4.6],[0,8.7],[5.8,4.6],[5.8,6],[0,ridge],[-5.8,6]])
 ]);
 const prism = g.move(g.turn(g.extrude(profile,rearEnd+1-front),90,0,0),0,rearEnd+1,0);
 // The hip descends from the ridge to meet the roof plane by rearEnd.
 const fall = Math.max(0,(ridge-slope*rearEnd)/(rearEnd-rearStart));
 const hipped = keep(prism,-fall,-1,-(ridge+fall*rearStart));
 const windowZ = 2.2, paneW = 7, paneH = 5.2;
 const pocketDepth = windowGlazing ? faceRecess+glassThickness : 1.5;
 const pocket = cube(paneW,pocketDepth+1,paneH,0,front+(pocketDepth-1)/2,windowZ);
 // Open windows keep their glazing bars in the front plane; the pocket floor bridges between them.
 const bars = windowGlazing ? [] : [
  cube(minRailWidth,pocketDepth,paneH,0,front+pocketDepth/2,windowZ),
  cube(paneW,pocketDepth,minRailWidth,0,front+pocketDepth/2,windowZ)
 ];
 const glass = windowGlazing
  ? cube(paneW-2*seatGap,glassThickness,paneH-2*seatGap,0,front+faceRecess+glassThickness/2,windowZ) : undefined;
 const shell = union([subtract(hipped,pocket),...bars]);
 // Keep the seating surface clear of rounding errors in the roof mesh.
 const body = above(shell,.00002);
 const seat = below(above(shell,-.01),-.005);
 // Peg: 3.5 mm into the roof, its front face sloping back at 45 degrees from the
 // front edge of the hole so it grows out of the base without overhang.
 const pegDepth = 3.5, pegY = 2;
 const peg = keep(below(above(cube(5,2*pegY,24),-pegDepth),gap+1),1,1,-(pegY-.1)-pegY*slope);
 const cutter = below(cube(5+2*gap,2*pegY+2*gap,24),gap+1.1);
 const solid = union([body,peg]);
 return {solid:align(solid),cutter:align(cutter),seat:align(seat),glass:glass && align(glass)};
}

// Plan outline of a roof insert, relative to its anchor: the chimney cap
// is axis aligned; the dormer turns with the slope (local y points uphill).
export function roofFootprint(kind: 'chimney' | 'dormer',{dx,dy}: Pick<Anchor,'dx' | 'dy'>) {
 if (kind==='chimney') return [[-5.2,-5.2],[5.2,-5.2],[5.2,5.2],[-5.2,5.2]];
 const angle = Math.atan2(-dx,dy), cos = Math.cos(angle), sin = Math.sin(angle);
 return [[-5.8,-4.8],[5.8,-4.8],[5.8,7],[-5.8,7]].map(([x,y])=>[x*cos-y*sin,x*sin+y*cos]);
}
