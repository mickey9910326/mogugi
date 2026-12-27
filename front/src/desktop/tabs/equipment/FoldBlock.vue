<script setup lang="ts">
// A titled block of the tab. The parent keeps which are open; folding only hides, so what is open inside stays.
defineProps<{ title: string }>();
const open = defineModel<boolean>('open', { default: true });
</script>

<template>
  <section class="fold-block" :class="{ closed: !open }">
    <div class="head">
      <h3 data-block-title>
        <button type="button" :aria-expanded="open" @click="open = !open">
          <i class="mdi" :class="open ? 'mdi-chevron-down' : 'mdi-chevron-right'" />{{ title }}
        </button>
      </h3>
      <slot v-if="open" name="actions" />
    </div>
    <div v-show="open" data-block-body><slot /></div>
  </section>
</template>

<style scoped>
.head { display: flex; align-items: center; gap: var(--space-3); margin-bottom: var(--space-3); }
.closed > .head { margin-bottom: 0; }
/* Beside a taller block a folded one stays as low as its title. */
.closed { align-self: start; }
h3 { flex: 1; min-width: 0; margin: 0; font-size: var(--fs-md); }
button {
    display: flex; align-items: center; gap: var(--space-2); width: 100%; padding: 0; border: 0;
    background: transparent; color: var(--c-text); font: inherit; text-align: left; cursor: pointer;
}
button:focus-visible { outline: 1px solid var(--c-accent); outline-offset: 2px; }
</style>
