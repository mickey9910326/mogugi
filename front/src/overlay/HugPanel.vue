<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';

/** `pad`: how far the background reaches past the content on every side. */
defineProps<{ bg: string; pad: number }>();

// A wrapped flex row keeps the full frame width, so CSS alone cannot end the background at the icons.
const CONTENT = '.ov-tile, .ov-title, .ov-member-name, .ov-ins';
const el = ref<HTMLElement | null>(null);
const width = ref(0);

function measure() {
    const root = el.value;
    if (!root) return;
    const box = root.getBoundingClientRect();
    // The stage is scaled by a transform; the style needs unscaled pixels.
    const scale = root.offsetWidth ? box.width / root.offsetWidth : 1;
    let right = box.left;
    for (const c of root.querySelectorAll(CONTENT)) right = Math.max(right, c.getBoundingClientRect().right);
    width.value = Math.ceil((right - box.left) / (scale || 1) - 0.01);
}

let ro: ResizeObserver | undefined;
let mo: MutationObserver | undefined;
onMounted(() => {
    measure();
    if (!el.value) return;
    // Runs before the next paint, so the background never lags behind the icons.
    mo = new MutationObserver(measure);
    mo.observe(el.value, { childList: true, subtree: true, characterData: true });
    if (typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver(measure);
        ro.observe(el.value);
    }
});
onBeforeUnmount(() => { mo?.disconnect(); ro?.disconnect(); });
</script>

<template>
  <div ref="el" class="ov-hug">
    <div
      v-if="width > 0" class="ov-hug-bg" data-panel-bg
      :style="{ left: -pad + 'px', top: -pad + 'px', bottom: -pad + 'px', width: width + 2 * pad + 'px', background: bg }"
    />
    <slot />
  </div>
</template>
