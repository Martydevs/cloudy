<script setup lang="ts">
// Finalizar un turno con su foto de evidencia. La persona toma la foto con la cámara del teléfono o la elige de la
// galería; una HEIC se convierte a JPEG en el navegador. Al confirmar: se asegura la carpeta del día en el drive, la foto
// se sube con el flujo de subidas de siempre (ticket → PUT directo → `complete`) y solo entonces se finaliza el turno. Si
// algo falla, el turno sigue «En proceso» y el panel ofrece «Reintentar» (una foto ya subida no se vuelve a subir).
// Se carga diferido, solo al pulsar «Finalizar turno».
import { getExtension } from '#shared/constants/files'
import type { FileItem, UploadTicket, WorkDaySlot } from '#shared/types/api'
import { checkUploadFile } from '#shared/validation/files'

const props = defineProps<{ dayId: string, slot: WorkDaySlot }>()
const emit = defineEmits<{ done: [], cancel: [], busy: [busy: boolean] }>()

const m = messages.calendar.evidence
const api = useApi()
const calendar = useWorkCalendar()
const uid = useId()
const range = computed(() => formatSlot(props.slot))

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'heic'])
type Stage = 'idle' | 'preparing' | 'uploading' | 'finishing'

const photo = shallowRef<File | null>(null)
const preview = useObjectUrl(photo)
const stage = ref<Stage>('idle')
const progress = ref(0)
const problem = ref('')
const failed = ref(false)
/** La foto ya publicada en el drive: un reintento solo vuelve a pedir el cambio de estado. */
let uploadedId: string | null = null

const busy = computed(() => stage.value !== 'idle')
watch(busy, value => emit('busy', value))
const stageText = computed(() => (stage.value === 'idle' ? '' : stage.value === 'uploading' ? `${m.uploading} ${progress.value} %` : m[stage.value]))

async function pick(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  // Elegir otra vez el mismo archivo tiene que volver a avisar.
  input.value = ''
  if (!file) return
  failed.value = false
  uploadedId = null
  if (!IMAGE_EXTENSIONS.has(getExtension(file.name))) {
    photo.value = null
    problem.value = m.notImage
    return
  }
  const invalid = checkUploadFile(file)
  if (invalid) {
    photo.value = null
    problem.value = invalid.code === 413 ? m.tooLarge : m.notImage
    return
  }
  problem.value = ''
  stage.value = 'preparing'
  // Sin conversión se sube la HEIC original: la foto nunca se bloquea por esto.
  photo.value = (await shouldConvertHeic(file) ? await convertHeicToJpeg(file) : null) ?? file
  stage.value = 'idle'
}

/** Sube la foto a la carpeta del día y devuelve su id; descarta la subida si algo falla a medias. */
async function upload(file: File): Promise<string> {
  // Como texto: la plantilla de la ruta encaja con varias rutas de `/api/calendario` y su tipo se confunde.
  const prepareUrl: string = `/api/calendario/${props.dayId}/rangos/${props.slot.id}/evidencia`
  const { folderId, fileName } = await api<{ folderId: string, fileName: string }>(prepareUrl, { method: 'POST' })
  const extension = getExtension(file.name)
  const named = new File([file], fileName.replace(/\.jpg$/, `.${extension === 'jpeg' ? 'jpg' : extension}`), { type: file.type })
  const thumbnail = await makeThumbnail(named)
  stage.value = 'uploading'
  progress.value = 0
  const ticket = await api<UploadTicket>('/api/uploads', {
    method: 'POST',
    body: { folderId, name: named.name, size: named.size, mimeType: named.type, withThumbnail: !!thumbnail },
  })
  try {
    await putWithProgress(ticket.uploadUrl, named, ticket.headers, (ratio) => {
      progress.value = Math.min(99, Math.round(ratio * 100))
    })
    if (thumbnail && ticket.thumbUploadUrl) {
      // La miniatura es opcional.
      await putWithProgress(ticket.thumbUploadUrl, thumbnail, { 'content-type': 'image/webp' }, () => {}).catch(() => {})
    }
    await api<FileItem>(`/api/uploads/${ticket.fileId}/complete`, { method: 'POST' })
    return ticket.fileId
  }
  catch (error) {
    // Sin registros a medias: se libera la reserva del servidor.
    api(`/api/uploads/${ticket.fileId}`, { method: 'DELETE' }).catch(() => {})
    throw error
  }
}

async function submit() {
  if (!photo.value || busy.value) return
  problem.value = ''
  failed.value = false
  stage.value = 'preparing'
  try {
    uploadedId ??= await upload(photo.value)
  }
  catch (error) {
    stage.value = 'idle'
    failed.value = true
    problem.value = serverMessage(error, m.uploadFailed, { 422: messages.files.invalidContent })
    return
  }
  stage.value = 'finishing'
  const error = await calendar.setSlotStatus({ id: props.dayId }, props.slot, 'finished', uploadedId, true)
  stage.value = 'idle'
  if (!error) {
    emit('done')
    return
  }
  failed.value = true
  problem.value = serverMessage(error, m.failed)
  // La foto no sirvió para este turno: el reintento la sube de nuevo.
  if ((error as { data?: { data?: { code?: string } } }).data?.data?.code === 'evidence_invalid') uploadedId = null
}
</script>

<template>
  <div class="flex flex-col gap-3 rounded-box border border-base-300 bg-base-200 p-3" role="group" :aria-labelledby="`${uid}-title`">
    <h4 :id="`${uid}-title`" class="font-semibold">{{ m.title(range) }}</h4>
    <p class="text-sm text-base-content/70">{{ m.help }}</p>

    <!-- Caja de tamaño fijo: elegir la foto no mueve el resto del panel. -->
    <div class="flex h-40 items-center justify-center overflow-hidden rounded-field border border-base-300 bg-base-100">
      <img v-if="photo && preview" :src="preview" :alt="m.preview" class="size-full object-contain">
      <span v-else-if="photo" class="break-all px-3 text-center text-sm">{{ photo.name }}</span>
      <Icon v-else name="lucide:image" class="size-10 text-base-content/40" aria-hidden="true" />
    </div>

    <div class="flex flex-col gap-2 sm:flex-row">
      <label class="btn flex-1 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary" :class="{ 'btn-disabled': busy }">
        <Icon name="lucide:camera" class="size-5" aria-hidden="true" />
        {{ m.camera }}
        <input type="file" accept="image/*" capture="environment" class="sr-only" :disabled="busy" @change="pick">
      </label>
      <label class="btn flex-1 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary" :class="{ 'btn-disabled': busy }">
        <Icon name="lucide:images" class="size-5" aria-hidden="true" />
        {{ photo ? m.change : m.gallery }}
        <input type="file" accept="image/*" class="sr-only" :disabled="busy" @change="pick">
      </label>
    </div>

    <p v-if="problem" role="alert" class="alert alert-error alert-soft text-sm">{{ problem }}</p>
    <p role="status" class="min-h-5 text-sm text-base-content/70">{{ stageText }}</p>

    <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <button type="button" class="btn" :disabled="busy" @click="emit('cancel')">{{ m.cancel }}</button>
      <button type="button" class="btn btn-primary" :disabled="!photo || busy" @click="submit">
        <span v-if="busy" class="loading loading-spinner motion-reduce:animate-none" aria-hidden="true" />
        <Icon v-else :name="failed ? 'lucide:rotate-cw' : 'lucide:check'" class="size-4" aria-hidden="true" />
        {{ failed ? m.retry : m.submit }}
      </button>
    </div>
  </div>
</template>
