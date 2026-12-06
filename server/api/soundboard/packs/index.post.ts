// Crear un pack de sonidos, opcionalmente ya con sonidos («Agregar a pack» → pack nuevo). Cualquier persona del equipo.
import { setResponseStatus } from 'h3'
import type { SoundPack } from '#shared/types/api'
import { soundPackInput } from '#shared/validation/soundboard'

export default defineEventHandler(async (event): Promise<SoundPack> => {
  const { profile } = requireRole(event, 'editor')
  const input = await readValid(event, soundPackInput)
  const pack = await createSoundPack(input, profile)
  setResponseStatus(event, 201)
  return pack
})
