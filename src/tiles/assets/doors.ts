import type {CrossSection, Manifold} from 'manifold-3d';
import {FLOOR} from '../../gen/walls.ts';
import {archProfile, doorGlass, faceRecess, frameDepth, minPegWall, minRailWidth, rect,
 type BuildBase, type Span, type WallInsertContext} from './common.ts';

// Doors drawn on a flush leaf. A door prints face-down, so its face stays one
// plane: boards and panels are grooves cut into the leaf (bridges in print),
// glass is a recessed pane whose rails stay on the face.
const grooveWidth = .6;
const FACE: Span = [0,frameDepth];
const CUT: Span = [frameDepth-faceRecess,frameDepth+1];
const THROUGH: Span = [-1,frameDepth+2];
type DoorDraw = {
 g: BuildBase['g'];
 // The clear opening inside the trim.
 inner: number; innerH: number;
 box: (width: number,height: number,x: number,dz: number,span: Span) => Manifold;
 // The leaf outline shrunk by inset on every side (follows an arch).
 leaf: (inset: number,span: Span) => Manifold;
 disc: (radius: number,x: number,dz: number,span: Span) => Manifold;
 bar: (from: number[],to: number[],width: number,span: Span) => Manifold;
 // Pane outlines in the face plane.
 rect: (width: number,height: number,x: number,dz: number) => CrossSection;
 circle: (radius: number,x: number,dz: number) => CrossSection;
};
type DoorParts = {raised?: Manifold[]; cuts?: Manifold[]; rails?: Manifold[]; panes?: CrossSection[]};
type DoorDesign = {w: number; h: number; arched?: boolean; draw: (d: DoorDraw) => DoorParts};
export type DoorContext = WallInsertContext;

export function designedDoor({g,slot,wall,gap,seatGap=gap,storey,windowGlazing=false}: DoorContext,{w,h,arched=false,draw}: DoorDesign) {
 const {cube,union,subtract:minus,move,turn,intersect} = g;
 const e = slot.edge;
 const ground = storey.level===0;
 const rim = 1.2;
 const z = ground ? FLOOR+gap+h/2+rim : 11;
 // An outline extended `drop` below its bottom edge, so a ground door reaches the floor.
 const outline = (width: number,height: number,drop=0) => arched
  ? archProfile(width,height).map(([x,y],i)=>i<2 ? [x,y-drop] : [x,y])
  : [[-width/2,-height/2-drop],[width/2,-height/2-drop],[width/2,height/2],[-width/2,height/2]];
 const prism = (width: number,depth: number,height: number,y: number,drop=0) =>
  move(turn(g.extrude(g.section(outline(width,height,drop)),depth),90,0,0),0,y+depth/2,z);
 const transform = (solid: Manifold) => move(turn(solid,0,0,e.angle),e.x,e.y,e.base);
 // As in `insert`: the asset keeps its size and the clearance widens the wall hole;
 // the ground opening runs down to the sill, the frame fills the plinth notch.
 const sill = ground ? rim : 0;
 const cutter = transform(prism(w+2*gap,wall*2+4,h+2*gap,0,sill));
 const peg = prism(w,wall+.8,h,-wall*.5-.2,sill);
 const room = g.section(outline(w-2*minPegWall,h-2*minPegWall));
 const slab = (shape: CrossSection,[a,b]: Span) => move(turn(g.extrude(shape,b-a),90,0,0),0,b,z);
 const panelFront = frameDepth-faceRecess;
 const panel = prism(w+1.1,panelFront,h+1.1,panelFront/2);
 const outerFrame = prism(w+2*rim,frameDepth,h+2*rim,frameDepth/2,ground ? FLOOR : 0);
 const inner = w-1.2, innerH = h-1.2;
 const trim = minus(outerFrame,prism(inner,wall+3,innerH,-wall/2));
 const d: DoorDraw = {
  g,inner,innerH,
  box:(width,height,x,dz,[a,b])=>cube(width,b-a,height,x,(a+b)/2,z+dz),
  leaf:(inset,[a,b])=>prism(inner-2*inset,b-a,innerH-2*inset,(a+b)/2),
  disc:(radius,x,dz,[a,b])=>move(turn(g.extrude(g.circle(radius,48),b-a),-90,0,0),x,a,z+dz),
  bar:([x0,z0],[x1,z1],width,[a,b])=>move(turn(cube(width,b-a,Math.hypot(x1-x0,z1-z0)),0,Math.atan2(x1-x0,z1-z0)*180/Math.PI,0),
   (x0+x1)/2,(a+b)/2,z+(z0+z1)/2),
  rect:(width,height,x,dz)=>rect(g,width,height,x,dz),
  circle:(radius,x,dz)=>g.track(g.circle(radius,48).translate([x,dz]))
 };
 const {raised=[],cuts=[],rails=[],panes=[]} = draw(d);
 // Details stay inside the trim: a groove never cuts the frame.
 const opening = prism(inner,wall+3,innerH,0);
 const within = (solids: Manifold[]) => intersect(union(solids),opening);
 let solid = union([peg,panel,trim,...raised.length ? [within(raised)] : []]);
 if (cuts.length) solid = minus(solid,within(cuts));
 solid = minus(solid,slab(room,[-wall-2,0]));
 const built = doorGlass(g,solid,rails.length ? [within(rails)] : [],panes,room,slab,windowGlazing,seatGap);
 return {solid:transform(built.solid),cutter,peg:transform(peg),glass:built.glass && transform(built.glass),z,w,h,arched};
}

