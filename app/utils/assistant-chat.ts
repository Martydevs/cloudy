// Reglas puras del chat del asistente en el navegador (change `assistant-chat-foundation`): qué manda cada envío, cómo se
// traduce un error a un aviso y cómo se leen las partes de un mensaje (texto, razonamiento, consultas). Sin Vue ni red,
// así se prueban solas.
import { ASSISTANT_WEB_SEARCH_TOOL } from '#shared/constants/assistant'
import type { AssistantMessagePart } from '#shared/types/api'
import { assistantSourceUrl } from '#shared/validation/assistant'
import { messages } from './messages'

/** Mensaje tal como lo pinta el hilo: el guardado y el que transmite el AI SDK tienen la misma forma. */
export interface AssistantViewMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  /** En un mensaje de la persona: `{ webSearch }`, el permiso de búsqueda web con el que se envió. */
  metadata?: unknown
  parts: readonly AssistantMessagePart[] | readonly { type: string }[]
}

/** Lo que la persona envía: el texto y su permiso de búsqueda web (vale solo para ese mensaje). */
export interface AssistantDraft {
  text: string
  webSearch: boolean
}

/** Texto de un mensaje: sus partes de texto, juntas. */
export function messageText(message: Pick<AssistantViewMessage, 'parts'>): string {
  return message.parts
    .map(part => (part.type === 'text' ? (part as { text?: unknown }).text : undefined))
    .filter((text): text is string => typeof text === 'string')
    .join('')
}

/**
 * Cuerpo de un envío: solo el mensaje nuevo de la persona (el último). El historial lo lee el servidor, así que un cliente
 * no puede inventar turnos anteriores; un «Reintentar» manda el mismo `messageId` y el servidor no lo duplica.
 */
export function assistantRequestBody(threadId: string, history: readonly AssistantViewMessage[]) {
  const last = history.findLast(message => message.role === 'user')
  if (!last) throw new Error('No hay mensaje que enviar')
  const metadata = last.metadata as { webSearch?: unknown } | undefined
  return { threadId, messageId: last.id, text: messageText(last), webSearch: metadata?.webSearch === true }
}

export type AssistantChatErrorCode =
  | 'not_configured'
  | 'web_search_not_configured'
  | 'rate_limited'
  | 'reply_in_progress'
  | 'chat_full'
  | 'thread_not_found'
  | 'too_long'
  | 'session'
  | 'message_conflict'
  | 'reply_failed'

export interface AssistantChatError {
  code: AssistantChatErrorCode
  /** Segundos hasta poder volver a enviar (429). */
  retryAfter: number | null
}

/** El envío no llegó al modelo: el texto vuelve a la caja y el mensaje sale del hilo (el servidor no lo guardó). */
export const RESTORE_TEXT_CODES: readonly AssistantChatErrorCode[] = ['rate_limited', 'reply_in_progress', 'chat_full', 'too_long', 'web_search_not_configured']

interface ErrorBody { data?: { code?: unknown, retryAfter?: unknown } }

function parseBody(text: unknown): ErrorBody | null {
  if (typeof text !== 'string' || !text.startsWith('{')) return null
  try {
    return JSON.parse(text) as ErrorBody
  }
  catch {
    return null
  }
}

/**
 * Traduce el error de un envío. Antes de transmitir llega como respuesta HTTP (el AI SDK lo envuelve con `statusCode` y el
 * cuerpo JSON); durante la transmisión, como el código que manda el servidor (`not_configured` / `reply_failed`).
 */
export function assistantChatError(error: unknown): AssistantChatError {
  const { statusCode, responseBody, message } = (error ?? {}) as { statusCode?: unknown, responseBody?: unknown, message?: unknown }
  if (typeof statusCode === 'number') {
    const body = parseBody(responseBody) ?? parseBody(message)
    const code = body?.data?.code
    const retryAfter = typeof body?.data?.retryAfter === 'number' ? body.data.retryAfter : null
    if (statusCode === 429) return { code: 'rate_limited', retryAfter }
    if (statusCode === 401 || statusCode === 403) return { code: 'session', retryAfter: null }
    if (statusCode === 422) return { code: 'too_long', retryAfter: null }
    if (statusCode === 404) return { code: 'thread_not_found', retryAfter: null }
    // `message_conflict`: ese mensaje ya tiene respuesta guardada (la conexión se cortó antes de verla). Reintentar no
    // sirve; quien llama vuelve a leer el chat (`useAssistantChat`).
    if (code === 'not_configured' || code === 'web_search_not_configured' || code === 'reply_in_progress' || code === 'chat_full' || code === 'message_conflict') return { code, retryAfter: null }
    return { code: 'reply_failed', retryAfter: null }
  }
  if (message === 'not_configured') return { code: 'not_configured', retryAfter: null }
  return { code: 'reply_failed', retryAfter: null }
}

/** Texto del aviso de cada error. */
export function assistantErrorMessage(error: AssistantChatError): string {
  switch (error.code) {
    case 'not_configured': return messages.assistant.notConfigured
    case 'web_search_not_configured': return messages.assistant.webSearch.notConfigured
    case 'rate_limited': return messages.assistant.rateLimited(error.retryAfter ? Math.max(1, Math.ceil(error.retryAfter / 60)) : null)
    case 'reply_in_progress': return messages.assistant.replyInProgress
    case 'chat_full': return messages.assistant.chatFull
    case 'thread_not_found': return messages.assistant.missingTitle
    case 'too_long': return messages.assistant.tooLong
    case 'session': return messages.common.sessionChanged
    case 'message_conflict': return messages.assistant.alreadyAnswered
    case 'reply_failed': return messages.assistant.replyFailed
  }
}

