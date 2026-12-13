// Los pasos compartidos de «Guardar en el drive» y «Mover a soundboard» (`app/utils/youtube-transfer.ts`): pedir el
// archivo al servicio (crear y sondear el trabajo), bajarlo con el tope de tamaño y el corte por falta de avance, y
// liberar el trabajo. Cada destino pasa sus textos; aquí van unos de prueba para ver cuál sale.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { YoutubeJob } from '#shared/types/api'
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
import type { JobTrack } from '~/utils/youtube-transfer'
import { calls, failWith, flush, mockApi, resetCalls } from './helpers/api'

vi.mock('#shared/constants/files', async importOriginal => ({ ...await importOriginal<object>(), MAX_FILE_SIZE: 10 }))
vi.mock('#shared/constants/youtube', async importOriginal => ({ ...await importOriginal<object>(), YOUTUBE_JOB_POLL_MS: 1, YOUTUBE_IMPORT_STALL_MS: 60 }))

const JOB = 'b'.repeat(32)
const URL_FILE = `https://svc.test/api/jobs/${JOB}/file`
const TEXTS = {
  jobFailed: 'trabajo falló',
  timeout: 'tardó demasiado',
  stalled: 'sin respuesta',
  downloadFailed: 'no se pudo bajar',
  tooLarge: (size: string) => `pesa ${size}`,
}

const job = (changes: Partial<YoutubeJob> = {}): YoutubeJob => ({
  jobId: JOB, status: 'queued', format: 'mp3', progress: 0, items: [], downloadUrl: null, filename: null, sizeBytes: null, expiresAt: null, ...changes,
})
const ready = (changes: Partial<YoutubeJob> = {}) => job({ status: 'done', progress: 100, downloadUrl: URL_FILE, filename: 'a.mp3', sizeBytes: 6, ...changes })

function prepare(controller = new AbortController()) {
  const track: JobTrack = { job: null }
  const progress: number[] = []
  const promise = prepareYoutubeJob(useApi(), { videoId: 'okShortVid1', format: 'mp3' }, {
    signal: controller.signal, track, onProgress: value => progress.push(value), texts: TEXTS,
  })
  return { promise, track, progress, controller }
}

interface FakeResponse {
  chunks?: Uint8Array[]
  length?: string | null
  ok?: boolean
  reader?: boolean
  /** Tras entregar los trozos, la lectura no responde más. */
  hangs?: boolean
}
function stubFile({ chunks = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5, 6])], length = '6', ok = true, reader = true, hangs = false }: FakeResponse = {}) {
  const queue = [...chunks]
  const cancel = vi.fn(async () => {})
  const download = vi.fn(async () => ({
    ok,
    headers: { get: (name: string) => (name === 'content-length' ? length : null) },
    blob: async () => new Blob(chunks as BlobPart[]),
    body: reader
      ? {
          getReader: () => ({
            cancel,
            read: () => {
              const value = queue.shift()
              if (value) return Promise.resolve({ done: false, value })
              return hangs ? new Promise(() => {}) : Promise.resolve({ done: true, value: undefined })
            },
          }),
        }
      : null,
  }))
  vi.stubGlobal('fetch', download)
  return { download, cancel }
}

function fetchFile(source: YoutubeJob, controller = new AbortController()) {
  const progress: number[] = []
  const onStart = vi.fn()
  const promise = downloadYoutubeFile(source, controller, { onStart, onProgress: value => progress.push(value), texts: TEXTS })
  return { promise, progress, onStart, controller }
}

