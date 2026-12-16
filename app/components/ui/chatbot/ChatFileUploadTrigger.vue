<script setup lang="ts">
// Botón que abre el selector de `ChatFileUpload`. El aspecto y el nombre accesible los pone quien lo usa (`class`, `aria-label`).
const { open, disabled } = injectChat(CHAT_FILE_UPLOAD, 'ChatFileUploadTrigger', 'ChatFileUpload')
</script>

<template>
  <button type="button" :disabled="disabled" @click.stop="open">
    <slot />
  </button>
</template>
