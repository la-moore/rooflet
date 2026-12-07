import { test } from 'vitest';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import {Vector3, Ray} from 'three';
import {generate as build, squareGrid, cellKey, stl} from '../src/geometry.ts';

import {assets} from '../src/tiles/assets.ts';
import {geometry} from '../src/gen/solid.ts';
import {defaultRules} from '../src/rules/default.ts';

const api = await Module();
api.setup();
const grid = squareGrid(19);

// Sample the actual solid in local print coordinates, including the outer rim
// beyond the backing panel, where the frame thickness can be measured.
test('builds recessed panels and separate glass behind flat frames', () => {
  const tracked = new Set();
  try {
   const g = geometry(api,tracked,grid);
   const edge = {x:0,y:0,base:0,angle:0};
   const front = (solid,x,z,direction=1) =>
    solid.rayCast([x,10*direction,z],[x,-10*direction,z])[0]?.position[1];
   const near = (actual,expected,message) => assert.ok(Math.abs(actual-expected)<1e-5,
    `${message}: expected ${expected}, got ${actual}`);
   const details = {
    panel:[.39,2],boards:[.39,0],doorTransom:[2,-1],brace:[0,0],
    cross:[.39,2],triple:[2.39,0],transom:[0,2.8],arch:[.39,2],skylight:[.39,2]
   };
   for (const asset of assets.filter(asset=>asset.id in details)) {
    const round = asset.kind==='skylight';
    const {solid,glass,z:insertZ} = asset.build({
     g,slot:{edge},gable:edge,storey:{base:0,top:32},z:16,gap:.25,wall:2,windowGlazing:true
    });
    const z = round?16:insertZ;
    const rim = round?4.75:asset.size[0]/2+.9;
    const face = front(solid,rim,z);
    const [x,offset] = details[asset.id];
    near(front(solid,x,z+offset),face,`${asset.id} detail must touch the build plate`);
    near(solid.boundingBox().max[1],face,`${asset.id} must have no protrusion`);
    near(face,1,`${asset.id} must project 1 mm from the wall`);
    near(face-front(solid,rim,z,-1),1,`${asset.id} frame thickness`);
    // Doors carry a recessed panel; windows a separate glass plate behind the lip.
    const recessed = asset.kind==='door' ? solid : glass;
    near(face-front(recessed,round?1.5:3,z+2),.5,`${asset.id} recess depth`);
    if (glass) {
     assert.ok(g.overlap(solid,glass)<1e-5,`${asset.id} glass must not overlap its frame`);
     assert.equal(g.components(glass).length,1);
     near(glass.boundingBox().max[1]-glass.boundingBox().min[1],1,`${asset.id} glass thickness`);
    }
   }
   const dormer = assets.find(asset=>asset.kind==='dormer');
   const {solid,glass} = dormer.build({g,anchor:{x:0,y:0,z:0,dx:0,dy:.5},gap:.25,windowGlazing:true});
   // The dormer prints face-down: wall, frame and hood all lie in the front plane.
   const face = solid.boundingBox().min[1];
   for (const [x,z,what] of [[4.5,0,'wall'],[3.8,2.2,'frame'],[5.5,5.5,'hood eave'],[0,9.5,'hood ridge']])
    near(front(solid,x,z,-1),face,`Dormer ${what} must touch the build plate`);
   near(front(glass,2,3.5,-1)-face,.5,'Dormer window recess depth');
   const {solid:open} = dormer.build({g,anchor:{x:0,y:0,z:0,dx:0,dy:.5},gap:.25});
   near(front(open,.39,3.5,-1),face,'Dormer mullion must touch the build plate');
   assert.ok(g.overlap(solid,glass)<1e-5,'Dormer glass must not overlap its frame');
  } finally {
   for (const object of [...tracked].reverse()) object.delete();
  }
});

