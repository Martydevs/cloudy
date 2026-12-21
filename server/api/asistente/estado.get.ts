// ¿Hay asistente? Sin clave de OpenRouter la caja se desactiva con el motivo. No llama a nadie.
import type { AssistantStatus } from '#shared/types/api'

export default defineEventHandler((event): AssistantStatus => {
  requireRole(event, 'editor')
  return { available: assistantAvailable(), webSearchAvailable: Boolean(useRuntimeConfig().exaApikey?.trim()) }
})
