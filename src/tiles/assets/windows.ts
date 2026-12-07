import type {CrossSection, Manifold} from 'manifold-3d';
import {archProfile, faceRecess, frameDepth, glassLip, glassThickness, minPegWall, minRailWidth,
 type BuildBase, type Span, type WallInsertContext} from './common.ts';

// Windows drawn as outlines in the face plane (x across, v up from the window
// centre). The opening, peg, glass and trim all follow one outline, so an
// arched or round window gets an arched or round hole in the body as well.
// A window prints face-down: the face stays one plane, rails lie on the bed,
// trim details are in-plane outlines or grooves cut into the face.
const rim = 1.2;
const grooveWidth = .6;
// Depth ranges across the wall: y=0 is the wall face, frameDepth the window face.
const CUT: Span = [frameDepth-faceRecess,frameDepth+1];

type Outline = number[][];
type WindowDraw = {
 g: BuildBase['g'];
 w: number; h: number;
 // The clear opening of the frame and its extent.
 hole: CrossSection; holeW: number; holeH: number;
 rect: (width: number,height: number,x?: number,v?: number) => CrossSection;
 circle: (radius: number,x?: number,v?: number) => CrossSection;
 // A strip of the given width from one point to another.
 bar: (from: number[],to: number[],width: number) => CrossSection;
 poly: (points: Outline) => CrossSection;
};
type WindowParts = {
 // Rails across the opening, kept inside it; at least minRailWidth wide.
 rails?: CrossSection[];
 // Extra trim outline around the frame (ears, sill, shutters, lintel).
 trim?: CrossSection[];
 // Grooves cut into the face of the trim.
 grooves?: CrossSection[];
};
export type WindowDesign = {
 // Size of the opening in the wall.
 w: number; h: number;
 // Pieces of the opening outline; a plain rectangle by default.
 outline?: (w: number,h: number) => Outline[];
 circle?: boolean;
 // Width the trim adds beyond the usual rim on each side, for the fit check.
 extra?: number;
 // Vertical shift from the middle of the storey.
 dz?: number;
 draw?: (d: WindowDraw) => WindowParts;
};

const rectOutline = (w: number,h: number): Outline => [[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]];
const arc = (cx: number,cy: number,r: number,from: number,to: number,segments: number) =>
 Array.from({length:segments+1},(_,i)=>{
  const a = from+(to-from)*i/segments;
  return [cx+r*Math.cos(a),cy+r*Math.sin(a)];
 });
// A flat segmental arch rising `rise` above its springs.
export const segmentalOutline = (rise: number) => (w: number,h: number): Outline => {
 const c = w/2, r = (c*c+rise*rise)/(2*rise), cy = h/2-r, from = Math.atan2(h/2-rise-cy,c);
 return [[-c,-h/2],[c,-h/2],...arc(0,cy,r,from,Math.PI-from,16)];
};
// A pointed arch of two arcs of the given radius (relative to the width).
export const pointedOutline = (radius: number) => (w: number,h: number): Outline => {
 const r = radius*w, c = w/2, rise = Math.sqrt(r*r-(r-c)**2), spring = h/2-rise;
 const top = Math.acos((r-c)/r);
 return [[-c,-h/2],[c,-h/2],...arc(c-r,spring,r,0,top,12).slice(0,-1),[0,h/2],...arc(r-c,spring,r,Math.PI-top,Math.PI,12).slice(1)];
};

