// Validadores y reglas puras del asistente (`/asistente`). Cliente y servidor usan las mismas; el servidor es la autoridad.
import { ASSISTANT_MESSAGE_MAX, ASSISTANT_RATINGS, ASSISTANT_TITLE_MAX } from '../constants/assistant'
import { maxMessage, object, oneOf, optional, str, uuid } from './core'
import type { Field } from './core'

// El consentimiento no admite las conversiones de bool() ni los nulos de optional().
const webSearch: Field<boolean> = (input = false) => typeof input === 'boolean'
  ? { ok: true, value: input }
  : { ok: false, error: 'La búsqueda web debe ser verdadera o falsa' }

/** Las fuentes externas se validan tanto al recibirlas como al pintar un chat guardado. */
export function assistantSourceUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !/^https:\/\/[^/\\\s]/i.test(value) || /[\s\\]/.test(value) || !URL.canParse(value)) return null
  const url = new URL(value)
  return url.username || url.password ? null : url.href
}

/** Texto de un mensaje: sin espacios en los bordes, 1–4 000 caracteres. */
export const assistantMessageText = str({ max: ASSISTANT_MESSAGE_MAX })

/** Mensaje del límite, para la interfaz (nombra los 4 000). */
export const ASSISTANT_MESSAGE_TOO_LONG = maxMessage(ASSISTANT_MESSAGE_MAX)

/**
 * Lo único que manda el navegador por envío: el chat (id generado al enviar el primero), el id del mensaje (así un
 * «Reintentar» nunca lo duplica), su texto y el permiso de búsqueda. El historial lo lee el servidor.
 */
export const assistantChatInput = object({
  threadId: uuid(),
  messageId: uuid(),
  text: assistantMessageText,
  webSearch,
})

export const assistantRatingInput = object({
  rating: oneOf(ASSISTANT_RATINGS, 'Valoración no válida'),
})

export const assistantThreadsQuery = object({
  cursor: optional(str({ max: 200 })),
})

/**
 * Título de un chat a partir de su primer mensaje: los espacios repetidos y saltos de línea se juntan y, si pasa de 60
 * caracteres, se corta en la última palabra completa (si queda una razonable) y se cierra con «…». El corte nunca parte
 * un carácter de dos unidades (un emoji): una mitad suelta no es texto válido y la base podría rechazarla.
 */
export function assistantTitle(text: string, max: number = ASSISTANT_TITLE_MAX): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= max) return clean || 'Chat'
  let cut = clean.slice(0, max - 1)
  // Si el corte cayó entre las dos mitades de un par sustituto, se quita la primera mitad que quedó suelta.
  if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1)
  const space = cut.lastIndexOf(' ')
  const head = space >= Math.floor(max * 0.6) ? cut.slice(0, space) : cut
  return `${head.trimEnd()}…`
}
