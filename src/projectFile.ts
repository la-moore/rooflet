import {DEFAULT_DENSITY, defaultRules, type Layer, type RuleParameters} from './rules/default.ts';
import {assets} from './tiles/assets.ts';
import {connected} from './gen/gridEditing.ts';
import {MAX_CELLS} from './gen/grid.ts';
import {printArea} from './printArea.ts';

export const PROJECT_FORMAT = 'rooflet-map';
const LEGACY_PROJECT_FORMAT = 'house-builder-map';
export const PROJECT_VERSION = 2;

const wallReliefs = ['plain', 'brick', 'stone'];
const roofReliefs = ['plain', 'tile', 'metal'];
const views = ['assembled', 'exploded', 'shell'];

export type ProjectFinish = {wall: number; gap: number; seatGap: number; wallRelief: string; roofRelief: string; glazing: boolean; density: number};
export type ProjectPreview = {
  view: string; paletteIndex: number;
  camera?: {position: number[]; target: number[]; zoom: number; extent: number};
};
export type ProjectPrint = {width: number; depth: number; margin: number; columns: number; rows: number; curvature: number};
export type Project = {
  seed: number;
  cells: string[];
  finish: ProjectFinish;
  rules: Layer[];
  print: ProjectPrint;
  preview: ProjectPreview;
};

// \`template\` and \`params\` let the UI translate the message.
export class ProjectError extends Error {
  constructor(readonly template: string, readonly params: Record<string, number> = {}) {
    super(template.replace(/\{(\w+)\}/g, (match, key: string) => key in params ? String(params[key]) : match));
  }
}

const fail = (template: string, params?: Record<string, number>): never => { throw new ProjectError(template, params); };
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const vector = (value: unknown) => Array.isArray(value) && value.length === 3 && value.every(isNumber) ? value : null;

export function serializeProject(project: Project) {
  const {seed, cells, finish, rules, print, preview} = project;
  return JSON.stringify({
    format: PROJECT_FORMAT, version: PROJECT_VERSION, seed, cells,
    options: {height: 32, ...finish}, rules,
    printArea: print,
    preview: {
      view: preview.view, paletteIndex: preview.paletteIndex,
      ...(preview.camera && {
        position: preview.camera.position, target: preview.camera.target,
        zoom: preview.camera.zoom, extent: preview.camera.extent,
      }),
    },
  }, null, 2);
}

// Saved values are laid over the current defaults: unknown keys are dropped and out-of-range values clamped,
// so files written by older versions keep loading after rules change.
function mergeParams(target: RuleParameters, saved: unknown) {
  if (!isObject(saved)) return;
  for (const [id, param] of Object.entries(target)) {
    const value = isObject(saved[id]) ? saved[id].value : undefined;
    if (param.type === 'range' && isNumber(value)) param.value = clamp(value, param.min, param.max);
    else if (param.type === 'enum' && typeof value === 'string' && value in param.choices) param.value = value;
    else if (param.type === 'bool' && typeof value === 'boolean') param.value = value;
    else if (param.type === 'assetSet' && Array.isArray(value)) {
      const known = new Set(assets.filter(asset => asset.kind === param.kind).map(asset => asset.id));
      param.value = [...new Set(value.filter((id): id is string => typeof id === 'string' && known.has(id)))];
    }
  }
}

function legacyDensity(rules: unknown) {
  const layer = Array.isArray(rules) ? rules.find(item => isObject(item) && item.id === 'windows') : null;
  const rule = isObject(layer) && Array.isArray(layer.rules) ? layer.rules.find(item => isObject(item) && item.id === 'facadeRhythm') : null;
  const param = isObject(rule) && isObject(rule.params) ? rule.params.density : null;
  return isObject(param) && isNumber(param.value) ? param.value : null;
}

export function mergeRules(saved: unknown) {
  const rules = structuredClone(defaultRules);
  if (!Array.isArray(saved)) return rules;
  for (const layer of rules) {
    const source = saved.find(item => isObject(item) && item.id === layer.id);
    if (!isObject(source)) continue;
    if (!layer.required && typeof source.enabled === 'boolean') layer.enabled = source.enabled;
    mergeParams(layer.params, source.params);
    const savedRules = Array.isArray(source.rules) ? source.rules : [];
    for (const rule of layer.rules) {
      const ruleSource = savedRules.find(item => isObject(item) && item.id === rule.id);
      if (!isObject(ruleSource)) continue;
      if (!rule.required && typeof ruleSource.enabled === 'boolean') rule.enabled = ruleSource.enabled;
      mergeParams(rule.params, ruleSource.params);
    }
  }
  return rules;
}