// The leaf sits a groove inside the trim.
const leafGap = grooveWidth;
const leafOf = ({leaf}: DoorDraw) => leaf(leafGap,FACE);
const boardGrooves = ({box,innerH}: DoorDraw,xs: number[]) => xs.map(x=>box(grooveWidth,innerH,x,0,CUT));
// A panel outlined by a groove.
const panelOutline = ({g,box}: DoorDraw,width: number,height: number,x: number,dz: number) =>
 g.subtract(box(width,height,x,dz,CUT),box(width-2*grooveWidth,height-2*grooveWidth,x,dz,THROUGH));
// Upper and lower panels of a leaf of the given width, centred on x.
const twoPanels = (d: DoorDraw,width: number,x: number) => {
 const top = d.innerH/2-leafGap-1, split = 1;
 return [panelOutline(d,width,top-split+.4,x,(top+split-.4)/2),panelOutline(d,width,top-split,x,-(top+split)/2)];
};

export const doorDesigns: [string, string, DoorDesign, Record<string, unknown>?][] = [
 ['archedBoards','Арочная',{w:9,h:19,arched:true,draw:d=>{
  const {g,box,leaf,inner,innerH} = d;
  // Concentric arches share the spring line.
  const spring = (innerH-inner)/2;
  const header = g.intersect(g.subtract(leaf(1.4,CUT),leaf(2,THROUGH)),box(inner,innerH,0,spring+innerH/2,THROUGH));
  const below = g.union([leaf(2,THROUGH),box(inner,innerH,0,spring-innerH/2,THROUGH)]);
  const boards = g.intersect(g.union(boardGrooves(d,[-1.65,0,1.65])),below);
  return {raised:[leafOf(d)],cuts:[header,boards]};
 }}],
 ['doubleDoor','Двустворчатая',{w:14,h:19,draw:d=>{
  const half = d.inner/2-leafGap, leaf = half-grooveWidth/2;
  return {raised:[leafOf(d)],cuts:[
   d.box(grooveWidth,d.innerH,0,0,CUT),
   ...[-1,1].flatMap(side=>twoPanels(d,leaf-2,side*(grooveWidth+leaf)/2))
  ]};
 }}],
 ['sidelights','С боковыми окошками',{w:17,h:19,draw:d=>{
  const {g,box,rect,inner,innerH} = d;
  // The lights are open (or glazed) through the hollow peg, framed by the face.
  const leaf = 7, post = .8, from = leaf/2+grooveWidth+post, to = 6.85, light = to-from;
  const lightX = (from+to)/2, lightH = 15.2;
  return {
   raised:[box(inner,innerH,0,0,FACE)],
   cuts:[g.subtract(box(leaf+2*grooveWidth,innerH,0,0,CUT),box(leaf,innerH-2*leafGap,0,0,THROUGH)),...twoPanels(d,leaf-2,0)],
   rails:[-1,1].flatMap(side=>[-3,3].map(dz=>box(light+.4,minRailWidth,side*lightX,dz,FACE))),
   panes:[-1,1].map(side=>rect(light,lightH,side*lightX,0))
  };
 }}],
 ['dutch','Голландская',{w:9,h:19,draw:d=>{
  const {box,inner,innerH} = d;
  const top = innerH/2-leafGap, split = 1, width = inner-2*leafGap-2;
  const upper = [split+grooveWidth/2+1,top-1], lower = [-top+1,split-grooveWidth/2-1];
  return {raised:[leafOf(d)],cuts:[
   box(inner,grooveWidth,0,split,CUT),
   ...[upper,lower].map(([from,to])=>box(width,to-from,0,(from+to)/2,CUT))
  ]};
 }}],
 ['glazedDoor','Остеклённая',{w:9,h:19,draw:d=>{
  const {box,inner,innerH} = d;
  const top = innerH/2-leafGap-1, width = inner-2*leafGap-2;
  const pane = [.9,top], center = (pane[0]+pane[1])/2, height = pane[1]-pane[0];
  return {
   raised:[leafOf(d)],
   cuts:[panelOutline(d,width,top-.6,0,-(top+.6)/2)],
   rails:[box(minRailWidth,height,0,center,FACE),box(width,minRailWidth,0,center,FACE)],
   panes:[d.rect(width,height,0,center)]
  };
 }}],
 ['porthole','С иллюминатором',{w:9,h:19,draw:d=>{
  const {g,box,disc} = d;
  const z = 4, glass = 2, ring = 2.8;
  return {
   raised:[leafOf(d)],
   cuts:[g.subtract(g.union(boardGrooves(d,[-1.65,0,1.65])),disc(ring,0,z,THROUGH))],
   panes:[d.circle(glass,0,z)],
   rails:[g.intersect(g.union([box(minRailWidth,2*glass,0,z,FACE),box(2*glass,minRailWidth,0,z,FACE)]),disc(glass+.1,0,z,FACE))]
  };
 }}],
 // Wide barn gates with a Z brace on each leaf; the brace boards are outlined
 // by grooves that interrupt the board joints. Only for a long ground-floor wall.
 ['barn','Амбарные ворота',{w:18,h:19,draw:d=>{
  const {g,box,bar,inner,innerH} = d;
  const half = inner/2-leafGap, leaf = half-grooveWidth/2, top = innerH/2-leafGap;
  // Rails run edge to edge, so no sliver of leaf is left beside their grooves.
  const rail = 1.6, railZ = top-rail/2, span = leaf;
  const braces = (depth: Span,grow: number) => [-1,1].flatMap(side=>{
   const x = side*(grooveWidth+leaf)/2, reach = span/2-1.2;
   return [
    box(span+2*grow,rail+2*grow,x,railZ,depth),box(span+2*grow,rail+2*grow,x,-railZ,depth),
    g.intersect(bar([x-side*reach,-railZ],[x+side*reach,railZ],1.4+2*grow,depth),box(span,2*railZ,x,0,THROUGH))
   ];
  });
  const joints = [-1,1].flatMap(side=>{
   const x = side*(grooveWidth+leaf)/2;
   return boardGrooves(d,[x-leaf/4,x,x+leaf/4]);
  });
  return {raised:[leafOf(d)],cuts:[box(grooveWidth,innerH,0,0,CUT),...joints,...braces(CUT,grooveWidth)],rails:braces(FACE,0)};
 }},{level:0,facadeLength:{min:3}}]
];
