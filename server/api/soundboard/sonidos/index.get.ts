// Todos los sonidos visibles del panel (como mucho 300, sin paginar: se filtran en el navegador), con los favoritos de
// quien pide. Un sonido cuyo audio está en la papelera no aparece.
import { setResponseHeader } from 'h3'
import type { SoundList } from '#shared/types/api'

export default defineEventHandler(async (event): Promise<SoundList> => {
  const { profile } = requireRole(event, 'editor')
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return { items: await listSounds(profile.userId) }
})
