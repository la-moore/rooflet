<script setup lang="ts">
import { ref, watch } from 'vue';
import type { createEditorState } from '../editorState.ts';
import AppIcon from './AppIcon.vue';
import { t } from '../i18n.ts';
import UiSlider from './ui/UiSlider.vue';

const props = defineProps<{settings: ReturnType<typeof createEditorState>['print']; size?: string; error?: string}>();
// Без аргумента — случайный seed.
const emit = defineEmits<{seed: [seed?: number]; curvature: []; apply: []}>();

const seedText = ref(String(props.settings.seed));
watch(() => props.settings.seed, (seed) => { seedText.value = String(seed); });

function applySeed() {
  const text = seedText.value.trim();
  const seed = Number(text);
  if (!/^\d+$/.test(text) || seed > 0xffffffff) {
    seedText.value = String(props.settings.seed);
    return;
  }
  if (seed !== props.settings.seed) emit('seed', seed);
}

const fields = [
  { id: 'printWidth', key: 'width', label: 'Ширина', min: 1 },
  { id: 'printDepth', key: 'depth', label: 'Глубина', min: 1 },
  { id: 'printMargin', key: 'margin', label: 'Отступ', min: 0 },
] as const;
</script>

<template>
  <section class="space-y-4">
    <h3 class="group-title">{{ t('Сетка') }}</h3>
    <div>
      <label class="label mb-1.5" for="gridSeed">Seed</label>
      <div class="flex gap-2">
        <input id="gridSeed" v-model="seedText" type="text" inputmode="numeric" autocomplete="off" spellcheck="false"
          class="field min-w-0 grow tabular-nums" @change="applySeed" @keydown.enter.prevent="applySeed">
        <button class="btn btn-outline btn-icon shrink-0" :aria-label="t('Случайный seed')" :title="t('Случайный seed')" @click="emit('seed')">
          <AppIcon name="shuffle" class="size-5" />
        </button>
      </div>
    </div>
    <UiSlider v-model="settings.curvature" :label="t('Кривизна сетки')" :min="0" :max="100"
      :display="`${settings.curvature}%`" @input="$emit('curvature')" />
  </section>
  <section class="border-t border-line pt-6">
    <h3 class="group-title">{{ t('Область печати') }}</h3>
    <form @submit.prevent="$emit('apply')" class="space-y-4">
      <div class="grid grid-cols-3 gap-2">
        <div v-for="field in fields" :key="field.id">
          <label class="label mb-1.5" :for="field.id">{{ t(field.label) }}</label>
          <div class="flex items-center rounded-lg bg-white outline-1 -outline-offset-1 outline-ink/15 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:-outline-offset-2 has-[input:focus-visible]:outline-green">
            <input :id="field.id" v-model.number="settings[field.key]" type="number" :min="field.min" step="any" required
              class="block w-full min-w-0 grow bg-transparent py-1.5 pl-3 text-sm tabular-nums focus:outline-none">
            <span class="shrink-0 pr-2.5 text-xs text-muted select-none">{{ t('мм') }}</span>
          </div>
        </div>
      </div>
      <p class="hint" role="status">{{ size }}</p>
      <p v-show="error" class="rounded-lg bg-danger/8 px-3 py-2 text-sm text-danger" role="status">{{ error }}</p>
      <button type="submit" class="btn btn-primary w-full">{{ t('Применить') }}</button>
    </form>
  </section>
</template>
