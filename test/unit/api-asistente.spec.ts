// Endpoints del asistente: guard de equipo, validación antes de consultar, orden de un envío (sin clave → 503 sin llamar a
// nadie; límite → 429 sin llamar al modelo; turno → 409), privacidad (404 igual que inexistente) y qué se guarda al terminar.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssistantReplyEnd } from '../../server/ai/assistant/chat'
import { assistantLogLine, finishAssistantTurn, shouldStoreReply } from '../../server/utils/assistant-chat'
import { expectGuarded, expectStatus, installNitro, loadHandler, makeEvent, UUID, UUID2 } from './helpers/nitro'

const ai = vi.hoisted(() => ({
  resolveAssistantChatModel: vi.fn(),
  streamAssistantReply: vi.fn(),
}))
vi.mock('#server/ai', async importOriginal => ({ ...await importOriginal<typeof import('#server/ai')>(), ...ai }))

const MSG = 'c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f'
const body = { threadId: UUID, messageId: MSG, text: 'Hola' }
const model = { modelId: '@preset/cloudy-assistant' }

beforeEach(() => {
  ai.resolveAssistantChatModel.mockReset().mockReturnValue(model)
  ai.streamAssistantReply.mockReset().mockResolvedValue(new Response('stream'))
  vi.spyOn(console, 'error').mockImplementation(() => { })
  vi.spyOn(console, 'warn').mockImplementation(() => { })
  vi.spyOn(console, 'info').mockImplementation(() => { })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('POST /api/asistente/chat', () => {
  const FILE = 'api/asistente/chat.post.ts'
  const send = async (payload: unknown = body) => (await loadHandler(FILE))(makeEvent({ body: payload }))

  it('exige sesión de equipo', async () => {
    installNitro()
    await expectGuarded(await loadHandler(FILE), { body })
  })

  it('un mensaje de 4 001 caracteres responde 422 nombrando el límite, sin tocar la base ni el modelo', async () => {
    const fake = installNitro()
    const error = await expectStatus(Promise.resolve().then(() => send({ ...body, text: 'a'.repeat(4001) })), 422)
    expect(JSON.stringify(error.data)).toContain('4000')
    expect(fake.calls).toHaveLength(0)
    expect(ai.streamAssistantReply).not.toHaveBeenCalled()
  })

  it.each(['true', null, 1])('rechaza webSearch=%j antes de consultar o escribir', async (webSearch) => {
    const fake = installNitro()
    await expectStatus(send({ ...body, webSearch }), 422)
    expect(fake.calls).toEqual([])
    expect(ai.streamAssistantReply).not.toHaveBeenCalled()
  })

  it.each([true, false])('sin clave de Exa rechaza antes de escribir (nuevo: %s)', async (fresh) => {
    const fake = installNitro([fresh ? [] : [{ webSearch: true }]])
    const failure = await expectStatus(send({ ...body, webSearch: fresh }), 503)
    expect(failure.data).toEqual({ code: 'web_search_not_configured' })
    expect(fake.calls.filter(c => ['insert', 'update', 'execute'].includes(c.method))).toEqual([])
    expect(ai.streamAssistantReply).not.toHaveBeenCalled()
  })

  it('sin clave permite repetir un mensaje guardado sin permiso pese al cuerpo manipulado', async () => {
    const history = [{ id: MSG, role: 'user', webSearch: false, parts: [{ type: 'text', text: 'Original' }] }]
    installNitro([[{ webSearch: false }], [{ count: 1 }], [], [{ id: UUID }], [{ mine: true }], { rows: [] }, [], history])
    await send({ ...body, webSearch: true })
    expect(ai.streamAssistantReply.mock.calls[0]![0].web).toBeUndefined()
  })

  it('al ganar otro envío el mismo id, solo se busca el texto que quedó guardado', async () => {
    const history = [{ id: MSG, role: 'user', webSearch: true, parts: [{ type: 'text', text: 'Original' }] }]
    installNitro([[{ count: 1 }], [], [{ id: UUID }], [{ mine: true }], { rows: [] }, [], history], {
      useRuntimeConfig: () => ({ exaApikey: 'prueba' }),
    })
    await send({ ...body, webSearch: false })
    expect(ai.streamAssistantReply.mock.calls[0]![0].web).toEqual({ key: 'prueba', text: 'Original', baseURL: undefined })
  })

  it('sin clave, un conflicto concurrente con permiso libera el turno sin enviar al modelo', async () => {
    const history = [{ id: MSG, role: 'user', webSearch: true, parts: [{ type: 'text', text: 'Original' }] }]
    const fake = installNitro([[], [{ count: 1 }], [], [{ id: UUID }], [{ mine: true }], { rows: [] }, [], history, []])
    expect((await expectStatus(send(), 503)).data).toEqual({ code: 'web_search_not_configured' })
    expect(fake.calls.filter(c => c.method === 'set').at(-1)!.args[0]).toEqual({ replyStartedAt: null })
    expect(ai.streamAssistantReply).not.toHaveBeenCalled()
  })

  const invalidPartsCases = [true, false].flatMap(webSearch => ([
    { webSearch, label: 'en blanco', parts: [{ type: 'text', text: '   ' }] },
    { webSearch, label: 'vacío', parts: [] },
    { webSearch, label: 'JSON corrupto', parts: '{malformado' },
    { webSearch, label: 'texto no string', parts: [{ type: 'text', text: 123 }] },
  ]))

  it.each(invalidPartsCases)(
    'sin texto válido (webSearch=$webSearch, parts=$label) libera el turno, registra el fallo y responde 502',
    async ({ webSearch, parts }) => {
      const history = [{ id: MSG, role: 'user', webSearch, parts }]
      const fake = installNitro(
        webSearch
          ? [[{ count: 1 }], [], [{ id: UUID }], [{ mine: true }], { rows: [] }, [], history, []]
          : [[], [{ count: 1 }], [], [{ id: UUID }], [{ mine: true }], { rows: [] }, [], history, []],
        webSearch ? { useRuntimeConfig: () => ({ exaApikey: 'prueba' }) } : {},
      )
      expect((await expectStatus(send({ ...body, text: 'Secreto de usuario', webSearch }), 502)).data).toEqual({ code: 'reply_failed' })
      expect(fake.calls.filter(c => c.method === 'set').at(-1)!.args[0]).toEqual({ replyStartedAt: null })
      expect(ai.streamAssistantReply).not.toHaveBeenCalled()
      const warn = vi.mocked(console.warn).mock.calls.flat().join(' ')
      expect(warn).toBe('[assistant] call status=failed code=reply_failed steps=0 tools=0 ms=0')
      expect(warn).not.toContain('Secreto')
    },
  )

  it('concatena y recorta múltiples partes de texto al enviar la consulta a Exa', async () => {
    const history = [{
      id: MSG,
      role: 'user',
      webSearch: true,
      parts: [
        { type: 'text', text: '   ' },
        { type: 'text', text: 'Pregunta ' },
        { type: 'text', text: 'real' },
      ],
    }]
    installNitro([[{ count: 1 }], [], [{ id: UUID }], [{ mine: true }], { rows: [] }, [], history], {
      useRuntimeConfig: () => ({ exaApikey: 'prueba' }),
    })
    await send({ ...body, webSearch: true })
    expect(ai.streamAssistantReply.mock.calls[0]![0].web).toEqual({
      key: 'prueba',
      baseURL: undefined,
      text: 'Pregunta real',
    })
  })

  it('un fallo al liberar el turno en el guard !lastText no impide responder 502 reply_failed ni registrar el aviso', async () => {
    const history = [{ id: MSG, role: 'user', webSearch: false, parts: [] }]
    installNitro([[], [{ count: 1 }], [], [{ id: UUID }], [{ mine: true }], { rows: [] }, [], history, new Error('neon')])
    expect((await expectStatus(send(), 502)).data).toEqual({ code: 'reply_failed' })
    expect(ai.streamAssistantReply).not.toHaveBeenCalled()
    expect(vi.mocked(console.warn).mock.calls.flat().join(' ')).toBe('[assistant] call status=failed code=reply_failed steps=0 tools=0 ms=0')
  })

  it('sin clave responde 503 not_configured sin contar el límite ni llamar a nadie', async () => {
    ai.resolveAssistantChatModel.mockReturnValue(null)
    const fake = installNitro()
    const error = await expectStatus(Promise.resolve().then(() => send()), 503)
    expect(error.data).toEqual({ code: 'not_configured' })
    expect(fake.calls).toHaveLength(0)
    expect(ai.streamAssistantReply).not.toHaveBeenCalled()
  })

  it('pasado el límite (61.º mensaje de la hora) responde 429 sin guardar nada ni llamar al modelo', async () => {
    const fake = installNitro([[], [{ count: 61 }]])
    const error = await expectStatus(Promise.resolve().then(() => send()), 429)
    expect((error.data as { retryAfter: number }).retryAfter).toBeGreaterThan(0)
    expect(fake.calls.find(c => c.method === 'values')!.args[0]).toMatchObject({ key: 'assistant:u1' })
    expect(fake.db.batch).not.toHaveBeenCalled()
    expect(ai.streamAssistantReply).not.toHaveBeenCalled()
  })

  it('con una respuesta en curso responde 409 reply_in_progress sin llamar al modelo', async () => {
    installNitro([[], [{ count: 1 }], [], [], [{ mine: true }]])
    const error = await expectStatus(Promise.resolve().then(() => send()), 409)
    expect(error.data).toEqual({ code: 'reply_in_progress' })
    expect(ai.streamAssistantReply).not.toHaveBeenCalled()
  })

  it('un chat ajeno responde 404, igual que uno inexistente', async () => {
    installNitro([[], [{ count: 1 }], [], [], [{ mine: false }]])
    expect((await expectStatus(Promise.resolve().then(() => send()), 404)).data).toEqual({ code: 'thread_not_found' })
  })

  it('transmite la respuesta con el historial guardado y las consultas de quien pregunta', async () => {
    const history = [{ id: MSG, role: 'user', parts: [{ type: 'text', text: 'Hola' }] }]
    installNitro([[], [{ count: 1 }], [], [{ id: UUID }], [{ mine: true }], { rows: [] }, [], history])
    const response = await send() as Response
    expect(await response.text()).toBe('stream')
    const options = ai.streamAssistantReply.mock.calls[0]![0]
    expect(options.model).toBe(model)
    expect(options.history).toEqual(history)
    expect(Object.keys(options.lookups).sort()).toEqual([
      'buscarCanciones', 'buscarSonidos', 'buscarVideos', 'consultarCalendario', 'listarColeccionesDeCanciones', 'listarPacksDeSonidos', 'listarPlaylistsDeYoutube',
    ])
    expect(options.responseMessageId).toMatch(/^[0-9a-f-]{36}$/)
    expect(options.abortSignal.aborted).toBe(false)
  })

  // Regresión: el cierre de la conexión se escuchaba después de las consultas a la base; un «Detener» temprano no se veía.
  it('si quien envió se fue antes de empezar, no llama al modelo y libera el turno', async () => {
    const history = [{ id: MSG, role: 'user', parts: [{ type: 'text', text: 'Hola' }] }]
    const fake = installNitro([[], [{ count: 1 }], [], [{ id: UUID }], [{ mine: true }], { rows: [] }, [], history, []])
    const handler = await loadHandler(FILE)
    const event = makeEvent({ body })
    const listeners = event.node.res.listenerCount('close')
    const pending = Promise.resolve(handler(event))
    // La conexión se cierra en cuanto el envío empieza, mientras el servidor todavía consulta la base.
    while (event.node.res.listenerCount('close') === listeners) await Promise.resolve()
    event.node.res.emit('close')
    const response = await pending as Response
    expect(response.status).toBe(204)
    expect(ai.streamAssistantReply).not.toHaveBeenCalled()
    expect(fake.calls.filter(c => c.method === 'set').at(-1)!.args[0]).toEqual({ replyStartedAt: null })
  })

  // Regresión: el flujo se cerraba antes de guardar; valorar o enviar justo después fallaba (404 / 409).
  it('el flujo no termina hasta que la respuesta está guardada', async () => {
    const history = [{ id: MSG, role: 'user', parts: [{ type: 'text', text: 'Hola' }] }]
    const fake = installNitro([[], [{ count: 1 }], [], [{ id: UUID }], [{ mine: true }], { rows: [] }, [], history, { rows: [] }, []])
    await send()
    const { onEnd } = ai.streamAssistantReply.mock.calls[0]![0] as { onEnd: (end: AssistantReplyEnd) => Promise<void> }
    const batches = fake.db.batch.mock.calls.length
    const saved = onEnd({ status: 'completed', parts: [{ type: 'text', text: 'Hola' }], hasContent: true, error: null, steps: 1, tools: 0 })
    expect(saved).toBeInstanceOf(Promise)
    await saved
    expect(fake.db.batch.mock.calls.length).toBe(batches + 1)
  })

  it('si falla antes de transmitir libera el turno y responde 502 reply_failed', async () => {
    ai.streamAssistantReply.mockRejectedValue(new Error('boom'))
    const history = [{ id: MSG, role: 'user', parts: [{ type: 'text', text: 'Hola' }] }]
    const fake = installNitro([[], [{ count: 1 }], [], [{ id: UUID }], [{ mine: true }], { rows: [] }, [], history, []])
    expect((await expectStatus(Promise.resolve().then(() => send()), 502)).data).toEqual({ code: 'reply_failed' })
    expect(ai.streamAssistantReply).toHaveBeenCalledOnce()
    expect(fake.calls.filter(c => c.method === 'set').at(-1)!.args[0]).toEqual({ replyStartedAt: null })
    expect(vi.mocked(console.warn).mock.calls.flat().join(' ')).toBe('[assistant] call status=failed code=reply_failed steps=0 tools=0 ms=0')
  })

  it('un fallo al liberar el turno en el catch antes de transmitir no impide responder 502 reply_failed ni registrar el aviso', async () => {
    ai.streamAssistantReply.mockRejectedValue(new Error('boom'))
    const history = [{ id: MSG, role: 'user', webSearch: false, parts: [{ type: 'text', text: 'Hola' }] }]
    installNitro([[], [{ count: 1 }], [], [{ id: UUID }], [{ mine: true }], { rows: [] }, [], history, new Error('neon')])
    expect((await expectStatus(send(), 502)).data).toEqual({ code: 'reply_failed' })
    expect(vi.mocked(console.warn).mock.calls.flat().join(' ')).toBe('[assistant] call status=failed code=reply_failed steps=0 tools=0 ms=0')
  })
})

describe('al terminar una respuesta', () => {
  const end = (changes: Partial<AssistantReplyEnd>): AssistantReplyEnd => ({
    status: 'completed', parts: [{ type: 'text', text: 'Hola' }], hasContent: true, error: null, steps: 1, tools: 0, ...changes,
  })
  const ids = { userId: 'u1', threadId: UUID, responseMessageId: UUID2 }

  it('se guarda una respuesta completa o detenida con contenido; un fallo o una vacía no', () => {
    expect(shouldStoreReply(end({}))).toBe(true)
    expect(shouldStoreReply(end({ status: 'aborted' }))).toBe(true)
    expect(shouldStoreReply(end({ status: 'aborted', hasContent: false }))).toBe(false)
    expect(shouldStoreReply(end({ status: 'failed', hasContent: true }))).toBe(false)
  })

  it('guardar: inserta el mensaje y libera el turno; fallo: solo libera el turno', async () => {
    const saved = installNitro([{ rows: [] }, []])
    await finishAssistantTurn(ids, end({}), Date.now())
    expect(saved.db.execute).toHaveBeenCalledOnce()

    const failed = installNitro([[]])
    await finishAssistantTurn(ids, end({ status: 'failed', error: 'reply_failed', hasContent: false }), Date.now())
    expect(failed.db.execute).not.toHaveBeenCalled()
    expect(failed.calls.find(c => c.method === 'set')!.args[0]).toEqual({ replyStartedAt: null })
  })

  // Regresión: si guardar fallaba el turno quedaba tomado 130 s y el registro decía «ok».
  it('si no se puede guardar, libera el turno igualmente, no rechaza y registra save_failed', async () => {
    const fake = installNitro([[]])
    fake.db.batch.mockRejectedValueOnce(new Error('neon'))
    await expect(finishAssistantTurn(ids, end({}), Date.now())).resolves.toBeUndefined()
    expect(fake.calls.filter(c => c.method === 'set').at(-1)!.args[0]).toEqual({ replyStartedAt: null })
    expect(vi.mocked(console.warn).mock.calls.flat().join(' ')).toContain('status=failed code=save_failed')
  })

  it('el registro lleva estado, código y números, nunca texto', async () => {
    expect(assistantLogLine(end({ steps: 2, tools: 1 }), 1234)).toBe('[assistant] call status=ok steps=2 tools=1 ms=1234')
    expect(assistantLogLine(end({ status: 'failed', error: 'not_configured', steps: 0 }), 5)).toBe('[assistant] call status=failed code=not_configured steps=0 tools=0 ms=5')
    installNitro([{ rows: [] }, []])
    await finishAssistantTurn(ids, end({ parts: [{ type: 'text', text: 'Secreto de la conversación' }] }), Date.now())
    const logged = vi.mocked(console.info).mock.calls.flat().join(' ')
    expect(logged).toContain('[assistant] call status=ok')
    expect(logged).not.toContain('Secreto')
  })
})

describe('GET /api/asistente/estado', () => {
  it('available según haya clave; exige sesión de equipo', async () => {
    installNitro()
    const handler = await loadHandler('api/asistente/estado.get.ts')
    expect(await handler(makeEvent())).toEqual({ available: true, webSearchAvailable: false })
    ai.resolveAssistantChatModel.mockReturnValue(null)
    expect(await handler(makeEvent())).toEqual({ available: false, webSearchAvailable: false })
    await expectGuarded(handler)
  })
})

describe('chats', () => {
  it('GET /hilos lista los de quien pide con su cursor', async () => {
    const listAssistantThreads = vi.fn(async () => ({ items: [], nextCursor: null }))
    installNitro([], { listAssistantThreads })
    const handler = await loadHandler('api/asistente/hilos/index.get.ts')
    expect(await handler(makeEvent({ url: '/api/asistente/hilos?cursor=abc' }))).toEqual({ items: [], nextCursor: null })
    expect(listAssistantThreads).toHaveBeenCalledWith('u1', 'abc')
    await expectGuarded(handler)
  })

  it('GET /hilos/:id: 404 si no es de quien pide (o no existe, o el id no es UUID)', async () => {
    const getAssistantThread = vi.fn(async () => null)
    installNitro([], { getAssistantThread })
    const handler = await loadHandler('api/asistente/hilos/[id].get.ts')
    expect((await expectStatus(Promise.resolve().then(() => handler(makeEvent({ params: { id: UUID } }))), 404)).data).toEqual({ code: 'thread_not_found' })
    expect(getAssistantThread).toHaveBeenCalledWith('u1', UUID)
    await expectStatus(Promise.resolve().then(() => handler(makeEvent({ params: { id: 'no-uuid' } }))), 404)
    await expectGuarded(handler, { params: { id: UUID } })
  })

  it('GET /hilos/:id devuelve el chat propio', async () => {
    const thread = { id: UUID, title: 'Hola', lastMessageAt: 'x', createdAt: 'x', replying: false, messages: [] }
    installNitro([], { getAssistantThread: vi.fn(async () => thread) })
    expect(await (await loadHandler('api/asistente/hilos/[id].get.ts'))(makeEvent({ params: { id: UUID } }))).toEqual(thread)
  })

  it('DELETE /hilos/:id: 204 el propio, 404 el ajeno', async () => {
    const deleteAssistantThread = vi.fn(async (_: string, id: string) => id === UUID)
    installNitro([], { deleteAssistantThread })
    const handler = await loadHandler('api/asistente/hilos/[id].delete.ts')
    const event = makeEvent({ method: 'DELETE', params: { id: UUID } })
    expect(await handler(event)).toBeNull()
    expect(event.node.res.statusCode).toBe(204)
    await expectStatus(Promise.resolve().then(() => handler(makeEvent({ method: 'DELETE', params: { id: UUID2 } }))), 404)
    await expectGuarded(handler, { method: 'DELETE', params: { id: UUID } })
  })
})

describe('valoraciones', () => {
  it('PUT valida la valoración antes de consultar y guarda la de quien pide', async () => {
    const setAssistantRating = vi.fn(async () => { })
    installNitro([], { setAssistantRating })
    const handler = await loadHandler('api/asistente/mensajes/[id]/valoracion.put.ts')
    await expectStatus(Promise.resolve().then(() => handler(makeEvent({ method: 'PUT', params: { id: UUID }, body: { rating: 'meh' } }))), 422)
    expect(setAssistantRating).not.toHaveBeenCalled()
    const event = makeEvent({ method: 'PUT', params: { id: UUID }, body: { rating: 'down' } })
    expect(await handler(event)).toBeNull()
    expect(setAssistantRating).toHaveBeenCalledWith('u1', UUID, 'down')
    expect(event.node.res.statusCode).toBe(204)
    await expectGuarded(handler, { method: 'PUT', params: { id: UUID }, body: { rating: 'up' } })
  })

  it('DELETE quita solo la valoración de quien pide', async () => {
    const clearAssistantRating = vi.fn(async () => { })
    installNitro([], { clearAssistantRating })
    const handler = await loadHandler('api/asistente/mensajes/[id]/valoracion.delete.ts')
    expect(await handler(makeEvent({ method: 'DELETE', params: { id: UUID } }))).toBeNull()
    expect(clearAssistantRating).toHaveBeenCalledWith('u1', UUID)
    await expectGuarded(handler, { method: 'DELETE', params: { id: UUID } })
  })
})
