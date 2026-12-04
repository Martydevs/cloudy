// Quitar un sonido de los favoritos de quien llama (idempotente).
import { setResponseStatus } from 'h3'

export default defineEventHandler(async (event): Promise<null> => {
  const { profile } = requireRole(event, 'editor')
  await clearFavorite(paramId(event), profile.userId)
  setResponseStatus(event, 204)
  return null
})
