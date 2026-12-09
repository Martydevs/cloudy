<script setup lang="ts">
// Video de la vista previa de un archivo. Usa el reproductor de toda la app (`useLongPlayer`), así el video sigue sonando
// al salir de la página y la bandeja muestra sus controles. Hasta reproducirlo se ve su miniatura (o un recuadro con su
// nombre) con «Reproducir»; al pulsarlo, el `<video>` (en una capa colgada de `<body>`, que nunca se mueve) se coloca sobre
// este hueco con los controles del navegador. Volver a la página lo muestra aquí otra vez, sin empezar de nuevo. Si el
// video falla tras el reintento automático, lo dice con texto y ofrece «Reintentar».
import type { FileItem } from '#shared/types/api'

const props = defineProps<{ file: FileItem }>()

const m = messages.soundboard.longPlayer
const player = useLongPlayer()
const track = computed(() => fileTrack(props.file))
const current = computed(() => player.isCurrent(props.file.id))
const status = computed(() => (current.value ? player.status.value : 'idle'))

// Mientras esta vista previa está en pantalla, la bandeja no repite el video.
onMounted(() => player.showFullPlayer(props.file.id))
onUnmounted(() => player.hideFullPlayer(props.file.id))

// Otro archivo en la misma instancia: el anterior deja de tener aquí su reproductor completo y su hueco.
const hole = useTemplateRef<HTMLElement>('hole')
watch(() => props.file.id, (id, previous) => {
  player.hideFullPlayer(previous)
  player.attach(previous, null)
  player.showFullPlayer(id)
})
watch([hole, () => props.file.id], ([el, id]) => player.attach(id, el ?? null), { flush: 'post' })
onBeforeUnmount(() => player.attach(props.file.id, null))

function start() {
  player.open(track.value, { autoplay: true })
}
</script>

<template>
  <div class="flex w-full flex-col gap-3">
    <p class="sr-only" role="status" aria-live="polite">{{ current ? player.announcement.value : '' }}</p>
    <div class="relative aspect-video max-h-[70dvh] w-full overflow-hidden bg-neutral text-neutral-content" :data-status="status">
      <!-- Hueco del video: el reproductor va en una capa encima (fuera de este árbol). -->
      <div v-if="current" ref="hole" data-video-slot class="absolute inset-0 rounded-box" />
      <button
        v-else
        type="button"
        class="group absolute inset-0 flex size-full flex-col items-center justify-center gap-3 outline-offset-[-4px] focus-visible:outline-2 focus-visible:outline-primary"
        :aria-label="m.play(file.name)"
        @click="start"
      >
        <img
          v-if="file.hasThumbnail"
          :src="`/api/files/${file.id}/thumbnail`"
          alt=""
          class="absolute inset-0 size-full object-contain"
          decoding="async"
        >
        <span class="btn btn-primary btn-circle btn-xl pointer-events-none relative transition-transform group-hover:scale-110 motion-reduce:transition-none">
          <Icon name="lucide:play" class="size-8" aria-hidden="true" />
        </span>
        <span v-if="!file.hasThumbnail" class="relative max-w-full truncate px-4 text-sm">{{ file.name }}</span>
      </button>
    </div>
    <div v-if="status === 'error'" role="alert" class="alert alert-error alert-soft mx-3 mb-3">
      <Icon name="lucide:circle-alert" class="size-5" aria-hidden="true" />
      <span class="flex-1">{{ m.failedVideo }}</span>
      <button type="button" class="btn" @click="player.retry()">{{ m.retryLabel }}</button>
    </div>
  </div>
</template>
