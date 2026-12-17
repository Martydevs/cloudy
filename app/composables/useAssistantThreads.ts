// «Recientes» del asistente: los chats de quien entra, la actividad más reciente primero, de 30 en 30. El estado vive en
// `useState` (lo ven a la vez el menú lateral, la hoja móvil y las páginas del chat): crear un chat lo pone arriba al
// instante, escribir en uno viejo lo sube y borrarlo lo quita. Se pide solo en el navegador (`server: false`): el SSR no
// espera la lista y su caja tiene alto fijo, así no mueve nada al llegar. Los chats son privados: la lista pertenece a
// una sesión (`owner`, el contador de `useMe()`); con otra sesión en la misma pestaña se vacía y se vuelve a pedir, y una
// respuesta de la sesión anterior que llegue tarde no se escribe.
import type { AssistantThreadPage, AssistantThreadSummary } from '#shared/types/api'

type Status = 'idle' | 'loading' | 'ready' | 'error'

interface ThreadsState {
  /** Sesión dueña de la lista (`sessionEpoch`). */
  owner: number | null
  items: AssistantThreadSummary[]
  nextCursor: string | null
  status: Status
  loadingMore: boolean
  moreError: boolean
}

const fresh = (owner: number | null = null): ThreadsState => ({ owner, items: [], nextCursor: null, status: 'idle', loadingMore: false, moreError: false })

export function useAssistantThreads() {
  const { sessionEpoch } = useMe()
  const stored = useState<ThreadsState>('assistant-threads', () => fresh(sessionEpoch.value))
  // Todo pasa por `state`: lo de otra sesión nunca se lee (se ve vacío) y la primera escritura lo reemplaza.
  const state = computed<ThreadsState>({
    get: () => (stored.value.owner === sessionEpoch.value ? stored.value : fresh(sessionEpoch.value)),
    set: (next) => { stored.value = next },
  })
  const api = useApi()
  const toast = useToast()
  const { confirm } = useConfirm()
  const route = useRoute()

  async function load() {
    if (state.value.status === 'loading') return
    const owner = sessionEpoch.value
    state.value = { ...state.value, status: 'loading', moreError: false }
    try {
      const page = await api<AssistantThreadPage>('/api/asistente/hilos')
      if (sessionEpoch.value !== owner) return
      // Lo creado mientras cargaba (optimista) se conserva arriba.
      const known = new Set(page.items.map(item => item.id))
      const pending = state.value.items.filter(item => !known.has(item.id))
      state.value = { ...state.value, items: [...pending, ...page.items], nextCursor: page.nextCursor, status: 'ready' }
    }
    catch {
      if (sessionEpoch.value === owner) state.value = { ...state.value, status: 'error' }
    }
  }

  /** La primera vez que algo la muestra (o tras un error, con «Reintentar»). */
  function ensureLoaded() {
    if (import.meta.client && state.value.status === 'idle') void load()
  }

  async function loadMore() {
    const cursor = state.value.nextCursor
    if (!cursor || state.value.loadingMore) return
    const owner = sessionEpoch.value
    state.value = { ...state.value, loadingMore: true, moreError: false }
    try {
      const page = await api<AssistantThreadPage>('/api/asistente/hilos', { query: { cursor } })
      if (sessionEpoch.value !== owner) return
      const known = new Set(state.value.items.map(item => item.id))
      state.value = {
        ...state.value,
        items: [...state.value.items, ...page.items.filter(item => !known.has(item.id))],
        nextCursor: page.nextCursor,
        loadingMore: false,
      }
    }
    catch {
      if (sessionEpoch.value === owner) state.value = { ...state.value, loadingMore: false, moreError: true }
    }
  }

  /**
   * Un chat con actividad (nuevo o con un mensaje más): arriba de la lista, con su título. Si no está en la lista y no se
   * sabe su título, no se añade: una fila sin nombre no se puede leer ni anunciar.
   */
  function touch(thread: Pick<AssistantThreadSummary, 'id' | 'title'> & { lastMessageAt?: string }) {
    const previous = state.value.items.find(item => item.id === thread.id)
    const title = previous?.title ?? thread.title
    if (!title) return
    const item: AssistantThreadSummary = {
      id: thread.id,
      title,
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
    // También su `Chat` de esta pestaña: una respuesta en curso se detiene y volver a su enlace lo pide al servidor.
    dropAssistantChat(thread.id)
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
