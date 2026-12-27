// UI translation. Russian text is the source and the key; English is looked up
// by it, so data titles (layers, rules, assets, part names) translate as is.
import { ref, watchEffect } from 'vue';

export type Locale = 'ru' | 'en';
type Params = Record<string, string | number>;
// A message kept in state: the Russian template and its values, translated on render.
export type Message = string | [template: string, params: Params];

const STORAGE_KEY = 'locale';

function initialLocale(): Locale {
  const saved = globalThis.localStorage?.getItem(STORAGE_KEY);
  if (saved === 'ru' || saved === 'en') return saved;
  return globalThis.navigator?.language?.toLowerCase().startsWith('ru') === false ? 'en' : 'ru';
}

export const locale = ref<Locale>(initialLocale());

const APP_NAME = 'Rooflet';
if (typeof document !== 'undefined') {
  watchEffect(() => {
    document.documentElement.lang = locale.value;
    document.title = APP_NAME;
    localStorage.setItem(STORAGE_KEY, locale.value);
  });
}

const en: Record<string, string> = {
  // App shell
  'Панели настроек': 'Settings panels',
  'Напишите нам в Telegram': 'Write to us on Telegram',
  'Участок': 'Lot',
  'Участок и область печати': 'Lot and print area',
  'Отделка': 'Finish',
  'Геометрия, отделка и палитра': 'Geometry, finish and palette',
  'Слои': 'Layers',
  'Слои и правила генерации': 'Layers and generation rules',
  'Домик': 'House',
  'Разборка': 'Exploded',
  'Корпус': 'Body',
  'Не удалось запустить 3D-редактор.': 'Could not start the 3D editor.',
  'Открыть проект JSON': 'Open JSON project',
  'Открыть': 'Open',
  'Файл проекта': 'Project file',
  'Экспорт модели': 'Export model',
  'Экспорт': 'Export',
  'Отменить (⌘Z)': 'Undo (⌘Z)',
  'Отменить': 'Undo',
  'Вид': 'View',
  'Инструменты': 'Tools',
  'Клик': 'Click',
  'Перетаскивание': 'Drag',
  'Добавлять клетки': 'Add cells',
  'Удалять клетки': 'Remove cells',
  'Двигать вид': 'Pan the view',
  'Вращать вид': 'Rotate the view',
  'Вернуть камеру к модели': 'Return camera to the model',
  'К модели': 'To model',
  'Показать весь стол печати': 'Show the whole print bed',
  'К столу': 'To bed',
  'Язык': 'Language',
  'Закрыть': 'Close',
  // Export drawer
  'Клетки': 'Cells',
  'Детали': 'Parts',
  'Для печати': 'For printing',
  'Средняя сторона клетки — около 32 мм. Корпус полый и открыт снизу. Крыша и вставки имеют посадочные зазоры.':
    'An average cell side is about 32 mm. The body is hollow and open at the bottom. The roof and inserts have fit clearances.',
  'Все детали — ZIP': 'All parts — ZIP',
  'Каждая деталь — отдельный STL в миллиметрах, плюс README с порядком сборки.':
    'Each part is a separate STL in millimetres, plus a README with the assembly order.',
  'Архив недоступен: в геометрии есть ошибки.': 'Archive unavailable: the geometry has errors.',
  'Экспериментальная геометрия. Перед печатью проверь ориентацию, посадку и модель в слайсере.':
    'Experimental geometry. Before printing, check orientation, fit and the model in your slicer.',
  'Отдельные детали': 'Individual parts',
  'Проект': 'Project',
  'Сохранить JSON': 'Save JSON',
  'Сетка участка, клетки, отделка, правила и вид. Открыть проект можно кнопкой «Открыть» сверху — это заменит текущую модель.':
    'Lot grid, cells, finish, rules and view. Open a project with the “Open” button at the top — it replaces the current model.',
  'Масштаб — миллиметры. Каждая деталь в отдельном STL. Снимите вставки и дымоход, затем поднимайте крыши вертикально, начиная с верхнего этажа.':
    'Units are millimetres. Each part is a separate STL. Remove the inserts and chimney, then lift the roofs off vertically, starting from the top storey.',
  'Скачать отдельную деталь': 'Download this part',
  'Скачать STL: {name}': 'Download STL: {name}',
  'мм': 'mm',
  'мм³': 'mm³',
  // Editor messages
  'Собираем мастерскую…': 'Setting up the workshop…',
  'Корпус должен оставаться целым.': 'The body must stay in one piece.',
  'Лимит модели — {n} клеток.': 'The model is limited to {n} cells.',
  'Выбери соседнюю клетку или более низкую колонну.': 'Pick a neighbouring cell or a lower column.',
  'Внутри: {width} × {depth} мм · {columns} × {rows} ячеек': 'Inside: {width} × {depth} mm · {columns} × {rows} cells',
  'Не удалось перестроить геометрию.': 'Could not rebuild the geometry.',
  'Для текущей сетки нужно не менее {width} × {depth} мм внутри. Новый seed очистит модель и позволит выбрать меньший размер.':
    'The current grid needs at least {width} × {depth} mm inside. A new seed clears the model and allows a smaller size.',
  'Внутренняя ширина и глубина должны быть не менее {min} мм.': 'Inner width and depth must be at least {min} mm.',
  'Проект загружен.': 'Project loaded.',
  'Не удалось загрузить геометрическое ядро.': 'Could not load the geometry kernel.',
  // Project file errors
  'Файл не является JSON.': 'The file is not JSON.',
  'Это не файл проекта домика.': 'This is not a house project file.',
  'Файл создан более новой версией редактора.': 'The file was made by a newer version of the editor.',
  'В файле нет корректного seed сетки.': 'The file has no valid grid seed.',
  'В файле нет списка клеток.': 'The file has no cell list.',
  'Список клеток повреждён.': 'The cell list is damaged.',
  'Клетки в файле повторяются.': 'The file repeats cells.',
  'В модели больше {n} клеток.': 'The model has more than {n} cells.',
  'В файле нет области печати.': 'The file has no print area.',
  'Область печати в файле повреждена.': 'The print area in the file is damaged.',
  'Область печати из файла не подходит для сетки.': 'The print area in the file does not fit the grid.',
  'Клетки модели не совпадают с сеткой участка.': 'The model cells do not match the lot grid.',
  // Lot
  'Сетка': 'Grid',
  'Случайный seed': 'Random seed',
  'Кривизна сетки': 'Grid curvature',
  'Область печати': 'Print area',
  'Ширина': 'Width',
  'Глубина': 'Depth',
  'Отступ': 'Margin',
  'Применить': 'Apply',
  // Finish
  'Поверхности': 'Surfaces',
  'Отделка стен': 'Wall finish',
  'Отделка крыши': 'Roof finish',
  'Гладкая': 'Plain',
  'Кирпич': 'Brick',
  'Камень': 'Stone',
  'Черепица': 'Tiles',
  'Волнистый металлический лист': 'Corrugated metal sheet',
  'Геометрия': 'Geometry',
  'Толщина стен': 'Wall thickness',
  'Зазор посадки': 'Seating clearance',
  'Детали, которые печатаются в той же плоскости, что и гнездо: крыши и веранды в корпусе, стёкла в рамах.':
    'Parts printed in the same plane as their socket: roofs and decks in the body, glass in the frames.',
  'Зазор вставок': 'Insert clearance',
  'Окна, двери, дымоход и дормеры: они печатаются лицом вниз, а проём под ними стоит вертикально.':
    'Windows, doors, the chimney and dormers: they print face-down while their opening stands upright.',
  'Ассеты': 'Assets',
  'Плотность ассетов': 'Asset density',
  'Доля заполненности здания: сколько свободных мест на стенах занимают окна, а клеток крыши — дымоход, мансардные окна и дормеры. Главная дверь ставится всегда.':
    'How full the building is: the share of free wall spots taken by windows, and of roof cells by the chimney, skylights and dormers. The main door is always placed.',
  'Окна': 'Windows',
  'Стёкла отдельными деталями': 'Glass as separate parts',
  'Тонкие пластины для печати прозрачным пластиком, вставляются в рамы изнутри. Без стёкол проёмы окон остаются открытыми.':
    'Thin plates to print in clear plastic, inserted into the frames from inside. Without glass the window openings stay open.',
  'Палитра предпросмотра': 'Preview palette',
  'Палитра {n}': 'Palette {n}',
  // Layers and rules
  'всегда': 'always',
  'Правила': 'Rules',
  'Группировка': 'Grouping',
  'Уклон крыши': 'Roof pitch',
  'Межэтажный пояс и карниз': 'Belt course and cornice',
  'Проёмы во внутренних стенах': 'Openings in inner walls',
  'Варианты': 'Variants',
  'Мин. плиток под крышей': 'Min. tiles under the roof',
  'Этажи': 'Storeys',
  'Стены': 'Walls',
  'Треугольный': 'Triangular',
  'Ступенчатый': 'Stepped',
  'Без пояса и карниза': 'No belt or cornice',
  'Группы крыши': 'Roof groups',
  'Двускатные полосы': 'Gable strips',
  'Крыша': 'Roof',
  'Двери': 'Doors',
  'Главный вход': 'Main entrance',
  'Дополнительный вход': 'Extra entrance',
  'Выход на веранду': 'Veranda exit',
  'Окна вразброс, один стиль на фасаде': 'Scattered windows, one style per facade',
  'Дымоход': 'Chimney',
  'Дымоход на свободном скате': 'Chimney on a free slope',
  'Мансардные окна': 'Skylights',
  'Окно во фронтоне': 'Gable window',
  'Слуховое окно (дормер)': 'Dormer',
  'Дормер на свободном скате': 'Dormer on a free slope',
  'Подготовка к печати': 'Print preparation',
  // Parts
  'Дверь': 'Door',
  'Окно': 'Window',
  'Окно фронтона': 'Gable window',
  'Стекло': 'Glass',
  // Doors
  'Филенчатая': 'Panelled',
  'Дощатая': 'Boarded',
  'С фрамугой': 'With transom',
  'С раскосом': 'Braced',
  'Арочная': 'Arched',
  'Двустворчатая': 'Double',
  'С боковыми окошками': 'With sidelights',
  'Голландская': 'Dutch',
  'Остеклённая': 'Glazed',
  'С иллюминатором': 'With porthole',
  'Амбарные ворота': 'Barn door',
  // Windows
  'Крестовина': 'Cross',
  'Три секции': 'Three sections',
  'Арочное окно': 'Arched window',
  'Стрельчатое': 'Lancet',
  'С лучковой перемычкой': 'Segmental arch',
  'Круглое': 'Round',
  'Узкое высокое': 'Narrow tall',
  'Со ставнями из досок': 'Board shutters',
  'Со ставнями-жалюзи': 'Louvred shutters',
  'С наличником «с ушками»': 'Eared trim',
  'С клинчатой перемычкой': 'Voussoir lintel',
  'С плоским подоконником': 'Flat sill',
  'Ромбовый переплёт': 'Diamond lattice',
  'Частая расстекловка': 'Multi-pane grid',
  'С полукруглой фрамугой': 'Fanlight',
  'Сдвоенное': 'Twin',
  'Палладиево': 'Palladian',
  // Chimneys and roof inserts
  'Одинарный': 'Single flue',
  'Двухканальный': 'Double flue',
  'С пояском': 'Banded',
  'Мансардное окно': 'Skylight',
};

const numberFormats: Record<Locale, Intl.NumberFormat> = {
  ru: new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 }),
  en: new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 }),
};

export function t(message: Message, params: Params = {}): string {
  const [template, values] = typeof message === 'string' ? [message, params] : message;
  const text = locale.value === 'en' ? en[template] ?? template : template;
  return text.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = values[key];
    if (value === undefined) return match;
    return typeof value === 'number' ? numberFormats[locale.value].format(value) : value;
  });
}

// Part names are built by generation as "Окно 3 · Крестовина"; translate each piece.
export function partName(name: string): string {
  return name.split(' · ').map(piece => {
    const [, title, number = ''] = /^(.*?)((?: \d+)?)$/.exec(piece)!;
    return t(title) + number;
  }).join(' · ');
}
