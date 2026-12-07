import type {Part} from './gen/pipeline.ts';
import { reactive, shallowReactive } from 'vue';
import { DEFAULT_DENSITY, defaultRules } from './rules/default.ts';
import type { Message } from './i18n.ts';

export function createEditorState() {
  return shallowReactive({
    rules: reactive(structuredClone(defaultRules)),
    finish: reactive({ wall: 2, gap: .5, seatGap: 0, wallRelief: 'plain', roofRelief: 'plain', glazing: false, density: DEFAULT_DENSITY }),
    print: reactive({ width: 250, depth: 250, margin: 20, curvature: 100, seed: 0 }),
    view: 'assembled',
    tool: 'add' as 'add' | 'remove',
    dragMode: 'pan' as 'pan' | 'rotate',
    paletteIndex: 0,
    cellsCount: 1,
    parts: [] as Part[],
    hasResult: false,
    validity: '',
    canExport: false,
    canUndo: false,
    loader: 'Собираем мастерскую…' as Message,
    printSize: '' as Message,
    printError: '' as Message,
    error: '' as Message,
    toast: '' as Message,
  });
}

export const palettes = [
  ['#edbd91', '#b8644e', '#f9eed4', '#805849'],
  ['#e8d6b2', '#4f8179', '#fff2d4', '#876044'],
  ['#df9c89', '#93644e', '#f5e6d0', '#6c584c'],
  ['#b2c4a6', '#6b798b', '#f5eedc', '#875c48'],
  ['#e9e1cc', '#a55f56', '#fbf2df', '#685747'],
];
