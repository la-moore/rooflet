import { test } from 'vitest';
import assert from 'node:assert/strict';
import {setImmediate} from 'node:timers/promises';
import Module from 'manifold-3d';
import {generate, stl} from '../src/geometry.ts';
import {defaultRules} from '../src/rules/default.ts';
import {cellKey, irregularGrid, squareGrid} from '../src/gen/quadGrid.ts';

const api = await Module();
api.setup();
function check(grid,cells,options={},rules) {
  const result = generate(api,cells,{grid,...options},rules);
  for (const part of result.parts) {
    assert.equal(part.status,'NoError',part.name);
    assert.equal(part.count,1,part.name+' '+grid.id+' '+[...cells]);
    assert.ok(part.volume>0,part.name);
    assert.deepEqual(part.overlaps??[],[],part.name+' '+grid.id+' '+[...cells]);
    const bytes = stl(part);
    assert.ok(bytes.byteLength>84);
  }
  // A slope never runs down onto a terrace of the same roof.
  const kinds = new Map();
  for (const group of result.debug.groups) {
    const key = group.level+':'+group.region, flat = group.kind==='flat';
    assert.ok(!kinds.has(key) || kinds.get(key)===flat,grid.id+' mixes a terrace and slopes: '+[...cells]);
    kinds.set(key,flat);
  }
  const parts = result.parts.filter(part=>part.kind==='roof');
  for (const group of result.debug.groups) {
    for (const cell of group.cells) {
      assert.ok(parts.some(part=>part.level===group.level && part.cells.includes(cell)),
        `Roof coverage for cell ${cell}, level ${group.level} in ${grid.id}`);
    }
  }
  const body = new api.Manifold(new api.Mesh(result.parts[0].mesh));
  try {
    for (const part of result.parts.filter(part=>part.kind==='roof')) {
      const roof = new api.Manifold(new api.Mesh(part.mesh));
      try {
        const gap = options.seatGap??options.gap??.25;
        const measured = body.minGap(roof,gap+.1);
        assert.ok(measured>=gap-.01,
          `Roof clearance ${measured} vs ${gap} at level ${part.level} in ${grid.id} for ${[...cells]}`);
      } finally { roof.delete(); }
    }
  } finally { body.delete(); }
  return result;
}
test('builds printable square houses with doors and chimneys', () => {
  const one = check(squareGrid(3),new Set(['4']));
  assert.equal(one.debug.wings.length,1);
  assert.ok(one.parts.some(p=>p.kind==='door'));
  assert.ok(one.parts.some(p=>p.kind==='chimney'),'A one-cell roof gets a chimney when it fits');
  assert.ok(check(squareGrid(3),new Set(['3','4','5'])).parts.some(p=>p.kind==='chimney'));
});

test.each(Array.from({length: 10}, (_, seed) => seed))('builds printable layouts on irregular grid %i', async seed => {
  const grid = irregularGrid({seed});
  for (let sample=0;sample<10;sample++) {
    const cells = new Set([cellKey((seed*19+sample*13)%grid.cells.length)]);
    const base = [...cells].map(Number);
    let state = 17+seed*31+sample;
    const random = n => Math.floor((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296*n);
    while (base.length<(sample===9?15:3+sample)) {
      const current = grid.cells[base[random(base.length)]];
      const candidates = current.neighbors.filter(id=>id!==null&&!base.includes(id));
      if (!candidates.length) continue;
      const id = candidates[random(candidates.length)];
      cells.add(cellKey(id));
      base.push(id);
    }
    for (let i=0;i<sample;i++) {
      const id = base[random(base.length)];
      let level = 1;
      while (cells.has(cellKey(id,level))) level++;
      if (level<=3) cells.add(cellKey(id,level));
    }
    const rules = structuredClone(defaultRules);
    rules.find(layer=>layer.id==='dormer').enabled = true;
    rules.find(layer=>layer.id==='roof').params.pitch.value = 20+random(26);
    const options = {height:28+2*random(11),wall:1.8+.2*random(7),gap:.05*random(21),
      // Roofs printed in the same plane as the body may fit with no clearance at all.
      seatGap:sample%2 ? 0 : .05*random(11)};
    check(grid,cells,options,rules);
    // The same houses with hipped strips and without roof grouping.
    const groups = rules.find(layer=>layer.id==='roofGroups');
    groups.rules.find(rule=>rule.id==='wings').enabled = false;
    check(grid,cells,options,rules);
    groups.enabled = false;
    check(grid,cells,options,rules);
    // Let the Vitest worker process messages between synchronous WASM runs.
    await setImmediate();
  }
}, 60_000);
