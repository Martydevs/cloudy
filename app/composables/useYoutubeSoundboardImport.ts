// «Mover a soundboard»: el audio de un video de YouTube pasa a ser un sonido del panel (el video sigue en YouTube). Nada
// pasa por el servidor de Cloudy: 1) trabajo `mp3` en el servicio de descargas y sondeo; 2) el navegador baja el archivo
// (tope de 100 MB); 3) lo mide y lo revisa con la regla del panel antes de subir nada; 4) lo sube a la carpeta
// «Soundboard» con el flujo de subidas de siempre (`complete` anota el origen YouTube); 5) lo registra como sonido.
// Los pasos 1 y 2 son los de «Guardar en el drive» (`~/utils/youtube-transfer`); el registro y el descarte son los de
// «Subir sonidos»: un registro cuya respuesta se perdió pudo haberse guardado, así que «Reintentar» solo vuelve a
// registrar (el servidor devuelve el sonido que ya existe) y «Descartar» le pregunta al servidor, que manda el audio a la
// papelera solo si ningún sonido lo usa. El navegador nunca borra ese archivo por su cuenta.
// El estado vive en `useState` (sobrevive a la navegación, no a la recarga: por eso el aviso al salir de la pestaña) y lo
// muestran el diálogo, `YoutubeVideoMeta` y la bandeja. Cola propia, de una en una: cada audio se carga entero.
import { FetchError } from 'ofetch'
import type { FileItem, Sound, SoundboardFolder, SoundUploadDiscard, UploadTicket } from '#shared/types/api'
import { YOUTUBE_IMPORT_REQUEST_MS } from '#shared/constants/youtube'
import { sanitizeFileName } from '#shared/validation/files'
import { SOUND_FILE_PROBLEM_MESSAGES, soundFileProblem } from '#shared/validation/soundboard'
import {
  downloadYoutubeFile,
  prepareYoutubeJob,
  releaseYoutubeJob,
  TransferCancelled,
  TransferError,
  transferRequester,
  watchdog,
  withSignal,
} from '~/utils/youtube-transfer'
import type { JobTrack, TransferTexts } from '~/utils/youtube-transfer'

export type SoundboardImportStage = 'queued' | 'preparing' | 'downloading' | 'measuring' | 'uploading' | 'saving' | 'done' | 'error'

export interface SoundboardImport {
  videoId: string
  title: string
  /** Nombre y categoría confirmados en el diálogo; al terminar, los que guardó el servidor. */
  name: string
  category: string
  stage: SoundboardImportStage
  /** 0–100 de la etapa en curso. */
  progress: number
  /** El motivo, en español, si falló. */
  message: string | null
  /** El sonido creado, para enlazarlo. */
  soundId: string | null
  /** Qué repite «Reintentar»: todo el traslado, solo el registro (el audio ya está subido) o nada (cambió la sesión). */
  retry: 'all' | 'register' | null
}

const STATE_KEY = 'youtube-soundboard-imports'
const RUNNING: readonly SoundboardImportStage[] = ['preparing', 'downloading', 'measuring', 'uploading', 'saving']
const CANCELLABLE: readonly SoundboardImportStage[] = ['queued', 'preparing', 'downloading', 'measuring', 'uploading']

const isActive = (stage: SoundboardImportStage) => stage !== 'done' && stage !== 'error'
const canCancel = (stage: SoundboardImportStage) => CANCELLABLE.includes(stage)

/** Cómo abortar el traslado en curso de cada video (no es serializable: no cabe en `useState`). */
const aborters = new Map<string, AbortController>()
/** El audio ya subido de cada video cuyo sonido aún no se registró. */
const pending = new Map<string, { fileId: string, durationMs: number }>()

// Recargar o cerrar la pestaña corta el traslado (el audio vive en la memoria del navegador): el navegador pregunta
// antes, y solo mientras haya uno en curso.
let guarded = false
const warnBeforeLeaving = (event: BeforeUnloadEvent) => event.preventDefault()
function syncLeaveGuard(active: boolean) {
  if (!import.meta.client || active === guarded) return
  guarded = active
  if (active) window.addEventListener('beforeunload', warnBeforeLeaving)
  else window.removeEventListener('beforeunload', warnBeforeLeaving)
}

const statusOf = (error: unknown) => (error instanceof TransferError ? error.status : error instanceof FetchError ? error.response?.status : undefined)
const sessionLost = (error: unknown) => [401, 403].includes(statusOf(error) ?? 0)

