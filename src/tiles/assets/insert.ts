import type {CrossSection, Manifold} from 'manifold-3d';
import {FLOOR} from '../../gen/walls.ts';
import {archProfile, doorGlass, faceRecess, frameDepth, glassLip, glassThickness, minPegWall, minRailWidth, rect,
 type Span, type WallInsertContext} from './common.ts';

// Windows and the plain doors: a framed opening with rails on the face.
export function insert({g,slot,wall,gap,seatGap=gap,storey,windowGlazing=false}: WallInsertContext, door: boolean, style: number, small?: boolean) {
 const {cube,union,subtract:minus,move,turn} = g;
 const e = slot.edge;
 const w = door?9:12, h = door?19:12;
 const groundDoor = door && storey.level===0;
 const rim = 1.2;
 const z = groundDoor ? FLOOR+gap+h/2+rim : door ? 11 : (storey.top-storey.base)/2;
 const arched = !door && style===3;
 const profile = (width: number,depth: number,height: number,y: number) => {
  if (!arched) return cube(width,depth,height,0,y,z);
  return move(turn(g.extrude(g.section(archProfile(width,height)),depth),90,0,0),0,y+depth/2,z);
 };
 const scale = small ? .34 : 1;
 const target = small?storey.top-storey.base+5:z;
 const transform = (solid: Manifold) => {
  const sized = small ? move(g.track(solid.scale([scale,1,scale])),0,0,target-z*scale) : solid;
  return move(turn(sized,0,0,e.angle),e.x,e.y,e.base);
 };
 // The asset keeps its size; the clearance only widens the hole in the wall.
 // A ground-floor opening runs down to the sill and leaves a gap under the peg.
 const clear = 2*gap/scale;
 const cutter = transform(groundDoor
  ? cube(w+clear,wall*2+4,h+rim+2*gap,0,0,z-rim/2)
  : profile(w+clear,wall*2+4,h+clear,0));
 const pegWidth = w, pegHeight = h, pegCenter = -wall*.5-.2;
 // A window's opening runs through its peg; keep the peg walls printable.
 const inset = door ? 1.2 : 2*minPegWall/scale;
 const peg = groundDoor
  ? cube(pegWidth,wall+.8,pegHeight+rim,0,pegCenter,z-rim/2)
  : profile(pegWidth,wall+.8,pegHeight,pegCenter);
 const front = frameDepth;
 const frameCenter = front-frameDepth/2;
 const panelBack = 0;
 const panelFront = front-faceRecess;
 const panel=profile(w+1.1,panelFront-panelBack,h+1.1,(panelFront+panelBack)/2);
 // The exterior frame fills the plinth notch; the peg still seats above the floor.
 const outerFrame = groundDoor
  ? cube(w+2*rim,frameDepth,h+2*rim+FLOOR,0,frameCenter,z-FLOOR/2)
  : profile(w+2*rim,frameDepth,h+2*rim,frameCenter);
 const opening = profile(w-inset,wall+3,h-inset,-wall/2);
 const trim = minus(outerFrame,opening);
 const glazed = !door && windowGlazing;
 // A glazed window keeps only the front layer of rails, so the plate fits behind them.
 const railDepth = glazed ? front-faceRecess : frameDepth;
 const railCenter = front-railDepth/2;

 const rail=(width: number,height: number,x=0,offset=0)=>cube(
  Math.max(width,minRailWidth/scale),railDepth,Math.max(height,minRailWidth/scale),x,railCenter,z+offset
 );
 const doorDetails=[
  ()=>[rail(w-1.2,.8,0,3),rail(.8,h-1.2)],
  ()=>[-2,0,2].map(x=>rail(.8,h-1.2,x)),
  ()=>[rail(w-1.2,1.2,0,5),rail(.85,4,0,7),rail(1.45,1.45,2,-1)],
  ()=>[rail(w-1.2,1,0,5),rail(w-1.2,1,0,-5),
   move(turn(cube(.9,frameDepth,11.5),0,31,0),0,frameCenter,z)]
 ];
 const windowDetails=[
  ()=>[rail(w-1.2,.8),rail(.8,h-1.2)],
  ()=>[-2,2].map(x=>rail(.9,h-1.2,x)),
  ()=>[rail(w-1.2,1.15,0,2.8)]
 ];
 const details=(door?doorDetails:windowDetails)[arched?0:style]();
 let backing;
 let glass: Manifold | undefined;
 if (door) {
  const room = rect(g,pegWidth-2*minPegWall,pegHeight-2*minPegWall);
  const slab = (shape: CrossSection,[a,b]: Span) => move(turn(g.extrude(shape,b-a),90,0,0),0,b,z);
  const hollow = slab(room,[-wall-2,0]);
  // The transom above the cross rail is glass.
  const panes = style===2 ? [rect(g,w,(h-inset)/2-5.6,0,(5.6+(h-inset)/2)/2)] : [];
  const built = doorGlass(g,minus(union([peg,panel,trim]),hollow),details,panes,room,slab,!!windowGlazing,seatGap);
  return {solid:transform(built.solid),cutter,peg:transform(peg),glass:built.glass && transform(built.glass),z:target,w:w*scale,h:h*scale,arched};
 } else if (glazed) {
  // The pocket runs from the back up to the lip; the narrower aperture goes through.
  const back = -wall-2;
  const pocket = profile(w-inset,faceRecess-back,h-inset,(faceRecess+back)/2);
  const lip = 2*glassLip/scale;
  const aperture = profile(w-inset-lip,wall+3,h-inset-lip,-wall/2);
  backing = minus(union([peg,outerFrame]),union([pocket,aperture]));
  glass = transform(profile(w-inset-2*seatGap/scale,glassThickness,h-inset-2*seatGap/scale,faceRecess-glassThickness/2));
 } else backing = minus(union([peg,outerFrame]),opening);
 const solid=transform(union([backing,...details]));
 return {solid,cutter,peg:transform(peg),glass,z:target,w:w*scale,h:h*scale,arched};
}
