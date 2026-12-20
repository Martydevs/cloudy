// Quita la valoración propia de una respuesta (activar otra vez el control elegido). Sin valoración no cambia nada.
import { setResponseStatus } from 'h3'

export default defineEventHandler(async (event) => {
  const { profile } = requireRole(event, 'editor')
  await clearAssistantRating(profile.userId, paramId(event))
  setResponseStatus(event, 204)
  return null
})
