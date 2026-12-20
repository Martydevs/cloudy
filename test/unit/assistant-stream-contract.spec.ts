// Contrato del AI SDK (`ai` 7.1.x) del que depende el chat del asistente (spike de la tarea 1.5 de
// `assistant-chat-foundation`, que se queda como prueba de regresión al subir de versión): cómo termina el flujo de mensajes
// de UI al completar, al abortar la llamada al modelo, cuando el cliente deja de leer y cuando el modelo falla, y cómo se
// comportan el tope de pasos, `toolChoice: 'none'` en el último paso y una herramienta desconocida. Sin red.
import { isStepCount, streamText, tool, toUIMessageStream } from 'ai'
import type { UIMessage } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

type StreamPart = Parameters<typeof ReadableStream.prototype.getReader> extends never ? never : Record<string, unknown>
type EndEvent = { responseMessage: UIMessage, isAborted: boolean, isCancelled?: true, outcome: { status: string } }

const USAGE = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
}
const finish = (unified = 'stop') => ({ type: 'finish', finishReason: { unified, raw: unified }, usage: USAGE })
const textParts = (...deltas: string[]): StreamPart[] => [
  { type: 'stream-start', warnings: [] },
  { type: 'text-start', id: 't' },
  ...deltas.map(delta => ({ type: 'text-delta', id: 't', delta })),
  { type: 'text-end', id: 't' },
  finish(),
]
const toolCall = (toolName: string, input: unknown, id = 'c1'): StreamPart[] => [
  { type: 'stream-start', warnings: [] },
  { type: 'tool-call', toolCallId: id, toolName, input: JSON.stringify(input) },
  finish('tool-calls'),
]

/** Flujo del modelo que entrega `parts` y, si `holdAfter` existe, se detiene tras esa parte hasta que se aborte. */
function streamOf(parts: StreamPart[], options: { holdAfter?: number, signal?: AbortSignal } = {}) {
  return new ReadableStream({
    async start(controller) {
      for (const [index, part] of parts.entries()) {
        controller.enqueue(part)
        if (index === options.holdAfter) {
          await new Promise<void>((resolve) => {
            if (options.signal?.aborted) return resolve()
            options.signal?.addEventListener('abort', () => resolve(), { once: true })
          })
          controller.error(Object.assign(new Error('aborted'), { name: 'AbortError' }))
          return
        }
      }
      controller.close()
    },
  })
}

// Cada llamada a `doStream` toma la siguiente lista de partes.
function modelOf(...steps: StreamPart[][]) {
  let call = 0
  return new MockLanguageModelV4({
    doStream: async ({ abortSignal }) => {
      const parts = steps[Math.min(call++, steps.length - 1)]!
      const holdAfter = parts.findIndex(part => part.type === 'hold')
      const clean = parts.filter(part => part.type !== 'hold')
      return { stream: streamOf(clean as never, holdAfter >= 0 ? { holdAfter: holdAfter - 1, signal: abortSignal } : {}) as never }
    },
  })
}

async function drain(stream: ReadableStream<unknown>) {
  const chunks: unknown[] = []
  for await (const chunk of stream as unknown as AsyncIterable<unknown>) chunks.push(chunk)
  return chunks
}

const textOf = (message: UIMessage) => message.parts.filter(p => p.type === 'text').map(p => (p as { text: string }).text).join('')

