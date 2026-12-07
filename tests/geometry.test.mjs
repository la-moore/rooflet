import { test } from 'vitest';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import {unzipSync} from 'three/addons/libs/fflate.module.js';
import {generate, irregularGrid, squareGrid, cellKey, stl} from '../src/geometry.ts';
import {stlZip,fileName} from '../src/gen/export.ts';
import {geometry} from '../src/gen/solid.ts';
import {roofReliefCuts,roofReliefReferences} from '../src/gen/layers/roofRelief.ts';
import {defaultRules} from '../src/rules/default.ts';
import {printArea} from '../src/printArea.ts';

const api = await Module();
api.setup();
const grid = squareGrid(7);
const key = (x,y,z=0)=>cellKey((y+3)*7+x+3,z);
const cells = points=>new Set(points.map(point=>key(...point)));
const build = (points,options={},rules) => generate(api,cells(points),{grid,...options},rules);
const roofs = result=>result.parts.filter(part=>part.kind==='roof');
const solid = ({mesh})=>new api.Manifold(new api.Mesh(mesh));

test('cuts printable tile and metal relief into sloped roofs', () => {
  const house = [[0,0],[1,0],[0,0,1]];
  const plain = build(house);
  assert.deepEqual(build(house,{roofRelief:'plain'}),plain);
  const [tiles,metal] = ['tile','metal'].map(roofRelief=>build(house,{roofRelief}));
  for (const result of [tiles,metal]) {
   assert.deepEqual(result.parts.filter(part=>part.kind!=='roof'),
    plain.parts.filter(part=>part.kind!=='roof'));
   assert.equal(roofs(result).length,roofs(plain).length);
   for (const [index,roof] of roofs(result).entries()) {
    assert.ok(roof.volume<roofs(plain)[index].volume,'Roof relief is part of the solid');
    assert.equal(roof.status,'NoError');
    assert.equal(roof.count,1);
    assert.equal(roof.overlaps,undefined);
   }
  }
  assert.notEqual(roofs(tiles)[0].volume,roofs(metal)[0].volume);

  const terrace = Array.from({length:9},(_,i)=>[i%3-1,Math.floor(i/3)-1]);
  assert.deepEqual(build(terrace,{roofRelief:'metal'}),build(terrace));
});

test('extends roof relief through corners, eaves and ridges', () => {
  const house = [[0,0]];
  const plain = solid(roofs(build(house))[0]);
  for (const roofRelief of ['tile','metal']) {
   const patterned = solid(roofs(build(house,{roofRelief}))[0]);
   const topAt = (roof,x,y) => roof.rayCast([x,y,60],[x,y,30])[0]?.position[2];
   const cornerDepths = Array.from({length:18},(_,i)=>{
    const y = 1.25+i*.1;
    return topAt(plain,-.75,y)-topAt(patterned,-.75,y);
   });
   assert.ok(Math.max(...cornerDepths)>.35,
    `${roofRelief}: relief reaches the chamfered corner`);
   for (const [x,location] of [[-1.25,'eave'],[15.85,'ridge'],[16,'ridge seam'],[16.15,'opposite ridge']]) {
    const depths = Array.from({length:97},(_,i)=>{
     const y = 4+i*.25;
     return topAt(plain,x,y)-topAt(patterned,x,y);
    });
    assert.ok(Math.max(...depths)>.35,`${roofRelief}: relief reaches the ${location}`);
   }
   patterned.delete();
  }
  plain.delete();
});

test('rounds the downhill nose of each roof tile', () => {
  const tracked = new Set();
  const g = geometry(api,tracked,grid);
  try {
   const edge = {a:[0,0],b:[20,0],u:[1,0],n:[0,1],w:1,
    quads:[[[0,0],[20,0],[20,15],[0,15]]]};
   const [cut] = roofReliefCuts(g,[edge],'tile',10,0);
   const depth = (x,y) => 10-(cut.rayCast([x,y,8],[x,y,12])[0]?.position[2]??10);
   assert.ok(depth(7,5.1)>.35,'The tile nose extends downhill at the center');
   assert.equal(depth(4.5,5.1),0,'The rounded edge recedes toward the side');
   assert.ok(depth(4.5,6.35)>.35,'The course follows the rounded edge near the side');
  } finally {
   for (const object of [...tracked].reverse()) object.delete();
  }
});

