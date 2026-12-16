<script setup lang="ts">
// Layout del asistente (`/asistente/**`): el armazón del panel (barra, avisos, bandejas, reproducción continua) a todo el
// alto y ancho de la columna (`chat`), con el menú lateral y la hoja móvil del asistente en lugar de las secciones.
</script>

<template>
  <AppShell chat>
    <template #sidebar="{ collapsed, toggleCollapse }">
      <AssistantSidebar :collapsed="collapsed" @toggle-collapse="toggleCollapse()" />
    </template>
    <template #menu="{ navigate, ready }">
      <LazyAssistantMenu @navigate="navigate()" @ready="ready()" />
    </template>
    <slot />
  </AppShell>
</template>
