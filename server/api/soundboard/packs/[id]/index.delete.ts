// Eliminar un pack de sonidos: solo su autor o un administrador. Los sonidos se quedan; sus adjuntos del calendario se van.
import { setResponseStatus } from 'h3'

export default defineEventHandler(async (event): Promise<null> => {
  const { profile } = requireRole(event, 'editor')
  await deleteSoundPack(paramId(event), profile)
  setResponseStatus(event, 204)
  return null
})
