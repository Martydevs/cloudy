// Un chat de quien pide con sus mensajes y sus valoraciones. Uno ajeno responde igual que uno inexistente (404).
import type { AssistantThreadDetail } from '#shared/types/api'

export default defineEventHandler(async (event): Promise<AssistantThreadDetail> => {
  const { profile } = requireRole(event, 'editor')
  const thread = await getAssistantThread(profile.userId, paramId(event))
  if (!thread) throw assistantError('thread_not_found')
  return thread
})
