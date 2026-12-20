<script setup lang="ts">
// Markdown de una respuesta del asistente (port de `Markdown` de prompt-kit, con `marked` + DOMPurify en vez de
// `react-markdown`; ver `app/utils/markdown.ts`). GFM y saltos de línea; los bloques de código salen con `ChatCodeBlock`
// (resaltado y botón de copiar). El texto llega saneado a `v-html`; en el servidor y hasta que cargan las librerías se
// pinta como texto plano. Al transmitir, solo se reprocesa el bloque que cambió.
import type { MarkdownBlock } from '~/utils/markdown'

const props = defineProps<{ content: string }>()

const blocks = shallowRef<MarkdownBlock[] | null>(null)
let request = 0

onMounted(() => {
  watch(() => props.content, async (source) => {
    const current = ++request
    try {
      const result = await renderMarkdown(source)
      if (current === request) blocks.value = result
    }
    catch {
      if (current === request) blocks.value = null
    }
  }, { immediate: true })
})
</script>

<template>
  <div class="chat-markdown flex flex-col gap-3">
    <template v-if="blocks">
      <template v-for="(block, index) in blocks" :key="index">
        <ChatCodeBlock v-if="block.kind === 'code'">
          <ChatCodeBlockGroup class="border-b border-base-300 py-1 pl-4 pr-1">
            <span class="font-mono text-xs text-base-content/70">{{ block.language }}</span>
            <ChatCodeBlockCopy :code="block.code" />
          </ChatCodeBlockGroup>
          <ChatCodeBlockCode :code="block.code" :language="block.language" />
        </ChatCodeBlock>
        <!-- eslint-disable-next-line vue/no-v-html -- saneado con DOMPurify en app/utils/markdown.ts -->
        <div v-else class="contents" v-html="block.html" />
      </template>
    </template>
    <p v-else class="whitespace-pre-wrap">{{ content }}</p>
  </div>
</template>

<style scoped>
.chat-markdown :deep(:is(h1, h2, h3, h4, h5, h6)) {
  font-weight: 600;
  line-height: 1.3;
}
.chat-markdown :deep(h1) { font-size: 1.25rem; }
.chat-markdown :deep(h2) { font-size: 1.125rem; }
.chat-markdown :deep(:is(h3, h4, h5, h6)) { font-size: 1rem; }
.chat-markdown :deep(:is(ul, ol)) { padding-left: 1.25rem; }
.chat-markdown :deep(ul) { list-style: disc; }
.chat-markdown :deep(ol) { list-style: decimal; }
.chat-markdown :deep(li + li),
.chat-markdown :deep(li > :is(ul, ol)) { margin-top: 0.25rem; }
.chat-markdown :deep(li:has(> input[type="checkbox"])) { list-style: none; margin-left: -1.25rem; }
.chat-markdown :deep(a) {
  color: var(--color-primary);
  text-decoration: underline;
  text-underline-offset: 2px;
}
.chat-markdown :deep(:not(pre) > code) {
  border-radius: 0.375rem;
  background: var(--color-base-300);
  padding: 0.1em 0.35em;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.875em;
}
.chat-markdown :deep(blockquote) {
  border-left: 2px solid var(--color-base-300);
  padding-left: 0.75rem;
  color: color-mix(in oklab, var(--color-base-content) 80%, transparent);
}
.chat-markdown :deep(hr) { border-color: var(--color-base-300); }
/* Una tabla ancha hace scroll ella misma: la página nunca (360 px). */
.chat-markdown :deep(table) {
  display: block;
  max-width: 100%;
  overflow-x: auto;
  border-collapse: collapse;
  font-size: 0.875rem;
}
.chat-markdown :deep(:is(th, td)) {
  border: 1px solid var(--color-base-300);
  padding: 0.25rem 0.5rem;
  text-align: left;
}
.chat-markdown :deep(th) { background: var(--color-base-200); font-weight: 600; }
</style>
