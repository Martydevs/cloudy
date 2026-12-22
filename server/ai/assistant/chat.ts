// Respuesta del chat del asistente con el AI SDK (change `assistant-chat-foundation`, D3/D4): convierte el historial
// guardado en mensajes del modelo, transmite la respuesta como flujo de mensajes de UI y avisa a la capa de aplicación al
// terminar (completa, detenida o fallida) para que guarde lo que corresponda. Sin BD: las consultas llegan inyectadas.
// - Sin mensaje de sistema: el preset lleva la persona y las reglas (decidido en la tarea 1.5; la fecha llega en el
//   resultado de `consultarCalendario`).
// - Como mucho cinco consultas: las cuenta `buildAssistantTools` (también si el modelo pide varias en un paso; se
//   ejecutan de una en una), y además `isStepCount(6)` con `toolChoice: 'none'` en el sexto paso obliga a contestar.
// - Un tiempo agotado (60 s por paso, 110 s en total) es un fallo, no un «Detener»: no se guarda nada y el navegador
//   recibe `reply_failed` con «Reintentar». Solo la señal de quien llama (`abortSignal`) cuenta como detenida.
// - Una consulta que no terminó (se detuvo a medias) no se guarda: al recargar se vería «consultando» para siempre.
// - Se consume el flujo en el servidor (`consumeStream`): si el cliente se va sin avisar, la respuesta se guarda igual.
import type { LanguageModel, UIMessage, UIMessageChunk } from 'ai'
import { convertToModelMessages, createUIMessageStreamResponse, isStepCount, LoadAPIKeyError, RetryError, streamText, toUIMessageStream } from 'ai'
import {
  ASSISTANT_HISTORY_KEEP_TOOL_TURNS,
  ASSISTANT_MAX_LOOKUPS,
  ASSISTANT_MESSAGES,
  ASSISTANT_MODEL_HISTORY_MAX_CHARS,
  ASSISTANT_WEB_SEARCH_TOOL,
} from '#shared/constants/assistant'
import type { AssistantLookups } from './tools'
import { ASSISTANT_TOOL_NAMES, buildAssistantTools, webSchema } from './tools'
import type { WebSearch } from './web-search'

/** Tope de toda la respuesta, dentro de los 120 s de la función. */
const HARD_CAP_MS = 110_000
/** Cada intento de llamada al modelo (un paso). */
const STEP_TIMEOUT_MS = 60_000
/** Sustituto de salidas de herramientas antiguas: ahorra contexto sin tocar lo guardado ni la UI. */
export const OMITTED_TOOL_OUTPUT = {
  omitido: true,
  nota: 'Resultado anterior omitido para ahorrar contexto; vuelve a consultar si lo necesitas.',
} as const
const ALLOWED_MODEL_TOOLS = new Set<string>([...ASSISTANT_TOOL_NAMES, ASSISTANT_WEB_SEARCH_TOOL])

/** `not_configured`: OpenRouter rechazó la clave o el preset (sin «Reintentar»). `reply_failed`: fallo pasajero. */
export type AssistantReplyErrorCode = 'not_configured' | 'reply_failed'

export interface AssistantReplyEnd {
  status: 'completed' | 'aborted' | 'failed'
  /** Partes del mensaje de respuesta tal como se transmitieron (texto, razonamiento, consultas). */
  parts: UIMessage['parts']
  /** Hay algo que guardar: texto no vacío o alguna consulta. */
  hasContent: boolean
  error: AssistantReplyErrorCode | null
  /** Pasos del modelo y consultas hechas (para el registro: solo números). */
  steps: number
  tools: number
}

export interface StreamAssistantReplyOptions {
  model: LanguageModel
  /** El historial guardado (partes de `UIMessage`), en orden, terminando en el mensaje de la persona. */
  history: { id: string, role: 'user' | 'assistant', parts: readonly object[] }[]
  lookups: AssistantLookups
  web?: WebSearch
  /** Id (uuid) del mensaje de respuesta: el mismo con el que se guarda. */
  responseMessageId: string
  /** Se aborta cuando la persona pulsa «Detener» (el cliente cierra la conexión). */
  abortSignal?: AbortSignal
  /** Tope de toda la respuesta en ms (por defecto 110 s). Las pruebas lo bajan. */
  capMs?: number
  onEnd: (end: AssistantReplyEnd) => Promise<void> | void
}

/** Estado HTTP de un error del proveedor, también si llega envuelto (reintentos, errores del flujo, `cause`). */
function statusOf(error: unknown, depth = 0): number | undefined {
  if (!error || typeof error !== 'object' || depth > 4) return undefined
  if (RetryError.isInstance(error)) return statusOf(error.lastError, depth + 1)
  const { statusCode, cause } = error as { statusCode?: unknown, cause?: unknown }
  return typeof statusCode === 'number' ? statusCode : statusOf(cause, depth + 1)
}

/**
 * Código de un fallo del flujo: clave o preset rechazados (401/403/404, o sin clave) → `not_configured`; el resto
 * (tiempo, red, 5xx, sin crédito) se puede reintentar.
 */
