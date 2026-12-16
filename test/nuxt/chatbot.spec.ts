// Componentes del asistente (`components/ui/chatbot/`, port a Vue + daisyUI de prompt-kit) y su storybook `/storybook/asistente`:
// entrada de mensaje, mensajes, conversación con scroll pegado al final, Markdown saneado y código resaltado, texto
// transmitido, desplegables (razonamiento, pasos, cadena de pensamiento, herramientas), fuentes, avisos, cargadores,
// barras, adjuntos e imágenes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import AsistentePage from '~/pages/storybook/asistente.vue'
import ChatAction from '~/components/ui/chatbot/ChatAction.vue'
import ChatChainOfThought from '~/components/ui/chatbot/ChatChainOfThought.vue'
import ChatChainOfThoughtContent from '~/components/ui/chatbot/ChatChainOfThoughtContent.vue'
import ChatChainOfThoughtItem from '~/components/ui/chatbot/ChatChainOfThoughtItem.vue'
import ChatChainOfThoughtStep from '~/components/ui/chatbot/ChatChainOfThoughtStep.vue'
import ChatChainOfThoughtTrigger from '~/components/ui/chatbot/ChatChainOfThoughtTrigger.vue'
import ChatCodeBlockCode from '~/components/ui/chatbot/ChatCodeBlockCode.vue'
import ChatCodeBlockCopy from '~/components/ui/chatbot/ChatCodeBlockCopy.vue'
import ChatCollapsibleContent from '~/components/ui/chatbot/ChatCollapsibleContent.vue'
import ChatContainer from '~/components/ui/chatbot/ChatContainer.vue'
import ChatContainerContent from '~/components/ui/chatbot/ChatContainerContent.vue'
import ChatFeedbackBar from '~/components/ui/chatbot/ChatFeedbackBar.vue'
import ChatFileUpload from '~/components/ui/chatbot/ChatFileUpload.vue'
import ChatFileUploadContent from '~/components/ui/chatbot/ChatFileUploadContent.vue'
import ChatFileUploadTrigger from '~/components/ui/chatbot/ChatFileUploadTrigger.vue'
import ChatImage from '~/components/ui/chatbot/ChatImage.vue'
import ChatLoader from '~/components/ui/chatbot/ChatLoader.vue'
import ChatMarkdown from '~/components/ui/chatbot/ChatMarkdown.vue'
import ChatMessage from '~/components/ui/chatbot/ChatMessage.vue'
import ChatMessageActions from '~/components/ui/chatbot/ChatMessageActions.vue'
import ChatMessageAvatar from '~/components/ui/chatbot/ChatMessageAvatar.vue'
import ChatMessageContent from '~/components/ui/chatbot/ChatMessageContent.vue'
import ChatPromptInput from '~/components/ui/chatbot/ChatPromptInput.vue'
import ChatPromptInputActions from '~/components/ui/chatbot/ChatPromptInputActions.vue'
import ChatPromptInputTextarea from '~/components/ui/chatbot/ChatPromptInputTextarea.vue'
import ChatPromptSuggestion from '~/components/ui/chatbot/ChatPromptSuggestion.vue'
import ChatReasoning from '~/components/ui/chatbot/ChatReasoning.vue'
import ChatReasoningContent from '~/components/ui/chatbot/ChatReasoningContent.vue'
import ChatReasoningTrigger from '~/components/ui/chatbot/ChatReasoningTrigger.vue'
import ChatResponseStream from '~/components/ui/chatbot/ChatResponseStream.vue'
import ChatScrollButton from '~/components/ui/chatbot/ChatScrollButton.vue'
import ChatSource from '~/components/ui/chatbot/ChatSource.vue'
import ChatSourceContent from '~/components/ui/chatbot/ChatSourceContent.vue'
import ChatSourceTrigger from '~/components/ui/chatbot/ChatSourceTrigger.vue'
import ChatSteps from '~/components/ui/chatbot/ChatSteps.vue'
import ChatStepsContent from '~/components/ui/chatbot/ChatStepsContent.vue'
import ChatStepsItem from '~/components/ui/chatbot/ChatStepsItem.vue'
import ChatStepsTrigger from '~/components/ui/chatbot/ChatStepsTrigger.vue'
import ChatSystemMessage from '~/components/ui/chatbot/ChatSystemMessage.vue'
import ChatTextShimmer from '~/components/ui/chatbot/ChatTextShimmer.vue'
import ChatThinkingBar from '~/components/ui/chatbot/ChatThinkingBar.vue'
import ChatTool from '~/components/ui/chatbot/ChatTool.vue'
import { textSegments, useTextStream } from '~/composables/useTextStream'
import { CHAT_LOADER_VARIANTS, CHAT_SCROLL, codeLanguage, formatToolValue, highlightParts, injectChat, sourceDomain } from '~/utils/chatbot'
import type { ChatToolPart } from '~/utils/chatbot'
import { highlightCode } from '~/utils/code-highlight'
import { renderMarkdown } from '~/utils/markdown'
import { flush, mockApi } from './helpers/api'

// happy-dom no tiene media queries ni dispara ResizeObserver: el movimiento reducido y el crecimiento del contenido se
// controlan a mano.
const { motion, resizes } = await vi.hoisted(async () => {
  const { ref } = await import('vue')
  return { motion: ref<'reduce' | 'no-preference'>('no-preference'), resizes: [] as (() => void)[] }
})
mockNuxtImport('usePreferredReducedMotion', () => () => motion)

