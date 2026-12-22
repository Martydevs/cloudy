// Capa de aplicación del chat del asistente (change `assistant-chat-foundation`, D3). Es la única que importa `#server/ai`
// para este caso de uso (`architecture.spec.ts`). Orden de un envío: sin clave → 503 `not_configured` (nadie es llamado);
// límite por persona (60 por hora, en Postgres) → 429; turno de respuesta y mensaje idempotente (`beginAssistantTurn`);
// transmisión; al terminar se guarda la respuesta (completa o detenida) o, si falló, no se guarda nada y se libera el turno.
// El registro lleva solo códigos y números, nunca texto de la conversación.
import { randomUUID } from 'node:crypto'
import type { H3Event } from 'h3'
import { createError } from 'h3'
import type { AssistantReplyEnd } from '#server/ai'
import { resolveAssistantChatModel, streamAssistantReply } from '#server/ai'
import { ASSISTANT_MESSAGES, ASSISTANT_RATE_LIMIT } from '#shared/constants/assistant'
import type { AssistantMessagePart } from '#shared/types/api'
import { createAssistantLookups } from './assistant-lookups'
import { beginAssistantTurn, releaseAssistantTurn, requiresAssistantSearch, saveAssistantReply } from './assistant-threads'
import { runInBackground } from './background'
import { hitRateLimit } from './rate-limit'
import type { ProfileRow } from './session'

export function assistantNotConfigured() {
  return createError({ statusCode: 503, statusMessage: 'Service Unavailable', message: ASSISTANT_MESSAGES.notConfigured, data: { code: 'not_configured' } })
}

/** `true` si hay clave de OpenRouter (con ella se usa el preset del asistente). No llama a nadie. */
export function assistantAvailable(): boolean {
  return resolveAssistantChatModel(useRuntimeConfig()) !== null
}

export interface AssistantSendInput {
  threadId: string
  messageId: string
  text: string
  webSearch: boolean
}

/** Qué hacer con lo que llegó: se guarda una respuesta completa o detenida que tenga algo; un fallo no deja nada. */
export function shouldStoreReply(end: Pick<AssistantReplyEnd, 'status' | 'hasContent'>): boolean {
  return end.status !== 'failed' && end.hasContent
}

/** Línea de registro de una respuesta: estado, código, pasos, consultas y milisegundos. */
export function assistantLogLine(end: Pick<AssistantReplyEnd, 'status' | 'steps' | 'tools'> & { error: string | null }, ms: number): string {
  const status = end.status === 'completed' ? 'ok' : end.status
  return `[assistant] call status=${status}${end.error ? ` code=${end.error}` : ''} steps=${end.steps} tools=${end.tools} ms=${ms}`
}

/**
 * Guarda (o descarta) la respuesta y libera el turno. Nunca rechaza. Si no se pudo guardar, el turno se libera igual (si
 * no, bloquearía el chat 130 s) y el registro dice `save_failed`.
 */
export async function finishAssistantTurn(
  ids: { userId: string, threadId: string, responseMessageId: string },
  end: AssistantReplyEnd,
  startedAt: number,
): Promise<void> {
  let saveFailed = false
  try {
    if (shouldStoreReply(end)) {
      await saveAssistantReply({ userId: ids.userId, threadId: ids.threadId, messageId: ids.responseMessageId, parts: end.parts as AssistantMessagePart[] })
    }
    else {
      await releaseAssistantTurn(ids.userId, ids.threadId)
    }
  }
  catch {
    saveFailed = true
    await releaseAssistantTurn(ids.userId, ids.threadId).catch(() => { })
  }
  const logged = saveFailed ? { ...end, status: 'failed' as const, error: 'save_failed' } : end
  const log = logged.status === 'failed' ? console.warn : console.info
  log(assistantLogLine(logged, Date.now() - startedAt))
}