export function designedWindow({g,slot,wall,gap,seatGap=gap,storey,windowGlazing=false}: WallInsertContext,{w,h,outline,circle,extra=0,dz=0,draw}: WindowDesign) {
 const {move,turn,union,subtract:minus,intersect,offset} = g;
 const e = slot.edge;
 const z = (storey.top-storey.base)/2+dz;
 const poly = (points: Outline) => g.section(points);
 const rect = (width: number,height: number,x=0,v=0) => poly(rectOutline(width,height).map(([a,b])=>[a+x,b+v]));
 const disc = (radius: number,x=0,v=0) => g.track(g.circle(radius,48).translate([x,v]));
 const shape = circle ? disc(w/2) : outline ? g.union2(outline(w,h).map(poly)) : rect(w,h);
 // A face-plane outline extruded across the wall between two depths.
 const slab = (section: CrossSection,[a,b]: Span) => move(turn(g.extrude(section,b-a),90,0,0),0,b,z);
 const transform = (solid: Manifold) => move(turn(solid,0,0,e.angle),e.x,e.y,e.base);
 // The asset keeps its size; the clearance only widens the hole in the wall.
 const hole = offset(shape,-minPegWall);
 const holeBox = hole.bounds();
 const d: WindowDraw = {
  g,w,h,hole,holeW:holeBox.max[0]-holeBox.min[0],holeH:holeBox.max[1]-holeBox.min[1],
  rect,poly,circle:disc,
  bar:([x0,v0],[x1,v1],width)=>{
   const length = Math.hypot(x1-x0,v1-v0);
   const turned = g.track(rect(length,width).rotate(Math.atan2(v1-v0,x1-x0)*180/Math.PI));
   return g.track(turned.translate([(x0+x1)/2,(v0+v1)/2]));
  }
 };
 const {rails=[],trim=[],grooves=[]} = draw?.(d) ?? {};
 const cutter = transform(slab(gap>0 ? offset(shape,gap,circle ? 'Round' : 'Miter') : shape,[-wall-2,wall+2]));
 const peg = slab(shape,[-wall-.6,.2]);
 const frame = slab(g.union2([offset(shape,rim,circle ? 'Round' : 'Miter'),...trim]),[0,frameDepth]);
 const glazed = windowGlazing;
 const through = slab(hole,[-wall-3,frameDepth+1]);
 let body: Manifold, glass: Manifold | undefined;
 if (glazed) {
  // The pocket runs from the back up to the lip; the narrower aperture goes through.
  const pocket = slab(hole,[-wall-2,faceRecess]);
  const aperture = slab(offset(hole,-glassLip),[-wall-3,frameDepth+1]);
  body = minus(union([peg,frame]),union([pocket,aperture]));
  glass = transform(slab(offset(hole,-seatGap),[faceRecess-glassThickness,faceRecess]));
 } else body = minus(union([peg,frame]),through);
 if (grooves.length) body = minus(body,slab(g.union2(grooves),CUT));
 if (rails.length) {
  // A glazed window keeps only the front layer of rails, so the plate fits behind them.
  const span: Span = glazed ? [faceRecess,frameDepth] : [0,frameDepth];
  body = union([body,slab(intersect(g.union2(rails),offset(hole,.4)),span)]);
 }
 const outer = w+2*extra;
 return {solid:transform(body),cutter,peg:transform(peg),glass,z,w:outer,h,arched:!!outline || !!circle};
}

// Grooves dividing a board shutter, and the louvres of a slatted one.
const boardGrooves = (d: WindowDraw,x: number,width: number,height: number) =>
 [-1,1].map(i=>d.rect(grooveWidth,height-1.6,x+i*width/6));
const louvreGrooves = (d: WindowDraw,x: number,width: number,height: number) => {
 const pitch = 1.2, count = Math.floor((height-1.6)/pitch);
 return Array.from({length:count},(_,i)=>d.rect(width-1.6,grooveWidth,x,(i-(count-1)/2)*pitch));
};
// Two open shutters beside the frame, as wide as half the opening.
const shutters = (grooves: typeof boardGrooves) => (d: WindowDraw): WindowParts => {
 const width = d.w/2+.5, height = d.h+2*rim, x = d.w/2+rim+width/2;
 return {
  rails:[d.rect(minRailWidth,d.holeH+1),d.rect(d.holeW+1,minRailWidth,0,1)],
  trim:[d.rect(d.w+2*rim+2*width,height)],
  // A joint between the frame and each leaf, then the boards or slats.
  grooves:[-1,1].flatMap(side=>[d.rect(grooveWidth,height,side*(d.w/2+rim)),...grooves(d,side*x,width,height)])
 };
};
const shutterWidth = (w: number) => w/2+.5;
// Width of the arched middle light of a Palladian window.
const palladianArch = 10;

