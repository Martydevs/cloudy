<script setup lang="ts">
// Sugerencia de mensaje (port de `PromptSuggestion` de prompt-kit). Sin `highlight` es una píldora (sugerencias iniciales);
// con `highlight` es una fila de lista que resalta la parte de `text` que coincide con lo escrito (autocompletar).
const props = defineProps<{
  text?: string
  /** Lo que la persona escribió: activa el modo lista y se resalta dentro de `text`. */
  highlight?: string
}>()

const highlightMode = computed(() => !!props.highlight?.trim())
const parts = computed(() => highlightMode.value && props.text ? highlightParts(props.text, props.highlight!) : null)
// Plantilla: `whitespace-normal` + `h-auto`: una sugerencia larga se parte en líneas en vez de ensanchar la página a 360 px.
</script>

<template>
  <button v-if="!highlightMode" type="button" class="btn btn-outline h-auto min-h-11 max-w-full whitespace-normal rounded-full py-2 font-normal">
    <slot>{{ text }}</slot>
  </button>
  <button v-else type="button" class="btn btn-ghost h-auto min-h-11 w-full justify-start gap-0 rounded-box py-2 text-left font-normal">
    <span v-if="parts" class="whitespace-pre-wrap">
      <span class="text-base-content/70">{{ parts.before }}</span>
      <mark class="bg-transparent font-medium text-primary">{{ parts.match }}</mark>
      <span class="text-base-content/70">{{ parts.after }}</span>
    </span>
    <span v-else class="whitespace-pre-wrap text-base-content/70"><slot>{{ text }}</slot></span>
  </button>
</template>
