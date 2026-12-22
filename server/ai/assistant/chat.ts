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
import { ASSISTANT_MAX_LOOKUPS, ASSISTANT_MESSAGES, ASSISTANT_WEB_SEARCH_TOOL } from '#shared/constants/assistant'
import type { AssistantLookups } from './tools'
import { buildAssistantTools, webSchema } from './tools'
import type { WebSearch } from './web-search'

/** Tope de toda la respuesta, dentro de los 120 s de la función. */
const HARD_CAP_MS = 110_000
/** Cada intento de llamada al modelo (un paso). */
const STEP_TIMEOUT_MS = 60_000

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

export async function streamAssistantReply(options: StreamAssistantReplyOptions): Promise<Response> {
  const tools = buildAssistantTools(options.lookups, ASSISTANT_MAX_LOOKUPS, options.web)
  const history = options.history as UIMessage[]
  const messages = await convertToModelMessages(history, {
    tools: { ...tools, [ASSISTANT_WEB_SEARCH_TOOL]: webSchema }, ignoreIncompleteToolCalls: true,
  })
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
