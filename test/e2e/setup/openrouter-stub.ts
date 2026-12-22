// Stub local de la API de chat completions de OpenRouter para los e2e. La app de pruebas lo usa vía
// `NUXT_OPENROUTER_BASE_URL`; los e2e nunca llaman a OpenRouter. Sirve los tres casos de uso de IA:
// - Chat del asistente (change `assistant-chat-foundation`): se reconoce por su preset, responde en flujo (SSE) texto,
//   razonamiento o una llamada a `consultarCalendario` según el escenario, y se registra en `assistant` (preset,
//   herramientas ofrecidas, mensajes, si hubo mensaje de sistema y si el cuerpo llevaba algún correo o UUID).
// - Lectura de la foto de una petición (revisión antes de generar): se reconoce por su preset, responde el JSON
//   `{ hasText, text }` que pide la salida estructurada y se registra en `transcript`; `transcriptPeak` guarda cuántas
//   atendió a la vez como máximo (la revisión lee varias fotos en paralelo).
// - Generación de la imagen (feature 007): se reconoce por su preset o por `modalities` con `image`, responde
//   `message.images` con un PNG y se registra en `prayer`, con los textos que llegaron y las fotos (ya ninguna).
// El stub no descarga las fotos: solo guarda sus URLs. Cualquier otra llamada es un error de la prueba (400).
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { ASSISTANT_WEB_SEARCH_TOOL } from '../../../shared/constants/assistant'

/** Preset de la generación (`OPENROUTER_PRAY_REQUESTS_MODEL`). */
export const PRAYER_PRESET = '@preset/pray-requests-image-generation'
/** Preset de la lectura (`OPENROUTER_PRAY_TRANSCRIPTION_MODEL`). */
export const TRANSCRIPT_PRESET = '@preset/pray-requests-transcription'

/**
 * Escenarios, fijados por prueba con `/__stub/mode` (`setStubMode`), para todas las llamadas o solo para las que contienen
 * `match` (ver `StubMode.match`). Los dos primeros valen para la lectura y la generación:
 * - `sin-credito`: 402 (→ `quota_exceeded`).
 * - `clave-rechazada`: 401 «User not found.», como responde OpenRouter con una clave borrada (→ `not_configured`).
 * Solo la generación:
 * - `sin-imagen`: responde sin `images` (→ `invalid_output`).
 * - `lento`: espera `prayerDelayMs` antes de responder.
 * - `falla-una-vez`: 500 en las **dos** primeras llamadas afectadas (el AI SDK reintenta una vez solo, `maxRetries: 1`),
 *   así la página ve el fallo; el **Reintentar** de la persona ya responde bien.
 * Solo la lectura:
 * - `sin-texto`: el modelo dice que la foto no tiene texto legible (`hasText: false`).
 * - `lectura-falla`: 500 siempre (→ `provider`, con «Reintentar»).
 */
export const PRAYER_SCENARIOS = ['sin-imagen', 'sin-credito', 'clave-rechazada', 'lento', 'falla-una-vez', 'sin-texto', 'lectura-falla'] as const
/** Preset del chat del asistente (`OPENROUTER_ASSISTANT_CHAT_MODEL`). */
export const ASSISTANT_PRESET = '@preset/cloudy-assistant'
/**
 * Escenarios del asistente (además de `sin-credito`, `clave-rechazada` y `falla-una-vez`, que también le aplican):
 * - `consulta`: la primera llamada pide `consultarCalendario` y la siguiente (con el resultado) responde con texto.
 * - `razonamiento`: manda razonamiento antes del texto.
 * - `asistente-falla`: 500 siempre (→ «Reintentar»).
 * - `web`: como `consulta`, pero pide `buscarEnWeb`; la búsqueda (`POST /search`) responde con sus fuentes.
 * - `web-falla`: pide `buscarEnWeb` y la búsqueda responde 500.
 * Sin escenario responde «Respuesta del asistente N.» en trozos, con `assistantDelayMs` entre trozos («Detener»);
 * `assistantText` cambia ese texto (p. ej. Markdown hostil, para probar el saneado real en el navegador).
 */
