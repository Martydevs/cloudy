<script setup lang="ts">
// Cuerpo de un mensaje. Con `markdown` pinta `content` con `ChatMarkdown` (saneado); si no, la ranura o `content` como
// texto. El aspecto (burbuja, sin fondo…) se ajusta con `class`.
withDefaults(defineProps<{
  content?: string
  markdown?: boolean
}>(), { content: '', markdown: false })
</script>

<template>
  <ChatMarkdown v-if="markdown" :content="content" class="min-w-0 break-words rounded-box bg-base-200 px-4 py-2.5" />
  <div v-else class="min-w-0 whitespace-pre-wrap break-words rounded-box bg-base-200 px-4 py-2.5">
    <slot>{{ content }}</slot>
  </div>
</template>
