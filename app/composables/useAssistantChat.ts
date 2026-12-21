// Conversación del asistente en el navegador (change `assistant-chat-foundation`, D6). Un `Chat` de `@ai-sdk/vue` por chat,
// en un mapa del módulo: así la respuesta que empezó en `/asistente` sigue transmitiéndose en `/asistente/<id>` (la página
// nueva toma el mismo `Chat`). El AI SDK se carga con `import()` en el primer envío (`utils/lazy/assistant-sdk`, que
// reexporta solo lo que se usa para que no viaje el paquete `ai` entero): ver un chat guardado no lo
// necesita (lo pintan componentes simples con las partes guardadas). Cada envío manda solo el mensaje nuevo
// (`assistantRequestBody`); los ids los genera el navegador (UUID), así «Reintentar» no duplica nada.
// El aviso de error y el texto que vuelve a la caja también son del chat (mapa reactivo del módulo, solo se escribe en el
// navegador): el primer envío falla a veces cuando la persona ya está en `/asistente/<id>`.
// Los chats son privados: el mapa pertenece a una sesión (`sessionEpoch`); al cambiar de sesión se detiene y se vacía, y
// también al salir o perder la sesión (`resetAssistantChats`, junto a `stopAllMedia`). Un chat borrado sale del mapa
// (`dropAssistantChat`). Lo que termine después de salir del mapa no toca «Recientes».
import type { UIMessage } from 'ai'
import type { AssistantStoredMessage, AssistantThreadDetail } from '#shared/types/api'
import { assistantTitle } from '#shared/validation/assistant'
import type { AssistantChatError, AssistantDraft } from '~/utils/assistant-chat'
import { assistantChatError, assistantRequestBody, messageText, RESTORE_TEXT_CODES } from '~/utils/assistant-chat'

type ChatInstance = InstanceType<typeof import('@ai-sdk/vue')['Chat']>
type Sdk = { Chat: typeof import('@ai-sdk/vue')['Chat'], DefaultChatTransport: typeof import('ai')['DefaultChatTransport'] }

interface ThreadUi {
  error: AssistantChatError | null
  /** Envío (texto y permiso de búsqueda) que vuelve a la caja cuando no llegó al modelo (límite, chat lleno, respuesta en curso, muy largo). */
  restored: AssistantDraft | null
  stoppedAt: number
  /** Hay un envío en marcha desde que se pulsó hasta que su respuesta terminó (el `Chat` tarda unos instantes en decirlo). */
  sending: boolean
}

const chats = new Map<string, ChatInstance>()
const ui = reactive(new Map<string, ThreadUi>())
let chatsEpoch: number | null = null
let sdk: Promise<Sdk> | null = null

/** Tras «Detener» el servidor guarda lo recibido y libera el turno: un envío inmediato puede llegar antes y recibir 409. */
export const STOP_SETTLE_MS = 5000
export const RESEND_DELAY_MS = 1200

function loadSdk() {
  sdk ??= import('~/utils/lazy/assistant-sdk')
    .then((loaded): Sdk => ({ Chat: loaded.Chat, DefaultChatTransport: loaded.DefaultChatTransport }))
    .catch((error: unknown) => {
      sdk = null
      throw error
    })
  return sdk
}

function uiOf(id: string): ThreadUi {
  let entry = ui.get(id)
  if (!entry) {
    ui.set(id, { error: null, restored: null, stoppedAt: 0, sending: false })
    entry = ui.get(id)!
  }
  return entry
}

/** Lo guardado, como mensajes del AI SDK (misma forma). */
export function toUiMessages(stored: readonly AssistantStoredMessage[]): UIMessage[] {
  return stored.map(message => ({
    id: message.id,
    role: message.role,
    parts: message.parts as UIMessage['parts'],
    metadata: { webSearch: message.webSearch },
  }))
}

/** Título de un chat como lo pone el servidor: su primer mensaje, acortado. Vacío si todavía no tiene mensajes. */
function titleOf(instance: ChatInstance): string {
  const first = instance.messages.find(message => message.role === 'user')
  return first ? assistantTitle(messageText(first)) : ''
}

/** Detiene y olvida todos los chats (se salió, se perdió la sesión, entró otra persona, o pruebas). */
export function resetAssistantChats() {
  // Primero se vacía el mapa: así el `onFinish` de cada chat detenido ya no lo encuentra y no escribe en «Recientes».
  const stopping = [...chats.values()]
  chats.clear()
  ui.clear()
  for (const chat of stopping) void chat.stop()
}

/** Detiene y olvida un chat (se borró): su respuesta deja de llegar y su enlace vuelve a pedirlo al servidor. */
export function dropAssistantChat(id: string) {
  const chat = chats.get(id)
  chats.delete(id)
  ui.delete(id)
  void chat?.stop()
}