// DOMPurify no sanea bien sobre happy-dom (deja `<script>` y quita `<h1>`): se sustituye por un doble que aplica sus
// opciones y su hook de enlaces, para comprobar cómo lo usa `app/utils/markdown.ts`. El saneado real se verifica en el
// navegador.
const { purifyCalls } = vi.hoisted(() => ({ purifyCalls: [] as { FORBID_TAGS: string[] }[] }))
vi.mock('dompurify', () => ({
  default: () => {
    const hooks: ((node: Element) => void)[] = []
    return {
      addHook: (_name: string, hook: (node: Element) => void) => hooks.push(hook),
      sanitize: (html: string, options: { FORBID_TAGS: string[] }) => {
        purifyCalls.push(options)
        const template = document.createElement('template')
        template.innerHTML = html
        for (const el of Array.from(template.content.querySelectorAll('*'))) {
          if (options.FORBID_TAGS.includes(el.tagName.toLowerCase())) el.remove()
          else hooks.forEach(hook => hook(el))
        }
        return template.innerHTML
      },
    }
  },
}))
mockNuxtImport('useResizeObserver', () => (_target: unknown, callback: () => void) => {
  resizes.push(callback)
  return { stop: () => {}, isSupported: ref(true) }
})

enableAutoUnmount(afterEach)

// Cuadros de animación a mano: cada `step(ms)` ejecuta los pendientes con el reloj avanzado.
let frames: { id: number, cb: FrameRequestCallback }[] = []
let clock = 0
let frameId = 0
function step(ms = 1000) {
  clock += ms
  const pending = frames
  frames = []
  for (const frame of pending) frame.cb(clock)
}
function runFrames(max = 200) {
  for (let i = 0; i < max && frames.length; i++) step()
}

beforeEach(() => {
  motion.value = 'no-preference'
  resizes.length = 0
  frames = []
  clock = 0
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.push({ id: ++frameId, cb })
    return frameId
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    frames = frames.filter(frame => frame.id !== id)
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('reglas puras del asistente', () => {
  it('formatea valores de herramientas, dominios, coincidencias y lenguajes', () => {
    expect(formatToolValue(null)).toBe('null')
    expect(formatToolValue(undefined)).toBe('undefined')
    expect(formatToolValue('hola')).toBe('hola')
    expect(formatToolValue({ a: 1 })).toBe('{\n  "a": 1\n}')
    expect(formatToolValue(3)).toBe('3')

    expect(sourceDomain('https://www.letras.com/x')).toBe('letras.com')
    expect(sourceDomain('docs/guia')).toBe('guia')
    expect(sourceDomain('')).toBe('')

    expect(highlightParts('Sublime Gracia', 'gra')).toEqual({ before: 'Sublime ', match: 'Gra', after: 'cia' })
    expect(highlightParts('Sublime', 'x')).toBeNull()
    expect(highlightParts('Sublime', '  ')).toBeNull()

    expect(codeLanguage('TS {1-3}')).toBe('ts')
    expect(codeLanguage('')).toBe('plaintext')
    expect(codeLanguage(undefined)).toBe('plaintext')

    expect(textSegments('hola  mundo').map(s => s.text)).toEqual(['hola', '  ', 'mundo'])
    expect(CHAT_LOADER_VARIANTS).toHaveLength(12)
  })

  it('separa palabras sin Intl.Segmenter', () => {
    vi.stubGlobal('Intl', { ...Intl, Segmenter: undefined })
    expect(textSegments('a b').map(s => s.text)).toEqual(['a', ' ', 'b'])
  })

  it('un componente compuesto fuera de su raíz falla con un mensaje claro', async () => {
    const Lost = defineComponent({ setup: () => injectChat(CHAT_SCROLL, 'ChatScrollButton', 'ChatContainer'), render: () => null })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(mountSuspended(Lost)).rejects.toThrow('ChatScrollButton debe usarse dentro de <ChatContainer>')
    warn.mockRestore()
  })
})

describe('ChatPromptInput', () => {
  const mountInput = (props: Record<string, unknown> = {}, textareaProps: Record<string, unknown> = {}) => {
    const value = ref('')
    const onSubmit = vi.fn()
    const Host = defineComponent({
      setup: () => () => h(ChatPromptInput, { 'modelValue': value.value, 'onUpdate:modelValue': (v: string) => { value.value = v }, onSubmit, ...props }, {
        default: () => [
          h(ChatPromptInputTextarea, textareaProps),
          h(ChatPromptInputActions, () => h(ChatAction, { tooltip: 'Enviar', side: 'bottom' }, () => h('button', { 'type': 'button', 'aria-label': 'Enviar' }))),
        ],
      }),
    })
    return { value, onSubmit, mount: () => mountSuspended(Host, { attachTo: document.body }) }
  }

  it('escribe con v-model, envía con Intro y no con Mayús+Intro ni durante la composición', async () => {
    const { value, onSubmit, mount } = mountInput()
    const wrapper = await mount()
    const textarea = wrapper.get('textarea')
    expect(textarea.attributes('aria-label')).toBe('Mensaje para el asistente')
    expect(textarea.attributes('placeholder')).toBe('Escribe un mensaje…')
    expect(textarea.attributes('style')).toContain('max-height: 240px')
    await textarea.setValue('Hola')
    expect(value.value).toBe('Hola')

    await textarea.trigger('keydown', { key: 'Enter', shiftKey: true })
    textarea.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true }))
    expect(onSubmit).not.toHaveBeenCalled()
    await textarea.trigger('keydown', { key: 'Enter' })
    expect(onSubmit).toHaveBeenCalledOnce()
  })

  it('un clic en la caja enfoca el texto, pero no el de una acción', async () => {
    const { mount } = mountInput()
    const wrapper = await mount()
    await wrapper.get('.rounded-3xl').trigger('click')
    expect(document.activeElement).toBe(wrapper.get('textarea').element)
    ;(document.activeElement as HTMLElement).blur()
    await wrapper.get('[aria-label="Enviar"]').trigger('click')
    expect(document.activeElement).not.toBe(wrapper.get('textarea').element)
    const tooltip = wrapper.get('.tooltip')
    expect(tooltip.attributes('data-tip')).toBe('Enviar')
    expect(tooltip.classes()).toContain('tooltip-bottom')
  })

  it('desactivada no envía ni enfoca; acepta un alto máximo CSS y un alto fijo', async () => {
    const { onSubmit, mount } = mountInput({ disabled: true, maxHeight: '30vh', loading: true }, { disableAutosize: true, label: 'Pregunta' })
    const wrapper = await mount()
    const textarea = wrapper.get('textarea')
    expect(textarea.attributes('disabled')).toBeDefined()
    expect(textarea.attributes('aria-label')).toBe('Pregunta')
    expect(textarea.attributes('style')).toContain('max-height: 30vh')
    expect(wrapper.get('.rounded-3xl').attributes('data-loading')).toBe('true')
    await wrapper.get('.rounded-3xl').trigger('click')
    expect(document.activeElement).not.toBe(textarea.element)
    await textarea.trigger('keydown', { key: 'Enter' })
    expect(onSubmit).not.toHaveBeenCalled()
  })
})

