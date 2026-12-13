// Validadores y reglas puras del panel de sonidos (`/soundboard`). Cliente y servidor usan las mismas; el servidor es la
// autoridad. Las categorías son texto libre: se comparan sin distinguir mayúsculas ni acentos (`categoryKey`).
import type { SoundCategoryTone } from '../constants/soundboard'
import {
  SOUNDBOARD_MESSAGES,
  SOUND_CATEGORY_MAX,
  SOUND_CATEGORY_TONES,
  SOUND_EXTENSIONS,
  SOUND_INSTANT_MAX_BYTES,
  SOUND_INSTANT_MAX_MS,
  SOUND_MAX_BYTES,
  SOUND_MAX_DURATION_MS,
  SOUND_NAME_MAX,
  SOUND_PACK_MAX_SOUNDS,
  SOUND_PACK_NAME_MAX,
  SOUND_TRASH_MAX,
  SOUND_WAVEFORM_BARS,
} from '../constants/soundboard'
import { getExtension } from '../constants/files'
import type { Field, Validator } from './core'
import { array, int, object, str, uuid } from './core'

/** Quita espacios en los extremos y junta los repetidos: «  Juegos   de  mesa » → «Juegos de mesa». */
export function normalizeCategory(text: string): string {
  return text.trim().replace(/\s+/g, ' ')
}

/** Texto sin acentos y en minúsculas, para comparar («Canción» y «cancion» son iguales). */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036F]/g, '').toLocaleLowerCase('es')
}

/** Clave de una categoría: dos escrituras con la misma clave son la misma categoría. */
export function categoryKey(text: string): string {
  return foldText(normalizeCategory(text))
}

/** La escritura ya guardada de una categoría con la misma clave, o la nueva normalizada. */
export function resolveCategory(input: string, existing: readonly string[]): string {
  const key = categoryKey(input)
  return existing.find(category => categoryKey(category) === key) ?? normalizeCategory(input)
}

/** `true` si el nombre o la categoría contienen `text`, sin distinguir mayúsculas ni acentos (sin texto, todo coincide). */
export function soundMatches(text: string | null | undefined, ...fields: (string | null | undefined)[]): boolean {
  const needle = foldText(normalizeCategory(text ?? ''))
  if (!needle) return true
  return fields.some(field => !!field && foldText(field).includes(needle))
}

/** Hash FNV-1a de 32 bits: estable entre servidor, navegador y pruebas. */
function hash(text: string): number {
  let value = 0x811C9DC5
  for (let i = 0; i < text.length; i++) {
    value ^= text.charCodeAt(i)
    value = Math.imul(value, 0x01000193) >>> 0
  }
  return value
}

/** Tono fijo de una categoría (mismo tono para «Juegos» y «juegos»). */
export function categoryTone(category: string): SoundCategoryTone {
  return SOUND_CATEGORY_TONES[hash(categoryKey(category)) % SOUND_CATEGORY_TONES.length]!
}

/**
 * Alturas (0.2–1) de la forma de onda decorativa de un sonido: salen de su id, así cada tarjeta tiene la suya y no cambia
 * entre visitas. No es la onda real del audio.
 */
export function waveformBars(id: string, count: number = SOUND_WAVEFORM_BARS): number[] {
  let state = hash(id) || 1
  return Array.from({ length: count }, () => {
    // xorshift32
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    state >>>= 0
    return Math.round((0.2 + (state % 1000) / 1000 * 0.8) * 100) / 100
  })
}

/**
 * `m:ss`, o `h:mm:ss` desde una hora (o siempre, con `hours`). `ceil` para la duración (un sonido de 0.4 s dura «0:01»);
 * `floor` para lo transcurrido.
 */
export function formatSoundTime(ms: number, mode: 'floor' | 'ceil' = 'floor', hours = false): string {
  const seconds = Math.max(0, Number.isFinite(ms) ? Math[mode](ms / 1000) : 0)
  const pad = (value: number) => String(value).padStart(2, '0')
  const h = Math.floor(seconds / 3600)
  if (h > 0 || hours) return `${h}:${pad(Math.floor(seconds % 3600 / 60))}:${pad(seconds % 60)}`
  return `${Math.floor(seconds / 60)}:${pad(seconds % 60)}`
}

