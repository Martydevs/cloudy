<script setup lang="ts">
// Diálogo de «Mover a soundboard» (change `youtube-soundboard-import`, design D6). Sin traslado para el video: el
// formulario (nombre propuesto del título, categoría con las existentes como sugerencia) y nada empieza hasta confirmar.
// Con un traslado: su etapa y avance, «Cancelar» mientras se puede, el fallo con «Reintentar» / «Descartar» y, al
// terminar, el enlace al sonido (nada navega solo). Cerrar el diálogo nunca cancela: el traslado sigue en la bandeja.
// Se carga diferido (`LazyYoutubeSoundboardDialog` tras `v-if`).
import type { SoundList } from '#shared/types/api'
import { SOUNDBOARD_MESSAGES, SOUND_MAX_COUNT, SOUND_NAME_MAX } from '#shared/constants/soundboard'
import { soundUploadSchema } from '~/utils/form-schemas'

const props = defineProps<{ videoId: string, videoTitle: string }>()
const emit = defineEmits<{ close: [] }>()

const board = useYoutubeSoundboardImport()
const api = useApi()
const m = messages.youtube.soundboard
const dialog = useTemplateRef<HTMLDialogElement>('dialog')
const uid = useId()
const id = (part: string) => `${uid}-${part}`

// Un traslado ya terminado no impide mover el audio otra vez: al abrir de nuevo se muestra el formulario.
if (board.of(props.videoId)?.stage === 'done') board.dismiss(props.videoId)
const current = computed(() => board.of(props.videoId))

// ---- formulario
const { r$ } = useFormSchema({ name: props.videoTitle.trim().slice(0, SOUND_NAME_MAX), category: '' }, soundUploadSchema)
const fieldError = (name: 'name' | 'category') => r$.$errors[name][0] ?? ''
const submitting = ref(false)

// Las categorías existentes y cuántos sonidos hay: una petición por apertura, con `useApi()` (la clave `soundboard-sounds`
// es de la página del panel). Si falla, no hay sugerencias ni aviso previo: el servidor sigue siendo quien decide.
const categories = ref<string[]>([])
const full = ref(false)
onMounted(async () => {
  dialog.value?.showModal()
  try {
    const { items } = await api<SoundList>('/api/soundboard/sonidos')
    categories.value = [...new Set(items.map(sound => sound.category))].sort((a, b) => a.localeCompare(b, 'es'))
    full.value = items.length >= SOUND_MAX_COUNT
  }
  catch {
    // Sin sugerencias.
  }
})

const focus = (part: string) => nextTick(() => document.getElementById(id(part))?.focus())

async function submit() {
  if (submitting.value || full.value) return
  submitting.value = true
  try {
    const { valid, data } = await r$.$validate()
    if (!valid) {
      await focus(fieldError('name') ? 'name' : 'category')
      return
    }
    board.start({ videoId: props.videoId, title: props.videoTitle }, { name: data.name, category: data.category })
  }
  finally {
    submitting.value = false
  }
}

// ---- avance
const PERCENT_STAGES = ['preparing', 'downloading', 'uploading']
const stageText = computed(() => {
  const stage = current.value?.stage
  return !stage || stage === 'done' || stage === 'error' ? null : m[stage]
})
const showsPercent = computed(() => PERCENT_STAGES.includes(current.value?.stage ?? ''))
/** Para lectores de pantalla: la etapa y su avance de 25 en 25 (no cada punto). */
const announcement = computed(() => {
  if (!stageText.value || !current.value) return ''
  return showsPercent.value ? `${stageText.value} ${Math.floor(current.value.progress / 25) * 25} %` : stageText.value
})

// El formulario y el avance se reemplazan uno al otro: el foco no se queda en un control que ya no existe.
watch(() => !!current.value, exists => focus(exists ? 'progress' : 'name'))

function close() {
  dialog.value?.close()
  emit('close')
}
</script>

