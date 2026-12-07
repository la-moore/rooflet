import { test } from 'vitest';
import assert from 'node:assert/strict';
import {defaultRules} from '../src/rules/default.ts';
import {parseProject,projectArea,serializeProject,ProjectError} from '../src/projectFile.ts';
import {printArea} from '../src/printArea.ts';

const area=printArea(250,250,20,123,undefined,.6);
const rules=structuredClone(defaultRules);
rules.find(layer=>layer.id==='roof').params.pitch.value=30;
rules.find(layer=>layer.id==='chimney').enabled=false;
rules.find(layer=>layer.id==='windows').rules[0].params.set.value=['arch'];
const project={
 seed:123,cells:['10','11','10,1'],
 finish:{wall:2.4,gap:.3,seatGap:0,wallRelief:'brick',roofRelief:'tile',glazing:true,density:.35},
 rules,
 print:{width:250,depth:250,margin:20,columns:area.columns,rows:area.rows,curvature:.6},
 preview:{view:'exploded',paletteIndex:2,camera:{position:[1,2,3],target:[0,0,0],zoom:1.5,extent:80}},
};
// The saved cells must form a valid building on this lot.
const base=area.topology.cells.find(cell=>cell.neighbors.some(peer=>peer!==null));
const peer=base.neighbors.find(peer=>peer!==null);
project.cells=[String(base.id),String(peer),`${base.id},1`];

test('round-trips the saved project and reproduces its topology', () => {
  const saved=serializeProject(project);
  assert.equal(JSON.parse(saved).format,'rooflet-map');
  const loaded=parseProject(saved);
  assert.deepEqual(loaded,project,'save → open must round-trip');
  const {area:restored,cells}=projectArea(loaded);
  assert.deepEqual(restored.topology.cells,area.topology.cells,'the same seed and layout rebuild the same grid');
  assert.deepEqual([...cells],project.cells);
});

test('migrates older rule sets and clamps saved options', () => {
  // Files from older rule sets: unknown entries dropped, values clamped, required layers stay on.
  const legacy=JSON.parse(serializeProject(project));
  legacy.format='house-builder-map';
  legacy.rules=[
   {id:'massing',enabled:false},
   {id:'roof',params:{pitch:{value:90}}},
   {id:'windows',rules:[{id:'facadeRhythm',enabled:false,params:{density:{value:.8},set:{value:['arch','missing',7]}}}]},
   {id:'doors',rules:[{id:'mainDoor',enabled:false}]},
   {id:'ghost',enabled:false},
  ];
  legacy.options.wallRelief='marble';
  delete legacy.options.density;
  delete legacy.options.seatGap;
  delete legacy.preview.position;
  const merged=parseProject(JSON.stringify(legacy));
  assert.equal(merged.rules.find(layer=>layer.id==='massing').enabled,true);
  assert.equal(merged.rules.find(layer=>layer.id==='roof').params.pitch.value,45);
  const windows=merged.rules.find(layer=>layer.id==='windows').rules[0];
  assert.equal(windows.enabled,true,'a required rule cannot be switched off');
  assert.equal(merged.rules.find(layer=>layer.id==='doors').rules[0].enabled,false,'optional rules keep their switch');
  assert.deepEqual(windows.params.set.value,['arch']);
  assert.equal(merged.rules.length,defaultRules.length);
  assert.equal(merged.finish.wallRelief,'plain');
  assert.equal(merged.finish.seatGap,.3,'files with one clearance keep it for the roofs too');
  assert.equal(merged.finish.density,.8,'the old window density becomes the asset density');
  assert.equal(windows.params.density,undefined);
  legacy.format='house-builder-map';
  legacy.rules=[];
  assert.equal(parseProject(JSON.stringify(legacy)).finish.density,.6);
  legacy.options.density=7;
  assert.equal(parseProject(JSON.stringify(legacy)).finish.density,1);
  assert.equal(merged.preview.camera,undefined);
});

test('rejects malformed project files and unsupported cells', () => {
  const legacy=JSON.parse(serializeProject(project));
  const rejects=(text,pattern)=>assert.throws(()=>parseProject(text),error=>error instanceof ProjectError&&pattern.test(error.message));
  rejects('{',/JSON/);
  rejects('{"format":"other"}',/не файл проекта/);
  rejects(JSON.stringify({...legacy,version:99}),/более новой/);
  rejects(JSON.stringify({...legacy,cells:['1','x']}),/повреждён/);
  rejects(JSON.stringify({...legacy,cells:['1','1']}),/повторяются/);
  const floating=parseProject(JSON.stringify({...legacy,cells:[`${base.id},1`]}));
  assert.throws(()=>projectArea(floating),ProjectError,'a storey without support must be rejected');
  const outside=parseProject(JSON.stringify({...legacy,cells:['9999']}));
  assert.throws(()=>projectArea(outside),ProjectError);
});
