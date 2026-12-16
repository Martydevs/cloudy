// Conversación del asistente en el navegador (change `assistant-chat-foundation`, D6). Un `Chat` de `@ai-sdk/vue` por chat,
// en un mapa del módulo: así la respuesta que empezó en `/asistente` sigue transmitiéndose en `/asistente/<id>` (la página
// nueva toma el mismo `Chat`). `@ai-sdk/vue` se carga con `import()` en el primer envío: ver un chat guardado no lo
// necesita (lo pintan componentes simples con las partes guardadas). Cada envío manda solo el mensaje nuevo
// (`assistantRequestBody`); los ids los genera el navegador (UUID), así «Reintentar» no duplica nada.
// El aviso de error y el texto que vuelve a la caja también son del chat (mapa reactivo del módulo, solo se escribe en el
// navegador): el primer envío falla a veces cuando la persona ya está en `/asistente/<id>`.
// Los chats son privados: el mapa pertenece a una sesión (`sessionEpoch`); al cambiar de sesión se detiene y se vacía.
import type { UIMessage } from 'ai'
import type { AssistantStoredMessage } from '#shared/types/api'
import { assistantTitle } from '#shared/validation/assistant'
import type { AssistantChatError } from '~/utils/assistant-chat'
import { assistantChatError, assistantRequestBody, RESTORE_TEXT_CODES } from '~/utils/assistant-chat'

type ChatInstance = InstanceType<typeof import('@ai-sdk/vue')['Chat']>
type Sdk = { Chat: typeof import('@ai-sdk/vue')['Chat'], DefaultChatTransport: typeof import('ai')['DefaultChatTransport'] }

interface ThreadUi {
  error: AssistantChatError | null
  /** Texto que vuelve a la caja cuando el envío no llegó al modelo (límite, chat lleno, respuesta en curso, muy largo). */
  restored: string | null
  stoppedAt: number
}

const chats = new Map<string, ChatInstance>()
const ui = reactive(new Map<string, ThreadUi>())
let chatsEpoch: number | null = null
let sdk: Promise<Sdk> | null = null

/** Tras «Detener» el servidor guarda lo recibido y libera el turno: un envío inmediato puede llegar antes y recibir 409. */
export const STOP_SETTLE_MS = 5000
export const RESEND_DELAY_MS = 1200

function loadSdk() {
  sdk ??= Promise.all([import('@ai-sdk/vue'), import('ai')])
    .then(([vue, ai]): Sdk => ({ Chat: vue.Chat, DefaultChatTransport: ai.DefaultChatTransport }))
    .catch((error: unknown) => {
      sdk = null
      throw error
    })
  return sdk
}

function uiOf(id: string): ThreadUi {
  let entry = ui.get(id)
  if (!entry) {
    ui.set(id, { error: null, restored: null, stoppedAt: 0 })
    entry = ui.get(id)!
  }
  return entry
}

/** Lo guardado, como mensajes del AI SDK (misma forma). */
export function toUiMessages(stored: readonly AssistantStoredMessage[]): UIMessage[] {
  return stored.map(message => ({ id: message.id, role: message.role, parts: message.parts as UIMessage['parts'] }))
}

/** Detiene y olvida todos los chats (otra sesión, o pruebas). */
export function resetAssistantChats() {
  for (const chat of chats.values()) void chat.stop()
  chats.clear()
  ui.clear()
}

