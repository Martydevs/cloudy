// Reglas puras del chat del asistente en el navegador (`app/utils/assistant-chat.ts`): cuerpo de cada envío, traducción de
// errores a avisos y lectura de las partes (consultas, razonamiento, texto).
import { describe, expect, it } from 'vitest'
import {
  assistantChatError,
  assistantErrorMessage,
  assistantRequestBody,
  internalPage,
  isRetryable,
  messageText,
  reasoningText,
  RESTORE_TEXT_CODES,
  toolSummary,
  toolViews,
  webSources,
} from '../../app/utils/assistant-chat'
import { messages } from '../../app/utils/messages'

const httpError = (statusCode: number, body?: unknown) => ({ statusCode, responseBody: body === undefined ? '' : JSON.stringify(body), message: 'x' })

describe('assistantRequestBody', () => {
  it('manda solo el último mensaje de la persona (id y texto), nunca el historial', () => {
    const history = [
      { id: 'u1', role: 'user' as const, metadata: { webSearch: true }, parts: [{ type: 'text', text: 'Hola' }] },
      { id: 'a1', role: 'assistant' as const, parts: [{ type: 'text', text: '¡Hola!' }] },
      { id: 'u2', role: 'user' as const, parts: [{ type: 'text', text: '¿Quién ' }, { type: 'text', text: 'va?' }] },
    ]
    expect(assistantRequestBody('t1', history)).toEqual({ threadId: 't1', messageId: 'u2', text: '¿Quién va?', webSearch: false })
    // «Reintentar» (regenerate) con la respuesta fallida ya quitada: el mismo mensaje.
    expect(assistantRequestBody('t1', history.slice(0, 1))).toEqual({ threadId: 't1', messageId: 'u1', text: 'Hola', webSearch: true })
  })

  it('sin mensaje de la persona no hay envío', () => {
    expect(() => assistantRequestBody('t1', [])).toThrow()
  })
})

describe('messageText y reasoningText', () => {
  it('junta solo las partes de texto, o solo las de razonamiento', () => {
    const message = { parts: [{ type: 'reasoning', text: 'Pienso. ' }, { type: 'text', text: 'Uno' }, { type: 'step-start' }, { type: 'text', text: ' dos' }, { type: 'reasoning', text: 'Listo.' }, { type: 'text' }] }
    expect(messageText(message)).toBe('Uno dos')
    expect(reasoningText(message)).toBe('Pienso. Listo.')
    expect(reasoningText({ parts: [{ type: 'reasoning' }] })).toBe('')
  })
})

describe('assistantChatError', () => {
  it('antes de transmitir: por estado HTTP y código', () => {
    expect(assistantChatError(httpError(429, { data: { retryAfter: 600 } }))).toEqual({ code: 'rate_limited', retryAfter: 600 })
    expect(assistantChatError(httpError(429))).toEqual({ code: 'rate_limited', retryAfter: null })
    expect(assistantChatError(httpError(401)).code).toBe('session')
    expect(assistantChatError(httpError(403)).code).toBe('session')
    expect(assistantChatError(httpError(422, { data: { errors: { text: 'x' } } })).code).toBe('too_long')
    expect(assistantChatError(httpError(404, { data: { code: 'thread_not_found' } })).code).toBe('thread_not_found')
    expect(assistantChatError(httpError(503, { data: { code: 'not_configured' } })).code).toBe('not_configured')
    expect(assistantChatError(httpError(409, { data: { code: 'reply_in_progress' } })).code).toBe('reply_in_progress')
    expect(assistantChatError(httpError(409, { data: { code: 'chat_full' } })).code).toBe('chat_full')
    // Regresión: llegaba como `reply_failed` y «Reintentar» repetía el 409 para siempre.
    const conflict = assistantChatError(httpError(409, { data: { code: 'message_conflict' } }))
    expect(conflict.code).toBe('message_conflict')
    expect(isRetryable(conflict)).toBe(false)
    expect(assistantErrorMessage(conflict)).toBe(messages.assistant.alreadyAnswered)
    expect(assistantChatError(httpError(502)).code).toBe('reply_failed')
    // El cuerpo puede venir solo en el mensaje del error, o no ser JSON.
    expect(assistantChatError({ statusCode: 503, message: JSON.stringify({ data: { code: 'not_configured' } }) }).code).toBe('not_configured')
    expect(assistantChatError({ statusCode: 500, responseBody: '{roto' }).code).toBe('reply_failed')
  })

  it('durante la transmisión: el código que manda el servidor; red y demás, reply_failed', () => {
    expect(assistantChatError(new Error('not_configured'))).toEqual({ code: 'not_configured', retryAfter: null })
    expect(assistantChatError(new Error('reply_failed')).code).toBe('reply_failed')
    expect(assistantChatError(new TypeError('Failed to fetch')).code).toBe('reply_failed')
    expect(assistantChatError(null).code).toBe('reply_failed')
  })
})

