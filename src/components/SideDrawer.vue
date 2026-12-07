<script setup lang="ts">
import AppIcon from './AppIcon.vue';
import { t } from '../i18n.ts';

defineProps({
  title: { type: String, required: true },
  side: { type: String, default: 'left' },
  open: Boolean,
});
defineEmits(['close']);
</script>

<template>
  <aside class="drawer" :class="{ open }" :data-side="side" :aria-label="title" :inert="!open">
    <header class="drawer-head">
      <h2>{{ title }}</h2>
      <button class="btn btn-icon text-muted hover:text-ink" :aria-label="t('Закрыть')" @click="$emit('close')">
        <AppIcon name="x-lg" class="size-5" />
      </button>
    </header>
    <div class="drawer-body"><slot /></div>
  </aside>
</template>