const key = (x,y,level=0) => cellKey((y+9)*19+x+9,level);
const keys = cells=>new Set([...cells].map(cell=>key(...cell.split(',').map(Number))));
const generate = (api,cells,options={},rules) => build(api,keys(cells),{
 ...options, grid,
 assets:options.assets && new Map([...options.assets].map(([key,value])=>[[...keys([key])][0],value]))
},rules);
const first = new Set(['0,0']);
const parts = (cells, assets, options) => generate(api, cells, {assets, ...options}).parts;
test('fits a door into the plinth while keeping the floor intact', () => {
  for (const [wall,gap] of [[1.8,.15],[2,.25],[3,.5]]) {
   const result = parts(first,new Map([['0,0',{door:2}]]),{wall,gap});
   const body = new api.Manifold(new api.Mesh(result.find(part=>part.kind==='body').mesh));
   const door = result.find(part=>part.kind==='door');
   const {x,y} = door.edge;
   const threshold = (offset,depth) =>
    body.rayCast([x+offset,y+depth,6],[x+offset,y+depth,0])[0]?.position[2];
   try {
    assert.ok(Math.abs(threshold(0,-wall-.2)-2)<1e-5,'The floor stays full thickness behind the door');
    assert.ok(Math.abs(threshold(0,-wall/2)-2)<1e-5,'The opening reaches the top of the floor');
    for (const offset of [-5,0,5]) {
     for (const depth of [.1,.5,1.5]) {
      assert.equal(threshold(offset,depth),undefined,'The notch cuts through the full height and depth of the plinth');
     }
    }
    const frame = new api.Manifold(new api.Mesh(door.mesh));
    try {
     assert.ok(Math.abs(frame.boundingBox().min[2]-gap)<1e-5,'The frame fills the notch down to the assembly gap');
    } finally {
     frame.delete();
    }
    assert.ok(threshold(6.5,.5)>wall+1,'The plinth stays intact beside the door');
    assert.deepEqual(door.overlaps??[],[]);
   } finally {
    body.delete();
   }
  }
});
const fixtures = [
 ['0,0'],
 ['0,0','0,-1'],
 ['0,0','1,0','2,0'],
 ['0,0','1,0','0,1'],
 ['1,0','1,1','0,1','2,1','1,2'],
 ['0,0','1,0','2,0','0,1','1,1','2,1','0,2','1,2','2,2'],
 ['0,0','1,0','2,0','3,0','4,0','5,0','6,0','7,0','8,0'],
];
const doors = result => result.filter(part => part.kind === 'door');
test('places facade assets deterministically on exterior slots', () => {
  for (const fixture of fixtures) {
   const cells = new Set(fixture);
   const result = generate(api,cells);
   assert.equal(doors(result.parts).length,1);
   assert.ok(result.parts.filter(part=>part.kind==='chimney').length<=1);
   assert.ok(result.parts.some(part=>part.kind==='window'));
   for (const slot of result.debug.slots) {
    assert.ok(!keys(cells).has(String(grid.cells[slot.cell].neighbors[slot.side])));
    assert.ok(!(slot.door && slot.window));
   }
   assert.deepEqual(generate(api,new Set([...fixture].reverse())),result);
   assert.deepEqual(generate(api,cells),result);
  }
});

test('varies window placements by storey and respects facade rules', () => {
  const facadeCells = new Set(['0,0','1,0','2,0','3,0','4,0']);
  const frontage = generate(api,facadeCells).debug.slots;
  for (const side of [0,2]) {
   const slots = frontage.filter(slot=>slot.side===side);
   assert.ok(new Set(slots.filter(slot=>slot.window).map(slot=>slot.window)).size<=1,'One window style per facade');
  }
  // Windows are scattered: a tower does not repeat one row of windows on every storey.
  {
   const tower = new Set(['0,0','1,0','0,1','1,1','0,0,1','1,0,1','0,1,1','1,1,1','0,0,2','1,0,2','0,1,2','1,1,2']);
   let varied = 0;
   for (let seed=0;seed<6;seed++) {
    const rows = [0,1,2].map(level=>generate(api,tower,{seed}).debug.slots
     .filter(slot=>slot.level===level).map(slot=>slot.cell+':'+slot.side+':'+Boolean(slot.window||slot.door&&level)).sort().join());
    if (new Set(rows.slice(1)).size>1 || rows[1]!==rows[2]) varied++;
   }
   assert.ok(varied>=3,'Storeys get different window layouts');
  }

  const alternate = structuredClone(defaultRules);
  alternate.find(layer=>layer.id==='doors').rules[1].enabled = true;
  assert.equal(new Set(doors(generate(api,facadeCells,{},alternate).parts)
   .map(part=>part.edge.angle)).size,2);

  const blocked = generate(api,new Set(['-1,0','0,0','0,0,1']),{chimney:false});
  const upper = blocked.debug.slots.find(slot=>slot.level===1 && slot.side===3);
  assert.ok(upper.roles.upperFloor);
});

// Every window design is one printable solid with a flat face and its own
// glass plate, whether glazed or open, and it fits a plain wall.
test('builds printable window frames and glazing across clearances', () => {
  const tracked = new Set();
  try {
   const g = geometry(api,tracked,grid);
   const edge = {x:0,y:0,base:0,angle:0};
   for (const asset of assets.filter(asset=>asset.kind==='window')) for (const windowGlazing of [false,true]) for (const gap of [.15,.25,.35,.5]) {
    const {solid,glass,w} = asset.build({g,slot:{edge},storey:{base:0,top:32,level:1},gap,wall:2,windowGlazing});
    const label = `${asset.id}${windowGlazing ? ' glazed' : ''} gap ${gap}`;
    assert.equal(solid.status(),'NoError',label);
    assert.equal(g.components(solid).length,1,`${label} must be one piece`);
    assert.ok(Math.abs(solid.boundingBox().max[1]-1)<1e-5,`${label} face must stay flat`);
    assert.ok(w+2.4<=24,`${label} is too wide for a 32 mm cell`);
    if (windowGlazing) {
     assert.equal(g.components(glass).length,1,`${label} glass must be one plate`);
     assert.ok(g.overlap(solid,glass)<1e-5,`${label} glass must not overlap its frame`);
    } else assert.equal(glass,undefined);
   }
  } finally {
   for (const object of [...tracked].reverse()) object.delete();
  }
});

