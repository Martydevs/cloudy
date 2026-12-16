<script setup lang="ts">
// Barra de la selección de Peticiones (feature 007, forma de `SongSelectionBar`): fija abajo, al alcance del pulgar, con el
// la barra flotante del panel debajo (bajo `lg`) y apoyada encima de las bandejas de YouTube y Canciones. Dice cuántas imágenes saldrán; su botón
// Desde `lg` deja libre la esquina de las bandejas (`lg:right-[26rem]`, como las demás barras de selección): con una
// bandeja abierta (p. ej. el reproductor en segundo plano) sus botones quedarían debajo de ella. Su botón
// abre la revisión del texto de cada petición (`PrayerReviewDialog`), que es donde se generan. `busy` lo deshabilita.
const props = withDefaults(defineProps<{ count: number, images: number, limit?: boolean, busy?: boolean }>(), { limit: false, busy: false })
const emit = defineEmits<{ generate: [], clear: [] }>()
const m = messages.prayers
const reasonId = useId()

const bar = useTemplateRef<HTMLElement>('bar')
useSelectionBarInset(bar)
</script>

<template>
  <div
    ref="bar"
    class="@container fixed inset-x-3 bottom-[calc(var(--mobile-nav-h,0px)+var(--youtube-tray-h,0px)+var(--song-tray-h,0px)+var(--audio-tray-h,0px)+0.5rem)] z-30 rounded-box border border-base-300 bg-base-100 px-4 py-3 shadow-2xl lg:bottom-4 lg:left-[calc(var(--app-sidebar-w,16rem)+1rem)] lg:right-[26rem] lg:mx-auto lg:max-w-3xl"
    role="region"
    aria-label="Selección de peticiones"
  >
    <div class="flex flex-col gap-2 @2xl:flex-row @2xl:items-center">
      <div class="flex-1 @max-2xl:pr-24" role="status">
        <p class="font-medium">{{ m.willGenerate(props.count, props.images) }}</p>
        <p v-if="limit" class="text-sm text-base-content/70">{{ m.limit }}</p>
      </div>
      <div class="flex flex-col gap-2 @md:flex-row">
        <button
          type="button"
          class="btn btn-primary btn-block @md:w-auto"
          :disabled="count === 0 || busy"
          :aria-busy="busy"
          :aria-describedby="count === 0 ? reasonId : undefined"
          @click="emit('generate')"
        >
          <span v-if="busy" class="loading loading-spinner loading-sm motion-reduce:animate-none" aria-hidden="true" />
          <Icon v-else name="lucide:sparkles" class="size-5" aria-hidden="true" />
          {{ m.generate }}
        </button>
        <span v-if="count === 0" :id="reasonId" class="sr-only">{{ m.generateDisabled }}</span>
        <!-- Si la barra es angosta «Limpiar» sube a la fila del conteo para que ocupe menos pantalla. -->
        <button type="button" class="btn btn-ghost @max-2xl:absolute @max-2xl:right-2 @max-2xl:top-0 @md:w-auto" @click="emit('clear')">{{ m.clear }}</button>
      </div>
    </div>
  </div>
</template>