describe('mensajes', () => {
  it('fila, acciones y contenido de texto', async () => {
    const wrapper = await mountSuspended(ChatMessage, {
      slots: { default: () => [h(ChatMessageContent, { content: 'Hola\nequipo' }), h(ChatMessageActions, () => 'acciones')] },
    })
    expect(wrapper.get('.whitespace-pre-wrap').text()).toBe('Hola\nequipo')
    expect(wrapper.text()).toContain('acciones')
  })

  it('el avatar muestra el respaldo sin imagen o si la imagen falla, y lo vuelve a intentar con otra', async () => {
    const wrapper = await mountSuspended(ChatMessageAvatar, { props: { src: '/a.png', alt: 'Asistente', fallback: 'IA' } })
    expect(wrapper.get('img').attributes('alt')).toBe('Asistente')
    await wrapper.get('img').trigger('error')
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.get('[role="img"]').attributes('aria-label')).toBe('Asistente')
    expect(wrapper.text()).toBe('IA')
    await wrapper.setProps({ src: '/b.png' })
    expect(wrapper.get('img').attributes('src')).toBe('/b.png')
  })

  it('el contenido en Markdown pasa por ChatMarkdown', async () => {
    const wrapper = await mountSuspended(ChatMessageContent, { props: { markdown: true, content: '**hola**' } })
    await vi.waitFor(() => expect(wrapper.find('strong').exists()).toBe(true))
  })
})

describe('Markdown y código', () => {
  it('sanea el HTML del modelo, abre los enlaces aparte y separa los bloques de código', async () => {
    const source = [
      '# Título',
      '',
      'Texto con [enlace](https://example.com) y [ref][1] <img src=x onerror="alert(1)"><script>alert(1)</script>',
      '',
      '```ts',
      'const a = 1',
      '```',
      '',
      '[1]: https://example.org',
    ].join('\n')
    const wrapper = await mountSuspended(ChatMarkdown, { props: { content: source } })
    await vi.waitFor(() => expect(wrapper.find('h1').exists()).toBe(true))
    // El HTML crudo del modelo se ve como texto, nunca como elementos.
    expect(wrapper.find('script').exists()).toBe(false)
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.text()).toContain('<script>alert(1)</script>')
    expect(purifyCalls.at(-1)!.FORBID_TAGS).toEqual(expect.arrayContaining(['img', 'style', 'iframe']))
    const links = wrapper.findAll('a')
    expect(links.map(a => a.attributes('href'))).toEqual(['https://example.com', 'https://example.org'])
    expect(links[0]!.attributes('target')).toBe('_blank')
    expect(links[0]!.attributes('rel')).toBe('noopener noreferrer')
    expect(wrapper.text()).toContain('ts')
    expect(wrapper.get('[aria-label="Código ts"]').text()).toContain('const a = 1')

    // Al transmitir, los bloques que no cambian salen de la caché.
    await wrapper.setProps({ content: `${source}\n\nMás texto` })
    await vi.waitFor(() => expect(wrapper.text()).toContain('Más texto'))
  })

  it('renderMarkdown limita su caché y reutiliza bloques', async () => {
    const many = Array.from({ length: 510 }, (_, i) => `párrafo ${i}`).join('\n\n')
    const blocks = await renderMarkdown(many)
    expect(blocks.filter(b => b.kind === 'html')).toHaveLength(510)
    expect(await renderMarkdown('párrafo 509')).toEqual([blocks.at(-1)])
  })

  it('resalta con shiki, cae a texto con un lenguaje desconocido y deja el código sin colores mientras carga', async () => {
    expect(await highlightCode('x', 'no-existe')).toContain('shiki')
    const wrapper = await mountSuspended(ChatCodeBlockCode, { props: { code: 'let x = 1', language: 'ts' } })
    expect(wrapper.get('pre code').text()).toBe('let x = 1')
    await vi.waitFor(() => expect(wrapper.find('.shiki').exists()).toBe(true), { timeout: 10000 })
    expect(wrapper.get('[tabindex="0"]').attributes('aria-label')).toBe('Código ts')
    await wrapper.setProps({ code: '' })
    await vi.waitFor(() => expect(wrapper.find('.shiki').exists()).toBe(false))
  })

  it('copia el código, avisa del resultado y vuelve al estado inicial', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    const wrapper = await mountSuspended(ChatCodeBlockCopy, { props: { code: 'abc' } })
    const button = wrapper.get('button')
    expect(button.attributes('aria-label')).toBe('Copiar código')
    await button.trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith('abc')
    expect(wrapper.get('[role="status"]').text()).toBe('Código copiado')
    vi.advanceTimersByTime(2000)
    await nextTick()
    expect(wrapper.get('[role="status"]').text()).toBe('')

    writeText.mockRejectedValueOnce(new Error('denegado'))
    await button.trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="status"]').text()).toBe('No se pudo copiar')

    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined })
    await button.trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="status"]').text()).toBe('No se pudo copiar')
  })
})

async function flushPromises() {
  for (let i = 0; i < 5; i++) await Promise.resolve()
  await nextTick()
}