// The insert clearance widens only the hole in the wall: the printed window or door
// keeps its size, and its peg clears the wall by the clearance on every side.
test('keeps wall inserts at their size and widens only the wall hole', () => {
  const tracked = new Set();
  try {
   const g = geometry(api,tracked,grid);
   const edge = {x:0,y:0,base:0,angle:0};
   for (const asset of assets.filter(asset=>asset.kind==='window' || asset.kind==='door')) for (const level of [0,1]) {
    const storey = {level,base:0,top:32};
    const tight = asset.build({g,slot:{edge},storey,gap:0,wall:2});
    for (const gap of [.25,.5,1]) {
     const label = `${asset.id} level ${level} gap ${gap}`;
     const loose = asset.build({g,slot:{edge},storey,gap,wall:2});
     assert.ok(Math.abs(loose.solid.volume()-tight.solid.volume())<1e-3,`${label} must keep its size`);
     assert.ok(loose.cutter.volume()>tight.cutter.volume(),`${label} hole must grow`);
     const wall = g.subtract(g.cube(80,2,80,0,-1,loose.z),loose.cutter);
     const clearance = loose.peg.minGap(wall,gap+.1);
     assert.ok(clearance>=gap-.01,`${label} peg clears the wall by ${clearance}`);
    }
   }
  } finally {
   for (const object of [...tracked].reverse()) object.delete();
  }
});

// Measure the exported solid from the front of the south facade.
function frontAt(part,x,z){
 const {vertProperties,triVerts,numProp}=part.mesh;
 const ray=new Ray(new Vector3(part.edge.x+x,part.edge.y+4,part.z+z),new Vector3(0,-1,0));
 const vertices=[new Vector3(),new Vector3(),new Vector3()];
 const hit=new Vector3();
 let front=-Infinity;
 for(let i=0;i<triVerts.length;i+=3){
  for(let j=0;j<3;j++)vertices[j].fromArray(vertProperties,triVerts[i+j]*numProp);
  if(ray.intersectTriangle(...vertices,false,hit))front=Math.max(front,hit.y);
 }
 return front;
}

test('varies asset styles and fits arched windows into the wall', () => {
  const styles = {window:new Set(),door:new Set(),chimney:new Set()};
  for (let seed=0;seed<20;seed++) {
   const result = parts(new Set(fixtures[2]),undefined,{seed});
   for (const part of result) if (styles[part.kind] && !part.round) styles[part.kind].add(part.name.split(' · ')[1]);
   assert.deepEqual(parts(new Set(fixtures[2]),undefined,{seed}),result);
  }
  for (const [kind,variants] of Object.entries(styles)) {
   if (kind!=='chimney') assert.ok(variants.size>=4,`Expected varied ${kind}s, got ${[...variants]}`);
   else assert.equal(variants.size,4);
  }
  assert.ok(!parts(first,undefined,{chimney:false}).some(part=>part.kind==='chimney'));

  for(const kind of ['window','door','chimney']){
   const volumes=new Set();
   const styles=kind==='window'?3:4;
   for(let style=0;style<styles;style++){
    const assets=new Map([['0,0',{
     door:0,doorVariant:style,windows:[false,false,style+1,false],chimney:[16,16],chimneyVariant:style,
    }]]);
    const part=parts(first,assets).find(p=>p.kind===kind);
    assert.equal(part.status,'NoError');
    assert.equal(part.count,1);
    assert.ok(part.volume>0);
    volumes.add(Math.round(part.volume*100));
   }
   assert.equal(volumes.size,styles,`Unexpected number of geometries for ${kind}`);
  }

  // On the south facade, a raised vertex inside the central strip marks a mullion.
  for(const [style,hasMullion] of [[1,true],[2,false],[3,false]]){
   const assets=new Map([['0,0',{door:0,windows:[false,false,style,false]}]]);
   const window=parts(first,assets).find(part=>part.kind==='window');
   const {vertProperties:vertices,numProp}=window.mesh;
   let foundMullion=false;
   for(let i=0;i<vertices.length;i+=numProp){
    const [x,y,z]=vertices.subarray(i,i+3);
    if(Math.abs(x-window.edge.x)<.65 && y>window.edge.y+.75 && Math.abs(z-window.z)<5){
     foundMullion=true;
    }
   }
   assert.equal(foundMullion,hasMullion,`Unexpected central mullion for window style ${style}`);
  }

  const windowWithStyle=style=>parts(first,new Map([
   ['0,0',{door:0,windows:[false,false,style,false]}]
  ])).find(part=>part.kind==='window');
  assert.deepEqual(windowWithStyle(4),windowWithStyle(3),'Old sill windows use the transom variant');
  for(const [style,points] of [[1,[[0,2],[2,0]]],[2,[[-2,0],[2,0]]],[3,[[0,2.8]]]]){
   const window=windowWithStyle(style);
   const frame=frontAt(window,6,0);
   for(const [x,z] of points){
    assert.ok(Math.abs(frontAt(window,x,z)-frame)<1e-5,`Window style ${style} must sit flush with the frame`);
   }
  }

  const archRules = structuredClone(defaultRules);
  archRules.find(layer=>layer.id==='windows').rules[0].params.set.value = ['arch'];
  archRules.find(layer=>layer.id==='doors').enabled = false;
  const arches = generate(api,first,{chimney:false},archRules);
  const arch = arches.parts.find(part=>part.kind==='window');
  assert.ok(arch?.name.endsWith('Арочное окно'));
  assert.equal(arch.z,16);
  assert.equal(windowWithStyle(1).z,16);
  assert.equal(arch.status,'NoError');
  assert.equal(arch.count,1);
  assert.ok(arch.volume>0 && !arch.overlaps?.length);
  // Use the south wall for the front-facing ray used by frontAt.
  const southArch = arches.parts.find(part=>part.kind==='window' && part.edge.angle===0);
  assert.ok(southArch);
  const southShell = {...arches.parts.find(part=>part.kind==='body'),edge:southArch.edge,z:southArch.z};
  assert.ok(frontAt(southArch,1,6.8)>frontAt(southArch,1,3));
  assert.equal(frontAt(southArch,5.5,5.5),-Infinity);
  assert.ok(frontAt(southShell,0,5)<southArch.edge.y-2);
  assert.ok(Math.abs(frontAt(southShell,5.5,5.5)-southArch.edge.y)<1e-5);
});

