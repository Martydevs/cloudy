// La pista del reproductor de toda la app (`useLongPlayer`) para el audio o video de un archivo del drive: suena desde su
// vista previa (`/archivos/ver/<id>`), sigue al cambiar de página y la bandeja vuelve a esa vista previa.
import type { FileItem } from '#shared/types/api'
import type { LongTrack } from '~/composables/useLongPlayer'

export const FILE_TRACK_CATEGORY = 'Archivos'

export function fileTrack(file: Pick<FileItem, 'id' | 'name' | 'category'>): LongTrack {
  return {
    id: file.id,
    name: file.name,
    category: FILE_TRACK_CATEGORY,
    fileId: file.id,
    // La duración no se guarda con el archivo: llega con los metadatos del audio al empezar.
    durationMs: 0,
    kind: file.category === 'video' ? 'video' : 'audio',
    href: `/archivos/ver/${file.id}`,
  }
}
