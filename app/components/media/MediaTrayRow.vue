<script setup lang="ts">
// Una fila de la bandeja de reproducción: reproducir / pausar, el nombre (enlace a su página, si tiene), qué es, el tiempo y
// el estado, «Abrir», cerrar o detener y una barra de avance. El estado se dice con texto además del color. Un error va en
// su propia línea, completo, con «Reintentar» cuando se puede.
import { formatSoundProgress } from '#shared/validation/soundboard'
import type { MediaRow } from '~/composables/useMediaTray'

const props = defineProps<{ row: MediaRow }>()

const t = messages.media.tray
const KIND_ICONS = { youtube: 'lucide:monitor-play', video: 'lucide:film', audio: 'lucide:headphones', effect: 'lucide:audio-waveform' } as const

const progress = computed(() => (props.row.durationMs > 0 ? Math.min(100, Math.round(props.row.positionMs() / props.row.durationMs * 100)) : 0))
const time = computed(() => {
  if (props.row.durationMs <= 0) return ''
  const { elapsed, total } = formatSoundProgress(props.row.positionMs(), props.row.durationMs)
  return `${elapsed} / ${total}`
})
const stateLabel = computed(() => {
  const status = props.row.status
  return status === 'error' || status === 'unresponsive' ? '' : t.states[status]
})
const meta = computed(() => [t.kinds[props.row.kind], time.value, stateLabel.value].filter(Boolean).join(' · '))

const main = computed(() => {
  const name = props.row.name
  switch (props.row.status) {
    case 'playing': return { icon: 'lucide:pause', label: t.pause(name) }
    case 'loading': return { icon: '', label: props.row.kind === 'effect' ? t.cancel(name) : t.pause(name) }
    case 'paused': return { icon: 'lucide:play', label: props.row.kind === 'effect' ? t.resume(name) : t.play(name) }
    case 'error': return { icon: 'lucide:rotate-ccw', label: t.retry(name) }
    default: return { icon: 'lucide:play', label: t.play(name) }
  }
})
const mainAction = computed(() => (props.row.status === 'error' ? props.row.retry : props.row.toggle))
</script>

<template>
  <li class="flex flex-col" :data-kind="row.kind" :data-status="row.status">
    <div class="flex items-center gap-3 px-3 pb-2 pt-3">
      <button
        v-if="mainAction"
        type="button"
        class="btn btn-circle shrink-0"
        :class="row.status === 'error' ? 'btn-error btn-soft' : 'btn-primary'"
        :aria-label="main.label"
        @click="mainAction()"
      >
        <span v-if="row.status === 'loading'" class="loading loading-spinner motion-reduce:animate-none" aria-hidden="true" />
        <Icon v-else :name="main.icon" class="size-5" aria-hidden="true" />
      </button>
      <span v-else class="flex size-12 shrink-0 items-center justify-center rounded-full bg-base-200" aria-hidden="true">
        <Icon :name="row.status === 'error' ? 'lucide:circle-alert' : KIND_ICONS[row.kind]" class="size-5" />
      </span>
      <div class="flex min-w-0 flex-1 flex-col">
        <NuxtLink v-if="row.href" :to="row.href" class="truncate font-medium hover:underline focus-visible:underline" :title="row.name">{{ row.name }}</NuxtLink>
        <span v-else class="truncate font-medium" :title="row.name">{{ row.name }}</span>
        <span class="flex min-w-0 items-center gap-1 text-sm tabular-nums text-base-content/70">
          <Icon :name="KIND_ICONS[row.kind]" class="size-3.5 shrink-0" aria-hidden="true" />
          <span class="truncate">{{ meta }}</span>
        </span>
      </div>
      <NuxtLink v-if="row.href" :to="row.href" class="btn btn-ghost shrink-0 px-3" :aria-label="t.openLabel(row.name)">
        <Icon name="lucide:maximize-2" class="size-4" aria-hidden="true" />
        <span class="max-sm:sr-only">{{ t.open }}</span>
      </NuxtLink>
      <button
        type="button"
        class="btn btn-ghost btn-square shrink-0"
        :aria-label="row.closeKind === 'stop' ? t.stop(row.name) : t.close(row.name)"
        @click="row.close()"
      >
        <Icon :name="row.closeKind === 'stop' ? 'lucide:square' : 'lucide:x'" class="size-5" aria-hidden="true" />
      </button>
    </div>
    <div v-if="row.error" data-error class="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 pb-3">
      <p class="min-w-0 flex-1 basis-48 text-sm text-error">{{ row.error }}</p>
      <button v-if="row.retry && row.status === 'error'" type="button" class="btn btn-error btn-soft" @click="row.retry()">
        <Icon name="lucide:rotate-ccw" class="size-4" aria-hidden="true" />
        {{ t.retryLabel }}
      </button>
    </div>
    <progress
      class="progress progress-primary block h-1 w-full rounded-none [&::-moz-progress-bar]:transition-none [&::-webkit-progress-value]:transition-none"
      :value="progress"
      max="100"
      :aria-label="t.progress(row.name)"
    />
  </li>
</template>