/** Un envío: valida el estado del servicio y el límite, toma el turno y transmite la respuesta. */
export async function replyInAssistantThread(event: H3Event, profile: Pick<ProfileRow, 'userId'>, input: AssistantSendInput): Promise<Response> {
  const config = useRuntimeConfig()
  const model = resolveAssistantChatModel(config)
  if (!model) {
    console.error('[assistant] not_configured')
    throw assistantNotConfigured()
  }
  // «Detener» cierra la conexión: se aborta la llamada al modelo y se guarda lo recibido hasta ahí. Se escucha antes de
  // la primera espera: un cierre durante las consultas a la base ya habría pasado cuando se registrara después.
  const controller = new AbortController()
  const res = event.node?.res
  res?.once('close', () => {
    if (!res.writableFinished) controller.abort()
  })
  // Y si se cerró todavía antes (mientras se validaba la sesión), ese evento ya pasó: se mira el estado.
  if (res && !res.writableFinished && (res.destroyed || res.socket?.destroyed)) controller.abort()

  const turn = { userId: profile.userId, ...input }
  const key = config.exaApikey?.trim()
  const unavailable = () => createError({
    statusCode: 503, statusMessage: 'Service Unavailable', message: ASSISTANT_MESSAGES.webNotConfigured,
    data: { code: 'web_search_not_configured' },
  })
  if (!key && await requiresAssistantSearch(turn)) throw unavailable()
  await hitRateLimit(event, `assistant:${profile.userId}`, ASSISTANT_RATE_LIMIT)
  const history = await beginAssistantTurn(turn)
  // Un INSERT concurrente pudo ganar. El permiso y el texto siempre salen de la misma fila guardada.
  const last = history.at(-1)!
  if (last.webSearch && !key) {
    await releaseAssistantTurn(profile.userId, input.threadId)
    throw unavailable()
  }
  if (controller.signal.aborted) {
    // Quien envió ya se fue: no se llama al modelo. Su mensaje queda guardado sin respuesta (la página ofrece reintentar).
    await releaseAssistantTurn(profile.userId, input.threadId)
    console.info('[assistant] call status=aborted steps=0 tools=0 ms=0')
    return new Response(null, { status: 204 })
  }

  const lastText = last.parts
    .filter((part): part is { type: 'text', text: string } => part.type === 'text' && typeof part.text === 'string')
    .map(part => part.text)
    .join('')
    .trim()
  if (!lastText) {
    // Un mensaje `user` sin texto válido (p. ej. `parts` corruptas en base) no debe llegar al modelo ni a Exa.
    await releaseAssistantTurn(profile.userId, input.threadId).catch(() => { })
    console.warn(assistantLogLine({ status: 'failed', error: 'reply_failed', steps: 0, tools: 0 }, 0))
    throw createError({ statusCode: 502, statusMessage: 'Bad Gateway', message: ASSISTANT_MESSAGES.replyFailed, data: { code: 'reply_failed' } })
  }

  const startedAt = Date.now()
  const ids = { userId: profile.userId, threadId: input.threadId, responseMessageId: randomUUID() }
  try {
    return await streamAssistantReply({
      model,
      history,
      lookups: createAssistantLookups(profile),
      web: last.webSearch && key ? { key, baseURL: config.exaBaseUrl || undefined, text: lastText } : undefined,
      responseMessageId: ids.responseMessageId,
      abortSignal: controller.signal,
      // Se espera a guardar antes de cerrar el flujo: cuando el navegador ve la respuesta terminada, ya se puede valorar
      // y el turno está libre. Además va a segundo plano, por si el cliente se fue y la función terminaría antes.
      onEnd: (end) => {
        const saved = finishAssistantTurn(ids, end, startedAt)
        runInBackground(() => saved)
        return saved
      },
    })
  }
  catch {
    // Falló antes de transmitir (p. ej. al convertir el historial): nada que guardar.
    await releaseAssistantTurn(profile.userId, input.threadId).catch(() => { })
    console.warn(assistantLogLine({ status: 'failed', error: 'reply_failed', steps: 0, tools: 0 }, 0))
    throw createError({ statusCode: 502, statusMessage: 'Bad Gateway', message: ASSISTANT_MESSAGES.replyFailed, data: { code: 'reply_failed' } })
  }
}
