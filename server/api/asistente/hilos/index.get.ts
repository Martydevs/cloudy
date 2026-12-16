// «Recientes»: los chats de quien pide, la actividad más reciente primero (keyset de 30).
import type { AssistantThreadPage } from '#shared/types/api'
import { assistantThreadsQuery } from '#shared/validation/assistant'

export default defineEventHandler(async (event): Promise<AssistantThreadPage> => {
  const { profile } = requireRole(event, 'editor')
  const { cursor } = queryValid(event, assistantThreadsQuery)
  return listAssistantThreads(profile.userId, cursor)
})
