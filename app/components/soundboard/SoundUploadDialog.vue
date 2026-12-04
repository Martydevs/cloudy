<script setup lang="ts">
// «Subir sonido»: nombre, categoría (texto libre con las existentes como sugerencia) y un audio. Antes de subir se revisan
// tipo, tamaño y duración en el navegador (5 MB y 30 s). Al confirmar: la carpeta «Soundboard» del drive, la subida de
// siempre (ticket → PUT directo → `complete` con `source: 'soundboard'`) y, ya en el drive, el registro del sonido. Si solo
// falla el registro, «Reintentar» no vuelve a subir el audio; si la persona cancela (o el servidor rechaza el archivo), el
// audio subido va a la papelera para no dejar un archivo suelto. Se carga diferido (`LazySoundUploadDialog`).
import { SOUNDBOARD_MESSAGES, SOUND_ACCEPT, SOUND_MAX_DURATION_MS } from '#shared/constants/soundboard'
import { getExtension } from '#shared/constants/files'
import type { FileItem, Sound, SoundboardFolder, UploadTicket } from '#shared/types/api'
import { SOUND_FILE_PROBLEM_MESSAGES, formatSoundTime, soundFileProblem } from '#shared/validation/soundboard'
import { soundUploadSchema } from '~/utils/form-schemas'

const props = defineProps<{ categories: readonly string[] }>()
const emit = defineEmits<{ close: [], uploaded: [sound: Sound] }>()

const m = messages.soundboard.uploadDialog
const api = useApi()
const toast = useToast()
const dialog = useTemplateRef<HTMLDialogElement>('dialog')
const uid = useId()

const { r$ } = useFormSchema({ name: '', category: '' }, soundUploadSchema)
const fieldError = (name: 'name' | 'category') => r$.$errors[name][0] ?? ''

type Stage = 'idle' | 'measuring' | 'uploading' | 'saving'
const stage = ref<Stage>('idle')
const busy = computed(() => stage.value !== 'idle')
const file = shallowRef<File | null>(null)
const durationMs = ref<number | null>(null)
const fileError = ref('')
const problem = ref('')
const progress = ref(0)
/** El audio ya está en el drive pero el sonido no se registró: «Reintentar» solo vuelve a registrar. */
const uploadedId = ref<string | null>(null)

const stageText = computed(() => {
  if (stage.value === 'measuring') return m.measuring
  if (stage.value === 'uploading') return m.uploading(progress.value)
  if (stage.value === 'saving') return m.saving
  return ''
})
const fileSummary = computed(() => (file.value && durationMs.value !== null
  ? `${file.value.name} · ${formatSoundTime(durationMs.value, 'ceil')} · ${formatBytes(file.value.size)}`
  : file.value?.name ?? ''))

/** Manda a la papelera un audio subido que ya no se va a usar (nunca bloquea). */
function discardUploaded() {
  const id = uploadedId.value
  uploadedId.value = null
  // Como texto: la plantilla de la ruta encaja con varias rutas de `/api/files` y su tipo se confunde.
  const url: string = `/api/files/${id}`
  if (id) api(url, { method: 'DELETE' }).catch(() => {})
}

async function pick(event: Event) {
  const input = event.target as HTMLInputElement
  const chosen = input.files?.[0]
  // Elegir otra vez el mismo archivo tiene que volver a avisar.
  input.value = ''
  if (!chosen) return
  discardUploaded()
  problem.value = ''
  durationMs.value = null
  file.value = null
  const early = soundFileProblem(chosen)
  if (early) {
    fileError.value = SOUND_FILE_PROBLEM_MESSAGES[early]
    return
  }
  fileError.value = ''
  stage.value = 'measuring'
  const measured = await measureAudioDuration(chosen)
  stage.value = 'idle'
  if (measured === null) {
    fileError.value = SOUNDBOARD_MESSAGES.fileUnreadable
    return
  }
  if (measured > SOUND_MAX_DURATION_MS) {
    fileError.value = SOUNDBOARD_MESSAGES.fileDuration
    return
  }
  file.value = chosen
  durationMs.value = measured
  // Sin nombre todavía, se propone el del archivo.
  if (!r$.$value.name.trim()) r$.$value.name = chosen.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 60)
}

