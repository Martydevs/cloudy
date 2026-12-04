// Todos los packs de sonidos del equipo, con su autor y los ids de sus sonidos visibles (una sola sentencia).
import { setResponseHeader } from 'h3'
import type { SoundPackList } from '#shared/types/api'

export default defineEventHandler(async (event): Promise<SoundPackList> => {
  requireRole(event, 'editor')
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return { items: await listSoundPacks() }
})
