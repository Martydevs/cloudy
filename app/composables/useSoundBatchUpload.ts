// Lote de «Subir sonidos»: la lógica sin interfaz del diálogo (`SoundUploadDialog` decide cómo mostrar `items`).
// Cada audio es una fila con su nombre, categoría, revisión, progreso y resultado. Las filas se suben en paralelo (hasta
// `SOUND_UPLOAD_CONCURRENCY` a la vez) por el flujo de siempre (carpeta «Soundboard», una vez por envío → ticket → PUT
// directo → `complete` con `source: 'soundboard'`) y se registran de una en una. Una fila que falla no detiene a las
// demás, salvo `soundboard_full`, que detiene el lote: las que faltan se subirían solo para que el servidor las rechace y
// terminar en la papelera.
// Limpieza: una reserva a medias se libera; un audio subido sin sonido registrado va a la papelera al quitar la fila,
// cerrar el diálogo, salir de la página o si el servidor lo rechaza (si el registro sigue en curso, su resultado decide).
// Cancelar (`cancel`, o salir de la página): no empieza más filas y aborta los PUT en curso, que liberan su reserva y
// vuelven a quedar listas para enviarse; un audio que ya había llegado al bucket termina de guardarse (una petición corta).
import {
  SOUNDBOARD_MESSAGES,
  SOUND_MEASURE_CONCURRENCY,
  SOUND_UPLOAD_CONCURRENCY,
  SOUND_NAME_MAX,
  SOUND_UPLOAD_BATCH_MAX,
} from '#shared/constants/soundboard'
import { getExtension } from '#shared/constants/files'
import type { FileItem, Sound, SoundboardFolder, UploadTicket } from '#shared/types/api'
import { SOUND_FILE_PROBLEM_MESSAGES, soundFileProblem } from '#shared/validation/soundboard'
import { soundUploadSchema } from '~/utils/form-schemas'

export type SoundUploadStage = 'measuring' | 'ready' | 'uploading' | 'saving' | 'failed' | 'done'

export interface SoundUploadItem {
  id: number
  fileName: string
  size: number
  /** Lo que edita la persona; el formulario de la fila (Regle) trabaja sobre este mismo objeto. */
  fields: { name: string, category: string }
  stage: SoundUploadStage
  durationMs: number | null
  /** El archivo no sirve (tipo, tamaño, duración o no se pudo leer): la fila no se envía. */
  fileError: string
  /** Falló la subida o el registro. */
  problem: string
  /** 0–99 mientras sube. */
  progress: number
  /** Sube cada vez que el lote revisa la fila: la fila muestra entonces sus errores. */
  attempt: number
  /**
   * La persona escribió en la categoría de esta fila. Mientras no lo haga, la fila copia la categoría de la primera
   * (así se reutiliza sin volver a escribirla).
   */
  categoryEdited: boolean
}

/** Dónde poner el foco al terminar un envío. */
export interface SoundUploadFocus {
  id: number
  target: 'name' | 'category' | 'problem' | 'status'
}

type RowResult = { kind: 'done', sound: Sound } | { kind: 'invalid', field: 'name' | 'category' } | { kind: 'failed' } | { kind: 'full' } | { kind: 'gone' } | { kind: 'canceled' }

export const canSubmitSoundUpload = (item: Pick<SoundUploadItem, 'stage' | 'fileError'>) =>
  item.stage !== 'done' && !item.fileError

/** Nombre propuesto a partir del archivo: sin extensión, sin guiones bajos ni medios. */
export function soundNameFromFile(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, SOUND_NAME_MAX)
}

/** Resultado de un envío: dónde poner el foco, los sonidos nuevos (la página los recibe juntos) y si ya no queda nada. */
export interface SoundUploadOutcome {
  focus: SoundUploadFocus | null
  uploaded: Sound[]
  /** Todas las filas de la lista quedaron guardadas: el diálogo se puede cerrar. */
  complete: boolean
  /** La persona canceló el envío. */
  canceled: boolean
}

