import type {Manifold} from 'manifold-3d';
import type {Edge} from '../../gen/pipeline.ts';
import {faceRecess, frameDepth, glassLip, glassThickness, minPegWall, minRailWidth, type BuildBase} from './common.ts';

const skylightDiameter = 8;
export const skylightSize = [skylightDiameter,skylightDiameter];

export function skylight({g,gable,z,gap,seatGap=gap,windowGlazing=false}: BuildBase & {gable: Edge; z: number}) {
 const radius = skylightDiameter/2;
 const rim = radius+1;
 const opening = radius-minPegWall;
 const disc = (r: number,depth: number,y: number) => g.move(g.turn(g.extrude(g.circle(r,48),depth),-90,0,0),0,y-depth/2,0);
 const onGable = (solid: Manifold) => g.move(g.turn(solid,0,0,gable.angle),gable.x,gable.y,z);
 const peg = disc(radius,3.2,-1.4);
 const center = frameDepth/2;
 const openingCut = disc(opening,6,-1);
 const frame = disc(rim,frameDepth,center);
 const pocketBack = -4;
 const backing = windowGlazing
  ? g.subtract(g.union([peg,frame]),g.union([
   disc(opening,faceRecess-pocketBack,(faceRecess+pocketBack)/2),
   disc(opening-glassLip,6,-1)
  ]))
  : g.subtract(g.union([peg,frame]),openingCut);
 const railDepth = windowGlazing ? frameDepth-faceRecess : frameDepth;
 const railCenter = frameDepth-railDepth/2;
 const railSpan = 2*opening+.6;
 const rails = [
  g.cube(railSpan,railDepth,minRailWidth,0,railCenter,0),
  g.cube(minRailWidth,railDepth,railSpan,0,railCenter,0)
 ];
 return {
  solid:onGable(g.union([backing,...rails])),
  glass:windowGlazing ? onGable(disc(opening-seatGap,glassThickness,faceRecess-glassThickness/2)) : undefined,
  cutter:onGable(disc(radius+gap,5,-1)),
  peg:onGable(peg),
  seat:onGable(disc(rim,.2,-.5))
 };
}
