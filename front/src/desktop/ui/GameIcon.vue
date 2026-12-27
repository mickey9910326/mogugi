<script setup lang="ts">
import { ref, watch } from 'vue';

// An icon of the game data. The slot takes its place when there is none: by default nothing.
defineOptions({ inheritAttrs: false });
const props = defineProps<{ kind: 'item' | 'skill' | 'astro_effect' | 'astro_card' | 'astro_card_type' | 'trait_card'; id: number | null }>();
const failed = ref(false);
watch(() => [props.kind, props.id], () => { failed.value = false; });
</script>

<template>
  <img v-if="id !== null && !failed" v-bind="$attrs" :src="`/icons/${kind}/${id}.png`" alt="" @error="failed = true">
  <slot v-else />
</template>
