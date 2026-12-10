<script setup lang="ts">
// Tarjeta de un sonido del panel: ícono con el tono de su categoría, nombre, duración, estrella (favorito propio), botón de
// reproducir / pausar y, mientras suena o está en pausa, su avance («0:03 / 0:05»). En reposo dibuja una forma de onda
// decorativa (sale del id, no del audio). El estado se dice con texto e ícono además del color, y nada depende de pasar el
// puntero. La casilla de la selección múltiple se ve siempre. No reproduce por sí misma: avisa a la página (`toggle`).
// «Abrir reproductor» lleva a su página (`/soundboard/<id>`). Un sonido «largo» (más de 30 s) no suena desde aquí: dice
// «Largo», no dibuja la onda y su botón principal es ese mismo enlace.
import type { SoundCategoryTone } from '#shared/constants/soundboard'
import type { Sound } from '#shared/types/api'
import { categoryTone, formatSoundTime, isLongSound, waveformBars } from '#shared/validation/soundboard'
import type { SoundPlayStatus } from '~/composables/useSoundPlayer'

const props = withDefaults(defineProps<{
  sound: Sound
  status?: SoundPlayStatus
  /** Milisegundos transcurridos mientras suena o está en pausa. */
  positionMs?: number
  /**
   * El avance leído del reproductor (cambia en cada cuadro). La rejilla pasa la función en vez del valor: así solo la
   * tarjeta que suena o está en pausa se suscribe al avance, y la rejilla (hasta 300 tarjetas) no se vuelve a dibujar 60
   * veces por segundo por un solo sonido.
   */
  positionOf?: (id: string) => number
  selected?: boolean
}>(), { status: 'idle', positionMs: 0, selected: false })

const emit = defineEmits<{
  toggle: [sound: Sound]
  favorite: [sound: Sound]
  select: [id: string]
}>()

const m = messages.soundboard
const p = m.player

/** Clases completas del recuadro del ícono (Tailwind solo ve nombres enteros). */
const TONE_TILE: Record<SoundCategoryTone, string> = {
  primary: 'bg-primary/15 text-primary',
  secondary: 'bg-secondary/15 text-secondary',
  accent: 'bg-accent/15 text-accent',
  info: 'bg-info/15 text-info',
  success: 'bg-success/15 text-success',
}

const tile = computed(() => TONE_TILE[categoryTone(props.sound.category)])
const long = computed(() => isLongSound(props.sound.durationMs))
const playerPath = computed(() => `/soundboard/${props.sound.id}`)
const bars = computed(() => waveformBars(props.sound.id))
const active = computed(() => props.status === 'playing' || props.status === 'paused')
const duration = computed(() => formatSoundTime(props.sound.durationMs, 'ceil'))
const positionMs = computed(() => (active.value && props.positionOf ? props.positionOf(props.sound.id) : props.positionMs))
// Lo que se ve son segundos enteros y un porcentaje entero: la tarjeta solo se redibuja cuando uno de los dos cambia.
const elapsed = computed(() => formatSoundTime(Math.min(positionMs.value, props.sound.durationMs)))
const progress = computed(() => (props.sound.durationMs > 0 ? Math.min(100, Math.round(positionMs.value / props.sound.durationMs * 100)) : 0))

const button = computed(() => {
  switch (props.status) {
    case 'playing': return { icon: 'lucide:pause', label: p.pause(props.sound.name) }
    case 'paused': return { icon: 'lucide:play', label: p.resume(props.sound.name) }
    case 'loading': return { icon: '', label: p.cancel(props.sound.name) }
    case 'error': return { icon: 'lucide:rotate-ccw', label: p.retry(props.sound.name) }
    default: return { icon: 'lucide:play', label: p.play(props.sound.name) }
  }
})

const stateLabel = computed(() => ({
  idle: '',
  loading: p.loadingLabel,
  playing: p.playingLabel,
  paused: p.pausedLabel,
  error: p.error,
})[props.status])
</script>

