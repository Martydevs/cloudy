<script setup lang="ts">
// Texto con un brillo que lo recorre (port de `TextShimmer` de prompt-kit), para estados como «Pensando». El degradado
// sale de `base-content` (legible en los dos temas); con movimiento reducido queda quieto y en alto contraste forzado se
// pinta como texto normal.
const props = withDefaults(defineProps<{
  as?: string
  /** Segundos de una pasada. */
  duration?: number
  /** Ancho del brillo, de 5 a 45 (% del degradado). */
  spread?: number
}>(), { as: 'span', duration: 4, spread: 20 })

const style = computed(() => {
  const spread = Math.min(Math.max(props.spread, 5), 45)
  const muted = 'color-mix(in oklab, var(--color-base-content) 60%, transparent)'
  return {
    backgroundImage: `linear-gradient(to right, ${muted} ${50 - spread}%, var(--color-base-content) 50%, ${muted} ${50 + spread}%)`,
    animationDuration: `${props.duration}s`,
  }
})
</script>

<template>
  <component
    :is="as"
    class="bg-size-[200%_auto] bg-clip-text font-medium text-transparent animate-chat-shimmer motion-reduce:animate-none forced-colors:bg-none forced-colors:text-[CanvasText]"
    :style="style"
  >
    <slot />
  </component>
</template>
