// Experiencia del chat del asistente (change `assistant-chat-foundation`, grupo 5): caja, sugerencias y aviso del estado
// limpio; primer envío (un id, un `Chat`, navega al chat y lo sigue ahí); avisos de error (límite con el texto devuelto a
// la caja, fallo con «Reintentar», no disponible); hilo (consultas, razonamiento, escribiendo, Markdown sin scripts) y
// valoraciones. `@ai-sdk/vue` y `ai` se sustituyen por un `Chat` falso que sigue un guion por prueba.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import type { AssistantThreadDetail, Me } from '#shared/types/api'
import AssistantComposer from '~/components/assistant/AssistantComposer.vue'
import AssistantMessage from '~/components/assistant/AssistantMessage.vue'
import AssistantThread from '~/components/assistant/AssistantThread.vue'
import AssistantIndex from '~/pages/asistente/index.vue'
import AssistantThreadPage from '~/pages/asistente/[id].vue'
import { resetAssistantChats } from '~/composables/useAssistantChat'
import type { Queryable } from './helpers/api'
import { calls, failWith, flush, mockApi, resetCalls } from './helpers/api'

const { client } = vi.hoisted(() => ({ client: { logout: vi.fn() } }))
mockNuxtImport('useAuthClient', () => () => client)

interface Step {
  /** Partes de la respuesta (por defecto, un texto). */
  parts?: { type: string, [key: string]: unknown }[]
  /** El envío falla con este error (como lo deja el AI SDK). */
  error?: unknown
  /** La respuesta queda transmitiendo hasta que se resuelva. */
  hold?: Promise<void>
}

interface FakeChatShape {
  id: string
  messages: { id: string, role: string, parts: { type: string, [key: string]: unknown }[] }[]
  status: string
  stopped: number
  bodies: unknown[]
  triggers: string[]
}

const sdk = vi.hoisted(() => ({
  instances: [] as FakeChatShape[],
  script: [] as Step[],
  /** El próximo `new Chat` falla (como si `@ai-sdk/vue` no cargara). */
  failNext: false,
  transports: [] as { prepareSendMessagesRequest: (o: { id: string, messages: unknown[] }) => { body: unknown } }[],
}))

vi.mock('ai', () => ({
  DefaultChatTransport: class {
    options: unknown
    constructor(options: (typeof sdk.transports)[number]) {
      this.options = options
      sdk.transports.push(options)
    }
  },
}))

vi.mock('@ai-sdk/vue', async () => {
  const { ref, shallowRef } = await import('vue')
  let n = 0
  class Chat {
    id: string
    init: { id: string, messages?: unknown[], generateId: () => string, transport: { options: (typeof sdk.transports)[number] }, onFinish?: (o: { isError: boolean }) => void }
    list = ref<FakeChatShape['messages']>([])
    state = ref('ready')
    failure = shallowRef<unknown>(undefined)
    stopped = 0
    bodies: unknown[] = []
    triggers: string[] = []
    constructor(init: Chat['init']) {
      if (sdk.failNext) {
        sdk.failNext = false
        throw new TypeError('Failed to fetch dynamically imported module')
      }
      this.id = init.id
      this.init = init
      this.list.value = (init.messages ?? []) as FakeChatShape['messages']
      sdk.instances.push(this as unknown as FakeChatShape)
    }

    get messages() { return this.list.value }
    set messages(value) { this.list.value = value }
    get status() { return this.state.value }
    get error() { return this.failure.value }
    clearError() {
      if (this.state.value === 'error') {
        this.state.value = 'ready'
        this.failure.value = undefined
      }
    }

    async sendMessage(message: FakeChatShape['messages'][number]) {
      this.list.value = [...this.list.value, message]
      await this.respond('submit-message')
    }

    async regenerate() {
      if (this.list.value.at(-1)?.role === 'assistant') this.list.value = this.list.value.slice(0, -1)
      await this.respond('regenerate-message')
    }

    async stop() {
      this.stopped++
      if (this.state.value === 'streaming' || this.state.value === 'submitted') this.state.value = 'ready'
    }

    async respond(trigger: string) {
      this.triggers.push(trigger)
      this.bodies.push(this.init.transport.options.prepareSendMessagesRequest({ id: this.id, messages: this.list.value }).body)
      const step = sdk.script.shift() ?? {}
      this.state.value = 'submitted'
      await Promise.resolve()
      if (step.error) {
        this.state.value = 'error'
        this.failure.value = step.error
        this.init.onFinish?.({ isError: true })
        return
      }
      this.list.value = [...this.list.value, { id: `reply-${++n}`, role: 'assistant', parts: step.parts ?? [{ type: 'text', text: 'Respuesta lista' }] }]
      this.state.value = 'streaming'
      if (step.hold) await step.hold
      if (this.state.value !== 'streaming') return
      this.state.value = 'ready'
      this.init.onFinish?.({ isError: false })
    }
  }
  return { Chat }
})

const T1 = '3f2504e0-4f89-11d3-9a0c-0305e82c3301'
const me: Me = {
  user: { id: 'u1', email: 'ana@iglesia.org', name: 'Ana López' },
  profile: { userId: 'u1', email: 'ana@iglesia.org', name: 'Ana López', role: 'editor', status: 'active', createdAt: '' },
}

const httpError = (statusCode: number, data: Record<string, unknown>) => ({ statusCode, responseBody: JSON.stringify({ data }), message: 'x' })

function storedThread(overrides: Partial<AssistantThreadDetail> = {}): AssistantThreadDetail {
  return {
    id: T1,
    title: '¿Quién va el domingo?',
    lastMessageAt: '2026-12-16T10:00:00.000Z',
    createdAt: '2026-12-16T10:00:00.000Z',
    replying: false,
    messages: [
      { id: 'm1', role: 'user', webSearch: false, parts: [{ type: 'text', text: '¿Quién va el domingo?' }], createdAt: '', rating: null },
      { id: 'm2', role: 'assistant', webSearch: false, parts: [{ type: 'text', text: 'Van **Luis** y Marta.' }], createdAt: '', rating: 'up' },
    ],
    ...overrides,
  }
}

const textarea = (wrapper: { get: (s: string) => { element: Element } }) => wrapper.get('textarea').element as HTMLTextAreaElement
const button = (wrapper: Queryable, label: string) =>
  wrapper.findAll('button').find(b => b.attributes('aria-label') === label || b.text().trim() === label)

