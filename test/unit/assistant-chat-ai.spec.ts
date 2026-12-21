// Capa de IA del chat del asistente (`server/ai/assistant/`) con un `MockLanguageModelV4`: herramientas cerradas, tope de
// consultas, códigos de error y qué recibe la capa de aplicación al terminar. Sin red ni proveedor real.
import { APICallError } from 'ai'
import Exa from 'exa-js'
import type { StreamAssistantReplyOptions } from '../../server/ai/assistant/chat'
import { MockLanguageModelV4 } from 'ai/test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssistantReplyEnd } from '../../server/ai/assistant/chat'
import { assistantErrorCode, hasReplyContent, settledParts, shownToolError, streamAssistantReply } from '../../server/ai/assistant/chat'
import type { AssistantLookups } from '../../server/ai/assistant/tools'
import { ASSISTANT_TOOL_NAMES, buildAssistantTools } from '../../server/ai/assistant/tools'
import { ASSISTANT_MESSAGES } from '../../shared/constants/assistant'
import { OPENROUTER_ASSISTANT_CHAT_MODEL, resolveAssistantChatModel } from '../../server/ai/providers/openrouter'

type Part = Record<string, unknown>
const USAGE = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
}
const finish = (unified = 'stop') => ({ type: 'finish', finishReason: { unified, raw: unified }, usage: USAGE })
const text = (...deltas: string[]): Part[] => [
  { type: 'stream-start', warnings: [] },
  { type: 'text-start', id: 't' },
  ...deltas.map(delta => ({ type: 'text-delta', id: 't', delta })),
  { type: 'text-end', id: 't' },
  finish(),
]
const call = (toolName: string, input: unknown, id = 'c1'): Part[] => [
  { type: 'stream-start', warnings: [] },
  { type: 'tool-call', toolCallId: id, toolName, input: JSON.stringify(input) },
  finish('tool-calls'),
]

function modelOf(...steps: (Part[] | Error)[]) {
  let index = 0
  return new MockLanguageModelV4({
    doStream: async () => {
      const step = steps[Math.min(index++, steps.length - 1)]!
      if (step instanceof Error) throw step
      return { stream: new ReadableStream({ start(c) { for (const p of step) c.enqueue(p); c.close() } }) as never }
    },
  })
}

function fakeLookups(): AssistantLookups & { calls: string[] } {
  const calls: string[] = []
  const make = (name: string, result: unknown) => async () => {
    calls.push(name)
    return result
  }
  return {
    calls,
    consultarCalendario: make('consultarCalendario', { hoy: { fecha: '2026-12-16', dia: 'miércoles' }, dias: [] }),
    buscarCanciones: make('buscarCanciones', { canciones: [] }),
    listarColeccionesDeCanciones: make('listarColeccionesDeCanciones', { colecciones: [] }),
    buscarSonidos: make('buscarSonidos', { sonidos: [] }),
    listarPacksDeSonidos: make('listarPacksDeSonidos', { packs: [] }),
    buscarVideos: make('buscarVideos', { videos: [] }),
    listarPlaylistsDeYoutube: make('listarPlaylistsDeYoutube', { listas: [] }),
  }
}

const history = [{ id: 'u-1', role: 'user' as const, parts: [{ type: 'text', text: '¿Quién va el domingo?' }] }]

async function run(model: MockLanguageModelV4, options: Partial<Pick<StreamAssistantReplyOptions, 'lookups' | 'abortSignal' | 'history' | 'web' | 'capMs'>> = {}) {
  const ends: AssistantReplyEnd[] = []
  const response = await streamAssistantReply({
    model,
    history: options.history ?? history,
    web: options.web,
    capMs: options.capMs,
    lookups: options.lookups ?? fakeLookups(),
    responseMessageId: 'r-1',
    abortSignal: options.abortSignal,
    onEnd: (end) => { ends.push(end) },
  })
  const body = await response.text()
  await vi.waitFor(() => expect(ends).toHaveLength(1))
  return { response, body, end: ends[0]! }
}