describe('ChatContainer', () => {
  function sized(el: HTMLElement, sizes: { scrollHeight: number, clientHeight: number }) {
    Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => sizes.scrollHeight })
    Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => sizes.clientHeight })
  }

  it('sigue el final mientras crece, deja de seguirlo si la persona sube y el botón lo devuelve', async () => {
    const wrapper = await mountSuspended(ChatContainer, {
      props: { label: 'Chat' },
      slots: {
        default: () => h(ChatContainerContent, () => h('p', 'mensaje')),
        overlay: () => h(ChatScrollButton),
      },
    })
    const log = wrapper.get('[role="log"]')
    expect(log.attributes('aria-label')).toBe('Chat')
    expect(log.attributes('tabindex')).toBe('0')
    // Regresión: en una fila flex el contenido se estiraba al alto del área, no crecía y el ResizeObserver nunca avisaba.
    expect(log.classes()).toContain('block')
    expect(log.classes()).not.toContain('flex')
    const el = log.element as HTMLElement
    const sizes = { scrollHeight: 1000, clientHeight: 300 }
    sized(el, sizes)
    const scrollTo = vi.fn((options: ScrollToOptions) => { el.scrollTop = Math.min(options.top!, sizes.scrollHeight - sizes.clientHeight) })
    el.scrollTo = scrollTo as unknown as typeof el.scrollTo
    const button = () => wrapper.get('button[aria-label="Ir al último mensaje"]')

    // Al final: el botón está oculto e inerte.
    el.scrollTop = 700
    await log.trigger('scroll')
    expect(button().attributes('inert')).toBeDefined()

    // El contenido crece: baja con él (suave).
    sizes.scrollHeight = 1400
    resizes.forEach(cb => cb())
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 1400, behavior: 'smooth' })

    // La persona sube: deja de seguirlo y aparece el botón.
    el.scrollTop = 200
    await log.trigger('scroll')
    expect(button().attributes('inert')).toBeUndefined()
    scrollTo.mockClear()
    sizes.scrollHeight = 1600
    resizes.forEach(cb => cb())
    expect(scrollTo).not.toHaveBeenCalled()

    // Con movimiento reducido el botón baja sin animación.
    motion.value = 'reduce'
    await button().trigger('click')
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 1600, behavior: 'auto' })
    await log.trigger('scroll')
    expect(button().attributes('inert')).toBeDefined()
    expect((wrapper.vm as unknown as { isAtBottom: boolean }).isAtBottom).toBe(true)
  })
})

