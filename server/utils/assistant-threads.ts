// Chats del asistente (`/asistente`). Todo el SQL de `assistant_threads`, `assistant_messages` y `assistant_feedback` vive
// aquí: los endpoints no tocan drizzle (`architecture.spec.ts`). Los chats son privados: **cada sentencia filtra por el
// `user_id` de quien llama**, así un chat ajeno se comporta igual que uno que no existe (404), también para un admin.
import { and, asc, desc, eq, sql } from 'drizzle-orm'
import { createError } from 'h3'
import {
  ASSISTANT_MESSAGES,
  ASSISTANT_REPLY_SLOT_SECONDS,
  ASSISTANT_RETENTION_DAYS,
  ASSISTANT_THREAD_MAX_MESSAGES,
  ASSISTANT_THREADS_PAGE,
} from '#shared/constants/assistant'
import type { AssistantErrorCode, AssistantRatingValue } from '#shared/constants/assistant'
import type {
  AssistantMessagePart,
  AssistantStoredMessage,
  AssistantThreadDetail,
  AssistantThreadPage,
  AssistantThreadSummary,
} from '#shared/types/api'
import { assistantTitle } from '#shared/validation/assistant'
import { assistantFeedback, assistantMessages, assistantThreads } from '../db/schema'
import { decodeCursor, encodeCursor } from './pagination'

const BATCH = 500

const ERRORS: Record<Exclude<AssistantErrorCode, 'not_configured' | 'reply_failed'>, { status: number, message: string }> = {
  thread_not_found: { status: 404, message: ASSISTANT_MESSAGES.threadNotFound },
  message_not_found: { status: 404, message: ASSISTANT_MESSAGES.messageNotFound },
  reply_in_progress: { status: 409, message: ASSISTANT_MESSAGES.replyInProgress },
  chat_full: { status: 409, message: ASSISTANT_MESSAGES.chatFull },
  message_conflict: { status: 409, message: ASSISTANT_MESSAGES.messageConflict },
}

export function assistantError(code: keyof typeof ERRORS) {
  const { status, message } = ERRORS[code]
  return createError({ statusCode: status, statusMessage: status === 404 ? 'No encontrado' : 'Conflict', message, data: { code } })
}

/** Un turno abandonado (la función murió con el turno tomado) deja de bloquear pasados 130 s. */
const slotFree = () =>
  sql`(${assistantThreads.replyStartedAt} IS NULL OR ${assistantThreads.replyStartedAt} < now() - make_interval(secs => ${ASSISTANT_REPLY_SLOT_SECONDS}))`

const toIso = (value: Date | string) => new Date(value).toISOString()

/** El conductor puede devolver el JSON ya leído o como texto; entradas corruptas o sin `type` válido se descartan. */
function parseParts(value: unknown): AssistantMessagePart[] {
  let parts: unknown = value
  if (typeof value === 'string') {
    try {
      parts = JSON.parse(value) as unknown
    }
    catch {
      return []
    }
  }
  if (!Array.isArray(parts)) return []
  return parts.filter((part): part is AssistantMessagePart => {
    if (part === null || typeof part !== 'object' || Array.isArray(part)) return false
    const type = (part as { type?: unknown }).type
    return typeof type === 'string' && type.length > 0
  })
}

function toSummary(row: { id: string, title: string, lastMessageAt: Date }): AssistantThreadSummary {
  return { id: row.id, title: row.title, lastMessageAt: toIso(row.lastMessageAt) }
}

// ---------------------------------------------------------------- lectura