const apiError = (statusCode: number) =>
  new APICallError({ message: 'x', url: 'https://api.test', requestBodyValues: {}, statusCode, isRetryable: false })

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('resolveAssistantChatModel', () => {
  it('sin clave no hay modelo; con clave usa solo el preset del asistente', () => {
    expect(resolveAssistantChatModel({ openrouterApikey: ' ', openrouterBaseUrl: '' } as never)).toBeNull()
    const model = resolveAssistantChatModel({ openrouterApikey: 'k', openrouterBaseUrl: '' } as never)
    expect(model).not.toBeNull()
    expect((model as { modelId: string }).modelId).toBe(OPENROUTER_ASSISTANT_CHAT_MODEL)
    expect(OPENROUTER_ASSISTANT_CHAT_MODEL).toBe('@preset/cloudy-assistant')
  })
})

describe('búsqueda web por mensaje', () => {
  const web = { key: 'clave-privada', text: '¿Qué clima hará mañana?' }
  const result = { results: [{ url: 'https://example.org', title: 'Datos', highlights: ['Sol'] }] }
  const spy = () => vi.spyOn(Exa.prototype, 'search').mockResolvedValue(result as never)

  it('la consulta exacta no lleva nombres de Cloudy, historial ni resultados del mismo turno', async () => {
    const search = spy()
    const logs = [console.error, vi.spyOn(console, 'warn'), vi.spyOn(console, 'info')]
    const lookups = fakeLookups()
    lookups.consultarCalendario = async () => ({ dias: ['PRIVADO_CLOUDY'] })
    const model = modelOf(call('consultarCalendario', {}, 'a'), call('buscarEnWeb', {}, 'b'), text('Sol.'))
    const { end } = await run(model, {
      web, lookups, history: [
        ...history, { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: 'PRIVADO_ASISTENTE' }] },
        { id: 'u2', role: 'user', parts: [{ type: 'text', text: web.text }] },
      ]
    })
    expect(JSON.stringify(model.doStreamCalls[1]!.prompt)).toContain('PRIVADO_CLOUDY')
    expect(search).toHaveBeenCalledExactlyOnceWith(web.text, {
      type: 'auto', objective: 'Find reliable sources that answer the user’s current question.', contents: { highlights: true },
    }, { signal: expect.any(AbortSignal), timeout: 15000 })
    expect(end.parts).toContainEqual(expect.objectContaining({ type: 'tool-buscarEnWeb', state: 'output-available' }))
    expect(JSON.stringify(logs.map(log => vi.mocked(log).mock.calls))).not.toMatch(/PRIVADO|clima|clave-privada|example\\.org/)
  })

  it.each([{ query: 'otro' }, { objective: 'otro' }])('rechaza argumentos del modelo %j', async (input) => {
    const search = spy()
    const { end } = await run(modelOf(call('buscarEnWeb', input), text('Sin consulta.')), { web })
    expect(search).not.toHaveBeenCalled()
    expect(end.parts).toContainEqual(expect.objectContaining({ state: 'output-error' }))
  })

  it('limita por bytes incluso con texto multibyte y descarta las URL inseguras o demasiado largas', async () => {
    spy().mockResolvedValue({
      results: [
        { url: 'javascript:alert(1)' },
        { url: `https://example.org/${'x'.repeat(1024)}` },
        { url: 'https://fuente.test/' },
        ...Array.from({ length: 30 }, (_, n) => ({
          url: `https://example.org/${n}`, title: 'Fuente', highlights: ['界'.repeat(500), '界'.repeat(500)],
        })),
      ]
    } as never)
    const { end } = await run(modelOf(call('buscarEnWeb', {}), text('Datos.')), { web })
    const part = end.parts.find(p => p.type === 'tool-buscarEnWeb') as { output: { sources: { title: string }[] } }
    expect(part.output.sources[0]).toEqual({ url: 'https://fuente.test/', title: 'fuente.test', highlights: [] })
    expect(part.output.sources[1]!.title).toBe('Fuente')
    expect(Buffer.byteLength(JSON.stringify(part.output))).toBeLessThanOrEqual(6000)
  })

  it('no entrega al modelo más de veinte fuentes aunque sean cortas', async () => {
    spy().mockResolvedValue({ results: Array.from({ length: 25 }, (_, n) => ({ url: `https://fuente.test/${n}` })) } as never)
    const { end } = await run(modelOf(call('buscarEnWeb', {}), text('Datos.')), { web })
    const part = end.parts.find(p => p.type === 'tool-buscarEnWeb') as { output: { sources: unknown[] } }
    expect(part.output.sources).toHaveLength(20)
  })

  it('autorizar no implica buscar ni mostrar fuentes', async () => {
    const search = spy()
    const { end } = await run(modelOf(text('Hola.')), { web })
    expect(end.tools).toBe(0)
    expect(search).not.toHaveBeenCalled()
  })

  it('cuenta juntas las consultas y los fallos en un paso, sin exponer el error externo', async () => {
    const search = spy().mockRejectedValue(new Error('PRIVADO_EXA'))
    const lookups = fakeLookups()
    const many = [
      { type: 'stream-start', warnings: [] },
      ...Array.from({ length: 7 }, (_, i) => call(i % 2 ? 'buscarSonidos' : 'buscarEnWeb', {}, `c${i}`)[1]!),
      finish('tool-calls'),
    ]
    const { body, end } = await run(modelOf(many, text('No pude consultar la web.')), { web, lookups })
    expect(search).toHaveBeenCalledTimes(3)
    expect(lookups.calls).toHaveLength(2)
    expect(end.parts.filter(p => 'errorText' in p && p.errorText === ASSISTANT_MESSAGES.lookupLimit)).toHaveLength(2)
    expect(end.status).toBe('completed')
    expect(body).toContain(ASSISTANT_MESSAGES.webFailed)
    expect(body).not.toMatch(/PRIVADO_EXA|"sources"/)
  })

  it('el plazo del turno cancela también la búsqueda', async () => {
    const search = spy().mockImplementation(async (_, __, request) => {
      const { promise, reject } = Promise.withResolvers<never>()
      request!.signal!.addEventListener('abort', () => reject(request!.signal!.reason), { once: true })
      return promise
    })
    const { end } = await run(modelOf(call('buscarEnWeb', {}), text('Sin datos.')), { web, capMs: 100 })
    expect(search.mock.calls[0]![2]!.signal!.aborted).toBe(true)
    expect(end.status).toBe('failed')
  })
})

