// Agregar sonidos a un pack (cualquier persona del equipo), sin duplicarlos. Devuelve el pack actualizado.
import type { SoundPack } from '#shared/types/api'
import { soundPackSoundsInput } from '#shared/validation/soundboard'

export default defineEventHandler(async (event): Promise<SoundPack> => {
  const { profile } = requireRole(event, 'editor')
  const id = paramId(event)
  const { soundIds } = await readValid(event, soundPackSoundsInput)
  return addSoundsToPack(id, soundIds, profile)
})
