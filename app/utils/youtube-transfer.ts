// Los pasos que comparten «Guardar en el drive» y «Mover a soundboard»: pedir el archivo de un video al servicio de
// descargas (crear el trabajo y sondearlo), bajarlo en el navegador del enlace firmado (con el tope de 100 MB y el corte
// por falta de avance) y liberar el trabajo. La subida no vive aquí: cada destino sube y limpia a su manera.
// Nada se queda colgado: cada petición tiene su tope y todo se corta con el `AbortSignal` de quien llama.
import { FetchError } from 'ofetch'
import type { YoutubeFormat, YoutubeJob } from '#shared/types/api'
import { MAX_FILE_SIZE } from '#shared/constants/files'
import { YOUTUBE_IMPORT_REQUEST_MS, YOUTUBE_IMPORT_STALL_MS, YOUTUBE_JOB_POLL_MS } from '#shared/constants/youtube'
import { serverMessage } from './api-error'
import { messages } from './messages'
import { serviceFailureMessage } from './youtube'

/** Un error con el texto que se le muestra a la persona. */
export class TransferError extends Error {
  /** El estado HTTP que respondió la API de Cloudy, si el fallo vino de ahí (un 401/403 es la sesión, no el video). */
  status?: number
}
/** La persona canceló: no es un fallo, no se avisa como tal. */
export class TransferCancelled extends TransferError {}

/** El trabajo del servicio que el traslado tiene abierto, para liberarlo. */
export interface JobTrack { job: Pick<YoutubeJob, 'jobId'> | null }

/** Los textos de cada fallo: cada destino dice los suyos. */
export interface TransferTexts {
  jobFailed: string
  timeout: string
  stalled: string
  downloadFailed: string
  tooLarge: (size: string) => string
}

type Api = typeof $fetch

/** Espera máxima por la conversión del servicio (el archivo vive 30 min allí). */
const MAX_WAIT_MS = 10 * 60_000

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

/** Se rechaza con el motivo de `signal` en cuanto se aborta, aunque lo esperado (un `fetch`, una petición) no lo haga. */
export function withSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason)
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason)
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

/** Aborta `controller` si pasan `YOUTUBE_IMPORT_STALL_MS` sin que se llame a `kick` (señal de avance). */
export function watchdog(controller: AbortController, message: string) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const kick = () => {
    clearTimeout(timer)
    timer = setTimeout(() => controller.abort(new TransferError(message)), YOUTUBE_IMPORT_STALL_MS)
  }
  return { kick, stop: () => clearTimeout(timer) }
}

/** Petición a la API con tope de tiempo que se corta al cancelar o al abortarse el traslado. */
export const transferRequester = (api: Api, signal: AbortSignal) =>
  <T>(url: string, options: { method?: 'POST', body?: Record<string, unknown>, query?: Record<string, string> } = {}) =>
    withSignal(api<T>(url, { ...options, signal, timeout: YOUTUBE_IMPORT_REQUEST_MS }) as Promise<T>, signal)

/**
 * Crea el trabajo y espera a que el servicio termine el archivo; deja el trabajo en curso en `track` para liberarlo si
 * algo falla.
 */
export async function prepareYoutubeJob(
  api: Api,
  video: { videoId: string, format: YoutubeFormat },
  options: { signal: AbortSignal, track: JobTrack, onProgress: (progress: number) => void, texts: TransferTexts },
): Promise<YoutubeJob> {
  const { signal, track, onProgress, texts } = options
  const request = transferRequester(api, signal)
  let job: YoutubeJob
  try {
    job = await request<YoutubeJob>('/api/youtube/jobs', { method: 'POST', body: { videoIds: [video.videoId], format: video.format } })
    track.job = job
  }
  catch (error) {
    if (signal.aborted) throw signal.reason
    const status = error instanceof FetchError ? error.response?.status : 0
    // El servicio no pudo con el video (502): se dice la causa. `serverMessage` solo toma el texto del servidor en un 4xx.
    const fallback = serviceFailureMessage(error) ?? texts.jobFailed
    const failure = new TransferError(status === 503 ? messages.youtube.service.waking : serverMessage(error, fallback, { 429: messages.youtube.service.busy }))
    failure.status = status || undefined
    throw failure
  }

  const deadline = Date.now() + MAX_WAIT_MS
  while (job.status !== 'done') {
    // Fallo definitivo: la causa del video si el servicio la dio (privado, bloqueo anti-robots…).
    if (job.status === 'failed' || job.status === 'expired') throw new TransferError(job.items.find(item => item.error)?.error?.message ?? texts.jobFailed)
    if (Date.now() > deadline) throw new TransferError(texts.timeout)
    onProgress(job.progress)
    await withSignal(sleep(YOUTUBE_JOB_POLL_MS), signal)
    try {
      job = await request<YoutubeJob>(`/api/youtube/jobs/${job.jobId}`)
    }
    catch (error) {
      if (signal.aborted) throw signal.reason
      // El servicio olvidó el trabajo: no hay nada que esperar. Otro fallo (red, 502, tope de tiempo) se reintenta en el siguiente sondeo.
      if (error instanceof FetchError && error.response?.status === 404) throw new TransferError(texts.jobFailed)
    }
  }
  return job
}

/** Baja el archivo del enlace firmado (el servicio admite el origen de Cloudy) con su avance. */
export async function downloadYoutubeFile(
  job: YoutubeJob,
  controller: AbortController,
  options: { onStart: () => void, onProgress: (progress: number) => void, texts: TransferTexts },
): Promise<Blob> {
  const { onStart, onProgress, texts } = options
  const tooLarge = (bytes: number) => new TransferError(texts.tooLarge(formatBytes(bytes)))
  if (!job.downloadUrl) throw new TransferError(texts.jobFailed)
  if (job.sizeBytes && job.sizeBytes > MAX_FILE_SIZE) throw tooLarge(job.sizeBytes)
  const { signal } = controller
  onStart()
  const stall = watchdog(controller, texts.stalled)
  stall.kick()
  try {
    const response = await withSignal(fetch(job.downloadUrl, { signal }), signal).catch(() => {
      if (signal.aborted) throw signal.reason
      return null
    })
    if (!response?.ok) throw new TransferError(texts.downloadFailed)
    const total = Number(response.headers.get('content-length')) || job.sizeBytes || 0
    if (total > MAX_FILE_SIZE) throw tooLarge(total)
    const reader = response.body?.getReader()
    if (!reader) return await withSignal(response.blob(), signal)
    const chunks: Uint8Array<ArrayBuffer>[] = []
    let received = 0
    try {
      for (;;) {
        const { done, value } = await withSignal(reader.read(), signal)
        if (done) break
        stall.kick()
        chunks.push(value as Uint8Array<ArrayBuffer>)
        received += value.byteLength
        if (received > MAX_FILE_SIZE) throw tooLarge(received)
        if (total) onProgress(Math.min(99, Math.round((received / total) * 100)))
      }
    }
    catch (error) {
      reader.cancel().catch(() => {})
      throw error
    }
    return new Blob(chunks)
  }
  catch (error) {
    if (signal.aborted) throw signal.reason
    throw error instanceof TransferError ? error : new TransferError(texts.downloadFailed)
  }
  finally {
    stall.stop()
  }
}

/** El archivo ya está en el navegador (o el traslado terminó): el del servicio no hace falta ni debe ocupar su instancia. */
export function releaseYoutubeJob(api: Api, track: JobTrack) {
  if (!track.job) return
  api(`/api/youtube/jobs/${track.job.jobId}`, { method: 'DELETE' }).catch(() => {})
  track.job = null
}