beforeEach(() => {
  resetCalls()
  resetAssistantChats()
  sdk.instances.length = 0
  sdk.script.length = 0
  sdk.transports.length = 0
  sdk.failNext = false
  useMe().me.value = me
  useState('assistant-threads').value = { items: [], nextCursor: null, status: 'idle', loadingMore: false, moreError: false }
  useState('assistant-ratings').value = {}
  mockApi('GET', '/api/me', me)
  mockApi('GET', '/api/realtime/pulse', { cursor: '2026-10-14T10:00:00.000Z', pendingCount: 0, newSubmissions: [], pendingUsers: 0 })
  mockApi('GET', '/api/asistente/hilos', { items: [], nextCursor: null })
  mockApi('GET', '/api/asistente/estado', { available: true })
  clearNuxtData()
  useToast().toasts.value = []
})

afterEach(() => {
  vi.useRealTimers()
})

describe('AssistantComposer', () => {
  it('Herramientas conserva el foco dentro, Escape vuelve al botón y salir cierra sin enfocar la caja', async () => {
    const page = await mountSuspended(AssistantComposer, { props: { webSearchAvailable: true }, attachTo: document.body })
    const trigger = button(page, 'Herramientas')!
    const el = trigger.element as HTMLButtonElement
    const area = textarea(page)
    el.focus()
    await trigger.trigger('keydown', { key: 'Escape' })
    await trigger.trigger('click')
    const box = page.get('input[type="checkbox"]')
    ;(box.element as HTMLInputElement).focus()
    await box.trigger('pointerdown')
    await box.setValue(true)
    expect(document.activeElement).toBe(box.element)
    expect(trigger.attributes('aria-expanded')).toBe('true')
    await box.trigger('keydown', { key: 'Escape' })
    expect(document.activeElement).toBe(el)
    expect(trigger.attributes('aria-expanded')).toBe('false')
    await trigger.trigger('click')
    area.focus()
    await flush()
    expect(trigger.attributes('aria-expanded')).toBe('false')
    await trigger.trigger('click')
    await page.get('textarea').trigger('pointerdown')
    expect(trigger.attributes('aria-expanded')).toBe('false')
    expect(page.emitted('submit')).toBeUndefined()
    page.unmount()
  })

  it('sin clave explica por qué no hay búsqueda y permite enviar el mensaje normal', async () => {
    const wrapper = await mountSuspended(AssistantComposer, { props: { modelValue: 'Hola' } })
    await button(wrapper, 'Herramientas')!.trigger('click')
    expect(wrapper.text()).toContain(messages.assistant.webSearch.notConfigured)
    expect(wrapper.get('input[type="checkbox"]').attributes('disabled')).toBeDefined()
    await button(wrapper, 'Enviar')!.trigger('click')
    expect(wrapper.emitted('submit')).toEqual([[{ text: 'Hola', webSearch: false }]])
    wrapper.unmount()
  })

  it('Intro envía el texto sin espacios y vacía la caja; Mayús+Intro y un texto en blanco no envían', async () => {
    const wrapper = await mountSuspended(AssistantComposer, { props: { modelValue: '' } })
    const area = wrapper.get('textarea')
    await area.setValue('   ')
    await area.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('submit')).toBeUndefined()
    expect(button(wrapper, 'Enviar')!.attributes('disabled')).toBeDefined()

    await area.setValue('  Hola  ')
    await area.trigger('keydown', { key: 'Enter', shiftKey: true })
    expect(wrapper.emitted('submit')).toBeUndefined()
    await area.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('submit')).toEqual([[{ text: 'Hola', webSearch: false }]])
    expect(wrapper.emitted('update:modelValue')!.at(-1)).toEqual([''])
    wrapper.unmount()
  })

  it('mientras responde el botón es «Detener» y no acepta otro envío; bloqueada no envía ni ofrece detener', async () => {
    const wrapper = await mountSuspended(AssistantComposer, { props: { modelValue: 'Otra pregunta', busy: true } })
    expect(button(wrapper, 'Enviar')).toBeUndefined()
    await wrapper.get('textarea').trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('submit')).toBeUndefined()
    await wrapper.get('button[aria-label="Detener"]').trigger('click')
    expect(wrapper.emitted('stop')).toHaveLength(1)

    await wrapper.setProps({ busy: false, locked: true })
    expect(button(wrapper, 'Detener')).toBeUndefined()
    expect(button(wrapper, 'Enviar')!.attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })

  it('el foco no cae al body: «Detener» lo devuelve al texto, y también si la respuesta termina con el foco en «Detener»', async () => {
    const wrapper = await mountSuspended(AssistantComposer, { props: { modelValue: '', busy: true }, attachTo: document.body })
    await wrapper.get('button[aria-label="Detener"]').trigger('click')
    expect(wrapper.emitted('stop')).toHaveLength(1)
    expect(document.activeElement).toBe(wrapper.get('textarea').element)

    ;(wrapper.get('button[aria-label="Detener"]').element as HTMLButtonElement).focus()
    await wrapper.setProps({ busy: false })
    await flush()
    expect(document.activeElement).toBe(wrapper.get('textarea').element)
    wrapper.unmount()
  })

  it('el contador aparece cerca del límite y pasado el límite avisa y no envía', async () => {
    const wrapper = await mountSuspended(AssistantComposer, { props: { modelValue: 'a'.repeat(100) } })
    expect(wrapper.get('textarea').attributes('aria-describedby')).toBeUndefined()
    await wrapper.setProps({ modelValue: 'a'.repeat(3600) })
    expect(wrapper.text()).toContain('3,600 de 4,000 caracteres')
    expect(wrapper.get('textarea').attributes('aria-describedby')).toBeTruthy()
    await wrapper.setProps({ modelValue: 'a'.repeat(4001) })
    expect(wrapper.text()).toContain('como máximo 4,000 caracteres')
    expect(wrapper.get('textarea').attributes('aria-invalid')).toBe('true')
    expect(button(wrapper, 'Enviar')!.attributes('disabled')).toBeDefined()
    await wrapper.get('textarea').trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('submit')).toBeUndefined()
    wrapper.unmount()
  })

  it('no disponible: la caja queda desactivada y lo dice', async () => {
    const wrapper = await mountSuspended(AssistantComposer, { props: { modelValue: '', disabled: true } })
    expect(wrapper.get('textarea').attributes('disabled')).toBeDefined()
    expect(wrapper.get('textarea').attributes('placeholder')).toBe('El asistente no está disponible')
    wrapper.unmount()
  })
})

