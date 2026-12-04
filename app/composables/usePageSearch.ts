// Filtro de texto de la página y filtros que el panel de búsqueda debe respetar (change `search-redesign`, design D5).
// El texto vive en la URL (`?buscar=`): el panel lo escribe en «Esta página», la página filtra su lista con él y al recargar
// sigue ahí. `usePageSearchContext` publica los demás filtros de la página (carpeta, fechas, pestaña…) para el panel.
import type { LocationQueryRaw } from 'vue-router'
import type { SearchAreaId } from '~/utils/search-areas'
import type { SearchContext } from '~/utils/search-sources'

export const PAGE_SEARCH_PARAM = 'buscar'

// `route.query` cambia recién al terminar la navegación: dos escrituras seguidas (el texto y luego las etiquetas) se
// acumulan aquí para que la segunda no reponga el valor anterior. Solo se escribe en el navegador.
let pending: { path: string, query: LocationQueryRaw } | null = null

/** La query que tendrá la página cuando terminen las escrituras en camino (o la actual). */
function upcomingQuery(route: { path: string, query: LocationQueryRaw }): LocationQueryRaw {
  return pending && pending.path === route.path ? pending.query : route.query
}

/** Cambia parámetros de la URL actual sin entrada nueva en el historial; `undefined` o vacío quita el parámetro. */
export function useQueryReplace() {
  const route = useRoute()
  const router = useRouter()
  return (changes: Record<string, string | undefined>) => {
    const base = upcomingQuery(route)
    const next: LocationQueryRaw = { ...base }
    for (const [key, value] of Object.entries(changes)) {
      if (value === undefined || value === '') delete next[key]
      else next[key] = value
    }
    const entry = { path: route.path, query: next }
    pending = entry
    return router.replace({ path: route.path, query: next, hash: route.hash }).finally(() => {
      if (pending === entry) pending = null
    })
  }
}

export function usePageSearch() {
  const route = useRoute()
  const replace = useQueryReplace()
  const text = computed(() => {
    const value = route.query[PAGE_SEARCH_PARAM]
    return typeof value === 'string' ? value.trim() : ''
  })

  /** Escribe el texto (y otros cambios de la URL a la vez, p. ej. quitar `q` en Archivos). */
  function set(value: string, extra: Record<string, string | undefined> = {}) {
    const next = value.trim()
    // Se compara con lo que la URL va a tener, no con la actual: limpiar mientras otra escritura va en camino debe escribir.
    const upcoming = upcomingQuery(route)[PAGE_SEARCH_PARAM]
    if (next === (typeof upcoming === 'string' ? upcoming.trim() : '') && Object.keys(extra).length === 0) return Promise.resolve()
    return replace({ [PAGE_SEARCH_PARAM]: next || undefined, ...extra })
  }

  return { text, set, clear: () => set('') }
}

interface ContextEntry { area: SearchAreaId, read: () => SearchContext }

// Solo en el navegador (se asigna al montar): nunca es estado del SSR ni se comparte entre peticiones.
const current = shallowRef<ContextEntry | null>(null)

/** La página publica los filtros que el panel aplica a sus resultados. `read` es reactivo (se lee dentro de un computed). */
export function usePageSearchContext(area: SearchAreaId, read: () => SearchContext) {
  if (import.meta.server) return
  const entry: ContextEntry = { area, read }
  onMounted(() => {
    current.value = entry
  })
  onScopeDispose(() => {
    if (current.value === entry) current.value = null
  })
}

/** Los filtros publicados por la página del área (vacío si la página no publicó o es de otra área). */
export function readPageSearchContext(area: SearchAreaId): SearchContext {
  const entry = current.value
  return entry && entry.area === area ? entry.read() : {}
}