/** «Recientes» de quien llama: la actividad más reciente primero, de 30 en 30 (keyset). */
export async function listAssistantThreads(userId: string, cursor?: string): Promise<AssistantThreadPage> {
  const after = decodeCursor(cursor)
  const where = and(
    eq(assistantThreads.userId, userId),
    after
      ? sql`(date_trunc('milliseconds', ${assistantThreads.lastMessageAt}), ${assistantThreads.id}) < (${after.v}::timestamptz, ${after.id}::uuid)`
      : undefined,
  )
  const rows = await useDb()
    .select({ id: assistantThreads.id, title: assistantThreads.title, lastMessageAt: assistantThreads.lastMessageAt })
    .from(assistantThreads)
    .where(where)
    // Milisegundos: el cursor viaja como fecha de JS (ver `filesKeyset`).
    .orderBy(desc(sql`date_trunc('milliseconds', ${assistantThreads.lastMessageAt})`), desc(assistantThreads.id))
    .limit(ASSISTANT_THREADS_PAGE)
  const last = rows.at(-1)
  return {
    items: rows.map(toSummary),
    nextCursor: rows.length === ASSISTANT_THREADS_PAGE && last ? encodeCursor({ v: toIso(last.lastMessageAt), id: last.id }) : null,
  }
}

/** Un chat de quien llama con sus mensajes en orden y sus valoraciones; `null` si no existe o es de otra persona. */
export async function getAssistantThread(userId: string, id: string): Promise<AssistantThreadDetail | null> {
  const db = useDb()
  const [threads, messages] = await db.batch([
    db.select({
      id: assistantThreads.id,
      title: assistantThreads.title,
      createdAt: assistantThreads.createdAt,
      lastMessageAt: assistantThreads.lastMessageAt,
      replying: sql<boolean>`NOT ${slotFree()}`,
    }).from(assistantThreads).where(and(eq(assistantThreads.id, id), eq(assistantThreads.userId, userId))).limit(1),
    db.select({
      id: assistantMessages.id,
      role: assistantMessages.role,
      parts: assistantMessages.parts,
      webSearch: assistantMessages.webSearch,
      createdAt: assistantMessages.createdAt,
      rating: assistantFeedback.rating,
    })
      .from(assistantMessages)
      .innerJoin(assistantThreads, and(eq(assistantThreads.id, assistantMessages.threadId), eq(assistantThreads.userId, userId)))
      .leftJoin(assistantFeedback, and(eq(assistantFeedback.messageId, assistantMessages.id), eq(assistantFeedback.userId, userId)))
      .where(eq(assistantMessages.threadId, id))
      .orderBy(asc(assistantMessages.seq)),
  ])
  const thread = threads[0]
  if (!thread) return null
  return {
    ...toSummary(thread),
    createdAt: toIso(thread.createdAt),
    replying: Boolean(thread.replying),
    messages: messages.map((row): AssistantStoredMessage => ({
      id: row.id,
      role: row.role,
      parts: parseParts(row.parts),
      webSearch: row.webSearch,
      createdAt: toIso(row.createdAt),
      rating: row.role === 'assistant' ? row.rating ?? null : null,
    })),
  }
}

// ---------------------------------------------------------------- un turno de conversación

export interface AssistantTurnInput {
  userId: string
  threadId: string
  messageId: string
  text: string
  webSearch: boolean
}

/** Sin clave, rechazar antes de escribir. En reintentos manda el permiso guardado, no el del cuerpo. */
export async function requiresAssistantSearch(input: AssistantTurnInput): Promise<boolean> {
  const [stored] = await useDb().select({ webSearch: assistantMessages.webSearch })
    .from(assistantMessages)
    .innerJoin(assistantThreads, and(eq(assistantThreads.id, assistantMessages.threadId), eq(assistantThreads.userId, input.userId)))
    .where(and(eq(assistantMessages.threadId, input.threadId), eq(assistantMessages.id, input.messageId), eq(assistantMessages.role, 'user')))
    .limit(1)
  return stored?.webSearch ?? input.webSearch
}

export interface AssistantHistoryMessage {
  id: string
  role: 'user' | 'assistant'
  webSearch: boolean
  parts: AssistantMessagePart[]
}

/**
 * Empieza un turno: crea el chat si el id es nuevo (título = primer mensaje), toma el turno de respuesta y guarda el
 * mensaje de la persona **por su id** (`ON CONFLICT DO NOTHING`: un «Reintentar» nunca lo duplica). Devuelve el historial
 * hasta ese mensaje, que es lo que recibe el modelo. Errores: chat ajeno → 404, respuesta en curso → 409
 * `reply_in_progress`, chat lleno → 409 `chat_full` (en ambos casos el turno queda libre y no se guardó nada nuevo).
 */
