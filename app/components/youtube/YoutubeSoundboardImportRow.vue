<script setup lang="ts">
// Una fila de «Mover a soundboard» en la bandeja: el sonido, su etapa con el avance y, al terminar, el enlace al sonido o
// el motivo del fallo con «Reintentar» y «Descartar». Mientras corre se puede cancelar (hasta que el audio queda subido).
import type { SoundboardImport } from '~/composables/useYoutubeSoundboardImport'

const props = defineProps<{ item: SoundboardImport }>()
const emit = defineEmits<{ retry: [videoId: string], dismiss: [videoId: string], cancel: [videoId: string] }>()

const board = useYoutubeSoundboardImport()
const m = messages.youtube.soundboard
const active = computed(() => board.isActive(props.item.stage))
const stageText = computed(() => {
  const { stage } = props.item
  return stage === 'done' || stage === 'error' ? null : m[stage]
})
const hasPercent = computed(() => ['preparing', 'downloading', 'uploading'].includes(props.item.stage))
</script>

<template>
  <li class="flex flex-col gap-2 rounded-box border border-base-300 p-3">
    <div class="flex items-start gap-2">
      <Icon name="lucide:audio-lines" class="mt-1 size-4 shrink-0 text-primary" aria-hidden="true" />
      <div class="flex min-w-0 flex-1 flex-col">
        <span class="break-words font-medium">{{ item.name }}</span>
        <span class="break-words text-sm text-base-content/70">{{ item.category }}<template v-if="stageText"> · {{ stageText }}</template></span>
      </div>
      <!-- Terminado: cerrar la fila. Un fallo se quita con «Descartar» (puede haber un audio subido que soltar). -->
      <button
        v-if="item.stage === 'done'"
        type="button"
        class="btn btn-ghost btn-square"
        :aria-label="`Cerrar ${item.name}`"
        @click="emit('dismiss', item.videoId)"
      >
        <Icon name="lucide:x" class="size-5" aria-hidden="true" />
      </button>
    </div>

    <progress
      v-if="item.stage !== 'queued' && active"
      class="progress progress-primary w-full"
      :value="hasPercent ? item.progress : undefined"
      max="100"
      :aria-label="m.progress(item.name)"
    />

    <p v-if="item.stage === 'error'" role="alert" class="text-sm text-error">{{ item.message }}</p>
    <p v-else-if="item.stage === 'done'" class="flex items-start gap-1 text-sm">
      <Icon name="lucide:circle-check" class="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
      <span class="break-words">{{ m.done(item.name) }}</span>
    </p>

    <div v-if="board.canCancel(item.stage) || !active" class="flex flex-wrap gap-2">
      <button v-if="board.canCancel(item.stage)" type="button" class="btn btn-block sm:w-auto" :aria-label="`${m.cancel} ${item.name}`" @click="emit('cancel', item.videoId)">
        {{ m.cancel }}
      </button>
      <template v-else-if="item.stage === 'error'">
        <button v-if="item.retry" type="button" class="btn btn-block sm:w-auto" :aria-label="`${m.retry} ${item.name}`" @click="emit('retry', item.videoId)">
          <Icon name="lucide:rotate-ccw" class="size-4" aria-hidden="true" />
          {{ m.retry }}
        </button>
        <button type="button" class="btn btn-block sm:w-auto" :aria-label="`${m.discard} ${item.name}`" @click="emit('dismiss', item.videoId)">
          <Icon name="lucide:trash-2" class="size-4" aria-hidden="true" />
          {{ m.discard }}
        </button>
      </template>
      <NuxtLink v-else-if="item.soundId" :to="`/soundboard/${item.soundId}`" class="btn btn-block sm:w-auto">
        <Icon name="lucide:audio-lines" class="size-4" aria-hidden="true" />
        {{ m.open }}
      </NuxtLink>
    </div>
  </li>
</template>
