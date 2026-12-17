<script setup lang="ts">
// Botón «ir al último mensaje» de `ChatContainer` (port de `ScrollButton` de prompt-kit). Solo aparece cuando la persona
// subió; mientras está oculto es `inert` (ni foco ni lectores de pantalla). Va en la ranura `overlay` del contenedor.
withDefaults(defineProps<{ label?: string }>(), { label: 'Ir al último mensaje' })

const { isAtBottom, scrollToBottom, focusLog } = injectChat(CHAT_SCROLL, 'ChatScrollButton', 'ChatContainer')

// Al llegar al final el botón se vuelve `inert` y el foco caería al `<body>`: pasa al registro de mensajes.
function jump(event: MouseEvent) {
  const hadFocus = event.currentTarget === document.activeElement
  scrollToBottom()
  if (hadFocus) focusLog()
}
</script>

<template>
  <button
    type="button"
    class="btn btn-circle min-h-11 min-w-11 border-base-300 bg-base-100 shadow-md transition-[translate,opacity] duration-150 ease-out motion-reduce:transition-none"
    :class="isAtBottom ? 'pointer-events-none translate-y-4 opacity-0' : 'translate-y-0 opacity-100'"
    :inert="isAtBottom"
    :aria-label="label"
    @click="jump"
  >
    <Icon name="lucide:chevron-down" class="size-5" aria-hidden="true" />
  </button>
</template>
