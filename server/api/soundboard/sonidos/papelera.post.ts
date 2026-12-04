// Borrar uno o varios sonidos: su audio va a la papelera del drive (se puede restaurar desde Papelera). Solo los del
// autor, o cualquiera si administra; el resto se salta y se informa en `skipped`, sin fallar los demás.
import type { SoundTrashResult } from '#shared/types/api'
import { soundTrashInput } from '#shared/validation/soundboard'

export default defineEventHandler(async (event): Promise<SoundTrashResult> => {
  const { profile } = requireRole(event, 'editor')
  const { ids } = await readValid(event, soundTrashInput)
  return trashSounds(ids, profile)
})