describe('streamAssistantReply', () => {
  it('transmite el texto con el id de respuesta y avisa completed con las partes; sin mensaje de sistema', async () => {
    const model = modelOf(text('El domingo ', 'van Ana y Luis.'))
    const { response, body, end } = await run(model)
    expect(response.headers.get('x-vercel-ai-ui-message-stream')).toBe('v1')
    expect(body).toContain('"messageId":"r-1"')
    expect(end).toMatchObject({ status: 'completed', hasContent: true, error: null, tools: 0 })
    expect(end.parts.filter(p => p.type === 'text').map(p => (p as { text: string }).text).join('')).toBe('El domingo van Ana y Luis.')
    const prompt = model.doStreamCalls[0]!.prompt
    expect(prompt.some(m => m.role === 'system')).toBe(false)
    expect(prompt.at(-1)).toMatchObject({ role: 'user' })
    // El modelo recibe exactamente las siete consultas.
    expect(model.doStreamCalls[0]!.tools!.map(t => t.name).sort()).toEqual([...ASSISTANT_TOOL_NAMES].sort())
  })

  it('una consulta: se ejecuta, queda como parte tool-* con su salida y la respuesta sigue', async () => {
    const lookups = fakeLookups()
    const { end } = await run(modelOf(call('consultarCalendario', {}), text('Nadie todavía.')), { lookups })
    expect(lookups.calls).toEqual(['consultarCalendario'])
    const tool = end.parts.find(p => p.type === 'tool-consultarCalendario') as { state: string, output: unknown }
    expect(tool.state).toBe('output-available')
    expect(tool.output).toMatchObject({ hoy: { fecha: '2026-12-16' } })
    expect(end).toMatchObject({ status: 'completed', tools: 1 })
  })

  it('como mucho cinco consultas: el sexto paso va con toolChoice none', async () => {
    const lookups = fakeLookups()
    const steps = Array.from({ length: 6 }, (_, i) => call('buscarCanciones', { consulta: `x${i}` }, `c${i}`))
    const model = modelOf(...steps, text('Con lo que hay.'))
    await run(model, { lookups })
    expect(lookups.calls).toHaveLength(5)
    expect(model.doStreamCalls).toHaveLength(6)
    expect(model.doStreamCalls[5]!.toolChoice).toEqual({ type: 'none' })
    expect(model.doStreamCalls[4]!.toolChoice).not.toEqual({ type: 'none' })
  })

  // Regresión: el tope contaba pasos. Un modelo que pide varias consultas en un mismo paso se lo saltaba.
  it('como mucho cinco consultas aunque el modelo pida siete en un solo paso: las dos de más no se ejecutan y la respuesta sigue', async () => {
    const lookups = fakeLookups()
    const many: Part[] = [
      { type: 'stream-start', warnings: [] },
      ...Array.from({ length: 7 }, (_, i) => ({ type: 'tool-call', toolCallId: `p${i}`, toolName: 'buscarCanciones', input: JSON.stringify({ consulta: `x${i}` }) })),
      finish('tool-calls'),
    ]
    const { end } = await run(modelOf(many, text('Con lo que hay.')), { lookups })
    expect(lookups.calls).toHaveLength(5)
    const tools = end.parts.filter(p => p.type === 'tool-buscarCanciones') as { state: string, errorText?: string }[]
    expect(tools.filter(t => t.state === 'output-available')).toHaveLength(5)
    expect(tools.filter(t => t.state === 'output-error').map(t => t.errorText)).toEqual([ASSISTANT_MESSAGES.lookupLimit, ASSISTANT_MESSAGES.lookupLimit])
    expect(end).toMatchObject({ status: 'completed', tools: 7 })
  })

  it('una herramienta desconocida no ejecuta nada y la respuesta sigue', async () => {
    const lookups = fakeLookups()
    const { body, end } = await run(modelOf(call('borrarArchivos', { todo: true }), text('No puedo hacer eso.')), { lookups })
    expect(lookups.calls).toEqual([])
    const failed = end.parts.filter(p => (p as { state?: string }).state === 'output-error') as { errorText: string }[]
    expect(failed).toHaveLength(1)
    // Regresión: el detalle del AI SDK (en inglés, con los nombres de las herramientas) llegaba al navegador y se guardaba.
    expect(failed[0]!.errorText).toBe(ASSISTANT_MESSAGES.lookupRejected)
    expect(body).not.toContain('AI_NoSuchToolError')
    expect(body).not.toContain('Available tools')
    expect(end.status).toBe('completed')
  })

  it('una consulta que falla llega al modelo como error de esa consulta (texto en español) y la respuesta sigue', async () => {
    const lookups = fakeLookups()
    lookups.consultarCalendario = async () => { throw Object.assign(new Error('No se pudo leer el calendario.'), { name: '' }) }
    const model = modelOf(call('consultarCalendario', {}), text('No pude leer el calendario.'))
    const { end } = await run(model, { lookups })
    const tool = end.parts.find(p => p.type === 'tool-consultarCalendario') as { state: string, errorText: string }
    expect(tool).toMatchObject({ state: 'output-error', errorText: 'No se pudo leer el calendario.' })
    expect(end.status).toBe('completed')
  })

  it('el preset rechazado (401/403/404) falla como not_configured, sin contenido que guardar', async () => {
    const { body, end } = await run(modelOf(apiError(404)))
    expect(body).toContain('"errorText":"not_configured"')
    expect(end).toMatchObject({ status: 'failed', error: 'not_configured', hasContent: false })
  })

  it('un fallo pasajero (500, sin crédito) falla como reply_failed', async () => {
    const { body, end } = await run(modelOf(apiError(500)))
    expect(body).toContain('"errorText":"reply_failed"')
    expect(end).toMatchObject({ status: 'failed', error: 'reply_failed' })
    expect((await run(modelOf(apiError(402)))).end.error).toBe('reply_failed')
  })

  it('«Detener» (abortar) avisa aborted con lo recibido hasta ahí', async () => {
    const controller = new AbortController()
    const model = new MockLanguageModelV4({
      doStream: async ({ abortSignal }) => ({
        stream: new ReadableStream({
          async start(c) {
            c.enqueue({ type: 'stream-start', warnings: [] })
            c.enqueue({ type: 'text-start', id: 't' })
            c.enqueue({ type: 'text-delta', id: 't', delta: 'Primera parte' })
            await new Promise<void>(resolve => abortSignal?.addEventListener('abort', () => resolve(), { once: true }))
            c.error(Object.assign(new Error('aborted'), { name: 'AbortError' }))
          },
        }) as never,
      }),
    })
    const ends: AssistantReplyEnd[] = []
    const response = await streamAssistantReply({ model, history, lookups: fakeLookups(), responseMessageId: 'r-2', abortSignal: controller.signal, onEnd: e => void ends.push(e) })
    const reading = response.text()
    await new Promise(resolve => setTimeout(resolve, 20))
    controller.abort()
    await reading.catch(() => '')
    await vi.waitFor(() => expect(ends).toHaveLength(1))
    expect(ends[0]).toMatchObject({ status: 'aborted', hasContent: true })
  })
})

