// Vista previa o descarga: 302 a una URL firmada; el binario nunca pasa por la función (FR-013, FR-014).
// `?stream=1` (el reproductor de pistas largas: sonidos largos y el audio o video de la vista previa): el navegador guarda
// la URL firmada y pide trozos (`Range`) mientras suena, así que dura 3 h, más que el sonido más largo (2 h), y la
// redirección no se guarda en caché: si la reproducción falla (p. ej. la URL venció), volver a pedirla da una URL nueva.
import { presignGet } from '../../../utils/storage'

/** Vida de la URL firmada de un audio o video que se transmite (3 h). */
const STREAM_URL_TTL_S = 10_800

export default defineEventHandler(async (event) => {
  requireRole(event, 'editor')
  const file = await getVisibleFile(paramId(event))
  const query = getQuery(event)
  const download = query.download === '1'
  const stream = query.stream === '1' && !download && (file.category === 'audio' || file.category === 'video')
  const url = await presignGet(file.storageKey, download ? { download: file.name } : {}, stream ? STREAM_URL_TTL_S : undefined)
  setResponseHeader(event, 'Cache-Control', stream ? 'no-store' : 'private, max-age=600')
  return sendRedirect(event, url, 302)
})
