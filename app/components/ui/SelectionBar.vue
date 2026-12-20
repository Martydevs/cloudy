<script setup lang="ts">
// Barra fija de una selección múltiple (Archivos, Usuarios): abajo, al alcance del pulgar, con el conteo anunciado,
// las acciones de la selección (ranura) y «Limpiar». Misma colocación que `YoutubeSelectionBar`, `SongSelectionBar` y
// `PrayerSelectionBar`. Bajo `lg` es la capa de más arriba de la pila inferior: sobre la barra flotante del panel
// (`--mobile-nav-h`, que ya respeta el área segura) y sobre las tres bandejas que flotan en cualquier página (descargas de
// YouTube, `--youtube-tray-h`; presentaciones de Canciones, `--song-tray-h`, sobre la primera; y el reproductor de sonidos
// en segundo plano, `--audio-tray-h`, sobre las dos). Desde `lg` es
// una tarjeta entre el menú lateral (`--app-sidebar-w`) y la esquina de las bandejas. No lleva alto máximo ni scroll
// propio: sus menús se abren hacia arriba, fuera de la barra, y un `overflow` los recortaría. El contenido se acomoda al ancho
// de la barra (container queries), no al de la pantalla. El relleno bajo el contenido lo pone `AppShell` con
// `--selection-bar-h` (`useSelectionBarInset`); las páginas no añaden `pb-*`.
defineProps<{ count: number }>()
const emit = defineEmits<{ clear: [] }>()

const bar = useTemplateRef<HTMLElement>('bar')
useSelectionBarInset(bar)
</script>

<template>
  <div
    ref="bar"
    class="@container fixed inset-x-3 bottom-[calc(var(--mobile-nav-h,0px)+var(--youtube-tray-h,0px)+var(--song-tray-h,0px)+var(--audio-tray-h,0px)+0.5rem)] z-30 rounded-box border border-base-300 bg-base-100 px-4 py-3 shadow-2xl lg:bottom-4 lg:left-[calc(var(--app-sidebar-w,16rem)+1rem)] lg:right-[26rem] lg:mx-auto lg:max-w-3xl"
    role="region"
    aria-label="Selección"
  >
    <div class="flex flex-col gap-2 @2xl:flex-row @2xl:items-center">
      <p class="flex-1 font-medium @max-2xl:pr-24" role="status">{{ pluralize(count, 'seleccionado', 'seleccionados') }}</p>
      <div class="flex flex-col gap-2 @md:flex-row @md:flex-wrap @max-md:[&_.dropdown]:w-full @max-md:[&_.dropdown>.btn]:w-full">
        <slot />
        <!-- Si la barra es angosta «Limpiar» sube a la fila del conteo para que ocupe menos pantalla. -->
        <button type="button" class="btn btn-ghost @max-2xl:absolute @max-2xl:right-2 @max-2xl:top-0 @md:w-auto" @click="emit('clear')">Limpiar</button>
      </div>
    </div>
  </div>
</template>