describe('assistantErrorMessage, isRetryable y RESTORE_TEXT_CODES', () => {
  it('cada código tiene su texto en español', () => {
    const a = messages.assistant
    expect(assistantErrorMessage({ code: 'not_configured', retryAfter: null })).toBe(a.notConfigured)
    expect(assistantErrorMessage({ code: 'rate_limited', retryAfter: 90 })).toContain('2 minutos')
    expect(assistantErrorMessage({ code: 'rate_limited', retryAfter: 10 })).toContain('1 minuto')
    expect(assistantErrorMessage({ code: 'rate_limited', retryAfter: null })).toContain('más tarde')
    expect(assistantErrorMessage({ code: 'reply_in_progress', retryAfter: null })).toBe(a.replyInProgress)
    expect(assistantErrorMessage({ code: 'chat_full', retryAfter: null })).toContain('Nuevo chat')
    expect(assistantErrorMessage({ code: 'thread_not_found', retryAfter: null })).toBe(a.missingTitle)
    expect(assistantErrorMessage({ code: 'too_long', retryAfter: null })).toContain('4,000')
    expect(assistantErrorMessage({ code: 'session', retryAfter: null })).toBe(messages.common.sessionChanged)
    expect(assistantErrorMessage({ code: 'reply_failed', retryAfter: null })).toBe(a.replyFailed)
  })

  it('solo un fallo pasajero ofrece «Reintentar»; lo que no llegó al modelo devuelve el texto a la caja', () => {
    expect(isRetryable({ code: 'reply_failed', retryAfter: null })).toBe(true)
    expect(isRetryable({ code: 'not_configured', retryAfter: null })).toBe(false)
    expect(isRetryable({ code: 'rate_limited', retryAfter: 1 })).toBe(false)
    const failure = assistantChatError(httpError(503, { data: { code: 'web_search_not_configured' } }))
    expect(assistantErrorMessage(failure)).toBe(messages.assistant.webSearch.notConfigured)
    expect(RESTORE_TEXT_CODES).toContain(failure.code)
    expect(isRetryable(failure)).toBe(false)
  })
})