export function useYoutubeSoundboardImport() {
  const imports = useState<Record<string, SoundboardImport>>(STATE_KEY, () => ({}))
  const api = useApi()
  const toast = useToast()
  const m = messages.youtube.soundboard
  const texts: TransferTexts = {
    jobFailed: messages.youtube.drive.jobFailed,
    timeout: messages.youtube.drive.timeout,
    stalled: messages.youtube.drive.stalled,
    downloadFailed: messages.youtube.drive.downloadFailed,
    tooLarge: m.tooLarge,
  }

  function write(next: Record<string, SoundboardImport>) {
    imports.value = next
    syncLeaveGuard(Object.values(next).some(item => isActive(item.stage)))
  }

  function patch(videoId: string, changes: Partial<SoundboardImport>) {
    const current = imports.value[videoId]
    if (current) write({ ...imports.value, [videoId]: { ...current, ...changes } })
  }

  function remove(videoId: string) {
    const { [videoId]: _removed, ...rest } = imports.value
    write(rest)
  }

  function fail(videoId: string, message: string, retry: SoundboardImport['retry']) {
    patch(videoId, { stage: 'error', message, retry })
    toast.error(message)
  }

  /**
   * Descarta el audio subido de un video que no llegó a ser sonido (nunca bloquea). Si el servidor responde que sí es un
   * sonido (su registro se guardó y solo se perdió la respuesta), se conserva y se avisa.
   */
  function discardPending(videoId: string, name: string) {
    const held = pending.get(videoId)
    pending.delete(videoId)
    if (!held) return
    api<SoundUploadDiscard>('/api/soundboard/sonidos/descartar', { method: 'POST', body: { fileId: held.fileId } })
      .then((result) => {
        if (!result.registered) return
        toast.info(messages.soundboard.uploadDialog.keptAfterAll(name), { action: { label: m.open, to: '/soundboard' } })
        return refreshNuxtData(SOUNDS_KEY)
      })
      .catch(() => {})
  }

  /** Sube el audio a la carpeta «Soundboard» y lo publica; devuelve el id del archivo. Sin reservas a medias si falla. */
  async function upload(videoId: string, file: File, controller: AbortController): Promise<string> {
    const { signal } = controller
    patch(videoId, { stage: 'uploading', progress: 0 })
    const request = transferRequester(api, signal)
    const { folderId } = await request<SoundboardFolder>('/api/soundboard/carpeta', { method: 'POST' })
    const ticket = await request<UploadTicket>('/api/uploads', {
      method: 'POST',
      body: { folderId, name: file.name, size: file.size, mimeType: file.type, withThumbnail: false },
    })
    const stall = watchdog(controller, texts.stalled)
    stall.kick()
    try {
      await withSignal(putWithProgress(ticket.uploadUrl, file, ticket.headers, (ratio) => {
        stall.kick()
        patch(videoId, { progress: Math.min(99, Math.round(ratio * 100)) })
      }, (xhr) => {
        signal.addEventListener('abort', () => xhr.abort(), { once: true })
      }), signal)
      stall.stop()
      // Ya subido: desde aquí no se cancela (el sonido termina de guardarse).
      aborters.delete(videoId)
      patch(videoId, { stage: 'saving', progress: 100 })
      await api<FileItem>(`/api/uploads/${ticket.fileId}/complete`, {
        method: 'POST',
        body: { source: { videoId, format: 'mp3' } },
        timeout: YOUTUBE_IMPORT_REQUEST_MS,
      })
      return ticket.fileId
    }
    catch (error) {
      api(`/api/uploads/${ticket.fileId}`, { method: 'DELETE' }).catch(() => {})
      throw signal.aborted ? signal.reason : error
    }
    finally {
      stall.stop()
    }
  }

  /** Registra como sonido el audio ya subido de `videoId`. No lanza: deja el resultado en el estado. */
  async function register(videoId: string) {
    const item = imports.value[videoId]
    const held = pending.get(videoId)
    if (!item || !held) return
    patch(videoId, { stage: 'saving', progress: 100, message: null, retry: null })
    try {
      const sound = await api<Sound>('/api/soundboard/sonidos', {
        method: 'POST',
        body: { fileId: held.fileId, name: item.name, category: item.category, durationMs: held.durationMs },
        timeout: YOUTUBE_IMPORT_REQUEST_MS,
      })
      pending.delete(videoId)
      // La ortografía que guardó el servidor (la categoría puede ser la de una existente).
      patch(videoId, { stage: 'done', name: sound.name, category: sound.category, soundId: sound.id })
      toast.success(m.done(sound.name), { action: { label: m.open, to: `/soundboard/${sound.id}` } })
      // Si la lista del panel está cargada (la persona navegó allí mientras tanto), que muestre el sonido nuevo.
      void refreshNuxtData(SOUNDS_KEY)
    }
    catch (error) {
      if (sessionLost(error)) return fail(videoId, messages.common.sessionChanged, null)
      const code = (error as { data?: { data?: { code?: string } } }).data?.data?.code
      if (code === 'sound_invalid' || code === 'soundboard_full') {
        // El servidor ya dijo que ese audio no será un sonido: no se deja en la carpeta.
        discardPending(videoId, item.name)
        return fail(videoId, serverMessage(error, m.registerFailed), 'all')
      }
      // Sin código (red, tiempo agotado, 5xx) no se sabe si se guardó: el archivo se conserva para registrar otra vez.
      fail(videoId, serverMessage(error, m.registerFailed), 'register')
    }
  }

  /** Corre un traslado ya en `preparing` hasta que termina, falla o se cancela. */
  async function run(item: SoundboardImport) {
    const { videoId } = item
    const controller = new AbortController()
    const { signal } = controller
    aborters.set(videoId, controller)
    const track: JobTrack = { job: null }
    try {
      const job = await prepareYoutubeJob(api, { videoId, format: 'mp3' }, {
        signal,
        track,
        onProgress: progress => patch(videoId, { progress }),
        texts,
      })
      const blob = await downloadYoutubeFile(job, controller, {
        onStart: () => patch(videoId, { stage: 'downloading', progress: 0 }),
        onProgress: progress => patch(videoId, { progress }),
        texts,
      })
      releaseYoutubeJob(api, track)
      const file = new File([blob], sanitizeFileName(`${item.name}.mp3`), { type: 'audio/mpeg' })
      patch(videoId, { stage: 'measuring', progress: 0 })
      const durationMs = await measureAudioDuration(file, undefined, signal)
      if (signal.aborted) throw signal.reason
      if (durationMs === null) throw new TransferError(m.unreadable)
      const problem = soundFileProblem(file, durationMs)
      // Con el tope de 100 MB ya aplicado, «tamaño» solo puede ser un archivo vacío: tampoco se pudo leer.
      if (problem) throw new TransferError(problem === 'duration' || problem === 'instantSize' ? SOUND_FILE_PROBLEM_MESSAGES[problem] : m.unreadable)
      pending.set(videoId, { fileId: await upload(videoId, file, controller), durationMs })
      await register(videoId)
    }
    catch (error) {
      if (error instanceof TransferCancelled) {
        remove(videoId)
        toast.info(m.cancelled)
      }
      else if (sessionLost(error)) {
        fail(videoId, messages.common.sessionChanged, null)
      }
      else {
        fail(videoId, error instanceof TransferError ? error.message : serverMessage(error, m.failed, { 422: messages.files.invalidContent }), 'all')
      }
    }
    finally {
      releaseYoutubeJob(api, track)
      aborters.delete(videoId)
    }
  }

  /** La cola vive en el propio estado: arranca el siguiente «en cola» si ninguno está corriendo. */
  function pump() {
    const all = Object.values(imports.value)
    if (all.some(item => RUNNING.includes(item.stage))) return
    const next = all.find(item => item.stage === 'queued')
    if (!next) return
    patch(next.videoId, { stage: 'preparing', progress: 0 })
    void run(next).finally(pump)
  }

  /**
   * Empieza a mover el audio de `video` al panel con el nombre y la categoría confirmados. `false` si ese video ya tiene
   * un traslado en curso (un segundo clic no hace nada).
   */
  function start(video: { videoId: string, title: string }, sound: { name: string, category: string }): boolean {
    const { videoId, title } = video
    const current = imports.value[videoId]
    if (current && isActive(current.stage)) return false
    // Un intento anterior que dejó su audio subido: se descarta antes de empezar otro.
    if (current) discardPending(videoId, current.name)
    write({
      ...imports.value,
      [videoId]: { videoId, title, name: sound.name.trim(), category: sound.category, stage: 'queued', progress: 0, message: null, soundId: null, retry: null },
    })
    pump()
    return true
  }

  /** Cancela un traslado: en cola sale de la cola; en curso se aborta. Con el audio ya subido («Guardando») no se puede. */
  function cancel(videoId: string) {
    const current = imports.value[videoId]
    if (!current || !canCancel(current.stage)) return
    if (current.stage === 'queued') {
      remove(videoId)
      toast.info(m.cancelled)
      return
    }
    aborters.get(videoId)?.abort(new TransferCancelled())
  }

  /** «Reintentar» de un traslado fallido: solo el registro si el audio ya está subido; si no, todo de nuevo. */
  function retry(videoId: string) {
    const current = imports.value[videoId]
    if (current?.stage !== 'error' || !current.retry) return
    if (current.retry === 'register' && pending.has(videoId)) {
      void register(videoId).finally(pump)
      return
    }
    patch(videoId, { stage: 'queued', progress: 0, message: null, retry: null })
    pump()
  }

  /** «Descartar»: quita un traslado terminado o fallido; si dejó un audio subido sin sonido, el servidor decide. */
  function dismiss(videoId: string) {
    const current = imports.value[videoId]
    if (!current || isActive(current.stage)) return
    discardPending(videoId, current.name)
    remove(videoId)
  }

  const list = computed(() => Object.values(imports.value))

  return {
    imports,
    start,
    cancel,
    retry,
    dismiss,
    /** Traslados en orden de inicio, para la bandeja. */
    list,
    hasImports: computed(() => list.value.length > 0),
    hasActive: computed(() => list.value.some(item => isActive(item.stage))),
    /** El traslado de un video, si hay uno. */
    of: (videoId: string): SoundboardImport | null => imports.value[videoId] ?? null,
    isActive,
    canCancel,
  }
}
