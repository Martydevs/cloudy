// Borra un chat de quien pide (mensajes y valoraciones por cascada). Uno ajeno responde igual que uno inexistente (404).
import { setResponseStatus } from 'h3'

export default defineEventHandler(async (event) => {
  const { profile } = requireRole(event, 'editor')
  if (!await deleteAssistantThread(profile.userId, paramId(event))) throw assistantError('thread_not_found')
  setResponseStatus(event, 204)
  return null
})
