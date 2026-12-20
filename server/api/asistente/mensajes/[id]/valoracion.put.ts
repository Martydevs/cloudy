// Valora una respuesta del asistente («Útil» / «No útil»): una por persona; cambiarla la reemplaza.
import { setResponseStatus } from 'h3'
import { assistantRatingInput } from '#shared/validation/assistant'

export default defineEventHandler(async (event) => {
  const { profile } = requireRole(event, 'editor')
  const messageId = paramId(event)
  const { rating } = await readValid(event, assistantRatingInput)
  await setAssistantRating(profile.userId, messageId, rating)
  setResponseStatus(event, 204)
  return null
})
