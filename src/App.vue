<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import { startEditor } from './app.ts';
import { createEditorState } from './editorState.ts';
import { locale, t, type Locale } from './i18n.ts';
import lamooreLogo from './assets/lamoore.svg?raw';
import telegramIcon from './assets/telegram.svg?raw';
import roofletLogo from './assets/rooflet.svg?raw';
import AppIcon from './components/AppIcon.vue';
import FinishSettings from './components/FinishSettings.vue';
import LotSettings from './components/LotSettings.vue';
import PartList from './components/PartList.vue';
import RulesPanel from './components/RulesPanel.vue';
import SideDrawer from './components/SideDrawer.vue';

const state = createEditorState();
const canvas = ref<HTMLCanvasElement | null>(null);
const projectInput = ref<HTMLInputElement | null>(null);
const drawers = reactive<Record<'left' | 'right', string | null>>({ left: null, right: null });
const partCount = computed(() => state.hasResult ? state.parts.length : '—');
const settingsDrawers = [
  { id: 'lotDrawer', title: 'Участок', tooltip: 'Участок и область печати', icon: 'grid' },
  { id: 'styleDrawer', title: 'Отделка', tooltip: 'Геометрия, отделка и палитра', icon: 'palette' },
  { id: 'layersDrawer', title: 'Слои', tooltip: 'Слои и правила генерации', icon: 'layers' },
];
const languages: { id: Locale; title: string }[] = [
  { id: 'ru', title: 'RU' },
  { id: 'en', title: 'EN' },
];
const tools = [
  { id: 'add', title: 'Добавлять клетки', icon: 'plus-lg' },
  { id: 'remove', title: 'Удалять клетки', icon: 'minus-lg' },
] as const;
const dragModes = [
  { id: 'pan', title: 'Двигать вид', icon: 'hand' },
  { id: 'rotate', title: 'Вращать вид', icon: 'refresh' },
] as const;
const views = [
  { id: 'assembled', title: 'Домик' },
  { id: 'exploded', title: 'Разборка' },
  { id: 'shell', title: 'Корпус' },
];
let editor: ReturnType<typeof startEditor> | undefined;

function setLocale(next: Locale) {
  locale.value = next;
}

function toggleDrawer(side: keyof typeof drawers, id: string) {
  drawers[side] = drawers[side] === id ? null : id;
}

function handleKey(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    const activeDrawer = document.activeElement?.closest<HTMLElement>('.drawer');
    const focusedSide = activeDrawer?.dataset.side;
    if ((focusedSide === 'left' || focusedSide === 'right') && drawers[focusedSide] === activeDrawer?.id) {
      drawers[focusedSide] = null;
    } else {
      drawers.left = drawers.right = null;
    }
  }
  if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 'z'
    && !(event.target instanceof Element && event.target.closest('input,select,textarea'))) {
    event.preventDefault();
    editor?.undo();
  }
}

function setView(view: string) {
  editor?.setView(view);
}

async function importProject(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  if (editor?.loadProject(await file.text())) drawers.right = null;
}

onMounted(() => {
  try {
    if (canvas.value) editor = startEditor(canvas.value, state);
  } catch (error) {
    console.error(error);
    state.loader = 'Не удалось запустить 3D-редактор.';
  }
  document.addEventListener('keydown', handleKey);
});

onUnmounted(() => {
  document.removeEventListener('keydown', handleKey);
  editor?.dispose();
});
</script>

