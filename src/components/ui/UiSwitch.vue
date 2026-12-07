<script setup lang="ts">
defineProps<{ label: string; disabled?: boolean }>();
const model = defineModel<boolean>({ required: true });
const emit = defineEmits<{ change: [] }>();
</script>

<template>
  <span class="group relative inline-flex w-9 shrink-0 rounded-full bg-ink/15 p-0.5 outline-offset-2 outline-green transition-colors duration-200 ease-in-out has-checked:bg-green has-disabled:opacity-50 has-focus-visible:outline-2">
    <span class="size-4 rounded-full bg-white shadow-xs ring-1 ring-ink/5 transition-transform duration-200 ease-in-out group-has-checked:translate-x-4"></span>
    <input v-model="model" type="checkbox" role="switch" :aria-label="label" :disabled="disabled"
      class="absolute inset-0 size-full cursor-pointer appearance-none focus:outline-hidden disabled:cursor-default"
      @change="emit('change')">
  </span>
</template>
