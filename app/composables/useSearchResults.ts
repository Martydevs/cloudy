// Resultados del panel de búsqueda (change `search-redesign`, design D4/D8): una búsqueda por cada texto/etiquetas/área,
// agrupada por fuente, con «Mostrar más resultados». Cada búsqueda nueva cancela la anterior (AbortController) y lo que
// llega tarde se descarta. Las listas completas se piden una vez por apertura del panel (`reset`).
import type { Ref } from 'vue'
import type { SearchAreaId, SearchCategoryId } from '~/utils/search-areas'
import type { SearchContext, SearchHit, SearchSource } from '~/utils/search-sources'

export type SearchStatus = 'idle' | 'loading' | 'error' | 'done'

export interface SearchGroup {
  source: SearchSource
  categories: SearchCategoryId[]
  hits: SearchHit[]
  cursor: string | null
}

/** Pausa tras teclear antes de buscar (la misma que el buscador de Peticiones). */
export const SEARCH_DEBOUNCE_MS = 300

export interface SearchResultsInput {
  area: Ref<SearchAreaId | null>
  text: Ref<string>
  categories: Ref<SearchCategoryId[]>
  context: Ref<SearchContext>
}

export function useSearchResults({ area, text, categories, context }: SearchResultsInput) {
  const api = useApi()
  const status = ref<SearchStatus>('idle')
  const groups = shallowRef<SearchGroup[]>([])
  const loadingMore = ref(false)
  const moreFailed = ref(false)
  /** El texto de los resultados que se ven (el del campo puede ir por delante durante la pausa). */
  const searched = ref('')
  let cache = new Map<string, Promise<unknown>>()
  let controller: AbortController | null = null
  let generation = 0
  // `useApi()` tipa sus respuestas con las rutas de Nitro (y el tipo explota con una URL variable); las fuentes ya
  // declaran la forma que esperan, así que aquí se llama como un `fetch` sin tipos de ruta.
  const untyped = api as unknown as (url: string, options: { query?: Record<string, unknown>, signal?: AbortSignal }) => Promise<unknown>
  const fetch = <T>(url: string, options: { query?: Record<string, unknown>, signal?: AbortSignal }) => untyped(url, options) as Promise<T>

  const hits = computed(() => groups.value.flatMap(group => group.hits))
  const hasMore = computed(() => groups.value.some(group => group.cursor !== null))

  function abort() {
    controller?.abort()
    controller = null
  }

  async function run() {
    const id = area.value
    const q = text.value.trim()
    abort()
    const mine = ++generation
    moreFailed.value = false
    if (!id || !q) {
      status.value = 'idle'
      groups.value = []
      searched.value = ''
      return
    }
    controller = new AbortController()
    const { signal } = controller
    status.value = 'loading'
    const ctx = context.value
    try {
      const pages = await Promise.all(activeSources(id, categories.value).map(async ({ source, categories: picked }) => {
        const page = await source.load({ q, categories: picked, cursor: null, context: ctx, fetch, signal, cache })
        return { source, categories: picked, hits: page.hits, cursor: page.cursor }
      }))
      if (mine !== generation) return
      groups.value = pages
      searched.value = q
      status.value = 'done'
    }
    catch {
      if (mine !== generation || signal.aborted) return
      status.value = 'error'
    }
  }

  const runLater = useDebounceFn(run, SEARCH_DEBOUNCE_MS)

  // Teclear espera la pausa; vaciar el campo, cambiar de área, de etiquetas o de filtros de la página busca al instante.
  watch(text, (value) => {
    if (!value.trim()) void run()
    else {
      // Lo que estaba en camino ya no sirve: se cancela ahora, no al terminar la pausa.
      abort()
      generation++
      if (status.value !== 'idle') status.value = 'loading'
      void runLater()
    }
  })
  // `immediate`: el panel puede montarse con texto ya escrito (el campo lo trae de la página o se tecleó antes de que
  // llegara su código) y debe buscar enseguida.
  watch([area, categories, context], () => void run(), { deep: true, immediate: true })

  async function loadMore() {
    if (loadingMore.value || !hasMore.value || status.value !== 'done') return
    const id = area.value
    const mine = generation
    loadingMore.value = true
    moreFailed.value = false
    const signal = controller?.signal
    try {
      const next = await Promise.all(groups.value.map(async (group) => {
        if (group.cursor === null || !id) return group
        const page = await group.source.load({ q: searched.value, categories: group.categories, cursor: group.cursor, context: context.value, fetch, signal, cache })
        return { ...group, hits: [...group.hits, ...page.hits], cursor: page.cursor }
      }))
      if (mine === generation) groups.value = next
    }
    catch {
      if (mine === generation) moreFailed.value = true
    }
    finally {
      loadingMore.value = false
    }
  }

  /** Nueva apertura del panel: las listas completas se vuelven a pedir. */
  function reset() {
    cache = new Map()
  }

  onScopeDispose(abort)

  return { status, groups, hits, hasMore, loadingMore, moreFailed, searched, run, retry: run, loadMore, reset }
}