// Roof inserts are on by default; tests switch them individually.
const withoutRoofInserts = () => {
 const rules = structuredClone(defaultRules);
 for (const id of ['skylight','dormer']) rules.find(layer=>layer.id===id).enabled = false;
 return rules;
};
const strip = new Set(['0,0','1,0','2,0','3,0']);

const terrace = new Set(['0,0','1,0','2,0','0,1','1,1','2,1','0,2','1,2','2,2']);

test('places roof windows, skylights and dormers on eligible roofs', () => {
  assert.ok(['skylight','dormer'].every(id=>defaultRules.find(layer=>layer.id===id)?.enabled),
   'Every layer is enabled by default');
  const skylightRules = withoutRoofInserts();
  const skylightLayer = skylightRules.find(layer=>layer.id==='skylight');
  assert.ok(skylightLayer, 'Skylights are available in the rules panel');
  assert.ok(!generate(api,first,{},skylightRules).parts.some(part=>part.kind==='skylight'));
  skylightLayer.enabled = true;
  const withSkylight = generate(api,strip,{},skylightRules);
  const skylight = withSkylight.parts.find(part=>part.kind==='skylight');
  assert.equal(skylight?.name,'Мансардное окно');
  const frame = withSkylight.debug.slots.find(slot=>slot.roles.gableEnd &&
   cellKey(slot.cell,slot.level)===skylight.partCell && slot.side===skylight.side);
  assert.ok(frame,'The skylight must be on a gable');
  const {vertProperties:windowVertices,numProp:stride} = skylight.mesh;
  assert.equal(skylight.round,true);
  const depths = [];
  let maxRadius = 0;
  for (let i=0;i<windowVertices.length;i+=stride) {
   const [x,y,z] = windowVertices.subarray(i,i+3);
   const across = (x-skylight.edge.x)*frame.edge.dy-(y-skylight.edge.y)*frame.edge.dx;
   maxRadius = Math.max(maxRadius,Math.hypot(across,z-skylight.z));
   depths.push((x-frame.edge.x)*frame.edge.dx+(y-frame.edge.y)*frame.edge.dy);
  }
  assert.ok(Math.abs(maxRadius-5)<1e-4,'The printed frame must have a circular outline');
  assert.ok(Math.max(...depths)-Math.min(...depths)<5.5,'The frame must stand vertically');
  const flat = generate(api,terrace,{},skylightRules);
  assert.ok(flat.debug.groups.every(group=>group.kind==='flat'));
  assert.ok(!flat.parts.some(part=>part.kind==='skylight'));
  const hipped = build(api,new Set(['108','107','106']),{seed:1},skylightRules);
  assert.deepEqual(hipped.debug.groups.map(group=>group.kind),['hip']);
  assert.ok(!hipped.parts.some(part=>part.kind==='skylight'));
  assert.equal(skylight.count,1);
  assert.equal(skylight.status,'NoError');
  assert.ok(skylight.volume>0);
  assert.ok(withSkylight.parts.every(part=>!part.overlaps?.length));
  assert.ok(withSkylight.parts.find(part=>part.kind==='roof').volume <
   generate(api,strip,{},withoutRoofInserts()).parts.find(part=>part.kind==='roof').volume);

  const openWindowRules = structuredClone(skylightRules);
  openWindowRules.find(layer=>layer.id==='windows').rules[0].params.set.value = ['cross'];
  openWindowRules.find(layer=>layer.id==='doors').enabled = false;
  openWindowRules.find(layer=>layer.id==='dormer').enabled = true;
  // Full density leaves room for every kind of roof insert.
  const openWindows = generate(api,strip,{density:1},openWindowRules);
  {
   // Chimney and dormer are limited only by room on the slope, even on a small roof.
   const small = generate(api,new Set(['0,0','1,0']),{},openWindowRules).parts;
   assert.ok(!small.some(part=>part.kind==='skylight'),'The skylight keeps its roof size limit');
   const tower = generate(api,new Set(['0,0','1,0','2,0','3,0','0,0,1']),{},openWindowRules).parts;
   assert.ok(tower.some(part=>part.kind==='chimney'),'The chimney lands wherever it fits');
   const single = generate(api,first,{},openWindowRules).parts;
   assert.ok(single.some(part=>part.kind==='chimney'),'A one-cell roof gets a chimney when it fits');
   for (const result of [small,tower,single,openWindows.parts]) {
    const cells = result.filter(part=>['chimney','skylight','dormer'].includes(part.kind)).map(part=>part.partCell);
    assert.equal(new Set(cells).size,cells.length,'One roof insert per roof cell');
   }
   assert.ok(!single.some(part=>part.kind==='dormer'),'A one-cell roof holds only one roof insert');
   for (const result of [small,tower,single,openWindows.parts]) for (const part of result) {
    assert.equal(part.status,'NoError',part.name);
    assert.equal(part.count,1,part.name);
    assert.ok(!part.overlaps?.length,`${part.name} overlaps ${part.overlaps}`);
   }
  }
  for (const kind of ['window','skylight','dormer']) {
   const part = openWindows.parts.find(part=>part.kind===kind && (kind!=='window'||part.edge.angle===0));
   assert.ok(part, `Expected an unglazed ${kind}`);
   assert.equal(part.status,'NoError');
   assert.equal(part.count,1);
   assert.ok(!part.overlaps?.length);
   if (kind==='window') {
    assert.equal(frontAt(part,2,2),-Infinity,'Window panes must be through-openings');
    assert.ok(Number.isFinite(frontAt(part,0,2)),'The mullion must stay in the exported mesh');
   }
  }

  {
   // Glazing is a global option: a separate clear plate per window, skylight and dormer.
   const glazed = generate(api,strip,{glazing:true,density:1},openWindowRules);
   assert.ok(!openWindows.parts.some(part=>part.kind==='glass'),'Open windows have no glass');
   for (const host of ['window','skylight','dormer']) {
    const frames = glazed.parts.filter(part=>part.kind===host);
    const panes = glazed.parts.filter(part=>part.kind==='glass' && part.host===host);
    assert.ok(frames.length,`Expected a glazed ${host}`);
    assert.equal(panes.length,frames.length,`Every ${host} gets its own glass`);
   }
   for (const part of glazed.parts) {
    assert.equal(part.status,'NoError',part.name);
    assert.equal(part.count,1,part.name);
    assert.ok(part.volume>0,part.name);
    assert.ok(!part.overlaps?.length,`${part.name} overlaps ${part.overlaps}`);
   }
  }

});