/** Un modelo que manda un poco de texto y se queda esperando hasta que lo abortan. */
function stalledModel() {
  return new MockLanguageModelV4({
    doStream: async ({ abortSignal }) => ({
      stream: new ReadableStream({
        async start(c) {
          c.enqueue({ type: 'stream-start', warnings: [] })
          c.enqueue({ type: 'text-start', id: 't' })
          c.enqueue({ type: 'text-delta', id: 't', delta: 'Primera parte' })
          await new Promise<void>(resolve => abortSignal?.addEventListener('abort', () => resolve(), { once: true }))
          c.error(Object.assign(new Error('aborted'), { name: 'AbortError' }))
        },
      }) as never,
    }),
  })
}

// Regresión: un tiempo agotado se trataba como «Detener» (se guardaba la respuesta cortada y no había «Reintentar»).
describe('tiempo agotado', () => {
  it('no es un «Detener»: falla como reply_failed, el navegador recibe el error y no hay nada que guardar', async () => {
    const ends: AssistantReplyEnd[] = []
    const response = await streamAssistantReply({ model: stalledModel(), history, lookups: fakeLookups(), responseMessageId: 'r-3', capMs: 30, onEnd: e => void ends.push(e) })
    const body = await response.text()
    await vi.waitFor(() => expect(ends).toHaveLength(1))
    expect(body).toContain('"errorText":"reply_failed"')
    expect(body).not.toContain('"type":"abort"')
    expect(ends[0]).toMatchObject({ status: 'failed', error: 'reply_failed' })
  })

  it('con la señal de «Detener» presente pero sin usar, el tope sigue siendo un fallo', async () => {
    const ends: AssistantReplyEnd[] = []
    const response = await streamAssistantReply({ model: stalledModel(), history, lookups: fakeLookups(), responseMessageId: 'r-4', capMs: 30, abortSignal: new AbortController().signal, onEnd: e => void ends.push(e) })
    expect(await response.text()).toContain('"errorText":"reply_failed"')
    await vi.waitFor(() => expect(ends).toHaveLength(1))
    expect(ends[0]!.status).toBe('failed')
  })
})

