<script setup lang="ts">
// Código resaltado con shiki (`app/utils/code-highlight.ts`, cargado bajo demanda). En el servidor, mientras carga o si el
// lenguaje no existe, se ve el código sin colores. Los colores siguen al tema (`data-theme`) sin volver a resaltar.
const props = withDefaults(defineProps<{
  code: string
  language?: string
}>(), { language: 'plaintext' })

const html = ref<string | null>(null)
let request = 0

onMounted(() => {
  watch(() => [props.code, props.language] as const, async ([code, language]) => {
    const current = ++request
    const result = code ? await highlightCode(code, language) : null
    if (current === request) html.value = result
  }, { immediate: true })
})
// Plantilla: `tabindex`: el código largo hace scroll horizontal y tiene que poder recorrerse con el teclado. El `v-html` es
// el HTML de shiki, que escapa el código.
</script>

<template>
  <div
    v-if="html"
    class="chat-code w-full overflow-x-auto text-[13px] outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-primary"
    tabindex="0"
    :aria-label="`Código ${language}`"
    v-html="html"
  />
  <div
    v-else
    class="chat-code w-full overflow-x-auto text-[13px] outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-primary"
    tabindex="0"
    :aria-label="`Código ${language}`"
  >
    <pre><code>{{ code }}</code></pre>
  </div>
</template>

<style scoped>
.chat-code :deep(pre) {
  margin: 0;
  padding: 1rem;
  background: transparent !important;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  line-height: 1.6;
}
.chat-code :deep(:is(.shiki, .shiki span)) { color: var(--shiki-dark); }
:root[data-theme="cloudy-light"] .chat-code :deep(:is(.shiki, .shiki span)) { color: var(--shiki-light); }
</style>
