<script setup lang="ts">
import {computed, reactive} from 'vue';
import AppIcon from './AppIcon.vue';
import { t } from '../i18n.ts';
import RuleParameters from './RuleParameters.vue';
import UiCheckbox from './ui/UiCheckbox.vue';
import UiSwitch from './ui/UiSwitch.vue';

import type {Layer} from '../rules/default.ts';

const props = defineProps<{layers: Layer[]}>();
defineEmits(['change']);

const roofGrouping = computed(() => props.layers.find(layer => layer.id === 'roofGroups'));
const visibleLayers = computed(() => props.layers.filter(layer => layer.id !== 'roofGroups'));
const expanded = reactive(new Set<string>());

function hasSettings(layer: Layer) {
  return layer.rules.length > 0 || Object.keys(layer.params).length > 0 || (layer.id === 'roof' && !!roofGrouping.value);
}
function optionalRules(layer: Layer) {
  return layer.rules.filter(rule => !rule.required);
}
function toggle(id: string) {
  if (expanded.has(id)) expanded.delete(id);
  else expanded.add(id);
}
</script>

<template>
  <ul class="-mx-5 -my-5 divide-y divide-line">
    <li v-for="layer in visibleLayers" :key="layer.id">
      <div class="flex h-12 items-center gap-2 px-5">
        <button v-if="hasSettings(layer)" type="button"
          class="-ml-2 flex min-w-0 flex-1 items-center gap-1.5 rounded-md py-1 pr-2 pl-2 text-left text-sm font-medium hover:bg-ink/4"
          :aria-expanded="expanded.has(layer.id)" :aria-controls="`layer-${layer.id}`" @click="toggle(layer.id)">
          <AppIcon name="chevron-right-lg" class="size-4 text-muted transition-transform"
            :class="{ 'rotate-90': expanded.has(layer.id) }" />
          <span class="truncate" :class="{ 'text-muted': !layer.enabled }">{{ t(layer.title) }}</span>
        </button>
        <span v-else class="flex-1 truncate pl-5.5 text-sm font-medium">{{ t(layer.title) }}</span>
        <span v-if="layer.required" class="rounded-md bg-ink/5 px-2 py-0.5 text-xs text-muted">{{ t('всегда') }}</span>
        <UiSwitch v-else v-model="layer.enabled" :label="t(layer.title)" @change="$emit('change')" />
      </div>

      <div v-if="hasSettings(layer) && expanded.has(layer.id)" :id="`layer-${layer.id}`"
        class="px-5 pb-5" :class="{ 'opacity-50': !layer.enabled }">
        <div class="ml-2 space-y-4 border-l border-line pl-4">
          <RuleParameters :params="layer.params" @change="$emit('change')" />
          <!-- A required rule is not a choice: its parameters read as the layer's own. -->
          <RuleParameters v-for="rule in layer.rules.filter(rule => rule.required)" :key="rule.id"
            :params="rule.params" @change="$emit('change')" />

          <div v-if="layer.id === 'roof' && roofGrouping">
            <UiCheckbox v-model="roofGrouping.enabled" :label="t('Группировка')" @change="$emit('change')" />
            <div v-if="roofGrouping.enabled" class="mt-2 ml-2 space-y-3 border-l border-line pl-4">
              <div v-for="rule in roofGrouping.rules" :key="rule.id" class="space-y-3">
                <UiCheckbox v-model="rule.enabled" :label="t(rule.title)" @change="$emit('change')" />
                <RuleParameters :params="rule.params" @change="$emit('change')" />
              </div>
            </div>
          </div>

          <div v-if="optionalRules(layer).length" class="space-y-3">
            <p class="text-xs font-medium tracking-wide text-muted uppercase">{{ t('Правила') }}</p>
            <div v-for="rule in optionalRules(layer)" :key="rule.id">
              <UiCheckbox v-model="rule.enabled" :label="t(rule.title)" @change="$emit('change')" />
              <div v-if="Object.keys(rule.params).length" class="mt-2 ml-2 space-y-4 border-l border-line py-1 pl-4"
                :class="{ 'opacity-50': !rule.enabled }">
                <RuleParameters :params="rule.params" @change="$emit('change')" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </li>
  </ul>
</template>