export const windowDesigns: [string, string, WindowDesign, Record<string, unknown>?][] = [
 ['lancet','Стрельчатое',{w:9,h:16,outline:(w,h)=>[pointedOutline(1)(w,h)],draw:d=>{
  const spring = d.h/2-Math.sqrt(d.w**2-(d.w/2)**2);
  return {rails:[d.rect(minRailWidth,d.holeH+1),d.rect(d.holeW+1,minRailWidth,0,spring)]};
 }}],
 ['segmental','С лучковой перемычкой',{w:12,h:13,outline:(w,h)=>[segmentalOutline(2.5)(w,h)],draw:d=>({
  rails:[d.rect(minRailWidth,d.holeH+1),d.rect(d.holeW+1,minRailWidth,0,-.5)]
 })}],
 ['oculus','Круглое',{w:11,h:11,circle:true,draw:d=>({
  // A wheel of six spokes round a hub.
  rails:[d.circle(1.1),...[0,60,120].map(angle=>{
   const r = d.w/2, a = angle*Math.PI/180;
   return d.bar([-r*Math.cos(a),-r*Math.sin(a)],[r*Math.cos(a),r*Math.sin(a)],minRailWidth);
  })]
 })}],
 ['slit','Узкое высокое',{w:5,h:14,draw:d=>({rails:[d.rect(d.holeW+1,minRailWidth)]})}],
 ['boardShutters','Со ставнями из досок',{w:10,h:12,extra:shutterWidth(10),draw:shutters(boardGrooves)}],
 ['louvreShutters','Со ставнями-жалюзи',{w:10,h:12,extra:shutterWidth(10),draw:shutters(louvreGrooves)}],
 ['earTrim','С наличником «с ушками»',{w:11,h:12,extra:1.4,draw:d=>{
  const top = d.h/2+rim, ear = 1.4, earH = 3.2;
  return {
   rails:[d.rect(minRailWidth,d.holeH+1),d.rect(d.holeW+1,minRailWidth)],
   trim:[-1,1].map(side=>d.rect(rim+ear,earH,side*(d.w/2+(rim+ear)/2),top-earH/2+.6))
  };
 }}],
 ['voussoir','С клинчатой перемычкой',{w:11,h:11,dz:-1,draw:d=>{
  // A flat arch of wedge stones over the opening; every joint points to one
  // centre below the window, and the keystone in the middle rises above the rest.
  const bottom = d.holeH/2, height = 4.5, top = bottom+height, half = d.w/2+rim, slope = .3;
  const centre = bottom-half/slope, stones = 9;
  const ray = (i: number) => {
   const a = Math.PI/2-Math.atan(slope)+i*2*Math.atan(slope)/stones;
   const r = (top+3-centre)/Math.sin(a);
   return [r*Math.cos(a),centre+r*Math.sin(a)];
  };
  const reach = (v: number) => (v-centre)*slope;
  const band = d.poly([[-half,bottom],[half,bottom],[reach(top),top],[-reach(top),top]]);
  const key = (stones-1)/2;
  const keystone = d.g.intersect(d.poly([[0,centre],ray(key),ray(key+1)]),d.rect(2*half,height+1.3,0,bottom+(height+1.3)/2));
  const joints = Array.from({length:stones-1},(_,i)=>d.bar([0,centre],ray(i+1),grooveWidth));
  return {
   rails:[d.rect(minRailWidth,d.holeH+1),d.rect(d.holeW+1,minRailWidth)],
   trim:[band,keystone],
   grooves:[d.g.intersect(d.g.union2(joints),d.rect(2*half+4,height,0,bottom+height/2))]
  };
 }}],
 ['flatSill','С плоским подоконником',{w:12,h:12,extra:1.5,draw:d=>({
  rails:[d.rect(minRailWidth,d.holeH+1),d.rect(d.holeW+1,minRailWidth)],
  trim:[d.rect(d.w+2*rim+3,2.4,0,-d.h/2-rim-.2)]
 })}],
 ['diamond','Ромбовый переплёт',{w:12,h:14,draw:d=>{
  // Two families of parallel rails, steep enough for tall diamonds.
  const spacing = 3.2, reach = Math.hypot(d.w,d.h);
  const rails = [55,-55].flatMap(angle=>{
   const a = angle*Math.PI/180, ux = Math.cos(a), uv = Math.sin(a);
   return Array.from({length:9},(_,i)=>{
    const o = (i-4)*spacing, x = -uv*o, v = ux*o;
    return d.bar([x-ux*reach,v-uv*reach],[x+ux*reach,v+uv*reach],minRailWidth);
   });
  });
  return {rails};
 }}],
 ['grid','Частая расстекловка',{w:13,h:13,draw:d=>{
  // Three by three lights, each pane at least 2.5 mm across.
  const cellW = (d.holeW-2*minRailWidth)/3, cellH = (d.holeH-2*minRailWidth)/3;
  const xs = [-1,1].map(i=>i*(cellW+minRailWidth)/2), vs = [-1,1].map(i=>i*(cellH+minRailWidth)/2);
  return {rails:[...xs.map(x=>d.rect(minRailWidth,d.holeH+1,x)),...vs.map(v=>d.rect(d.holeW+1,minRailWidth,0,v))]};
 }}],
 ['fanlight','С полукруглой фрамугой',{w:12,h:16,outline:(w,h)=>[archProfile(w,h)],draw:d=>{
  const spring = d.h/2-d.w/2, r = d.w/2;
  return {rails:[
   d.rect(d.holeW+1,minRailWidth,0,spring),d.rect(minRailWidth,d.h,0,spring-d.h/2),
   d.g.intersect(d.circle(1.6,0,spring),d.rect(4,2,0,spring+1)),
   ...[45,90,135].map(angle=>{
    const a = angle*Math.PI/180;
    return d.bar([0,spring],[r*Math.cos(a),spring+r*Math.sin(a)],minRailWidth);
   })
  ]};
 }}],
 ['twin','Сдвоенное',{w:19,h:12,draw:d=>({
  // The pier between the two lights.
  rails:[d.rect(2,d.holeH+1),d.rect(d.holeW+1,minRailWidth,0,1.5)]
 })}],
 // A tall arched light between two low side lights, all in one opening. The
 // arch springs at the height of the side lights, and the posts carry on its sides.
 ['palladian','Палладиево',{w:21,h:15,outline:(w,h)=>[
  rectOutline(w,h-palladianArch/2).map(([x,v])=>[x,v-palladianArch/4]),archProfile(palladianArch,h)
 ],draw:d=>{
  const spring = d.h/2-palladianArch/2, frame = (d.w-d.holeW)/2, edge = palladianArch/2-frame, post = 1.4;
  return {rails:[
   ...[-1,1].map(i=>d.rect(post,d.h,i*(edge+post/2),spring-d.h/2)),
   // A broad impost hides where the side lights stop below the spring.
   d.rect(d.holeW+1,frame+1.2,0,spring-frame/2)
  ]};
 }}]
];
