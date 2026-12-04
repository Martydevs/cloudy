// Marcar un sonido como favorito de quien llama (idempotente). 404 si el sonido ya no está en el panel.
import { setResponseStatus } from 'h3'

export default defineEventHandler(async (event): Promise<null> => {
  const { profile } = requireRole(event, 'editor')
  await setFavorite(paramId(event), profile.userId)
  setResponseStatus(event, 204)
  return null
})
