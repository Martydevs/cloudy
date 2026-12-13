<script setup lang="ts">
// Bandeja de reproducción: lo que sigue sonando (o quedó en pausa) mientras la persona usa otras páginas, una fila por
// cada cosa (`useMediaTray`): el video de YouTube, la pista larga (sonido largo, audio o video del drive) y cada efecto corto
// activo. Solo controles: el video no se encoge aquí, sigue en su capa fuera de la pantalla. Va diferida en `AppShell`
// (`LazyMediaTray`) solo con alguna fila. Es la bandeja de más arriba de la pila inferior: sobre la barra flotante (bajo
// `lg`) y sobre las de YouTube y Canciones, y publica su alto más su separación en `--audio-tray-h` para que las barras de
// selección y el relleno de `<main>` la esquiven. Con más de una fila tiene un encabezado con el total y se puede plegar;
// la lista tiene un alto máximo y se desplaza, así nunca tapa la página en una pantalla chica.
import { breakpointsTailwind } from '@vueuse/core'

const t = messages.media.tray
const { rows, announcements } = useMediaTray()
const titleId = useId()
const listId = useId()
const collapsed = ref(false)

const tray = useTemplateRef<HTMLElement>('tray')
const { height } = useElementSize(tray, undefined, { box: 'border-box' })
const isDesktop = useBreakpoints(breakpointsTailwind).greaterOrEqual('lg')
watchEffect(() => {
  if (import.meta.client) document.documentElement.style.setProperty('--audio-tray-h', `${Math.ceil(height.value) + (isDesktop.value ? 16 : 8)}px`)
})
onScopeDispose(() => {
  if (import.meta.client) document.documentElement.style.removeProperty('--audio-tray-h')
})

const many = computed(() => rows.value.length > 1)
// Con una sola fila no hay nada que plegar.
watch(many, (value) => {
  if (!value) collapsed.value = false
})
</script>

<template>
  <section
    v-if="rows.length > 0"
    ref="tray"
    class="fixed inset-x-3 bottom-[calc(var(--mobile-nav-h,0px)+var(--youtube-tray-h,0px)+var(--song-tray-h,0px)+0.5rem)] z-40 overflow-hidden rounded-box border border-base-300 bg-base-100 shadow-2xl sm:left-auto sm:w-96 lg:inset-x-auto lg:bottom-[calc(var(--youtube-tray-h,0px)+var(--song-tray-h,0px)+1rem)] lg:right-4"
    :aria-labelledby="titleId"
  >
    <h2 :id="titleId" class="sr-only">{{ t.region }}</h2>
    <p class="sr-only" role="status" aria-live="polite">
      <span v-for="(text, index) in announcements" :key="index">{{ text }}</span>
    </p>
    <div v-if="many" class="flex items-center gap-2 border-b border-base-300 py-1 pl-3 pr-1">
      <span class="flex-1 text-sm font-medium">{{ t.heading(rows.length) }}</span>
      <button
        type="button"
        class="btn btn-ghost btn-square"
        :aria-label="collapsed ? t.expand : t.collapse"
        :aria-expanded="!collapsed"
        :aria-controls="listId"
        @click="collapsed = !collapsed"
      >
        <Icon :name="collapsed ? 'lucide:chevron-up' : 'lucide:chevron-down'" class="size-5" aria-hidden="true" />
      </button>
    </div>
    <ul
      v-show="!collapsed"
      :id="listId"
      class="divide-y divide-base-300 overflow-y-auto"
      :class="many ? 'max-h-[30dvh] lg:max-h-[50dvh]' : ''"
      :aria-label="t.list"
    >
      <MediaTrayRow v-for="row in rows" :key="row.key" :row="row" />
    </ul>
  </section>
</template>