export function assistantErrorCode(error: unknown): AssistantReplyErrorCode {
  if (LoadAPIKeyError.isInstance(error)) return 'not_configured'
  const status = statusOf(error)
  return status === 401 || status === 403 || status === 404 ? 'not_configured' : 'reply_failed'
}

const isToolPart = (part: { type: string }) => part.type.startsWith('tool-') || part.type === 'dynamic-tool'

/**
 * Texto de error de una consulta para quien lo ve. Los nuestros ya están en español (se lanzan con `name` vacío, así
 * que llegan sin prefijo). Los del AI SDK (herramienta desconocida, entrada no válida) llegan como «AI_…Error: detalle en
 * inglés con los nombres de las herramientas»: se cambian por un texto fijo. El modelo sí recibe el detalle original.
 */
export function shownToolError(errorText: string): string {
  return /^\w*Error\b/.test(errorText) ? ASSISTANT_MESSAGES.lookupRejected : errorText
}

/**
 * Las partes que se guardan: todo menos las consultas que no llegaron a terminar (sin resultado ni error), con el texto de
 * error de las que fallaron ya en español.
 */
export function settledParts(parts: UIMessage['parts']): UIMessage['parts'] {
  return parts.flatMap((part) => {
    if (!isToolPart(part)) return [part]
    const tool = part as { state?: string, errorText?: unknown }
    if (tool.state === 'output-available') return [part]
    if (tool.state !== 'output-error') return []
    return [typeof tool.errorText === 'string' ? { ...part, errorText: shownToolError(tool.errorText) } as typeof part : part]
  })
}

export function hasReplyContent(parts: UIMessage['parts']): boolean {
  return parts.some(part => (part.type === 'text' && part.text.trim() !== '') || isToolPart(part))
}

export interface PrepareHistoryOptions {
  /** Cuántas respuestas recientes del asistente conservan intactas las salidas de sus herramientas. */
  keepToolTurns?: number
  /** Presupuesto máximo (en caracteres JSON) del historial que recibe el modelo. */
  maxChars?: number
}

function sanitizeHistoryPart(
  part: unknown,
  role: 'user' | 'assistant',
): UIMessage['parts'][number] | null {
  if (!part || typeof part !== 'object' || Array.isArray(part)) return null
  const record = part as Record<string, unknown>
  const type = record.type
  if (typeof type !== 'string') return null
  if (type === 'text') {
    return typeof record.text === 'string' && record.text.trim() !== ''
      ? { type: 'text', text: record.text } as UIMessage['parts'][number]
      : null
  }
  if (role === 'user') return null
  if (type === 'step-start') return { type: 'step-start' } as UIMessage['parts'][number]
  if (type === 'reasoning') return null
  if (!type.startsWith('tool-')) return null
  if (!ALLOWED_MODEL_TOOLS.has(type.slice('tool-'.length))) return null
  if (typeof record.toolCallId !== 'string' || record.toolCallId.trim() === '') return null
  const input = record.input && typeof record.input === 'object' && !Array.isArray(record.input) ? record.input : {}
  if (record.state === 'output-available') {
    return {
      type,
      toolCallId: record.toolCallId,
      state: 'output-available',
      input,
      output: record.output,
    } as UIMessage['parts'][number]
  }
  if (record.state === 'output-error') {
    const errorText = typeof record.errorText === 'string' ? shownToolError(record.errorText) : ASSISTANT_MESSAGES.lookupRejected
    return {
      type,
      toolCallId: record.toolCallId,
      state: 'output-error',
      input,
      errorText,
    } as UIMessage['parts'][number]
  }
  return null
}

/**
 * Endurece y compacta el historial antes de pasarlo al modelo (sin mutar lo guardado ni la UI):
 * - Seguridad: solo roles `user`/`assistant`, partes permitidas con lista blanca de campos, herramientas cerradas con
 *   `toolCallId` no vacío e `input` objeto, y errores pasados por `shownToolError`.
 * - Optimización (C4 / 2B): omite salidas de herramientas fuera de las últimas `keepToolTurns` respuestas sobrevivientes
 *   del asistente, descarta razonamientos previos y, si aun así se pasa de `maxChars`, recorta desde el inicio empezando
 *   siempre en un `user`.
 */
