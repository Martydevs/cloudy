<script setup lang="ts">
// Acción con tooltip (port de `PromptInputAction` y `MessageAction` de prompt-kit). El tooltip es solo visual (aparece
// con el puntero y con el foco): el botón de la ranura lleva su propio `aria-label`. El clic no sube, para que en
// `ChatPromptInput` no robe el foco al texto.
withDefaults(defineProps<{
  tooltip: string
  side?: 'top' | 'bottom' | 'left' | 'right'
}>(), { side: 'top' })

// Clases completas: Tailwind solo ve literales.
const SIDES = { top: 'tooltip-top', bottom: 'tooltip-bottom', left: 'tooltip-left', right: 'tooltip-right' } as const
</script>

<template>
  <div class="tooltip" :class="SIDES[side]" :data-tip="tooltip" @click.stop>
    <slot />
  </div>
</template>