/** Sube el audio a la carpeta «Soundboard» y devuelve el id del archivo; si falla a medias, libera la reserva. */
async function upload(audio: File, name: string): Promise<string> {
  stage.value = 'uploading'
  progress.value = 0
  const { folderId } = await api<SoundboardFolder>('/api/soundboard/carpeta', { method: 'POST' })
  const ticket = await api<UploadTicket>('/api/uploads', {
    method: 'POST',
    body: { folderId, name: `${name}.${getExtension(audio.name)}`, size: audio.size, mimeType: audio.type, withThumbnail: false },
  })
  try {
    await putWithProgress(ticket.uploadUrl, audio, ticket.headers, (ratio) => {
      progress.value = Math.min(99, Math.round(ratio * 100))
    })
    await api<FileItem>(`/api/uploads/${ticket.fileId}/complete`, { method: 'POST', body: { source: 'soundboard' } })
    return ticket.fileId
  }
  catch (error) {
    // Sin registros a medias: se libera la reserva del servidor.
    api(`/api/uploads/${ticket.fileId}`, { method: 'DELETE' }).catch(() => {})
    throw error
  }
}

async function submit() {
  if (busy.value) return
  problem.value = ''
  const { valid, data } = await r$.$validate()
  if (!file.value && !fileError.value) fileError.value = m.fileRequired
  if (!valid || !file.value || durationMs.value === null) {
    await nextTick()
    dialog.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
    return
  }
  const name = data.name.trim()
  try {
    uploadedId.value ??= await upload(file.value, name)
  }
  catch (error) {
    stage.value = 'idle'
    problem.value = serverMessage(error, m.uploadFailed, { 422: messages.files.invalidContent })
    return
  }
  stage.value = 'saving'
  try {
    const sound = await api<Sound>('/api/soundboard/sonidos', {
      method: 'POST',
      body: { fileId: uploadedId.value, name, category: data.category, durationMs: durationMs.value },
    })
    uploadedId.value = null
    stage.value = 'idle'
    toast.success(m.uploaded(sound.name))
    emit('uploaded', sound)
    close()
  }
  catch (error) {
    stage.value = 'idle'
    problem.value = serverMessage(error, m.registerFailed)
    // El servidor rechazó ese archivo (o el panel está lleno): no queda suelto en el drive y el reintento lo sube de nuevo.
    const code = (error as { data?: { data?: { code?: string } } }).data?.data?.code
    if (code === 'sound_invalid' || code === 'soundboard_full') discardUploaded()
  }
}

onMounted(() => {
  dialog.value?.showModal()
})

function close() {
  if (busy.value) return
  discardUploaded()
  dialog.value?.close()
  emit('close')
}
</script>