export function prepareHistoryForModel(
  history: StreamAssistantReplyOptions['history'],
  options: PrepareHistoryOptions = {},
): UIMessage[] {
  const keepToolTurns = Math.max(0, options.keepToolTurns ?? ASSISTANT_HISTORY_KEEP_TOOL_TURNS)
  const maxChars = Math.max(1, options.maxChars ?? ASSISTANT_MODEL_HISTORY_MAX_CHARS)
  const valid = history.filter(message => message.role === 'user' || message.role === 'assistant')
  // Primera pasada: sanea partes (manteniendo `output`) y conserva solo mensajes con contenido real (no solo `step-start`).
  const sanitized = valid.flatMap((message) => {
    const rawParts = Array.isArray(message.parts) ? message.parts : []
    const parts = rawParts
      .map(part => sanitizeHistoryPart(part, message.role))
      .filter((part): part is UIMessage['parts'][number] => part !== null)
    if (!parts.some(part => part.type !== 'step-start')) return []
    return [{ id: message.id, role: message.role, parts } as UIMessage]
  })
  // Segunda pasada: cuenta los turnos de asistente sobre los mensajes sobrevivientes y omite salidas antiguas sin mutar.
  const assistantIndices = sanitized.flatMap((message, index) => (message.role === 'assistant' ? [index] : []))
  const keepFrom = new Set(assistantIndices.slice(Math.max(0, assistantIndices.length - keepToolTurns)))
  const compacted = sanitized.map((message, index) => {
    if (message.role !== 'assistant' || keepFrom.has(index)) return message
    const parts = message.parts.map(part =>
      part.type.startsWith('tool-') && (part as { state?: string }).state === 'output-available'
        ? { ...part, output: OMITTED_TOOL_OUTPUT } as UIMessage['parts'][number]
        : part,
    )
    return { ...message, parts }
  })
  let start = 0
  if (compacted.length > 1) {
    const sizes = compacted.map(message => JSON.stringify(message).length)
    let total = 2 + sizes.reduce((sum, size) => sum + size, 0) + Math.max(0, compacted.length - 1)
    while (start < compacted.length - 1 && total > maxChars) {
      total -= sizes[start]! + 1
      start++
    }
  }
  while (start < compacted.length && compacted[start]!.role !== 'user') start++
  return start > 0 ? compacted.slice(start) : compacted
}

export async function streamAssistantReply(options: StreamAssistantReplyOptions): Promise<Response> {
  const tools = buildAssistantTools(options.lookups, ASSISTANT_MAX_LOOKUPS, options.web)
  const history = options.history as UIMessage[]
  const modelHistory = prepareHistoryForModel(options.history)
  const messages = await convertToModelMessages(modelHistory, {
    tools: { ...tools, [ASSISTANT_WEB_SEARCH_TOOL]: webSchema }, ignoreIncompleteToolCalls: true,
  })
  if (messages.length === 0 || modelHistory.at(-1)?.role !== 'user') {
    throw new Error('empty_history')
  }
  const cap = AbortSignal.timeout(options.capMs ?? HARD_CAP_MS)
  const signal = options.abortSignal ? AbortSignal.any([options.abortSignal, cap]) : cap
  /** La persona pulsó «Detener» (o se fue). Cualquier otro corte es un tiempo agotado. */
  const stopped = () => options.abortSignal?.aborted === true
  let failure: AssistantReplyErrorCode | null = null

  const result = streamText({
    model: options.model,
    messages,
    tools,
    stopWhen: isStepCount(ASSISTANT_MAX_LOOKUPS + 1),
    prepareStep: ({ stepNumber }) => (stepNumber >= ASSISTANT_MAX_LOOKUPS ? { toolChoice: 'none' } : undefined),
    toolCallConcurrency: 1,
    maxRetries: 1,
    timeout: { stepMs: STEP_TIMEOUT_MS },
    abortSignal: signal,
    // El error se informa una vez, en el flujo de UI (abajo); aquí solo se evita el registro por defecto con el detalle.
    onError: () => { },
  })
  // Sin `await`: mantiene viva la llamada aunque el cliente deje de leer, así `onEnd` siempre llega.
  void result.consumeStream({ onError: () => { } })

  const stream = toUIMessageStream({
    stream: result.stream,
    originalMessages: history,
    generateMessageId: () => options.responseMessageId,
    sendReasoning: true,
    // Los errores de las consultas no se ocultan aquí: los nuestros ya están en español y los del AI SDK se cambian por
    // un texto fijo más abajo (`shownToolError`), en lo que se transmite y en lo que se guarda.
    redactToolErrors: false,
    // Manda el primer error: los siguientes (p. ej. «no hubo salida») son consecuencia de él.
    onError: (error) => {
      failure ??= assistantErrorCode(error)
      return failure
    },
    onEnd: async ({ responseMessage, isAborted }) => {
      const parts = settledParts(responseMessage.parts)
      if (isAborted && !stopped()) failure ??= 'reply_failed'
      const status = failure ? 'failed' : isAborted || stopped() ? 'aborted' : 'completed'
      await options.onEnd({
        status,
        parts,
        hasContent: hasReplyContent(parts),
        error: failure,
        steps: parts.filter(part => part.type === 'step-start').length,
        tools: parts.filter(part => part.type.startsWith('tool-')).length,
      })
    },
  })
  // Un corte que no pidió la persona llega al navegador como error (con «Reintentar»), no como una respuesta detenida.
  const reported = stream.pipeThrough(new TransformStream<UIMessageChunk, UIMessageChunk>({
    transform(chunk, controller) {
      if (chunk.type === 'abort' && !stopped()) controller.enqueue({ type: 'error', errorText: 'reply_failed' })
      // El mismo texto que se guarda: el detalle en inglés del AI SDK no llega al navegador.
      else if (chunk.type === 'tool-output-error' || chunk.type === 'tool-input-error') controller.enqueue({ ...chunk, errorText: shownToolError(chunk.errorText) })
      else controller.enqueue(chunk)
    },
  }))
  return createUIMessageStreamResponse({ stream: reported })
}
