import type {CrossSection, Manifold} from 'manifold-3d';
import type {Edge, GenerationContext, Storey} from '../../gen/pipeline.ts';

export type BuildBase = Pick<GenerationContext, 'g' | 'gap'> & Partial<Pick<GenerationContext, 'windowGlazing' | 'seatGap'>>;

export const frameDepth = 1;
export const minRailWidth = .8;
export const faceRecess = .5;
// Glazing is a separate thin plate (printed in clear plastic) pushed into the
// frame from the back. It stops against a lip around the front aperture.
export const glassThickness = 1;
export const glassLip = .4;
// The peg that sits in the wall opening must be thick enough to print.
export const minPegWall = 1;

export function archProfile(width: number, height: number) {
 const radius = width/2;
 const spring = height/2-radius;
 const segments = 24;
 return [
  [-radius,-height/2],[radius,-height/2],
  ...Array.from({length:segments+1},(_,i)=>{
   const angle = Math.PI*i/segments;
   return [radius*Math.cos(angle),spring+radius*Math.sin(angle)];
  })
 ];
}

// Depth range across the wall (local y; the face is at frameDepth).
export type Span = [number, number];
// A door's peg is a frame like a window's: the hollow behind the leaf runs from the
// back of the peg up to the wall face, so only the leaf closes the opening.
// Glass in a door is an open pane, or with glazing a clear plate that fills the
// whole hollow and is pushed in from the back against the leaf, which holds it.
// Panes are outlines in the face plane (x, dz from the door centre); they are
// kept inside the hollow, clear of the peg walls.
export function doorGlass(g: BuildBase['g'],solid: Manifold,rails: Manifold[],panes: CrossSection[],room: CrossSection,
 slab: (shape: CrossSection,span: Span) => Manifold,glazed: boolean,gap: number) {
 const open = panes.length ? g.intersect(g.union2(panes),g.offset(room,-glassLip)) : null;
 if (!open || open.isEmpty()) return {solid:rails.length ? g.union([solid,...rails]) : solid,glass:undefined};
 return {
  solid:g.union([g.subtract(solid,slab(open,[-20,frameDepth+2])),...rails]),
  glass:glazed ? slab(g.offset(room,-gap),[-glassThickness,0]) : undefined
 };
}
export const rect = (g: BuildBase['g'],width: number,height: number,x=0,dz=0) =>
 g.section([[x-width/2,dz-height/2],[x+width/2,dz-height/2],[x+width/2,dz+height/2],[x-width/2,dz+height/2]]);


// What a wall insert (window or door) needs to know about where it goes.
export type WallInsertContext = BuildBase & {slot: {edge: Edge}; storey: Pick<Storey, 'level' | 'top' | 'base'>; wall: number};