describe('ChatResponseStream y useTextStream', () => {
  const TEXT = 'Hola equipo'

  it('escribe como máquina de escribir y avisa al terminar', async () => {
    const wrapper = await mountSuspended(ChatResponseStream, { props: { textStream: TEXT, speed: 100 } })
    expect(wrapper.text()).toBe('')
    step()
    await nextTick()
    expect(wrapper.text().length).toBeGreaterThan(0)
    runFrames()
    await nextTick()
    expect(wrapper.text()).toBe(TEXT)
    expect(wrapper.emitted('complete')).toHaveLength(1)
  })

  it('respeta la pausa entre cuadros, se pausa, se reanuda y reinicia con un texto nuevo', async () => {
    const wrapper = await mountSuspended(ChatResponseStream, { props: { textStream: TEXT, characterChunkSize: 2, segmentDelay: 50 } })
    step(10) // aún no pasó la pausa
    await nextTick()
    expect(wrapper.text()).toBe('')
    step(50)
    await nextTick()
    expect(wrapper.text()).toBe('Ho')
    const api = wrapper.vm as unknown as { pause: () => void, resume: () => void, restart: () => void }
    api.pause()
    expect(frames).toHaveLength(0)
    api.resume()
    api.resume() // dos veces no arranca dos animaciones
    expect(frames).toHaveLength(1)
    runFrames()
    await nextTick()
    expect(wrapper.text()).toBe(TEXT)
    api.resume() // completo: no hace nada
    expect(frames).toHaveLength(0)
    await wrapper.setProps({ textStream: 'Otro' })
    runFrames()
    await nextTick()
    expect(wrapper.text()).toBe('Otro')
  })

  it('en modo fade hace aparecer cada palabra con su retraso', async () => {
    const wrapper = await mountSuspended(ChatResponseStream, { props: { textStream: TEXT, mode: 'fade', fadeDuration: 200, segmentDelay: 0 } })
    runFrames()
    await nextTick()
    const spans = wrapper.findAll('span')
    expect(spans.map(s => s.text())).toEqual(['Hola', '', 'equipo'])
    expect(spans[1]!.classes()).toContain('whitespace-pre')
    expect(spans[2]!.attributes('style')).toContain('animation-duration: 200ms')
  })

  it('calcula trozos, pausas y duraciones a partir de la velocidad', async () => {
    let api!: ReturnType<typeof useTextStream>
    const Host = defineComponent({
      setup() {
        api = useTextStream(TEXT, { speed: 4, mode: 'fade' })
        return () => null
      },
    })
    await mountSuspended(Host)
    expect(api.segmentDelay()).toBe(50)
    expect(api.fadeDuration()).toBe(500)
    runFrames()
    expect(api.segments.value.map(s => s.text).join('')).toBe(TEXT)
  })

  it('con movimiento reducido muestra el texto de una vez', async () => {
    motion.value = 'reduce'
    const wrapper = await mountSuspended(ChatResponseStream, { props: { textStream: TEXT } })
    expect(wrapper.text()).toBe(TEXT)
    expect(wrapper.emitted('complete')).toHaveLength(1)
  })

  it('consume un flujo por partes, ignora uno viejo y termina igual si el flujo falla', async () => {
    async function* chunks(fail = false) {
      yield 'Hola '
      await Promise.resolve()
      if (fail) throw new Error('corte')
      yield 'equipo'
    }
    const onError = vi.fn()
    let api!: ReturnType<typeof useTextStream>
    const source = ref<string | AsyncIterable<string>>(chunks())
    const Host = defineComponent({
      setup() {
        api = useTextStream(source, { onError })
        return () => h('p', api.displayedText.value)
      },
    })
    const wrapper = await mountSuspended(Host)
    await flush()
    expect(wrapper.text()).toBe('Hola equipo')
    expect(api.isComplete.value).toBe(true)

    source.value = chunks(true)
    await flush()
    expect(wrapper.text()).toBe('Hola')
    expect(onError).toHaveBeenCalledOnce()

    // Un flujo reemplazado a mitad de camino ya no escribe ni avisa.
    async function* slow() {
      await new Promise(resolve => setTimeout(resolve, 20))
      yield 'viejo'
      throw new Error('tarde')
    }
    source.value = slow()
    await nextTick()
    source.value = 'nuevo'
    await nextTick()
    runFrames()
    await new Promise(resolve => setTimeout(resolve, 40))
    expect(wrapper.text()).toBe('nuevo')
    expect(onError).toHaveBeenCalledOnce()
    api.reset()
    expect(api.displayedText.value).toBe('')
  })

  it('un flujo que termina después de reemplazarlo no lo marca completo', async () => {
    async function* slow() {
      yield 'a'
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    let api!: ReturnType<typeof useTextStream>
    const source = ref<string | AsyncIterable<string>>(slow())
    const Host = defineComponent({
      setup() {
        api = useTextStream(source)
        return () => null
      },
    })
    await mountSuspended(Host)
    await flush(1)
    api.reset()
    await new Promise(resolve => setTimeout(resolve, 40))
    expect(api.isComplete.value).toBe(false)
  })
})

describe('desplegables', () => {
  it('ChatReasoning se abre al empezar a transmitir, se cierra al terminar y el botón lo alterna', async () => {
    const streaming = ref(false)
    const Host = defineComponent({
      setup: () => () => h(ChatReasoning, { streaming: streaming.value }, () => [
        h(ChatReasoningTrigger, () => 'Razonamiento'),
        h(ChatReasoningContent, { content: 'pienso' }),
      ]),
    })
    const wrapper = await mountSuspended(Host)
    const trigger = wrapper.get('button')
    const region = wrapper.get('[data-state]')
    expect(trigger.attributes('aria-expanded')).toBe('false')
    expect(trigger.attributes('aria-controls')).toBe(region.attributes('id'))
    expect(region.attributes('inert')).toBeDefined()
    streaming.value = true
    await nextTick()
    expect(trigger.attributes('aria-expanded')).toBe('true')
    expect(region.attributes('data-state')).toBe('open')
    streaming.value = false
    await nextTick()
    expect(trigger.attributes('aria-expanded')).toBe('false')
    await trigger.trigger('click')
    expect(trigger.attributes('aria-expanded')).toBe('true')
    expect(wrapper.text()).toContain('pienso')
  })

  it('ChatReasoningContent también pinta Markdown', async () => {
    const wrapper = await mountSuspended(ChatReasoning, {
      props: { open: true },
      slots: { default: () => h(ChatReasoningContent, { markdown: true, content: '*idea*' }) },
    })
    await vi.waitFor(() => expect(wrapper.find('em').exists()).toBe(true))
  })

  it('ChatSteps empieza abierto; su icono se cambia por la flecha y la barra se puede reemplazar', async () => {
    const wrapper = await mountSuspended(ChatSteps, {
      slots: {
        default: () => [
          h(ChatStepsTrigger, { icon: 'lucide:search' }, () => 'Buscar'),
          h(ChatStepsContent, null, { default: () => h(ChatStepsItem, () => 'paso'), bar: () => h('i', { class: 'mi-barra' }) }),
        ],
      },
    })
    const trigger = wrapper.get('button')
    expect(trigger.attributes('aria-expanded')).toBe('true')
    expect(trigger.findAll('svg, .iconify, [class*="size-4"]').length).toBeGreaterThan(0)
    expect(wrapper.find('.mi-barra').exists()).toBe(true)
    await trigger.trigger('click')
    expect(trigger.attributes('aria-expanded')).toBe('false')

    const plain = await mountSuspended(ChatSteps, {
      props: { open: false },
      slots: { default: () => [h(ChatStepsTrigger, { swapIconOnHover: false, icon: 'lucide:x' }, () => 'Sin cambio'), h(ChatStepsTrigger, () => 'Sin icono'), h(ChatStepsContent, () => 'x')] },
    })
    expect(plain.find('[aria-hidden="true"].w-0\\.5').exists()).toBe(true)
  })

  it('ChatChainOfThought: cada paso se abre por separado y el último no lleva línea', async () => {
    const wrapper = await mountSuspended(ChatChainOfThought, {
      slots: {
        default: () => [1, 2].map(n => h(ChatChainOfThoughtStep, { key: n }, () => [
          h(ChatChainOfThoughtTrigger, n === 1 ? { icon: 'lucide:calendar' } : { swapIconOnHover: false }, () => `Paso ${n}`),
          h(ChatChainOfThoughtContent, () => h(ChatChainOfThoughtItem, () => `detalle ${n}`)),
        ])),
      },
    })
    const triggers = wrapper.findAll('button')
    expect(triggers.map(t => t.attributes('aria-expanded'))).toEqual(['false', 'false'])
    await triggers[1]!.trigger('click')
    expect(triggers.map(t => t.attributes('aria-expanded'))).toEqual(['false', 'true'])
    expect(wrapper.findAll('.group\\/cot')).toHaveLength(2)
    expect(wrapper.findAll('.group-last\\/cot\\:hidden')).toHaveLength(2)
  })

  it('ChatCollapsibleContent fuera de un desplegable falla', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(mountSuspended(ChatCollapsibleContent)).rejects.toThrow('debe usarse dentro de')
    warn.mockRestore()
  })

  it('ChatTool muestra estado, entrada, salida, error e id', async () => {
    const parts: ChatToolPart[] = [
      { type: 'buscar', state: 'input-streaming', input: { q: 'domingo' } },
      { type: 'leer', state: 'input-available' },
      { type: 'listar', state: 'output-available', input: { n: 2 }, output: { total: 2 }, toolCallId: 'call_1' },
      { type: 'bajar', state: 'output-error', errorText: 'Privado' },
    ]
    const labels: string[] = []
    for (const part of parts) {
      const wrapper = await mountSuspended(ChatTool, { props: { toolPart: part, defaultOpen: part.state === 'output-available' } })
      labels.push(wrapper.get('.badge').text())
      if (part.state === 'input-streaming') expect(wrapper.text()).toContain('Procesando la llamada…')
      if (part.state === 'output-available') {
        expect(wrapper.get('button').attributes('aria-expanded')).toBe('true')
        expect(wrapper.get('dl').text()).toContain('n: 2')
        expect(wrapper.get('pre').text()).toContain('"total": 2')
        expect(wrapper.text()).toContain('ID de llamada: call_1')
      }
      if (part.state === 'output-error') {
        expect(wrapper.text()).toContain('Privado')
        await wrapper.get('button').trigger('click')
        expect(wrapper.get('button').attributes('aria-expanded')).toBe('true')
      }
    }
    expect(labels).toEqual(['Procesando', 'Lista', 'Completada', 'Error'])
  })
})