test('aligns metal corrugations across opposite slopes', () => {
  const tracked = new Set();
  const g = geometry(api,tracked,grid);
  try {
   // Opposite slopes on an irregular footprint have differently angled eaves.
   const length = Math.hypot(18,2);
   const edges = [
    {a:[0,0],b:[20,0],u:[1,0],n:[0,1],w:1,
     quads:[[[0,0],[20,0],[20,8],[0,8]]]},
    {a:[18,14],b:[0,16],u:[-18/length,2/length],n:[-2/length,-18/length],w:1,
     quads:[[[18,14],[0,16],[0,8],[20,8]]]}
   ];
   const references = roofReliefReferences(edges,'metal');
   const cuts = edges.map(edge=>roofReliefCuts(g,[edge],'metal',10,.5,references)[0]);
   const depth = (cut,x,y,edge) => {
    const height = 10+.5*((x-edge.a[0])*edge.n[0]+(y-edge.a[1])*edge.n[1]);
    return height-cut.rayCast([x,y,0],[x,y,30])[0].position[2];
   };
   for (const x of [3.4,5.1,6.8,8.5]) {
    const first = depth(cuts[0],x,7,edges[0]);
    const second = depth(cuts[1],x,9,edges[1]);
    assert.ok(Math.abs(first-second)<1e-4,'Opposite slopes share the same corrugation phase');
    assert.ok(Math.abs(second-depth(cuts[1],x,12,edges[1]))<1e-4,'The corrugation runs straight');
   }
  } finally {
   for (const object of [...tracked].reverse()) object.delete();
  }
});

test('aligns tile courses through bends', () => {
  const tracked = new Set();
  const g = geometry(api,tracked,grid);
  try {
   const length = Math.hypot(12,3);
   const edges = [
    {a:[0,0],b:[20,0],u:[1,0],n:[0,1],w:1,
     quads:[[[0,0],[20,0],[20,15],[0,15]]]},
    {a:[0,0],b:[12,3],u:[12/length,3/length],n:[-3/length,12/length],w:1,
     quads:[[[0,0],[12,3],[12,17],[0,14]]]}
   ];
   const depth = (cut,x,rise,edge) => {
    const y = (rise-x*edge.n[0])/edge.n[1];
    const height = 10+.5*rise;
    return height-(cut.rayCast([x,y,0],[x,y,30])[0]?.position[2]??height);
   };
   const cuts = roofReliefCuts(g,edges,'tile',10,.5);
   for (const x of [4.5,7,8,10]) {
    for (const rise of [4.5,4.8,5,5.4,5.7,6,7.5,9]) {
     const first = depth(cuts[0],x,rise,edges[0]);
     const second = depth(cuts[1],x,rise,edges[1]);
     assert.ok(Math.abs(first-second)<1e-4,'Tile courses share their outline through a bend');
    }
   }
  } finally {
   for (const object of [...tracked].reverse()) object.delete();
  }
});

test('cuts brick and stone joints into the body', () => {
  const house = [[0,0],[1,0],[0,0,1]];
  const plain = build(house);
  const [brick,stone] = ['brick','stone'].map(wallRelief=>build(house,{wall:1.8,wallRelief}));
  const smooth = build(house,{wall:1.8,wallRelief:'plain'});
  assert.deepEqual(build(house,{wallRelief:'plain'}),plain);
  for (const result of [brick,stone]) {
   assert.ok(result.parts[0].volume<smooth.parts[0].volume,'Joints remove material from the body');
   assert.deepEqual(result.parts.slice(1),smooth.parts.slice(1));
   for (const part of result.parts) {
    assert.equal(part.status,'NoError');
    assert.equal(part.count,1);
    assert.equal(part.overlaps,undefined);
   }
  }
  assert.notEqual(brick.parts[0].volume,stone.parts[0].volume);
});

