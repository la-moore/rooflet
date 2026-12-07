import { expect, test } from 'vitest';
import {createHash} from 'node:crypto';
import Module from 'manifold-3d';
import {generate} from '../src/gen/pipeline.ts';
import {rectangularGrid, squareGrid, irregularGrid} from '../src/gen/quadGrid.ts';

const api = await Module();
api.setup();
const fixtures = [
  ['square strip', squareGrid(7), ['24', '25', '26']],
  ['square elbow', squareGrid(7), ['24', '25', '26', '31', '38']],
  ['corner around tower', squareGrid(7), ['24', '24,1', '25', '31']],
  ['square block', squareGrid(7), ['16', '17', '18', '23', '24', '25', '30', '31', '32']],
  ...[1, 11, 53].map(seed => [
    'curved strip ' + seed,
    rectangularGrid({width: 224, depth: 224, columns: 7, rows: 7, seed}),
    ['24', '25', '26']
  ]),
  ...[2, 7].map(seed => {
    const grid = irregularGrid({seed});
    return ['irregular pair ' + seed, grid, ['0', String(grid.cells[0].neighbors.find(id => id !== null))]];
  })
];
test('matches the reference geometry hashes', async () => {
  const actual = Object.fromEntries(fixtures.map(([name, grid, cells], seed) => [
    name, createHash('sha256').update(JSON.stringify(generate(api, cells, {grid, seed}))).digest('hex')
  ]));
  await expect(JSON.stringify(actual, null, 2) + '\n').toMatchFileSnapshot('./generation.golden.json');
});
