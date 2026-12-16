<script setup lang="ts">
// Parte plegable de los desplegables del asistente (razonamiento, pasos, cadena de pensamiento, herramienta). Anima el alto
// con `grid-template-rows` (0fr ↔ 1fr), sin medir nada; cerrado queda `inert` (sin foco ni lectores de pantalla).
const { open, contentId } = injectChat(CHAT_COLLAPSIBLE, 'ChatCollapsibleContent', 'un desplegable del asistente')
</script>

<template>
  <div
    :id="contentId"
    class="grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none"
    :class="open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'"
    :data-state="open ? 'open' : 'closed'"
    :inert="!open"
  >
    <div class="min-h-0 overflow-hidden">
      <slot />
    </div>
  </div>
</template>
