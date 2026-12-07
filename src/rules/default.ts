import type {conditions} from './conditions.ts';
import type {LayerId} from '../gen/pipeline.ts';

export type RuleParameters = Record<string,
  ReturnType<typeof range> | ReturnType<typeof assetSet> |
  {type: 'enum'; value: string; choices: Record<string, string>} |
  {type: 'bool'; value: boolean}
>;
export type Layer = ReturnType<typeof layer>;
export type Rule = ReturnType<typeof rule>;

const layer = (id: LayerId, title: string, rules: ReturnType<typeof rule>[] = [], params: RuleParameters = {}, required = false) =>
  ({id, title, required, enabled: true, params, rules});
// A required rule is the layer's only way to place anything: it has no switch
// of its own, the layer switch turns it off.
const rule = (id: string, title: string, when: (keyof typeof conditions)[], apply = id, params: RuleParameters = {}, enabled = true, required = false) =>
  ({id, title, when, apply, params, enabled, required});
const range = (min: number, max: number, step: number, value: number) => ({type: 'range' as const, min, max, step, value});
const assetSet = (kind: string, value: string[]) => ({type: 'assetSet' as const, kind, value});

// Share of the free wall slots and roof cells that receive inserts.
export const DEFAULT_DENSITY = .6;

export const defaultRules = [
  layer('massing', 'Этажи', [], {}, true),
  layer('walls', 'Стены', [], {
    cornice: {type: 'enum', value: 'triangular', choices: {
      triangular: 'Треугольный', stepped: 'Ступенчатый', none: 'Без пояса и карниза'
    }},
    openings: {type: 'bool', value: true}
  }, true),
  layer('roofGroups', 'Группы крыши', [
    rule('wings', 'Двускатные полосы', [])
  ]),
  layer('roof', 'Крыша', [], {pitch: range(20, 45, 1, 45)}),
  layer('doors', 'Двери', [
    rule('mainDoor', 'Главный вход', ['noDoors']),
    rule('secondDoor', 'Дополнительный вход', ['hasDoor', 'fourCells'], 'secondDoor', {}, false),
    rule('terraceDoor', 'Выход на веранду', ['noDoors'], 'terraceDoor')
  ], {set: assetSet('door', ['panel', 'boards', 'doorTransom', 'brace', 'archedBoards', 'doubleDoor', 'sidelights', 'dutch', 'glazedDoor', 'porthole', 'barn'])}),
  layer('windows', 'Окна', [
    rule('facadeRhythm', 'Окна вразброс, один стиль на фасаде', ['wallSlot', 'notDoor', 'clearOfLowerRoof'], 'placeWindow', {
      set: assetSet('window', ['cross', 'triple', 'transom', 'arch', 'lancet', 'segmental', 'oculus', 'slit', 'boardShutters', 'louvreShutters', 'earTrim', 'voussoir', 'flatSill', 'diamond', 'grid', 'fanlight', 'twin', 'palladian'])
    }, true, true)
  ]),
  layer('chimney', 'Дымоход', [
    rule('slopeAnchor', 'Дымоход на свободном скате', ['chimneyAnchor'], 'placeChimney', {}, true, true)
  ], {set: assetSet('chimney', ['singleFlue', 'doubleFlue', 'stepped', 'banded'])}),
  layer('skylight', 'Мансардные окна', [
    rule('roofWindow', 'Окно во фронтоне', ['largeRoof', 'freeRoofCell'], 'placeSkylight', {
      minCells: range(1, 12, 1, 4)
    }, true, true)
  ], {set: assetSet('skylight', ['skylight'])}),
  layer('dormer', 'Слуховое окно (дормер)', [
    rule('gableDormer', 'Дормер на свободном скате', [], 'placeDormer', {}, true, true)
  ], {set: assetSet('dormer', ['gableDormer'])}),
  layer('printPrep', 'Подготовка к печати', [], {}, true)
];

export function parameterValues(params: RuleParameters) {
  return Object.fromEntries(Object.entries(params).map(([id, param]) => [id, param.value]));
}
