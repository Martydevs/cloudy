// Registrar un sonido cuyo audio ya se subió a la carpeta «Soundboard» (paso 4 de la subida). Las comprobaciones van en
// la misma sentencia que el alta (`registerSound`): 409 `sound_invalid` o `soundboard_full` si no se pudo.
import { setResponseStatus } from 'h3'
import type { Sound } from '#shared/types/api'
import { soundInput } from '#shared/validation/soundboard'

export default defineEventHandler(async (event): Promise<Sound> => {
  const { profile } = requireRole(event, 'editor')
  const input = await readValid(event, soundInput)
  const sound = await registerSound(input, profile)
  setResponseStatus(event, 201)
  return sound
})