<template>
  <article
    class="card border bg-base-100 p-3 transition-colors motion-reduce:transition-none"
    :class="selected ? 'border-primary ring-2 ring-primary' : status === 'playing' ? 'border-primary bg-primary/5' : 'border-base-300'"
    :data-search-hit="`sound:${sound.id}`"
    :data-status="status"
  >
    <div class="flex items-start gap-3">
      <span class="flex size-12 shrink-0 items-center justify-center rounded-field" :class="tile">
        <Icon name="lucide:audio-waveform" class="size-6" aria-hidden="true" />
      </span>
      <div class="flex min-w-0 flex-1 flex-col">
        <h3 class="truncate font-semibold leading-6" :title="sound.name">{{ sound.name }}</h3>
        <p class="flex flex-wrap items-center gap-x-2 text-sm text-base-content/70">
          <span class="tabular-nums">{{ duration }}</span>
          <span v-if="long" class="badge badge-soft badge-secondary">{{ messages.soundboard.detail.long }}</span>
          <span v-if="stateLabel" class="inline-flex items-center gap-1 font-medium" :class="status === 'error' ? 'text-error' : 'text-base-content'">
            <Icon
              :name="status === 'playing' ? 'lucide:volume-2' : status === 'paused' ? 'lucide:pause' : status === 'error' ? 'lucide:circle-alert' : 'lucide:loader'"
              class="size-3.5"
              aria-hidden="true"
            />
            {{ stateLabel }}
          </span>
        </p>
      </div>
      <button
        type="button"
        class="btn btn-ghost btn-square -mr-1 -mt-1 shrink-0"
        :aria-label="m.favorite(sound.name)"
        :aria-pressed="sound.isFavorite"
        @click="emit('favorite', sound)"
      >
        <!-- Favorito = estrella rellena, no solo de color: hace falta `mode="svg"` (en modo CSS el ícono es una máscara) y
             rellenar el `path`, que trae su propio `fill="none"`. -->
        <Icon
          name="lucide:star"
          mode="svg"
          class="size-5"
          :class="sound.isFavorite ? 'text-primary [&_path]:fill-current' : 'text-base-content/60'"
          aria-hidden="true"
        />
      </button>
    </div>

    <div class="mt-3 flex items-center gap-3">
      <NuxtLink
        v-if="long"
        :to="playerPath"
        class="btn btn-circle btn-neutral shrink-0"
        :aria-label="messages.soundboard.detail.openPlayer(sound.name)"
      >
        <Icon name="lucide:headphones" class="size-5" aria-hidden="true" />
      </NuxtLink>
      <button
        v-else
        type="button"
        class="btn btn-circle shrink-0"
        :class="status === 'playing' ? 'btn-primary' : status === 'error' ? 'btn-error btn-soft' : 'btn-neutral'"
        :aria-label="button.label"
        @click="emit('toggle', sound)"
      >
        <span v-if="status === 'loading'" class="loading loading-spinner motion-reduce:animate-none" aria-hidden="true" />
        <Icon v-else :name="button.icon" class="size-5" aria-hidden="true" />
      </button>

      <div class="flex min-w-0 flex-1 items-center gap-2">
        <template v-if="active">
          <!-- Sin la transición de ancho de daisyUI (`inline-size .3s`): encadenada con cada cambio de valor animaba el
               ancho sin parar, y eso es estilo, layout y pintura en cada cuadro de una página con cientos de tarjetas. La
               barra avanza en pasos de 1 %. -->
          <progress
            class="progress progress-primary min-w-0 flex-1 [&::-moz-progress-bar]:transition-none [&::-webkit-progress-value]:transition-none"
            :value="progress"
            max="100"
            :aria-label="`Avance de ${sound.name}`"
          />
          <span class="shrink-0 text-sm tabular-nums">{{ elapsed }} / {{ duration }}</span>
        </template>
        <span v-else-if="long" class="min-w-0 flex-1 text-sm text-base-content/70">{{ messages.soundboard.detail.longHint }}</span>
        <!-- La onda es decorativa: sus 24 barras se dibujan solo en el navegador (con 40 tarjetas eran ~960 nodos y cerca
             de 100 KB del HTML del SSR). El respaldo ocupa la misma caja, así que nada se mueve cuando aparecen. -->
        <ClientOnly v-else>
          <span class="flex h-6 min-w-0 flex-1 items-center gap-0.5 overflow-hidden" aria-hidden="true" data-waveform>
            <span v-for="(bar, index) in bars" :key="index" class="w-0.5 shrink-0 rounded-full bg-base-content/35" :style="{ height: `${bar * 100}%` }" />
          </span>
          <template #fallback>
            <span class="h-6 min-w-0 flex-1" aria-hidden="true" />
          </template>
        </ClientOnly>
      </div>

      <NuxtLink
        v-if="!long"
        :to="playerPath"
        class="btn btn-ghost btn-square shrink-0"
        :aria-label="messages.soundboard.detail.openPlayer(sound.name)"
      >
        <Icon name="lucide:headphones" class="size-5" aria-hidden="true" />
      </NuxtLink>

      <label class="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-box">
        <input
          type="checkbox"
          class="checkbox checkbox-primary"
          :checked="selected"
          :aria-label="m.select(sound.name)"
          @change="emit('select', sound.id)"
        >
      </label>
    </div>
  </article>
</template>