test('cuts open panes and recessed dormer pockets', () => {
  const tracked = new Set();
  try {
   const g = geometry(api,tracked,grid);
   const edge = {x:0,y:0,base:0,angle:0};
   for (const asset of assets.filter(asset=>['window','skylight','dormer'].includes(asset.kind))) {
    const {solid} = asset.build({
     g,slot:{edge},gable:edge,storey:{base:0,top:32},z:16,gap:.25,wall:2,windowGlazing:false,
     anchor:{x:0,y:0,z:0,dx:0,dy:.5}
    });
    if (asset.kind==='dormer') {
     // The dormer is solid: its pane is a blind pocket in the front face.
     const face = solid.boundingBox().min[1];
     const hit = solid.rayCast([1,-10,3.5],[1,10,3.5])[0]?.position[1];
     assert.ok(Math.abs(hit-face-1.5)<1e-5,`${asset.id} pane must be a 1.5 mm pocket`);
    } else {
     // Rails cross some lights, so look through a few points of the pane.
     const probes = [[1,18],[1.5,17],[2.4,16.5],[-1.6,15]];
     assert.ok(probes.some(([x,z])=>solid.rayCast([x,10,z],[x,-10,z]).length===0),`${asset.id} pane must be open`);
    }
    assert.equal(solid.status(),'NoError');
    assert.equal(g.components(solid).length,1);
   }
  } finally {
   for (const object of [...tracked].reverse()) object.delete();
  }


});