describe('contrato del AI SDK para el chat del asistente', () => {
  it('al completar: onEnd con outcome completed y el texto entero en el mensaje de respuesta', async () => {
    const ends: EndEvent[] = []
    const result = streamText({ model: modelOf(textParts('Hola', ', equipo')), prompt: 'x' })
    await drain(toUIMessageStream({ stream: result.stream, originalMessages: [], onEnd: e => void ends.push(e as EndEvent) }))
    expect(ends).toHaveLength(1)
    expect(ends[0]!.outcome.status).toBe('completed')
    expect(ends[0]!.isAborted).toBe(false)
    expect(textOf(ends[0]!.responseMessage)).toBe('Hola, equipo')
  })

  it('al abortar la llamada al modelo (el cliente pulsó «Detener»): isAborted y el texto parcial recibido', async () => {
    const ends: EndEvent[] = []
    const controller = new AbortController()
    const parts = textParts('Primera parte', ' y segunda')
    // Se detiene después del primer trozo de texto.
    parts.splice(3, 0, { type: 'hold' })
    const result = streamText({ model: modelOf(parts), prompt: 'x', abortSignal: controller.signal })
    const stream = toUIMessageStream({ stream: result.stream, originalMessages: [], onEnd: e => void ends.push(e as EndEvent) })
    const reading = drain(stream)
    await new Promise(resolve => setTimeout(resolve, 20))
    controller.abort()
    await reading
    expect(ends).toHaveLength(1)
    expect(ends[0]!.isAborted).toBe(true)
    expect(textOf(ends[0]!.responseMessage)).toBe('Primera parte')
  })

  it('si el cliente deja de leer, consumeStream mantiene la llamada viva y onEnd recibe la respuesta entera', async () => {
    const ends: EndEvent[] = []
    const result = streamText({ model: modelOf(textParts('a', 'b', 'c')), prompt: 'x' })
    const stream = toUIMessageStream({ stream: result.stream, originalMessages: [], onEnd: e => void ends.push(e as EndEvent) })
    const done = result.consumeStream()
    const reader = (stream as ReadableStream).getReader()
    await reader.read()
    await reader.cancel()
    await done
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(ends).toHaveLength(1)
    expect(ends[0]!.isCancelled).toBe(true)
    // La respuesta guardada no depende de lo que el cliente alcanzó a leer.
    expect(await result.text).toBe('abc')
  })

  it('un fallo del modelo antes del texto llega como parte de error y no deja texto que guardar', async () => {
    const ends: EndEvent[] = []
    const failing = new MockLanguageModelV4({ doStream: async () => { throw new Error('boom') } })
    const result = streamText({ model: failing, prompt: 'x', maxRetries: 0, onError: () => {} })
    const chunks = await drain(toUIMessageStream({
      stream: result.stream,
      originalMessages: [],
      onError: () => 'failed',
      onEnd: e => void ends.push(e as EndEvent),
    }))
    expect(chunks).toContainEqual({ type: 'error', errorText: 'failed' })
    expect(textOf(ends[0]!.responseMessage)).toBe('')
  })

  it('el mensaje de sistema de la petición llega al modelo como primer mensaje', async () => {
    const model = modelOf(textParts('ok'))
    await streamText({ model, system: 'Hoy es 2026-12-16', prompt: 'x' }).consumeStream()
    expect(model.doStreamCalls[0]!.prompt[0]).toMatchObject({ role: 'system', content: 'Hoy es 2026-12-16' })
  })

  it('isStepCount(6) y toolChoice none en el sexto paso: como mucho cinco herramientas y luego una respuesta', async () => {
    const executed: number[] = []
    const lookup = tool({ inputSchema: z.object({ n: z.number() }), execute: async ({ n }) => { executed.push(n); return { n } } })
    const steps = [1, 2, 3, 4, 5, 6].map(n => toolCall('buscar', { n }, `c${n}`))
    const model = modelOf(...steps, textParts('Respuesta con lo que hay'))
    const result = streamText({
      model,
      prompt: 'x',
      tools: { buscar: lookup },
      stopWhen: isStepCount(6),
      prepareStep: ({ stepNumber }) => (stepNumber === 5 ? { toolChoice: 'none' } : undefined),
    })
    await result.consumeStream()
    expect(model.doStreamCalls).toHaveLength(6)
    expect(model.doStreamCalls[5]!.toolChoice).toEqual({ type: 'none' })
    // El modelo falso insiste en otra herramienta en el sexto paso; el SDK no la ejecuta porque es el último.
    expect(executed).toEqual([1, 2, 3, 4, 5])
  })

  it('una herramienta desconocida no ejecuta nada: queda como error de herramienta y la respuesta sigue', async () => {
    const executed: string[] = []
    const lookup = tool({ inputSchema: z.object({}), execute: async () => { executed.push('buscar'); return {} } })
    const model = modelOf(toolCall('borrarArchivos', {}), textParts('Sigo sin esa herramienta'))
    const result = streamText({ model, prompt: 'x', tools: { buscar: lookup }, stopWhen: isStepCount(6) })
    const ends: EndEvent[] = []
    await drain(toUIMessageStream({ stream: result.stream, originalMessages: [], onEnd: e => void ends.push(e as EndEvent) }))
    expect(executed).toEqual([])
    const parts = ends[0]!.responseMessage.parts
    expect(parts.some(p => (p as { state?: string }).state === 'output-error')).toBe(true)
    expect(textOf(ends[0]!.responseMessage)).toBe('Sigo sin esa herramienta')
  })
})
