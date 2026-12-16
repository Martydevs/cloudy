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
import { beginAssistantTurn, releaseAssistantTurn, saveAssistantReply } from './assistant-threads'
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
}

/** Qué hacer con lo que llegó: se guarda una respuesta completa o detenida que tenga algo; un fallo no deja nada. */
export function shouldStoreReply(end: Pick<AssistantReplyEnd, 'status' | 'hasContent'>): boolean {
  return end.status !== 'failed' && end.hasContent
}

/** Línea de registro de una respuesta: estado, código, pasos, consultas y milisegundos. */
export function assistantLogLine(end: Pick<AssistantReplyEnd, 'status' | 'error' | 'steps' | 'tools'>, ms: number): string {
  const status = end.status === 'completed' ? 'ok' : end.status
  return `[assistant] call status=${status}${end.error ? ` code=${end.error}` : ''} steps=${end.steps} tools=${end.tools} ms=${ms}`
}

/** Guarda (o descarta) la respuesta y libera el turno. Corre en segundo plano: el cliente pudo irse. */
export async function finishAssistantTurn(
  ids: { userId: string, threadId: string, responseMessageId: string },
  end: AssistantReplyEnd,
  startedAt: number,
): Promise<void> {
  try {
    if (shouldStoreReply(end)) {
      await saveAssistantReply({ userId: ids.userId, threadId: ids.threadId, messageId: ids.responseMessageId, parts: end.parts as AssistantMessagePart[] })
    }
    else {
      await releaseAssistantTurn(ids.userId, ids.threadId)
    }
  }
  finally {
    const log = end.status === 'failed' ? console.warn : console.info
    log(assistantLogLine(end, Date.now() - startedAt))
  }
}

/** Un envío: valida el estado del servicio y el límite, toma el turno y transmite la respuesta. */
export async function replyInAssistantThread(event: H3Event, profile: Pick<ProfileRow, 'userId'>, input: AssistantSendInput): Promise<Response> {
  const model = resolveAssistantChatModel(useRuntimeConfig())
  if (!model) {
    console.error('[assistant] not_configured')
    throw assistantNotConfigured()
  }
  await hitRateLimit(event, `assistant:${profile.userId}`, ASSISTANT_RATE_LIMIT)
  const history = await beginAssistantTurn({ userId: profile.userId, ...input })

  // «Detener» cierra la conexión: se aborta la llamada al modelo y se guarda lo recibido hasta ahí.
  const controller = new AbortController()
  const res = event.node?.res
  res?.once('close', () => {
    if (!res.writableFinished) controller.abort()
  })

  const startedAt = Date.now()
  const ids = { userId: profile.userId, threadId: input.threadId, responseMessageId: randomUUID() }
  try {
    return await streamAssistantReply({
      model,
      history,
      lookups: createAssistantLookups(profile),
      responseMessageId: ids.responseMessageId,
      abortSignal: controller.signal,
      onEnd: (end) => {
        runInBackground(() => finishAssistantTurn(ids, end, startedAt))
      },
    })
  }
  catch {
    // Falló antes de transmitir (p. ej. al convertir el historial): nada que guardar.
    await releaseAssistantTurn(profile.userId, input.threadId)
    console.warn('[assistant] call status=failed code=reply_failed steps=0 tools=0')
    throw createError({ statusCode: 502, statusMessage: 'Bad Gateway', message: ASSISTANT_MESSAGES.replyFailed, data: { code: 'reply_failed' } })
  }
}
