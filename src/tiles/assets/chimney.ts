import type {Anchor, Roof} from '../../gen/pipeline.ts';
import type {BuildBase} from './common.ts';

export function chimney({g,anchor,roof,gap}: BuildBase & {anchor: Anchor; roof: Pick<Roof, 'outer' | 'cavity'>}, style: number) {
 const {cube,union,subtract} = g;
 const {x,y,z,dx,dy} = anchor;
 const top = z+4.5*(Math.abs(dx)+Math.abs(dy))+11;
 const low = z-12;
 const center = (top+low)/2;
 const block = cube(9,9,top-low,x,y,center);
 const peg = cube(5,5,top-low,x,y,center);
 const cap = cube(10.4,10.4,1.7,x,y,top-.85);
 const details = [subtract(block,g.move(roof.outer,0,0,gap)),peg,cap];
 if (style===2) details.push(cube(9.8,9.8,1.5,x,y,top-2.1));
 if (style===3) details.push(cube(10.4,10.4,1.5,x,y,top-4));
 const flue = (w: number,d: number,offset=0) => cube(w,d,top-low+2,x+offset,y,center);
 const opening = style===1 ? union([flue(1.25,3.3,-1),flue(1.25,3.3,1)]) : flue(3.8,3.8);
 return {
  solid:subtract(subtract(union(details),roof.cavity),opening),
  cutter:cube(5+2*gap,5+2*gap,top-low+2,x,y,center),
  peg:subtract(subtract(peg,roof.cavity),opening)
 };
}
