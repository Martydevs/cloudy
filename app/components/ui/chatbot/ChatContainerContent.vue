<script setup lang="ts">
// Contenido de `ChatContainer`: la columna de mensajes cuyo crecimiento sigue el contenedor.
const { setContent } = injectChat(CHAT_SCROLL, 'ChatContainerContent', 'ChatContainer')
const el = useTemplateRef<HTMLElement>('el')

onMounted(() => setContent(el.value))
onBeforeUnmount(() => setContent(null))
</script>

<template>
  <div ref="el" class="flex w-full flex-col">
    <slot />
  </div>
</template>
