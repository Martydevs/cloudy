<script setup lang="ts">
// Barra «Pensando…» del modelo (port de `ThinkingBar` de prompt-kit). Con `@click` el texto es un botón (p. ej. para abrir
// el razonamiento); con `@stop` aparece «Responder ahora» a la derecha.
withDefaults(defineProps<{
  text?: string
  stopLabel?: string
  // Se declaran como props para saber si quien la usa escuchó los eventos.
  onClick?: () => void
  onStop?: () => void
}>(), { text: 'Pensando', stopLabel: 'Responder ahora', onClick: undefined, onStop: undefined })
</script>

<template>
  <div class="flex w-full items-center justify-between gap-3">
    <button v-if="onClick" type="button" class="flex min-h-11 items-center gap-1 text-sm transition-opacity hover:opacity-80" @click="onClick">
      <ChatTextShimmer>{{ text }}</ChatTextShimmer>
      <Icon name="lucide:chevron-right" class="size-4 text-base-content/70" aria-hidden="true" />
    </button>
    <ChatTextShimmer v-else role="status" class="text-sm">{{ text }}</ChatTextShimmer>
    <button
      v-if="onStop"
      type="button"
      class="min-h-11 text-sm text-base-content/70 underline decoration-dotted underline-offset-4 transition-colors hover:text-base-content"
      @click="onStop"
    >
      {{ stopLabel }}
    </button>
  </div>
</template>
