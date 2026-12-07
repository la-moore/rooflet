import type {Part} from './pipeline.ts';

export function stl(part: Pick<Part, 'mesh'>){
 const {vertProperties:v,triVerts:i,numProp:n}=part.mesh;const buf=new ArrayBuffer(84+i.length/3*50),d=new DataView(buf);d.setUint32(80,i.length/3,true);
 const min=[Infinity,Infinity,Infinity];for(let j=0;j<v.length;j+=n)for(let k=0;k<3;k++)min[k]=Math.min(min[k],v[j+k]);
 let p=84;for(let j=0;j<i.length;j+=3){const a=[0,1,2].map(k=>v[i[j]*n+k]),b=[0,1,2].map(k=>v[i[j+1]*n+k]),c=[0,1,2].map(k=>v[i[j+2]*n+k]);const u=b.map((v,k)=>v-a[k]),w=c.map((v,k)=>v-a[k]);const normal=[u[1]*w[2]-u[2]*w[1],u[2]*w[0]-u[0]*w[2],u[0]*w[1]-u[1]*w[0]],l=Math.hypot(...normal)||1;for(const val of [...normal.map(v=>v/l),...a.map((v,k)=>v-min[k]),...b.map((v,k)=>v-min[k]),...c.map((v,k)=>v-min[k])]){d.setFloat32(p,val,true);p+=4}p+=2}return new Uint8Array(buf)
}
