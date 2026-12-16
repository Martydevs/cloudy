<script setup lang="ts">
// Barra de la selección múltiple del historial de Canciones (feature 006, FR-030; forma de `YoutubeSelectionBar`): fija abajo,
// al alcance del pulgar; bajo `lg` apoyada encima de la barra flotante del panel (`--mobile-nav-h`) y de las bandejas
// (`--youtube-tray-h` + `--song-tray-h`).
// Con 2 o 3 canciones ofrece también «Descargar en un .zip» (`zip`); `busy` es el lote del .zip en curso.
import { SONG_PRESENTATION_BATCH_MAX } from '#shared/constants/songs'

const props = withDefaults(defineProps<{ count: number, busy?: boolean }>(), { busy: false })
const emit = defineEmits<{ generate: [], clear: [], zip: [] }>()
const m = messages.songs.present

const files = computed(() => props.count)
const canZip = computed(() => props.count >= 2 && props.count <= SONG_PRESENTATION_BATCH_MAX)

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
      <p class="flex-1 font-medium @max-2xl:pr-24" role="status">
        {{ pluralize(count, 'seleccionada', 'seleccionadas') }}
        <span class="block text-sm font-normal text-base-content/70 @2xl:inline @2xl:pl-2">{{ messages.songs.present.filesCount(files) }}</span>
      </p>
      <div class="flex flex-col gap-2 @md:flex-row">
        <button type="button" class="btn btn-primary btn-block @md:w-auto" @click="emit('generate')">
          <Icon name="lucide:presentation" class="size-5" aria-hidden="true" />
          {{ m.selectionGenerate }}
        </button>
        <button v-if="canZip" type="button" class="btn btn-block @md:w-auto" :disabled="busy" @click="emit('zip')">
          <span v-if="busy" class="loading loading-spinner motion-reduce:animate-none" aria-hidden="true" />
          <Icon v-else name="lucide:file-archive" class="size-5" aria-hidden="true" />
          {{ m.zipSelection }}
        </button>
        <!-- Si la barra es angosta «Limpiar» sube a la fila del conteo para que ocupe menos pantalla. -->
        <button type="button" class="btn btn-ghost @max-2xl:absolute @max-2xl:right-2 @max-2xl:top-0 @md:w-auto" @click="emit('clear')">{{ m.selectionClear }}</button>
      </div>
    </div>
  </div>
</template>