test('builds door pegs as frames with optional glass', () => {
  // A door's peg is a frame like a window's; its glass is open, or one plate filling the hollow.
  const tracked = new Set();
  try {
   const g = geometry(api,tracked,grid);
   const edge = {x:0,y:0,base:0,angle:0};
   const glazedDoors = {doorTransom:[1.5,7.2],sidelights:[6,1.5],glazedDoor:[1,5],porthole:[1,5]};
   for (const level of [0,1]) for (const windowGlazing of [false,true]) {
    for (const asset of assets.filter(asset=>asset.kind==='door')) {
     const {solid,glass,z} = asset.build({g,slot:{edge},storey:{level,base:0,top:32},gap:.25,wall:2,windowGlazing});
     const section = g.track(g.turn(solid,90,0,0).slice(-1.5));
     assert.ok(g.components(section).length===1 && section.toPolygons().length===2,`${asset.id} peg must be a frame`);
     assert.equal(solid.status(),'NoError');
     assert.equal(g.components(solid).length,1,asset.id);
     const pane = glazedDoors[asset.id];
     assert.equal(!!glass,windowGlazing && !!pane,`${asset.id} glass plate`);
     if (!pane) continue;
     const [x,dz] = pane;
     if (!windowGlazing) assert.equal(solid.rayCast([x,10,z+dz],[x,-10,z+dz]).length,0,`${asset.id} pane must be open`);
     else {
      assert.ok(g.overlap(solid,glass)<1e-5,`${asset.id} glass must not overlap the door`);
      assert.equal(g.components(glass).length,1);
      assert.ok(glass.rayCast([x,10,z+dz],[x,-10,z+dz]).length>0,`${asset.id} glass must cover the pane`);
     }
    }
   }
  } finally {
   for (const object of [...tracked].reverse()) object.delete();
  }
});

test('fits removable dormers into pitched roofs', () => {
  const dormerRules = withoutRoofInserts();
  const dormerLayer = dormerRules.find(layer=>layer.id==='dormer');
  assert.ok(dormerLayer, 'Dormers are available in the rules panel');
  assert.ok(!generate(api,first,{},dormerRules).parts.some(part=>part.kind==='dormer'));
  dormerLayer.enabled = true;
  for (const pitch of [20,45]) {
   const roofRule = dormerRules.find(layer=>layer.id==='roof');
   roofRule.params.pitch.value = pitch;
   const result = generate(api,strip,{},dormerRules);
   const dormer = result.parts.find(part=>part.kind==='dormer');
   assert.equal(dormer?.name,'Слуховое окно (дормер)');
   assert.ok(keys(strip).has(dormer.partCell));
   assert.ok(stl(dormer).byteLength>84);
   assert.ok(result.parts.every(part=>part.status==='NoError' && part.count===1 && !part.overlaps?.length));
   const roof = result.parts.find(part=>part.kind==='roof');
   const uncutRules = withoutRoofInserts();
   uncutRules.find(layer=>layer.id==='roof').params.pitch.value = pitch;
   const uncut = generate(api,strip,{},uncutRules)
    .parts.find(part=>part.kind==='roof');
   const roofSolid = new api.Manifold(new api.Mesh(roof.mesh));
   const uncutSolid = new api.Manifold(new api.Mesh(uncut.mesh));
   // The opening runs through a sleeve down to the print bed, adding a handle.
   assert.ok(roofSolid.genus()>uncutSolid.genus(),'The dormer needs an opening in the roof');
   uncutSolid.delete();
   const dormerSolid = new api.Manifold(new api.Mesh(dormer.mesh));
   try {
    assert.ok(roofSolid.minGap(dormerSolid,.5)<1e-4,'The dormer base must contact the roof');
   } finally {
    dormerSolid.delete();
    roofSolid.delete();
   }
  }
  assert.ok(!generate(api,terrace,{},dormerRules).parts.some(part=>part.kind==='dormer'));
});

