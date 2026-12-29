<script setup lang="ts">
import { ARCANA, toggleArcana } from './arcanaChoices';

// Empty = 不限.
const model = defineModel<number[]>({ required: true });
const toggle = (id: number) => { model.value = toggleArcana(model.value, id); };
</script>

<template>
  <span class="ovs-chips" data-arcana>
    <button type="button" :class="{ on: model.length === 0 }" data-arcana-any @click="model = []">不限</button>
    <button
      v-for="a in ARCANA" :key="a.id" type="button" :class="{ on: model.includes(a.id) }" :data-arcana-id="a.id"
      @click="toggle(a.id)"
    >
      {{ a.name }}
    </button>
  </span>
</template>