export const ASSISTANT_SCENARIOS = ['consulta', 'razonamiento', 'asistente-falla', 'web', 'web-falla'] as const
export type AssistantScenario = typeof ASSISTANT_SCENARIOS[number]
export type PrayerScenario = typeof PRAYER_SCENARIOS[number]
/** Llamadas que fallan con `falla-una-vez` antes de responder bien. */
const FAIL_ONCE_CALLS = 2

/** Una llamada de generación tal como llegó al stub. */
export interface PrayerCall {
  model: string | null
  modalities: string[]
  /** La primera imagen es la plantilla: la URL firmada de su copia en el bucket o, de respaldo, un `data:image/jpeg`. */
  template: boolean
  /** Cómo viajó la plantilla. */
  templateKind: 'url' | 'bytes' | null
  /** `image_config` del cuerpo (relación de aspecto y tamaño pedidos), o `null`. */
  imageConfig: Record<string, unknown> | null
  /** Imágenes después de la plantilla: la generación ya no manda fotos de invitados, así que debe ir vacío. */
  photos: string[]
  /** El texto de cada petición (lo que va entre las marcas `<peticion>`), en el orden en que llegó. */
  texts: string[]
  /** Todo el texto del mensaje de usuario (para afirmar que no viajan nombres ni notas). */
  prompt: string
  /** Estado HTTP con el que respondió el stub. */
  status: number
}

/** Una llamada del chat del asistente tal como llegó al stub. */
export interface AssistantCall {
  model: string | null
  /** Pidió respuesta en flujo. */
  stream: boolean
  /** Herramientas que ofreció la app (deben ser las siete consultas de solo lectura). */
  tools: string[]
  /** Mensajes recibidos y sus roles, en orden. */
  roles: string[]
  /** Llevaba un mensaje de sistema (no debe: el preset tiene el suyo). */
  system: boolean
  /** El último texto de la persona. */
  lastUser: string
  /** Resultados de consultas que llegaron (mensajes `tool`). */
  toolResults: number
  /** El contenido de esos resultados, junto: lo que el modelo lee de Cloudy (para afirmar qué viaja y qué no). */
  toolContent: string
  /** El cuerpo contenía algún correo o UUID (no debe). */
  leaks: boolean
  /** Estado HTTP con el que respondió el stub. */
  status: number
}

/** Una llamada de lectura tal como llegó al stub. */
export interface TranscriptCall {
  model: string | null
  /** URL de la foto: https firmada (el stub no la descarga); `null` si no llegó ninguna imagen. */
  photo: string | null
  /** Imágenes del mensaje: debe ser una sola. */
  images: number
  /** Pidió salida estructurada (`response_format` con esquema JSON). */
  structured: boolean
  /** Todo el texto del mensaje de usuario (para afirmar que no viajan nombres ni notas). */
  prompt: string
  /** El texto que respondió el stub; `null` si falló o dijo que no hay texto. */
  text: string | null
  /** Estado HTTP con el que respondió el stub. */
  status: number
}

export interface StubMode {
  /** Retraso de una generación con `lento`. */
  prayerDelayMs: number
  /** Retraso de cada lectura (0 = responde al instante). */
  transcriptDelayMs: number
  /** Texto que «lee» el stub; `null` = «Texto leído N», con N el número de lectura desde el último reinicio. */
  transcriptText: string | null
  /** Escenario activo; `null` = responde bien. */
  scenario: PrayerScenario | AssistantScenario | null
  /** Pausa entre trozos de una respuesta del asistente (0 = seguido). */
  assistantDelayMs: number
  /** Texto con el que responde el asistente; `null` = «Respuesta del asistente N.». */
  assistantText: string | null
  /**
   * Si está, el escenario solo afecta a las lecturas cuya foto tiene este texto en su URL (p. ej. parte de su clave) y a
   * las generaciones que lo llevan en alguno de sus textos.
   */
  match: string | null
}

const DEFAULT_MODE: StubMode = { prayerDelayMs: 4000, transcriptDelayMs: 0, transcriptText: null, scenario: null, match: null, assistantDelayMs: 40, assistantText: null }

