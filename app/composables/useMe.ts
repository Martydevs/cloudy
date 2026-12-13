import type { Me } from '#shared/types/api'

/** Sesión y perfil del usuario actual, compartidos entre SSR y cliente. */
export function useMe() {
  const me = useState<Me | null>('me', () => null)
  const loaded = useState('me-loaded', () => false)
  // Sube cada vez que cambia el dueño de la sesión (salir, entrar, otra cuenta). Quien manda una petición lo lee antes
  // y, si al volver la respuesta ya es otro, sabe que esa respuesta es de una sesión anterior (`plugins/api-errors.ts`).
  // Va en `useState` y no en una variable de módulo: en SSR las peticiones no lo comparten.
  const epoch = useState<number>('me-epoch', () => 0)
  // Se captura aquí: en SSR reenvía las cookies de la petición original.
  const fetcher = useRequestFetch()

  async function refreshMe(): Promise<Me | null> {
    const before = me.value?.user.id ?? null
    let next: Me | null
    try {
      next = await fetcher<Me>('/api/me')
    }
    catch {
      next = null
    }
    me.value = next
    // El mismo usuario (un cambio de estado o de rol) sigue siendo la misma sesión.
    if ((next?.user.id ?? null) !== before) epoch.value++
    loaded.value = true
    return me.value
  }

  function clearMe() {
    me.value = null
    epoch.value++
    loaded.value = true
  }

  const profile = computed(() => me.value?.profile ?? null)
  const isActive = computed(() => isActiveProfile(profile.value))
  const isAdmin = computed(() => isActive.value && profile.value?.role === 'admin')
  const isEditor = computed(() => isActive.value && profile.value?.role === 'editor')

  return { me, loaded, sessionEpoch: readonly(epoch), profile, isActive, isAdmin, isEditor, refreshMe, clearMe }
}
