// «Recientes» del asistente: los chats de quien entra, la actividad más reciente primero, de 30 en 30. El estado vive en
// `useState` (lo ven a la vez el menú lateral, la hoja móvil y las páginas del chat): crear un chat lo pone arriba al
// instante, escribir en uno viejo lo sube y borrarlo lo quita. Se pide solo en el navegador (`server: false`): el SSR no
// espera la lista y su caja tiene alto fijo, así no mueve nada al llegar.
import type { AssistantThreadPage, AssistantThreadSummary } from '#shared/types/api'

type Status = 'idle' | 'loading' | 'ready' | 'error'

interface ThreadsState {
  items: AssistantThreadSummary[]
  nextCursor: string | null
  status: Status
  loadingMore: boolean
  moreError: boolean
}

const fresh = (): ThreadsState => ({ items: [], nextCursor: null, status: 'idle', loadingMore: false, moreError: false })

export function useAssistantThreads() {
  const state = useState<ThreadsState>('assistant-threads', fresh)
  const api = useApi()
  const toast = useToast()
  const { confirm } = useConfirm()
  const route = useRoute()

  async function load() {
    if (state.value.status === 'loading') return
    state.value = { ...state.value, status: 'loading', moreError: false }
    try {
      const page = await api<AssistantThreadPage>('/api/asistente/hilos')
      // Lo creado mientras cargaba (optimista) se conserva arriba.
      const known = new Set(page.items.map(item => item.id))
      const pending = state.value.items.filter(item => !known.has(item.id))
      state.value = { ...state.value, items: [...pending, ...page.items], nextCursor: page.nextCursor, status: 'ready' }
    }
    catch {
      state.value = { ...state.value, status: 'error' }
    }
  }

  /** La primera vez que algo la muestra (o tras un error, con «Reintentar»). */
  function ensureLoaded() {
    if (import.meta.client && state.value.status === 'idle') void load()
  }

  async function loadMore() {
    const cursor = state.value.nextCursor
    if (!cursor || state.value.loadingMore) return
    state.value = { ...state.value, loadingMore: true, moreError: false }
    try {
      const page = await api<AssistantThreadPage>('/api/asistente/hilos', { query: { cursor } })
      const known = new Set(state.value.items.map(item => item.id))
      state.value = {
        ...state.value,
        items: [...state.value.items, ...page.items.filter(item => !known.has(item.id))],
        nextCursor: page.nextCursor,
        loadingMore: false,
      }
    }
    catch {
      state.value = { ...state.value, loadingMore: false, moreError: true }
    }
  }

  /** Un chat con actividad (nuevo o con un mensaje más): arriba de la lista, con su título. */
  function touch(thread: Pick<AssistantThreadSummary, 'id' | 'title'> & { lastMessageAt?: string }) {
    const previous = state.value.items.find(item => item.id === thread.id)
    const item: AssistantThreadSummary = {
      id: thread.id,
      title: previous?.title ?? thread.title,
      lastMessageAt: thread.lastMessageAt ?? new Date().toISOString(),
    }
    state.value = { ...state.value, items: [item, ...state.value.items.filter(other => other.id !== thread.id)] }
  }

  function forget(id: string) {
    state.value = { ...state.value, items: state.value.items.filter(item => item.id !== id) }
  }

  /** Borra un chat tras confirmar. Si era el abierto, vuelve al estado limpio. `true` si se borró. */
  async function remove(thread: Pick<AssistantThreadSummary, 'id' | 'title'>): Promise<boolean> {
    const ok = await confirm({
      title: messages.assistant.deleteTitle,
      message: messages.assistant.deleteMessage(thread.title),
      confirmLabel: messages.assistant.deleteChat,
      danger: true,
    })
    if (!ok) return false
    try {
      await api(`/api/asistente/hilos/${thread.id}`, { method: 'DELETE' })
    }
    catch (error) {
      // Ya no estaba (otra pestaña lo borró): para quien mira, el resultado es el mismo.
      if ((error as { response?: { status?: number } }).response?.status !== 404) {
        toast.show(serverMessage(error, messages.assistant.deleteError), 'error')
        return false
      }
    }
    forget(thread.id)
    toast.show(messages.assistant.deleted)
    if (route.params.id === thread.id) await navigateTo('/asistente', { replace: true })
    return true
  }

  return {
    items: computed(() => state.value.items),
    status: computed(() => state.value.status),
    hasMore: computed(() => state.value.nextCursor !== null),
    loadingMore: computed(() => state.value.loadingMore),
    moreError: computed(() => state.value.moreError),
    load,
    ensureLoaded,
    loadMore,
    touch,
    forget,
    remove,
  }
}