test('builds support-free dormers with closed tapered backs', () => {
  const tracked = new Set();
  try {
   const g = geometry(api,tracked,grid);
   const asset = assets.find(asset=>asset.kind==='dormer');
   const {solid} = asset.build({g,anchor:{x:0,y:0,z:0,dx:0,dy:.5},gap:.25});
   const rearAt = z => solid.rayCast([.1,12,z],[.1,-8,z])[0]?.position[1];
   assert.ok(rearAt(5)>rearAt(8)+1,'The rear of the dormer must taper into the roof slope');
   // Even on a shallow roof the window opening must not break out through the back:
   // a ray parallel to the slope, just above it, hits the rear wall before the window.
   for (const dy of [.36,.5,1,1.5,2.5]) for (const windowGlazing of [false,true]) {
    const {solid:shallow} = asset.build({g,anchor:{x:0,y:0,z:0,dx:0,dy},gap:.25,windowGlazing});
    // Printed on its front face, nothing may face the bed except the window
    // pocket's floor, which bridges between the pocket walls.
    const bed = shallow.boundingBox().min[1], floor = bed+1.5;
    const mesh = shallow.getMesh();
    const at = i => [0,1,2].map(c=>mesh.vertProperties[i*mesh.numProp+c]);
    for (let t = 0; t<mesh.numTri; t++) {
     const [a,b,c] = [0,1,2].map(k=>at(mesh.triVerts[3*t+k]));
     const u = b.map((v,i)=>v-a[i]), w = c.map((v,i)=>v-a[i]);
     const n = [u[1]*w[2]-u[2]*w[1],u[2]*w[0]-u[0]*w[2],u[0]*w[1]-u[1]*w[0]];
     const length = Math.hypot(...n);
     if (length<1e-9 || n[1]/length>-.71) continue;
     const y = Math.min(a[1],b[1],c[1]);
     assert.ok(y<bed+1e-4 || Math.abs(y-floor)<1e-4,`Dormer overhang at y=${y} (slope ${dy})`);
    }
    for (const z of [1,2,3]) {
     const hit = shallow.rayCast([0,30,z+30*dy],[0,-10,z-10*dy])[0]?.position[1];
     assert.ok(hit>1,`Dormer rear must be closed (slope ${dy}, ${z} mm above the roof)`);
    }
   }
  } finally {
   for (const object of [...tracked].reverse()) object.delete();
  }
});

// Automatic chimneys and dormers sit wholly on one roof plane, clear of
// ridges, hips, valleys, gable ends and eaves.
test('keeps chimneys and dormers inside their roof planes', () => {
  const rules = withoutRoofInserts();
  rules.find(layer=>layer.id==='dormer').enabled = true;
  const layouts = [
   ['0,0','1,0','2,0','3,0'],
   ['0,0','1,0','2,0','0,1','1,1','2,1','0,2','1,2','2,2'],
   ['0,0','1,0','2,0','3,0','0,1','0,2','0,3']
  ];
  let placed = 0;
  for (const layout of layouts) {
   const result = generate(api,new Set(layout),{},rules);
   for (const part of result.parts.filter(part=>['chimney','dormer'].includes(part.kind))) {
    placed++;
    const solid = new api.Manifold(new api.Mesh(part.mesh));
    const plan = solid.project();
    const onPlane = result.debug.anchors.filter(anchor=>anchor.level===part.level && anchor.face).some(anchor=>{
     const face = new api.CrossSection(anchor.face,'Positive');
     const inner = face.offset(-1.4,'Miter',2,32);
     const outside = plan.subtract(inner);
     const area = outside.area();
     for (const object of [outside,inner,face]) object.delete();
     return area<1e-3;
    });
    // The roof prints standing on its eaves: the opening under the insert is
    // wrapped in a sleeve that reaches the print bed instead of hanging in the hollow.
    const outline = plan.hull();
    const sleeved = result.parts.filter(roof=>roof.kind==='roof' && roof.level===part.level).some(roof=>{
     const roofSolid = new api.Manifold(new api.Mesh(roof.mesh));
     const section = roofSolid.slice(roofSolid.boundingBox().min[2]+.1);
     const found = section.toPolygons().some(ring=>{
      const hole = new api.CrossSection([ring],'NonZero');
      const outside = hole.subtract(outline);
      const ok = hole.area()>4 && outside.area()<1e-3;
      outside.delete(); hole.delete();
      return ok;
     });
     section.delete(); roofSolid.delete();
     return found;
    });
    outline.delete();
    plan.delete();
    solid.delete();
    assert.ok(onPlane,`${part.kind} in ${layout} must stay on one roof plane, clear of its edges`);
    assert.ok(sleeved,`${part.kind} in ${layout} needs a sleeve down to the print bed`);
   }
  }
  assert.ok(placed>=4,'Expected chimneys and dormers on the sample roofs');
});

test('keeps insert pegs thick enough to print', () => {
  // The peg that goes into the wall opening must have printable walls (>= 1 mm).
  const tracked = new Set();
  try {
   const g = geometry(api,tracked,grid);
   const edge = {x:0,y:0,base:0,angle:0};
   const half = .49; // arcs are polygons: a chord sits a hair inside 1 mm
   for (const windowGlazing of [false,true]) for (const small of [false,true]) {
    for (const asset of assets.filter(asset=>['window','door','skylight'].includes(asset.kind))) {
     if (small && asset.kind!=='window') continue;
     const {solid} = asset.build({g,slot:{edge},gable:edge,storey:{base:0,top:32},z:16,gap:.25,wall:2,windowGlazing},{small});
     // Cut across the peg inside the wall, behind the frame (local -y is into the wall).
     const ring = g.track(g.turn(solid,90,0,0).slice(-1.5));
     const opened = g.offset(g.offset(ring,-half),half);
     const loss = ring.area()-opened.area();
     assert.ok(ring.area()>0 && loss<.02*ring.area(),
      `${asset.id}${small?' small':''}${windowGlazing?' glazed':''} peg wall thinner than 1 mm (lost ${loss.toFixed(2)} of ${ring.area().toFixed(2)})`);
    }
   }
  } finally {
   for (const object of [...tracked].reverse()) object.delete();
  }
});


