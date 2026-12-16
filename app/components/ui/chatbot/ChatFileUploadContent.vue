<script setup lang="ts">
// Capa a pantalla completa que aparece mientras se arrastran archivos sobre la ventana (la ranura es su contenido).
const { isDragging, disabled } = injectChat(CHAT_FILE_UPLOAD, 'ChatFileUploadContent', 'ChatFileUpload')
</script>

<template>
  <Teleport v-if="isDragging && !disabled" to="body">
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-base-100/80 backdrop-blur-sm animate-chat-fade-in motion-reduce:animate-none">
      <slot />
    </div>
  </Teleport>
</template>
