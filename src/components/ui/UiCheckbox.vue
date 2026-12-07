<script setup lang="ts">
defineProps<{ label: string; disabled?: boolean }>();
const model = defineModel<boolean>({ required: true });
const emit = defineEmits<{ change: [] }>();
</script>

<template>
  <label class="flex cursor-pointer items-center gap-2.5 py-1 text-sm has-disabled:cursor-default has-disabled:text-muted">
    <span class="group grid size-4 shrink-0 grid-cols-1">
      <input v-model="model" type="checkbox" :disabled="disabled" @change="emit('change')"
        class="col-start-1 row-start-1 appearance-none rounded border border-ink/25 bg-white checked:border-green checked:bg-green focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green disabled:border-ink/15 disabled:bg-ink/5 forced-colors:appearance-auto">
      <svg viewBox="0 0 14 14" fill="none" aria-hidden="true"
        class="pointer-events-none col-start-1 row-start-1 size-3.5 self-center justify-self-center stroke-white group-has-disabled:stroke-ink/30">
        <path d="M3 8L6 11L11 3.5" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="opacity-0 group-has-checked:opacity-100" />
      </svg>
    </span>
    <span class="min-w-0">{{ label }}</span>
  </label>
</template>
