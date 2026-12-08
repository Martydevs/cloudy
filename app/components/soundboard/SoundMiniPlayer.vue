<script setup lang="ts">
// Bandeja del reproductor en segundo plano: el sonido largo que suena (o quedó en pausa) mientras la persona usa otras
// páginas. Nombre (enlace a su página), avance, tiempo, reproducir / pausar, «Abrir» y «Cerrar» (lo detiene y la quita).
// Va diferida en `AppShell` (`LazySoundMiniPlayer`) solo con una pista cargada y fuera de la página de esa pista. Es la
// bandeja de más arriba de la pila inferior: sobre la barra flotante (bajo `lg`) y sobre las de YouTube y Canciones, y
// publica su alto más su separación en `--audio-tray-h` para que las barras de selección y el relleno de `<main>` la
// esquiven.
import { breakpointsTailwind } from '@vueuse/core'
import { formatSoundProgress } from '#shared/validation/soundboard'

const player = useLongPlayer()
const m = messages.soundboard
const titleId = useId()

const tray = useTemplateRef<HTMLElement>('tray')
const { height } = useElementSize(tray, undefined, { box: 'border-box' })
const isDesktop = useBreakpoints(breakpointsTailwind).greaterOrEqual('lg')
watchEffect(() => {
  if (import.meta.client) document.documentElement.style.setProperty('--audio-tray-h', `${Math.ceil(height.value) + (isDesktop.value ? 16 : 8)}px`)
})
onScopeDispose(() => {
  if (import.meta.client) document.documentElement.style.removeProperty('--audio-tray-h')
})

const track = computed(() => player.track.value)
const status = computed(() => player.status.value)
const progress = computed(() => (player.durationMs.value > 0 ? Math.min(100, Math.round(player.positionMs.value / player.durationMs.value * 100)) : 0))
const time = computed(() => {
  const { elapsed, total } = formatSoundProgress(player.positionMs.value, player.durationMs.value)
  return `${elapsed} / ${total}`
})
const path = computed(() => (track.value ? `/soundboard/${track.value.id}` : '/soundboard'))

const main = computed(() => {
  const name = track.value?.name ?? ''
  switch (status.value) {
    case 'playing':
    case 'loading': return { icon: 'lucide:pause', label: m.longPlayer.pause(name) }
    case 'error': return { icon: 'lucide:rotate-ccw', label: m.longPlayer.retry(name) }
    default: return { icon: 'lucide:play', label: m.longPlayer.play(name) }
  }
})

const stateLabel = computed(() => ({
  idle: '',
  loading: m.longPlayer.loadingLabel,
  playing: m.longPlayer.playingLabel,
  paused: m.longPlayer.pausedLabel,
  // El error va en su propia línea (abajo): junto al tiempo, en una sola línea truncada, no se alcanzaba a leer.
  error: '',
})[status.value])
</script>

<template>
  <section
    v-if="track"
    ref="tray"
    class="fixed inset-x-3 bottom-[calc(var(--mobile-nav-h,0px)+var(--youtube-tray-h,0px)+var(--song-tray-h,0px)+0.5rem)] z-40 rounded-box border border-base-300 bg-base-100 shadow-2xl sm:left-auto sm:w-96 lg:inset-x-auto lg:bottom-[calc(var(--youtube-tray-h,0px)+var(--song-tray-h,0px)+1rem)] lg:right-4"
    :aria-labelledby="titleId"
    :data-status="status"
  >
    <h2 :id="titleId" class="sr-only">{{ m.miniPlayer.region }}</h2>
    <p class="sr-only" role="status" aria-live="polite">{{ player.announcement.value }}</p>
    <div class="flex items-center gap-3 px-3 pb-2 pt-3">
      <button
        type="button"
        class="btn btn-circle shrink-0"
        :class="status === 'error' ? 'btn-error btn-soft' : 'btn-primary'"
        :aria-label="main.label"
        @click="player.toggle()"
      >
        <span v-if="status === 'loading'" class="loading loading-spinner motion-reduce:animate-none" aria-hidden="true" />
        <Icon v-else :name="main.icon" class="size-5" aria-hidden="true" />
      </button>
      <div class="flex min-w-0 flex-1 flex-col">
        <NuxtLink :to="path" class="truncate font-medium hover:underline focus-visible:underline" :title="track.name">{{ track.name }}</NuxtLink>
        <span class="truncate text-sm tabular-nums text-base-content/70">
          {{ time }}<template v-if="stateLabel"> · {{ stateLabel }}</template>
        </span>
      </div>
      <NuxtLink :to="path" class="btn btn-ghost shrink-0 px-3" :aria-label="m.miniPlayer.openLabel(track.name)">
        <Icon name="lucide:maximize-2" class="size-4" aria-hidden="true" />
        <span class="max-sm:sr-only">{{ m.miniPlayer.open }}</span>
      </NuxtLink>
      <button type="button" class="btn btn-ghost btn-square shrink-0" :aria-label="m.miniPlayer.closeLabel(track.name)" @click="player.close()">
        <Icon name="lucide:x" class="size-5" aria-hidden="true" />
      </button>
    </div>
    <!-- Error tras agotar los reintentos: el texto completo (sin truncar; a 360 px ocupa dos o tres líneas) y un
         «Reintentar» con etiqueta visible, porque el botón redondo solo lleva un icono. -->
    <div v-if="status === 'error'" data-error class="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 pb-3">
      <p class="min-w-0 flex-1 basis-48 text-sm text-error">{{ m.longPlayer.failed }}</p>
      <button type="button" class="btn btn-error btn-soft" @click="player.retry()">
        <Icon name="lucide:rotate-ccw" class="size-4" aria-hidden="true" />
        {{ m.longPlayer.retryLabel }}
      </button>
    </div>
    <progress class="progress progress-primary block h-1 w-full rounded-none rounded-b-box" :value="progress" max="100" :aria-label="m.miniPlayer.progress(track.name)" />
  </section>
</template>