beforeEach(() => {
  resetCalls()
  mockApi('POST', '/api/youtube/jobs', ready())
  mockApi('GET', `/api/youtube/jobs/${JOB}`, ready())
  mockApi('DELETE', `/api/youtube/jobs/${JOB}`, null)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('withSignal · watchdog · transferRequester', () => {
  it('withSignal entrega el resultado, o rechaza con el motivo en cuanto se aborta (también si ya estaba abortado)', async () => {
    const controller = new AbortController()
    await expect(withSignal(Promise.resolve(7), controller.signal)).resolves.toBe(7)
    const pending = withSignal(new Promise(() => {}), controller.signal)
    controller.abort(new TransferCancelled())
    await expect(pending).rejects.toBeInstanceOf(TransferCancelled)
    await expect(withSignal(Promise.resolve(1), controller.signal)).rejects.toBeInstanceOf(TransferCancelled)
  })

  it('watchdog aborta con su texto si nadie avisa de avance, y no si se detiene', async () => {
    const stalled = new AbortController()
    watchdog(stalled, 'sin respuesta').kick()
    const stopped = new AbortController()
    const dog = watchdog(stopped, 'sin respuesta')
    dog.kick()
    dog.stop()
    await new Promise(resolve => setTimeout(resolve, 120))
    expect(stalled.signal.reason).toBeInstanceOf(TransferError)
    expect((stalled.signal.reason as Error).message).toBe('sin respuesta')
    expect(stopped.signal.aborted).toBe(false)
  })

  it('transferRequester corta la petición al abortar', async () => {
    mockApi('GET', '/api/youtube/jobs/lenta', () => new Promise(() => {}))
    const controller = new AbortController()
    const request = transferRequester(useApi(), controller.signal)<unknown>('/api/youtube/jobs/lenta')
    controller.abort(new TransferCancelled())
    await expect(request).rejects.toBeInstanceOf(TransferCancelled)
  })
})

describe('prepareYoutubeJob', () => {
  it('crea el trabajo con el formato pedido, lo sondea con su avance y lo deja anotado para liberarlo', async () => {
    let polls = 0
    mockApi('POST', '/api/youtube/jobs', job())
    mockApi('GET', `/api/youtube/jobs/${JOB}`, () => {
      polls++
      if (polls === 1) return job({ status: 'running', progress: 40 })
      // Un sondeo que falla de paso (502) se repite (ofetch lo reintenta una vez; si no, la siguiente vuelta).
      if (polls === 2) throw Object.assign(new Error('bad gateway'), { statusCode: 502 })
      return ready()
    })
    const { promise, track, progress } = prepare()
    await expect(promise).resolves.toMatchObject({ status: 'done', downloadUrl: URL_FILE })
    expect(calls.find(c => c.method === 'POST')!.body).toEqual({ videoIds: ['okShortVid1'], format: 'mp3' })
    expect(polls).toBe(3)
    expect(progress.slice(0, 2)).toEqual([0, 40])
    expect(track.job?.jobId).toBe(JOB)
  })

  it.each([
    ['el servicio dormido (503)', failWith(503), () => messages.youtube.service.waking],
    ['el servicio ocupado (429)', failWith(429), () => messages.youtube.service.busy],
    ['el bloqueo anti-robots (502 con causa)', failWith(502, { code: 'service_failed', cause: 'botCheck' }), () => messages.youtube.service.botCheck],
    ['otro fallo', failWith(500), () => TEXTS.jobFailed],
  ])('%s al crear el trabajo: falla con su texto y no deja trabajo que liberar', async (_name, impl, message) => {
    mockApi('POST', '/api/youtube/jobs', impl)
    const { promise, track } = prepare()
    await expect(promise).rejects.toThrow(message())
    await expect(promise).rejects.toBeInstanceOf(TransferError)
    expect(track.job).toBeNull()
  })

  it('un trabajo que falla dice la causa del video si el servicio la dio, y el texto general si no (o si expiró)', async () => {
    mockApi('POST', '/api/youtube/jobs', job({
      status: 'failed',
      items: [{ videoId: 'okShortVid1', title: null, status: 'failed', progress: 0, error: { code: 'private', message: 'Este video es privado.' }, actualHeight: null }],
    }))
    await expect(prepare().promise).rejects.toThrow('Este video es privado.')
    mockApi('POST', '/api/youtube/jobs', job({ status: 'failed' }))
    await expect(prepare().promise).rejects.toThrow(TEXTS.jobFailed)
    mockApi('POST', '/api/youtube/jobs', job({ status: 'expired' }))
    await expect(prepare().promise).rejects.toThrow(TEXTS.jobFailed)
  })

  it('un trabajo que el servicio olvidó (404) no se sigue esperando', async () => {
    mockApi('POST', '/api/youtube/jobs', job())
    mockApi('GET', `/api/youtube/jobs/${JOB}`, failWith(404, { code: 'expired' }))
    const { promise, track } = prepare()
    await expect(promise).rejects.toThrow(TEXTS.jobFailed)
    // Sigue anotado: quien llama lo libera.
    expect(track.job?.jobId).toBe(JOB)
  })

  it('un trabajo que tarda más del tope termina con el texto de la espera', async () => {
    let skew = 0
    vi.spyOn(Date, 'now').mockImplementation(() => performance.timeOrigin + performance.now() + skew)
    mockApi('POST', '/api/youtube/jobs', job())
    mockApi('GET', `/api/youtube/jobs/${JOB}`, () => {
      skew = 11 * 60_000
      return job({ status: 'running' })
    })
    await expect(prepare().promise).rejects.toThrow(TEXTS.timeout)
  })

  it('cancelar mientras crea o mientras sondea rechaza con el motivo de la señal', async () => {
    mockApi('POST', '/api/youtube/jobs', () => new Promise(() => {}))
    const creating = prepare()
    await flush()
    creating.controller.abort(new TransferCancelled())
    await expect(creating.promise).rejects.toBeInstanceOf(TransferCancelled)

    mockApi('POST', '/api/youtube/jobs', job())
    mockApi('GET', `/api/youtube/jobs/${JOB}`, () => new Promise(() => {}))
    const polling = prepare()
    await vi.waitFor(() => expect(calls.some(c => c.method === 'GET')).toBe(true))
    polling.controller.abort(new TransferCancelled())
    await expect(polling.promise).rejects.toBeInstanceOf(TransferCancelled)
    expect(polling.track.job?.jobId).toBe(JOB)
  })
})

describe('downloadYoutubeFile', () => {
  it('baja el archivo trozo a trozo y avisa del inicio y del avance', async () => {
    const { download } = stubFile()
    const { promise, progress, onStart } = fetchFile(ready())
    const blob = await promise
    expect(blob.size).toBe(6)
    expect(download).toHaveBeenCalledWith(URL_FILE, expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect(onStart).toHaveBeenCalledOnce()
    expect(progress).toEqual([50, 99])
  })

  it('sin tamaño conocido no inventa un avance; sin flujo usa el archivo completo', async () => {
    stubFile({ length: null })
    const unknown = fetchFile(ready({ sizeBytes: null }))
    expect((await unknown.promise).size).toBe(6)
    expect(unknown.progress).toEqual([])

    stubFile({ reader: false })
    expect((await fetchFile(ready()).promise).size).toBe(6)
  })

  it('sin enlace no hay nada que bajar', async () => {
    const { download } = stubFile()
    const { promise, onStart } = fetchFile(ready({ downloadUrl: null }))
    await expect(promise).rejects.toThrow(TEXTS.jobFailed)
    expect(download).not.toHaveBeenCalled()
    expect(onStart).not.toHaveBeenCalled()
  })

  it('más del tope se rechaza por el tamaño del trabajo (sin bajar nada), por el anunciado o al pasarlo mientras llega', async () => {
    const first = stubFile()
    await expect(fetchFile(ready({ sizeBytes: 11 })).promise).rejects.toThrow('pesa 11 B')
    expect(first.download).not.toHaveBeenCalled()

    stubFile({ length: '12' })
    await expect(fetchFile(ready({ sizeBytes: null })).promise).rejects.toThrow('pesa 12 B')

    const streamed = stubFile({ length: null, chunks: [new Uint8Array(6), new Uint8Array(6)] })
    await expect(fetchFile(ready({ sizeBytes: null })).promise).rejects.toThrow('pesa 12 B')
    // El lector se suelta: no se sigue bajando lo que no se va a usar.
    expect(streamed.cancel).toHaveBeenCalled()
  })

  it('la red caída o una respuesta con error fallan con el texto de la descarga', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    }))
    await expect(fetchFile(ready()).promise).rejects.toThrow(TEXTS.downloadFailed)
    stubFile({ ok: false })
    await expect(fetchFile(ready()).promise).rejects.toThrow(TEXTS.downloadFailed)
  })

  it('un corte a la mitad falla con el texto de la descarga y suelta el lector', async () => {
    const cancel = vi.fn(async () => {})
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      headers: { get: () => '6' },
      body: { getReader: () => ({ cancel, read: () => Promise.reject(new Error('reset')) }) },
    })))
    await expect(fetchFile(ready()).promise).rejects.toThrow(TEXTS.downloadFailed)
    expect(cancel).toHaveBeenCalled()
  })

  it('una descarga que deja de avanzar se aborta sola y suelta el lector', async () => {
    const { cancel } = stubFile({ chunks: [new Uint8Array([1, 2, 3])], hangs: true })
    const { promise, controller } = fetchFile(ready())
    await expect(promise).rejects.toThrow(TEXTS.stalled)
    expect(controller.signal.aborted).toBe(true)
    expect(cancel).toHaveBeenCalled()
  })

  it('cancelar a media descarga rechaza con el motivo y suelta el lector', async () => {
    const { cancel } = stubFile({ chunks: [new Uint8Array([1, 2, 3])], hangs: true })
    const { promise, controller, progress } = fetchFile(ready())
    await vi.waitFor(() => expect(progress).toEqual([50]))
    controller.abort(new TransferCancelled())
    await expect(promise).rejects.toBeInstanceOf(TransferCancelled)
    expect(cancel).toHaveBeenCalled()
  })

  it('cancelar antes de que el servicio responda rechaza con el motivo', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    const { promise, controller } = fetchFile(ready())
    controller.abort(new TransferCancelled())
    await expect(promise).rejects.toBeInstanceOf(TransferCancelled)
  })
})

describe('releaseYoutubeJob', () => {
  it('borra el trabajo del servicio una sola vez; sin trabajo no pide nada', async () => {
    const realFetch = globalThis.fetch
    vi.stubGlobal('fetch', realFetch)
    const track: JobTrack = { job: { jobId: JOB } }
    const api = useApi()
    releaseYoutubeJob(api, track)
    releaseYoutubeJob(api, track)
    await flush()
    expect(calls.filter(c => c.method === 'DELETE' && c.url === `/api/youtube/jobs/${JOB}`)).toHaveLength(1)
    expect(track.job).toBeNull()
  })

  it('un fallo al liberar no se propaga', async () => {
    mockApi('DELETE', `/api/youtube/jobs/${JOB}`, failWith(500))
    const track: JobTrack = { job: { jobId: JOB } }
    expect(() => releaseYoutubeJob(useApi(), track)).not.toThrow()
    await flush()
  })
})