export async function beginAssistantTurn(input: AssistantTurnInput): Promise<AssistantHistoryMessage[]> {
  const db = useDb()
  const { userId, threadId, messageId, text } = input

  // 1. Chat y turno, en una transacción: el UPDATE bloquea la fila, así dos envíos a la vez no pueden tomarlo los dos.
  const [, claimed, owner] = await db.batch([
    db.insert(assistantThreads)
      .values({ id: threadId, userId, title: assistantTitle(text) })
      .onConflictDoNothing({ target: assistantThreads.id }),
    db.update(assistantThreads)
      .set({ replyStartedAt: sql`now()` })
      .where(and(eq(assistantThreads.id, threadId), eq(assistantThreads.userId, userId), slotFree()))
      .returning({ id: assistantThreads.id }),
    db.select({ mine: sql<boolean>`${assistantThreads.userId} = ${userId}` })
      .from(assistantThreads)
      .where(eq(assistantThreads.id, threadId))
      .limit(1),
  ])
  if (!owner[0]?.mine) throw assistantError('thread_not_found')
  if (claimed.length === 0) throw assistantError('reply_in_progress')

  // 2. El mensaje (si no estaba) y el historial. Cada envío suma dos mensajes: se rechaza el que dejaría más de 200.
  //    Las dos sentencias comprueban al dueño por sí mismas (no dependen de que el paso 1 ya lo hiciera). En el INSERT va
  //    en el HAVING: un agregado sin GROUP BY da siempre una fila, así que un WHERE falso no lo impediría.
  const parts: AssistantMessagePart[] = [{ type: 'text', text }]
  const [, , history] = await db.batch([
    db.execute(sql`
      INSERT INTO assistant_messages (id, thread_id, role, parts, web_search, seq)
      SELECT ${messageId}::uuid, ${threadId}::uuid, 'user', ${JSON.stringify(parts)}::jsonb, ${input.webSearch}, coalesce(max(m.seq), 0) + 1
      FROM assistant_messages m
      WHERE m.thread_id = ${threadId}::uuid
      HAVING count(*) <= ${ASSISTANT_THREAD_MAX_MESSAGES - 2}
        AND EXISTS (SELECT 1 FROM assistant_threads t WHERE t.id = ${threadId}::uuid AND t.user_id = ${userId})
      ON CONFLICT (id) DO NOTHING
    `),
    db.update(assistantThreads)
      .set({ lastMessageAt: sql`now()` })
      .where(and(eq(assistantThreads.id, threadId), eq(assistantThreads.userId, userId))),
    db.select({
      id: assistantMessages.id,
      role: assistantMessages.role,
      parts: assistantMessages.parts,
      webSearch: assistantMessages.webSearch,
    })
      .from(assistantMessages)
      .innerJoin(assistantThreads, and(eq(assistantThreads.id, assistantMessages.threadId), eq(assistantThreads.userId, userId)))
      .where(eq(assistantMessages.threadId, threadId))
      .orderBy(asc(assistantMessages.seq)),
  ]).catch(async (error: unknown) => {
    // El turno ya está tomado (paso 1): si esto falla no puede quedarse así, o «Reintentar» recibiría 409 durante 130 s.
    await releaseAssistantTurn(userId, threadId).catch(() => { })
    throw error
  })

  const messages = history.map(row => ({ ...row, parts: parseParts(row.parts) }))
  const index = messages.findIndex(message => message.id === messageId)
  const problem = turnProblem(messages, index)
  if (problem) {
    await releaseAssistantTurn(userId, threadId)
    throw assistantError(problem)
  }
  return messages
}

/**
 * Por qué un turno no puede seguir, con el historial ya leído y la posición del mensaje enviado (`-1` si no se guardó).
 * Sin guardar: el chat estaba lleno o el id ya existía en otro chat. Guardado pero ya respondido (un reintento después de
 * una respuesta que sí llegó): no se contesta dos veces.
 */
