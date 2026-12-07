<script setup lang="ts">
import AppIcon from './AppIcon.vue';
import { partName, t } from '../i18n.ts';

import type {Part} from '../gen/pipeline.ts';

defineProps<{parts: Part[]}>();
defineEmits<{download: [part: Part, index: number]}>();

const symbols = {
  body: 'box', roof: 'home', chimney: 'fire', door: 'login',
  window: 'grid', skylight: 'grid', dormer: 'grid', glass: 'grid',
};
</script>

<template>
  <ul class="divide-y divide-line overflow-hidden rounded-lg ring-1 ring-line">
    <li v-for="(part, index) in parts" :key="index" class="flex items-center gap-3 px-3 py-2.5">
      <span class="grid size-8 shrink-0 place-items-center rounded-md bg-ink/5 text-muted">
        <AppIcon :name="symbols[part.kind]" style-name="outline" class="size-[18px]" />
      </span>
      <span class="min-w-0 flex-1">
        <span class="block truncate text-sm font-medium">{{ partName(part.name) }}</span>
        <span class="block text-xs text-muted tabular-nums">{{ Math.round(part.volume) }} {{ t('мм³') }}</span>
      </span>
      <button class="btn btn-outline btn-sm" :title="t('Скачать отдельную деталь')"
        :aria-label="t('Скачать STL: {name}', { name: partName(part.name) })" @click="$emit('download', part, index)">STL</button>
    </li>
  </ul>
</template>
