// Carpeta del drive donde se sube el audio del panel de sonidos: la «Soundboard» viva, o una nueva en la raíz si no hay
// (o la anterior está en la papelera). El navegador sube después con el flujo de subidas de siempre.
import type { SoundboardFolder } from '#shared/types/api'

export default defineEventHandler(async (event): Promise<SoundboardFolder> => {
  const { profile } = requireRole(event, 'editor')
  return ensureSoundboardFolder(profile)
})
