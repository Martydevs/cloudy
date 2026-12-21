// Reglas compartidas del asistente: límites del mensaje, entradas de la API y título del chat.
import { describe, expect, it } from 'vitest'
import {
  ASSISTANT_MESSAGE_MAX,
  ASSISTANT_RATE_LIMIT,
  ASSISTANT_RETENTION_DAYS,
  ASSISTANT_THREAD_MAX_MESSAGES,
  ASSISTANT_TITLE_MAX,
} from '../../shared/constants/assistant'
import {
  ASSISTANT_MESSAGE_TOO_LONG,
  assistantChatInput,
  assistantRatingInput,
  assistantThreadsQuery,
  assistantTitle,
} from '../../shared/validation/assistant'

const ids = { threadId: '3f2504e0-4f89-11d3-9a0c-0305e82c3301', messageId: '9b2c1f0e-1d2c-4e5f-8a9b-0c1d2e3f4a5b' }

describe('límites del asistente', () => {
  it('son los del spec', () => {
    expect(ASSISTANT_MESSAGE_MAX).toBe(4000)
    expect(ASSISTANT_THREAD_MAX_MESSAGES).toBe(200)
    expect(ASSISTANT_TITLE_MAX).toBe(60)
    expect(ASSISTANT_RATE_LIMIT).toEqual({ limit: 60, windowSec: 3600 })
    expect(ASSISTANT_RETENTION_DAYS).toBe(30)
  })
})

describe('assistantChatInput', () => {
  it.each(['true', 'false', '1', '', null, 0, 1, {}, []])('rechaza el permiso no booleano %j', (webSearch) => {
    expect(assistantChatInput({ ...ids, text: 'Hola', webSearch }).ok).toBe(false)
  })

  it.each([true, false])('conserva el permiso %s', (webSearch) => {
    const data = { ...ids, text: 'Hola', webSearch }
    expect(assistantChatInput(data)).toEqual({ ok: true, data })
  })

  it('acepta 4 000 caracteres y rechaza 4 001 nombrando el límite', () => {
    expect(assistantChatInput({ ...ids, text: 'a'.repeat(4000) }).ok).toBe(true)
    const result = assistantChatInput({ ...ids, text: 'a'.repeat(4001) })
    expect(result).toEqual({ ok: false, errors: { text: ASSISTANT_MESSAGE_TOO_LONG } })
    expect(ASSISTANT_MESSAGE_TOO_LONG).toContain('4000')
  })

  it('rechaza un mensaje en blanco y recorta los bordes', () => {
    expect(assistantChatInput({ ...ids, text: '   ' }).ok).toBe(false)
    expect(assistantChatInput({ ...ids, text: '  Hola \n' })).toEqual({ ok: true, data: { ...ids, text: 'Hola', webSearch: false } })
  })

  it('exige ids de chat y de mensaje con forma de UUID (y los pasa a minúsculas)', () => {
    expect(assistantChatInput({ threadId: 'x', messageId: ids.messageId, text: 'Hola' }).ok).toBe(false)
    expect(assistantChatInput({ threadId: ids.threadId, text: 'Hola' }).ok).toBe(false)
    const upper = assistantChatInput({ ...ids, threadId: ids.threadId.toUpperCase(), text: 'Hola' })
    expect(upper.ok && upper.data.threadId).toBe(ids.threadId)
  })
})

describe('assistantRatingInput y assistantThreadsQuery', () => {
  it('solo up o down', () => {
    expect(assistantRatingInput({ rating: 'up' }).ok).toBe(true)
    expect(assistantRatingInput({ rating: 'down' }).ok).toBe(true)
    expect(assistantRatingInput({ rating: 'meh' }).ok).toBe(false)
  })

  it('cursor opcional', () => {
    expect(assistantThreadsQuery({})).toEqual({ ok: true, data: { cursor: undefined } })
    expect(assistantThreadsQuery({ cursor: 'abc' })).toEqual({ ok: true, data: { cursor: 'abc' } })
  })
})

describe('assistantTitle', () => {
  it('deja igual un mensaje corto y junta espacios y saltos de línea', () => {
    expect(assistantTitle('¿Quién está asignado el domingo?')).toBe('¿Quién está asignado el domingo?')
    expect(assistantTitle('  Hola\n\n  equipo  ')).toBe('Hola equipo')
  })

  it('corta en la última palabra completa, cierra con «…» y nunca pasa de 60', () => {
    const long = 'Necesito la lista de canciones que cantamos el domingo pasado en el servicio de la mañana'
    const title = assistantTitle(long)
    expect(title.length).toBeLessThanOrEqual(60)
    expect(title.endsWith('…')).toBe(true)
    expect(long.startsWith(title.slice(0, -1))).toBe(true)
    expect(title.at(-2)).not.toBe(' ')
  })

  it('una palabra larguísima se corta sin buscar espacio', () => {
    const title = assistantTitle('a'.repeat(100))
    expect(title).toBe(`${'a'.repeat(59)}…`)
  })

  // Regresión: el corte podía caer entre las dos mitades de un emoji y dejar una suelta (texto no válido).
  it('nunca parte un emoji: el título queda bien formado y no pasa de 60', () => {
    for (const lead of ['hey ', 'hey', 'he', 'h', '']) {
      const title = assistantTitle(lead + '😂'.repeat(40))
      expect(title.length).toBeLessThanOrEqual(60)
      expect(title.endsWith('…')).toBe(true)
      // Sin mitades sueltas: cada mitad alta va seguida de su mitad baja.
      expect(title).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/)
    }
  })

  it('exactamente 60 caracteres no se corta', () => {
    expect(assistantTitle('b'.repeat(60))).toBe('b'.repeat(60))
  })
})