export function turnProblem(messages: { role: string }[], index: number): 'chat_full' | 'message_conflict' | null {
  if (index === -1) return messages.length > ASSISTANT_THREAD_MAX_MESSAGES - 2 ? 'chat_full' : 'message_conflict'
  if (messages[index]!.role !== 'user' || index !== messages.length - 1) return 'message_conflict'
  return null
}

/** Guarda la respuesta (completa o detenida), mueve el chat arriba en «Recientes» y libera el turno, en un lote. */
export async function saveAssistantReply(input: { userId: string, threadId: string, messageId: string, parts: AssistantMessagePart[] }) {
  const db = useDb()
  const { userId, threadId, messageId, parts } = input
  await db.batch([
    db.execute(sql`
      INSERT INTO assistant_messages (id, thread_id, role, parts, seq)
      SELECT ${messageId}::uuid, t.id, 'assistant', ${JSON.stringify(parts)}::jsonb,
        coalesce((SELECT max(m.seq) FROM assistant_messages m WHERE m.thread_id = t.id), 0) + 1
      FROM assistant_threads t
      WHERE t.id = ${threadId}::uuid AND t.user_id = ${userId}
      ON CONFLICT (id) DO NOTHING
    `),
    db.update(assistantThreads)
      .set({ lastMessageAt: sql`now()`, replyStartedAt: null })
      .where(and(eq(assistantThreads.id, threadId), eq(assistantThreads.userId, userId))),
  ])
}

/** Libera el turno sin guardar nada (la respuesta falló antes de tener texto). */
export async function releaseAssistantTurn(userId: string, threadId: string) {
  await useDb().update(assistantThreads)
    .set({ replyStartedAt: null })
    .where(and(eq(assistantThreads.id, threadId), eq(assistantThreads.userId, userId)))
}

// ---------------------------------------------------------------- borrar y valorar

/** Borra un chat de quien llama (mensajes y valoraciones por cascada). `false` si no existe o es ajeno. */
export async function deleteAssistantThread(userId: string, id: string): Promise<boolean> {
  const rows = await useDb().delete(assistantThreads)
    .where(and(eq(assistantThreads.id, id), eq(assistantThreads.userId, userId)))
    .returning({ id: assistantThreads.id })
  return rows.length > 0
}

/** Valora una respuesta del asistente en un chat de quien llama (una por persona: cambiarla la reemplaza). */
export async function setAssistantRating(userId: string, messageId: string, rating: AssistantRatingValue): Promise<void> {
  const result = await useDb().execute(sql`
    INSERT INTO assistant_feedback (message_id, user_id, rating)
    SELECT m.id, ${userId}, ${rating}::assistant_rating
    FROM assistant_messages m
    INNER JOIN assistant_threads t ON t.id = m.thread_id
    WHERE m.id = ${messageId}::uuid AND m.role = 'assistant' AND t.user_id = ${userId}
    ON CONFLICT (message_id, user_id) DO UPDATE SET rating = excluded.rating, created_at = now()
    RETURNING message_id
  `)
  if (result.rows.length === 0) throw assistantError('message_not_found')
}

/** Quita la valoración de quien llama (sin valoración no cambia nada). */
export async function clearAssistantRating(userId: string, messageId: string): Promise<void> {
  await useDb().delete(assistantFeedback)
    .where(and(eq(assistantFeedback.messageId, messageId), eq(assistantFeedback.userId, userId)))
}

// ---------------------------------------------------------------- limpieza diaria

/** Borra, en lotes de 500, los chats sin mensajes en 30 días (mensajes y valoraciones por cascada). */
export async function purgeInactiveAssistantThreads(days: number = ASSISTANT_RETENTION_DAYS): Promise<number> {
  let total = 0
  for (; ;) {
    const rows = await useDb().delete(assistantThreads)
      .where(sql`${assistantThreads.id} IN (
        SELECT t.id FROM assistant_threads t
        WHERE t.last_message_at < now() - make_interval(days => ${days}::int)
        LIMIT ${BATCH}
      )`)
      .returning({ id: assistantThreads.id })
    total += rows.length
    if (rows.length < BATCH) return total
  }
}
