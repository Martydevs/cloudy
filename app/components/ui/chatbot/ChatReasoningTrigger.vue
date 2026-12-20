<script setup lang="ts">
// Botón que abre o cierra `ChatReasoning`.
const { open, toggle, contentId } = injectChat(CHAT_COLLAPSIBLE, 'ChatReasoningTrigger', 'ChatReasoning')
</script>

<template>
  <button
    type="button"
    class="flex min-h-11 items-center gap-2 text-left text-base-content/70 transition-colors hover:text-base-content"
    :aria-expanded="open"
    :aria-controls="contentId"
    @click="toggle"
  >
    <span><slot /></span>
    <Icon
      name="lucide:chevron-down"
      class="size-4 transition-transform motion-reduce:transition-none"
      :class="{ 'rotate-180': open }"
      aria-hidden="true"
    />
  </button>
</template>