export function useSoundBatchUpload() {
  const api = useApi()
  const toast = useToast()
  const m = messages.soundboard.uploadDialog

  const items = ref<SoundUploadItem[]>([])
  const busy = ref(false)
  /** Se pidió cancelar el envío en curso y aún terminan las filas que ya habían subido. */
  const canceling = ref(false)
  /** Aviso del lote: selección recortada al tope o lote detenido porque el panel se llenó. */
  const notice = ref('')
  const canSubmit = computed(() => items.value.some(canSubmitSoundUpload))
  const listFull = computed(() => items.value.length >= SOUND_UPLOAD_BATCH_MAX)

  // Lo no reactivo vive fuera de `items`: los `File` (un proxy no sirve para el PUT), la revisión en curso y el id del
  // archivo ya subido cuyo sonido aún no se registró (para reintentar solo el registro).
  const files = new Map<number, File>()
  const inspections = new Map<number, Promise<void>>()
  const uploaded = new Map<number, string>()
  /** Los PUT en curso, para abortarlos al cancelar o al salir de la página. */
  const requests = new Map<number, XMLHttpRequest>()
  let nextId = 0
  let disposed = false
  let cancelled = false
  const stopped = () => cancelled || disposed

  const find = (id: number) => items.value.find(item => item.id === id)

  // Cada lectura de duración abre un `<audio>`: unas pocas a la vez, el resto espera turno (un lugar libre pasa directo
  // al siguiente en espera, así nunca hay más de las permitidas).
  let measuring = 0
  const waiting: (() => void)[] = []
  async function measure(file: File): Promise<number | null> {
    if (measuring < SOUND_MEASURE_CONCURRENCY) measuring++
    else await new Promise<void>(resolve => waiting.push(resolve))
    try {
      return await measureAudioDuration(file)
    }
    finally {
      const next = waiting.shift()
      if (next) next()
      else measuring--
    }
  }

  async function inspect(id: number, file: File) {
    const early = soundFileProblem(file)
    const duration = early ? null : await measure(file)
    const item = find(id)
    if (!item) return
    const problem = early ?? (duration === null ? null : soundFileProblem(file, duration))
    if (problem) item.fileError = SOUND_FILE_PROBLEM_MESSAGES[problem]
    else if (duration === null) item.fileError = SOUNDBOARD_MESSAGES.fileUnreadable
    else item.durationMs = duration
    item.stage = 'ready'
  }

  /** Agrega archivos al final de la lista, hasta el tope del lote; avisa si quedó alguno fuera. */
  function add(chosen: readonly File[]) {
    if (busy.value) return
    const accepted = chosen.slice(0, Math.max(0, SOUND_UPLOAD_BATCH_MAX - items.value.length))
    for (const file of accepted) {
      const id = nextId++
      files.set(id, file)
      items.value.push({
        id,
        fileName: file.name,
        size: file.size,
        // Una fila nueva arranca con la categoría de la primera (si ya hay una).
        fields: { name: soundNameFromFile(file.name), category: items.value[0]?.fields.category ?? '' },
        stage: 'measuring',
        durationMs: null,
        fileError: '',
        problem: '',
        progress: 0,
        attempt: 0,
        categoryEdited: false,
      })
      inspections.set(id, inspect(id, file))
    }
    notice.value = accepted.length < chosen.length ? m.tooMany(SOUND_UPLOAD_BATCH_MAX) : ''
  }

  /** Manda a la papelera el audio subido de una fila que no llegó a ser sonido (nunca bloquea). */
  function discardUploaded(id: number) {
    const fileId = uploaded.get(id)
    uploaded.delete(id)
    // Como texto: varias rutas de `/api/files` coinciden con la plantilla y su tipo se confunde.
    const url: string = `/api/files/${fileId}`
    if (fileId) api(url, { method: 'DELETE' }).catch(() => {})
  }

  function forget(id: number) {
    discardUploaded(id)
    files.delete(id)
    inspections.delete(id)
  }

  function remove(id: number) {
    if (busy.value) return
    forget(id)
    items.value = items.value.filter(item => item.id !== id)
    notice.value = ''
  }

  /** Vacía la lista (al cerrar el diálogo). */
  function clear() {
    if (busy.value) return
    for (const { id } of items.value) forget(id)
    items.value = []
    notice.value = ''
  }

  /** Sube el audio a la carpeta del envío y devuelve el id del archivo; si falla a medias, libera la reserva. */
  async function upload(item: SoundUploadItem, file: File, name: string, folder: () => Promise<string>): Promise<string> {
    item.stage = 'uploading'
    item.progress = 0
    const folderId = await folder()
    if (stopped()) throw new UploadAbort()
    const ticket = await api<UploadTicket>('/api/uploads', {
      method: 'POST',
      body: { folderId, name: `${name}.${getExtension(file.name)}`, size: file.size, mimeType: file.type, withThumbnail: false },
    })
    try {
      // Se canceló mientras se pedía la firma: no se sube nada (el `catch` libera la reserva).
      if (stopped()) throw new UploadAbort()
      await putWithProgress(ticket.uploadUrl, file, ticket.headers, (ratio) => {
        item.progress = Math.min(99, Math.round(ratio * 100))
      }, xhr => requests.set(item.id, xhr)).finally(() => requests.delete(item.id))
      await api<FileItem>(`/api/uploads/${ticket.fileId}/complete`, { method: 'POST', body: { source: 'soundboard' } })
      return ticket.fileId
    }
    catch (error) {
      api(`/api/uploads/${ticket.fileId}`, { method: 'DELETE' }).catch(() => {})
      throw error
    }
  }

  // Los registros van de uno en uno aunque las subidas vayan en paralelo: el servidor cuenta los sonidos y busca la
  // categoría existente antes de insertar, y dos registros a la vez podrían pasar del tope o crear «juegos» y «Juegos».
  // Registrar es una petición corta; lo lento (el PUT) sí va en paralelo.
  let registrations: Promise<unknown> = Promise.resolve()
  function oneAtATime<T>(task: () => Promise<T>): Promise<T> {
    const run = registrations.then(task)
    registrations = run.catch(() => {})
    return run
  }

  async function register(id: number, item: SoundUploadItem, name: string, category: string): Promise<RowResult> {
    if (disposed) {
      discardUploaded(id)
      return { kind: 'gone' }
    }
    try {
      const sound = await api<Sound>('/api/soundboard/sonidos', {
        method: 'POST',
        body: { fileId: uploaded.get(id), name, category, durationMs: item.durationMs },
      })
      uploaded.delete(id)
      item.stage = 'done'
      if (disposed) return { kind: 'gone' }
      // La ortografía que guardó el servidor (la categoría puede ser la de una existente).
      item.fields.name = sound.name
      item.fields.category = sound.category
      toast.success(m.uploaded(sound.name))
      return { kind: 'done', sound }
    }
    catch (error) {
      item.stage = 'failed'
      item.problem = serverMessage(error, m.registerFailed)
      const code = (error as { data?: { data?: { code?: string } } }).data?.data?.code
      if (disposed || code === 'sound_invalid' || code === 'soundboard_full') discardUploaded(id)
      return code === 'soundboard_full' ? { kind: 'full' } : { kind: 'failed' }
    }
  }

  /**
   * Revisa, sube y registra una fila. Su lugar de subida se libera al registrarse (una petición corta): así, antes de
   * empezar otra fila ya se sabe si el panel se llenó y no se sube un audio que el servidor rechazaría.
   */
  async function submitOne(id: number, folder: () => Promise<string>): Promise<RowResult> {
    await inspections.get(id)
    const item = find(id)
    const file = files.get(id)
    if (disposed || !item || !file) return { kind: 'gone' }
    item.attempt++
    const parsed = soundUploadSchema.safeParse(item.fields)
    if (!parsed.success || item.durationMs === null) {
      const fields = parsed.success ? [] : parsed.error.issues.map(issue => issue.path[0])
      return { kind: 'invalid', field: fields.includes('name') ? 'name' : 'category' }
    }

    item.problem = ''
    const name = parsed.data.name.trim()
    if (!uploaded.has(id)) {
      try {
        uploaded.set(id, await upload(item, file, name, folder))
      }
      catch (error) {
        if (error instanceof UploadAbort) {
          // Cancelada: la fila queda como antes de enviarla.
          item.stage = 'ready'
          item.progress = 0
          return { kind: 'canceled' }
        }
        item.stage = 'failed'
        item.problem = serverMessage(error, m.uploadFailed, { 422: messages.files.invalidContent })
        return { kind: 'failed' }
      }
    }
    if (disposed) {
      discardUploaded(id)
      return { kind: 'gone' }
    }
    // «Guardando» desde ya, aunque espere su turno: la subida terminó y el indicador no se queda en 99 %.
    item.stage = 'saving'
    return oneAtATime(() => register(id, item, name, parsed.data.category))
  }

  /**
   * Envía las filas que se pueden enviar (o solo `onlyId`, al reintentar): hasta `SOUND_UPLOAD_CONCURRENCY` subidas a la
   * vez, en el orden de la lista, y los registros de uno en uno. Con el panel lleno no empieza ninguna fila más (las que ya
   * subían terminan e intentan registrarse: el servidor decide). El foco va al primer campo inválido, si no al primer
   * error, si no al resultado de la fila reintentada; `null` si todo salió. Los sonidos nuevos se devuelven juntos, en el
   * orden de la lista, para que la página se actualice una sola vez por envío.
   */
  async function submit(onlyId?: number): Promise<SoundUploadOutcome> {
    const outcome: SoundUploadOutcome = { focus: null, uploaded: [], complete: false, canceled: false }
    if (busy.value) return outcome
    const queue = items.value
      .filter(item => canSubmitSoundUpload(item) && (onlyId === undefined || item.id === onlyId))
      .map(item => item.id)
    if (!queue.length) return outcome

    busy.value = true
    cancelled = false
    notice.value = ''
    // Una sola petición de la carpeta por envío, compartida por todas las filas (y la primera la crea si hace falta).
    let folderRequest: Promise<string> | null = null
    const folder = () => folderRequest ??= api<SoundboardFolder>('/api/soundboard/carpeta', { method: 'POST' }).then(r => r.folderId)
    const results = new Map<number, RowResult>()
    let next = 0
    let full = false
    async function worker() {
      while (!stopped() && !full && next < queue.length) {
        const id = queue[next++]!
        const result = await submitOne(id, folder)
        results.set(id, result)
        if (result.kind === 'full') full = true
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(SOUND_UPLOAD_CONCURRENCY, queue.length) }, worker))
    }
    finally {
      busy.value = false
      canceling.value = false
    }
    if (disposed) return outcome
    outcome.canceled = cancelled
    if (full && next < queue.length) notice.value = m.stopped
    else if (cancelled) notice.value = m.canceled

    let invalid: SoundUploadFocus | null = null
    let failed: SoundUploadFocus | null = null
    for (const id of queue) {
      const result = results.get(id)
      if (result?.kind === 'done') outcome.uploaded.push(result.sound)
      if (result?.kind === 'invalid') invalid ??= { id, target: result.field }
      if (result?.kind === 'failed' || result?.kind === 'full') failed ??= { id, target: 'problem' }
    }
    outcome.focus = invalid ?? failed ?? (onlyId === undefined ? null : { id: onlyId, target: 'status' })
    outcome.complete = items.value.every(item => item.stage === 'done')
    return outcome
  }

  /**
   * Cancela el envío en curso: no empieza más filas y aborta las subidas a medias (liberan su reserva y quedan listas
   * para enviarse otra vez). Las que ya habían llegado al bucket terminan de guardarse.
   */
  function cancel() {
    if (!busy.value || cancelled) return
    cancelled = true
    canceling.value = true
    for (const xhr of [...requests.values()]) xhr.abort()
  }

  onScopeDispose(() => {
    disposed = true
    // Un PUT a medias no sigue subiendo (hasta 250 MB) solo para acabar en la papelera.
    for (const xhr of [...requests.values()]) xhr.abort()
    // Un registro en curso decide al terminar si el archivo se conserva.
    for (const item of items.value) {
      if (item.stage !== 'saving') discardUploaded(item.id)
    }
  })

  /** La persona escribió en la categoría de la fila: deja de copiar la de la primera. */
  function editCategory(id: number) {
    const item = find(id)
    if (item && item !== items.value[0]) item.categoryEdited = true
  }

  // La categoría de la primera fila aparece en las demás que la persona no ha tocado. Solo mientras se edita (no durante
  // un envío, cuando el servidor reescribe la ortografía guardada) y nunca en una fila ya guardada.
  watch(() => items.value[0]?.fields.category, (category) => {
    if (busy.value || category === undefined) return
    for (const item of items.value.slice(1)) {
      if (!item.categoryEdited && item.stage !== 'done') item.fields.category = category
    }
  })

  return { items, busy, canceling, notice, canSubmit, listFull, add, remove, clear, submit, cancel, editCategory }
}
