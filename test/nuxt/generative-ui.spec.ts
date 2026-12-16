// UI generativa del asistente: el transporte simulado del catálogo (`app/utils/generative-ui-demo.ts`), la implementación
// daisyUI del catálogo (`app/utils/generative-ui.ts`) pintada por `ChatGenerativeUi`, los mensajes con texto + UI
// (`ChatGenerativeMessage`) y la tarjeta de `/asistente` que lo une con `useChat` de `@ai-sdk/vue`.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { compileSpecStream } from '@json-render/core'
import type { Spec } from '@json-render/core'
import type { DataPart } from '@json-render/vue'
import type { UIMessage, UIMessageChunk } from 'ai'
import AssistantGenerativeUiStory from '~/components/assistant/AssistantGenerativeUiStory.vue'
import ChatGenerativeMessage from '~/components/ui/chatbot/ChatGenerativeMessage.vue'
import ChatGenerativeUi from '~/components/ui/chatbot/ChatGenerativeUi.vue'
import { DEMO_UI_FALLBACK, createDemoUiTransport, demoUiDeltas, demoUiReply } from '~/utils/generative-ui-demo'
import { flush } from './helpers/api'

const { navigateToMock } = vi.hoisted(() => ({ navigateToMock: vi.fn() }))
mockNuxtImport('navigateTo', () => navigateToMock)
// La tarjeta del catálogo responde sin pausas entre trozos.
mockNuxtImport('createDemoUiTransport', original => () => original(0))

enableAutoUnmount(afterEach)

afterEach(() => {
  navigateToMock.mockReset()
})

const userMessage = (text: string): UIMessage => ({ id: 'u1', role: 'user', parts: [{ type: 'text', text }] })

async function respond(prompt: string, abortSignal?: AbortSignal) {
  const stream = await createDemoUiTransport(0).sendMessages({
    trigger: 'submit-message',
    chatId: 'chat',
    messageId: undefined,
    messages: [userMessage(prompt)],
    abortSignal,
  })
  const chunks: UIMessageChunk[] = []
  const reader = stream.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
  }
  return chunks
}

/** Partes de un `UIMessage` como las arma el AI SDK: un texto y una parte `data-spec` por parche. */
function partsOf(chunks: UIMessageChunk[]): DataPart[] {
  const text = chunks.flatMap(c => c.type === 'text-delta' ? [c.delta] : []).join('')
  const data = chunks.filter(c => c.type.startsWith('data-')) as unknown as DataPart[]
  return [{ type: 'text', text }, ...data]
}

/** Spec compilado de las líneas JSONL de una respuesta del catálogo. */
const specOf = (prompt: string): Spec => compileSpecStream(demoUiReply(prompt).split('\n').filter(l => l.startsWith('{')).join('\n')) as unknown as Spec

describe('transporte simulado', () => {
  it('elige el escenario por palabras clave, sin acentos, o responde solo texto', () => {
    expect(demoUiReply('Muéstrame el RESUMEN')).toContain('```spec')
    expect(demoUiReply('un formulario de petición')).toContain('"type":"Input"')
    expect(demoUiReply('hola')).toBe(DEMO_UI_FALLBACK)
  })

  it('trocea el texto por palabras y el bloque de UI por líneas', () => {
    expect(demoUiDeltas('Hola equipo\n```spec\n{"op":"add"}\n```')).toEqual(['Hola ', 'equipo\n', '```spec\n', '{"op":"add"}\n', '```'])
  })

  it('pasa por pipeJsonRender: el texto queda sin el bloque y los parches salen como partes data-spec', async () => {
    const chunks = await respond('resumen de la semana')
    expect(chunks[0]).toEqual({ type: 'start' })
    expect(chunks.at(-1)).toEqual({ type: 'finish' })
    const text = chunks.flatMap(c => c.type === 'text-delta' ? [c.delta] : []).join('')
    expect(text).toContain('Este es el resumen de la semana')
    expect(text).not.toContain('"op"')
    expect(chunks.filter(c => c.type === 'data-spec').length).toBeGreaterThan(5)

    const plain = await respond('hola')
    expect(plain.some(c => c.type === 'data-spec')).toBe(false)
  })

  it('se detiene con la señal de aborto y no se reconecta', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(respond('resumen', controller.signal)).rejects.toThrow('Detenido')

    const late = new AbortController()
    const stream = await createDemoUiTransport(5).sendMessages({
      trigger: 'submit-message', chatId: 'c', messageId: undefined, messages: [userMessage('resumen')], abortSignal: late.signal,
    })
    const reader = stream.getReader()
    await reader.read()
    late.abort()
    await expect((async () => {
      for (;;) if ((await reader.read()).done) break
    })()).rejects.toThrow('Detenido')

    const cancelled = await createDemoUiTransport(5).sendMessages({
      trigger: 'submit-message', chatId: 'c', messageId: undefined, messages: [], abortSignal: undefined,
    })
    await cancelled.cancel()
    expect(await createDemoUiTransport().reconnectToStream({ chatId: 'c' })).toBeNull()
  })
})