describe('/asistente (estado limpio)', () => {
  it('una sugerencia llena la caja y le da el foco sin enviar; el aviso de privacidad está a la vista', async () => {
    const wrapper = await mountSuspended(AssistantIndex, { route: '/asistente', attachTo: document.body })
    await flush()
    const chips = wrapper.get('ul[aria-label="Sugerencias para empezar"]').findAll('button')
    expect(chips.length).toBeGreaterThan(1)
    await chips[0]!.trigger('click')
    await flush()
    expect(textarea(wrapper).value).toBe(messages.assistant.suggestions[0])
    expect(document.activeElement).toBe(textarea(wrapper))
    expect(sdk.instances).toHaveLength(0)
    expect(wrapper.text()).toContain('OpenRouter')
    expect(wrapper.text()).toContain('Exa recibe el mensaje completo solo si activas la búsqueda web y se usa')
    expect(wrapper.text()).toContain('No se comparte con Exa el historial ni los resultados de Cloudy')
    expect(wrapper.text()).toContain('30 días sin actividad')
    wrapper.unmount()
  })

  it('no disponible: la caja se desactiva con el motivo y no hay sugerencias', async () => {
    mockApi('GET', '/api/asistente/estado', { available: false })
    const wrapper = await mountSuspended(AssistantIndex, { route: '/asistente' })
    await flush()
    expect(wrapper.text()).toContain('El asistente no está disponible por ahora')
    expect(wrapper.get('textarea').attributes('disabled')).toBeDefined()
    expect(wrapper.find('ul[aria-label="Sugerencias para empezar"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('el primer envío crea un solo chat con un id nuevo, manda solo el mensaje nuevo y abre /asistente/<id>, que sigue la respuesta', async () => {
    const wrapper = await mountSuspended(AssistantIndex, { route: '/asistente' })
    await flush()
    await wrapper.get('textarea').setValue('¿Quién está asignado el domingo?')
    await wrapper.get('textarea').trigger('keydown', { key: 'Enter' })
    await flush()

    // El cliente del chat se carga con `import()` en este primer envío: la navegación llega unos ticks después.
    await vi.waitFor(() => expect(sdk.instances).toHaveLength(1))
    const chat = sdk.instances[0]!
    expect(chat.id).toMatch(/^[0-9a-f-]{36}$/)
    await vi.waitFor(() => expect(useRouter().currentRoute.value.path).toBe(`/asistente/${chat.id}`))
    const user = chat.messages.find(m => m.role === 'user')!
    expect(chat.bodies).toEqual([{ threadId: chat.id, messageId: user.id, text: '¿Quién está asignado el domingo?', webSearch: false }])
    expect(useAssistantThreads().items.value[0]).toMatchObject({ id: chat.id, title: '¿Quién está asignado el domingo?' })
    wrapper.unmount()

    // La página del chat toma el mismo `Chat`: no lo pide al servidor ni crea otro.
    resetCalls()
    const page = await mountSuspended(AssistantThreadPage, { route: `/asistente/${chat.id}`, attachTo: document.body })
    await flush()
    // La caja de `/asistente` ya no existe: el foco vuelve a la de esta página.
    expect(document.activeElement).toBe(textarea(page))
    expect(calls.some(c => c.url === `/api/asistente/hilos/${chat.id}`)).toBe(false)
    expect(sdk.instances).toHaveLength(1)
    expect(page.findAll('[data-role="user"]')).toHaveLength(1)
    expect(page.get('[data-role="assistant"]').text()).toContain('Respuesta lista')
    expect(page.get('h1').text()).toBe('¿Quién está asignado el domingo?')
    page.unmount()
  })

  it('dos envíos seguidos desde el estado limpio crean un solo chat', async () => {
    const wrapper = await mountSuspended(AssistantIndex, { route: '/asistente' })
    await flush()
    const box = wrapper.findComponent(AssistantComposer)
    box.vm.$emit('submit', { text: 'Primera', webSearch: false })
    box.vm.$emit('submit', { text: 'Segunda', webSearch: false })
    await vi.waitFor(() => expect(sdk.instances).toHaveLength(1))
    await flush()
    expect(sdk.instances).toHaveLength(1)
    expect(sdk.instances[0]!.messages.filter(m => m.role === 'user')).toHaveLength(1)
    wrapper.unmount()
  })

  it('si el cliente del chat no arranca, nada sale: el texto vuelve a la caja, se avisa y no se navega', async () => {
    sdk.failNext = true
    const wrapper = await mountSuspended(AssistantIndex, { route: '/asistente' })
    await flush()
    await wrapper.get('textarea').setValue('Hola')
    await wrapper.get('textarea').trigger('keydown', { key: 'Enter' })
    await flush()
    expect(sdk.instances).toHaveLength(0)
    expect(textarea(wrapper).value).toBe('Hola')
    expect(useToast().toasts.value.at(-1)).toMatchObject({ message: messages.assistant.sendFailed, type: 'error' })
    expect(useRouter().currentRoute.value.path).toBe('/asistente')
    wrapper.unmount()
  })
})

describe('/asistente/<id>: errores y reintentos', () => {
  it('429 en el primer envío: el aviso dice los minutos, el texto vuelve a la caja y el chat nuevo sale de Recientes', async () => {
    mockApi('GET', '/api/asistente/estado', { available: true, webSearchAvailable: true })
    sdk.script.push({ error: httpError(429, { code: 'rate_limited', retryAfter: 600 }) })
    const index = await mountSuspended(AssistantIndex, { route: '/asistente' })
    await flush()
    await button(index, 'Herramientas')!.trigger('click')
    await index.get('input[type="checkbox"]').setValue(true)
    await index.get('textarea').setValue('Hola')
    await index.get('textarea').trigger('keydown', { key: 'Enter' })
    await flush()
    const chat = sdk.instances[0]!
    index.unmount()

    const page = await mountSuspended(AssistantThreadPage, { route: `/asistente/${chat.id}` })
    await flush()
    const alert = page.get('[role="alert"][data-code="rate_limited"]')
    expect(alert.text()).toContain('unos 10 minutos')
    expect(alert.find('button').exists()).toBe(false)
    expect(textarea(page).value).toBe('Hola')
    expect(chat.bodies[0]).toMatchObject({ webSearch: true })
    await page.get('button[aria-expanded]').trigger('click')
    expect((page.get('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(true)
    expect(chat.messages).toHaveLength(0)
    expect(page.findAll('[data-role="user"]')).toHaveLength(0)
    expect(useAssistantThreads().items.value.some(item => item.id === chat.id)).toBe(false)
    page.unmount()
  })

  it('si la búsqueda deja de estar disponible conserva el permiso para corregirlo sin perder el mensaje', async () => {
    mockApi('GET', '/api/asistente/estado', { available: true, webSearchAvailable: true })
    mockApi('GET', `/api/asistente/hilos/${T1}`, storedThread())
    const page = await mountSuspended(AssistantThreadPage, { route: `/asistente/${T1}` })
    await flush()
    sdk.script.push({ error: httpError(503, { code: 'web_search_not_configured' }) })
    await button(page, 'Herramientas')!.trigger('click')
    await page.get('input[type="checkbox"]').setValue(true)
    await page.get('input[type="checkbox"]').trigger('keydown', { key: 'Escape' })
    await page.get('textarea').setValue('Actualidad')
    await page.get('textarea').trigger('keydown', { key: 'Enter' })
    await flush()
    expect(page.get('[role="alert"]').text()).toContain(messages.assistant.webSearch.notConfigured)
    expect(textarea(page).value).toBe('Actualidad')
    await page.get('button[aria-expanded]').trigger('click')
    const box = page.get('input[type="checkbox"]')
    expect((box.element as HTMLInputElement).checked).toBe(true)
    await box.setValue(false)
    await page.get('textarea').trigger('keydown', { key: 'Enter' })
    await flush()
    expect(sdk.instances[0]!.bodies[1]).toMatchObject({ text: 'Actualidad', webSearch: false })
    expect(page.text()).toContain('Respuesta lista')
    page.unmount()
  })

  it('chat lleno en un chat abierto: el texto vuelve a la caja con el foco, el mensaje sale del hilo y el chat sigue en Recientes', async () => {
    mockApi('GET', `/api/asistente/hilos/${T1}`, storedThread())
    const page = await mountSuspended(AssistantThreadPage, { route: `/asistente/${T1}`, attachTo: document.body })
    await flush()
    sdk.script.push({ error: httpError(409, { code: 'chat_full' }) })
    await page.get('textarea').setValue('Una más')
    await page.get('textarea').trigger('keydown', { key: 'Enter' })
    await flush()
    expect(page.get('[role="alert"][data-code="chat_full"]').text()).toContain('Nuevo chat')
    expect(textarea(page).value).toBe('Una más')
    expect(document.activeElement).toBe(textarea(page))
    expect(page.findAll('[data-role="user"]')).toHaveLength(1)
    expect(useAssistantThreads().items.value.some(item => item.id === T1)).toBe(true)
    page.unmount()
  })

  it('un fallo antes del texto deja el mensaje y ofrece «Reintentar», que responde sin duplicarlo', async () => {
    mockApi('GET', `/api/asistente/hilos/${T1}`, storedThread({ messages: [] }))
    const page = await mountSuspended(AssistantThreadPage, { route: `/asistente/${T1}` })
    await flush()
    sdk.script.push({ error: new Error('reply_failed') })
    await page.get('textarea').setValue('¿Qué canciones hay?')
    await page.get('textarea').trigger('keydown', { key: 'Enter' })
    await flush()
    const alert = page.get('[role="alert"][data-code="reply_failed"]')
    expect(alert.text()).toContain('El asistente no pudo responder')
    expect(page.findAll('[data-role="user"]')).toHaveLength(1)
    expect(textarea(page).value).toBe('')

    await button(alert, 'Reintentar')!.trigger('click')
    await flush()
    const chat = sdk.instances[0]!
    expect(chat.triggers).toEqual(['submit-message', 'regenerate-message'])
    expect(chat.bodies[0]).toEqual(chat.bodies[1])
    expect(page.findAll('[data-role="user"]')).toHaveLength(1)
    expect(page.get('[data-role="assistant"]').text()).toContain('Respuesta lista')
    expect(page.find('[role="alert"]').exists()).toBe(false)
    page.unmount()
  })

  it('no disponible durante la respuesta: error sin «Reintentar»', async () => {
    mockApi('GET', `/api/asistente/hilos/${T1}`, storedThread({ messages: [] }))
    const page = await mountSuspended(AssistantThreadPage, { route: `/asistente/${T1}` })
    await flush()
    sdk.script.push({ error: new Error('not_configured') })
    await page.get('textarea').setValue('Hola')
    await page.get('textarea').trigger('keydown', { key: 'Enter' })
    await flush()
    const alert = page.get('[role="alert"][data-code="not_configured"]')
    expect(alert.text()).toContain('Avisa a un administrador')
    expect(alert.find('button').exists()).toBe(false)
    page.unmount()
  })

  it('justo después de «Detener», un 409 de turno en curso se reenvía una vez solo', async () => {
    mockApi('GET', `/api/asistente/hilos/${T1}`, storedThread())
    const page = await mountSuspended(AssistantThreadPage, { route: `/asistente/${T1}` })
    await flush()
    let release!: () => void
    sdk.script.push({ parts: [{ type: 'text', text: 'Parcial' }], hold: new Promise<void>((resolve) => { release = resolve }) })
    await page.get('textarea').setValue('Primera')
    await page.get('textarea').trigger('keydown', { key: 'Enter' })
    await flush()
    expect(page.get('[data-streaming]').text()).toContain('Parcial')
    // Mientras transmite no hay valoraciones para esa respuesta.
    expect(page.get('[data-streaming]').find('button[aria-label="Útil"]').exists()).toBe(false)
    await page.get('button[aria-label="Detener"]').trigger('click')
    release()
    await flush()
    const chat = sdk.instances[0]!
    expect(chat.stopped).toBe(1)
    expect(page.find('[data-streaming]').exists()).toBe(false)
    // El texto recibido se queda en el hilo.
    expect(page.text()).toContain('Parcial')

    sdk.script.push({ error: httpError(409, { code: 'reply_in_progress' }) })
    await page.get('textarea').setValue('Segunda')
    await page.get('textarea').trigger('keydown', { key: 'Enter' })
    await new Promise(resolve => setTimeout(resolve, 1300))
    await flush()
    expect(chat.triggers).toEqual(['submit-message', 'submit-message', 'regenerate-message'])
    expect(page.find('[role="alert"]').exists()).toBe(false)
    expect(page.findAll('[data-role="user"]').map(m => m.text())).toEqual(['Tú: ¿Quién va el domingo?', 'Tú: Primera', 'Tú: Segunda'])
    page.unmount()
  })

  // Regresión: tras un corte de conexión a media respuesta el servidor ya la tenía guardada; «Reintentar» recibía 409
  // `message_conflict`, se mostraba como un fallo reintentable y cada intento gastaba un envío del límite.
  it('un reintento de un mensaje que ya tiene respuesta guardada la muestra, sin aviso ni más envíos', async () => {
    mockApi('GET', `/api/asistente/hilos/${T1}`, storedThread({ messages: [] }))
    const page = await mountSuspended(AssistantThreadPage, { route: `/asistente/${T1}` })
    await flush()
    sdk.script.push({ error: new TypeError('network error') })
    await page.get('textarea').setValue('¿Quién va el domingo?')
    await page.get('textarea').trigger('keydown', { key: 'Enter' })
    await flush()
    expect(button(page, 'Reintentar')).toBeDefined()

    sdk.script.push({ error: httpError(409, { code: 'message_conflict' }) })
    mockApi('GET', `/api/asistente/hilos/${T1}`, storedThread())
    await button(page, 'Reintentar')!.trigger('click')
    await flush()
    const chat = sdk.instances[0]!
    expect(chat.triggers).toEqual(['submit-message', 'regenerate-message'])
    expect(page.find('[role="alert"]').exists()).toBe(false)
    expect(button(page, 'Reintentar')).toBeUndefined()
    expect(page.findAll('[data-role]').map(m => m.attributes('data-role'))).toEqual(['user', 'assistant'])
    expect(page.get('[data-role="assistant"]').text()).toContain('Luis')
    // La respuesta guardada se puede valorar (lleva su id del servidor).
    expect(page.get('[data-role="assistant"]').find('button[aria-label="Útil"]').exists()).toBe(true)
    page.unmount()
  })

  it('si tampoco se puede leer lo guardado, el aviso pide recargar y no ofrece «Reintentar»', async () => {
    mockApi('GET', `/api/asistente/hilos/${T1}`, storedThread({ messages: storedThread().messages.slice(0, 1) }))
    const page = await mountSuspended(AssistantThreadPage, { route: `/asistente/${T1}` })
    await flush()
    sdk.script.push({ error: httpError(409, { code: 'message_conflict' }) })
    mockApi('GET', `/api/asistente/hilos/${T1}`, failWith(500, {}))
    await button(page, 'Reintentar')!.trigger('click')
    await flush()
    expect(page.get('[role="alert"]').attributes('data-code')).toBe('message_conflict')
    expect(page.get('[role="alert"]').text()).toContain(messages.assistant.alreadyAnswered)
    expect(button(page, 'Reintentar')).toBeUndefined()
    page.unmount()
  })

  // Regresión: borrar un chat dejaba su `Chat` vivo; la respuesta seguía llegando y al terminar lo devolvía a «Recientes»
  // sin título, y volver a su enlace mostraba la conversación borrada.
  it('borrar un chat que está respondiendo lo detiene, no vuelve a Recientes y su enlace muestra «ya no está»', async () => {
    mockApi('GET', `/api/asistente/hilos/${T1}`, storedThread({ messages: [] }))
    const page = await mountSuspended(AssistantThreadPage, { route: `/asistente/${T1}` })
    await flush()
    let release!: () => void
    sdk.script.push({ hold: new Promise<void>((resolve) => { release = resolve }) })
    await page.get('textarea').setValue('Hola')
    await page.get('textarea').trigger('keydown', { key: 'Enter' })
    await flush()
    const chat = sdk.instances[0]!
    const threads = useAssistantThreads()
    expect(threads.items.value.map(item => item.id)).toEqual([T1])

    mockApi('DELETE', `/api/asistente/hilos/${T1}`, () => null)
    const removing = threads.remove({ id: T1, title: 'Hola' })
    await flush()
    useConfirm().accept()
    expect(await removing).toBe(true)
    await flush()
    expect(chat.stopped).toBeGreaterThan(0)
    release()
    await flush()
    expect(threads.items.value).toEqual([])
    page.unmount()

    mockApi('GET', `/api/asistente/hilos/${T1}`, failWith(404, { code: 'thread_not_found' }))
    const again = await mountSuspended(AssistantThreadPage, { route: `/asistente/${T1}` })
    await flush()
    expect(again.text()).toContain('Este chat ya no está')
    again.unmount()
  })

  // Regresión (privacidad): al cambiar de sesión, el chat detenido de la anterior volvía a escribirse en «Recientes».
  it('salir detiene los chats y lo que termine después no toca Recientes ni las valoraciones de la sesión nueva', async () => {
    mockApi('GET', `/api/asistente/hilos/${T1}`, storedThread())
    const page = await mountSuspended(AssistantThreadPage, { route: `/asistente/${T1}` })
    await flush()
    let release!: () => void
    sdk.script.push({ hold: new Promise<void>((resolve) => { release = resolve }) })
    await page.get('textarea').setValue('Privado')
    await page.get('textarea').trigger('keydown', { key: 'Enter' })
    await flush()
    const chat = sdk.instances[0]!
    expect(useAssistantRatings().ratingOf('m2')).toBe('up')
    page.unmount()

    resetAssistantChats()
    useMe().clearMe()
    useMe().me.value = { ...me, user: { ...me.user, id: 'u2' } }
    expect(chat.stopped).toBeGreaterThan(0)
    // El `Chat` real avisa `onFinish` al detenerse: no debe devolver el chat a la lista de quien entra ahora.
    ;(chat as unknown as { init: { onFinish: (o: { isError: boolean }) => void } }).init.onFinish({ isError: false })
    release()
    await flush()
    expect(useAssistantThreads().items.value).toEqual([])
    expect(useAssistantRatings().ratingOf('m2')).toBeNull()
  })

  it('otra sesión no recibe el borrador ni el permiso de un envío rechazado', async () => {
    mockApi('GET', '/api/asistente/estado', { available: true, webSearchAvailable: true })
    sdk.script.push({ error: httpError(503, { code: 'web_search_not_configured' }) })
    const index = await mountSuspended(AssistantIndex, { route: '/asistente' })
    await flush()
    await button(index, 'Herramientas')!.trigger('click')
    await index.get('input[type="checkbox"]').setValue(true)
    await index.get('textarea').setValue('Privado')
    await index.get('textarea').trigger('keydown', { key: 'Enter' })
    await flush()
    const chat = sdk.instances[0]!
    expect(chat.bodies[0]).toMatchObject({ webSearch: true })
    index.unmount()
    useMe().clearMe()
    useMe().me.value = me
    mockApi('GET', `/api/asistente/hilos/${chat.id}`, storedThread({ id: chat.id, messages: [] }))
    const page = await mountSuspended(AssistantThreadPage, { route: `/asistente/${chat.id}` })
    await flush()
    expect(textarea(page).value).toBe('')
    await button(page, 'Herramientas')!.trigger('click')
    expect((page.get('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(false)
    expect(page.text()).not.toContain(messages.assistant.webSearch.notConfigured)
    page.unmount()
  })

  it('otra sesión olvida los chats de la anterior', async () => {
    const index = await mountSuspended(AssistantIndex, { route: '/asistente' })
    await flush()
    await index.get('textarea').setValue('Privado')
    await index.get('textarea').trigger('keydown', { key: 'Enter' })
    await flush()
    const chat = sdk.instances[0]!
    index.unmount()

    useMe().clearMe()
    useMe().me.value = me
    mockApi('GET', `/api/asistente/hilos/${chat.id}`, failWith(404, { code: 'thread_not_found' }))
    resetCalls()
    const page = await mountSuspended(AssistantThreadPage, { route: `/asistente/${chat.id}` })
    await flush()
    expect(chat.stopped).toBeGreaterThan(0)
    expect(calls.some(c => c.url === `/api/asistente/hilos/${chat.id}`)).toBe(true)
    expect(page.text()).toContain('Este chat ya no está')
    page.unmount()
  })
})

describe('/asistente/<id>: chat guardado', () => {
  it('muestra los mensajes en orden y restaura la valoración; cambiarla, quitarla y un fallo que la devuelve', async () => {
    mockApi('GET', `/api/asistente/hilos/${T1}`, storedThread())
    mockApi('PUT', '/api/asistente/mensajes/m2/valoracion', () => null)
    mockApi('DELETE', '/api/asistente/mensajes/m2/valoracion', () => null)
    const page = await mountSuspended(AssistantThreadPage, { route: `/asistente/${T1}` })
    await flush()
    expect(page.findAll('[data-role]').map(m => m.attributes('data-role'))).toEqual(['user', 'assistant'])
    expect(page.get('[data-role="assistant"]').text()).toContain('Luis')
    // El chat guardado no carga el AI SDK.
    expect(sdk.instances).toHaveLength(0)
    const up = () => page.get('button[aria-label="Útil"]')
    const down = () => page.get('button[aria-label="No útil"]')
    expect(up().attributes('aria-pressed')).toBe('true')

    await down().trigger('click')
    await flush()
    expect(down().attributes('aria-pressed')).toBe('true')
    expect(up().attributes('aria-pressed')).toBe('false')
    expect(calls.filter(c => c.url === '/api/asistente/mensajes/m2/valoracion').at(-1)).toMatchObject({ method: 'PUT', body: { rating: 'down' } })

    await down().trigger('click')
    await flush()
    expect(down().attributes('aria-pressed')).toBe('false')
    expect(calls.filter(c => c.url === '/api/asistente/mensajes/m2/valoracion').at(-1)).toMatchObject({ method: 'DELETE' })

    mockApi('PUT', '/api/asistente/mensajes/m2/valoracion', failWith(500))
    await up().trigger('click')
    await flush()
    expect(up().attributes('aria-pressed')).toBe('false')
    expect(useToast().toasts.value.at(-1)).toMatchObject({ message: messages.assistant.ratingError, type: 'error' })
    page.unmount()
  })

  it('anuncia la respuesta terminada en una región polite y el registro no anuncia cada trozo', async () => {
    mockApi('GET', `/api/asistente/hilos/${T1}`, storedThread())
    const page = await mountSuspended(AssistantThreadPage, { route: `/asistente/${T1}` })
    await flush()
    expect(page.get('[role="log"]').attributes('aria-live')).toBe('off')
    await page.get('textarea').setValue('Gracias')
    await page.get('textarea').trigger('keydown', { key: 'Enter' })
    await flush()
    expect(page.get('[aria-live="polite"]').text()).toBe('El asistente respondió.')
    // Ya guardada y terminada: se puede valorar.
    expect(page.findAll('[data-role="assistant"]').at(-1)!.find('button[aria-label="Útil"]').exists()).toBe(true)
    page.unmount()
  })

  it('con una respuesta en curso en otra parte espera, no deja enviar y vuelve a pedir hasta que termina', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const waiting = storedThread({ replying: true, messages: storedThread().messages.slice(0, 1) })
    mockApi('GET', `/api/asistente/hilos/${T1}`, waiting)
    const page = await mountSuspended(AssistantThreadPage, { route: `/asistente/${T1}` })
    await flush()
    expect(page.find('[data-role="typing"]').exists()).toBe(true)
    await page.get('textarea').setValue('¿Ya?')
    expect(button(page, 'Enviar')!.attributes('disabled')).toBeDefined()
    expect(page.text()).not.toContain('se quedó sin respuesta')

    mockApi('GET', `/api/asistente/hilos/${T1}`, storedThread())
    vi.advanceTimersByTime(3000)
    await flush()
    expect(page.find('[data-role="typing"]').exists()).toBe(false)
    expect(page.get('[data-role="assistant"]').text()).toContain('Luis')
    expect(button(page, 'Enviar')!.attributes('disabled')).toBeUndefined()
    page.unmount()
  })

  it('en un chat guardado, si el cliente del chat no arranca el texto vuelve a la caja y se avisa; «Reintentar» también avisa', async () => {
    mockApi('GET', `/api/asistente/hilos/${T1}`, storedThread({ messages: storedThread().messages.slice(0, 1) }))
    const page = await mountSuspended(AssistantThreadPage, { route: `/asistente/${T1}` })
    await flush()
    sdk.failNext = true
    await page.get('textarea').setValue('No sale')
    await page.get('textarea').trigger('keydown', { key: 'Enter' })
    await flush()
    expect(textarea(page).value).toBe('No sale')
    expect(useToast().toasts.value.at(-1)).toMatchObject({ message: messages.assistant.sendFailed, type: 'error' })

    useToast().toasts.value = []
    sdk.failNext = true
    await button(page, 'Reintentar')!.trigger('click')
    await flush()
    expect(useToast().toasts.value.at(-1)).toMatchObject({ message: messages.assistant.sendFailed, type: 'error' })
    expect(sdk.instances).toHaveLength(0)
    page.unmount()
  })

  it('valorar dos veces seguidas manda una sola petición; una respuesta que llega tras cambiar de sesión no avisa ni revierte', async () => {
    let open!: () => void
    const gate = new Promise<void>((resolve) => { open = resolve })
    mockApi('PUT', '/api/asistente/mensajes/m9/valoracion', event => gate.then(() => failWith(500, {})(event)))
    const ratings = useAssistantRatings()
    const first = ratings.rate('m9', 'up')
    await ratings.rate('m9', 'down')
    await vi.waitFor(() => expect(calls.filter(c => c.method === 'PUT')).toHaveLength(1))
    expect(ratings.ratingOf('m9')).toBe('up')

    useMe().clearMe()
    open()
    await first
    expect(calls.filter(c => c.method === 'PUT')).toHaveLength(1)
    expect(useToast().toasts.value).toEqual([])
    expect(useAssistantRatings().ratingOf('m9')).toBeNull()
  })

  // Regresión: una petición fallida mientras se esperaba cambiaba toda la conversación por el aviso de error y dejaba de preguntar.
  it('si una de las consultas de espera falla, la conversación sigue a la vista y se vuelve a preguntar', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    mockApi('GET', `/api/asistente/hilos/${T1}`, storedThread({ replying: true, messages: storedThread().messages.slice(0, 1) }))
    const page = await mountSuspended(AssistantThreadPage, { route: `/asistente/${T1}` })
    await flush()
    expect(page.find('[data-role="typing"]').exists()).toBe(true)

    mockApi('GET', `/api/asistente/hilos/${T1}`, failWith(500, {}))
    vi.advanceTimersByTime(3000)
    await flush(20)
    expect(page.findAll('[data-role="user"]')).toHaveLength(1)
    expect(page.text()).not.toContain('No pudimos cargar este chat')
    expect(page.find('[data-role="typing"]').exists()).toBe(true)

    mockApi('GET', `/api/asistente/hilos/${T1}`, storedThread())
    vi.advanceTimersByTime(3000)
    await flush(20)
    expect(page.find('[data-role="typing"]').exists()).toBe(false)
    expect(page.get('[data-role="assistant"]').text()).toContain('Luis')
    page.unmount()
  })

  // Regresión: en un chat guardado, un segundo Intro mientras cargaba el cliente del chat empezaba dos peticiones.
  it('dos envíos seguidos en un chat guardado mandan uno solo; el segundo texto vuelve a la caja', async () => {
    mockApi('GET', `/api/asistente/hilos/${T1}`, storedThread())
    const page = await mountSuspended(AssistantThreadPage, { route: `/asistente/${T1}` })
    await flush()
    const box = page.findComponent(AssistantComposer)
    box.vm.$emit('submit', { text: 'Primera', webSearch: false })
    box.vm.$emit('submit', { text: 'Segunda', webSearch: false })
    await vi.waitFor(() => expect(sdk.instances).toHaveLength(1))
    await flush()
    expect(sdk.instances[0]!.triggers).toEqual(['submit-message'])
    expect(textarea(page).value).toBe('Segunda')
    // Terminada la respuesta se puede enviar otra vez.
    await page.get('textarea').trigger('keydown', { key: 'Enter' })
    await flush()
    expect(sdk.instances[0]!.triggers).toEqual(['submit-message', 'submit-message'])
    page.unmount()
  })

  it.each([true, false])('al recargar, «Reintentar» conserva el permiso %s del mensaje sin respuesta', async (webSearch) => {
    const message = { ...storedThread().messages[0]!, webSearch }
    mockApi('GET', `/api/asistente/hilos/${T1}`, storedThread({ messages: [message] }))
    const page = await mountSuspended(AssistantThreadPage, { route: `/asistente/${T1}` })
    await flush()
    expect(page.text()).toContain('Tu último mensaje se quedó sin respuesta')
    await button(page, 'Reintentar')!.trigger('click')
    await flush()
    const chat = sdk.instances[0]!
    expect(chat.triggers).toEqual(['regenerate-message'])
    expect(chat.bodies[0]).toEqual({ threadId: T1, messageId: 'm1', text: '¿Quién va el domingo?', webSearch })
    expect(page.findAll('[data-role="user"]')).toHaveLength(1)
    expect(page.get('[data-role="assistant"]').text()).toContain('Respuesta lista')
    page.unmount()
  })
})

describe('AssistantThread y AssistantMessage', () => {
  const tool = (name: string, state: string, output?: unknown) => ({ type: `tool-${name}`, toolCallId: `c-${name}-${state}`, state, input: {}, output })

  it('pinta la búsqueda en curso y solo enlaces HTTPS sin credenciales al terminar; nunca pagina ni errores crudos', async () => {
    const message = { id: 'a', role: 'assistant' as const, parts: [tool('buscarEnWeb', 'input-available')] }
    const row = await mountSuspended(AssistantMessage, { props: { message, streaming: true } })
    expect(row.text()).toContain('Buscando en la web')
    const output = {
      pagina: '/calendario',
      sources: [
        { title: '<b>Texto</b>', url: 'https://example.org/dato' },
        ...['javascript:alert(1)', '//otra.test', 'http://otra.test', 'https://usuario@otra.test', 'https://['].map(url => ({ title: 'Peligro', url })),
      ],
    }
    await row.setProps({ streaming: false, message: { ...message, parts: [tool('buscarEnWeb', 'output-available', output)] } })
    expect(row.findAll('a')).toHaveLength(1)
    expect(row.get('a').text()).toBe('<b>Texto</b>')
    expect(row.get('a').attributes()).toMatchObject({ href: 'https://example.org/dato', target: '_blank', rel: 'noopener noreferrer' })
    await row.setProps({ message: { ...message, parts: [{ ...tool('buscarEnWeb', 'output-error', output), errorText: 'privado' }] } })
    expect(row.find('a').exists()).toBe(false)
    expect(row.text()).toContain(messages.assistant.webSearch.failed)
    expect(row.text()).not.toContain('privado')
    row.unmount()
  })

  it('una consulta es una fila con su resumen y el enlace a la página; dos o más van agrupadas', async () => {
    const one = await mountSuspended(AssistantThread, {
      props: {
        items: [
          { id: 'u', role: 'user', parts: [{ type: 'text', text: '¿Quién va?' }] },
          { id: 'a', role: 'assistant', parts: [tool('consultarCalendario', 'output-available', { dias: [{}, {}], pagina: '/calendario?fecha=2026-12-20' }), { type: 'text', text: 'Van dos.' }] },
        ],
      },
    })
    const row = one.get('[data-lookup="consultarCalendario"]')
    expect(row.text()).toContain('Calendario consultado · 2 días de trabajo')
    expect(row.get('a').attributes('href')).toBe('/calendario?fecha=2026-12-20')
    expect(row.get('a').text()).toContain('Ver en Cloudy')
    expect(one.text()).not.toContain('consultas a Cloudy')
    one.unmount()

    const two = await mountSuspended(AssistantThread, {
      props: {
        status: 'streaming',
        items: [
          { id: 'u', role: 'user', parts: [{ type: 'text', text: 'Todo' }] },
          {
            id: 'a',
            role: 'assistant',
            parts: [
              tool('buscarCanciones', 'output-error'),
              tool('buscarSonidos', 'input-available'),
              tool('externa', 'output-available', { pagina: 'https://malo.example' }),
            ],
          },
        ],
      },
    })
    await flush()
    expect(two.text()).toContain('3 consultas a Cloudy')
    expect(two.get('[data-lookup="buscarCanciones"]').text()).toContain('No se pudieron buscar canciones')
    expect(two.get('[data-lookup="buscarSonidos"]').text()).toContain('Buscando sonidos')
    // Un enlace externo que venga del modelo nunca se pinta.
    expect(two.get('[data-lookup="externa"]').find('a').exists()).toBe(false)
    two.unmount()
  })

  // Regresión: una consulta cortada por «Detener» o por un fallo se quedaba «consultando» para siempre.
  it('una consulta sin terminar solo se pinta mientras la respuesta llega', async () => {
    const message = {
      id: 'a',
      role: 'assistant' as const,
      parts: [tool('buscarCanciones', 'input-available'), tool('buscarVideos', 'output-available', { videos: [{}] }), { type: 'text', text: 'Listo.' }],
    }
    const live = await mountSuspended(AssistantMessage, { props: { message, streaming: true } })
    await vi.waitFor(() => expect(live.findAll('[data-lookup]')).toHaveLength(2))
    live.unmount()
    const done = await mountSuspended(AssistantMessage, { props: { message, streaming: false } })
    await flush()
    expect(done.findAll('[data-lookup]').map(row => row.attributes('data-lookup'))).toEqual(['buscarVideos'])
    expect(done.html()).not.toContain('animate-spin')
    done.unmount()
  })

  it('razonamiento solo si lo hay; escribiendo antes del primer texto; una respuesta vacía que falló no se pinta', async () => {
    const wrapper = await mountSuspended(AssistantThread, {
      props: {
        status: 'submitted',
        items: [
          { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Uno' }] },
          { id: 'a1', role: 'assistant', parts: [{ type: 'step-start' }] },
          { id: 'u2', role: 'user', parts: [{ type: 'text', text: 'Dos' }] },
        ],
      },
    })
    await flush()
    expect(wrapper.findAll('[data-role="assistant"]')).toHaveLength(0)
    expect(wrapper.find('[data-role="typing"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('El asistente está escribiendo')
    expect(wrapper.text()).not.toContain('Razonamiento')

    await wrapper.setProps({
      status: 'streaming',
      items: [
        { id: 'u2', role: 'user', parts: [{ type: 'text', text: 'Dos' }] },
        { id: 'a2', role: 'assistant', parts: [{ type: 'reasoning', text: 'Reviso el calendario.' }] },
      ],
    })
    // Fuera de `Suspense`, el componente diferido tarda unos ticks en cargar.
    await vi.waitFor(() => expect(wrapper.text()).toContain('Razonamiento'))
    expect(wrapper.find('[data-role="typing"]').exists()).toBe(false)
    expect(wrapper.get('[data-streaming]').find('button[aria-label="Copiar respuesta"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('el texto de una respuesta se pinta como Markdown sin scripts; el de la persona, como texto', async () => {
    const wrapper = await mountSuspended(AssistantThread, {
      props: {
        items: [
          { id: 'u', role: 'user', parts: [{ type: 'text', text: '<b>negrita</b>' }] },
          { id: 'a', role: 'assistant', parts: [{ type: 'text', text: 'Mira [Cloudy](https://example.com) <script>window.__pwned = 1</script>' }] },
        ],
      },
    })
    await flush(10)
    expect(wrapper.get('[data-role="user"]').find('b').exists()).toBe(false)
    expect(wrapper.get('[data-role="user"]').text()).toContain('<b>negrita</b>')
    const reply = wrapper.get('[data-role="assistant"]')
    expect(reply.find('script').exists()).toBe(false)
    expect((window as { __pwned?: number }).__pwned).toBeUndefined()
    expect(reply.find('button[aria-label="Copiar respuesta"]').exists()).toBe(true)
    // «Ir al final» existe y, al final del hilo, está oculto e inerte.
    const scroll = wrapper.get('button[aria-label="Ir al final"]')
    expect(scroll.attributes('inert')).toBeDefined()
    wrapper.unmount()
  })

  it('«Ir al final» con el foco lo pasa al registro (el botón se vuelve inerte al llegar)', async () => {
    const wrapper = await mountSuspended(AssistantThread, {
      props: { items: [{ id: 'u', role: 'user', parts: [{ type: 'text', text: 'Hola' }] }] },
      attachTo: document.body,
    })
    // La persona sube: happy-dom no tiene geometría, se le da al registro.
    const log = wrapper.get('[role="log"]').element as HTMLElement
    Object.defineProperty(log, 'scrollHeight', { configurable: true, value: 1000 })
    Object.defineProperty(log, 'clientHeight', { configurable: true, value: 300 })
    log.scrollTop = 700
    log.dispatchEvent(new Event('scroll'))
    log.scrollTop = 100
    log.dispatchEvent(new Event('scroll'))
    await flush()
    const scroll = wrapper.get('button[aria-label="Ir al final"]').element as HTMLButtonElement
    expect(scroll.inert).toBe(false)
    scroll.focus()
    scroll.click()
    expect(document.activeElement).toBe(log)
    wrapper.unmount()
  })
})
