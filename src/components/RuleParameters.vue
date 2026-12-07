<script setup lang="ts">
import { assets } from '../tiles/assets.ts';
import { t } from '../i18n.ts';
import UiCheckbox from './ui/UiCheckbox.vue';
import UiSelect from './ui/UiSelect.vue';
import UiSlider from './ui/UiSlider.vue';

import type {RuleParameters} from '../rules/default.ts';

defineProps<{params: RuleParameters}>();
const emit = defineEmits(['change']);
const titleKeys: Record<string, string> = {
  pitch: 'Уклон крыши',
  cornice: 'Межэтажный пояс и карниз',
  openings: 'Проёмы во внутренних стенах',
  set: 'Варианты',
  minCells: 'Мин. плиток под крышей',
};

const title = (id: string | number) => titleKeys[id] ? t(titleKeys[id]) : String(id);
const choices = (values: Record<string, string>) =>
  Object.fromEntries(Object.entries(values).map(([value, label]) => [value, t(label)]));

function display(id: string | number, value: number) {
  if (id === 'pitch') return `${value}°`;
  return String(value);
}

function toggleAsset(param: Extract<RuleParameters[string], {type: 'assetSet'}>, id: string) {
  param.value = param.value.includes(id) ? param.value.filter(value => value !== id) : [...param.value, id];
  emit('change');
}
</script>

<template>
  <template v-for="(param, id) in params" :key="id">
    <UiCheckbox v-if="param.type === 'bool'" v-model="param.value" :label="title(id)" @change="emit('change')" />
    <div v-else-if="param.type === 'assetSet'" role="group" :aria-label="title(id)">
      <p class="label mb-2">{{ title(id) }}</p>
      <div class="flex flex-wrap gap-1.5">
        <button v-for="asset in assets.filter(asset => asset.kind === param.kind)" :key="asset.id" type="button"
          class="h-7 rounded-full px-3 text-xs font-medium ring-1 transition-colors ring-inset"
          :class="param.value.includes(asset.id)
            ? 'bg-lime text-green-dark ring-green/30'
            : 'bg-white text-muted ring-ink/12 hover:text-ink'"
          :aria-pressed="param.value.includes(asset.id)" @click="toggleAsset(param, asset.id)">
          {{ t(asset.title) }}
        </button>
      </div>
    </div>
    <UiSlider v-else-if="param.type === 'range'" v-model="param.value" :label="title(id)"
      :min="param.min" :max="param.max" :step="param.step" :display="display(id, param.value)" @input="emit('change')" />
    <UiSelect v-else-if="param.type === 'enum'" v-model="param.value" :label="title(id)"
      :options="choices(param.choices)" @change="emit('change')" />
  </template>
</template>