export interface StubCalls {
  /** Generaciones de imágenes de peticiones, en orden de llegada. */
  prayer: PrayerCall[]
  /** Lecturas de fotos de peticiones, en orden de respuesta. */
  transcript: TranscriptCall[]
  /** Máximo de lecturas atendidas a la vez desde el último reinicio (la revisión lee varias fotos en paralelo). */
  transcriptPeak: number
  /** Llamadas del chat del asistente, en orden de llegada. */
  assistant: AssistantCall[]
  /** Cuerpos de las búsquedas web (Exa, `POST /search`), en orden de llegada. */
  searches: unknown[]
}

const emptyCalls = (): StubCalls => ({ prayer: [], transcript: [], transcriptPeak: 0, assistant: [], searches: [] })

interface ChatBody {
  model?: unknown
  modalities?: unknown
  response_format?: { type?: unknown } | null
  image_config?: unknown
  stream?: unknown
  tools?: { function?: { name?: unknown } }[]
  messages?: { role?: unknown, content?: unknown }[]
}

const isAssistant = (body: ChatBody | null) => body?.model === ASSISTANT_PRESET

const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.]+/
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

function assistantCallOf(body: ChatBody, raw: string): Omit<AssistantCall, 'status'> {
  const messages = body.messages ?? []
  const users = messages.filter(m => m.role === 'user')
  const last = users.at(-1)?.content
  const lastUser = typeof last === 'string'
    ? last
    : Array.isArray(last) ? (last as { text?: unknown }[]).map(p => (typeof p.text === 'string' ? p.text : '')).join('') : ''
  return {
    model: typeof body.model === 'string' ? body.model : null,
    stream: body.stream === true,
    tools: (body.tools ?? []).map(t => t.function?.name).filter((n): n is string => typeof n === 'string'),
    roles: messages.map(m => String(m.role)),
    system: messages.some(m => m.role === 'system'),
    lastUser,
    toolResults: messages.filter(m => m.role === 'tool').length,
    toolContent: messages.filter(m => m.role === 'tool').map(m => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n'),
    leaks: EMAIL_RE.test(raw) || UUID_RE.test(raw),
  }
}

const chunk = (model: unknown, delta: Record<string, unknown>, finish: string | null = null, usage?: Record<string, number>) => ({
  id: 'gen-stub',
  object: 'chat.completion.chunk',
  created: Math.floor(Date.now() / 1000),
  model: typeof model === 'string' ? model : 'stub',
  choices: [{ index: 0, delta, finish_reason: finish }],
  ...(usage ? { usage } : {}),
})

const isTranscription = (body: ChatBody | null) => body?.model === TRANSCRIPT_PRESET

const isGeneration = (body: ChatBody | null) =>
  body?.model === PRAYER_PRESET || (Array.isArray(body?.modalities) && body.modalities.includes('image'))

/** Textos e imágenes del mensaje de usuario (contenido en texto plano o en partes), en orden. */
function partsOf(body: ChatBody): { texts: string[], imageUrls: string[] } {
  const texts: string[] = []
  const imageUrls: string[] = []
  for (const message of body.messages ?? []) {
    const content = message.content
    if (typeof content === 'string') texts.push(content)
    else if (Array.isArray(content)) {
      for (const part of content as { type?: unknown, text?: unknown, image_url?: { url?: unknown } }[]) {
        if (part.type === 'text' && typeof part.text === 'string') texts.push(part.text)
        if (part.type === 'image_url' && typeof part.image_url?.url === 'string') imageUrls.push(part.image_url.url)
      }
    }
  }
  return { texts, imageUrls }
}

const TEXT_BLOCK_RE = /^<peticion>\n([\s\S]*)\n<\/peticion>$/
/** La copia de la plantilla en el bucket (`server/utils/prayer-template.ts`): nunca se descarga, solo se reconoce. */
const TEMPLATE_URL_RE = /^https:\/\/[^?]*\/peticiones\/plantilla-[0-9a-f]{16}\.jpg(\?|$)/

function prayerCallOf(body: ChatBody): Omit<PrayerCall, 'status'> {
  const { texts, imageUrls } = partsOf(body)
  const first = imageUrls[0] ?? ''
  const templateKind = first.startsWith('data:image/jpeg') ? 'bytes' : TEMPLATE_URL_RE.test(first) ? 'url' : null
  const template = templateKind !== null
  return {
    model: typeof body.model === 'string' ? body.model : null,
    modalities: Array.isArray(body.modalities) ? body.modalities.filter((m): m is string => typeof m === 'string') : [],
    template,
    templateKind,
    imageConfig: body.image_config && typeof body.image_config === 'object' ? body.image_config as Record<string, unknown> : null,
    photos: template ? imageUrls.slice(1) : imageUrls,
    texts: texts.flatMap(text => TEXT_BLOCK_RE.exec(text)?.[1] ?? []),
    prompt: texts.join('\n'),
  }
}

function transcriptCallOf(body: ChatBody): Omit<TranscriptCall, 'status' | 'text'> {
  const { texts, imageUrls } = partsOf(body)
  return {
    model: typeof body.model === 'string' ? body.model : null,
    photo: imageUrls[0] ?? null,
    images: imageUrls.length,
    structured: body.response_format?.type === 'json_schema',
    prompt: texts.join('\n'),
  }
}

function completion(model: unknown, message: Record<string, unknown>) {
  return {
    id: `gen-${Date.now()}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: typeof model === 'string' ? model : 'stub',
    choices: [{ index: 0, message: { role: 'assistant', ...message }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 1000, completion_tokens: 1290, total_tokens: 2290 },
  }
}

const imageCompletion = (model: unknown, image: string | null) => completion(model, image
  ? { content: '', images: [{ type: 'image_url', image_url: { url: image } }] }
  : { content: 'No pude generar la imagen.' })

const transcriptCompletion = (model: unknown, text: string | null) =>
  completion(model, { content: JSON.stringify({ hasText: text !== null, text: text ?? '' }) })

export async function startAiStub(): Promise<{ url: string, close: () => Promise<void> }> {
  const png = `data:image/png;base64,${readFileSync(new URL('../../fixtures/files/imagen.png', import.meta.url)).toString('base64')}`
  let mode: StubMode = { ...DEFAULT_MODE }
  let calls: StubCalls = emptyCalls()
  /** Llamadas afectadas por `falla-una-vez` desde que se fijó el modo. */
  let failed = 0
  /** Lecturas que el stub está atendiendo ahora. */
  let reading = 0

  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk as Buffer)
    const raw = Buffer.concat(chunks).toString('utf8')
    const json = (status: number, payload: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(payload))
    }
    const noCredit = () => json(402, { error: { code: 402, message: 'Insufficient credits' } })
    const rejected = () => json(401, { error: { code: 401, message: 'User not found.' } })
    const broken = () => json(500, { error: { code: 500, message: 'stub failure' } })

    if (req.method === 'POST' && req.url === '/__stub/mode') {
      mode = { ...DEFAULT_MODE, ...(raw ? JSON.parse(raw) as Partial<StubMode> : {}) }
      failed = 0
      return json(200, mode)
    }
    if (req.method === 'POST' && req.url === '/__stub/reset') {
      mode = { ...DEFAULT_MODE }
      calls = emptyCalls()
      failed = 0
      return json(200, calls)
    }
    if (req.method === 'GET' && req.url === '/__stub/calls') return json(200, calls)

    // Exa (`NUXT_EXA_BASE_URL` apunta aquí): una fuente válida y un enlace que la interfaz debe descartar.
    if (req.method === 'POST' && req.url === '/search') {
      calls.searches.push(JSON.parse(raw))
      if (mode.scenario === 'web-falla') return broken()
      return json(200, {
        results: [
          { title: 'Fuente pública', url: 'https://example.org/fuente', highlights: ['Dato público'] },
          { title: 'Enlace inseguro', url: 'javascript:alert(1)', highlights: [] },
        ],
      })
    }

    if (req.method === 'POST' && req.url?.startsWith('/chat/completions')) {
      const body = raw ? JSON.parse(raw) as ChatBody : null
      const { match } = mode

      if (body && isAssistant(body)) {
        const call = assistantCallOf(body, raw)
        const affected = match === null || call.lastUser.includes(match)
        const has = (scenario: PrayerScenario | AssistantScenario) => affected && mode.scenario === scenario
        const record = (status: number) => calls.assistant.push({ ...call, status })
        if (has('sin-credito')) {
          record(402)
          return noCredit()
        }
        if (has('clave-rechazada')) {
          record(401)
          return rejected()
        }
        if (has('asistente-falla') || (has('falla-una-vez') && failed < FAIL_ONCE_CALLS)) {
          if (has('falla-una-vez')) failed++
          record(500)
          return broken()
        }
        record(200)
        const n = calls.assistant.length
        const deltas: Record<string, unknown>[] = []
        let finish = 'stop'
        const web = has('web') || has('web-falla')
        if ((web || has('consulta')) && call.roles.at(-1) === 'user') {
          const name = web ? ASSISTANT_WEB_SEARCH_TOOL : 'consultarCalendario'
          deltas.push({ role: 'assistant', tool_calls: [{ index: 0, id: `call_${n}`, type: 'function', function: { name, arguments: '{}' } }] })
          finish = 'tool_calls'
        }
        else {
          if (has('razonamiento')) deltas.push({ role: 'assistant', reasoning: 'Pienso en lo que me pidieron. ' }, { reasoning: 'Ya sé qué responder.' })
          const text = has('consulta') ? 'Según el calendario, no hay nadie asignado todavía.' : mode.assistantText ?? `Respuesta del asistente ${n}.`
          const words = text.split(/(?<= )/)
          deltas.push(...words.map((word, i) => (i === 0 && !has('razonamiento') ? { role: 'assistant', content: word } : { content: word })))
        }
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', 'connection': 'keep-alive' })
        let closed = false
        res.on('close', () => { closed = true })
        for (const delta of deltas) {
          if (closed) return
          res.write(`data: ${JSON.stringify(chunk(body.model, delta))}\n\n`)
          if (mode.assistantDelayMs > 0) await new Promise(r => setTimeout(r, mode.assistantDelayMs))
        }
        if (closed) return
        res.write(`data: ${JSON.stringify(chunk(body.model, {}, finish, { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 }))}\n\n`)
        res.write('data: [DONE]\n\n')
        return res.end()
      }

      if (body && isTranscription(body)) {
        const call = transcriptCallOf(body)
        const affected = match === null || (call.photo?.includes(match) ?? false)
        const has = (scenario: PrayerScenario) => affected && mode.scenario === scenario
        const record = (status: number, text: string | null = null) => calls.transcript.push({ ...call, status, text })
        calls.transcriptPeak = Math.max(calls.transcriptPeak, ++reading)
        try {
          if (mode.transcriptDelayMs > 0) await new Promise(r => setTimeout(r, mode.transcriptDelayMs))
        }
        finally {
          reading--
        }
        if (has('sin-credito')) {
          record(402)
          return noCredit()
        }
        if (has('clave-rechazada')) {
          record(401)
          return rejected()
        }
        if (has('lectura-falla')) {
          record(500)
          return broken()
        }
        const text = has('sin-texto') ? null : mode.transcriptText ?? `Texto leído ${calls.transcript.length + 1}`
        record(200, text)
        return json(200, transcriptCompletion(body.model, text))
      }

      if (body && isGeneration(body)) {
        const call = prayerCallOf(body)
        const affected = match === null || call.texts.some(text => text.includes(match))
        const has = (scenario: PrayerScenario) => affected && mode.scenario === scenario
        const record = (status: number) => calls.prayer.push({ ...call, status })
        if (has('lento')) await new Promise(r => setTimeout(r, mode.prayerDelayMs))
        if (has('sin-credito')) {
          record(402)
          return noCredit()
        }
        if (has('clave-rechazada')) {
          record(401)
          return rejected()
        }
        if (has('falla-una-vez') && failed < FAIL_ONCE_CALLS) {
          failed++
          record(500)
          return broken()
        }
        record(200)
        return json(200, imageCompletion(body.model, has('sin-imagen') ? null : png))
      }

      // No hay otro caso de uso: cualquier otra llamada es un error de la prueba.
      return json(400, { error: { code: 400, message: 'unexpected call: not an assistant chat, a transcription or a generation' } })
    }

    json(404, { error: { code: 404, message: 'not found' } })
  })

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>(resolve => server.close(() => resolve())),
  }
}