describe('buildAssistantTools', () => {
  it('pasado el tope no ejecuta la consulta: el modelo recibe el aviso en español, sin prefijo', async () => {
    const lookups = fakeLookups()
    const tools = buildAssistantTools(lookups, 2)
    const options = { toolCallId: 'c', messages: [] } as never
    await tools.buscarCanciones.execute!({}, options)
    await tools.buscarVideos.execute!({}, options)
    const refused = await Promise.resolve().then(() => tools.buscarSonidos.execute!({}, options)).catch((error: unknown) => error)
    expect(String(refused)).toBe(ASSISTANT_MESSAGES.lookupLimit)
    expect(lookups.calls).toEqual(['buscarCanciones', 'buscarVideos'])
    // Cada respuesta tiene su propia cuenta.
    await buildAssistantTools(lookups, 2).buscarSonidos.execute!({}, options)
    expect(lookups.calls).toEqual(['buscarCanciones', 'buscarVideos', 'buscarSonidos'])
  })

  it('cada herramienta tiene descripción y delega en su consulta', async () => {
    const lookups = fakeLookups()
    const tools = buildAssistantTools(lookups, ASSISTANT_TOOL_NAMES.length)
    expect(Object.keys(tools)).toEqual(ASSISTANT_TOOL_NAMES)
    for (const name of ASSISTANT_TOOL_NAMES) {
      expect(tools[name].description).toBeTruthy()
      await tools[name].execute!({} as never, { toolCallId: 'c', messages: [] } as never)
    }
    expect(lookups.calls).toEqual(ASSISTANT_TOOL_NAMES)
  })
})

