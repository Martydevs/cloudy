// ¿Está disponible el asistente? (`GET /api/asistente/estado`, sin llamar al modelo). Sin clave de OpenRouter la caja se
// desactiva con el motivo y no se ofrece «Reintentar». Si la consulta falla se da por disponible: el envío dirá qué pasa.
import type { AssistantStatus } from '#shared/types/api'

export function useAssistantStatus() {
  const { data } = useApiFetch<AssistantStatus>('/api/asistente/estado', { key: 'assistant-status', dedupe: 'defer' })
  return {
    available: computed(() => data.value?.available !== false),
    webSearchAvailable: computed(() => data.value?.webSearchAvailable === true),
  }
}
