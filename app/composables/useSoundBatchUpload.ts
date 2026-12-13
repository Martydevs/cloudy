// Lote de «Subir sonidos»: la lógica sin interfaz del diálogo (`SoundUploadDialog` decide cómo mostrar `items`).
// Cada audio es una fila con su nombre, categoría, revisión, progreso y resultado. Las filas se suben en paralelo (hasta
// `SOUND_UPLOAD_CONCURRENCY` a la vez) por el flujo de siempre (carpeta «Soundboard», una vez por envío → ticket → PUT
// directo → `complete` con `source: 'soundboard'`) y se registran de una en una. Una fila que falla no detiene a las
// demás, salvo `soundboard_full`, que detiene el lote: las que faltan se subirían solo para que el servidor las rechace y
// terminar en la papelera.
// Limpieza: una reserva a medias se libera; un audio subido sin sonido registrado se descarta al quitar la fila, cerrar el
// diálogo, salir de la página o si el servidor lo rechaza (si el registro sigue en curso, su resultado decide). Descartar
// nunca es borrar el archivo a ciegas: un registro cuya respuesta se perdió (red, tiempo agotado, 5xx) pudo haberse
// guardado, así que se le pide al servidor (`POST /api/soundboard/sonidos/descartar`), que manda el audio a la papelera
// solo si ningún sonido lo usa; si resulta que sí se guardó, se avisa y la lista de la página se vuelve a pedir. Por lo
// mismo, reintentar el registro es inofensivo: el servidor devuelve el sonido que ya existe para ese archivo.
// Detener un envío (`cancel`, salir de la página o el panel lleno): no empieza más filas; las que esperan la lectura de su
// audio, la carpeta o la firma se sueltan sin subir nada (su reserva se libera); cancelar o salir además aborta los PUT en
// curso, que vuelven a quedar listos para enviarse. Un audio que ya había llegado al bucket termina de guardarse.
import {
  SOUNDBOARD_MESSAGES,
  SOUND_MEASURE_CONCURRENCY,
  SOUND_UPLOAD_CONCURRENCY,
  SOUND_NAME_MAX,
  SOUND_UPLOAD_BATCH_MAX,
} from '#shared/constants/soundboard'
import { getExtension } from '#shared/constants/files'
import type { FileItem, Sound, SoundboardFolder, SoundUploadDiscard, UploadTicket } from '#shared/types/api'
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
  /** `file-error`: el archivo no sirve (no es un campo: el foco va a su mensaje). */
  target: 'name' | 'category' | 'file-error' | 'problem' | 'status'
}

/** Lo que detiene un envío para todas sus filas: se consulta después de cada espera y `signal` suelta a las que esperan. */
interface SubmitControl {
  halted: () => boolean
  signal: Promise<void>
}

