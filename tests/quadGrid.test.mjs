import { test } from 'vitest';
import assert from 'node:assert/strict';
import {irregularGrid, squareGrid, MIN_EDGE, cellKey, connected, editColumn} from '../src/gen/quadGrid.ts';

test('generates deterministic convex cells with reciprocal neighbors', () => {
  for (let seed=0; seed<20; seed++) {
    const grid = irregularGrid({seed});
    assert.deepEqual(grid,irregularGrid({seed}));
    for (const {id,poly,neighbors} of grid.cells) {
      for (let side=0; side<4; side++) {
        const [a,b,c] = [poly[side],poly[(side+1)%4],poly[(side+2)%4]];
        assert.ok(Math.hypot(b[0]-a[0],b[1]-a[1])>=MIN_EDGE);
        assert.ok((b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0])>0);
        const peer = neighbors[side];
        if (peer===null) continue;
        const back = grid.cells[peer].neighbors.indexOf(id);
        assert.ok(back>=0);
        assert.deepEqual(grid.cells[peer].poly[back],b);
        assert.deepEqual(grid.cells[peer].poly[(back+1)%4],a);
      }
    }
  }
  assert.notEqual(irregularGrid({seed:0}).id,irregularGrid({seed:1}).id);
});
test('preserves connectivity when editing columns', () => {
  const square = squareGrid(3);
  const cells = new Set([cellKey(0),cellKey(1),cellKey(2),cellKey(1,1)]);
  assert.ok(connected(square,cells));
  assert.equal(editColumn(square,cells,1,-1).has(cellKey(1,1)),false);
  assert.equal(editColumn(square,new Set(['0','1','2']),1,-1),null);
  assert.ok(editColumn(square,new Set(),0,1).has('0'));
  assert.ok(connected(square,new Set(['0','4'])),'Ground cells may touch only at a corner');
  assert.ok(editColumn(square,new Set(['0']),4,1).has('4'));
  assert.equal(connected(square,new Set(['0','8'])),false);
});
