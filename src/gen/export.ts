import type {Part} from './pipeline.ts';
import {zipSync} from 'three/addons/libs/fflate.module.js';
import {stl} from './stl.ts';

export const fileName = (part: Pick<Part, 'kind'>,index: number) => String(index+1).padStart(2,'0')+'-'+part.kind+'.stl';

export const README = 'Масштаб — миллиметры. Каждая деталь в отдельном STL. Снимите вставки и дымоход, затем поднимайте крыши вертикально, начиная с верхнего этажа.';

export function stlZip(parts: Part[],readme = README) {
  const files = Object.fromEntries(parts.map((part,index)=>[fileName(part,index),stl(part)]));
  files['README.txt'] = new TextEncoder().encode(readme);
  return zipSync(files);
}