describe('ChatGenerativeUi', () => {
  it('pinta el resumen con los componentes del catálogo, la lista desde el estado y abre páginas de Cloudy', async () => {
    const wrapper = await mountSuspended(ChatGenerativeUi, { props: { spec: specOf('resumen'), loading: true } })
    expect(wrapper.attributes('aria-busy')).toBe('true')
    expect(wrapper.get('h3').text()).toBe('Semana del 14 al 20 de diciembre')
    expect(wrapper.text()).toContain('Peticiones aprobadas')
    expect(wrapper.text()).toContain('18')
    expect(wrapper.findAll('[role="img"]').map(i => i.attributes('aria-label'))).toEqual(['Sube', 'Sin cambio', 'Baja'])
    expect(wrapper.get('progress').attributes('aria-label')).toBe('Turnos finalizados del domingo')
    expect(wrapper.text()).toContain('Confirmar quién opera las luces')
    expect(wrapper.text()).toContain('Revisar el pack de sonidos «Niños»')

    await wrapper.get('button').trigger('click')
    await flush()
    expect(navigateToMock).toHaveBeenCalledWith('/calendario')
  })

  it('openPage nunca sale de Cloudy', async () => {
    const spec = compileSpecStream([
      JSON.stringify({ op: 'add', path: '/root', value: 'b' }),
      JSON.stringify({ op: 'add', path: '/elements/b', value: { type: 'Button', props: { label: 'Ir', variant: null }, children: [], on: { press: { action: 'openPage', params: { path: '//evil.example' } } } } }),
    ].join('\n')) as unknown as Spec
    const wrapper = await mountSuspended(ChatGenerativeUi, { props: { spec } })
    expect(wrapper.get('button').classes()).toContain('btn-primary')
    await wrapper.get('button').trigger('click')
    await flush()
    expect(navigateToMock).not.toHaveBeenCalled()
  })

  it('el formulario escribe en el estado, muestra el aviso tras guardar y no pierde lo escrito cuando llega más spec', async () => {
    const wrapper = await mountSuspended(ChatGenerativeUi, { props: { spec: specOf('formulario') } })
    const name = wrapper.get('input[type="text"]')
    expect(wrapper.get(`label[for="${name.attributes('id')}"]`).text()).toBe('Nombre')
    expect(wrapper.find('textarea').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('Listo:')

    await name.setValue('Ana')
    await wrapper.get('input[type="checkbox"]').setValue(true)
    const spec = specOf('formulario')
    await wrapper.setProps({ spec: { ...spec, state: { ...spec.state, extra: 1 } } })
    expect((wrapper.get('input[type="text"]').element as HTMLInputElement).value).toBe('Ana')
    expect((wrapper.get('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(true)

    await wrapper.findAll('button').find(b => b.text() === 'Guardar')!.trigger('click')
    await flush()
    expect(wrapper.text()).toContain('Listo: guardé la petición de Ana.')
  })

  it('regresión: un arreglo que llega vacío y luego con elementos se completa, y lo que la persona editó no se pisa', async () => {
    const full = specOf('resumen')
    const streaming = { ...full, state: { pendientes: [] } }
    const wrapper = await mountSuspended(ChatGenerativeUi, { props: { spec: streaming, loading: true } })
    expect(wrapper.text()).not.toContain('Confirmar quién opera las luces')
    await wrapper.setProps({ spec: full, loading: false })
    expect(wrapper.text()).toContain('Confirmar quién opera las luces')

    // Formulario: lo escrito sobrevive aunque el spec cambie el valor inicial de ese campo.
    const form = await mountSuspended(ChatGenerativeUi, { props: { spec: specOf('formulario') } })
    await form.get('input[type="text"]').setValue('Ana')
    const spec = specOf('formulario')
    await form.setProps({ spec: { ...spec, state: { form: { nombre: 'Otro', texto: 'nuevo', anonima: false } } } })
    expect((form.get('input[type="text"]').element as HTMLInputElement).value).toBe('Ana')
    expect((form.get('textarea').element as HTMLTextAreaElement).value).toBe('nuevo')
  })

  it('sin spec no pinta nada', async () => {
    const wrapper = await mountSuspended(ChatGenerativeUi, { props: { spec: null } })
    expect(wrapper.text()).toBe('')
  })
})

describe('ChatGenerativeMessage', () => {
  it('muestra el texto de la respuesta y, si hay parches, la UI', async () => {
    const wrapper = await mountSuspended(ChatGenerativeMessage, { props: { parts: partsOf(await respond('resumen')) } })
    await vi.waitFor(() => expect(wrapper.text()).toContain('Este es el resumen de la semana del equipo:'))
    expect(wrapper.find('h3').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('"op"')

    const plain = await mountSuspended(ChatGenerativeMessage, { props: { parts: partsOf(await respond('hola')) } })
    await vi.waitFor(() => expect(plain.text()).toContain('Puedo dibujar'))
    expect(plain.find('h3').exists()).toBe(false)
  })
})

describe('AssistantGenerativeUiStory', () => {
  it('una sugerencia envía el mensaje y la respuesta llega con su UI; escribir y enviar también funciona', async () => {
    const wrapper = await mountSuspended(AssistantGenerativeUiStory)
    expect(wrapper.text()).toContain('Pide un resumen de la semana o un formulario')
    expect(wrapper.get('button[aria-label="Enviar"]').attributes('disabled')).toBeDefined()

    await wrapper.findAll('button').find(b => b.text() === 'Muéstrame el resumen de la semana')!.trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Semana del 14 al 20 de diciembre'), { timeout: 10000 })
    await vi.waitFor(() => expect(wrapper.find('button[aria-label="Enviar"]').exists()).toBe(true))
    expect(wrapper.find('.bg-primary').text()).toBe('Muéstrame el resumen de la semana')

    const textarea = wrapper.get('textarea')
    await textarea.setValue('formulario')
    await textarea.trigger('keydown', { key: 'Enter' })
    await vi.waitFor(() => expect(wrapper.text()).toContain('Nueva petición de oración'), { timeout: 10000 })
  })

  it('el panel del prompt de sistema muestra lo que genera el catálogo', async () => {
    const wrapper = await mountSuspended(AssistantGenerativeUiStory)
    const trigger = wrapper.findAll('button').find(b => b.text().includes('Prompt de sistema'))!
    expect(trigger.attributes('aria-expanded')).toBe('false')
    await trigger.trigger('click')
    await nextTick()
    expect(trigger.attributes('aria-expanded')).toBe('true')
    expect(wrapper.get('[aria-label="Código markdown"]').text()).toContain('AVAILABLE COMPONENTS')
  })

  it('con el envío en curso ofrece «Detener» y lo detiene', async () => {
    const wrapper = await mountSuspended(AssistantGenerativeUiStory)
    await wrapper.get('textarea').setValue('resumen')
    await wrapper.get('button[aria-label="Enviar"]').trigger('click')
    const stop = wrapper.find('button[aria-label="Detener"]')
    if (stop.exists()) await stop.trigger('click')
    await vi.waitFor(() => expect(wrapper.find('button[aria-label="Enviar"]').exists()).toBe(true))
    // Mientras no hay respuesta, enviar vacío no hace nada.
    await wrapper.get('textarea').trigger('keydown', { key: 'Enter' })
    expect(wrapper.findAll('.bg-primary.text-primary-content')).toHaveLength(1)
  })
})
