<script setup lang="ts">
import { SOUNDBOARD_MESSAGES, SOUND_NAME_MAX } from '#shared/constants/soundboard'
import { getExtension } from '#shared/constants/files'
import type { FileItem, Sound, SoundboardFolder, UploadTicket } from '#shared/types/api'
import { SOUND_FILE_PROBLEM_MESSAGES, formatSoundTime, soundFileProblem } from '#shared/validation/soundboard'
import { soundUploadSchema } from '~/utils/form-schemas'

const props = defineProps<{ file: File, categoryList: string, busy: boolean }>()
const emit = defineEmits<{ remove: [], retry: [], uploaded: [sound: Sound] }>()

const m = messages.soundboard.uploadDialog
const api = useApi()
const toast = useToast()
const uid = useId()
const root = useTemplateRef<HTMLLIElement>('root')
const result = useTemplateRef<HTMLParagraphElement>('result')
const suggestedName = props.file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, SOUND_NAME_MAX)
const { r$ } = useFormSchema({ name: suggestedName, category: '' }, soundUploadSchema)
const fieldError = (name: 'name' | 'category') => r$.$errors[name][0] ?? ''

type Stage = 'measuring' | 'ready' | 'uploading' | 'saving' | 'failed' | 'done'
const stage = ref<Stage>('measuring')
const durationMs = ref<number | null>(null)
const fileError = ref('')
const problem = ref('')
const progress = ref(0)
const canSubmit = computed(() => stage.value !== 'done' && !fileError.value)
// El id queda disponible para reintentar solo el registro si la subida ya terminó.
let uploadedId: string | null = null
let disposed = false

const stageText = computed(() => {
  if (stage.value === 'measuring') return m.measuring
  if (stage.value === 'uploading') return m.uploading(progress.value)
  if (stage.value === 'saving') return m.saving
  if (stage.value === 'done') return m.done
  return ''
})

async function inspectFile() {
  const early = soundFileProblem(props.file)
  if (early) {
    fileError.value = SOUND_FILE_PROBLEM_MESSAGES[early]
    return
  }
  const duration = await measureAudioDuration(props.file).catch(() => null)
  if (duration === null) {
    fileError.value = SOUNDBOARD_MESSAGES.fileUnreadable
    return
  }
  const durationProblem = soundFileProblem(props.file, duration)
  if (durationProblem) {
    fileError.value = SOUND_FILE_PROBLEM_MESSAGES[durationProblem]
    return
  }
  durationMs.value = duration
}

const inspection = inspectFile().then(() => { stage.value = 'ready' })

/** Descarta solo el archivo que todavía no tiene un sonido registrado. */
function discardUploaded() {
  const id = uploadedId
  uploadedId = null
  if (id) {
    // Como texto: varias rutas de `/api/files` coinciden con la plantilla.
    const url: string = `/api/files/${id}`
    api(url, { method: 'DELETE' }).catch(() => {})
  }
}

async function upload(name: string): Promise<string> {
  stage.value = 'uploading'
  progress.value = 0
  const audio = props.file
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
    api(`/api/uploads/${ticket.fileId}`, { method: 'DELETE' }).catch(() => {})
    throw error
  }
}

async function submit() {
  await inspection
  if (disposed) return
  const { valid, data } = await r$.$validate()
  if (disposed) return
  if (!valid || durationMs.value === null) return 'invalid'

  problem.value = ''
  const name = data.name.trim()
  try {
    uploadedId ??= await upload(name)
  }
  catch (error) {
    stage.value = 'failed'
    problem.value = serverMessage(error, m.uploadFailed, { 422: messages.files.invalidContent })
    return 'failed'
  }
  if (disposed) {
    discardUploaded()
    return
  }

  stage.value = 'saving'
  try {
    const sound = await api<Sound>('/api/soundboard/sonidos', {
      method: 'POST',
      body: { fileId: uploadedId, name, category: data.category, durationMs: durationMs.value },
    })
    uploadedId = null
    stage.value = 'done'
    if (disposed) return
    r$.$value.name = sound.name
    r$.$value.category = sound.category
    toast.success(m.uploaded(sound.name))
    emit('uploaded', sound)
  }
  catch (error) {
    stage.value = 'failed'
    problem.value = serverMessage(error, m.registerFailed)
    const code = (error as { data?: { data?: { code?: string } } }).data?.data?.code
    if (disposed || code === 'sound_invalid' || code === 'soundboard_full') discardUploaded()
    return 'failed'
  }
}

onBeforeUnmount(() => {
  disposed = true
  // El resultado de un registro en curso determina si el archivo se conserva.
  if (stage.value !== 'saving') discardUploaded()
})

function focusInvalid() {
  root.value?.querySelector<HTMLElement>('[aria-invalid="true"], [data-file-error]')?.focus()
}

function focusResult() {
  (root.value?.querySelector<HTMLElement>('[data-submit-error]') ?? result.value)?.focus()
}

defineExpose({ canSubmit, submit, focusInvalid, focusResult })
</script>

<template>
  <li ref="root" class="min-w-0 shrink-0 rounded-box border border-base-300 p-3">
    <div class="flex min-w-0 items-start gap-2">
      <div class="min-w-0 flex-1">
        <p :id="`${uid}-file`" class="wrap-anywhere text-sm font-semibold">{{ file.name }}</p>
        <p v-if="durationMs !== null" class="text-sm text-base-content/70">
          {{ formatSoundTime(durationMs, 'ceil') }} · {{ formatBytes(file.size) }}
        </p>
      </div>
      <button
        v-if="stage !== 'done'"
        type="button"
        class="btn btn-ghost btn-square"
        :aria-label="m.remove(file.name)"
        :disabled="busy"
        @click="emit('remove')"
      >
        <Icon name="lucide:x" class="size-5" aria-hidden="true" />
      </button>
    </div>

    <fieldset class="mt-2 flex min-w-0 flex-col gap-2" :aria-labelledby="`${uid}-file`" :disabled="busy || stage === 'done'">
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
          :list="categoryList"
          maxlength="60"
          autocomplete="off"
          :aria-invalid="fieldError('category') ? 'true' : undefined"
          :aria-describedby="`${uid}-category-help${fieldError('category') ? ` ${uid}-category-error` : ''}`"
          @blur="r$.category?.$touch()"
        >
        <p :id="`${uid}-category-help`" class="text-sm text-base-content/70">{{ m.categoryHelp }}</p>
        <p v-if="fieldError('category')" :id="`${uid}-category-error`" class="text-sm text-error">{{ fieldError('category') }}</p>
      </div>
    </fieldset>

    <p v-if="fileError" role="alert" tabindex="-1" data-file-error class="mt-2 text-sm text-error">{{ fileError }}</p>
    <p v-if="problem" role="alert" tabindex="-1" data-submit-error class="mt-2 text-sm text-error">{{ problem }}</p>
    <p ref="result" role="status" tabindex="-1" :class="{ 'mt-2': stageText }" class="text-sm text-base-content/70">
      {{ stageText }}
    </p>
    <button
      v-if="stage === 'failed'"
      type="button"
      class="btn btn-soft mt-2"
      :aria-label="m.retryFile(file.name)"
      :disabled="busy"
      @click="emit('retry')"
    >
      <Icon name="lucide:rotate-cw" class="size-4" aria-hidden="true" />
      {{ m.retry }}
    </button>
  </li>
</template>
