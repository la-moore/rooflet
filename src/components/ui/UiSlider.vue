<script setup lang="ts">
import { computed, useId } from 'vue';

const props = withDefaults(defineProps<{
  label: string;
  min: number;
  max: number;
  step?: number | string;
  display?: string;
}>(), { step: 1, display: undefined });
const model = defineModel<number>({ required: true });
const emit = defineEmits<{ input: [] }>();
const id = useId();
const fill = computed(() => `${((model.value - props.min) / (props.max - props.min || 1)) * 100}%`);
</script>

<template>
  <div>
    <label class="label" :for="id">
      {{ label }}
      <output :for="id">{{ display ?? model }}</output>
    </label>
    <input :id="id" v-model.number="model" class="slider mt-2" type="range"
      :min="min" :max="max" :step="step" :style="{ '--fill': fill }" @input="emit('input')">
  </div>
</template>