export function useAssistantChat(threadId: MaybeRefOrGetter<string | null>) {
  const { sessionEpoch } = useMe()
  const threads = useAssistantThreads()

  function syncEpoch() {
    if (chatsEpoch === sessionEpoch.value) return
    if (chatsEpoch !== null) resetAssistantChats()
    chatsEpoch = sessionEpoch.value
  }

  function lookup(id: string | null): ChatInstance | null {
    syncEpoch()
    return id ? chats.get(id) ?? null : null
  }

  const chat = shallowRef<ChatInstance | null>(lookup(toValue(threadId)))
  watch(() => toValue(threadId), (id) => { chat.value = lookup(id) })

  const current = computed(() => {
    const id = toValue(threadId)
    return id ? ui.get(id) ?? null : null
  })
  const error = computed(() => current.value?.error ?? null)
  const restored = computed(() => current.value?.restored ?? null)
  const announcement = ref('')

  const status = computed(() => chat.value?.status ?? 'ready')
  const busy = computed(() => status.value === 'submitted' || status.value === 'streaming')
  const chatMessages = computed<UIMessage[] | null>(() => chat.value?.messages ?? null)

  // Una respuesta terminada se anuncia (región «polite»), sin mover el foco.
  watch(status, (next, previous) => {
    if (next === 'ready' && (previous === 'streaming' || previous === 'submitted')) {
      announcement.value = ''
      void nextTick(() => { announcement.value = messages.assistant.replyAnnounced })
    }
  })

  async function ensureChat(id: string, initial: UIMessage[]): Promise<ChatInstance> {
    const existing = lookup(id)
    if (existing) return existing
    const { Chat, DefaultChatTransport } = await loadSdk()
    // Otra llamada pudo crearlo mientras se cargaba el SDK.
    const raced = lookup(id)
    if (raced) return raced
    const instance = new Chat({
      id,
      messages: initial,
      generateId: () => crypto.randomUUID(),
      transport: new DefaultChatTransport({
        api: '/api/asistente/chat',
        prepareSendMessagesRequest: ({ id: chatId, messages: history }) => ({ body: assistantRequestBody(chatId, history) }),
      }),
      onFinish: ({ isError }) => {
        if (!isError) threads.touch({ id, title: '' })
      },
    })
    chats.set(id, instance)
    if (toValue(threadId) === id) chat.value = instance
    return instance
  }

  /** Tras un error que no llegó al modelo: el mensaje sale del hilo y su texto vuelve a la caja. */
  function restore(id: string, instance: ChatInstance, text: string) {
    const lastUser = [...instance.messages].reverse().find(message => message.role === 'user')
    if (lastUser) instance.messages = instance.messages.filter(message => message.id !== lastUser.id)
    // Un chat nuevo cuyo primer mensaje no llegó no existe en el servidor: sale de «Recientes».
    if (instance.messages.length === 0) threads.forget(id)
    uiOf(id).restored = text
  }

  async function run(id: string, instance: ChatInstance, action: () => Promise<void>, text: string | null) {
    const state = uiOf(id)
    state.error = null
    instance.clearError()
    await action()
    if (instance.status !== 'error' || !instance.error) return
    let failure = assistantChatError(instance.error)
    // Justo después de «Detener», el turno puede seguir tomado un instante: se reintenta una vez.
    if (failure.code === 'reply_in_progress' && Date.now() - state.stoppedAt < STOP_SETTLE_MS) {
      await new Promise(resolve => setTimeout(resolve, RESEND_DELAY_MS))
      instance.clearError()
      await instance.regenerate()
      if (instance.status !== 'error' || !instance.error) return
      failure = assistantChatError(instance.error)
    }
    if (text !== null && RESTORE_TEXT_CODES.includes(failure.code)) restore(id, instance, text)
    state.error = failure
  }

  /**
   * Envía `text` al chat `id` (que puede ser nuevo). `stored` son los mensajes ya guardados de ese chat (para un chat que se
   * abrió sin `Chat` todavía). Resuelve en cuanto el envío empezó (el `Chat` ya está en el mapa) con `finished`, que
   * resuelve cuando la respuesta terminó, se detuvo o falló; `null` si ya había una respuesta en curso.
   */
  async function send(id: string, text: string, stored: readonly AssistantStoredMessage[] = []): Promise<{ finished: Promise<void> } | null> {
    const state = uiOf(id)
    state.restored = null
    const instance = await ensureChat(id, toUiMessages(stored))
    if (instance.status === 'submitted' || instance.status === 'streaming') return null
    threads.touch({ id, title: instance.messages.length === 0 ? assistantTitle(text) : '' })
    return { finished: run(id, instance, () => instance.sendMessage({ text }), text) }
  }

  /** «Reintentar»: la misma petición, sin duplicar el mensaje. `stored` sirve para un chat abierto sin `Chat`. */
  async function retry(stored: readonly AssistantStoredMessage[] = []) {
    const id = toValue(threadId)
    if (!id) return
    const instance = chat.value ?? await ensureChat(id, toUiMessages(stored))
    if (instance.status === 'submitted' || instance.status === 'streaming') return
    await run(id, instance, () => instance.regenerate(), null)
  }

  function stop() {
    const id = toValue(threadId)
    if (id) uiOf(id).stoppedAt = Date.now()
    void chat.value?.stop()
  }

  function dismissError() {
    const id = toValue(threadId)
    if (id && ui.has(id)) uiOf(id).error = null
  }

  /** La caja ya tomó el texto devuelto. */
  function takeRestored(): string | null {
    const id = toValue(threadId)
    if (!id || !ui.has(id)) return null
    const entry = uiOf(id)
    const text = entry.restored
    entry.restored = null
    return text
  }

  return { chat, messages: chatMessages, status, busy, error, restored, announcement, send, retry, stop, dismissError, takeRestored }
}
