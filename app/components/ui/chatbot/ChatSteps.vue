<script setup lang="ts">
// Secuencia de pasos plegable (port de `Steps` de prompt-kit): trazas de herramientas, búsquedas, registros. Abierta por
// defecto. Dentro: `ChatStepsTrigger` y `ChatStepsContent` (con `ChatStepsItem` y, opcional, su propio `ChatStepsBar`).
const open = defineModel<boolean>('open', { default: true })
provideChatCollapsible(open)
</script>

<template>
  <div>
    <slot />
  </div>
</template>
