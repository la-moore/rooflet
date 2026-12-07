<script setup lang="ts">
import { useId } from 'vue';

defineProps<{ label?: string; options: Record<string, string> }>();
const model = defineModel<string>({ required: true });
const emit = defineEmits<{ change: [] }>();
const id = useId();
</script>

<template>
  <div>
    <label v-if="label" class="label mb-1.5" :for="id">{{ label }}</label>
    <div class="grid grid-cols-1">
      <select :id="id" v-model="model" class="field col-start-1 row-start-1 appearance-none pr-8" @change="emit('change')">
        <option v-for="(title, value) in options" :key="value" :value="value">{{ title }}</option>
      </select>
      <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"
        class="pointer-events-none col-start-1 row-start-1 mr-2.5 size-4 self-center justify-self-end text-muted">
        <path fill-rule="evenodd" clip-rule="evenodd" d="M4.22 6.22a.75.75 0 0 1 1.06 0L8 8.94l2.72-2.72a.75.75 0 1 1 1.06 1.06l-3.25 3.25a.75.75 0 0 1-1.06 0L4.22 7.28a.75.75 0 0 1 0-1.06Z" />
      </svg>
    </div>
  </div>
</template>