describe('fuentes, avisos y barras', () => {
  it('ChatSource enlaza la cita, la nombra y la describe con la tarjeta', async () => {
    const wrapper = await mountSuspended(ChatSource, {
      props: { href: 'https://www.letras.com/a' },
      slots: { default: () => [h(ChatSourceTrigger, { label: 1, showFavicon: true }), h(ChatSourceContent, { title: 'Letras', description: 'Canciones' })] },
    })
    const [pill, card] = wrapper.findAll('a')
    expect(pill!.attributes('aria-label')).toBe('Fuente 1: letras.com (se abre en otra pestaña)')
    expect(pill!.attributes('target')).toBe('_blank')
    expect(pill!.get('img').attributes('src')).toContain(encodeURIComponent('https://www.letras.com/a'))
    expect(card!.attributes('tabindex')).toBe('-1')
    expect(wrapper.get(`#${pill!.attributes('aria-describedby')}`).text()).toContain('Canciones')

    const bare = await mountSuspended(ChatSource, { props: { href: 'https://letras.com' }, slots: { default: () => h(ChatSourceTrigger) } })
    expect(bare.get('a').text()).toBe('letras.com')
    expect(bare.get('a').attributes('aria-label')).toBe('Fuente: letras.com (se abre en otra pestaña)')
    expect(bare.find('img').exists()).toBe(false)
  })

  it('ChatSystemMessage: variantes, icono propio u oculto y botón', async () => {
    const info = await mountSuspended(ChatSystemMessage, { slots: { default: () => 'Aviso' } })
    expect(info.classes()).toContain('border-base-300')
    expect(info.find('button').exists()).toBe(false)
    const error = await mountSuspended(ChatSystemMessage, { props: { variant: 'error', fill: true, cta: 'Reintentar' } })
    expect(error.classes()).toContain('bg-error/10')
    await error.get('button').trigger('click')
    expect(error.emitted('cta')).toHaveLength(1)
    const warning = await mountSuspended(ChatSystemMessage, { props: { variant: 'warning', hideIcon: true } })
    expect(warning.classes()).toContain('border-warning')
    expect(warning.find('[aria-hidden="true"]').exists()).toBe(false)
    const custom = await mountSuspended(ChatSystemMessage, { props: { icon: 'lucide:clock' } })
    expect(custom.find('[aria-hidden="true"]').exists()).toBe(true)
  })

  it('ChatThinkingBar ofrece sus botones solo si alguien escucha', async () => {
    const onClick = vi.fn()
    const onStop = vi.fn()
    const both = await mountSuspended(ChatThinkingBar, { props: { onClick, onStop, text: 'Leyendo' } })
    const [open, stop] = both.findAll('button')
    expect(open!.text()).toBe('Leyendo')
    expect(stop!.text()).toBe('Responder ahora')
    await open!.trigger('click')
    await stop!.trigger('click')
    expect(onClick).toHaveBeenCalledOnce()
    expect(onStop).toHaveBeenCalledOnce()
    const quiet = await mountSuspended(ChatThinkingBar)
    expect(quiet.find('button').exists()).toBe(false)
    expect(quiet.get('[role="status"]').text()).toBe('Pensando')
  })

  it('ChatFeedbackBar emite útil, no útil y cerrar', async () => {
    const wrapper = await mountSuspended(ChatFeedbackBar)
    expect(wrapper.text()).toContain('¿Te sirvió esta respuesta?')
    for (const name of ['Útil', 'No útil', 'Cerrar']) await wrapper.get(`[aria-label="${name}"]`).trigger('click')
    expect(Object.keys(wrapper.emitted())).toEqual(expect.arrayContaining(['helpful', 'notHelpful', 'close']))
  })

  it('ChatPromptSuggestion: píldora, fila con coincidencia y fila sin ella', async () => {
    const pill = await mountSuspended(ChatPromptSuggestion, { props: { text: 'Hola' } })
    expect(pill.classes()).toContain('rounded-full')
    const row = await mountSuspended(ChatPromptSuggestion, { props: { text: 'Canciones del domingo', highlight: 'DOMINGO' } })
    expect(row.get('mark').text()).toBe('domingo')
    const miss = await mountSuspended(ChatPromptSuggestion, { props: { text: 'Canciones', highlight: 'xyz' } })
    expect(miss.find('mark').exists()).toBe(false)
    expect(miss.text()).toBe('Canciones')
  })
})

