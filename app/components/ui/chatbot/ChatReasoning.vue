<script setup lang="ts">
// Razonamiento del modelo, plegable (port de `Reasoning` de prompt-kit). Con `streaming` se abre solo cuando empieza a
// transmitirse y se cierra solo cuando termina; `v-model:open` lo controla desde fuera. Dentro: `ChatReasoningTrigger` y
// `ChatReasoningContent`.
const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{ streaming?: boolean }>()

provideChatCollapsible(open)

watch(() => props.streaming, (now, before) => {
  if (now && !before) open.value = true
  else if (!now && before) open.value = false
}, { immediate: true })
</script>

<template>
  <div>
    <slot />
  </div>
</template>