export function useAssistantChat(threadId: MaybeRefOrGetter<string | null>) {
  const { sessionEpoch } = useMe()
  const threads = useAssistantThreads()
  const api = useApi()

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

  async function ensureChat(id: string, stored: readonly AssistantStoredMessage[]) {
    const existing = lookup(id)
    if (existing) return existing
    const state = uiOf(id)
    const { Chat, DefaultChatTransport } = await loadSdk()
    // Mientras se cargaba el SDK cambió la sesión o se borró el chat: este envío ya no es de nadie.
    syncEpoch()
    if (ui.get(id) !== state) return null
    // Otra llamada pudo crearlo mientras se cargaba el SDK.
    const raced = lookup(id)
    if (raced) return raced
    const instance = new Chat({
      id,
      messages: toUiMessages(stored),
      generateId: () => crypto.randomUUID(),
      transport: new DefaultChatTransport({
        api: '/api/asistente/chat',
        prepareSendMessagesRequest: ({ id: chatId, messages: history }) => ({ body: assistantRequestBody(chatId, history) }),
      }),
      onFinish: ({ isError }) => {
        // Solo si sigue siendo el chat de esta sesión: uno borrado o de la sesión anterior no vuelve a «Recientes».
        syncEpoch()
        if (!isError && chats.get(id) === instance) threads.touch({ id, title: titleOf(instance) })
      },
    })
    chats.set(id, instance)
    if (toValue(threadId) === id) chat.value = instance
    return instance
  }

  /** Tras un error que no llegó al modelo: el mensaje sale del hilo y su texto vuelve a la caja. */
  function restore(id: string, instance: ChatInstance, draft: AssistantDraft) {
    const lastUser = instance.messages.findLast(message => message.role === 'user')
    if (lastUser) instance.messages = instance.messages.filter(message => message.id !== lastUser.id)
    // Un chat nuevo cuyo primer mensaje no llegó no existe en el servidor: sale de «Recientes».
    if (instance.messages.length === 0) threads.forget(id)
    uiOf(id).restored = draft
  }

  async function run(id: string, instance: ChatInstance, action: () => Promise<void>, draft: AssistantDraft | null) {
    const state = uiOf(id)
    state.error = null
    instance.clearError()
    await action()
    if (lookup(id) !== instance || instance.status !== 'error' || !instance.error) return
    let failure = assistantChatError(instance.error)
    // Justo después de «Detener», el turno puede seguir tomado un instante: se reintenta una vez.
    if (failure.code === 'reply_in_progress' && Date.now() - state.stoppedAt < STOP_SETTLE_MS) {
      await new Promise(resolve => setTimeout(resolve, RESEND_DELAY_MS))
      if (lookup(id) !== instance) return
      instance.clearError()
      await instance.regenerate()
      if (lookup(id) !== instance || instance.status !== 'error' || !instance.error) return
      failure = assistantChatError(instance.error)
    }
    // El mensaje ya tenía respuesta guardada (la conexión se cortó antes de verla): se muestra lo guardado. Reintentar
    // de nuevo solo gastaría envíos del límite.
    if (failure.code === 'message_conflict' && await showStored(id, instance)) return
    if (draft && RESTORE_TEXT_CODES.includes(failure.code)) restore(id, instance, draft)
    state.error = failure
  }

  /** Pone en el chat lo que el servidor tiene guardado. `false` si no se pudo leer o el chat ya no es el de esta sesión. */
  async function showStored(id: string, instance: ChatInstance): Promise<boolean> {
    try {
      const detail = await api<AssistantThreadDetail>(`/api/asistente/hilos/${id}`)
      if (chats.get(id) !== instance) return false
      instance.clearError()
      instance.messages = toUiMessages(detail.messages)
      return true
    }
    catch {
      return false
    }
  }

  /**
   * Envía `draft` (texto y permiso de búsqueda web) al chat `id` (que puede ser nuevo). `stored` son los mensajes ya
   * guardados de ese chat (para un chat que se abrió sin `Chat` todavía). Resuelve en cuanto el envío empezó (el `Chat` ya
   * está en el mapa) con `finished`, que resuelve cuando la respuesta terminó, se detuvo o falló; `null` si ya había una
   * respuesta en curso o el chat dejó de ser de esta sesión.
   */
  async function send(id: string, draft: AssistantDraft, stored: readonly AssistantStoredMessage[] = []): Promise<{ finished: Promise<void> } | null> {
    const state = uiOf(id)
    // Un segundo envío mientras el primero carga el cliente del chat (o antes de que el `Chat` diga que está ocupado)
    // empezaría dos peticiones a la vez en el mismo chat.
    if (state.sending) return null
    state.sending = true
    try {
      state.restored = null
      // El permiso viaja en el propio mensaje (`metadata`): un «Reintentar» manda el del mensaje original.
      const message: UIMessage = {
        id: crypto.randomUUID(),
        role: 'user',
        parts: [{ type: 'text', text: draft.text }],
        metadata: { webSearch: draft.webSearch },
      }
      const instance = await ensureChat(id, stored)
      if (!instance || instance.status === 'submitted' || instance.status === 'streaming') {
        state.sending = false
        return null
      }
      threads.touch({ id, title: titleOf(instance) || assistantTitle(draft.text) })
      const finished = run(id, instance, () => instance.sendMessage(message), draft).finally(() => { state.sending = false })
      return { finished }
    }
    catch (error) {
      state.sending = false
      throw error
    }
  }

  /** «Reintentar»: la misma petición, sin duplicar el mensaje. `stored` sirve para un chat abierto sin `Chat`. */
  async function retry(stored: readonly AssistantStoredMessage[] = []) {
    const id = toValue(threadId)
    if (!id) return
    const instance = await ensureChat(id, stored)
    if (!instance || instance.status === 'submitted' || instance.status === 'streaming') return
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

  /** La caja ya tomó el envío devuelto. */
  function clearRestored() {
    const entry = current.value
    if (entry) entry.restored = null
  }

  return { chat, messages: chatMessages, status, busy, error, restored, announcement, send, retry, stop, dismissError, clearRestored }
}