<template>
  <dialog ref="dialog" class="modal modal-bottom sm:modal-middle" :aria-labelledby="`${uid}-title`" @cancel.prevent="close">
    <form class="modal-box flex max-h-[90dvh] flex-col gap-4 sm:max-w-lg" novalidate @submit.prevent="submit">
      <header class="flex items-start gap-2">
        <h2 :id="`${uid}-title`" class="flex-1 text-lg font-semibold">{{ m.title }}</h2>
        <button type="button" class="btn btn-ghost btn-square" aria-label="Cerrar" :disabled="busy" @click="close">
          <Icon name="lucide:x" class="size-5" aria-hidden="true" />
        </button>
      </header>

      <div class="-mx-1 flex min-h-0 flex-col gap-4 overflow-y-auto px-1 pb-1">
        <div class="flex flex-col gap-1">
          <label :for="`${uid}-name`" class="text-sm font-medium">{{ m.name }}</label>
          <input
            :id="`${uid}-name`"
            v-model="r$.$value.name"
            type="text"
            class="input w-full"
            :class="{ 'input-error': fieldError('name') }"
            :placeholder="m.namePlaceholder"
            maxlength="80"
            autocomplete="off"
            :disabled="busy"
            :aria-invalid="fieldError('name') ? 'true' : undefined"
            :aria-describedby="fieldError('name') ? `${uid}-name-error` : undefined"
            @blur="r$.name?.$touch()"
          >
          <p v-if="fieldError('name')" :id="`${uid}-name-error`" class="text-sm text-error">{{ fieldError('name') }}</p>
        </div>

        <div class="flex flex-col gap-1">
          <label :for="`${uid}-category`" class="text-sm font-medium">{{ m.category }}</label>
          <input
            :id="`${uid}-category`"
            v-model="r$.$value.category"
            type="text"
            class="input w-full"
            :class="{ 'input-error': fieldError('category') }"
            :placeholder="m.categoryPlaceholder"
            :list="`${uid}-categories`"
            maxlength="60"
            autocomplete="off"
            :disabled="busy"
            :aria-invalid="fieldError('category') ? 'true' : undefined"
            :aria-describedby="`${uid}-category-help${fieldError('category') ? ` ${uid}-category-error` : ''}`"
            @blur="r$.category?.$touch()"
          >
          <datalist :id="`${uid}-categories`">
            <option v-for="category in props.categories" :key="category" :value="category" />
          </datalist>
          <p :id="`${uid}-category-help`" class="text-sm text-base-content/70">{{ m.categoryHelp }}</p>
          <p v-if="fieldError('category')" :id="`${uid}-category-error`" class="text-sm text-error">{{ fieldError('category') }}</p>
          <div v-if="props.categories.length" class="flex flex-wrap gap-2" role="group" :aria-label="`${m.category}: existentes`">
            <button
              v-for="category in props.categories"
              :key="category"
              type="button"
              class="btn btn-soft rounded-full"
              :class="{ 'btn-primary': r$.$value.category.trim() === category }"
              :aria-pressed="r$.$value.category.trim() === category"
              :disabled="busy"
              @click="r$.$value.category = category"
            >
              {{ category }}
            </button>
          </div>
        </div>

        <div class="flex flex-col gap-2">
          <span :id="`${uid}-file-label`" class="text-sm font-medium">{{ m.file }}</span>
          <label
            class="btn w-full focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary"
            :class="{ 'btn-disabled': busy, 'btn-error btn-soft': fileError }"
          >
            <Icon name="lucide:file-audio" class="size-5" aria-hidden="true" />
            {{ file ? m.change : m.pick }}
            <input
              type="file"
              class="sr-only"
              :accept="SOUND_ACCEPT"
              :disabled="busy"
              :aria-labelledby="`${uid}-file-label`"
              :aria-describedby="`${uid}-file-help`"
              :aria-invalid="fileError ? 'true' : undefined"
              @change="pick"
            >
          </label>
          <p v-if="file" class="break-all text-sm">{{ fileSummary }}</p>
          <p :id="`${uid}-file-help`" class="text-sm text-base-content/70">{{ m.fileHelp }}</p>
          <p v-if="fileError" role="alert" class="text-sm text-error">{{ fileError }}</p>
        </div>

        <p v-if="problem" role="alert" class="alert alert-error alert-soft text-sm">{{ problem }}</p>
        <p role="status" class="min-h-5 text-sm text-base-content/70">{{ stageText }}</p>
      </div>

      <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" class="btn" :disabled="busy" @click="close">{{ m.cancel }}</button>
        <button type="submit" class="btn btn-primary" :disabled="busy">
          <span v-if="busy" class="loading loading-spinner motion-reduce:animate-none" aria-hidden="true" />
          <Icon v-else :name="problem && uploadedId ? 'lucide:rotate-cw' : 'lucide:upload'" class="size-4" aria-hidden="true" />
          {{ problem && uploadedId ? m.retry : m.submit }}
        </button>
      </div>
    </form>
    <div class="modal-backdrop">
      <button type="button" tabindex="-1" aria-hidden="true" @click="close">Cerrar</button>
    </div>
  </dialog>
</template>
