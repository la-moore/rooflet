import { test } from 'vitest';
import assert from 'node:assert/strict';
import {MIN_EDGE,cross} from '../src/gen/quadGrid.ts';
import {printArea} from '../src/printArea.ts';

const defaults=printArea(250,250,20,1);
assert.equal(defaults.innerWidth,210);
test('fits a varied grid inside the default print margins', () => {
  assert.equal(defaults.innerDepth,210);
  assert.deepEqual(defaults.topology.bounds,{min:[-105,-105],max:[105,105]});

  const step=defaults.innerWidth/defaults.columns;
  const vertices=defaults.topology.cells.flatMap(cell=>cell.poly);
  const maxShift=Math.max(...vertices.map(([x])=>{
   const column=(x+defaults.innerWidth/2)/step;
   return Math.abs(column-Math.round(column));
  }));
  assert.ok(maxShift>.24,'interior grid lines should visibly depart from a regular lattice');
  const topEdges=defaults.topology.cells.slice(0,defaults.columns).map(({poly:[a,b]})=>b[0]-a[0]);
  assert.ok(Math.max(...topEdges)-Math.min(...topEdges)>step*.15,'edge cells should vary in width');
});

test('interpolates grid curvature while preserving adjacency', () => {
  const straight=printArea(250,250,20,1,defaults,0).topology;
  const halfway=printArea(250,250,20,1,defaults,.5).topology;
  assert.deepEqual(straight.cells[0].poly,[[-105,-105],[-75,-105],[-75,-75],[-105,-75]]);
  assert.deepEqual(halfway.bounds,defaults.topology.bounds);
  for(const {id,poly,neighbors} of halfway.cells){
   assert.deepEqual(neighbors,defaults.topology.cells[id].neighbors);
   assert.deepEqual(neighbors,straight.cells[id].neighbors);
   poly.forEach((point,corner)=>point.forEach((value,axis)=>{
    const start=straight.cells[id].poly[corner][axis];
    const end=defaults.topology.cells[id].poly[corner][axis];
    assert.ok(Math.abs(value-(start+end)/2)<1e-9);
   }));
  }
});
test('preserves cell topology when resizing', () => {
  const resized=printArea(200,250,20,1,defaults);
  assert.equal(resized.columns,defaults.columns);
  assert.equal(resized.rows,defaults.rows);
  assert.deepEqual(resized.topology.cells.map(cell=>cell.neighbors),defaults.topology.cells.map(cell=>cell.neighbors));
});

test('tiles the printable rectangle with valid cells across seeds', () => {
  for(let seed=0;seed<10;seed++){
   const area=printArea(160,240,10,seed);
   const {topology}=area;
   assert.deepEqual(topology.bounds,{min:[-70,-110],max:[70,110]});
   let total=0;
   for(const {poly,neighbors} of topology.cells){
    for(const [side,a] of poly.entries()){
     const b=poly[(side+1)%4];
     assert.ok(cross(a,b,poly[(side+2)%4])>0);
     assert.ok(Math.hypot(b[0]-a[0],b[1]-a[1])>=MIN_EDGE);
     assert.ok(Math.abs(a[0])<=70 && Math.abs(a[1])<=110);
     if(neighbors[side]===null){
      assert.ok((a[0]===b[0]&&Math.abs(a[0])===70)||(a[1]===b[1]&&Math.abs(a[1])===110));
     }
     total+=(a[0]*b[1]-a[1]*b[0])/2;
    }
   }
   assert.ok(Math.abs(total-140*220)<1e-7);
  }
});

test('keeps every cell close to a rectangle', () => {
  for(const [width,depth] of [[250,250],[160,240],[300,200]]) for(let seed=0;seed<20;seed++){
   const area=printArea(width,depth,20,seed);
   const dx=area.innerWidth/area.columns, dy=area.innerDepth/area.rows;
   for(const {poly} of area.topology.cells){
    const mid=i=>[0,1].map(axis=>(poly[i][axis]+poly[(i+1)%4][axis])/2);
    const span=(a,b)=>Math.hypot(mid(a)[0]-mid(b)[0],mid(a)[1]-mid(b)[1]);
    assert.ok(span(0,2)>=.75*dy && span(1,3)>=.75*dx,`seed ${seed}: cell is not squashed`);
    for(let i=0;i<4;i++){
     const a=poly[(i+3)%4], b=poly[i], c=poly[(i+1)%4];
     const u=[a[0]-b[0],a[1]-b[1]], v=[c[0]-b[0],c[1]-b[1]];
     const angle=Math.acos((u[0]*v[0]+u[1]*v[1])/Math.hypot(...u)/Math.hypot(...v))*180/Math.PI;
     assert.ok(angle>=60 && angle<=120,`seed ${seed}: corner ${angle.toFixed(1)}° stays near square`);
    }
   }
  }
});

test('rejects invalid print dimensions', () => {
  assert.equal(printArea(100,80,40,1),null);
  assert.equal(printArea(100,80,-1,1),null);
  assert.equal(printArea(NaN,80,0,1),null);
  assert.equal(printArea(100,80,20,1,defaults),null);
  assert.ok(printArea(100,80,20,1));
});

const {default: Module}=await import('manifold-3d');
const {generate}=await import('../src/geometry.ts');
const api=await Module();
api.setup();
test('generates printable parts at the edge of the lot', () => {
  const edgeModel=generate(api,new Set(['0','1','0,1']),{grid:defaults.topology});
  assert.ok(edgeModel.parts.length>0);
  assert.ok(edgeModel.parts.every(part=>part.status==='NoError' && part.count===1 && part.volume>0));
});
