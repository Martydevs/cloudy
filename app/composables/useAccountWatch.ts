// La página /pendiente se entera sola de que un administrador activó (o reactivó) la cuenta: sondea
// `/api/me` cada 5 s con la pestaña visible y cada 30 s con la pestaña oculta (para que el título de la
// pestaña avise a quien cambió de app); sin conexión no sondea. No redirige: la página decide qué mostrar.
import type { Me } from '#shared/types/api'
import { POLL_INTERVAL_MS } from '#shared/constants/files'

/** Intervalo del sondeo con la pestaña oculta. */
export const ACCOUNT_WATCH_HIDDEN_MS = 30_000

export function useAccountWatch() {
  const { me, profile } = useMe()
  const api = useApi()
  const visibility = useDocumentVisibility()
  const online = useOnline()
  /** La cuenta pasó a estar activa mientras la página estaba abierta. */
  const approved = ref(false)
  /** La cuenta venía de «desactivada» (y no de «pendiente»). */
  const reactivated = ref(false)
  let inFlight = false
  let stopped = false

  // «Eliminada» es un estado terminal: no se sondea.
  const waiting = () => !approved.value && (profile.value?.status === 'pending' || profile.value?.status === 'disabled')

  async function poll() {
    if (inFlight || stopped || !waiting() || !online.value) return
    inFlight = true
    const wasDisabled = profile.value?.status === 'disabled'
    try {
      // No se usa `refreshMe()`: pone `me = null` en cualquier fallo y borraría el correo de la pantalla.
      // Un 401 (sesión caducada) lo maneja `plugins/api-errors.ts`. Sin reintento de ofetch: el siguiente sondeo ya lo es.
      const next = await api<Me>('/api/me', { retry: 0 })
      // Si mientras tanto se cerró la sesión o se salió de la página, la respuesta ya no cuenta.
      if (stopped || !me.value) return
      me.value = next
      if (isActiveProfile(next.profile)) {
        reactivated.value = wasDisabled
        approved.value = true
        pause()
      }
    }
    catch {
      // Un sondeo fallido no cambia nada; el siguiente lo reintenta.
    }
    finally {
      inFlight = false
    }
  }

  const interval = computed(() => (visibility.value === 'visible' ? POLL_INTERVAL_MS : ACCOUNT_WATCH_HIDDEN_MS))
  const { pause, resume } = useIntervalFn(poll, interval, { immediate: false })

  // El estado inicial viene recién leído (SSR o inicio de sesión): el primer sondeo espera un intervalo.
  onMounted(() => {
    if (waiting()) resume()
  })
  onScopeDispose(() => {
    stopped = true
  })

  // Sondeo inmediato al volver a la pestaña o recuperar la conexión.
  watch([visibility, online], ([visible, isOnline]) => {
    if (visible === 'visible' && isOnline) poll()
  })

  return { approved, reactivated, poll }
}