test('shapes brick joints and irregular stone courses', () => {
  const smooth = solid(build([[0,0]]).parts[0]);
  for (const [wallRelief,firstCourse] of [['brick',1/6]]) {
   const body = solid(build([[0,0]],{wallRelief}).parts[0]);
   const firstJoint = 5.09+(26-5.09)*firstCourse;
   for (const [offset,depth] of [[-.5,0],[-.2,.2],[0,.4],[.2,.2],[.5,0]]) {
    const z = firstJoint+offset;
    const [hit] = body.rayCast([6,-2,z],[6,1,z]);
    assert.ok(Math.abs(hit.position[1]-depth)<1e-5,'The horizontal joint has a shallow 45° profile');
    const start = [-3,-3,z], end = [3,3,z];
    const [corner] = body.rayCast(start,end);
    const [plainCorner] = smooth.rayCast(start,end);
    const cornerDepth = Math.hypot(corner.position[0]-plainCorner.position[0],corner.position[1]-plainCorner.position[1]);
    assert.ok(Math.abs(cornerDepth-depth)<1e-5,'The horizontal joint continues across the chamfer');
   }
   body.delete();
  }
  {
   // Stone bed joints wander up and down instead of running level.
   const body = solid(build([[0,0]],{wallRelief:'stone'}).parts[0]);
   const centres = [];
   for (let i=0;i<40;i++) {
    const x = 3+i*.5;
    const depths = Array.from({length:120},(_,k)=>{
     const z = 6+k*.05;
     return [z,body.rayCast([x,-2,z],[x,1,z])[0]?.position[1] ?? 0];
    }).filter(([,depth])=>depth>.3);
    if (depths.length) centres.push(depths.reduce((sum,[z])=>sum+z,0)/depths.length);
   }
   assert.ok(Math.max(...centres)-Math.min(...centres)>.5,'Stone courses are not level');
   body.delete();
  }
  smooth.delete();
});

test('continues wall relief across storeys', () => {
  const rules = structuredClone(defaultRules);
  rules.find(layer=>layer.id==='walls').params.cornice.value = 'none';
  for (const [wallRelief,lastCourse] of [['brick',6/7],['stone',null]]) {
   const result = build([[0,0],[0,0,1]],{wallRelief},rules);
   const body = solid(result.parts[0]);
   if (lastCourse) {
    const z = 5.09+(32-5.09)*lastCourse;
    const [hit] = body.rayCast([6,-2,z],[6,1,z]);
    assert.ok(Math.abs(hit.position[1]-.4)<1e-5,
     `${wallRelief}: the wall relief extends into the former cornice band`);
   }
   const [seam] = body.rayCast([6,-2,32],[6,1,32]);
   assert.ok(Math.abs(seam.position[1]-.4)<1e-5,
    `${wallRelief}: a horizontal masonry joint joins both storeys`);
   body.delete();
   for (const part of result.parts) {
    assert.equal(part.status,'NoError');
    assert.equal(part.count,1);
    assert.equal(part.overlaps,undefined);
   }
  }
});

test('preserves wall relief beside cornices and plinths', () => {
  for (const cornice of ['triangular','stepped']) {
   const rules = structuredClone(defaultRules);
   rules.find(layer=>layer.id==='walls').params.cornice.value = cornice;
   for (const wallRelief of ['brick','stone']) {
    const result = build([[0,0],[0,0,1]],{wallRelief},rules);
    const body = solid(result.parts[0]);
    for (const z of [5.19,30.05,31.95,32.05]) {
     const depths = Array.from({length:97},(_,i)=>{
      const x = 4+i*.25;
      return body.rayCast([x,-.5,z],[x,.6,z])[0]?.position[1] ?? 0;
     });
     assert.ok(Math.max(...depths)>.2,`${cornice}/${wallRelief}: joints above the plinth or belt at z=${z}`);
    }
    body.delete();
    assert.equal(result.parts[0].count,1);
    assert.equal(result.parts[0].overlaps,undefined);
   }
  }
});

test('keeps a fixed floor thickness across wall settings', () => {
  for (const wall of [2,3]) {
   const body = solid(build([[0,0],[0,0,1]],{wall,chimney:false}).parts[0]);
   const square = api.CrossSection.square([1,1],true);
   const center = square.translate([16,16]);
   square.delete();
   // The floor stays 2 mm thick whatever the wall thickness.
   for (const [z,expected] of [[.1,1],[1.9,1],[2.1,0],[32.1,0]]) {
    const section = body.slice(z);
    const contact = section.intersect(center);
    assert.equal(contact.area(),expected,`Floor cross-section at z=${z}, wall=${wall}`);
    contact.delete();
    section.delete();
   }
   center.delete();
   body.delete();
  }
});

test('keeps the upper roof within its expected bounds', () => {
  const map = new Set(['108','30','29','106','107','76','87','86','86,1','106,1','30,1','76,1']);
  const rules = structuredClone(defaultRules);
  rules.find(layer=>layer.id==='roof').params.pitch.value = 45;
  const result = generate(api,map,{seed:1,height:32,wall:2,gap:.25},rules);
  const upperRoofs = roofs(result).filter(part=>part.level===1);
  assert.equal(upperRoofs.length,1);
  for (const roof of upperRoofs) {
   const mesh = solid(roof);
   const {min,max} = mesh.boundingBox();
   mesh.delete();
   assert.ok(min[0]>=-80 && min[1]>=-75 && max[0]<=35 && max[1]<=55 && max[2]<=110,
    'Upper roofs stay within the dimensions of the house');
   assert.equal(roof.count,1,'Each upper roof is one printable piece');
  }
});