type RowResult = { kind: 'done', sound: Sound } | { kind: 'invalid', field: 'name' | 'category' | 'file-error' } | { kind: 'failed' } | { kind: 'full' } | { kind: 'gone' } | { kind: 'canceled' }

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
  /** Suelta a las filas del envío en curso que esperan algo (la lectura de su audio, la carpeta o la firma). */
  let releaseWaiting: (() => void) | null = null

  const find = (id: number) => items.value.find(item => item.id === id)

  // Cada lectura de duración abre un `<audio>`: unas pocas a la vez, el resto espera turno (un lugar libre pasa directo
  // al siguiente en espera, así nunca hay más de las permitidas).
  let measuring = 0
  const waiting: (() => void)[] = []
  /** Las lecturas en curso, para soltar su `<audio>` al quitar la fila o salir. */
  const probes = new Map<number, AbortController>()
  async function measure(id: number, file: File): Promise<number | null> {
    if (measuring < SOUND_MEASURE_CONCURRENCY) measuring++
    else await new Promise<void>(resolve => waiting.push(resolve))
    try {
      // La fila se quitó (o se salió de la página) mientras esperaba turno: no abre ningún `<audio>` y pasa su lugar.
      if (disposed || !files.has(id)) return null
      const probe = new AbortController()
      probes.set(id, probe)
      return await measureAudioDuration(file, undefined, probe.signal)
    }
    finally {
      probes.delete(id)
      const next = waiting.shift()
      if (next) next()
      else measuring--
    }
  }

  async function inspect(id: number, file: File) {
    const early = soundFileProblem(file)
    const duration = early ? null : await measure(id, file)
    const item = find(id)
    if (!item || disposed) return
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

  /**
   * Descarta el audio subido de una fila que no llegó a ser sonido (nunca bloquea). El servidor lo manda a la papelera
   * solo si ningún sonido lo usa. Si responde que sí es un sonido (su registro se guardó y solo se perdió la respuesta), se
   * conserva: se avisa y la lista de la página se vuelve a pedir, así aparece una sola vez.
   */
  function discardUploaded(id: number) {
    const fileId = uploaded.get(id)
    uploaded.delete(id)
    if (!fileId) return
    const name = find(id)?.fields.name.trim() ?? ''
    api<SoundUploadDiscard>('/api/soundboard/sonidos/descartar', { method: 'POST', body: { fileId } })
      .then((result) => {
        if (!result.registered) return
        toast.info(m.keptAfterAll(name))
        return refreshNuxtData(SOUNDS_KEY)
      })
      .catch(() => {})
  }

  function forget(id: number) {
    discardUploaded(id)
    files.delete(id)
    inspections.delete(id)
    probes.get(id)?.abort()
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

  /** Libera la reserva de una subida que no llegó a completarse (nunca bloquea). */
  function releaseTicket(fileId: string) {
    api(`/api/uploads/${fileId}`, { method: 'DELETE' }).catch(() => {})
  }

  /**
   * Espera una petición del envío sin quedar atada a ella: si el envío se detiene antes de que responda, deja de esperar
   * (`UploadAbort`) y `late` recibe la respuesta cuando por fin llegue, para deshacer lo que haya reservado. La petición
   * no se aborta: el servidor pudo haberla atendido ya, y solo con su respuesta se sabe qué liberar.
   */
  async function unlessStopped<T>(request: Promise<T>, control: SubmitControl, late?: (value: T) => void): Promise<T> {
    const STOPPED = Symbol('stopped')
    const first = await Promise.race([request, control.signal.then(() => STOPPED)])
    if (first !== STOPPED && !control.halted()) return first as T
    // Un fallo tardío no deja nada que deshacer.
    request.then(late, () => {})
    throw new UploadAbort()
  }

  /**
   * Sube el audio a la carpeta del envío y devuelve el id del archivo; si falla a medias, libera la reserva. El envío se
   * puede detener durante cualquiera de las esperas (carpeta, firma): la fila se suelta en ese momento, sin esperar la
   * respuesta, y nunca empieza un PUT de un envío detenido. Una carpeta que llega tarde no pide ninguna firma; una firma
   * que llega tarde libera su reserva (una sola vez).
   */
  async function upload(item: SoundUploadItem, file: File, name: string, folder: () => Promise<string>, control: SubmitControl): Promise<string> {
    if (control.halted()) throw new UploadAbort()
    item.stage = 'uploading'
    item.progress = 0
    const folderId = await unlessStopped(folder(), control)
    const ticket = await unlessStopped(api<UploadTicket>('/api/uploads', {
      method: 'POST',
      body: { folderId, name: `${name}.${getExtension(file.name)}`, size: file.size, mimeType: file.type, withThumbnail: false },
    }), control, late => releaseTicket(late.fileId))
    try {
      await putWithProgress(ticket.uploadUrl, file, ticket.headers, (ratio) => {
        item.progress = Math.min(99, Math.round(ratio * 100))
      }, xhr => requests.set(item.id, xhr)).finally(() => requests.delete(item.id))
      await api<FileItem>(`/api/uploads/${ticket.fileId}/complete`, { method: 'POST', body: { source: 'soundboard' } })
      return ticket.fileId
    }
    catch (error) {
      releaseTicket(ticket.fileId)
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
      // Sin código (red, tiempo agotado, 5xx) no se sabe si se guardó: el id del archivo se conserva para reintentar (el
      // servidor devuelve el sonido si ya existía) y, si la fila se abandona, el descarte pregunta antes de borrar.
      if (disposed || code === 'sound_invalid' || code === 'soundboard_full') discardUploaded(id)
      return code === 'soundboard_full' ? { kind: 'full' } : { kind: 'failed' }
    }
  }

  /**
   * Revisa, sube y registra una fila. Su lugar de subida se libera al registrarse (una petición corta): así, antes de
   * empezar otra fila ya se sabe si el panel se llenó y no se sube un audio que el servidor rechazaría.
   */
  async function submitOne(id: number, folder: () => Promise<string>, control: SubmitControl): Promise<RowResult> {
    // La lectura del audio puede tardar (o no terminar nunca): detener el envío suelta a la fila sin esperarla.
    await Promise.race([inspections.get(id), control.signal])
    const item = find(id)
    const file = files.get(id)
    if (disposed || !item || !file) return { kind: 'gone' }
    if (control.halted()) return { kind: 'canceled' }
    // El archivo resultó no servir (no se pudo leer, dura o pesa de más): es un error del archivo, no de sus campos.
    if (item.fileError || item.durationMs === null) return { kind: 'invalid', field: 'file-error' }
    item.attempt++
    const parsed = soundUploadSchema.safeParse(item.fields)
    if (!parsed.success) {
      const fields = parsed.error.issues.map(issue => issue.path[0])
      return { kind: 'invalid', field: fields.includes('name') ? 'name' : 'category' }
    }

    item.problem = ''
    const name = parsed.data.name.trim()
    if (!uploaded.has(id)) {
      try {
        uploaded.set(id, await upload(item, file, name, folder, control))
      }
      catch (error) {
        if (error instanceof UploadAbort) {
          // Cancelada o detenida antes de subir: la fila queda como antes de enviarla.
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
   * vez, en el orden de la lista, y los registros de uno en uno. Con el panel lleno no empieza ninguna fila más ni ningún
   * PUT nuevo: las filas que aún esperaban la lectura de su audio, la carpeta o la firma se sueltan (las que ya subían
   * terminan e intentan registrarse: el servidor decide). El foco va al primer campo o archivo inválido, si no al primer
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
    const control: SubmitControl = {
      halted: () => stopped() || full,
      signal: new Promise<void>((resolve) => {
        releaseWaiting = resolve
      }),
    }
    async function worker() {
      while (!control.halted() && next < queue.length) {
        const id = queue[next++]!
        const result = await submitOne(id, folder, control)
        results.set(id, result)
        if (result.kind === 'full') {
          full = true
          releaseWaiting?.()
        }
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(SOUND_UPLOAD_CONCURRENCY, queue.length) }, worker))
    }
    finally {
      busy.value = false
      canceling.value = false
      releaseWaiting = null
    }
    if (disposed) return outcome
    outcome.canceled = cancelled
    // Con el panel lleno quedaron audios sin subir: los que nunca empezaron y los que se soltaron antes de su PUT.
    const heldBack = next < queue.length || queue.some(id => results.get(id)?.kind === 'canceled')
    if (full && heldBack) notice.value = m.stopped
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
   * Cancela el envío en curso: no empieza más filas, suelta a las que esperan la lectura de su audio, la carpeta o la
   * firma (sin esperar esas respuestas: si llegan después, la carpeta no pide firma y la firma libera su reserva) y aborta las subidas
   * a medias (liberan su reserva y quedan listas para enviarse otra vez). Las que ya habían llegado al bucket terminan de
   * guardarse.
   */
  function cancel() {
    if (!busy.value || cancelled) return
    cancelled = true
    canceling.value = true
    releaseWaiting?.()
    for (const xhr of requests.values()) xhr.abort()
  }

  onScopeDispose(() => {
    disposed = true
    releaseWaiting?.()
    // Las lecturas en curso sueltan su `<audio>`; las que esperaban turno ya no abren ninguno.
    for (const probe of probes.values()) probe.abort()
    // Un PUT a medias no sigue subiendo (hasta 250 MB) solo para acabar en la papelera.
    for (const xhr of requests.values()) xhr.abort()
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
