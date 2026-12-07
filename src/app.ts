import type {Part} from './gen/pipeline.ts';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {wheelIntent,zoomAt} from './navigation.ts';
import {fileName,README,stlZip} from './gen/export.ts';
import {t,type Message} from './i18n.ts';
import {stl} from './geometry.ts';
import {createGenerator} from './generationClient.ts';
import {cellKey,columnHeight,editColumn,nearestCell,pointInPoly,MAX_CELLS,MIN_EDGE} from './gen/quadGrid.ts';
import {edgeAt} from './gen/walls.ts';
import {printArea} from './printArea.ts';
import {parseProject,projectArea,serializeProject,ProjectError} from './projectFile.ts';
import {drapeOutline,heightSampler,roundedInset} from './placementPreview.ts';
import { palettes, type createEditorState } from './editorState.ts';

type EditorEvents = HTMLElementEventMap & {
  gesturestart: Event;
  gesturechange: MouseEvent & {scale: number};
  gestureend: Event;
};

export function startEditor(canvas: HTMLCanvasElement, state: ReturnType<typeof createEditorState>) {
  const { rules, finish, print } = state;
  const listeners = new AbortController();
  const listen = <K extends keyof EditorEvents>(type: K, handler: (event: EditorEvents[K]) => void, options?: AddEventListenerOptions) => canvas.addEventListener(type, handler as EventListener, { ...options, signal: listeners.signal });
  const gridCurvature=()=>print.curvature/100;
  const readPrintArea=(seed: number,layout?: Parameters<typeof printArea>[4])=>printArea(print.width,print.depth,print.margin,seed,layout,gridCurvature());
  const randomSeed=()=>crypto.getRandomValues(new Uint32Array(1))[0];
  let seed=print.seed=randomSeed();
  const initialArea=readPrintArea(seed);
  if(!initialArea)throw new RangeError('Invalid initial print area');
  let area=initialArea,topology=area.topology;
  let cells=new Set([cellKey(nearestCell(topology,[0,0])!)]),history: Set<string>[]=[],result: {parts: Part[]},generator: ReturnType<typeof createGenerator> | null=null,generating=false,rebuildPending=false,parts3d: {group: THREE.Group; p: Part}[]=[],renderQueued: ReturnType<typeof setTimeout>;
  const renderer=new THREE.WebGLRenderer({canvas:canvas,antialias:true,alpha:false});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;renderer.shadowMap.autoUpdate=false;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.35;renderer.setClearColor('#e4eae0');const scene=new THREE.Scene();scene.background=new THREE.Color('#e4eae0');
  // Orthographic: distance does not scale the view, it only has to keep the whole tall viewport in front of the near plane.
  const CAMERA_DISTANCE=1500;
  const camera=new THREE.OrthographicCamera(-70,70,70,-70,.1,CAMERA_DISTANCE*2.5);camera.position.set(95,80,110);
  const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=false;controls.minZoom=.3;controls.maxZoom=5;controls.maxPolarAngle=Math.PI*.87;controls.target.set(16,16,-16);
  controls.mouseButtons={LEFT:THREE.MOUSE.PAN,MIDDLE:THREE.MOUSE.PAN,RIGHT:THREE.MOUSE.PAN};
  controls.touches={ONE:THREE.TOUCH.PAN,TWO:THREE.TOUCH.DOLLY_PAN};
  controls.zoomToCursor=true;
  const wheelState={};const navCanvas=renderer.domElement;
  function zoomPointer(factor: number,event: MouseEvent){const r=navCanvas.getBoundingClientRect();if(!r.width||!r.height)return;const x=Number.isFinite(event.clientX)?event.clientX:r.left+r.width/2,y=Number.isFinite(event.clientY)?event.clientY:r.top+r.height/2;zoomAt(camera,controls.target,factor,(x-r.left)/r.width*2-1,-(y-r.top)/r.height*2+1,controls.minZoom,controls.maxZoom);controls.update();invalidate()}
  listen('wheel',event=>{
   event.preventDefault();event.stopImmediatePropagation();
   const action=wheelIntent(event,wheelState,state.dragMode==='rotate');
   if(action.mode==='pan')controls.pan(-action.dx,-action.dy);
   else if(action.mode==='rotate'){const scale=2*Math.PI/Math.max(1,navCanvas.clientHeight);controls.rotateLeft(-action.dx*scale);controls.rotateUp(-action.dy*scale)}
   else zoomPointer(action.factor,event);
  },{passive:false,capture:true});
  // Safari emits native pinch gesture events instead of Ctrl+wheel.
  let gestureScale=1;
  listen('gesturestart',event=>{event.preventDefault();gestureScale=1},{passive:false});
  listen('gesturechange',event=>{event.preventDefault();if(Number.isFinite(event.scale)&&event.scale>0){zoomPointer(event.scale/gestureScale,event);gestureScale=event.scale}},{passive:false});
  listen('gestureend',event=>{event.preventDefault();gestureScale=1},{passive:false});

  scene.add(new THREE.HemisphereLight(0xfff6df,0xa7b6ae,2.2));const sun=new THREE.DirectionalLight(0xffedcf,3.0);sun.position.set(-90,170,100);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-150,right:150,top:150,bottom:-150,near:1,far:450});sun.shadow.normalBias=.13;scene.add(sun);scene.add(sun.target);
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(2000,2000),new THREE.MeshStandardMaterial({color:0xdce5d7,roughness:.95}));ground.rotation.x=-Math.PI/2;ground.position.y=-.06;ground.receiveShadow=true;scene.add(ground);
  const grid=new THREE.Group(),house=new THREE.Group();scene.add(grid,house);
  const PREVIEW_GAP=1.5;
  const preview = new THREE.Group();
  const previewFill = new THREE.Mesh(new THREE.BufferGeometry(),new THREE.MeshBasicMaterial({
   color:0xffffff,transparent:true,opacity:.14,depthWrite:false,side:THREE.DoubleSide,
   toneMapped:false
  }));
  const previewOutline = new THREE.LineSegments(new THREE.BufferGeometry(),new THREE.LineBasicMaterial({
   color:0xffffff,transparent:true,opacity:.95,depthWrite:false,toneMapped:false
  }));
  previewFill.renderOrder=10;
  previewOutline.renderOrder=11;
  preview.add(previewFill,previewOutline);
  preview.visible=false;
  scene.add(preview);
  // Frames are drawn only after something visible changes; the shadow map only when the model or light moves.
  let needsRender=true;
  function invalidate(shadows=false){
   needsRender=true;
   if(shadows)renderer.shadowMap.needsUpdate=true;
  }
  function hidePreview(){if(preview.visible){preview.visible=false;invalidate()}}
  controls.addEventListener('change',()=>{hidePreview();invalidate()});
  function disposeGroup(group: THREE.Object3D){
   for(const child of [...group.children]){
    child.traverse(object=>{
     const renderable = object as THREE.Mesh;
     renderable.geometry?.dispose();
     for(const material of [renderable.material].flat()) material?.dispose();
    });
    group.remove(child);
   }
  }
  const options=()=>({grid:topology,seed,height:32,...finish});
  function applyCells(next: Set<string>){
   cells=next;
   showMessage('error','');
   state.canUndo=history.length>0;
   rebuild();
  }
  function edit(id: number,direction: number){
   const next=editColumn(topology,cells,id,direction);
   if(!next){
    showMessage('error',direction<0?'Корпус должен оставаться целым.':
     cells.size>=MAX_CELLS?['Лимит модели — {n} клеток.',{n:MAX_CELLS}]:'Выбери соседнюю клетку или более низкую колонну.');
    return;
   }
   history.push(cells);
   applyCells(next);
  }
  function undo(){
   if(history.length)applyCells(history.pop()!);
  }
  function makeGrid(){
   hidePreview();
   invalidate(true);
   disposeGroup(grid);
   for(const [width,depth,y,fill,stroke] of [
    [area.width,area.depth,-.03,'#b9c8b4','#405b4c'],
    [area.innerWidth,area.innerDepth,0,'#e3ebdc','#778e79']
   ] as const){
    const plane=new THREE.Mesh(new THREE.PlaneGeometry(width,depth),
     new THREE.MeshStandardMaterial({color:fill,roughness:.95}));
    plane.rotation.x=-Math.PI/2;
    plane.position.y=y;
    plane.receiveShadow=true;
    const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,z])=>
     new THREE.Vector3(x*width/2,y+.01,z*depth/2));
    const outline=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(corners),
     new THREE.LineBasicMaterial({color:stroke,toneMapped:false}));
    grid.add(plane,outline);
   }
   const points=[];
   for(const {id,poly,neighbors} of topology.cells){
    for(const [side,a] of poly.entries()){
     const peer=neighbors[side];
     if(peer!==null && peer<id)continue;
     const b=poly[(side+1)%4];
     points.push(new THREE.Vector3(a[0],.02,-a[1]),new THREE.Vector3(b[0],.02,-b[1]));
    }
   }
   grid.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points),
     new THREE.LineBasicMaterial({color:'#93a68f'})));
  }
  function updatePrintStatus(){
   state.printSize=['Внутри: {width} × {depth} мм · {columns} × {rows} ячеек',
    {width:area.innerWidth,depth:area.innerDepth,columns:area.columns,rows:area.rows}];
   state.printError='';
  }
  function meshGeo(mesh: Part['mesh']){const {vertProperties:v,triVerts:i,numProp:n}=mesh;const positions=new Float32Array(v.length/n*3);for(let j=0;j<v.length/n;j++){positions[j*3]=v[j*n];positions[j*3+1]=v[j*n+2];positions[j*3+2]=-v[j*n+1]}const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(positions,3));g.setIndex(new THREE.BufferAttribute(i,1));const f=g.toNonIndexed();g.dispose();f.computeVertexNormals();f.computeBoundingBox();return f}
  // Relief adds many triangles; hover picking and preview draping use the smooth shape instead.
  function addPickProxy(group: THREE.Group,mesh: THREE.Mesh,data: Part['mesh']){
   const proxy=new THREE.Mesh(meshGeo(data),new THREE.MeshBasicMaterial({visible:false}));
   mesh.raycast=()=>{};
   group.add(proxy);
  }
  const tint=(hex: string)=>new THREE.MeshStandardMaterial({color:hex,roughness:.86,flatShading:true});
  const glassMaterial=()=>new THREE.MeshStandardMaterial({color:'#9cc7d6',roughness:.15,metalness:0,transparent:true,opacity:.45,depthWrite:false});
  function createMeshes(){disposeGroup(house);parts3d=[];const pal=palettes[state.paletteIndex];for(const p of result.parts){const group=new THREE.Group();const color=p.kind==='body'?pal[0]:(p.kind==='roof'||p.kind==='dormer')?pal[1]:p.kind==='chimney'?pal[3]:p.kind==='door'?'#b18a63':pal[2];const glass=p.kind==='glass';const m=new THREE.Mesh(meshGeo(p.mesh),glass?glassMaterial():tint(color));m.castShadow=!glass;m.receiveShadow=!glass;group.add(m);if(p.proxy)addPickProxy(group,m,p.proxy);group.userData.part=p;house.add(group);parts3d.push({group,p});}applyView()}
  function applyView(){const { view }=state;hidePreview();invalidate(true);for(const {group,p} of parts3d){group.position.set(0,0,0);group.visible=view!=='shell'||p.kind==='body';if(view==='exploded'){if(p.kind==='roof'){group.position.y=15;if(p.edge){group.position.x=p.edge.dx*12;group.position.z=-p.edge.dy*12;}}else if(p.kind==='glass')explodeGlass(group,p);else if(p.kind==='chimney'||p.kind==='skylight'||p.kind==='dormer')group.position.y=32;else if(p.edge){group.position.x=p.edge.dx*12;group.position.z=-p.edge.dy*12;}}}if(view==='exploded')liftAboveRoofs();}
  // Glass goes into its frame from the back: show it between the frame and the house.
  function explodeGlass(group: THREE.Group,p: Part){
   if(p.host==='dormer'){group.position.y=44;return;}
   if(p.host==='skylight')group.position.y=32;
   if(!p.edge)return;
   const shift=p.host==='skylight'?-6:6;
   group.position.x=p.edge.dx*shift;group.position.z=-p.edge.dy*shift;
  }
  const tapSlop=(e: PointerEvent)=>e.pointerType==='mouse'?5:10;
  function setTool(tool: typeof state.tool){
   state.tool=tool;
   if(tool==='remove')hidePreview();
  }
  // One drag mode for one finger, the held left mouse button and a two-finger trackpad swipe.
  function setDragMode(mode: typeof state.dragMode){
   state.dragMode=mode;
   controls.touches.ONE=mode==='rotate'?THREE.TOUCH.ROTATE:THREE.TOUCH.PAN;
   controls.mouseButtons.LEFT=mode==='rotate'?THREE.MOUSE.ROTATE:THREE.MOUSE.PAN;
  }
  function setView(view: string){
   state.view=view;
   applyView();
  }
  function liftAboveRoofs(){
   const roofBoxes=parts3d.filter(({p})=>p.kind==='roof').map(({group,p})=>({level:p.level??0,box:new THREE.Box3().setFromObject(group)}));
   for(const {group,p} of parts3d){
    if((p.kind!=='window'&&p.kind!=='door'&&p.host!=='window'&&p.host!=='door')||!p.level)continue;
    for(const {level,box} of roofBoxes){
     if(level>=p.level)continue;
     const own=new THREE.Box3().setFromObject(group);
     if(own.intersectsBox(box))group.position.y+=box.max.y-own.min.y+4;
    }
   }
  }
  function updateDetails(){
   const { parts }=result;
   const valid=parts.length>0&&parts.every(p=>p.status==='NoError'&&p.count===1&&p.volume>0&&!p.overlaps?.length);
   state.cellsCount=cells.size;
   state.parts=parts;
   state.hasResult=true;
   state.validity=valid?'good':parts.length?'bad':'';
   state.canExport=valid;
  }
  function download(bytes: Uint8Array<ArrayBuffer> | string,name: string,type='application/octet-stream'){const url=URL.createObjectURL(new Blob([bytes],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500)}
  function modelBounds(){
   const points=[...cells].flatMap(key=>topology.cells[Number(key.split(',')[0])].poly);
   const {min,max}=points.length?{
    min:[0,1].map(axis=>Math.min(...points.map(p=>p[axis]))),
    max:[0,1].map(axis=>Math.max(...points.map(p=>p[axis])))
   }:topology.bounds;
   const height=options().height*Math.max(0,...[...cells].map(key=>1+Number(key.split(',')[1]??0)));
   return {center:new THREE.Vector3((min[0]+max[0])/2,height*.55,-(min[1]+max[1])/2),
    extent:Math.max(58,(max[0]-min[0])*.72+32,(max[1]-min[1])*.72+32,height*.7+22)};
  }
  function fit(){
   const {center,extent}=modelBounds();
   controls.target.copy(center);
   camera.position.copy(center).add(new THREE.Vector3(105,100,135).setLength(CAMERA_DISTANCE));
   camera.userData.extent=extent;
   camera.zoom=1;
   resize();
   controls.update();
  }
  function fitPrintArea(){
   const {width,height}=canvas.getBoundingClientRect();
   const aspect=width&&height?width/height:1;
   const radius=Math.hypot(area.width,area.depth)/2;
   const extent=radius*1.13/Math.min(1,aspect);
   camera.userData.extent=extent;
   camera.zoom=1;
   controls.target.set(0,0,0);
   camera.position.set(105,100,135).setLength(Math.max(CAMERA_DISTANCE,radius*4));
   camera.far=Math.max(CAMERA_DISTANCE*2.5,camera.position.length()+radius*4);
   resize();
   controls.update();
  }
  function updateLighting(){
   invalidate(true);
   sun.target.position.copy(modelBounds().center);
   sun.position.copy(sun.target.position).add(new THREE.Vector3(-100,170,100));
  }
  // Resizing the canvas clears its buffer, so the frame is drawn right away (before the browser paints) instead of on the next animation frame; otherwise an empty frame flashes.
  const drawingSize=new THREE.Vector2();
  function resize(){
   const {width,height}=canvas.getBoundingClientRect();if(!width||!height)return;
   const a=width/height,e=camera.userData.extent||70;camera.left=-e*a;camera.right=e*a;camera.top=e;camera.bottom=-e;camera.updateProjectionMatrix();
   const ratio=Math.min(devicePixelRatio,2);
   if(ratio!==renderer.getPixelRatio())renderer.setPixelRatio(ratio);
   renderer.getDrawingBufferSize(drawingSize);
   if(drawingSize.x!==Math.floor(width*ratio)||drawingSize.y!==Math.floor(height*ratio))renderer.setSize(width,height,false);
   needsRender=false;
   renderer.render(scene,camera);
  }
  const messageTimers: Partial<Record<'error' | 'toast', ReturnType<typeof setTimeout>>> = {};
  function showMessage(key: keyof typeof messageTimers,text: Message){
   clearTimeout(messageTimers[key]);
   state[key]=text;
   if(text) messageTimers[key]=setTimeout(()=>{state[key]='';},3500);
  }
  // Generation runs in a worker; requests made meanwhile collapse into one run with the latest state.
  function rebuild(){
   clearTimeout(renderQueued);
   if(!generator)return;
   if(generating){rebuildPending=true;return}
   generating=true;
   rebuildPending=false;
   generator.run(cells,options(),rules,(error,parts)=>{
    generating=false;
    if(disposed)return;
    if(error||!parts){
     state.canExport=false;
     showMessage('error','Не удалось перестроить геометрию.');
    }else{
     result={parts};
     hidePreview();
     createMeshes();
     updateDetails();
     updateLighting();
     state.loader='';
    }
    if(rebuildPending)rebuild();
   });
  }
  function queueRebuild(){
   clearTimeout(renderQueued);
   renderQueued=setTimeout(rebuild,85);
  }
  function changeCurvature(){
   area=printArea(area.width,area.depth,area.margin,seed,area,gridCurvature())!;
   topology=area.topology;
   makeGrid();
   rebuild();
  }
  function newGrid(next=randomSeed()){
   seed=print.seed=next>>>0;
   area=printArea(area.width,area.depth,area.margin,seed,undefined,gridCurvature())!;
   topology=area.topology;
   updatePrintStatus();
   history=[];
   makeGrid();
   applyCells(new Set());
  }
  function applyPrintArea(){
   const next=readPrintArea(seed,cells.size||history.length?area:undefined);
   if(!next){
    const {width,depth,margin}=print;
    const fitsOne=width-2*margin>=MIN_EDGE && depth-2*margin>=MIN_EDGE;
    state.printError=fitsOne
     ? ['Для текущей сетки нужно не менее {width} × {depth} мм внутри. Новый seed очистит модель и позволит выбрать меньший размер.',
      {width:area.columns*MIN_EDGE,depth:area.rows*MIN_EDGE}]
     : ['Внутренняя ширина и глубина должны быть не менее {min} мм.',{min:MIN_EDGE}];
    return;
   }
   area=next;
   topology=area.topology;
   makeGrid();
   updatePrintStatus();
   rebuild();
   fitPrintArea();
  }
  function mapJson(){
   const {wall,gap,seatGap,wallRelief,roofRelief,glazing,density}=finish;
   return serializeProject({
    seed,cells:[...cells],finish:{wall,gap,seatGap,wallRelief,roofRelief,glazing,density},rules,
    print:{width:area.width,depth:area.depth,margin:area.margin,columns:area.columns,rows:area.rows,curvature:gridCurvature()},
    preview:{view:state.view,paletteIndex:state.paletteIndex,camera:{
     position:camera.position.toArray(),target:controls.target.toArray(),zoom:camera.zoom,extent:camera.userData.extent??70
    }}
   });
  }
  function loadProject(text: string){
   let project,loaded;
   try{
    project=parseProject(text);
    loaded=projectArea(project);
   }catch(error){
    if(!(error instanceof ProjectError))throw error;
    showMessage('error',[error.template,error.params]);
    return false;
   }
   seed=print.seed=project.seed;
   area=loaded.area;
   topology=area.topology;
   Object.assign(print,{width:area.width,depth:area.depth,margin:area.margin,curvature:Math.round(project.print.curvature*100)});
   Object.assign(finish,project.finish);
   rules.splice(0,rules.length,...project.rules);
   state.paletteIndex=Math.min(Math.max(0,project.preview.paletteIndex),palettes.length-1);
   state.view=project.preview.view;
   history=[];
   makeGrid();
   updatePrintStatus();
   const saved=project.preview.camera;
   if(saved){
    camera.position.fromArray(saved.position);
    controls.target.fromArray(saved.target);
    camera.zoom=saved.zoom;
    camera.userData.extent=saved.extent;
    camera.far=Math.max(CAMERA_DISTANCE*2.5,camera.position.distanceTo(controls.target)*2.5);
    resize();
    controls.update();
   }else fitPrintArea();
   applyCells(loaded.cells);
   showMessage('toast','Проект загружен.');
   return true;
  }
  function setPalette(index: number){
   state.paletteIndex=index;
   if(result)createMeshes();
  }
  function downloadAll(){
   if(result&&state.canExport)download(stlZip(result.parts,t(README)),'rooflet-stl.zip');
  }
  function downloadPart(part: Part,index: number){
   download(stl(part),fileName(part,index));
  }
  function downloadProject(){
   download(mapJson(),'rooflet.json','application/json');
  }
  const ray=new THREE.Raycaster();
  const roofSamplers=new WeakMap<THREE.BufferGeometry,{matrix: THREE.Matrix4; sample: ReturnType<typeof heightSampler>}>();
  function roofSampler(roof: THREE.Mesh){
   roof.updateWorldMatrix(true,false);
   const cached=roofSamplers.get(roof.geometry);
   if(cached?.matrix.equals(roof.matrixWorld))return cached.sample;
   const position=roof.geometry.getAttribute('position').clone().applyMatrix4(roof.matrixWorld);
   const sample=heightSampler(position.array,roof.geometry.getIndex()?.array);
   roofSamplers.set(roof.geometry,{matrix:roof.matrixWorld.clone(),sample});
   return sample;
  }
  let previewRoof: THREE.Mesh | null=null,previewCell: number | null=null;
  let down: {x: number; y: number; button: number; modified: boolean; dragged: boolean; pointerId: number} | null=null;
  function pick(event: PointerEvent){
   if(state.view==='exploded')return null;
   const r=renderer.domElement.getBoundingClientRect();
   ray.setFromCamera(new THREE.Vector2(
    (event.clientX-r.left)/r.width*2-1,-(event.clientY-r.top)/r.height*2+1
   ),camera);
   const visible=house.children.filter(group=>group.visible);
   const [hit]=ray.intersectObjects([ground,...visible],true);
   if(!hit)return null;
   const point=(p: THREE.Vector3)=>[p.x,-p.z];
   const locate=(p: THREE.Vector3)=>topology.cells.find(({poly})=>pointInPoly(point(p),poly))?.id??null;
   if(hit.object===ground)return {add:locate(hit.point),remove:null,surface:hit.point};
   let group=hit.object;
   while(group.parent && group.parent!==house)group=group.parent;
   const part: Part=group.userData.part;
   if(!hit.face)return null;
   const normal=hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
   const inside=hit.point.clone().addScaledVector(normal,-.6);
   const outside=hit.point.clone().addScaledVector(normal,.6);
   const level=part.level??Math.max(0,Math.floor((inside.y-.01)/options().height));
   let id=locate(inside);
   if(part.kind==='roof'){
    if(id===null || !part.cells?.includes(id))id=nearestCell(topology,point(inside),part.cells);
    return {add:id,remove:id,roof:hit.object as THREE.Mesh};
   }
   if(part.partCell){
    id=Number(part.partCell.split(',')[0]);
    return {add:id,remove:id};
   }
   if(id===null || !cells.has(cellKey(id,level))){
    const occupied=[...cells].filter(key=>!key.includes(',')).map(Number);
    const local=occupied.filter(id=>cells.has(cellKey(id,level)));
    if(id===null || local.length || !cells.has(cellKey(id))) {
     id=nearestCell(topology,point(inside),local.length?local:occupied);
    }
   }
   if(normal.y>.65)return {add:id,remove:id,surface:normal.y>.99?hit.point:null};
   let add=locate(outside);
   // Details and chamfered corners can project several millimetres from the grid edge.
   if(id!==null && (add===id||add===null)){
    const cell=topology.cells[id];
    const sides=cell.neighbors.flatMap((peer,side)=>{
     if(peer===null)return [];
     const a=cell.poly[side],b=cell.poly[(side+1)%4];
     const dx=b[1]-a[1],dy=a[0]-b[0];
     return [{peer,alignment:(dx*normal.x-dy*normal.z)/Math.hypot(dx,dy)}];
    }).sort((a,b)=>b.alignment-a.alignment);
    add=sides[0]?.alignment>.4?sides[0].peer:null;
   }
   const side=id===null||add===null?-1:topology.cells[id].neighbors.indexOf(add);
   return {add,remove:id,wall:side<0?null:edgeAt(topology,id!,side,level*options().height)};
  }
  function showPreview(hit: ReturnType<typeof pick>){
   hidePreview();
   const id=hit?.add;
   if(!hit || id==null || !editColumn(topology,cells,id,1))return;
   const {height}=options();
   const {wall,surface,roof}=hit;
   if(roof && previewRoof===roof && previewCell===id){
    preview.visible=true;
   invalidate();
    return;
   }
   let corners;
   if(wall){
    const {a,b,base,dx,dy}=wall;
    const point=([x,z]: number[],y: number)=>new THREE.Vector3(x+dx*PREVIEW_GAP,y,-z-dy*PREVIEW_GAP);
    corners=[point(a,base+2),point(b,base+2),point(b,base+height-2),point(a,base+height-2)];
   }else{
    const y=(surface?.y??columnHeight(cells,id)*height)+PREVIEW_GAP;
    corners=topology.cells[id].poly.map(([x,z])=>new THREE.Vector3(x,y,-z));
   }
   const inset=roundedInset(corners);
   let outline: (THREE.Vector3 | null)[]=inset;
   let positions=inset;
   let triangles=[];
   if(roof){
    const sample=roofSampler(roof);
    ({outline,positions,triangles}=drapeOutline(inset,point=>{
     const hit=sample(point.x,point.z);
     if(!hit)return;
     // Raise sloped patches further so the gap is measured across the roof.
     return hit.y+PREVIEW_GAP/Math.max(.5,hit.up);
    }));
   }else{
    for(let i=1;i<outline.length-1;i++)triangles.push(0,i,i+1);
   }
   const fill=new THREE.BufferGeometry().setFromPoints(positions);
   fill.setIndex(triangles);
   previewFill.geometry.dispose();
   previewOutline.geometry.dispose();
   previewFill.geometry=fill;
   const segments=outline.flatMap((point,i)=>{
    const next=outline[(i+1)%outline.length];
    return point&&next?[point,next]:[];
   });
   previewOutline.geometry=new THREE.BufferGeometry().setFromPoints(segments);
   previewRoof=roof??null;
   previewCell=id;
   preview.visible=true;
   invalidate();
  }
  listen('contextmenu',e=>e.preventDefault());
  // A second finger turns the touch into a pinch: it must never end as a tap edit.
  const pointers=new Set<number>();let gesture=false;
  const release=(e: PointerEvent)=>{pointers.delete(e.pointerId);const was=gesture;if(!pointers.size)gesture=false;return was};
  listen('pointerdown',e=>{
   pointers.add(e.pointerId);
   if(pointers.size>1){gesture=true;down=null;hidePreview();return}
   down={x:e.clientX,y:e.clientY,button:e.button,modified:e.shiftKey||e.ctrlKey||e.metaKey,dragged:false,pointerId:e.pointerId};
  });
  // Hover picking runs at most once per frame, on the latest pointer position.
  let hoverEvent: PointerEvent | null=null,hoverFrame=0;
  function hover(){
   hoverFrame=0;
   const e=hoverEvent;hoverEvent=null;
   if(e&&state.tool==='add')showPreview(pick(e));
  }
  listen('pointermove',e=>{
   if(down&&Math.hypot(e.clientX-down.x,e.clientY-down.y)>tapSlop(e))down.dragged=true;
   if(down?.dragged||e.shiftKey||e.ctrlKey||e.metaKey){hoverEvent=null;hidePreview()}
   else if(!e.buttons){hoverEvent=e;hoverFrame||=requestAnimationFrame(hover)}
  });
  listen('pointerleave',()=>{hoverEvent=null;hidePreview()});
  listen('pointercancel',e=>{
   release(e);
   down=null;
   hidePreview();
  });
  listen('pointerup',e=>{
   const start=down;down=null;
   if(release(e)||!start||start.dragged||start.modified||e.shiftKey||e.ctrlKey||e.metaKey||start.button!==e.button||start.pointerId!==e.pointerId||Math.hypot(e.clientX-start.x,e.clientY-start.y)>tapSlop(e))return;
   const hit=pick(e);
   // Touch has no right button: the mobile tool decides what a tap does.
   // The tool decides what a click or tap does; the right button always removes.
   const add=e.button===0&&state.tool==='add';
   const remove=e.button===2||e.button===0&&state.tool==='remove';
   const id=add?hit?.add:remove?hit?.remove:null;
   if(id!=null)edit(id,add?1:-1);
   if(e.pointerType!=='mouse')hidePreview();
  });
  const resizeObserver=new ResizeObserver(resize);

  let disposed=false,disposeGenerator=()=>{};
  function loadGeometry(){
   let started=false;
   const fail=(error: string)=>{
    if(disposed||started)return;
    console.error(error);
    state.loader='Не удалось загрузить геометрическое ядро.';
   };
   try{
    const client=createGenerator(()=>{
     if(disposed||started)return;
     started=true;
     generator=client;
     applyCells(cells);
     fitPrintArea();
    },fail);
    disposeGenerator=()=>client.dispose();
   }catch(error){
    fail(String(error));
   }
  }

  function dispose(){
   disposed=true;
   listeners.abort();
   clearTimeout(renderQueued);
   Object.values(messageTimers).forEach(timer=>clearTimeout(timer));
   resizeObserver.disconnect();
   renderer.setAnimationLoop(null);
   disposeGenerator();
   cancelAnimationFrame(hoverFrame);
   controls.dispose();
   disposeGroup(scene);
   sun.shadow.dispose();
   renderer.dispose();
  }

  try{
   makeGrid();
   updatePrintStatus();
   resizeObserver.observe(canvas.parentElement ?? canvas);
   resize();
   renderer.setAnimationLoop(()=>{
    controls.update();
    if(!needsRender)return;
    needsRender=false;
    renderer.render(scene,camera);
   });
  }catch(error){
   dispose();
   throw error;
  }
  loadGeometry();

  return {
   setView,setTool,setDragMode,setPalette,undo,fit,fitPrintArea,newGrid,changeCurvature,
   applyPrintArea,rebuild,queueRebuild,downloadAll,downloadPart,downloadProject,loadProject,dispose,
  };
}
