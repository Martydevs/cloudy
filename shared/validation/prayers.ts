// Validadores de la página Peticiones (feature 007, data-model.md § Validación): la query del listado, el cuerpo de la
// generación, el historial de imágenes y sus colecciones. El servidor es la autoridad; el cliente arma la misma query con
// `usePrayerFilters` y valida el nombre de una colección con `prayerCollectionSchema` (app/utils/form-schemas.ts).
import { PRAYER_GENERATION_MAX_IMAGES, PRAYER_HISTORY_MAX_LIMIT, PRAYER_HISTORY_PAGE, PRAYER_PER_IMAGE, PRAYER_TEXT_MAX_LENGTH, PRAYER_TRANSCRIPT_MAX_IDS } from '../constants/prayers'
import { ALLOWED_TYPES, MAX_GUEST_FILES, categoryOf, getExtension } from '../constants/files'
import type { Field } from './core'
import { array, bool, int, object, oneOf, optional, str, uuid } from './core'
import type { UploadProblem } from './files'
import { checkUploadFile } from './files'
import { songCollectionName } from './songs'
import { guestFile, note } from './submissions'

const DATE_MESSAGE = 'Fecha no válida'
const RANGE_MESSAGE = 'La fecha final debe ser posterior a la inicial'
/** Instante con zona: `2026-11-07T06:00:00.000Z` o `2026-11-07T00:00:00-06:00`. */
const ISO_INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/

/** Instante ISO 8601 con zona horaria, normalizado a UTC (`toISOString()`). */
function isoInstant(): Field<string> {
  return (input) => {
    if (typeof input !== 'string' || input.length > 40 || !ISO_INSTANT_RE.test(input)) return { ok: false, error: DATE_MESSAGE }
    const time = Date.parse(input)
    return Number.isNaN(time) ? { ok: false, error: DATE_MESSAGE } : { ok: true, value: new Date(time).toISOString() }
  }
}

export type PrayersDir = 'asc' | 'desc'

/** Query de `GET /api/peticiones`: todo opcional; `from` inclusivo, `to` exclusivo y `dir` `desc` por defecto. */
export const prayersQuery = object({
  q: optional(str({ min: 0, max: 100 })),
  from: optional(isoInstant()),
  to: optional(isoInstant()),
  dir: (input: unknown) => {
    const res = optional(oneOf(['asc', 'desc'] as const))(input)
    return res.ok ? { ok: true as const, value: res.value ?? 'desc' } : res
  },
  cursor: optional(str({ max: 500 })),
}, (raw) => {
  const from = isoInstant()(raw.from)
  const to = isoInstant()(raw.to)
  return from.ok && to.ok && Date.parse(from.value) >= Date.parse(to.value) ? { to: RANGE_MESSAGE } : null
})

export type PrayersQuery = { q?: string, from?: string, to?: string, dir?: PrayersDir, cursor?: string }

/** 1–4 ids distintos de peticiones aprobadas: una imagen. */
function fileIdList(): Field<string[]> {
  const list = array(uuid(), { min: 1, max: PRAYER_PER_IMAGE, label: 'peticiones' })
  return (input) => {
    const res = list(input)
    if (res.ok && new Set(res.value).size !== res.value.length) {
      return { ok: false, error: 'No repitas peticiones en la misma imagen' }
    }
    return res
  }
}

export const PRAYER_REPLACE_NEEDS_GENERATION_MESSAGE = 'Para reemplazar una imagen indica su generación'

/**
 * Cuerpo de `POST /api/peticiones/imagenes`: los ids y, si la imagen es parte de una generación, su id (los ids deben ser
 * uno de sus grupos). El texto nunca viaja en el cuerpo: el servidor carga el verificado de cada petición, comprueba que
 * cada id siga siendo una imagen aprobada y visible y fija el orden. Con `replaceImageId` («Generar de nuevo») la imagen
 * nueva reemplaza a esa, que debe ser de la misma generación: sin `generationId` es 422.
 */
export const prayerImageInput = object({
  fileIds: fileIdList(),
  generationId: optional(uuid()),
  replaceImageId: optional(uuid()),
}, raw => raw.replaceImageId != null && raw.generationId == null ? { generationId: PRAYER_REPLACE_NEEDS_GENERATION_MESSAGE } : null)

/** 1–10 grupos (uno por imagen) de 1–4 ids; una petición no se repite en toda la generación. */
function generationGroups(): Field<string[][]> {
  const list = array(fileIdList(), { min: 1, max: PRAYER_GENERATION_MAX_IMAGES, label: 'imágenes' })
  return (input) => {
    const res = list(input)
    if (!res.ok) return res
    const ids = res.value.flat()
    return new Set(ids).size === ids.length ? res : { ok: false, error: 'No repitas peticiones en la misma generación' }
  }
}

