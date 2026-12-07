/// <reference lib="webworker" />
// Builds the house off the main thread so the editor stays responsive while Manifold works.
import Module from 'manifold-3d';
import manifoldWasmUrl from 'manifold-3d/manifold.wasm?url';
import {generate} from './geometry.ts';

export type GenerationRequest = {id: number; cells: string[]; options: Parameters<typeof generate>[2]; rules: Parameters<typeof generate>[3]};
export type GenerationResponse =
  {type: 'ready'} | {type: 'failed'; error: string} |
  {type: 'result'; id: number; parts: ReturnType<typeof generate>['parts']} | {type: 'error'; id: number; error: string};

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (message: GenerationResponse,transfer: Transferable[] = []) => scope.postMessage(message,transfer);

const ready = Module({locateFile:()=>manifoldWasmUrl}).then(api=>{
  api.setup();
  post({type:'ready'});
  return api;
},error=>{
  post({type:'failed',error:String(error)});
  throw error;
});

scope.onmessage = async ({data}: MessageEvent<GenerationRequest>) => {
  const api = await ready;
  try {
    const {parts} = generate(api,data.cells,data.options,data.rules);
    const transfer = parts.flatMap(part=>[part.mesh,part.proxy].flatMap(mesh=>
      mesh ? [mesh.vertProperties.buffer,mesh.triVerts.buffer] : []));
    post({type:'result',id:data.id,parts},transfer);
  } catch (error) {
    console.error(error);
    post({type:'error',id:data.id,error:String(error)});
  }
};