/** Transcurrido y total con el mismo formato: con un total de una hora o más, los dos van en `h:mm:ss` («0:30:18 / 1:00:00»). */
export function formatSoundProgress(elapsedMs: number, totalMs: number): { elapsed: string, total: string } {
  const total = formatSoundTime(totalMs, 'ceil')
  const hours = total.split(':').length === 3
  return { elapsed: formatSoundTime(Math.min(elapsedMs, totalMs), 'floor', hours), total }
}

/** Un sonido «largo» (más de 30 s) no suena desde su tarjeta: se escucha en su página. */
export function isLongSound(durationMs: number): boolean {
  return durationMs > SOUND_INSTANT_MAX_MS
}

export type SoundFileProblem = 'type' | 'size' | 'duration' | 'instantSize'

/**
 * Qué impide usar un audio en el panel, o `null`. Sin duración (aún no se midió) solo revisa tipo y tamaño. Un efecto
 * (hasta 30 s, se decodifica entero) tiene su propio tope de tamaño; el servidor lo repite al registrar.
 */
export function soundFileProblem(file: { name: string, size: number }, durationMs?: number | null): SoundFileProblem | null {
  if (!(SOUND_EXTENSIONS as readonly string[]).includes(getExtension(file.name))) return 'type'
  if (file.size <= 0 || file.size > SOUND_MAX_BYTES) return 'size'
  if (durationMs != null && (!(durationMs > 0) || durationMs > SOUND_MAX_DURATION_MS)) return 'duration'
  if (durationMs != null && !isLongSound(durationMs) && file.size > SOUND_INSTANT_MAX_BYTES) return 'instantSize'
  return null
}

export const SOUND_FILE_PROBLEM_MESSAGES: Record<SoundFileProblem, string> = {
  type: SOUNDBOARD_MESSAGES.fileType,
  size: SOUNDBOARD_MESSAGES.fileSize,
  duration: SOUNDBOARD_MESSAGES.fileDuration,
  instantSize: SOUNDBOARD_MESSAGES.fileInstantSize,
}

export const soundName = () => str({ max: SOUND_NAME_MAX })
export const soundPackName = () => str({ max: SOUND_PACK_NAME_MAX })

/** Categoría: 1–40 caracteres tras normalizar los espacios. */
export function soundCategory(): Field<string> {
  const field = str({ max: SOUND_CATEGORY_MAX })
  return input => field(typeof input === 'string' ? normalizeCategory(input) : input)
}

/** Ids sin repetidos (en el orden recibido). */
function uniqueIds(max: number, min = 1): Field<string[]> {
  const field = array(uuid(), { min, max, label: 'sonidos' })
  return (input) => {
    const res = field(input)
    return res.ok ? { ok: true, value: [...new Set(res.value)] } : res
  }
}

/** Registrar un sonido después de subir su audio al drive. */
export const soundInput = object({
  fileId: uuid(),
  name: soundName(),
  category: soundCategory(),
  durationMs: int({ min: 1, max: SOUND_MAX_DURATION_MS, message: SOUNDBOARD_MESSAGES.fileDuration }),
})
export type SoundInput = typeof soundInput extends Validator<infer T> ? T : never

/** Descartar el audio de una subida que no llegó a ser sonido. */
export const soundDiscardInput = object({ fileId: uuid() })

/** Borrar uno o varios sonidos (mandar su audio a la papelera). */
export const soundTrashInput = object({ ids: uniqueIds(SOUND_TRASH_MAX) })

/** Crear un pack, opcionalmente ya con sonidos («Agregar a pack» → nuevo). */
export const soundPackInput = object({
  name: soundPackName(),
  soundIds: (input: unknown) => (input === undefined || input === null)
    ? { ok: true as const, value: [] as string[] }
    : uniqueIds(SOUND_PACK_MAX_SOUNDS, 0)(input),
})
export type SoundPackInput = typeof soundPackInput extends Validator<infer T> ? T : never

export const soundPackRename = object({ name: soundPackName() })

/** Agregar sonidos a un pack que ya existe. */
export const soundPackSoundsInput = object({ soundIds: uniqueIds(SOUND_PACK_MAX_SOUNDS) })