<template>
  <dialog ref="dialog" class="modal modal-bottom sm:modal-middle" :aria-labelledby="id('title')" @cancel.prevent="close">
    <div class="modal-box flex max-h-[90dvh] flex-col gap-4">
      <header class="flex items-start gap-2">
        <h2 :id="id('title')" class="flex-1 break-words text-lg font-semibold">{{ m.dialogTitle }}</h2>
        <button type="button" class="btn btn-ghost btn-square" :aria-label="m.close" @click="close">
          <Icon name="lucide:x" class="size-5" aria-hidden="true" />
        </button>
      </header>
      <p class="break-words text-sm text-base-content/70">Video: <span class="font-medium text-base-content">{{ videoTitle }}</span></p>

      <!-- Con un traslado para este video: su avance o su resultado, sin campos que reenviar. -->
      <section v-if="current" :id="id('progress')" tabindex="-1" class="flex flex-col gap-3 outline-none" :aria-label="m.progress(current.name)" data-view="progress">
        <p class="break-words">
          <span class="font-medium">{{ current.name }}</span>
          <span class="text-base-content/70"> · {{ current.category }}</span>
        </p>
        <p class="sr-only" role="status" aria-live="polite">{{ announcement }}</p>
        <div v-if="stageText" class="flex flex-col gap-1" aria-busy="true">
          <p class="flex items-center justify-between gap-2 text-sm">
            <span>{{ stageText }}</span>
            <span v-if="showsPercent" class="tabular-nums" aria-hidden="true">{{ current.progress }} %</span>
          </p>
          <progress
            v-if="current.stage !== 'queued'"
            class="progress progress-primary w-full"
            :value="showsPercent ? current.progress : undefined"
            max="100"
            :aria-label="m.progress(current.name)"
          />
        </div>
        <p v-else-if="current.stage === 'error'" role="alert" class="text-sm text-error">{{ current.message }}</p>
        <p v-else role="status" class="flex items-start gap-2 text-sm">
          <Icon name="lucide:circle-check" class="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
          <span class="break-words">{{ m.done(current.name) }}</span>
        </p>

        <div class="modal-action mt-0 flex-col sm:flex-row">
          <button v-if="board.canCancel(current.stage)" type="button" class="btn btn-block sm:w-auto" @click="board.cancel(videoId)">
            {{ m.cancel }}
          </button>
          <template v-if="current.stage === 'error'">
            <button type="button" class="btn btn-block sm:w-auto" @click="board.dismiss(videoId)">
              <Icon name="lucide:trash-2" class="size-4" aria-hidden="true" />
              {{ m.discard }}
            </button>
            <button v-if="current.retry" type="button" class="btn btn-primary btn-block sm:w-auto" @click="board.retry(videoId)">
              <Icon name="lucide:rotate-ccw" class="size-4" aria-hidden="true" />
              {{ m.retry }}
            </button>
          </template>
          <NuxtLink v-if="current.stage === 'done' && current.soundId" :to="`/soundboard/${current.soundId}`" class="btn btn-primary btn-block sm:w-auto">
            <Icon name="lucide:audio-lines" class="size-4" aria-hidden="true" />
            {{ m.open }}
          </NuxtLink>
          <button type="button" class="btn btn-block sm:w-auto" @click="close">{{ m.close }}</button>
        </div>
      </section>

      <!-- Sin traslado: nombre y categoría; nada se pide hasta confirmar. -->
      <form v-else class="flex min-h-0 flex-col gap-3 overflow-y-auto" novalidate data-view="form" @submit.prevent="submit">
        <div class="flex flex-col gap-1">
          <label :for="id('name')" class="text-sm font-medium">{{ m.name }}</label>
          <input
            :id="id('name')"
            v-model="r$.$value.name"
            type="text"
            class="input w-full"
            :class="{ 'input-error': fieldError('name') }"
            maxlength="80"
            autocomplete="off"
            :aria-invalid="fieldError('name') ? 'true' : undefined"
            :aria-describedby="fieldError('name') ? id('name-error') : undefined"
            @blur="r$.name?.$touch()"
          >
          <p v-if="fieldError('name')" :id="id('name-error')" class="text-sm text-error">{{ fieldError('name') }}</p>
        </div>

        <div class="flex flex-col gap-1">
          <label :for="id('category')" class="text-sm font-medium">{{ m.category }}</label>
          <input
            :id="id('category')"
            v-model="r$.$value.category"
            type="text"
            class="input w-full"
            :class="{ 'input-error': fieldError('category') }"
            :list="id('categories')"
            maxlength="60"
            autocomplete="off"
            :aria-invalid="fieldError('category') ? 'true' : undefined"
            :aria-describedby="`${id('category-help')}${fieldError('category') ? ` ${id('category-error')}` : ''}`"
            @blur="r$.category?.$touch()"
          >
          <datalist :id="id('categories')">
            <option v-for="category in categories" :key="category" :value="category" />
          </datalist>
          <p v-if="fieldError('category')" :id="id('category-error')" class="text-sm text-error">{{ fieldError('category') }}</p>
          <p :id="id('category-help')" class="text-sm text-base-content/70">{{ m.categoryHelp }}</p>
        </div>

        <p class="flex items-start gap-2 text-sm text-base-content/70">
          <Icon name="lucide:info" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {{ m.note }}
        </p>
        <p v-if="full" :id="id('full')" role="alert" class="alert alert-error alert-soft text-sm">{{ SOUNDBOARD_MESSAGES.soundboardFull }}</p>

        <div class="modal-action mt-0 flex-col sm:flex-row">
          <button type="button" class="btn btn-block sm:w-auto" @click="close">{{ m.cancel }}</button>
          <button
            type="submit"
            class="btn btn-primary btn-block sm:w-auto"
            :disabled="submitting || full"
            :aria-describedby="full ? id('full') : undefined"
          >
            <Icon name="lucide:audio-lines" class="size-5" aria-hidden="true" />
            {{ m.confirm }}
          </button>
        </div>
      </form>
    </div>
    <div class="modal-backdrop">
      <button type="button" tabindex="-1" aria-hidden="true" @click="close">{{ m.close }}</button>
    </div>
  </dialog>
</template>
