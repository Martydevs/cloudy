// Reglas de carpetas, archivos y subidas (FR-009 a FR-012).
import { FILE_CATEGORIES, MAX_AUDIO_FILE_SIZE, getExtension, isAllowed, maxFileSizeFor, maxFileSizeLabel } from '../constants/files'
import type { Field } from './core'
import { SEARCH_TEXT_MAX, array, bool, int, nullable, object, oneOf, optional, searchText, str, uuid } from './core'

// Se prohíben / \ : * ? " < > | y los caracteres de control.
export const NAME_PATTERN = /^[^/\\:*?"<>|\u0000-\u001F]+$/
const FORBIDDEN_CHARS_GLOBAL = /[/\\:*?"<>|\u0000-\u001F]/g
export const FORBIDDEN_MESSAGE = 'No uses los caracteres / \\ : * ? " < > |'
export const FOLDER_NAME_MAX = 120
export const FILE_NAME_MAX = 200

export const folderName = () => str({ max: FOLDER_NAME_MAX, pattern: NAME_PATTERN, message: FORBIDDEN_MESSAGE })
export const fileName = () => str({ max: FILE_NAME_MAX, pattern: NAME_PATTERN, message: FORBIDDEN_MESSAGE })

/** Destino de un movimiento: ausente = no se mueve · `null` = raíz · uuid = carpeta. */
export function moveTarget(): Field<string | null | undefined> {
  return (input) => {
    if (input === undefined) return { ok: true, value: undefined }
    if (input === null || input === 'root') return { ok: true, value: null }
    return uuid('Carpeta de destino no válida')(input)
  }
}

export const folderInput = object({ name: folderName(), parentId: nullable(uuid('Carpeta no válida')) })

export const folderPatchInput = object(
  { name: optional(folderName()), parentId: moveTarget() },
  raw => raw.name === undefined && raw.parentId === undefined ? { name: 'Indica un nombre nuevo o una carpeta de destino' } : null,
)

export const fileRenameInput = object(
  { name: optional(fileName()), folderId: moveTarget() },
  raw => raw.name === undefined && raw.folderId === undefined ? { name: 'Indica un nombre nuevo o una carpeta de destino' } : null,
)

/** Reemplaza los caracteres prohibidos de nombres que vienen del sistema del usuario. */
export function sanitizeFileName(name: string): string {
  const clean = name.replace(FORBIDDEN_CHARS_GLOBAL, '-').replace(/\s+/g, ' ').trim()
  if (clean.length <= FILE_NAME_MAX) return clean || 'archivo'
  const ext = getExtension(clean)
  const suffix = ext ? `.${ext}` : ''
  return clean.slice(0, FILE_NAME_MAX - suffix.length) + suffix
}

/** Conserva la extensión original al renombrar (la extensión es inmutable). */
export function ensureExtension(name: string, extension: string): string {
  return getExtension(name) === extension.toLowerCase() ? name : `${name}.${extension}`
}

export type UploadProblem = { code: 413 | 415, message: string } | null

/** Validación previa de un archivo, igual en el navegador y en el servidor. */
export function checkUploadFile(file: { name: string, size: number, type: string }): UploadProblem {
  const ext = getExtension(file.name)
  if (!ext || !isAllowed(ext, file.type)) {
    return { code: 415, message: `«${file.name}»: formato no admitido` }
  }
  if (file.size > maxFileSizeFor(ext)) {
    return { code: 413, message: `«${file.name}» supera ${maxFileSizeLabel(ext)}` }
  }
  return null
}

export const uploadInput = object(
  {
    folderId: nullable(uuid('Carpeta no válida')),
    name: fileName(),
    // El tope de cada tipo se revisa abajo, con la extensión; aquí solo el mayor (el del audio).
    size: int({ min: 1, max: MAX_AUDIO_FILE_SIZE, message: 'El tamaño debe estar entre 1 byte y 250 MB' }),
    mimeType: str({ min: 0, max: 255 }),
    withThumbnail: optional(bool()),
  },
  (raw): Record<string, string> | null => {
    const name = typeof raw.name === 'string' ? raw.name : ''
    const mime = typeof raw.mimeType === 'string' ? raw.mimeType : ''
    const ext = getExtension(name)
    if (name && (!ext || !isAllowed(ext, mime))) return { name: 'Formato no admitido' }
    if (typeof raw.size === 'number' && raw.size > maxFileSizeFor(ext)) {
      return { size: `El tamaño debe estar entre 1 byte y ${maxFileSizeLabel(ext)}` }
    }
    return null
  },
)

/** Elementos (archivos + carpetas) que se pueden enviar a la papelera de una vez desde la selección de Archivos. */
export const TRASH_BATCH_MAX = 100
export const TRASH_BATCH_EMPTY_MESSAGE = 'Elige al menos un elemento'
export const TRASH_BATCH_MAX_MESSAGE = `Puedes enviar como máximo ${TRASH_BATCH_MAX} elementos a la vez`

/** Lista de uuids; ausente = vacía. */
function idList(): Field<string[]> {
  const list = array(uuid('Elemento no válido'))
  return input => (input === undefined || input === null ? { ok: true, value: [] } : list(input))
}

const listLength = (value: unknown) => (Array.isArray(value) ? value.length : 0)

/** Selección para la papelera: `fileIds` y `folderIds`, entre 1 y `TRASH_BATCH_MAX` elementos entre los dos. */
export const trashItemsInput = object(
  { fileIds: idList(), folderIds: idList() },
  (raw) => {
    const total = listLength(raw.fileIds) + listLength(raw.folderIds)
    if (total === 0) return { fileIds: TRASH_BATCH_EMPTY_MESSAGE }
    return total > TRASH_BATCH_MAX ? { fileIds: TRASH_BATCH_MAX_MESSAGE } : null
  },
)

export const SORT_KEYS = ['name', 'date', 'size'] as const
export type SortKey = (typeof SORT_KEYS)[number]

/** Clases de elemento del drive que se pueden filtrar: las carpetas y las categorías de archivo. */
export const FILE_KINDS = ['folder', ...FILE_CATEGORIES] as const
export type FileKind = (typeof FILE_KINDS)[number]
export const FILE_KIND_MESSAGE = 'Tipo no válido'

/**
 * Filtro de tipos del drive (`?type=`): una lista separada por comas de `FILE_KINDS`, sin repetidos. Ausente o vacía =
 * todo. Un solo valor (`type=image`) se comporta como siempre.
 */
export function fileKindList(): Field<FileKind[]> {
  return (input) => {
    if (input === undefined || input === null || input === '') return { ok: true, value: [] }
    if (typeof input !== 'string' || input.length > 80) return { ok: false, error: FILE_KIND_MESSAGE }
    const parts = input.split(',').map(part => part.trim())
    if (parts.some(part => !(FILE_KINDS as readonly string[]).includes(part))) return { ok: false, error: FILE_KIND_MESSAGE }
    return { ok: true, value: [...new Set(parts)] as FileKind[] }
  }
}

export const listQuery = object({
  q: searchText(),
  sort: optional(oneOf(SORT_KEYS)),
  dir: optional(oneOf(['asc', 'desc'] as const)),
  type: fileKindList(),
  cursor: optional(str({ max: 500 })),
})

export const searchQuery = object({
  q: str({ max: SEARCH_TEXT_MAX }),
  sort: optional(oneOf(SORT_KEYS)),
  dir: optional(oneOf(['asc', 'desc'] as const)),
  type: fileKindList(),
  cursor: optional(str({ max: 500 })),
})