describe('funciones puras', () => {
  it('assistantErrorCode: solo la clave o el preset rechazados son not_configured', () => {
    expect(assistantErrorCode(apiError(401))).toBe('not_configured')
    expect(assistantErrorCode(apiError(403))).toBe('not_configured')
    expect(assistantErrorCode(apiError(404))).toBe('not_configured')
    expect(assistantErrorCode(apiError(429))).toBe('reply_failed')
    expect(assistantErrorCode(new Error('red'))).toBe('reply_failed')
  })

  // Regresión: una consulta detenida a medias se guardaba y al recargar seguía «consultando» para siempre.
  it('settledParts: una consulta sin resultado ni error no se guarda; lo demás sí', () => {
    const parts = [
      { type: 'step-start' },
      { type: 'tool-buscarCanciones', state: 'output-available', output: {} },
      { type: 'tool-buscarVideos', state: 'input-available' },
      { type: 'tool-buscarSonidos', state: 'input-streaming' },
      { type: 'dynamic-tool', toolName: 'x', state: 'output-error', errorText: 'No' },
      { type: 'text', text: 'Hola' },
    ]
    expect(settledParts(parts as never).map(p => p.type)).toEqual(['step-start', 'tool-buscarCanciones', 'dynamic-tool', 'text'])
    expect(hasReplyContent(settledParts([{ type: 'tool-buscarVideos', state: 'input-available' }] as never))).toBe(false)
  })

  it('shownToolError: los textos propios (en español) pasan; los errores del AI SDK o de JavaScript se cambian por uno fijo', () => {
    expect(shownToolError('No se pudo leer el calendario.')).toBe('No se pudo leer el calendario.')
    expect(shownToolError(ASSISTANT_MESSAGES.lookupLimit)).toBe(ASSISTANT_MESSAGES.lookupLimit)
    expect(shownToolError('AI_NoSuchToolError: Model tried to call unavailable tool')).toBe(ASSISTANT_MESSAGES.lookupRejected)
    expect(shownToolError('AI_InvalidToolInputError: Invalid input for tool')).toBe(ASSISTANT_MESSAGES.lookupRejected)
    expect(shownToolError('TypeError: x is not a function')).toBe(ASSISTANT_MESSAGES.lookupRejected)
    expect(settledParts([{ type: 'tool-x', state: 'output-error', errorText: 'Error: boom' }] as never)).toEqual([{ type: 'tool-x', state: 'output-error', errorText: ASSISTANT_MESSAGES.lookupRejected }])
  })

  it('hasReplyContent: texto no vacío o alguna consulta', () => {
    expect(hasReplyContent([])).toBe(false)
    expect(hasReplyContent([{ type: 'text', text: '  ' }] as never)).toBe(false)
    expect(hasReplyContent([{ type: 'step-start' }] as never)).toBe(false)
    expect(hasReplyContent([{ type: 'text', text: 'Hola' }] as never)).toBe(true)
    expect(hasReplyContent([{ type: 'tool-buscarCanciones', state: 'output-available' }] as never)).toBe(true)
  })
})
