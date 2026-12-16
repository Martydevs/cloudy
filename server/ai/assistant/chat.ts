// Respuesta del chat del asistente con el AI SDK (change `assistant-chat-foundation`, D3/D4): convierte el historial
// guardado en mensajes del modelo, transmite la respuesta como flujo de mensajes de UI y avisa a la capa de aplicación al
// terminar (completa, detenida o fallida) para que guarde lo que corresponda. Sin BD: las consultas llegan inyectadas.
// - Sin mensaje de sistema: el preset lleva la persona y las reglas (decidido en la tarea 1.5; la fecha llega en el
//   resultado de `consultarCalendario`).
// - Como mucho cinco consultas: `isStepCount(6)` y, en el sexto paso, `toolChoice: 'none'` obliga a contestar.
// - Se consume el flujo en el servidor (`consumeStream`): si el cliente se va sin avisar, la respuesta se guarda igual.
import type { LanguageModel, UIMessage } from 'ai'
import { convertToModelMessages, createUIMessageStreamResponse, isStepCount, LoadAPIKeyError, RetryError, streamText, toUIMessageStream } from 'ai'
import { ASSISTANT_MAX_LOOKUPS } from '#shared/constants/assistant'
import type { AssistantLookups } from './tools'
import { buildAssistantTools } from './tools'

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
  /** Id (uuid) del mensaje de respuesta: el mismo con el que se guarda. */
  responseMessageId: string
  /** Se aborta cuando la persona pulsa «Detener» (el cliente cierra la conexión). */
  abortSignal?: AbortSignal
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

export function hasReplyContent(parts: UIMessage['parts']): boolean {
  return parts.some(part => (part.type === 'text' && part.text.trim() !== '') || part.type.startsWith('tool-'))
}

export async function streamAssistantReply(options: StreamAssistantReplyOptions): Promise<Response> {
  const tools = buildAssistantTools(options.lookups)
  const history = options.history as UIMessage[]
  const messages = await convertToModelMessages(history, { tools, ignoreIncompleteToolCalls: true })
  const cap = AbortSignal.timeout(HARD_CAP_MS)
  const signal = options.abortSignal ? AbortSignal.any([options.abortSignal, cap]) : cap
  let failure: AssistantReplyErrorCode | null = null

  const result = streamText({
    model: options.model,
    messages,
    tools,
    stopWhen: isStepCount(ASSISTANT_MAX_LOOKUPS + 1),
    prepareStep: ({ stepNumber }) => (stepNumber >= ASSISTANT_MAX_LOOKUPS ? { toolChoice: 'none' } : undefined),
    maxRetries: 1,
    timeout: { stepMs: STEP_TIMEOUT_MS },
    abortSignal: signal,
    // El error se informa una vez, en el flujo de UI (abajo); aquí solo se evita el registro por defecto con el detalle.
    onError: () => {},
  })
  // Sin `await`: mantiene viva la llamada aunque el cliente deje de leer, así `onEnd` siempre llega.
  void result.consumeStream({ onError: () => {} })

  const stream = toUIMessageStream({
    stream: result.stream,
    originalMessages: history,
    generateMessageId: () => options.responseMessageId,
    sendReasoning: true,
    // Los errores de las consultas llegan tal cual (los textos los escribe la capa de aplicación, en español).
    redactToolErrors: false,
    // Manda el primer error: los siguientes (p. ej. «no hubo salida») son consecuencia de él.
    onError: (error) => {
      failure ??= assistantErrorCode(error)
      return failure
    },
    onEnd: async ({ responseMessage, isAborted }) => {
      const parts = responseMessage.parts
      const status = failure ? 'failed' : isAborted || options.abortSignal?.aborted ? 'aborted' : 'completed'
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
  return createUIMessageStreamResponse({ stream })
}
