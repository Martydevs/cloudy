// Capa de IA del chat del asistente (`server/ai/assistant/`) con un `MockLanguageModelV4`: herramientas cerradas, tope de
// consultas, códigos de error y qué recibe la capa de aplicación al terminar. Sin red ni proveedor real.
import { APICallError } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssistantReplyEnd } from '../../server/ai/assistant/chat'
import { assistantErrorCode, hasReplyContent, streamAssistantReply } from '../../server/ai/assistant/chat'
import type { AssistantLookups } from '../../server/ai/assistant/tools'
import { ASSISTANT_TOOL_NAMES, buildAssistantTools } from '../../server/ai/assistant/tools'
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

async function run(model: MockLanguageModelV4, options: { lookups?: AssistantLookups, abortSignal?: AbortSignal } = {}) {
  const ends: AssistantReplyEnd[] = []
  const response = await streamAssistantReply({
    model,
    history,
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
  vi.spyOn(console, 'error').mockImplementation(() => {})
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
    expect(OPENROUTER_ASSISTANT_CHAT_MODEL).toBe('@preset/cloudy-assistant-chat')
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

  it('una herramienta desconocida no ejecuta nada y la respuesta sigue', async () => {
    const lookups = fakeLookups()
    const { end } = await run(modelOf(call('borrarArchivos', { todo: true }), text('No puedo hacer eso.')), { lookups })
    expect(lookups.calls).toEqual([])
    expect(end.parts.some(p => (p as { state?: string }).state === 'output-error')).toBe(true)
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

describe('buildAssistantTools', () => {
  it('cada herramienta tiene descripción y delega en su consulta', async () => {
    const lookups = fakeLookups()
    const tools = buildAssistantTools(lookups)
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

  it('hasReplyContent: texto no vacío o alguna consulta', () => {
    expect(hasReplyContent([])).toBe(false)
    expect(hasReplyContent([{ type: 'text', text: '  ' }] as never)).toBe(false)
    expect(hasReplyContent([{ type: 'step-start' }] as never)).toBe(false)
    expect(hasReplyContent([{ type: 'text', text: 'Hola' }] as never)).toBe(true)
    expect(hasReplyContent([{ type: 'tool-buscarCanciones', state: 'output-available' }] as never)).toBe(true)
  })
})
