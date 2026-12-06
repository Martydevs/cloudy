// Renombrar un pack de sonidos: solo su autor o un administrador.
import type { SoundPack } from '#shared/types/api'
import { soundPackRename } from '#shared/validation/soundboard'

export default defineEventHandler(async (event): Promise<SoundPack> => {
  const { profile } = requireRole(event, 'editor')
  const id = paramId(event)
  const { name } = await readValid(event, soundPackRename)
  return renameSoundPack(id, name, profile)
})