test('builds flush doors and restricts barn gates to wide ground facades', () => {
  // Doors drawn on a flush leaf: one flat face (printed face-down), grooves and
  // recessed panes 0.5 mm deep, a single printable part in any slot.
  const designed = ['archedBoards','doubleDoor','sidelights','dutch','glazedDoor','porthole','barn'];
  const doorAssets = assets.filter(asset=>asset.kind==='door');
  assert.deepEqual(doorAssets.map(asset=>asset.id).slice(4),designed);
  assert.deepEqual(defaultRules.find(layer=>layer.id==='doors').params.set.value,doorAssets.map(asset=>asset.id));
  const tracked = new Set();
  try {
   const g = geometry(api,tracked,grid);
   const edge = {x:0,y:0,base:0,angle:0};
   for (const id of designed) for (const level of [0,1]) {
    const asset = doorAssets.find(asset=>asset.id===id);
    const {solid,peg,z,w,h} = asset.build({g,slot:{edge},storey:{level,base:0,top:32},gap:.25,wall:2});
    assert.equal(solid.status(),'NoError',id);
    assert.equal(g.components(solid).length,1,id);
    assert.deepEqual([w,h],asset.size,id);
    const box = solid.boundingBox();
    assert.ok(Math.abs(box.max[1]-1)<1e-5,`${id} must have no protrusion`);
    assert.ok(box.max[0]-box.min[0]>=w+2.4-1e-5,`${id} frame covers the opening`);
    assert.ok(g.overlap(solid,peg)>0,`${id} peg is part of the door`);
    // Every point of the face is either on the build plate or 0.5 mm back.
    const depths = new Set();
    for (let x=-w/2;x<=w/2;x+=.3) for (let dz=-h/2+.3;dz<h/2;dz+=.3) {
     const hit = solid.rayCast([x,5,z+dz],[x,-5,z+dz])[0]?.position[1];
     if (hit!==undefined) depths.add(Math.round(hit*100)/100);
    }
    assert.deepEqual([...depths].sort(),[.5,1],`${id} face depths`);
   }
  } finally {
   for (const object of [...tracked].reverse()) object.delete();
  }
  // Each design fits a single slot and leaves every part valid.
  for (const [index,asset] of doorAssets.entries()) {
   const result = parts(first,new Map([['0,0',{door:2,doorVariant:index}]]));
   const door = result.find(part=>part.kind==='door');
   assert.ok(door?.name.endsWith(asset.title),`${asset.id} is placed`);
   for (const part of result) {
    assert.equal(part.status,'NoError',part.name);
    assert.equal(part.count,1,part.name);
    assert.ok(part.volume>0 && !part.overlaps?.length,`${part.name} overlaps ${part.overlaps}`);
   }
  }
  // Barn gates only go on a ground-floor facade of three or more slots.
  const barnRules = structuredClone(defaultRules);
  barnRules.find(layer=>layer.id==='doors').params.set.value = ['barn'];
  assert.ok(!generate(api,new Set(['0,0','1,0']),{},barnRules).parts.some(part=>part.kind==='door'));
  const long = generate(api,new Set(['0,0','1,0','2,0']),{},barnRules);
  const barn = long.parts.find(part=>part.kind==='door');
  assert.ok(barn?.name.endsWith('Амбарные ворота'));
  assert.equal(barn.level,0);
  assert.ok(long.parts.every(part=>part.status==='NoError' && part.count===1 && !part.overlaps?.length));
});

test('fills more slots as asset density increases', () => {
  // Asset density: the share of free wall slots and roof cells that get inserts.
  const counts = density => {
   const parts = generate(api,strip,{density}).parts;
   const count = kinds => parts.filter(part=>kinds.includes(part.kind)).length;
   assert.ok(parts.every(part=>part.status==='NoError' && part.count===1 && !part.overlaps?.length));
   return {windows:count(['window']),doors:count(['door']),roof:count(['chimney','skylight','dormer'])};
  };
  const [empty,half,full] = [0,.5,1].map(counts);
  assert.deepEqual(empty,{windows:0,doors:1,roof:0},'Zero density keeps only the main door');
  assert.ok(half.windows<full.windows && half.roof<=full.roof && full.roof>1,'More density fills more of the house');
  assert.equal(generate(api,strip,{density:1}).parts.filter(part=>part.kind==='chimney').length,1,'Never more than one chimney');
});