/** Cuerpo de `POST /api/peticiones/generaciones`: los grupos de la selección, en orden. */
export const prayerGenerationInput = object({ groups: generationGroups() })

/** Query de `GET /api/peticiones/imagenes`: `limit` 1–48 (12 por defecto) y `cursor` keyset opcional. */
export const prayerHistoryQuery = object({
  limit: (input: unknown) => {
    const res = optional(int({ min: 1, max: PRAYER_HISTORY_MAX_LIMIT }))(input)
    return res.ok ? { ok: true as const, value: res.value ?? PRAYER_HISTORY_PAGE } : res
  },
  cursor: optional(str({ max: 500 })),
})

/** Nombre de una colección de imágenes: la misma regla que las colecciones de canciones (1–80 caracteres tras recortar). */
export const prayerCollectionName = songCollectionName

/** Cuerpo de `POST /api/peticiones/colecciones`: con `imageId`, la colección nace con esa imagen. */
export const prayerCollectionInput = object({
  name: prayerCollectionName(),
  imageId: optional(uuid()),
})

export const prayerCollectionRename = object({ name: prayerCollectionName() })

export const prayerCollectionItemInput = object({ imageId: uuid() })

// ---------------------------------------------------------------- transcripciones (revisión antes de generar)

export const PRAYER_TRANSCRIPT_IDS_MESSAGE = 'No repitas peticiones'
/** Texto vacío o en blanco al marcar como verificada. */
export const PRAYER_TEXT_REQUIRED_MESSAGE = 'Escribe el texto de la petición para marcarla como verificada'

/** `ids=<uuid>,<uuid>…`: 1–40 ids distintos separados por comas. */
function transcriptIds(): Field<string[]> {
  const list = array(uuid(), { min: 1, max: PRAYER_TRANSCRIPT_MAX_IDS, label: 'peticiones' })
  return (input) => {
    const res = list(typeof input === 'string' && input !== '' ? input.split(',') : [])
    if (res.ok && new Set(res.value).size !== res.value.length) return { ok: false, error: PRAYER_TRANSCRIPT_IDS_MESSAGE }
    return res
  }
}

/** Query de `GET /api/peticiones/transcripciones`. */
export const prayerTranscriptIdsQuery = object({ ids: transcriptIds() })

/** Cuerpo de `POST /api/peticiones/transcripciones/:fileId/lectura`: `force` vuelve a leer aunque ya haya texto guardado. */
export const prayerTranscriptReadInput = object({
  force: (input: unknown) => {
    const res = optional(bool())(input)
    return res.ok ? { ok: true as const, value: res.value ?? false } : res
  },
})

/** El texto de una petición: se recortan los bordes y se conservan los saltos de línea; vacío es válido como borrador. */
export const prayerTranscriptText = () => str({ min: 0, max: PRAYER_TEXT_MAX_LENGTH })

/**
 * Cuerpo de `PATCH /api/peticiones/transcripciones/:fileId`: «Guardar», la casilla «Verificada» y «Escribir a mano». Una
 * transcripción verificada necesita texto.
 */
export const prayerTranscriptSaveInput = object({
  text: prayerTranscriptText(),
  verified: bool(),
}, raw => raw.verified === true && typeof raw.text === 'string' && raw.text.trim() === ''
  ? { text: PRAYER_TEXT_REQUIRED_MESSAGE }
  : null)

// ---------------------------------------------------------------- alta manual («Agregar petición»)

/** Extensiones de imagen con punto, para el `accept` del selector del alta manual. */
export const PRAYER_PHOTO_ACCEPT = Object.entries(ALLOWED_TYPES).filter(([, type]) => type.category === 'image').map(([ext]) => `.${ext}`).join(',')

export const prayerPhotoOnlyMessage = (name: string) => `«${name}»: solo se aceptan imágenes`

/** Un archivo del alta manual: las reglas de cualquier subida y, además, solo imágenes (Peticiones solo lista imágenes). */
export function checkPrayerPhoto(file: { name: string, size: number, type: string }): UploadProblem {
  const problem = checkUploadFile(file)
  if (problem) return problem
  return categoryOf(getExtension(file.name)) === 'image' ? null : { code: 415, message: prayerPhotoOnlyMessage(file.name) }
}

/**
 * Cuerpo de `POST /api/peticiones/manual`: nota opcional y las fotos. No lleva nombre: el remitente es quien tiene la
 * sesión y lo pone el servidor (un `senderName` en el cuerpo se ignora).
 */
export const manualPrayerInput = object({
  note: note(),
  files: array(guestFile, { min: 1, max: MAX_GUEST_FILES, label: 'archivos' }),
})