/** Solo un fallo pasajero ofrece «Reintentar»: el resto no se arregla reintentando el mismo mensaje. */
export const isRetryable = (error: AssistantChatError) => error.code === 'reply_failed'

// ---------------------------------------------------------------- partes de un mensaje

export interface AssistantToolView {
  key: string
  name: string
  state: 'input-streaming' | 'input-available' | 'output-available' | 'output-error'
  label: string
  /** Resumen legible del resultado (p. ej. «3 días»), o `null`. */
  summary: string | null
  /** Ruta de Cloudy de donde sale el resultado (`pagina`), o `null`. Una búsqueda web nunca la tiene. */
  page: string | null
  /** Es la búsqueda web: se pinta con sus fuentes externas, no como una consulta a Cloudy. */
  web: boolean
  /** Fuentes de una búsqueda web terminada; vacío en cualquier otro caso. */
  sources: AssistantSource[]
}

/** Fuente externa de una búsqueda web: enlace `https` ya validado y el título que se muestra. */
export interface AssistantSource {
  url: string
  title: string
}

const isToolPart = (part: { type: string }) => part.type.startsWith('tool-') || part.type === 'dynamic-tool'

/** `pagina` solo si es una ruta interna (empieza con una sola `/`): nunca un enlace externo que venga del modelo. */
export function internalPage(value: unknown): string | null {
  return typeof value === 'string' && /^\/(?!\/)[\w\-/?=&%.]*$/.test(value) ? value : null
}

const count = (n: number, singular: string, plural: string) => `${n} ${n === 1 ? singular : plural}`

/** Resumen corto del resultado de una consulta: cuántos elementos trajo. */
export function toolSummary(name: string, output: unknown): string | null {
  if (!output || typeof output !== 'object') return null
  const data = output as Record<string, unknown>
  const length = (key: string) => (Array.isArray(data[key]) ? (data[key] as unknown[]).length : null)
  const pick: Record<string, [string, string, string]> = {
    consultarCalendario: ['dias', 'día de trabajo', 'días de trabajo'],
    buscarCanciones: ['canciones', 'canción', 'canciones'],
    listarColeccionesDeCanciones: ['colecciones', 'colección', 'colecciones'],
    buscarSonidos: ['sonidos', 'sonido', 'sonidos'],
    listarPacksDeSonidos: ['packs', 'pack', 'packs'],
    buscarVideos: ['videos', 'video', 'videos'],
    listarPlaylistsDeYoutube: ['listas', 'lista', 'listas'],
  }
  const rule = pick[name]
  if (!rule) return null
  const n = length(rule[0])
  if (n === null) return null
  return n === 0 ? 'Sin resultados' : count(n, rule[1], rule[2])
}

/**
 * Fuentes de una búsqueda web: solo enlaces `https` sin credenciales (`assistantSourceUrl`), cada uno una vez; el resto
 * se descarta. Sin título, se muestra el dominio.
 */
export function webSources(output: unknown): AssistantSource[] {
  const list = (output as { sources?: unknown } | null | undefined)?.sources
  if (!Array.isArray(list)) return []
  const seen = new Set<string>()
  return list.flatMap((source: { url?: unknown, title?: unknown } | null) => {
    const url = assistantSourceUrl(source?.url)
    if (!url || seen.has(url)) return []
    seen.add(url)
    const title = typeof source?.title === 'string' && source.title.trim() ? source.title.trim() : new URL(url).hostname
    return [{ url, title }]
  })
}

/** Las consultas de un mensaje, listas para pintar (nombre en español, estado, resumen y página de origen). */
export function toolViews(message: Pick<AssistantViewMessage, 'parts'>): AssistantToolView[] {
  return message.parts.filter(isToolPart).map((raw, index) => {
    const part = raw as { type: string, toolName?: string, toolCallId?: string, state?: string, output?: unknown }
    const name = part.type === 'dynamic-tool' ? String(part.toolName ?? '') : part.type.slice('tool-'.length)
    const state = (['input-streaming', 'input-available', 'output-available', 'output-error'] as const)
      .find(s => s === part.state) ?? 'input-available'
    const labels = messages.assistant.tools[name] ?? messages.assistant.unknownTool
    const done = state === 'output-available'
    const web = name === ASSISTANT_WEB_SEARCH_TOOL
    return {
      key: part.toolCallId ?? `${name}-${index}`,
      name,
      state,
      label: state === 'output-error' ? labels.failed : done ? labels.done : labels.running,
      summary: done ? toolSummary(name, part.output) : null,
      page: done && !web ? internalPage((part.output as { pagina?: unknown } | undefined)?.pagina) : null,
      web,
      sources: done && web ? webSources(part.output) : [],
    }
  })
}

/** Razonamiento del mensaje (si el preset lo manda), junto. */
export function reasoningText(message: Pick<AssistantViewMessage, 'parts'>): string {
  return message.parts
    .filter(part => part.type === 'reasoning')
    .map(part => String((part as { text?: unknown }).text ?? ''))
    .join('')
}
