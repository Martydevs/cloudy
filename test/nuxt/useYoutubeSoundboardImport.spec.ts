// «Mover a soundboard» (change `youtube-soundboard-import`): trabajo `mp3` en el servicio → el navegador baja el audio →
// lo mide y lo revisa → lo sube a la carpeta «Soundboard» → lo registra como sonido. Cubre el éxito, un traslado por
// video y la cola de una en una, la cancelación en cada etapa, los límites antes de subir, los fallos del servicio, y el
// registro: rechazos con código (se descarta y se repite todo), fallos sin código (solo se repite el registro), la
// respuesta perdida (reintentar o descartar sin perder el sonido) y el aviso al salir de la pestaña.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import type { Sound, YoutubeJob } from '#shared/types/api'
import { SOUNDBOARD_MESSAGES } from '#shared/constants/soundboard'
import { calls, failFromServer, failWith, flush, mockApi, resetCalls } from './helpers/api'

// Topes y sondeo chicos para no mover cientos de MB ni esperar 2,5 s por vuelta.
vi.mock('#shared/constants/files', async importOriginal => ({ ...await importOriginal<object>(), MAX_FILE_SIZE: 10 }))
vi.mock('#shared/constants/youtube', async importOriginal => ({ ...await importOriginal<object>(), YOUTUBE_JOB_POLL_MS: 1, YOUTUBE_IMPORT_STALL_MS: 250 }))
// Un efecto (hasta 30 s) de más de 4 bytes ya «pesa demasiado»: el audio de prueba mide 6.
vi.mock('#shared/constants/soundboard', async importOriginal => ({ ...await importOriginal<object>(), SOUND_INSTANT_MAX_BYTES: 4 }))

const { put, measure } = vi.hoisted(() => ({ put: vi.fn(), measure: vi.fn() }))
mockNuxtImport('putWithProgress', () => put)
mockNuxtImport('measureAudioDuration', () => measure)

const JOB = 'c'.repeat(32)
const URL_FILE = `https://svc.test/api/jobs/${JOB}/file?exp=1&sig=x`
const VIDEO = { videoId: 'okShortVid1', title: 'Aplausos del público (en vivo)' }
const SECOND = { videoId: 'okShortVid2', title: 'Redoble' }
const FIELDS = { name: 'Aplausos', category: 'juegos' }
const LONG_MS = 40_000

const job = (changes: Partial<YoutubeJob> = {}): YoutubeJob => ({
  jobId: JOB, status: 'queued', format: 'mp3', progress: 0, items: [], downloadUrl: null, filename: null, sizeBytes: null, expiresAt: null, ...changes,
})
const ready = (changes: Partial<YoutubeJob> = {}) => job({ status: 'done', progress: 100, downloadUrl: URL_FILE, filename: 'a.mp3', sizeBytes: 6, ...changes })
const sound = (changes: Partial<Sound> = {}): Sound => ({
  id: 's1', name: 'Aplausos', category: 'Juegos', fileId: 'f1', extension: 'mp3', durationMs: LONG_MS,
  author: { userId: 'u1', name: 'Ana', active: true }, isFavorite: false, createdAt: '2026-12-09T00:00:00.000Z', ...changes,
})

const realFetch = globalThis.fetch
let download: ReturnType<typeof vi.fn>
/** `response` puede ser una función: cada descarga recibe entonces una respuesta nueva (su flujo se lee una sola vez). */
function stubDownload(response: unknown) {
  download = vi.fn(async () => (typeof response === 'function' ? response() : response))
  vi.stubGlobal('fetch', (input: unknown, init?: unknown) => (String(input).startsWith('https://svc.test')
    ? (download as (...args: unknown[]) => unknown)(input)
    : realFetch(input as RequestInfo, init as RequestInit)))
}
function fileResponse(chunks = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5, 6])], length: string | null = '6') {
  const queue = [...chunks]
  return {
    ok: true,
    headers: { get: (name: string) => (name === 'content-length' ? length : null) },
    blob: async () => new Blob(chunks as BlobPart[]),
    body: {
      getReader: () => ({
        read: async () => {
          const value = queue.shift()
          return value ? { done: false, value } : { done: true, value: undefined }
        },
        cancel: vi.fn(async () => {}),
      }),
    },
  }
}

