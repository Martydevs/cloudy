<script setup lang="ts">
// Reproductor incrustado oficial de YouTube (feature 005, research D5 revisado). Reproduce desde YouTube sin preparar
// ninguna copia ni despertar el servicio de descargas, así que arranca al instante aun con red lenta. El `<iframe>`
// (dominio sin cookies) pesa bastante: hasta pulsar Play solo se carga la miniatura, y se avisa al navegador para
// que abra la conexión (`preconnect`) cuando el cursor o el foco se acercan al botón. Los controles, la pantalla
// completa y el teclado son los de YouTube. No depende del servicio de descargas ni de los datos del video: basta el
// ID (sin miniatura propia usa la de YouTube), así que la ficha lo muestra al instante.
// En la ficha, el iframe es el de toda la app (`useYoutubePlayback`): Reproducir lo crea y este componente solo deja su
// hueco, sobre el que se coloca; al salir de la ficha sigue sonando y la bandeja muestra sus controles, y al volver se ve
// otra vez aquí sin empezar de nuevo. La ventana externa (`autoplay`) es otra pestaña: lleva su propio iframe.
import { YOUTUBE_EMBED_ORIGIN, youtubeEmbedUrl } from '~/utils/youtube-embed'

const props = withDefaults(defineProps<{
  videoId: string
  poster?: string | null
  title?: string
  /** Ocupa todo el alto disponible (ventana externa) en lugar de 16:9. */
  fill?: boolean
  /** Arranca sin pulsar Play (ventana externa, que se abre con un clic) y con su propio iframe. */
  autoplay?: boolean
}>(), { poster: null, title: '', fill: false, autoplay: false })

const playback = useYoutubePlayback()
const posterSrc = computed(() => props.poster ?? `https://i.ytimg.com/vi/${encodeURIComponent(props.videoId)}/hqdefault.jpg`)
/** El iframe propio de la ventana externa. */
const inline = computed(() => props.autoplay)
const shared = computed(() => !inline.value && playback.isCurrent(props.videoId))
const warm = ref(false)

useHead({
  link: computed(() => (warm.value || inline.value || shared.value
    ? [{ rel: 'preconnect', href: YOUTUBE_EMBED_ORIGIN }, { rel: 'preconnect', href: 'https://i.ytimg.com' }]
    : [])),
})

const embedUrl = computed(() => youtubeEmbedUrl(props.videoId, { api: false }))
const label = computed(() => (props.title ? `Reproductor: ${props.title}` : 'Reproductor'))

// El hueco del iframe de toda la app: mientras está montado, el reproductor se coloca encima.
const hole = useTemplateRef<HTMLElement>('hole')
watch([hole, () => props.videoId], ([el, id], previous) => {
  const [, oldId] = previous ?? []
  if (oldId && oldId !== id) playback.attach(oldId, null)
  playback.attach(id, el ?? null)
}, { immediate: true, flush: 'post' })
onBeforeUnmount(() => playback.attach(props.videoId, null))

watch(() => props.title, (title) => {
  if (title) playback.setTitle(props.videoId, title)
}, { immediate: true })

function start() {
  playback.start({ videoId: props.videoId, title: props.title })
}
</script>

<template>
  <div
    class="relative w-full overflow-hidden rounded-box bg-neutral text-neutral-content"
    :class="fill ? 'min-h-64 flex-1 self-stretch' : 'aspect-video'"
    role="region"
    :aria-label="label"
  >
    <iframe
      v-if="inline"
      :src="embedUrl"
      :title="messages.media.youtube.frameTitle(title)"
      class="absolute inset-0 size-full border-0"
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
      allowfullscreen
      referrerpolicy="strict-origin-when-cross-origin"
    />
    <!-- Hueco del reproductor de toda la app: el iframe va en una capa encima (fuera de este árbol). -->
    <div v-else-if="shared" ref="hole" data-youtube-slot class="absolute inset-0 rounded-box" />
    <button
      v-else
      type="button"
      class="group absolute inset-0 size-full outline-offset-[-4px] focus-visible:outline-2 focus-visible:outline-primary"
      :aria-label="title ? `Reproducir: ${title}` : 'Reproducir'"
      @click="start"
      @pointerenter="warm = true"
      @focus="warm = true"
    >
      <!-- Miniatura con dimensiones declaradas (sin saltos de diseño). -->
      <img
        :src="posterSrc"
        alt=""
        width="480"
        height="360"
        class="absolute inset-0 size-full object-cover"
      >
      <span class="btn btn-primary btn-circle btn-xl pointer-events-none absolute left-1/2 top-1/2 -translate-1/2 transition-transform group-hover:scale-110 motion-reduce:transition-none">
        <Icon name="lucide:play" class="size-8" aria-hidden="true" />
      </span>
    </button>
  </div>
</template>
