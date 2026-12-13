<script setup lang="ts">
// Reproductor de la página de un sonido (`/soundboard/<id>`): reproducir / pausar, retroceder y adelantar 15 s, la
// posición (un `range` que dice «0:12:30 de 1:45:00»), el tiempo y el volumen propio. Usa el reproductor de toda la app
// (`useLongPlayer`): si suena otro sonido, este empieza solo al tocar «Reproducir» (y lo reemplaza); mientras tanto los
// demás controles esperan. El error se dice con texto y ofrece «Reintentar».
import { SOUND_PLAYER_SKIP_S } from '#shared/constants/soundboard'
import { formatSoundProgress } from '#shared/validation/soundboard'
import type { LongTrack } from '~/composables/useLongPlayer'

const props = defineProps<{ sound: LongTrack }>()

const m = messages.soundboard.longPlayer
const player = useLongPlayer()
const uid = useId()

// Mientras este reproductor está en pantalla, la bandeja de su sonido sobra (`AppShell` la oculta).
onMounted(() => player.showFullPlayer(props.sound.id))
watch(() => props.sound.id, (id, previous) => {
  player.hideFullPlayer(previous)
  player.showFullPlayer(id)
})
onUnmounted(() => player.hideFullPlayer(props.sound.id))

const current = computed(() => player.isCurrent(props.sound.id))
const status = computed(() => (current.value ? player.status.value : 'idle'))
const durationMs = computed(() => (current.value ? player.durationMs.value : props.sound.durationMs))
const positionMs = computed(() => (current.value ? Math.min(player.positionMs.value, durationMs.value) : 0))
/** Mientras se arrastra, el control muestra su valor y no el del audio (que salta al soltar). */
const dragMs = ref<number | null>(null)
const shownMs = computed(() => dragMs.value ?? positionMs.value)
const times = computed(() => formatSoundProgress(shownMs.value, durationMs.value))
const elapsed = computed(() => times.value.elapsed)
const total = computed(() => times.value.total)
const other = computed(() => (!current.value && player.track.value ? player.track.value.name : null))

const main = computed(() => {
  switch (status.value) {
    case 'playing':
    case 'loading': return { icon: 'lucide:pause', label: m.pause(props.sound.name) }
    case 'error': return { icon: 'lucide:rotate-ccw', label: m.retry(props.sound.name) }
    default: return { icon: 'lucide:play', label: m.play(props.sound.name) }
  }
})

const stateLabel = computed(() => ({
  idle: '',
  loading: m.loadingLabel,
  playing: m.playingLabel,
  paused: m.pausedLabel,
  error: '',
})[status.value])

/** Tocar el botón grande: si el sonido no es el cargado, lo abre (reemplazando al que sonaba) y suena. */
function onMain() {
  if (current.value) player.toggle()
  else player.open(props.sound, { autoplay: true })
}

function onInput(event: Event) {
  dragMs.value = Number((event.target as HTMLInputElement).value)
}

function onChange(event: Event) {
  player.seek(Number((event.target as HTMLInputElement).value))
  dragMs.value = null
}

const volumePercent = computed({
  get: () => Math.round(player.volume.value * 100),
  set: (value: number) => {
    player.volume.value = value / 100
  },
})
const volumeIcon = computed(() => (volumePercent.value === 0 ? 'lucide:volume-x' : volumePercent.value < 50 ? 'lucide:volume-1' : 'lucide:volume-2'))
</script>

<template>
  <section class="card self-start border border-base-300 bg-base-100 p-4 sm:p-6" :aria-labelledby="`${uid}-title`" :data-status="status">
    <h2 :id="`${uid}-title`" class="sr-only">Reproductor</h2>
    <p class="sr-only" role="status" aria-live="polite">{{ current ? player.announcement.value : '' }}</p>

    <div class="flex flex-col gap-4">
      <div class="flex items-center justify-center gap-3">
        <button
          type="button"
          class="btn btn-ghost h-12 gap-1 px-3"
          :aria-label="m.back"
          :disabled="!current"
          @click="player.skip(-SOUND_PLAYER_SKIP_S)"
        >
          <Icon name="lucide:rotate-ccw" class="size-5" aria-hidden="true" />
          <span class="text-sm tabular-nums">{{ SOUND_PLAYER_SKIP_S }} s</span>
        </button>
        <button
          type="button"
          class="btn btn-circle size-16"
          :class="status === 'error' ? 'btn-error btn-soft' : 'btn-primary'"
          :aria-label="main.label"
          @click="onMain"
        >
          <span v-if="status === 'loading'" class="loading loading-spinner motion-reduce:animate-none" aria-hidden="true" />
          <Icon v-else :name="main.icon" class="size-8" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="btn btn-ghost h-12 gap-1 px-3"
          :aria-label="m.forward"
          :disabled="!current"
          @click="player.skip(SOUND_PLAYER_SKIP_S)"
        >
          <span class="text-sm tabular-nums">{{ SOUND_PLAYER_SKIP_S }} s</span>
          <Icon name="lucide:rotate-cw" class="size-5" aria-hidden="true" />
        </button>
      </div>

      <div class="flex flex-col gap-1">
        <input
          type="range"
          class="range range-primary w-full [--range-thumb-size:2.75rem]"
          min="0"
          :max="Math.max(1, durationMs)"
          step="1000"
          :value="shownMs"
          :disabled="!current"
          :aria-label="m.position"
          :aria-valuetext="m.positionText(elapsed, total)"
          @input="onInput"
          @change="onChange"
        >
        <div class="flex items-center justify-between text-sm tabular-nums text-base-content/80">
          <span>{{ elapsed }}</span>
          <span v-if="stateLabel" class="inline-flex items-center gap-1 font-medium text-base-content">
            <Icon
              :name="status === 'playing' ? 'lucide:volume-2' : status === 'paused' ? 'lucide:pause' : 'lucide:loader'"
              class="size-3.5"
              aria-hidden="true"
            />
            {{ stateLabel }}
          </span>
          <span>{{ total }}</span>
        </div>
      </div>

      <div v-if="status === 'error'" role="alert" class="alert alert-error alert-soft">
        <Icon name="lucide:circle-alert" class="size-5" aria-hidden="true" />
        <span class="flex-1">{{ m.failed }}</span>
        <button type="button" class="btn" @click="player.retry()">{{ m.retryLabel }}</button>
      </div>
      <p v-else-if="other" class="text-sm text-base-content/70">{{ m.other(other) }}</p>

      <!-- Los dos controles miden 44 px de alto para el dedo (`--range-thumb-size`), como el volumen global. -->
      <div class="flex items-center gap-3">
        <Icon :name="volumeIcon" class="size-5 shrink-0 text-base-content/70" aria-hidden="true" />
        <input
          v-model.number="volumePercent"
          type="range"
          min="0"
          max="100"
          step="5"
          class="range range-primary w-full [--range-thumb-size:2.75rem] sm:max-w-xs"
          :aria-label="m.volume"
          :aria-valuetext="`${volumePercent} %`"
        >
      </div>
    </div>
  </section>
</template>
