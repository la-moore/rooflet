<script setup lang="ts">
import { palettes, type createEditorState } from '../editorState.ts';
import { computed } from 'vue';
import { t } from '../i18n.ts';
import UiCheckbox from './ui/UiCheckbox.vue';
import UiSelect from './ui/UiSelect.vue';
import UiSlider from './ui/UiSlider.vue';

defineProps<{settings: ReturnType<typeof createEditorState>['finish']; paletteIndex?: number}>();
defineEmits<{rebuild: []; 'queue-rebuild': []; palette: [index: number]}>();

const wallReliefs = computed(() => ({ plain: t('Гладкая'), brick: t('Кирпич'), stone: t('Камень') }));
const roofReliefs = computed(() => ({ plain: t('Гладкая'), tile: t('Черепица'), metal: t('Волнистый металлический лист') }));
</script>

<template>
  <section class="space-y-4">
    <h3 class="group-title">{{ t('Поверхности') }}</h3>
    <UiSelect v-model="settings.wallRelief" :label="t('Отделка стен')" :options="wallReliefs" @change="$emit('rebuild')" />
    <UiSelect v-model="settings.roofRelief" :label="t('Отделка крыши')" :options="roofReliefs" @change="$emit('rebuild')" />
  </section>
  <section class="space-y-4 border-t border-line pt-6">
    <h3 class="group-title">{{ t('Геометрия') }}</h3>
    <UiSlider v-model="settings.wall" :label="t('Толщина стен')" :min="1.8" :max="3" step=".2"
      :display="`${settings.wall.toFixed(1)} ${t('мм')}`" @input="$emit('queue-rebuild')" />
    <div class="space-y-2">
      <UiSlider v-model="settings.seatGap" :label="t('Зазор посадки')" :min="0" :max=".5" step=".05"
        :display="`${settings.seatGap.toFixed(2)} ${t('мм')}`" @input="$emit('queue-rebuild')" />
      <p class="text-xs text-muted">
        {{ t('Детали, которые печатаются в той же плоскости, что и гнездо: крыши и веранды в корпусе, стёкла в рамах.') }}
      </p>
    </div>
    <div class="space-y-2">
      <UiSlider v-model="settings.gap" :label="t('Зазор вставок')" :min="0" :max="1" step=".05"
        :display="`${settings.gap.toFixed(2)} ${t('мм')}`" @input="$emit('queue-rebuild')" />
      <p class="text-xs text-muted">
        {{ t('Окна, двери, дымоход и дормеры: они печатаются лицом вниз, а проём под ними стоит вертикально.') }}
      </p>
    </div>
  </section>
  <section class="space-y-2 border-t border-line pt-6">
    <h3 class="group-title">{{ t('Ассеты') }}</h3>
    <UiSlider v-model="settings.density" :label="t('Плотность ассетов')" :min="0" :max="1" step=".05"
      :display="`${Math.round(settings.density * 100)}%`" @input="$emit('queue-rebuild')" />
    <p class="text-xs text-muted">
      {{ t('Доля заполненности здания: сколько свободных мест на стенах занимают окна, а клеток крыши — дымоход, мансардные окна и дормеры. Главная дверь ставится всегда.') }}
    </p>
  </section>
  <section class="space-y-2 border-t border-line pt-6">
    <h3 class="group-title">{{ t('Окна') }}</h3>
    <UiCheckbox v-model="settings.glazing" :label="t('Стёкла отдельными деталями')" @change="$emit('rebuild')" />
    <p class="text-xs text-muted">
      {{ t('Тонкие пластины для печати прозрачным пластиком, вставляются в рамы изнутри. Без стёкол проёмы окон остаются открытыми.') }}
    </p>
  </section>
  <section class="border-t border-line pt-6">
    <h3 class="group-title">{{ t('Палитра предпросмотра') }}</h3>
    <div class="flex flex-wrap gap-3">
      <button v-for="(palette, index) in palettes" :key="index"
        class="size-8 rounded-full ring-1 ring-ink/15 transition hover:scale-105 aria-pressed:outline-2 aria-pressed:outline-offset-2 aria-pressed:outline-green"
        :style="{ background: `linear-gradient(135deg,${palette[0]} 50%,${palette[1]} 50%)` }"
        :title="t('Палитра {n}', { n: index + 1 })" :aria-label="t('Палитра {n}', { n: index + 1 })"
        :aria-pressed="index === paletteIndex" @click="$emit('palette', index)">
      </button>
    </div>
  </section>
</template>
