<script setup lang="ts">
// Texto del razonamiento: la ranura, o `content` (como Markdown con `markdown`).
withDefaults(defineProps<{ content?: string, markdown?: boolean }>(), { content: '', markdown: false })
</script>

<template>
  <ChatCollapsibleContent>
    <div class="mt-1 border-l-2 border-base-300 pl-3 text-sm text-base-content/70">
      <ChatMarkdown v-if="markdown" :content="content" />
      <div v-else class="whitespace-pre-wrap">
        <slot>{{ content }}</slot>
      </div>
    </div>
  </ChatCollapsibleContent>
</template>
