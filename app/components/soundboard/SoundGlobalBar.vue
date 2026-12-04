<script setup lang="ts">
// Controles globales del panel de sonidos: «Reproducir» reanuda lo que congeló la pausa global (deshabilitado si no hay
// nada en pausa), «Pausa» congela todo lo que suena, «Detener» lo silencia y vuelve todo al principio, y el volumen global
// (0–100 %) se aplica a todos los sonidos. En teléfono, los botones van en una fila y el volumen debajo; desde `lg`, todo
// en una sola fila.
const props = defineProps<{ anyPlaying: boolean, anyActive: boolean, canResume: boolean }>()
const volume = defineModel<number>('volume', { required: true })
const emit = defineEmits<{ resume: [], pause: [], stop: [] }>()

const p = messages.soundboard.player
const uid = useId()
const percent = computed({
  get: () => Math.round(volume.value * 100),
  set: (value: number) => {
    volume.value = Math.min(1, Math.max(0, value / 100))
  },
})
const volumeIcon = computed(() => (percent.value === 0 ? 'lucide:volume-x' : percent.value < 50 ? 'lucide:volume-1' : 'lucide:volume-2'))
const resumeHint = computed(() => (props.canResume ? p.help : p.resumeNone))
</script>

<template>
  <section
    class="flex flex-col gap-3 rounded-box border border-base-300 bg-base-100 p-3 lg:flex-row lg:items-center lg:gap-4"
    :aria-label="p.region"
  >
    <div class="flex min-w-0 items-center gap-3 lg:flex-1">
      <button
        type="button"
        class="btn btn-circle btn-primary shrink-0"
        :aria-label="p.resumeAll"
        :aria-describedby="`${uid}-hint`"
        :disabled="!canResume"
        @click="emit('resume')"
      >
        <Icon name="lucide:play" class="size-5" aria-hidden="true" />
      </button>
      <div class="flex min-w-0 flex-1 flex-col">
        <span class="font-semibold">{{ p.region }}</span>
        <span :id="`${uid}-hint`" class="text-sm text-base-content/70">{{ resumeHint }}</span>
      </div>
      <button type="button" class="btn btn-square shrink-0" :aria-label="p.pauseAll" :disabled="!anyPlaying" @click="emit('pause')">
        <Icon name="lucide:pause" class="size-5" aria-hidden="true" />
      </button>
      <button type="button" class="btn btn-square shrink-0" :aria-label="p.stopAll" :disabled="!anyActive" @click="emit('stop')">
        <Icon name="lucide:square" class="size-5" aria-hidden="true" />
      </button>
    </div>

    <div class="hidden h-10 w-px shrink-0 bg-base-300 lg:block" aria-hidden="true" />

    <div class="flex items-center gap-3 border-t border-base-300 pt-3 lg:w-80 lg:border-0 lg:pt-0">
      <Icon :name="volumeIcon" class="size-5 shrink-0" aria-hidden="true" />
      <label :for="`${uid}-volume`" class="shrink-0 text-sm font-medium">{{ p.volume }}</label>
      <input
        :id="`${uid}-volume`"
        v-model.number="percent"
        type="range"
        min="0"
        max="100"
        step="5"
        class="range range-primary min-w-0 flex-1"
        :aria-valuetext="`${percent} %`"
      >
      <span class="w-11 shrink-0 text-right text-sm tabular-nums" aria-hidden="true">{{ percent }}%</span>
    </div>
  </section>
</template>
