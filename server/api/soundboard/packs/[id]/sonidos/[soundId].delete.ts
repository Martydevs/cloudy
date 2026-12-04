// Quitar un sonido de un pack (cualquier persona del equipo), idempotente. No toca el sonido.
import { setResponseStatus } from 'h3'

export default defineEventHandler(async (event): Promise<null> => {
  requireRole(event, 'editor')
  await removeSoundFromPack(paramId(event), paramId(event, 'soundId'))
  setResponseStatus(event, 204)
  return null
})