describe('cargadores y brillo', () => {
  it('cada variante se anuncia y ninguna usa tamaños fuera de los literales', async () => {
    for (const variant of CHAT_LOADER_VARIANTS) {
      for (const size of ['sm', 'lg'] as const) {
        const wrapper = await mountSuspended(ChatLoader, { props: { variant, size } })
        const status = wrapper.get('[role="status"]')
        expect(status.attributes('data-variant')).toBe(variant)
        const textual = ['text-blink', 'text-shimmer', 'loading-dots'].includes(variant)
        expect(status.text()).toContain(textual ? 'Pensando' : 'Cargando')
      }
    }
    const unknown = await mountSuspended(ChatLoader, { props: { variant: 'otro' as never, label: 'Esperando' } })
    expect(unknown.find('.animate-spin').exists()).toBe(true)
    expect(unknown.text()).toBe('Esperando')
  })

  it('ChatTextShimmer acota el brillo y usa la duración pedida', async () => {
    const wrapper = await mountSuspended(ChatTextShimmer, { props: { spread: 90, duration: 2, as: 'p' }, slots: { default: () => 'Pensando' } })
    expect(wrapper.element.tagName).toBe('P')
    // happy-dom descarta el degradado (no entiende `color-mix`): solo se comprueba la duración.
    expect(wrapper.attributes('style')).toContain('animation-duration: 2s')
  })
})

describe('adjuntos e imágenes', () => {
  const file = (name: string) => new File(['x'], name, { type: 'text/plain' })
  const drag = (type: string, files: File[] = [], types = ['Files']) => {
    const event = new Event(type, { bubbles: true, cancelable: true }) as DragEvent
    Object.defineProperty(event, 'dataTransfer', { value: { types, files } })
    window.dispatchEvent(event)
    return event
  }

  it('el botón abre el selector y los archivos elegidos se emiten (uno solo sin multiple)', async () => {
    const wrapper = await mountSuspended(ChatFileUpload, {
      props: { multiple: false, accept: 'image/*' },
      slots: { default: () => h(ChatFileUploadTrigger, { 'aria-label': 'Adjuntar' }, () => 'Adjuntar') },
    })
    const input = wrapper.get('input[type="file"]')
    expect(input.attributes('accept')).toBe('image/*')
    const click = vi.spyOn(input.element as HTMLInputElement, 'click')
    await wrapper.get('button').trigger('click')
    expect(click).toHaveBeenCalledOnce()
    Object.defineProperty(input.element, 'files', { configurable: true, value: [file('a.txt'), file('b.txt')] })
    await input.trigger('change')
    expect(wrapper.emitted('files')![0]![0]).toHaveLength(1)
    Object.defineProperty(input.element, 'files', { configurable: true, value: [] })
    await input.trigger('change')
    expect(wrapper.emitted('files')).toHaveLength(1)
  })

  it('al arrastrar archivos aparece la capa y al soltarlos se adjuntan', async () => {
    const wrapper = await mountSuspended(ChatFileUpload, {
      slots: { default: () => h(ChatFileUploadContent, () => h('p', { class: 'capa' }, 'Suelta')) },
      attachTo: document.body,
    })
    const ignored = drag('dragenter', [], ['text/plain'])
    expect(ignored.defaultPrevented).toBe(false)
    drag('dragleave')
    drag('drop')
    drag('dragenter')
    drag('dragenter')
    await nextTick()
    expect(document.querySelector('.capa')).not.toBeNull()
    expect(drag('dragover').defaultPrevented).toBe(true)
    drag('dragleave')
    await nextTick()
    expect(document.querySelector('.capa')).not.toBeNull()
    drag('dragleave')
    await nextTick()
    expect(document.querySelector('.capa')).toBeNull()
    expect(drag('dragover').defaultPrevented).toBe(false)

    drag('dragenter')
    drag('drop', [file('a.txt'), file('b.txt')])
    await nextTick()
    expect(document.querySelector('.capa')).toBeNull()
    expect(wrapper.emitted('files')![0]![0]).toHaveLength(2)
  })

  it('desactivado no abre el selector ni reacciona al arrastre', async () => {
    const wrapper = await mountSuspended(ChatFileUpload, {
      props: { disabled: true },
      slots: { default: () => h(ChatFileUploadTrigger, () => 'Adjuntar') },
    })
    const click = vi.spyOn(wrapper.get('input').element as HTMLInputElement, 'click')
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
    ;(wrapper.get('button').element as HTMLButtonElement).click()
    expect(click).not.toHaveBeenCalled()
    expect(drag('dragenter').defaultPrevented).toBe(false)
    const input = wrapper.get('input')
    Object.defineProperty(input.element, 'files', { configurable: true, value: [file('a.txt')] })
    await input.trigger('change')
    expect(wrapper.emitted('files')).toBeUndefined()
  })

  it('ChatImage pinta base64, bytes o un esqueleto', async () => {
    const base64 = await mountSuspended(ChatImage, { props: { alt: 'Logo', base64: 'AAA', mediaType: 'image/svg+xml' } })
    expect(base64.get('img').attributes('src')).toBe('data:image/svg+xml;base64,AAA')
    // El Blob de happy-dom no es el de Node: se simula la URL del objeto.
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:logo')
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const bytes = await mountSuspended(ChatImage, { props: { alt: 'Logo', uint8Array: new Uint8Array([1, 2]) } })
    expect(bytes.get('img').attributes('src')).toBe('blob:logo')
    expect(createObjectURL).toHaveBeenCalledOnce()
    bytes.unmount()
    createObjectURL.mockRestore()
    revoke.mockRestore()
    const empty = await mountSuspended(ChatImage, { props: { alt: 'Generando' } })
    expect(empty.get('[role="img"]').attributes('aria-label')).toBe('Generando')
  })
})

