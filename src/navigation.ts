import {Vector3, type OrthographicCamera} from 'three';

// Trackpads report smooth pixel deltas. Browser pinch gestures normally arrive
// as Ctrl+wheel; discrete mouse-wheel notches remain conventional zoom.
// Remember a smooth gesture briefly, so its momentum cannot become a zoom.
// With rotate set, a plain swipe rotates and Shift+swipe pans instead.
export function wheelIntent(event: Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'timeStamp'>,state: {lastSmooth?: number},rotate=false){
 const factor=event.deltaMode===1?16:event.deltaMode===2?200:1;
 const dx=event.deltaX*factor,dy=event.deltaY*factor;
 const now=Number.isFinite(event.timeStamp)?event.timeStamp:0;
 if(event.ctrlKey||event.metaKey)return {mode:'zoom' as const,factor:Math.exp(-Math.max(-180,Math.min(180,dy))*.008)};
 const swipe=()=>rotate!==!!event.shiftKey?{mode:'rotate' as const,dx,dy}:{mode:'pan' as const,dx,dy};
 if(event.shiftKey)return swipe();
 const magnitude=Math.abs(event.deltaY);
 const nearMultiple=(n: number)=>Math.abs(magnitude/ n-Math.round(magnitude/n))<.012;
 const notched=event.deltaMode!==0||(Math.abs(event.deltaX)<.01&&magnitude>=80&&(nearMultiple(100)||nearMultiple(120)));
 const smoothRecent=state.lastSmooth!==undefined&&now-state.lastSmooth<200;
 if(notched&&!smoothRecent)return {mode:'zoom' as const,factor:Math.exp(-Math.max(-220,Math.min(220,dy))*.002)};
 state.lastSmooth=now;
 return swipe();
}

// Orthographic zoom around the pointer. Translating the orbit target as well
// preserves the pivot and prevents the camera jumping on the next update.
export function zoomAt(camera: OrthographicCamera,target: Vector3,factor: number,nx: number,ny: number,minZoom: number,maxZoom: number){
 if(!Number.isFinite(factor)||factor<=0)return;
 const next=Math.max(minZoom,Math.min(maxZoom,camera.zoom*factor));
 if(next===camera.zoom)return;
 camera.updateMatrixWorld(true);
 const before=new Vector3(nx,ny,0).unproject(camera);
 camera.zoom=next;camera.updateProjectionMatrix();
 const after=new Vector3(nx,ny,0).unproject(camera);
 const offset=before.sub(after);
 camera.position.add(offset);target.add(offset);
 camera.updateMatrixWorld(true);
}
