import { test } from 'vitest';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {squareGrid,editColumn} from '../src/geometry.ts';
import {defaultRules} from '../src/rules/default.ts';

import * as THREE from 'three';
test('rebuilds meshes on edits and undo without changing the camera', () => {
  const source=readFileSync(new URL('../src/app.ts',import.meta.url),'utf8');
  const editing=source.match(/^  function applyCells[\s\S]*?(?=^  function makeGrid)/m)?.[0];
  const rebuild=source.match(/^  function rebuild\(\)\{[\s\S]*?^  \}/m)?.[0];
  assert.ok(editing&&rebuild,'editing entry points must be present');
  let fits=0,refreshes=0;const camera={position:[90,70,100],zoom:2.4,target:[11,15,-25]};
  const initialCells=new Set(["0"]);
  const ctx={editColumn,topology:squareGrid(7),camera,rules:defaultRules,history:[],cells:initialCells,state:{},showMessage(){},clearTimeout(){},renderQueued:null,generator:{run:(_cells,_options,rules,done)=>{assert.equal(rules,defaultRules);done(null,[])}},generating:false,rebuildPending:false,disposed:false,options:()=>({}),hidePreview(){},createMeshes(){refreshes++},updateDetails(){},updateLighting(){},fit(){fits++;camera.zoom=1},console,Set};
  const {outputText}=ts.transpileModule(editing+'\n'+rebuild+'\nedit(1,1);edit(1,1);undo();undo();',{
   compilerOptions:{target:ts.ScriptTarget.ES2023}
  });
  vm.runInNewContext(outputText,ctx);
  assert.strictEqual(ctx.cells,initialCells,'undo restores the original footprint');
  assert.equal(refreshes,4,'edits and undo rebuild meshes');assert.equal(fits,0,'edits must not refit the camera');assert.equal(camera.zoom,2.4,'zoom is preserved');
});
assert.ok(existsSync(new URL('../src/navigation.ts',import.meta.url)),'gesture navigation is missing');
const {wheelIntent,zoomAt}=await import('../src/navigation.ts');
test('routes wheel gestures and preserves pan momentum', () => {
  const e=(dx,dy,more={})=>({deltaX:dx,deltaY:dy,deltaMode:0,timeStamp:0,...more});
  assert.equal(wheelIntent(e(3,7),{}).mode,'pan');
  assert.equal(wheelIntent(e(0,3),{}).mode,'pan');
  assert.equal(wheelIntent(e(7,-3,{shiftKey:true}),{}).mode,'rotate');
  assert.equal(wheelIntent(e(3,7),{},true).mode,'rotate','rotate mode turns swipes into orbit');
  assert.equal(wheelIntent(e(3,7,{shiftKey:true}),{},true).mode,'pan','Shift pans in rotate mode');
  assert.equal(wheelIntent(e(0,100),{},true).mode,'zoom','mouse wheel still zooms in rotate mode');
  assert.equal(wheelIntent(e(0,-6,{ctrlKey:true}),{}).mode,'zoom');
  assert.equal(wheelIntent(e(0,100),{}).mode,'zoom');
  assert.equal(wheelIntent(e(0,3,{deltaMode:1}),{}).mode,'zoom');
  const state={};wheelIntent(e(5,9,{timeStamp:100}),state);assert.equal(wheelIntent(e(0,100,{timeStamp:150}),state).mode,'pan','momentum remains pan');
});
test('keeps the point under the cursor fixed when zooming', () => {
  const cam=new THREE.OrthographicCamera(-40,40,30,-30,.1,500);cam.position.set(70,80,90);const target=new THREE.Vector3();cam.lookAt(target);cam.updateMatrixWorld();const ndc=new THREE.Vector3(.4,-.3,0),before=ndc.clone().unproject(cam);zoomAt(cam,target,1.5,ndc.x,ndc.y,.3,5);const after=before.clone().project(cam);assert.ok(Math.abs(after.x-ndc.x)<1e-6&&Math.abs(after.y-ndc.y)<1e-6,'zoom keeps cursor anchor');assert.equal(cam.zoom,1.5);
});
