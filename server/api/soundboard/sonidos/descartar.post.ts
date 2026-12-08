// Descartar el audio de una subida del panel que no llegó a ser sonido (fila quitada, diálogo cerrado, alta fallida). El
// archivo va a la papelera solo si ningún sonido lo usa (`discardSoundUpload`): si el alta sí se había guardado y solo se
// perdió su respuesta, el sonido se conserva y la respuesta lo dice (`registered`).
import type { SoundUploadDiscard } from '#shared/types/api'
import { soundDiscardInput } from '#shared/validation/soundboard'

export default defineEventHandler(async (event): Promise<SoundUploadDiscard> => {
  const { profile } = requireRole(event, 'editor')
  const { fileId } = await readValid(event, soundDiscardInput)
  return discardSoundUpload(fileId, profile)
})
