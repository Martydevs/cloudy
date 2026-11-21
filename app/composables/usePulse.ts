// "Tiempo real" por sondeo cada 5 s (research R7): se pausa con la pestaña oculta o sin conexión.
import type { Pulse } from '#shared/types/api'
import { POLL_INTERVAL_MS } from '#shared/constants/files'

export function usePulse() {
  const pendingCount = useState('pulse-pending', () => 0)
  const newSubmissions = useState<Pulse['newSubmissions']>('pulse-new', () => [])
  const cursor = useState<string | null>('pulse-cursor', () => null)
  const pendingUsers = useState('pulse-pending-users', () => 0)
  /** Días de trabajo de hoy que están «En proceso» (aviso «Día activo»). */
  const activeWorkDays = useState<Pulse['activeWorkDays']>('pulse-active-days', () => [])
  return { pendingCount, newSubmissions, cursor, pendingUsers, activeWorkDays }
}

// Solo en el cliente: el sondeo vive en el layout y las páginas piden un pulso extra tras una acción.
let pollNow: (() => Promise<void>) | null = null

// El cursor se solapa (`PULSE_OVERLAP_MS`): cada envío se anuncia una sola vez. A nivel de módulo (el sondeo
// solo corre en el cliente) para que un remontaje del layout no repita los avisos de los últimos segundos.
const announced = new Set<string>()
function unannounced<T extends { id: string }>(items: T[] = []): T[] {
  if (announced.size > 500) announced.clear()
  return items.filter((item) => {
    if (announced.has(item.id)) return false
    announced.add(item.id)
    return true
  })
}

/** Pulso inmediato (p. ej. tras aprobar a un usuario) para no esperar hasta 5 s. */
export function refreshPulse() {
  return pollNow?.() ?? Promise.resolve()
}

/** Arranca el sondeo; se llama una vez desde el layout del dashboard. */
export function usePulsePolling() {
  const { pendingCount, newSubmissions, cursor, pendingUsers, activeWorkDays } = usePulse()
  const api = useApi()
  const toast = useToast()
  const visibility = useDocumentVisibility()
  const online = useOnline()
  let inFlight = false

  async function poll() {
    if (inFlight || visibility.value !== 'visible' || !online.value) return
    inFlight = true
    try {
      const pulse = await api<Pulse>('/api/realtime/pulse', { query: cursor.value ? { since: cursor.value } : {} })
      pendingCount.value = pulse.pendingCount
      const freshSubmissions = unannounced(pulse.newSubmissions)
      newSubmissions.value = freshSubmissions
      pendingUsers.value = pulse.pendingUsers ?? 0
      activeWorkDays.value = pulse.activeWorkDays ?? []
      cursor.value = pulse.cursor
      // Aviso en vivo de cada envío nuevo (FR-018), con enlace a Solicitudes.
      for (const submission of freshSubmissions) {
        toast.info(messages.submissions.received(submission.senderName, submission.fileCount), { action: { label: 'Ver', to: '/solicitudes' } })
      }
    }
    catch {
      // Un pulso fallido no interrumpe la UI; el siguiente lo reintenta.
    }
    finally {
      inFlight = false
    }
  }

  const { pause, resume } = useIntervalFn(poll, POLL_INTERVAL_MS, { immediate: false })

  onMounted(() => {
    pollNow = poll
    poll()
    resume()
  })
  onScopeDispose(() => {
    if (pollNow === poll) pollNow = null
  })

  // Pulso inmediato al volver a la pestaña o recuperar la conexión.
  watch([visibility, online], ([visible, isOnline]) => {
    if (visible === 'visible' && isOnline) poll()
  })

  return { poll, pause, resume }
}