describe('/storybook/asistente', () => {
  it('muestra cada historia y sus demostraciones funcionan', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    mockApi('GET', '/favicon.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>')
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:logo')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const wrapper = await mountSuspended(AsistentePage)
    expect(wrapper.get('h1').text()).toBe('Storybook del asistente')
    expect(wrapper.findAll('h2').map(h2 => h2.text())).toContain('Entrada de mensaje')

    // Enviar con texto: «Enviando…», el botón pasa a «Detener» y vuelve solo.
    const textarea = wrapper.get('textarea')
    await textarea.setValue('  ')
    expect(wrapper.get('button[aria-label="Enviar"]').attributes('disabled')).toBeDefined()
    await textarea.trigger('keydown', { key: 'Enter' })
    expect(wrapper.text()).not.toContain('Enviando…')
    await textarea.setValue('Hola')
    await wrapper.get('button[aria-label="Enviar"]').trigger('click')
    expect(wrapper.text()).toContain('Enviando…')
    await textarea.trigger('keydown', { key: 'Enter' }) // mientras responde no se reenvía
    await wrapper.get('button[aria-label="Detener"]').trigger('click')
    expect(wrapper.text()).toContain('Último envío: «Hola»')

    // Adjuntar y quitar.
    const input = wrapper.get('input[type="file"]')
    Object.defineProperty(input.element, 'files', { configurable: true, value: [new File(['abc'], 'nota.txt')] })
    await input.trigger('change')
    expect(wrapper.get('[aria-label="Adjuntos"]').text()).toContain('nota.txt')
    await wrapper.get('button[aria-label="Quitar nota.txt"]').trigger('click')
    expect(wrapper.find('[aria-label="Adjuntos"]').exists()).toBe(false)
    await input.trigger('change')
    await wrapper.get('button[aria-label="Enviar"]').trigger('click')
    expect(wrapper.text()).toContain('Enviando…')
    vi.advanceTimersByTime(1500)
    await nextTick()
    expect(wrapper.find('button[aria-label="Detener"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('Último envío: «1 adjunto(s)»')

    // Sugerencias: filtrar, sin coincidencias y elegir.
    const filter = wrapper.get('input[aria-label="Filtrar sugerencias"]')
    expect(wrapper.text()).toContain('Escribe arriba para ver la lista')
    await filter.setValue('zzz')
    expect(wrapper.text()).toContain('Ninguna sugerencia coincide.')
    await filter.setValue('domingo')
    await wrapper.get('[aria-label="Sugerencias que coinciden"] button').trigger('click')
    expect((filter.element as HTMLInputElement).value).toBe('¿Qué canciones tenemos para el domingo?')
    // Solo las píldoras de la tarjeta «Sugerencias»: la de UI generativa tiene las suyas antes en la página.
    const suggestions = wrapper.findAll('section').find(s => s.find('h2').text() === 'Sugerencias')!
    await suggestions.findAll('button.rounded-full')[1]!.trigger('click')
    expect((filter.element as HTMLInputElement).value).toBe('Resume las peticiones de oración de esta semana')

    // Valorar el mensaje.
    const up = wrapper.findAll('button[aria-label="Útil"]')[0]!
    await up.trigger('click')
    expect(up.attributes('aria-pressed')).toBe('true')
    await up.trigger('click')
    expect(up.attributes('aria-pressed')).toBe('false')
    const down = wrapper.findAll('button[aria-label="No útil"]')[0]!
    await down.trigger('click')
    await down.trigger('click')
    expect(down.attributes('aria-pressed')).toBe('false')

    // Conversación: el mensaje de prueba se transmite palabra a palabra.
    const ask = wrapper.findAll('button').find(b => b.text() === 'Enviar un mensaje de prueba')!
    await ask.trigger('click')
    expect(ask.attributes('disabled')).toBeDefined()
    await ask.trigger('click')
    vi.advanceTimersByTime(90 * 60)
    await nextTick()
    expect(wrapper.text()).toContain('pueda revisar el material con tiempo.')
    expect(ask.attributes('disabled')).toBeUndefined()

    // Respuesta transmitida: cambiar de modo y repetir.
    for (const text of ['Desvanecer', 'Máquina de escribir', 'Repetir']) {
      await wrapper.findAll('button').find(b => b.text() === text)!.trigger('click')
    }

    // Razonamiento simulado.
    const think = wrapper.findAll('button').find(b => b.text() === 'Simular razonamiento')!
    await think.trigger('click')
    expect(wrapper.text()).toContain('Razonando…')
    vi.advanceTimersByTime(3000)
    await nextTick()
    expect(wrapper.text()).toContain('Ver razonamiento')

    // Pasos cerrados que se abren.
    const closed = wrapper.findAll('button').find(b => b.text() === 'Pasos cerrados por defecto')!
    await closed.trigger('click')
    expect(closed.attributes('aria-expanded')).toBe('true')

    // Avisos y barras: última acción y cerrar la valoración.
    await wrapper.findAll('button').find(b => b.text() === 'Reintentar')!.trigger('click')
    expect(wrapper.text()).toContain('Última acción: Reintentar')
    await wrapper.findAll('button').find(b => b.text() === 'Responder ahora')!.trigger('click')
    expect(wrapper.text()).toContain('Última acción: Responder ahora')
    const bar = wrapper.findAll('button').find(b => b.text().startsWith('Pensando'))!
    await bar.trigger('click')
    expect(wrapper.text()).toContain('Última acción: Ver razonamiento')
    const feedback = wrapper.findAll('button[aria-label="Útil"]').at(-1)!
    await feedback.trigger('click')
    expect(wrapper.text()).toContain('Última acción: Útil')
    await wrapper.findAll('button[aria-label="No útil"]').at(-1)!.trigger('click')
    expect(wrapper.text()).toContain('Última acción: No útil')
    await wrapper.findAll('button[aria-label="Cerrar"]').at(-1)!.trigger('click')
    await wrapper.findAll('button').find(b => b.text() === 'Volver a mostrar')!.trigger('click')
    expect(wrapper.find('button[aria-label="Cerrar"]').exists()).toBe(true)
  })

  it('sin la imagen de ejemplo deja los esqueletos', async () => {
    mockApi('GET', '/favicon.svg', () => {
      throw new Error('sin imagen')
    })
    const wrapper = await mountSuspended(AsistentePage)
    await flush()
    expect(wrapper.findAll('[role="img"].skeleton').length).toBeGreaterThanOrEqual(1)
  })
})