<template>
  <main class="relative h-dvh w-full">
    <canvas ref="canvas" class="block size-full touch-none"></canvas>
    <div v-if="state.loader" class="absolute inset-0 z-50 grid place-items-center bg-stage">
      <div class="flex items-center gap-3 text-sm font-medium text-muted">
        <span class="size-4 animate-spin rounded-full border-2 border-green/25 border-t-green"></span>
        {{ t(state.loader) }}
      </div>
    </div>

    <nav class="cloud toolbar fixed top-3 left-3 z-20" :aria-label="t('Панели настроек')">
      <span class="pr-2 pl-1.5 text-lg font-semibold h-5 ml-1 [&>svg]:h-full [&>svg]:w-auto" v-html="roofletLogo"></span>
      <span class="divider hidden sm:block"></span>
      <button v-for="drawer in settingsDrawers" :key="drawer.id" class="btn max-sm:w-9 max-sm:px-0"
        :aria-controls="drawer.id" :aria-expanded="drawers.left === drawer.id" :title="t(drawer.tooltip)"
        @click="toggleDrawer('left', drawer.id)">
        <AppIcon :name="drawer.icon" style-name="outline" class="size-5" />
        <span class="max-sm:sr-only">{{ t(drawer.title) }}</span>
      </button>
    </nav>

    <div class="cloud toolbar fixed top-3 right-3 z-20">
      <button class="btn max-sm:w-9 max-sm:px-0" id="importProject" :disabled="!state.hasResult" @click="projectInput?.click()" :title="t('Открыть проект JSON')">
        <AppIcon name="document" style-name="outline" class="size-5" /><span class="max-sm:sr-only">{{ t('Открыть') }}</span>
      </button>
      <input ref="projectInput" type="file" accept=".json,application/json" class="hidden" :aria-label="t('Файл проекта')" @change="importProject">
      <button class="btn btn-primary max-sm:w-9 max-sm:px-0" id="exportButton" :disabled="!state.hasResult"
        aria-controls="exportDrawer" :aria-expanded="drawers.right === 'exportDrawer'" @click="toggleDrawer('right', 'exportDrawer')" :title="t('Экспорт модели')">
        <AppIcon name="download" style-name="base" class="size-5" /><span class="max-sm:sr-only">{{ t('Экспорт') }}</span>
      </button>
    </div>

    <div class="cloud toolbar fixed bottom-3 left-1/2 z-20 -translate-x-1/2 max-sm:inset-x-0 max-sm:bottom-0 max-sm:translate-x-0 max-sm:justify-center-safe max-sm:overflow-x-auto max-sm:rounded-none max-sm:[scrollbar-width:none] max-sm:*:shrink-0">
      <button class="btn btn-icon" id="undo" @click="editor?.undo()" :title="t('Отменить (⌘Z)')" :aria-label="t('Отменить')" :disabled="!state.canUndo"><AppIcon name="arrow-turn-left" style-name="base" class="size-5" /></button>
      <span class="divider"></span>
      <div class="segmented" role="group" :aria-label="t('Вид')">
        <button v-for="view in views" :key="view.id"
          :class="{ active: state.view === view.id }" :aria-pressed="state.view === view.id" @click="setView(view.id)">{{ t(view.title) }}</button>
      </div>
      <span class="divider"></span>
      <button class="btn btn-icon" id="resetCamera" @click="editor?.fit()" :title="t('Вернуть камеру к модели')" :aria-label="t('К модели')"><AppIcon name="crosshair" style-name="base" class="size-5" /></button>
      <button class="btn btn-icon" id="showPrintArea" @click="editor?.fitPrintArea()" :title="t('Показать весь стол печати')" :aria-label="t('К столу')"><AppIcon name="maximize" style-name="base" class="size-5" /></button>
    </div>

    <div class="cloud fixed bottom-3 left-3 z-20 flex flex-col items-center gap-1 p-1.5 max-sm:bottom-[3.75rem]"
      role="toolbar" :aria-label="t('Инструменты')">
      <div class="segmented flex-col" role="group" :aria-label="t('Клик')">
        <button v-for="tool in tools" :key="tool.id" class="grid size-10 place-items-center px-0"
          :class="{ active: state.tool === tool.id }" :aria-pressed="state.tool === tool.id"
          :title="t(tool.title)" :aria-label="t(tool.title)" @click="editor?.setTool(tool.id)">
          <AppIcon :name="tool.icon" class="size-5" />
        </button>
      </div>
      <div class="segmented flex-col" role="group" :aria-label="t('Перетаскивание')">
        <button v-for="mode in dragModes" :key="mode.id" class="grid size-10 place-items-center px-0"
          :class="{ active: state.dragMode === mode.id }" :aria-pressed="state.dragMode === mode.id"
          :title="t(mode.title)" :aria-label="t(mode.title)" @click="editor?.setDragMode(mode.id)">
          <AppIcon :name="mode.icon" class="size-5" />
        </button>
      </div>
    </div>

    <div class="cloud toolbar fixed right-3 bottom-3 z-10 gap-2 pr-3 max-lg:bottom-[4.25rem]">
      <div class="segmented" role="group" :aria-label="t('Язык')">
        <button v-for="option in languages" :key="option.id" :lang="option.id"
          :class="{ active: locale === option.id }" :aria-pressed="locale === option.id"
          @click="setLocale(option.id)">{{ option.title }}</button>
      </div>
      <a href="https://la-moore.ru" target="_blank" rel="noopener" aria-label="La Moore"
        class="flex h-5 mx-2 items-center rounded-lg text-ink/70 transition-colors hover:text-ink [&>svg]:h-full [&>svg]:w-auto"
        v-html="lamooreLogo"></a>
      <a href="https://t.me/lamoore_studio" target="_blank" rel="noopener"
        :aria-label="t('Напишите нам в Telegram')" :title="t('Напишите нам в Telegram')"
        class="flex size-5 items-center rounded-lg text-ink/70 transition-colors hover:text-ink [&>svg]:size-full"
        v-html="telegramIcon"></a>
    </div>

    <div class="pointer-events-none fixed bottom-[4.75rem] left-1/2 z-40 flex -translate-x-1/2 flex-col items-center gap-2">
      <p v-if="state.error" class="cloud toast text-danger" role="status">{{ t(state.error) }}</p>
      <p v-if="state.toast" class="cloud toast" role="status">{{ t(state.toast) }}</p>
    </div>

    <SideDrawer id="lotDrawer" :title="t('Участок')" side="left"
      :open="drawers.left === 'lotDrawer'" @close="drawers.left = null">
      <LotSettings :settings="state.print" :size="t(state.printSize)" :error="t(state.printError)"
        @seed="(seed) => editor?.newGrid(seed)" @curvature="editor?.changeCurvature()"
        @apply="editor?.applyPrintArea()" />
    </SideDrawer>

    <SideDrawer id="styleDrawer" :title="t('Отделка')" side="left"
      :open="drawers.left === 'styleDrawer'" @close="drawers.left = null">
      <FinishSettings :settings="state.finish" :palette-index="state.paletteIndex"
        @rebuild="editor?.rebuild()" @queue-rebuild="editor?.queueRebuild()" @palette="editor?.setPalette($event)" />
    </SideDrawer>

    <SideDrawer id="layersDrawer" :title="t('Слои')" side="left"
      :open="drawers.left === 'layersDrawer'" @close="drawers.left = null">
      <RulesPanel :layers="state.rules" @change="editor?.queueRebuild()" />
    </SideDrawer>

    <SideDrawer id="exportDrawer" :title="t('Экспорт')" side="right"
      :open="drawers.right === 'exportDrawer'" @close="drawers.right = null">
      <dl class="grid grid-cols-2 gap-2">
        <div class="rounded-lg bg-ink/4 px-4 py-3">
          <dt class="text-xs text-muted">{{ t('Клетки') }}</dt>
          <dd id="cellsCount" class="mt-0.5 text-2xl font-semibold tracking-tight tabular-nums">{{ state.cellsCount }}</dd>
        </div>
        <div class="rounded-lg bg-ink/4 px-4 py-3">
          <dt class="text-xs text-muted">{{ t('Детали') }}</dt>
          <dd id="partCount" class="mt-0.5 text-2xl font-semibold tracking-tight tabular-nums">{{ partCount }}</dd>
        </div>
      </dl>
      <section>
        <h3 class="group-title">{{ t('Для печати') }}</h3>
        <p class="hint mb-3">{{ t('Средняя сторона клетки — около 32 мм. Корпус полый и открыт снизу. Крыша и вставки имеют посадочные зазоры.') }}</p>
        <button class="btn btn-primary w-full" id="exportAll" :disabled="!state.canExport" @click="editor?.downloadAll()">
          <AppIcon name="document-zip" style-name="outline" class="size-5" />{{ t('Все детали — ZIP') }}
        </button>
        <p class="hint mt-2">{{ t(state.canExport ? 'Каждая деталь — отдельный STL в миллиметрах, плюс README с порядком сборки.' : 'Архив недоступен: в геометрии есть ошибки.') }}</p>
        <div class="mt-4 flex gap-2.5 rounded-lg bg-amber-50 p-3 text-sm text-amber-800 ring-1 ring-amber-600/15 ring-inset">
          <AppIcon name="alert-triangle" style-name="outline" class="mt-px size-4 text-amber-600" />
          <p>{{ t('Экспериментальная геометрия. Перед печатью проверь ориентацию, посадку и модель в слайсере.') }}</p>
        </div>
      </section>
      <section>
        <h3 class="group-title">{{ t('Отдельные детали') }}</h3>
        <PartList :parts="state.parts" @download="(part, index) => editor?.downloadPart(part, index)" />
      </section>
      <section class="border-t border-line pt-6">
        <h3 class="group-title">{{ t('Проект') }}</h3>
        <button class="btn btn-outline w-full" id="exportProject" @click="editor?.downloadProject()">
          <AppIcon name="document-text" style-name="outline" class="size-5" />{{ t('Сохранить JSON') }}
        </button>
        <p class="hint mt-2">{{ t('Сетка участка, клетки, отделка, правила и вид. Открыть проект можно кнопкой «Открыть» сверху — это заменит текущую модель.') }}</p>
      </section>
    </SideDrawer>

  </main>
</template>
