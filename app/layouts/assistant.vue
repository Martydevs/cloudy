<script setup lang="ts">
// Layout del asistente (`/asistente/**`): el armazón del panel (barra, avisos, bandejas, reproducción continua) a todo el
// alto y ancho de la columna (`chat`), con el menú lateral y la hoja móvil del asistente en lugar de las secciones.
// El menú de la hoja va en su propio chunk: bajo `lg` se pide con la página ya lista, para que la primera apertura no
// muestre la hoja vacía (lo mismo que hace `AppShell` con el menú del panel).
import { breakpointsTailwind } from '@vueuse/core'

const isDesktop = useBreakpoints(breakpointsTailwind).greaterOrEqual('lg')
onNuxtReady(() => {
  if (!isDesktop.value) import('~/components/assistant/AssistantMenu.vue')
})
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
