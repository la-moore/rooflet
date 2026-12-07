import { test } from 'vitest';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import {generate} from '../src/gen/pipeline.ts';
import {squareGrid} from '../src/gen/grid.ts';
import {connected} from '../src/gen/gridEditing.ts';
import {groupContour} from '../src/gen/contours.ts';
import {geometry} from '../src/gen/solid.ts';
import {veranda} from '../src/gen/roofs.ts';

const api = await Module();
api.setup();
const grid = squareGrid(7);
test('builds valid roof parts around an upper storey', () => {
  const cells = ['24', '24,1', '25', '31'];
  assert.equal(connected(grid, new Set(['25', '31'])), true, 'Ground cells may join at a corner');
  const result = generate(api, cells, {grid, chimney: false});
  const lower = result.parts.filter(part => part.kind === 'roof' && part.level === 0);
  assert.equal(lower.length, 1);
  assert.deepEqual(new Set(lower[0].cells), new Set([25, 31]));
  assert.equal(lower[0].count, 1);
  assert.deepEqual(result.debug.groups.filter(group => group.level === 0).map(group => group.kind), ['shed', 'shed'],
    'Sheds joined only at a corner stay pitched and form one removable roof');
  for (const part of result.parts) {
    assert.equal(part.status, 'NoError');
    assert.deepEqual(part.overlaps ?? [], []);
  }
});

test('keeps exterior slots where cells meet diagonally', () => {
  const diagonal = generate(api, ['25', '31'], {grid, chimney: false});
  assert.equal(diagonal.parts[0].count, 1, 'The bridged body is one printable piece');
  const shared = diagonal.debug.slots.filter(({edge}) =>
    [edge.a, edge.b].some(([x, y]) => x === 32 && y === 32));
  assert.equal(shared.length, 4);
  for (const {edge} of shared) {
    assert.ok(edge.usable < 25, 'The facade starts beyond the bevel at the shared vertex');
  }
});

test('tries roof providers in order until one accepts', () => {
  const seen = [];
  const decline = {
    id: 'decline',
    accepts(area) {
      if (area.floor >= 50) return false;
      seen.push('decline');
      assert.equal(area.outline.length, area.edges.length);
      assert.ok(area.edges.flat().includes('wall'));
      return false;
    },
    build() { assert.fail('A declining provider cannot build'); }
  };
  const delegate = {
    id: 'delegate',
    accepts() { return true; },
    build(area, env) {
      seen.push('delegate');
      return veranda.build(area, env);
    }
  };
  const custom = generate(api, ['24', '24,1', '25'], {
    grid,
    roofProviders: [
      decline,
      delegate,
      {id: 'unused', accepts() { assert.fail('Dispatch stops after the first accepting provider'); }}
    ]
  });
  assert.deepEqual(seen, ['decline', 'delegate', 'delegate']);
  assert.ok(custom.debug.groups.every(group => group.kind === 'flat'));
  assert.equal(custom.parts.filter(part => part.kind === 'roof').length, 2);
});

test('falls back when there are no roof providers', () => {
  const noProviders = generate(api, [
    '0','1','2','3','4','5','6','7','8','0,1','1,1','2,1'
  ], {grid: squareGrid(3), roofProviders: []});
  assert.deepEqual(noProviders.debug.groups, []);
  assert.ok(!noProviders.parts.some(part => part.kind === 'roof' || part.kind === 'door' && part.level === 1));
});

test('builds the veranda with printable geometry', () => {
  const tracked = new Set();
  const g = geometry(api, tracked, grid);
  try {
    const [deck] = veranda.build({
      outline: [[[0, 0], [32, 0], [32, 32], [0, 32]]],
      edges: [['wall', 'free', 'free', 'free']],
      floor: 32.25
    }, {g, gap: .25, wall: 2, cornice: 1.4, params: {pitch: 45}});
    assert.ok(Math.abs(deck.solid.boundingBox().min[1] - 1.65) < 1e-5);
    assert.ok(deck.solid.boundingBox().max[1] > 32);
    const elbow = groupContour(g, grid, [24, 25, 31], 6);
    const bevel = elbow.shape.toPolygons().flatMap(ring => ring.flatMap((a, i) => {
      const b = ring[(i + 1) % ring.length];
      return a[0] >= 32 && a[1] >= 32 && b[0] >= 32 && b[1] >= 32 &&
        a[0] !== b[0] && a[1] !== b[1] ? [[a, b]] : [];
    }));
    assert.equal(bevel.length, 1, 'The concave corner is one straight bevel');
    for (const radius of [3, 6]) {
      const {shape} = groupContour(g, grid, [25, 31], radius);
      assert.equal(g.components(shape).length, 1);
      assert.equal(g.components(g.offset(shape, -3)).length, 2, 'The bridge is solid through the wall section');
    }
  } finally {
    for (const object of [...tracked].reverse()) object.delete();
  }
});