describe('consultas', () => {
  it('internalPage: solo rutas internas de Cloudy', () => {
    expect(internalPage('/calendario?fecha=2026-12-20')).toBe('/calendario?fecha=2026-12-20')
    expect(internalPage('/canciones')).toBe('/canciones')
    expect(internalPage('//evil.example')).toBeNull()
    expect(internalPage('https://evil.example')).toBeNull()
    expect(internalPage('javascript:alert(1)')).toBeNull()
    expect(internalPage(42)).toBeNull()
  })

  it('toolSummary: cuántos elementos trajo cada consulta', () => {
    expect(toolSummary('consultarCalendario', { dias: [1, 2] })).toBe('2 días de trabajo')
    expect(toolSummary('buscarCanciones', { canciones: [1] })).toBe('1 canción')
    expect(toolSummary('listarColeccionesDeCanciones', { colecciones: [] })).toBe('Sin resultados')
    expect(toolSummary('buscarSonidos', { sonidos: [1, 2, 3] })).toBe('3 sonidos')
    expect(toolSummary('listarPacksDeSonidos', { packs: [1] })).toBe('1 pack')
    expect(toolSummary('buscarVideos', { videos: [1, 2] })).toBe('2 videos')
    expect(toolSummary('listarPlaylistsDeYoutube', { listas: [1] })).toBe('1 lista')
    expect(toolSummary('otra', { x: [] })).toBeNull()
    expect(toolSummary('buscarVideos', { videos: 'no' })).toBeNull()
    expect(toolSummary('buscarVideos', null)).toBeNull()
  })

  it('webSources: solo enlaces https sin credenciales, una vez cada uno; sin título, el dominio', () => {
    expect(webSources({
      sources: [
        { title: ' Fuente ', url: 'https://example.org/dato' },
        { title: 'Repetida', url: 'https://example.org/dato' },
        { title: '  ', url: 'https://sin-titulo.test/a?b=1' },
        { url: 'https://otro.test' },
        null,
        'https://texto.test',
        ...['javascript:alert(1)', '//otra.test', 'http://otra.test', 'https://usuario@otra.test', 'https://[', 7].map(url => ({ title: 'Peligro', url })),
      ],
    })).toEqual([
      { url: 'https://example.org/dato', title: 'Fuente' },
      { url: 'https://sin-titulo.test/a?b=1', title: 'sin-titulo.test' },
      { url: 'https://otro.test/', title: 'otro.test' },
    ])
    for (const output of [null, undefined, 'x', {}, { sources: 'no' }]) expect(webSources(output)).toEqual([])
  })

  it('toolViews: la búsqueda web trae sus fuentes solo al terminar y nunca una página interna', () => {
    const output = { pagina: '/calendario', sources: [{ title: 'Fuente', url: 'https://example.org/dato' }] }
    const views = toolViews({
      parts: [
        { type: 'tool-buscarEnWeb', toolCallId: 'w1', state: 'input-available', input: {} },
        { type: 'tool-buscarEnWeb', toolCallId: 'w2', state: 'output-available', output },
        { type: 'tool-buscarEnWeb', toolCallId: 'w3', state: 'output-error', output, errorText: 'privado' },
      ],
    })
    expect(views).toEqual([
      { key: 'w1', name: 'buscarEnWeb', state: 'input-available', label: 'Buscando en la web', summary: null, page: null, web: true, sources: [] },
      { key: 'w2', name: 'buscarEnWeb', state: 'output-available', label: 'Búsqueda web completada', summary: null, page: null, web: true, sources: [{ url: 'https://example.org/dato', title: 'Fuente' }] },
      { key: 'w3', name: 'buscarEnWeb', state: 'output-error', label: messages.assistant.webSearch.failed, summary: null, page: null, web: true, sources: [] },
    ])
  })

  it('toolViews: nombre en español por estado, resumen y página solo al terminar', () => {
    const views = toolViews({
      parts: [
        { type: 'text', text: 'x' },
        { type: 'tool-consultarCalendario', toolCallId: 'c1', state: 'input-available', input: {} },
        { type: 'tool-buscarCanciones', toolCallId: 'c2', state: 'output-available', output: { canciones: [1, 2], pagina: '/canciones' } },
        { type: 'tool-buscarSonidos', toolCallId: 'c3', state: 'output-error', errorText: 'No se pudieron leer los sonidos.' },
        { type: 'tool-borrarArchivos', state: 'output-error' },
        { type: 'dynamic-tool', toolName: 'buscarVideos', toolCallId: 'c5', state: 'output-available', output: { videos: [], pagina: 'https://x' } },
        { type: 'tool-listarPacksDeSonidos', toolCallId: 'c6', state: 'raro' },
      ],
    })
    expect(views).toEqual([
      { key: 'c1', name: 'consultarCalendario', state: 'input-available', label: 'Consultando el calendario', summary: null, page: null, web: false, sources: [] },
      { key: 'c2', name: 'buscarCanciones', state: 'output-available', label: 'Canciones encontradas', summary: '2 canciones', page: '/canciones', web: false, sources: [] },
      { key: 'c3', name: 'buscarSonidos', state: 'output-error', label: 'No se pudieron buscar sonidos', summary: null, page: null, web: false, sources: [] },
      { key: 'borrarArchivos-3', name: 'borrarArchivos', state: 'output-error', label: 'Esa consulta no está disponible', summary: null, page: null, web: false, sources: [] },
      { key: 'c5', name: 'buscarVideos', state: 'output-available', label: 'Videos encontrados', summary: 'Sin resultados', page: null, web: false, sources: [] },
      { key: 'c6', name: 'listarPacksDeSonidos', state: 'input-available', label: 'Revisando packs de sonidos', summary: null, page: null, web: false, sources: [] },
    ])
  })
})
