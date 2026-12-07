<script setup lang="ts">
import { computed } from 'vue';
import { getIcon, toSvg } from '@scarlab-icons/js';

const props = defineProps({
  name: { type: String, required: true },
  styleName: { type: String, default: 'base' },
});
const svg = computed(() => {
  const icon = getIcon(props.name, props.styleName) ?? getIcon(props.name);
  return icon ? toSvg(icon, { class: 'size-full' }) : '';
});
</script>

<template>
  <span class="inline-flex shrink-0" aria-hidden="true" v-html="svg"></span>
</template>
