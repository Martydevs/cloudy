// Un sonido con los datos de su archivo, para su página (`/soundboard/<id>`), con el favorito de quien pide. 404 si ya
// no está en el panel (borrado, o su audio en la papelera).
import { setResponseHeader } from 'h3'
import type { SoundDetail } from '#shared/types/api'

export default defineEventHandler(async (event): Promise<SoundDetail> => {
  const { profile } = requireRole(event, 'editor')
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return getSound(paramId(event), profile.userId)
})