const posts = (url: string) => calls.filter(c => c.method === 'POST' && c.url === url)
const deletes = (url: string) => calls.filter(c => c.method === 'DELETE' && c.url === url)
const toasts = () => useToast().toasts.value
const jobReleased = () => deletes(`/api/youtube/jobs/${JOB}`).length > 0
const ticketReleased = () => deletes('/api/uploads/f1').length > 0
const REGISTER = '/api/soundboard/sonidos'
const DISCARD = '/api/soundboard/sonidos/descartar'

function happyPath() {
  mockApi('POST', '/api/youtube/jobs', ready())
  mockApi('GET', `/api/youtube/jobs/${JOB}`, ready())
  mockApi('DELETE', `/api/youtube/jobs/${JOB}`, null)
  mockApi('POST', '/api/soundboard/carpeta', { folderId: 'sb-folder' })
  mockApi('POST', '/api/uploads', { fileId: 'f1', uploadUrl: 'https://s3.test/put', headers: { 'content-type': 'audio/mpeg' } })
  mockApi('DELETE', '/api/uploads/f1', null)
  mockApi('POST', '/api/uploads/f1/complete', { id: 'f1', name: 'Aplausos.mp3' })
  mockApi('POST', REGISTER, sound())
  mockApi('POST', DISCARD, { discarded: true, registered: false })
  // Si algo llamara a borrar el archivo, quedaría anotado.
  mockApi('DELETE', '/api/files/f1', null)
  stubDownload(() => fileResponse())
}

/** Empieza un traslado y espera a que deje de estar en curso. */
async function run(video = VIDEO, fields = FIELDS) {
  const board = useYoutubeSoundboardImport()
  board.start(video, fields)
  await settled(board, video.videoId)
  return board
}

async function settled(board: ReturnType<typeof useYoutubeSoundboardImport>, videoId = VIDEO.videoId) {
  await vi.waitFor(() => {
    const item = board.of(videoId)
    expect(!item || !board.isActive(item.stage)).toBe(true)
  }, { timeout: 5000 })
  await flush()
}

/** Una subida que no avanza ni termina; devuelve el `abort` del XHR que registra. */
function stallingUpload() {
  const abort = vi.fn()
  put.mockImplementation((_url: string, _body: Blob, _headers: unknown, _progress: unknown, register: (xhr: { abort: () => void }) => void) => {
    register({ abort })
    return new Promise(() => {})
  })
  return abort
}