test('raises a hipped roof above curved walls', () => {
  // Three cells around one grid corner fit no strip or band: one hipped roof.
  const result = generate(api,new Set(['108','107','106']),{seed:1,height:32,wall:2,gap:.25});
  assert.deepEqual(result.debug.groups.map(group=>group.kind),['hip']);
  const [roof] = roofs(result);
  assert.equal(roof.count,1);
  const mesh = solid(roof);
  assert.ok(mesh.boundingBox().max[2]>32+10,'The hipped roof rises above the walls');
  mesh.delete();
});

test('builds removable roofs and exports the assembled parts to STL and ZIP', () => {
  const line = build([[0,0],[1,0],[2,0]],{height:28});
  assert.equal(line.debug.wings.length,1);
  assert.equal(line.debug.wings[0].strip.length,3);
  assert.equal(line.debug.slots.filter(slot=>slot.roles.gableEnd).length,2);
  assert.equal(roofs(line).length,1);
  // Townscaper-like roofs: one or two strips wide get one gable roof, a cell
  // sticking out gets its own smaller cross roof, three strips make a terrace.
  const shape = points => build(points,{chimney:false}).debug.groups
   .map(group=>group.kind+(group.partner?'x2':'')+':'+group.strip.length).sort().join(' ');
  const block = [[0,0],[1,0],[2,0],[0,1],[1,1],[2,1]];
  assert.equal(shape(block),'wingx2:3');
  assert.equal(shape([...block,[1,-1]]),'wing:1 wingx2:3');
  assert.equal(shape([...block,[2,-1]]),'wing:1 wingx2:3');
  assert.equal(shape([...block,[0,2],[1,2],[2,2]]),'flat:9');
  assert.equal(shape([...block,[0,-1],[1,-1]]),'flat:8','A region that does not roof over by the rules is one terrace');
  assert.equal(shape([[0,0],[1,0],[0,1]]),'wing:1 wing:2');
  const upperRow = [[0,0,1],[1,0,1],[2,0,1],[0,-1],[1,-1],[2,-1],[0,-1,1],[1,-1,1],[2,-1,1],[0,0],[1,0],[2,0]];
  const stacked = build(upperRow,{chimney:false});
  const stackedBody = solid(stacked.parts[0]);
  assert.equal(stacked.parts[0].count,1);
  for (const z of [31,32.1]) {
   const section = stackedBody.slice(z);
   assert.ok(section.area()<6*32*32/2,'The storeys share an open interior');
   section.delete();
  }
  stackedBody.delete();

  const inset = build([[0,0],[1,0],[2,0],[0,1],[1,1],[2,1],[0,2],[1,2],[2,2],[1,1,1]],{chimney:false});
  assert.equal(inset.parts[0].count,1,'A recessed upper storey stays attached to the printed body');

  const leaning = build([...upperRow,[0,1],[1,1],[2,1]],{chimney:false});
  {
   const body = solid(leaning.parts[0]);
   const probe = api.CrossSection.square([.2,.2],true);
   const wallFoot = probe.translate([48,31]);
   const section = body.slice(.1);
   const contact = section.intersect(wallFoot);
   assert.ok(contact.area()>.039,'The interior upper-storey wall reaches the ground floor');
   const corniceFootprint = probe.translate([48,33]);
   const corniceSection = body.slice(60.5);
   const cornice = corniceSection.intersect(corniceFootprint);
   assert.ok(cornice.area()>.039,'The upper cornice continues above the shed');
   const lowerCorniceSection = body.slice(28.5);
   const lowerCornice = lowerCorniceSection.intersect(corniceFootprint);
   assert.ok(lowerCornice.area()>.039,'The lower cornice continues along the wall beneath the shed');
   for (const object of [lowerCornice,lowerCorniceSection,cornice,corniceSection,corniceFootprint,contact,section,wallFoot,probe,body]) object.delete();
  }
  for (const [profile,widths] of [['none',[0,0,0]],['stepped',[.45,.9,1.4]]]) {
   const rules = structuredClone(defaultRules);
   rules.find(layer=>layer.id==='walls').params.cornice = {value:profile};
   const result = build([...upperRow,[0,1],[1,1],[2,1]],{chimney:false},rules);
   const body = solid(result.parts[0]);
   for (const top of [32,64]) {
    for (const [index,offset] of [5.2,4.7,3.5].entries()) {
     const z = top-offset;
     const [hit] = body.rayCast([48,-34,z],[48,-31,z]);
     assert.ok(Math.abs(hit.position[1]+32+widths[index])<1e-5,
      `${profile}: trim profile at z=${z}`);
    }
   }
   const [continuation] = body.rayCast([48,34,28.5],[48,31,28.5]);
   assert.ok(Math.abs(continuation.position[1]-32-widths[2])<1e-5,
    `${profile}: trim below the shed`);
   body.delete();
   for (const part of result.parts) {
    assert.equal(part.status,'NoError');
    assert.equal(part.count,1);
    assert.equal(part.overlaps,undefined);
   }
  }
  const deck = build([...upperRow,[0,1],[1,1],[2,1],[0,2],[1,2],[2,2],[0,3],[1,3],[2,3]],{chimney:false});
  assert.deepEqual(leaning.debug.groups.filter(group=>group.level===0).map(group=>group.kind),['shed']);
  {
   const shed = solid(roofs(leaning).find(part=>part.level===0));
   const rearWall = shed.slice(37);
   const probe = api.CrossSection.square([.2,.2],true);
   const nearWall = probe.translate([48,34.6]);
   const filled = rearWall.intersect(nearWall);
   assert.ok(filled.area()>.039,'The shed reaches the removal clearance beyond the cornice');
   // Printed standing on its lip, the shed keeps no ledge hanging along the wall.
   const lip = shed.slice(30.4);
   const ledge = lip.intersect(probe.translate([48,33.95]));
   assert.ok(ledge.area()>.039,'The lip reaches the wall clearance beside the upper storey');
   ledge.delete();
   lip.delete();
   const projection = shed.project();
   const underCornice = probe.translate([48,33]);
   const blocked = projection.intersect(underCornice);
   assert.ok(blocked.isEmpty(),'The shed can lift past the upper cornice');
   for (const object of [blocked,underCornice,projection]) object.delete();
   filled.delete();
   nearWall.delete();
   probe.delete();
   rearWall.delete();
   for (const z of [37,41]) {
    const section = shed.slice(z);
    assert.equal(section.toPolygons().length,2,`The shed hollow is closed against the wall at z=${z}`);
    section.delete();
   }
   shed.delete();
  }
  {
   const grid = irregularGrid({seed:1});
   const result = generate(api,new Set([cellKey(0),cellKey(1),cellKey(1,1)]),{grid,chimney:false});
   const shed = solid(roofs(result).find(part=>part.level===0));
   const eave = shed.slice(33);
   const probe = api.CrossSection.square([.2,.2],true);
   const corner = probe.translate([112.96,-139.02]);
   const filled = eave.intersect(corner);
   assert.ok(filled.area()>.039,'The shed eave follows the lower facade up to the upper-wall clearance');
   filled.delete();
   corner.delete();
   probe.delete();
   eave.delete();
   const aboveEave = shed.slice(34.26);
   const seamProbe = api.CrossSection.square([.06,.06],true);
   const joint = seamProbe.translate([113.54,-138.5]);
   const atJoint = aboveEave.intersect(joint);
   assert.ok(atJoint.area()>.0035,'The pitched shell meets the eave without an exposed step at the wall');
   atJoint.delete();
   joint.delete();
   seamProbe.delete();
   aboveEave.delete();
   shed.delete();
  }
  assert.ok(deck.parts.some(part=>part.kind==='door' && part.level===1),'A terrace gets a door from the upper storey');
  {
   // Vertex-connected sheds around a taller storey form one roof area.
   const corner = build([[0,0],[0,0,1],[1,0],[0,1]],{chimney:false});
   const [lower] = roofs(corner).filter(part=>part.level===0);
   assert.equal(lower.count,1);
   assert.deepEqual(corner.debug.groups.filter(group=>group.level===0).map(group=>group.kind),['shed','shed'],
    'Cells joined only at a corner keep their pitched roofs');
   for (const ring of [[[1,1]],[[1,1],[-1,0],[-1,1]]]) {
    // A ring around the tower whose corner cells touch it only at a vertex
    // wraps around it as one lean-to with hipped corners, not a terrace.
    const wrapped = build([[0,0],[0,0,1],[1,0],[0,1],...ring],{chimney:false});
    assert.deepEqual(wrapped.debug.groups.filter(group=>group.level===0).map(group=>group.kind),['hip']);
    const roof = roofs(wrapped).filter(part=>part.level===0);
    assert.equal(roof.length,1);
    assert.equal(roof[0].count,1);
    const mesh = solid(roof[0]);
    assert.ok(mesh.boundingBox().max[2]>32+10,'The wrapped lean-to slopes up to the tower');
    mesh.delete();
   }
   {
    // A full ring is a hole all of wall: the slope still falls away from it.
    const ring = [[0,0],[0,0,1],[-1,-1],[0,-1],[1,-1],[-1,0],[1,0],[-1,1],[0,1],[1,1]];
    const mesh = solid(roofs(build(ring,{chimney:false})).find(part=>part.level===0));
    const top = (x,y) => {
     const probe = api.CrossSection.square([.3,.3],true).translate([x,y]);
     let z = 0;
     for (let level=32;level<70;level+=.25) {
      const hit = mesh.slice(level).intersect(probe);
      if (hit.area()>1e-4) z = level;
      hit.delete();
     }
     probe.delete();
     return z;
    };
    assert.ok(top(37,16)>top(48,16)+4 && top(48,16)>top(60,16),'The ring roof slopes down from the tower wall');
    mesh.delete();
   }
   // A cell running on past the tower corner would twist the lean-to into a fin.
   const tail = build([[0,0],[0,0,1],[1,0],[0,1],[1,1],[1,-1]],{chimney:false});
   assert.deepEqual(tail.debug.groups.filter(group=>group.level===0).map(group=>group.kind),['flat']);
   const roof = solid(lower), body = solid(corner.parts[0]);
   assert.ok(body.minGap(roof,.5)>=.24);
   for (let distance=.5;distance<=32;distance+=.5) {
    const lifted = roof.translate([0,0,distance]);
    const overlap = lifted.intersect(body);
    assert.ok(overlap.volume()<1e-4, `Corner roof binds at ${distance} mm`);
    overlap.delete();
    lifted.delete();
   }
   roof.delete();
   body.delete();
  }
  {
   const grid = irregularGrid({seed:1});
   const result = generate(api,['30','30,1','31','63','108','29'],{grid,seed:1});
   const lower = roofs(result).filter(part=>part.level===0);
   assert.equal(lower.length,1);
   assert.equal(lower[0].count,1);
   assert.deepEqual(new Set(lower[0].cells),new Set([31,63,108,29]));
  }
  {
   const grid = irregularGrid({seed:1});
   const result = generate(api,[cellKey(0),cellKey(2),cellKey(2,1)],{grid,chimney:false});
   const roof = solid(roofs(result).find(part=>part.level===0));
   const probe = api.CrossSection.square([.004,.004],true);
   const outside = probe.translate([85.25,-150]);
   const inside = probe.translate([85.3,-150]);
   for (const z of [34.249,34.251]) {
    const section = roof.slice(z);
    const empty = section.intersect(outside);
    const filled = section.intersect(inside);
    assert.ok(empty.isEmpty() && filled.area()>1.5e-5,`The eave and roof share the same exterior edge at z=${z}`);
    for (const object of [empty,filled,section]) object.delete();
   }
   inside.delete();
   outside.delete();
   probe.delete();
   roof.delete();
  }
  {
   const terrace = solid(roofs(deck).find(part=>part.level===0));
   const surface = terrace.slice(34);
   const probe = api.CrossSection.square([.2,.2],true);
   const underDoor = probe.translate([48,34.6]);
   const filled = surface.intersect(underDoor);
   assert.ok(filled.area()>.039,'The terrace reaches the cornice clearance in front of the door');
   filled.delete();
   underDoor.delete();
   probe.delete();
   surface.delete();
   terrace.delete();
  }
  for (const result of [leaning,deck,build([...block,[0,2],[1,2],[2,2]],{chimney:false})]) {
   const terrace = solid(roofs(result).find(part=>part.level===0));
   const body = solid(result.parts[0]);
   if (result!==leaning) assert.ok(Math.abs(terrace.boundingBox().max[2]-34.25)<1e-4,'The terrace top is flush with the flat deck');
   for (let distance=.5;distance<=32;distance+=.5) {
    const lifted = terrace.translate([0,0,distance]);
    const overlap = lifted.intersect(body);
    assert.ok(overlap.volume()<1e-4,`Lower roof binds at ${distance} mm`);
    overlap.delete();
    lifted.delete();
   }
   terrace.delete();
   body.delete();
  }
  for (const result of [leaning,deck]) {
   const roof = solid(roofs(result).find(part=>part.level===0));
   const body = solid(result.parts[0]);
   assert.ok(roof.boundingBox().min[2]<32,'The lower roof has a locating lip below the top of the wall');
   assert.ok(body.minGap(roof,.5)>=.24,`Lower roof clearance: ${body.minGap(roof,.5)}`);
   const section = body.slice(31);
   assert.ok(section.area()<12*32*32/2,'The lower roof opening and interior are clear of a ceiling slab');
   section.delete();
   roof.delete();
   body.delete();
  }
  for (const part of [...leaning.parts,...deck.parts]) {
   assert.equal(part.status,'NoError',part.name);
   assert.equal(part.count,1,part.name);
   assert.ok(!part.overlaps?.length,part.name);
  }
  const [body] = line.parts;
  const shell = solid(body);
  assert.equal(shell.boundingBox().max[2],28,'Gable ends belong to the removable roof');
  const bottom = shell.slice(.1);
  assert.ok(bottom.area()>32*32*2.5,'The floor covers the full row of cells');
  bottom.delete();
  shell.delete();

  for (const points of [
   [[0,0]],[[0,0],[1,0],[0,1]],[[0,0],[1,0],[2,0],[1,1]],
   [[0,0],[1,0],[0,1],[1,1],[0,0,1]],
   [[0,0],[1,0],[2,0],[0,1],[2,1],[0,2],[1,2],[2,2]],
   [[0,0],[1,0],[2,0],[0,0,1],[2,0,1]]
  ]) {
   const result = build(points,{gap:.15,height:28});
   assert.equal(roofs(result).length,result.debug.roofRegions);
   const body = solid(result.parts[0]);
   for (const part of result.parts) {
    assert.equal(part.status,'NoError',part.name);
    assert.equal(part.count,1,part.name);
    assert.ok(!part.overlaps?.length,part.name);
    assert.ok(stl(part).length>84);
    if (part.kind!=='roof') continue;
    const piece = solid(part);
    assert.ok(body.minGap(piece,.5)>=.149,`Clearance for ${JSON.stringify(points)}: ${body.minGap(piece,.5)}`);
    for (let distance=0;distance<=32;distance+=.5) {
     const lifted = piece.translate([0,0,distance]);
     const overlap = lifted.intersect(body);
     assert.ok(overlap.volume()<1e-4,`Roof binds at ${distance} mm for ${JSON.stringify(points)}`);
     overlap.delete();
     lifted.delete();
    }
    piece.delete();
   }
   body.delete();
  }
  const curvedGrid = irregularGrid({seed:11});
  const edgeCenter = ({poly},side)=>poly[side].map((x,i)=>(x+poly[(side+1)%4][i])/2);
  const bent = curvedGrid.cells.flatMap(cell=>cell.neighbors.flatMap((id,side)=>{
   if (id===null) return [];
   const next = curvedGrid.cells[id];
   const exit = (next.neighbors.indexOf(cell.id)+2)%4;
   if (next.neighbors[exit]===null) return [];
   const a = edgeCenter(cell,(side+2)%4), b = edgeCenter(cell,side), c = edgeCenter(next,exit);
   const area = Math.abs((b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]));
   return area>15 ? [[cell.id,id,next.neighbors[exit]]] : [];
  }))[0];
  assert.ok(bent);
  const curved = generate(api,new Set(bent.map(id=>cellKey(id))),{grid:curvedGrid,chimney:false});
  assert.equal(curved.debug.wings[0].strip.length,3);
  assert.equal(roofs(curved).length,1);
  assert.equal(curved.debug.slots.filter(slot=>slot.roles.gableEnd).length,2,'A bent strip keeps both gables');
  // An L is one roof: both arms end in gables, the outer corner is hipped and
  // every eave lies at the same height.
  const corner = build([[0,0],[1,0],[2,0],[0,1],[0,2]],{chimney:false});
  assert.equal(roofs(corner).length,1);
  assert.equal(roofs(corner)[0].count,1);
  assert.equal(corner.debug.slots.filter(slot=>slot.roles.gableEnd).length,2);
  {
   const floor = 32.25, low = floor+2*Math.hypot(1,1);
   const {vertProperties:v,numProp:n} = roofs(corner)[0].mesh;
   const eaves = [[0,-1.4],[1,-1.4],[0,33.4,1],[1,33.4,0]];
   for (let i=0;i<v.length;i+=n) {
    const p = [v[i],v[i+1]], z = v[i+2];
    for (const [axis,value,other] of eaves) {
     if (Math.abs(p[axis]-value)>1e-3 || other!==undefined && p[other]<33.4) continue;
     // The outer skirt reaches down to the locating lip, 1.8 below the wall top.
     assert.ok(z>32-1.8-1e-3 && z<low+1e-3,`Eave vertex ${p} at ${z}`);
    }
   }
  }
  {
   const patio = block.concat([[0,2],[1,2],[2,2]]).map(([x,y])=>[x-3,y-3]);
   const result = build([...patio,[0,0]],{chimney:false});
   const [part] = roofs(result);
   assert.equal(roofs(result).length,1);
   assert.equal(part.count,1);
   const piece = solid(part);
   const section = piece.slice(33);
   const probe = api.CrossSection.square([.4,.4],true);
   const bridge = section.intersect(probe);
   assert.ok(bridge.area()>.15,'The veranda spans the vertex with a solid bridge');
   for (const object of [bridge,probe,section,piece]) object.delete();
  }
  const data = unzipSync(stlZip(line.parts));
  for (const [i,part] of line.parts.entries()) assert.deepEqual(data[fileName(part,i)],stl(part));
  assert.ok(data['README.txt'].length>0);

  for (const id of ['roofGroups','roof','doors','windows','chimney']) {
   const rules = structuredClone(defaultRules);
   rules.find(layer=>layer.id===id).enabled = false;
   const result = build([[0,0],[1,0]],{},rules);
   if (id==='roofGroups') {
    assert.ok(result.debug.groups.every(group=>group.kind==='hip'),'Without grouping every region keeps a hipped roof');
    assert.ok(roofs(result).length>0 && !result.debug.slots.some(slot=>slot.roles.gableEnd));
   }
   else assert.ok(!result.parts.some(part=>part.kind===({doors:'door',windows:'window'}[id]??id)));
  }
});
test('can switch from gables to hips while keeping terraces', () => {
  // Without the gable rule strips still slope, ending in hips.
  const rules = structuredClone(defaultRules);
  rules.find(layer=>layer.id==='roofGroups').rules.find(rule=>rule.id==='wings').enabled = false;
  const hipped = build([[0,0],[1,0],[2,0]],{chimney:false},rules);
  assert.deepEqual(hipped.debug.groups.map(group=>group.kind),['hip']);
  assert.ok(!hipped.debug.slots.some(slot=>slot.roles.gableEnd));
  assert.equal(build([[0,0],[1,0],[2,0],[0,1],[1,1],[2,1],[0,2],[1,2],[2,2]],{chimney:false},rules).debug.groups[0].kind,'flat');
});
test('provides simpler picking meshes for textured parts', () => {
  // Textured parts carry a smooth picking proxy with far fewer triangles.
  const house = [[0,0],[1,0],[0,0,1]];
  assert.ok(build(house).parts.every(part=>!part.proxy));
  const textured = build(house,{roofRelief:'tile',wallRelief:'brick'});
  const tris = mesh=>mesh.triVerts.length/3;
  for (const part of textured.parts.filter(part=>part.kind==='roof'||part.kind==='body')) {
   assert.ok(part.proxy,`${part.name}: has a picking proxy`);
   assert.ok(tris(part.proxy)*4<tris(part.mesh),`${part.name}: proxy is much simpler`);
  }
});
test('keeps a lean-to ring low', () => {
  // A lean-to ring on an irregular grid: its corner chamfers and slightly
  // simplified eaves keep the halved slope instead of climbing the wall.
  const curved = printArea(250,250,20,1,{columns:7,rows:7}).topology;
  const ring = ['24','24,1','25','18','17','16','23','30','31','32'];
  const lower = generate(api,new Set(ring),{grid:curved}).parts.find(part=>part.name==='Крыша 1');
  const v = lower.mesh.vertProperties;
  let top = -Infinity;
  for (let i=2;i<v.length;i+=lower.mesh.numProp) top = Math.max(top,v[i]);
  assert.ok(top<55,`Lean-to ring stays low: ${top}`);
});
test('returns no parts for an empty footprint', () => {
  assert.deepEqual(generate(api,new Set(),{grid}).parts,[]);
});

test('cuts printable openings through interior walls', () => {
  // Upper walls running down inside the lower storey get openings.
  const tower = [[0,0],[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[0,0,1]];
  const body = openings => {
    const rules = structuredClone(defaultRules);
    rules.find(layer=>layer.id==='walls').params.openings.value = openings;
    return build(tower,{},rules).parts.find(part=>part.kind==='body');
  };
  const closed = body(false), open = body(true);
  assert.equal(open.status,'NoError');
  assert.equal(open.count,1);
  assert.ok(open.volume<closed.volume-1000,'interior wall openings remove material');
});