export function parseProject(text: string): Project {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    fail('Файл не является JSON.');
  }
  if (!isObject(data) || (data.format !== PROJECT_FORMAT && data.format !== LEGACY_PROJECT_FORMAT)) {
    fail('Это не файл проекта домика.');
  }
  const file = data as Record<string, unknown>;
  if (!isNumber(file.version) || file.version > PROJECT_VERSION) fail('Файл создан более новой версией редактора.');
  if (!Number.isInteger(file.seed) || (file.seed as number) < 0 || (file.seed as number) > 0xffffffff) fail('В файле нет корректного seed сетки.');

  const cells = Array.isArray(file.cells) ? file.cells : fail('В файле нет списка клеток.');
  if (!cells.every(key => typeof key === 'string' && /^\d+(,[1-9]\d*)?$/.test(key))) fail('Список клеток повреждён.');
  if (new Set(cells).size !== cells.length) fail('Клетки в файле повторяются.');
  if (cells.length > MAX_CELLS) fail('В модели больше {n} клеток.', {n: MAX_CELLS});

  const area = isObject(file.printArea) ? file.printArea : fail('В файле нет области печати.');
  const {width, depth, margin, columns, rows} = area;
  if (![width, depth, margin].every(isNumber) || !Number.isInteger(columns) || !Number.isInteger(rows)
    || (columns as number) < 1 || (rows as number) < 1) fail('Область печати в файле повреждена.');
  const print = {
    width: width as number, depth: depth as number, margin: margin as number,
    columns: columns as number, rows: rows as number,
    curvature: isNumber(area.curvature) ? clamp(area.curvature, 0, 1) : 1,
  };

  const options = isObject(file.options) ? file.options : {};
  const finish: ProjectFinish = {
    wall: isNumber(options.wall) ? clamp(options.wall, 1.8, 3) : 2,
    gap: isNumber(options.gap) ? clamp(options.gap, 0, 1) : .5,
    // Older files had one clearance for every fit.
    seatGap: clamp(isNumber(options.seatGap) ? options.seatGap : isNumber(options.gap) ? options.gap : 0, 0, .5),
    wallRelief: wallReliefs.includes(options.wallRelief as string) ? options.wallRelief as string : 'plain',
    roofRelief: roofReliefs.includes(options.roofRelief as string) ? options.roofRelief as string : 'plain',
    glazing: options.glazing === true,
    // Older files kept the density as a parameter of the facade window rule.
    density: clamp(isNumber(options.density) ? options.density : legacyDensity(file.rules) ?? DEFAULT_DENSITY, 0, 1),
  };

  const savedPreview = isObject(file.preview) ? file.preview : {};
  const position = vector(savedPreview.position), target = vector(savedPreview.target);
  const preview: ProjectPreview = {
    view: views.includes(savedPreview.view as string) ? savedPreview.view as string : 'assembled',
    paletteIndex: Number.isInteger(savedPreview.paletteIndex) ? savedPreview.paletteIndex as number : 0,
    camera: position && target && isNumber(savedPreview.zoom) && savedPreview.zoom > 0 ? {
      position, target, zoom: savedPreview.zoom,
      extent: isNumber(savedPreview.extent) && savedPreview.extent > 0 ? savedPreview.extent : 70,
    } : undefined,
  };

  return {seed: file.seed as number, cells: cells as string[], finish, rules: mergeRules(file.rules), print, preview};
}

// Rebuilds the saved lot and checks the model on it; throws a user-facing ProjectError otherwise.
export function projectArea(project: Project) {
  const {width, depth, margin, columns, rows, curvature} = project.print;
  const area = printArea(width, depth, margin, project.seed, {columns, rows}, curvature);
  if (!area) fail('Область печати из файла не подходит для сетки.');
  const cells = new Set(project.cells);
  if (!connected(area!.topology, cells)) fail('Клетки модели не совпадают с сеткой участка.');
  return {area: area!, cells};
}
