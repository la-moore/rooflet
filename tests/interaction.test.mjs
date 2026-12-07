import { test } from 'vitest';
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {drapeOutline,roundedInset} from '../src/placementPreview.ts';
import {squareGrid,cellKey,editColumn,connected} from '../src/geometry.ts';
import {MAX_CELLS,MAX_LEVEL} from '../src/gen/quadGrid.ts';

test('preserves support, connectivity and limits when editing columns', () => {
  const grid = squareGrid(7);
  const add = (cells,id)=>editColumn(grid,cells,id,1);
  const remove = (cells,id)=>editColumn(grid,cells,id,-1);
  let cells = add(new Set(),0);
  assert.deepEqual([...cells],['0']);
  assert.equal(add(cells,3),null);
  cells = add(cells,1);
  cells = add(cells,2);
  assert.equal(remove(cells,1),null);
  for (let level=1;level<=MAX_LEVEL;level++) cells = add(cells,1);
  assert.ok(cells.has(cellKey(1,MAX_LEVEL)));
  assert.equal(add(cells,1),null);
  assert.ok(!remove(cells,1).has(cellKey(1,MAX_LEVEL)));
  assert.equal(connected(grid,new Set(['0','0,2'])),false);
  cells = new Set(Array.from({length:MAX_CELLS},(_,id)=>String(id)));
  assert.equal(add(cells,0),null);
  assert.equal(remove(new Set(['0']),0).size,0);
});

const corners = [
 new Vector3(0,0,3), new Vector3(10,0,3),
 new Vector3(10,10,3), new Vector3(0,10,3)
];

test('insets the rounded outline inside the cell', () => {
  const outline = roundedInset(corners);
  assert.ok(outline.length>corners.length);
  assert.ok(outline.every(p=>Math.abs(p.z-3)<1e-10 && p.x>0 && p.x<10 && p.y>0 && p.y<10));
  assert.ok(outline.some(p=>p.x<2 && p.y>2 && p.y<8));
});

test('drapes the preview over a ridge and clips openings', () => {
  const footprint = corners.map(p=>new Vector3(p.x,0,p.y));
  const roofHeight = ({x})=>10-Math.abs(5-x);
  const roof = drapeOutline(roundedInset(footprint),roofHeight);
  assert.ok(roof.outline.some(point=>point.x<5));
  assert.ok(roof.outline.some(point=>point.x>5));
  assert.ok(roof.positions.some(point=>Math.abs(point.x-5)<1e-10 && point.y===10));
  assert.ok(roof.positions.every(point=>point.y===roofHeight(point)));
  assert.ok(roof.triangles.every(index=>index<roof.positions.length));
  const cutRoof = drapeOutline(roundedInset(footprint),point=>
   Math.abs(point.x-5)<1 && Math.abs(point.z-5)<1 ? undefined : roofHeight(point)
  );
  assert.ok(cutRoof.triangles.length>0 && cutRoof.triangles.length<roof.triangles.length);
  assert.ok(cutRoof.triangles.every(index=>cutRoof.positions[index].y>0));
});