/** `true` si el navegador preguntaría antes de salir de la pestaña. */
function leaveIsGuarded() {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

beforeEach(() => {
  resetCalls()
  useToast().toasts.value = []
  put.mockReset()
  put.mockImplementation(async (_url: string, _body: Blob, _headers: unknown, onProgress: (ratio: number) => void) => onProgress(0.5))
  measure.mockReset()
  measure.mockResolvedValue(LONG_MS)
  happyPath()
})

afterEach(async () => {
  // Nada queda a medias para la siguiente prueba: ni traslados en curso ni audios subidos sin registrar.
  mockApi('POST', DISCARD, { discarded: true, registered: false })
  const board = useYoutubeSoundboardImport()
  for (const item of board.list.value) board.cancel(item.videoId)
  await flush()
  for (const item of board.list.value) board.dismiss(item.videoId)
  await flush()
  useState('youtube-soundboard-imports').value = {}
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('useYoutubeSoundboardImport · traslado completo', () => {
  it('pide el MP3, lo baja, lo sube a la carpeta «Soundboard» con el origen YouTube y lo registra con la duración medida', async () => {
    const { of, hasImports, hasActive } = await run()
    expect(posts('/api/youtube/jobs').map(c => c.body)).toEqual([{ videoIds: ['okShortVid1'], format: 'mp3' }])
    expect(download).toHaveBeenCalledWith(URL_FILE)
    expect(measure).toHaveBeenCalledOnce()
    expect((measure.mock.calls[0]![0] as File).name).toBe('Aplausos.mp3')
    expect(posts('/api/soundboard/carpeta')).toHaveLength(1)
    expect(posts('/api/uploads').map(c => c.body)).toEqual([{ folderId: 'sb-folder', name: 'Aplausos.mp3', size: 6, mimeType: 'audio/mpeg', withThumbnail: false }])
    const [url, body, headers] = put.mock.calls[0]!
    expect([url, headers]).toEqual(['https://s3.test/put', { 'content-type': 'audio/mpeg' }])
    expect((body as File).size).toBe(6)
    expect((body as File).type).toBe('audio/mpeg')
    expect(posts('/api/uploads/f1/complete').map(c => c.body)).toEqual([{ source: { videoId: 'okShortVid1', format: 'mp3' } }])
    expect(posts(REGISTER).map(c => c.body)).toEqual([{ fileId: 'f1', name: 'Aplausos', category: 'juegos', durationMs: LONG_MS }])
    // El archivo del servicio ya no hace falta.
    expect(jobReleased()).toBe(true)
    // Queda con la ortografía que guardó el servidor («Juegos» ya existía).
    expect(of('okShortVid1')).toMatchObject({ stage: 'done', soundId: 's1', name: 'Aplausos', category: 'Juegos', message: null, retry: null })
    expect(toasts().at(-1)).toMatchObject({ type: 'success', message: '“Aplausos” ya está en el soundboard', action: { label: 'Abrir en el soundboard', to: '/soundboard/s1' } })
    expect([hasImports.value, hasActive.value]).toEqual([true, false])
    expect(ticketReleased()).toBe(false)
    expect(posts(DISCARD)).toHaveLength(0)
  })

  it('el nombre se recorta y el archivo no lleva caracteres prohibidos', async () => {
    await run(VIDEO, { name: '  Coro / en vivo  ', category: 'Cantos' })
    expect(posts('/api/uploads')[0]!.body).toMatchObject({ name: 'Coro - en vivo.mp3' })
    expect(posts(REGISTER)[0]!.body).toMatchObject({ name: 'Coro / en vivo', category: 'Cantos' })
  })

  it('pasa por las etapas en orden, con «Guardando» en cuanto el audio llegó al bucket', async () => {
    const board = useYoutubeSoundboardImport()
    const stages: string[] = []
    watch(() => board.of('okShortVid1')?.stage, stage => stage && stages.push(stage), { flush: 'sync' })
    board.start(VIDEO, FIELDS)
    await settled(board)
    expect(stages).toEqual(['queued', 'preparing', 'downloading', 'measuring', 'uploading', 'saving', 'done'])
  })

  it('un segundo `start` del mismo video mientras corre no hace nada', async () => {
    mockApi('POST', '/api/youtube/jobs', () => new Promise(() => {}))
    const board = useYoutubeSoundboardImport()
    expect(board.start(VIDEO, FIELDS)).toBe(true)
    await flush()
    expect(board.of('okShortVid1')?.stage).toBe('preparing')
    expect(board.start(VIDEO, { name: 'Otro', category: 'Otra' })).toBe(false)
    await flush()
    expect(posts('/api/youtube/jobs')).toHaveLength(1)
    expect(board.of('okShortVid1')?.name).toBe('Aplausos')
    expect(board.hasActive.value).toBe(true)
  })

  it('un segundo video espera «en cola» y empieza cuando el primero termina; un fallo no detiene al siguiente', async () => {
    let creating = 0
    let maxCreating = 0
    let jobs = 0
    mockApi('POST', '/api/youtube/jobs', async () => {
      jobs++
      creating++
      maxCreating = Math.max(maxCreating, creating)
      await new Promise(resolve => setTimeout(resolve, 5))
      creating--
      if (jobs === 1) throw Object.assign(new Error('boom'), { statusCode: 500 })
      return ready()
    })
    const board = useYoutubeSoundboardImport()
    board.start(VIDEO, FIELDS)
    board.start(SECOND, { name: 'Redoble', category: 'Juegos' })
    expect(board.list.value.map(item => item.stage)).toEqual(['preparing', 'queued'])
    await settled(board, 'okShortVid2')
    expect(maxCreating).toBe(1)
    expect(board.list.value.map(item => item.stage)).toEqual(['error', 'done'])
    expect(posts(REGISTER).map(c => (c.body as { name: string }).name)).toEqual(['Redoble'])
  })

  it('of devuelve null si el video no tiene traslado; isActive y canCancel dicen qué se puede hacer en cada etapa', () => {
    const board = useYoutubeSoundboardImport()
    expect(board.of('nadaNadaNad')).toBeNull()
    expect((['queued', 'preparing', 'downloading', 'measuring', 'uploading', 'saving', 'done', 'error'] as const).map(stage => [board.isActive(stage), board.canCancel(stage)])).toEqual([
      [true, true], [true, true], [true, true], [true, true], [true, true], [true, false], [false, false], [false, false],
    ])
  })
})

describe('useYoutubeSoundboardImport · cancelar', () => {
  it('en cola: sale de la cola sin tocar el que corre', async () => {
    mockApi('POST', '/api/youtube/jobs', () => new Promise(() => {}))
    const board = useYoutubeSoundboardImport()
    board.start(VIDEO, FIELDS)
    board.start(SECOND, FIELDS)
    board.cancel('okShortVid2')
    expect(board.of('okShortVid2')).toBeNull()
    expect(board.of('okShortVid1')?.stage).toBe('preparing')
    expect(toasts().at(-1)).toMatchObject({ type: 'info', message: 'Se canceló el traslado al soundboard' })
  })

  it('mientras se prepara: libera el trabajo, no avisa de error y la cola sigue', async () => {
    let polls = 0
    mockApi('POST', '/api/youtube/jobs', job())
    mockApi('GET', `/api/youtube/jobs/${JOB}`, () => (++polls === 1 ? new Promise(() => {}) : ready()))
    const board = useYoutubeSoundboardImport()
    board.start(VIDEO, FIELDS)
    board.start(SECOND, FIELDS)
    await vi.waitFor(() => expect(polls).toBe(1))
    board.cancel('okShortVid1')
    await settled(board, 'okShortVid2')
    expect(board.of('okShortVid1')).toBeNull()
    expect(board.of('okShortVid2')?.stage).toBe('done')
    expect(jobReleased()).toBe(true)
    expect(toasts().some(toast => toast.type === 'error')).toBe(false)
  })

  it('mientras baja: corta el flujo, libera el trabajo y no sube nada', async () => {
    const cancelStream = vi.fn(async () => {})
    let first = true
    stubDownload({
      ok: true,
      headers: { get: () => '6' },
      body: {
        getReader: () => ({
          cancel: cancelStream,
          read: () => {
            if (!first) return new Promise(() => {})
            first = false
            return Promise.resolve({ done: false, value: new Uint8Array([1, 2, 3]) })
          },
        }),
      },
    })
    const board = useYoutubeSoundboardImport()
    board.start(VIDEO, FIELDS)
    await vi.waitFor(() => expect(board.of('okShortVid1')).toMatchObject({ stage: 'downloading', progress: 50 }))
    board.cancel('okShortVid1')
    await vi.waitFor(() => expect(board.of('okShortVid1')).toBeNull())
    expect(cancelStream).toHaveBeenCalled()
    await vi.waitFor(() => expect(jobReleased()).toBe(true))
    expect(posts('/api/uploads')).toHaveLength(0)
    expect(posts(REGISTER)).toHaveLength(0)
  })

  it('mientras revisa el audio: suelta la lectura y no sube nada', async () => {
    let probe: AbortSignal | undefined
    measure.mockImplementation((_file: Blob, _timeout: unknown, signal: AbortSignal) => {
      probe = signal
      return new Promise(resolve => signal.addEventListener('abort', () => resolve(null), { once: true }))
    })
    const board = useYoutubeSoundboardImport()
    board.start(VIDEO, FIELDS)
    await vi.waitFor(() => expect(board.of('okShortVid1')?.stage).toBe('measuring'))
    board.cancel('okShortVid1')
    await vi.waitFor(() => expect(board.of('okShortVid1')).toBeNull())
    expect(probe?.aborted).toBe(true)
    expect(posts('/api/soundboard/carpeta')).toHaveLength(0)
    expect(posts('/api/uploads')).toHaveLength(0)
    expect(toasts().some(toast => toast.type === 'error')).toBe(false)
  })

  it('mientras sube: aborta el envío, libera la reserva y no crea ningún sonido', async () => {
    const abort = stallingUpload()
    const board = useYoutubeSoundboardImport()
    board.start(VIDEO, FIELDS)
    await vi.waitFor(() => expect(put).toHaveBeenCalled())
    expect(board.of('okShortVid1')?.stage).toBe('uploading')
    board.cancel('okShortVid1')
    await vi.waitFor(() => expect(board.of('okShortVid1')).toBeNull())
    expect(abort).toHaveBeenCalled()
    await vi.waitFor(() => expect(ticketReleased()).toBe(true))
    expect(posts('/api/uploads/f1/complete')).toHaveLength(0)
    expect(posts(REGISTER)).toHaveLength(0)
    expect(toasts().at(-1)).toMatchObject({ type: 'info', message: 'Se canceló el traslado al soundboard' })
  })

  it('mientras guarda no se puede: el sonido termina de guardarse', async () => {
    let finish: (value: Sound) => void = () => {}
    mockApi('POST', REGISTER, () => new Promise<Sound>((resolve) => {
      finish = resolve
    }))
    const board = useYoutubeSoundboardImport()
    board.start(VIDEO, FIELDS)
    await vi.waitFor(() => expect(posts(REGISTER)).toHaveLength(1))
    expect(board.of('okShortVid1')?.stage).toBe('saving')
    board.cancel('okShortVid1')
    await flush()
    expect(board.of('okShortVid1')?.stage).toBe('saving')
    finish(sound())
    await settled(board)
    expect(board.of('okShortVid1')).toMatchObject({ stage: 'done', soundId: 's1' })
    expect(ticketReleased()).toBe(false)
    expect(toasts().some(toast => toast.type === 'info')).toBe(false)
  })

  it('cancelar algo que no existe o ya terminó no hace nada', async () => {
    const board = await run()
    board.cancel('nadaNadaNad')
    board.cancel('okShortVid1')
    expect(board.of('okShortVid1')?.stage).toBe('done')
    expect(toasts().some(toast => toast.type === 'info')).toBe(false)
  })
})

describe('useYoutubeSoundboardImport · límites antes de subir', () => {
  const nothingUploaded = () => [posts('/api/soundboard/carpeta'), posts('/api/uploads'), posts(REGISTER)].every(list => list.length === 0)

  it('más de 100 MB según el servicio: ni siquiera se baja', async () => {
    mockApi('POST', '/api/youtube/jobs', ready({ sizeBytes: 11 }))
    const { of } = await run()
    expect(of('okShortVid1')).toMatchObject({ stage: 'error', message: 'El audio pesa 11 B y se pueden importar hasta 100 MB.', retry: 'all' })
    expect(download).not.toHaveBeenCalled()
    expect(measure).not.toHaveBeenCalled()
    expect(jobReleased()).toBe(true)
    expect(nothingUploaded()).toBe(true)
  })

  it('más de 100 MB al bajarlo: se corta y no se sube', async () => {
    mockApi('POST', '/api/youtube/jobs', ready({ sizeBytes: null }))
    stubDownload(() => fileResponse([new Uint8Array(6), new Uint8Array(6)], null))
    const { of } = await run()
    expect(of('okShortVid1')!.message).toBe('El audio pesa 12 B y se pueden importar hasta 100 MB.')
    expect(jobReleased()).toBe(true)
    expect(nothingUploaded()).toBe(true)
  })

  it('un archivo vacío cuenta como audio que no se pudo leer', async () => {
    mockApi('POST', '/api/youtube/jobs', ready({ sizeBytes: null }))
    stubDownload(() => fileResponse([], null))
    const { of } = await run()
    expect(of('okShortVid1')).toMatchObject({ stage: 'error', message: messages.youtube.soundboard.unreadable })
    expect(nothingUploaded()).toBe(true)
  })

  it.each([
    ['no se puede leer', null, messages.youtube.soundboard.unreadable],
    ['dura más de 2 horas', 3 * 3_600_000, SOUNDBOARD_MESSAGES.fileDuration],
    ['dura hasta 30 s y pesa más que un efecto', 5_000, SOUNDBOARD_MESSAGES.fileInstantSize],
  ])('un audio que %s no se sube', async (_name, duration, message) => {
    measure.mockResolvedValue(duration)
    const { of } = await run()
    expect(of('okShortVid1')).toMatchObject({ stage: 'error', message, retry: 'all' })
    expect(toasts().at(-1)).toMatchObject({ type: 'error', message })
    expect(nothingUploaded()).toBe(true)
  })
})

describe('useYoutubeSoundboardImport · fallos del servicio y de la subida', () => {
  it.each([
    ['el bloqueo anti-robots (502 con causa)', failWith(502, { code: 'service_failed', cause: 'botCheck' }), () => messages.youtube.service.botCheck],
    ['el servicio dormido (503)', failWith(503), () => messages.youtube.service.waking],
    ['otro fallo', failWith(500), () => messages.youtube.drive.jobFailed],
  ])('%s al crear el trabajo: avisa, no sube nada y «Reintentar» empieza de nuevo', async (_name, impl, message) => {
    mockApi('POST', '/api/youtube/jobs', impl)
    const board = await run()
    expect(board.of('okShortVid1')).toMatchObject({ stage: 'error', message: message(), retry: 'all' })
    expect(toasts().at(-1)).toMatchObject({ type: 'error', message: message() })
    expect(posts('/api/uploads')).toHaveLength(0)

    mockApi('POST', '/api/youtube/jobs', ready())
    board.retry('okShortVid1')
    await settled(board)
    expect(posts('/api/youtube/jobs')).toHaveLength(2)
    expect(board.of('okShortVid1')).toMatchObject({ stage: 'done', soundId: 's1', message: null })
  })

  it('un video que el servicio rechaza dentro del trabajo dice su causa', async () => {
    mockApi('POST', '/api/youtube/jobs', job({
      status: 'failed',
      items: [{ videoId: 'okShortVid1', title: null, status: 'failed', progress: 0, error: { code: 'private', message: 'Este video es privado.' }, actualHeight: null }],
    }))
    const { of } = await run()
    expect(of('okShortVid1')).toMatchObject({ stage: 'error', message: 'Este video es privado.', retry: 'all' })
    expect(jobReleased()).toBe(true)
  })

  it('una descarga que no responde se aborta con su aviso y libera el trabajo', async () => {
    stubDownload(new Promise(() => {}))
    const { of } = await run()
    expect(of('okShortVid1')).toMatchObject({ stage: 'error', message: messages.youtube.drive.stalled, retry: 'all' })
    expect(jobReleased()).toBe(true)
    expect(posts('/api/uploads')).toHaveLength(0)
  })

  it('una subida que no avanza se aborta, libera la reserva y avisa', async () => {
    const abort = stallingUpload()
    const { of } = await run()
    expect(of('okShortVid1')).toMatchObject({ stage: 'error', message: messages.youtube.drive.stalled, retry: 'all' })
    expect(abort).toHaveBeenCalled()
    expect(ticketReleased()).toBe(true)
    expect(posts(REGISTER)).toHaveLength(0)
  })

  it('si la subida falla libera la reserva; si el servidor no publica el archivo, también', async () => {
    put.mockRejectedValue(new Error('network'))
    const first = await run()
    expect(first.of('okShortVid1')).toMatchObject({ stage: 'error', message: messages.youtube.soundboard.failed, retry: 'all' })
    expect(deletes('/api/uploads/f1')).toHaveLength(1)
    expect(posts('/api/uploads/f1/complete')).toHaveLength(0)

    put.mockImplementation(async () => {})
    mockApi('POST', '/api/uploads/f1/complete', failWith(422))
    first.retry('okShortVid1')
    await settled(first)
    expect(first.of('okShortVid1')).toMatchObject({ stage: 'error', message: messages.files.invalidContent, retry: 'all' })
    expect(deletes('/api/uploads/f1')).toHaveLength(2)
    expect(posts(REGISTER)).toHaveLength(0)
    expect(posts(DISCARD)).toHaveLength(0)
  })

  it.each([
    ['al pedir el trabajo', '/api/youtube/jobs'],
    ['al pedir la carpeta', '/api/soundboard/carpeta'],
    ['al registrar el sonido', REGISTER],
  ])('si la sesión cambió %s lo dice y no ofrece reintentar', async (_name, url) => {
    mockApi('POST', url, failWith(403))
    const board = await run()
    expect(board.of('okShortVid1')).toMatchObject({ stage: 'error', message: messages.common.sessionChanged, retry: null })
    const before = calls.length
    board.retry('okShortVid1')
    await flush()
    expect(calls).toHaveLength(before)
    expect(board.of('okShortVid1')?.stage).toBe('error')
  })
})

describe('useYoutubeSoundboardImport · registro, reintento y descarte', () => {
  it.each([
    ['soundboard_full', SOUNDBOARD_MESSAGES.soundboardFull],
    ['sound_invalid', SOUNDBOARD_MESSAGES.soundInvalid],
  ])('409 %s: descarta el audio, lo dice y «Reintentar» repite todo el traslado', async (code, message) => {
    mockApi('POST', REGISTER, failFromServer(409, 'Conflict', message, { code }))
    const board = await run()
    expect(board.of('okShortVid1')).toMatchObject({ stage: 'error', message, retry: 'all', soundId: null })
    expect(posts(DISCARD).map(c => c.body)).toEqual([{ fileId: 'f1' }])

    mockApi('POST', REGISTER, sound())
    board.retry('okShortVid1')
    expect(board.of('okShortVid1')).toMatchObject({ stage: 'preparing', message: null, retry: null })
    await settled(board)
    expect(posts('/api/youtube/jobs')).toHaveLength(2)
    expect(put).toHaveBeenCalledTimes(2)
    expect(board.of('okShortVid1')).toMatchObject({ stage: 'done', soundId: 's1' })
    // Descartar el que ya terminó no pide nada más.
    board.dismiss('okShortVid1')
    await flush()
    expect(posts(DISCARD)).toHaveLength(1)
  })

  it('un fallo sin código conserva el audio: «Reintentar» solo vuelve a registrar, sin otro trabajo ni otra subida', async () => {
    mockApi('POST', REGISTER, failWith(500))
    const board = await run()
    expect(board.of('okShortVid1')).toMatchObject({ stage: 'error', message: messages.youtube.soundboard.registerFailed, retry: 'register' })
    expect(toasts().at(-1)).toMatchObject({ type: 'error', message: messages.youtube.soundboard.registerFailed })
    expect(posts(DISCARD)).toHaveLength(0)

    // La respuesta se había perdido: el servidor devuelve el sonido que ya existe para ese archivo.
    mockApi('POST', REGISTER, sound())
    board.retry('okShortVid1')
    expect(board.of('okShortVid1')).toMatchObject({ stage: 'saving', message: null })
    await settled(board)
    expect(posts('/api/youtube/jobs')).toHaveLength(1)
    expect(posts('/api/uploads')).toHaveLength(1)
    expect(put).toHaveBeenCalledTimes(1)
    expect(posts(REGISTER).map(c => c.body)).toEqual(Array(2).fill({ fileId: 'f1', name: 'Aplausos', category: 'juegos', durationMs: LONG_MS }))
    expect(board.of('okShortVid1')).toMatchObject({ stage: 'done', soundId: 's1' })
    expect(toasts().at(-1)).toMatchObject({ type: 'success', action: { to: '/soundboard/s1' } })
    expect(posts(DISCARD)).toHaveLength(0)
  })

  it('reintentar el registro que vuelve a fallar deja el audio para otro intento', async () => {
    mockApi('POST', REGISTER, failWith(503))
    const board = await run()
    board.retry('okShortVid1')
    await settled(board)
    expect(board.of('okShortVid1')).toMatchObject({ stage: 'error', retry: 'register' })
    expect(posts(REGISTER)).toHaveLength(2)
    expect(posts(DISCARD)).toHaveLength(0)
  })

  it('respuesta perdida y «Descartar»: el servidor dice que sí se guardó, el sonido se conserva y se avisa', async () => {
    mockApi('POST', REGISTER, failWith(504))
    mockApi('POST', DISCARD, { discarded: false, registered: true })
    const board = await run()
    board.dismiss('okShortVid1')
    expect(board.of('okShortVid1')).toBeNull()
    await flush()
    expect(posts(DISCARD).map(c => c.body)).toEqual([{ fileId: 'f1' }])
    expect(toasts().at(-1)).toMatchObject({ type: 'info', message: '«Aplausos» sí se había guardado: ya está en el panel.', action: { to: '/soundboard' } })
    expect(deletes('/api/files/f1')).toHaveLength(0)
  })

  it('«Descartar» un audio sin sonido lo manda a la papelera por la regla del panel, nunca borrando el archivo', async () => {
    mockApi('POST', REGISTER, failWith(500))
    const board = await run()
    const shown = toasts().length
    board.dismiss('okShortVid1')
    await flush()
    expect(board.hasImports.value).toBe(false)
    expect(posts(DISCARD).map(c => c.body)).toEqual([{ fileId: 'f1' }])
    expect(toasts()).toHaveLength(shown)
    expect(deletes('/api/files/f1')).toHaveLength(0)
    expect(deletes('/api/uploads/f1')).toHaveLength(0)
  })

  it('un descarte que falla no rompe nada', async () => {
    mockApi('POST', REGISTER, failWith(500))
    mockApi('POST', DISCARD, failWith(500))
    const board = await run()
    board.dismiss('okShortVid1')
    await flush()
    expect(board.of('okShortVid1')).toBeNull()
  })

  it('empezar de nuevo un video que dejó su audio subido descarta ese audio antes', async () => {
    mockApi('POST', REGISTER, failWith(500))
    const board = await run()
    mockApi('POST', REGISTER, sound({ id: 's2' }))
    expect(board.start(VIDEO, { name: 'Otro nombre', category: 'Juegos' })).toBe(true)
    await settled(board)
    expect(posts(DISCARD).map(c => c.body)).toEqual([{ fileId: 'f1' }])
    expect(posts('/api/youtube/jobs')).toHaveLength(2)
    expect(board.of('okShortVid1')).toMatchObject({ stage: 'done', soundId: 's2' })
  })

  it('dismiss no quita un traslado en curso; retry no hace nada con uno que no falló', async () => {
    mockApi('POST', '/api/youtube/jobs', () => new Promise(() => {}))
    const board = useYoutubeSoundboardImport()
    board.start(VIDEO, FIELDS)
    await flush()
    board.dismiss('okShortVid1')
    board.retry('okShortVid1')
    board.dismiss('nadaNadaNad')
    expect(board.of('okShortVid1')?.stage).toBe('preparing')
    expect(posts('/api/youtube/jobs')).toHaveLength(1)
  })
})

describe('useYoutubeSoundboardImport · aviso al salir de la pestaña', () => {
  it('el navegador pregunta solo mientras hay un traslado en curso', async () => {
    expect(leaveIsGuarded()).toBe(false)
    let finish: (value: YoutubeJob) => void = () => {}
    mockApi('POST', '/api/youtube/jobs', () => new Promise<YoutubeJob>((resolve) => {
      finish = resolve
    }))
    const board = useYoutubeSoundboardImport()
    board.start(VIDEO, FIELDS)
    await flush()
    expect(leaveIsGuarded()).toBe(true)
    finish(ready())
    await settled(board)
    expect(board.of('okShortVid1')?.stage).toBe('done')
    expect(leaveIsGuarded()).toBe(false)
  })

  it('tras un fallo o una cancelación deja de preguntar', async () => {
    mockApi('POST', '/api/youtube/jobs', failWith(500))
    const board = await run()
    expect(board.of('okShortVid1')?.stage).toBe('error')
    expect(leaveIsGuarded()).toBe(false)

    mockApi('POST', '/api/youtube/jobs', () => new Promise(() => {}))
    board.retry('okShortVid1')
    await flush()
    expect(leaveIsGuarded()).toBe(true)
    board.cancel('okShortVid1')
    await vi.waitFor(() => expect(board.of('okShortVid1')).toBeNull())
    expect(leaveIsGuarded()).toBe(false)
  })
})
