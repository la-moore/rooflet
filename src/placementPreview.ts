import {QuadraticBezierCurve3,Vector3} from 'three';

export function roundedInset(corners: Vector3[]) {
 const center=corners.reduce((sum,point)=>sum.add(point),new Vector3()).divideScalar(corners.length);
 const inset=corners.map(point=>point.clone().lerp(center,.14));
 return inset.flatMap((corner,i)=>{
  const previous=inset[(i+inset.length-1)%inset.length];
  const next=inset[(i+1)%inset.length];
  return new QuadraticBezierCurve3(
   corner.clone().lerp(previous,.2),corner,corner.clone().lerp(next,.2)
  ).getPoints(6);
 });
}

export function drapeOutline(outline: Vector3[],heightAt: (point: Vector3) => number | undefined) {
 const center=outline.reduce((sum,point)=>sum.add(point),new Vector3()).divideScalar(outline.length);
 const step=.75;
 const boundary=outline.flatMap((point,i)=>{
  const next=outline[(i+1)%outline.length];
  const count=Math.ceil(point.distanceTo(next)/step);
  return Array.from({length:count},(_,j)=>point.clone().lerp(next,j/count));
 });
 const rings=Math.ceil(Math.max(...boundary.map(point=>point.distanceTo(center)))/step);
 const stride=boundary.length;
 const positions=[center];
 const triangles=[];
 for(let ring=1;ring<=rings;ring++){
  const start=positions.length;
  for(const [i,point] of boundary.entries()){
   positions.push(center.clone().lerp(point,ring/rings));
   const a=start+i,b=start+(i+1)%stride;
   if(ring===1)triangles.push(0,a,b);
   else triangles.push(a-stride,a,b,a-stride,b,b-stride);
  }
 }
 const covered=positions.map(point=>{
  const y=heightAt(point);
  if(y===undefined || !Number.isFinite(y))return false;
  point.y=y;
  return true;
 });
 const roofTriangles=[];
 for(let i=0;i<triangles.length;i+=3){
  const [a,b,c]=triangles.slice(i,i+3);
  if(covered[a]&&covered[b]&&covered[c])roofTriangles.push(a,b,c);
 }
 const outlineStart=positions.length-stride;
 return {
  outline:positions.slice(outlineStart).map((point,i)=>covered[outlineStart+i]?point:null),
  positions,triangles:roofTriangles
 };
}

export type RoofSample = {y: number; up: number};

// The topmost upward-facing surface under a vertical line, matching a downward ray
// against front faces, found through a 2D bucket grid instead of testing every triangle.
export function heightSampler(positions: ArrayLike<number>,index?: ArrayLike<number> | null,cellSize=4) {
 const count=index?index.length:positions.length/3;
 const tris: number[]=[];
 let minX=Infinity,minZ=Infinity,maxX=-Infinity,maxZ=-Infinity;
 for(let i=0;i<count;i+=3){
  const v=[0,1,2].map(k=>(index?index[i+k]:i+k)*3);
  const [ax,ay,az]=[positions[v[0]],positions[v[0]+1],positions[v[0]+2]];
  const [bx,by,bz]=[positions[v[1]],positions[v[1]+1],positions[v[1]+2]];
  const [cx,cy,cz]=[positions[v[2]],positions[v[2]+1],positions[v[2]+2]];
  const ux=bx-ax,uy=by-ay,uz=bz-az,wx=cx-ax,wy=cy-ay,wz=cz-az;
  const nx=uy*wz-uz*wy,ny=uz*wx-ux*wz,nz=ux*wy-uy*wx;
  const length=Math.hypot(nx,ny,nz);
  if(!(length>0) || ny/length<=1e-6)continue;
  tris.push(ax,ay,az,bx,by,bz,cx,cy,cz,ny/length);
  minX=Math.min(minX,ax,bx,cx);maxX=Math.max(maxX,ax,bx,cx);
  minZ=Math.min(minZ,az,bz,cz);maxZ=Math.max(maxZ,az,bz,cz);
 }
 const columns=Math.max(1,Math.ceil((maxX-minX)/cellSize)),rows=Math.max(1,Math.ceil((maxZ-minZ)/cellSize));
 const buckets: number[][]=Array.from({length:tris.length?columns*rows:0},()=>[]);
 const column=(x: number)=>Math.min(columns-1,Math.max(0,Math.floor((x-minX)/cellSize)));
 const row=(z: number)=>Math.min(rows-1,Math.max(0,Math.floor((z-minZ)/cellSize)));
 for(let t=0;t<tris.length;t+=10){
  const xs=[tris[t],tris[t+3],tris[t+6]],zs=[tris[t+2],tris[t+5],tris[t+8]];
  for(let r=row(Math.min(...zs));r<=row(Math.max(...zs));r++)
   for(let c=column(Math.min(...xs));c<=column(Math.max(...xs));c++)buckets[r*columns+c].push(t);
 }
 return (x: number,z: number): RoofSample | undefined=>{
  if(!buckets.length || x<minX || x>maxX || z<minZ || z>maxZ)return;
  let best: RoofSample | undefined;
  for(const t of buckets[row(z)*columns+column(x)]){
   const ax=tris[t],az=tris[t+2],bx=tris[t+3],bz=tris[t+5],cx=tris[t+6],cz=tris[t+8];
   const d=(bz-cz)*(ax-cx)+(cx-bx)*(az-cz);
   if(Math.abs(d)<1e-12)continue;
   const l1=((bz-cz)*(x-cx)+(cx-bx)*(z-cz))/d;
   const l2=((cz-az)*(x-cx)+(ax-cx)*(z-cz))/d;
   const l3=1-l1-l2;
   const e=-1e-9;
   if(l1<e||l2<e||l3<e)continue;
   const y=l1*tris[t+1]+l2*tris[t+4]+l3*tris[t+7];
   if(!best || y>best.y)best={y,up:tris[t+9]};
  }
  return best;
 };
}
