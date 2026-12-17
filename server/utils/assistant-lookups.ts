// Consultas de solo lectura del asistente (change `assistant-chat-foundation`, D5): ejecutan las siete herramientas de
// `server/ai/assistant/tools.ts` sobre las utilidades que ya usan las páginas (misma visibilidad que ellas: nada en la
// papelera, lo que ve cualquier persona del equipo) y **reducen cada resultado a lo mínimo** para el modelo: títulos,
// fechas, horas, estados, cantidades y nombres visibles de las personas. Nunca correos, ids, claves de storage ni enlaces
// firmados. Cada resultado está acotado (≤ 20 elementos, ≤ 31 días, ≤ ~6 KB) y lleva `pagina`, la ruta de Cloudy de donde
// sale, para que la respuesta pueda enlazarla. No hay consultas de Peticiones, invitados ni archivos.
import { WORK_DAY_STATUS_LABELS } from '#shared/constants/calendar'
import type { WorkDayMaterialType } from '#shared/constants/calendar'
import type { WorkDay, WorkDayDetail } from '#shared/types/api'
import { addDays, parseIsoDate, todayInCalendarZone } from '#shared/validation/calendar'
import { soundMatches } from '#shared/validation/soundboard'
import type { ProfileRow } from './session'
import { collectionItemsQuery, listCollectionsQuery } from './song-collections'
import { listSongHistory } from './songs'
import { listSoundPacks } from './sound-collections'
import { listSounds } from './sounds'
import { getWorkDayDetail, listWorkDays } from './work-days'
import { listPlaylistsQuery } from './youtube-playlists'
import { listHistory } from './youtube-videos'

/** Nombres de las consultas (los mismos que las herramientas de `server/ai/assistant/tools.ts`). */
export type AssistantLookupName =
  | 'consultarCalendario'
  | 'buscarCanciones'
  | 'listarColeccionesDeCanciones'
  | 'buscarSonidos'
  | 'listarPacksDeSonidos'
  | 'buscarVideos'
  | 'listarPlaylistsDeYoutube'

interface TextQuery { consulta?: string }
interface DateRange { desde?: string, hasta?: string }

/** Elementos por resultado. */
export const LOOKUP_MAX_ITEMS = 20
/** Días por consulta del calendario. */
export const LOOKUP_MAX_DAYS = 31
/** Tamaño máximo de un resultado serializado (caracteres). */
export const LOOKUP_MAX_CHARS = 6000
/** Días del calendario de los que se trae el material adjunto (cada uno es una lectura más). */
const DETAILED_DAYS = 5
/** Títulos por material, colección o pack. */
const ITEM_TITLES = 10
/** Colecciones de las que se listan títulos (cada una es una lectura más, en el mismo lote). */
const COLLECTIONS_WITH_TITLES = 5

const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const MATERIAL_LABELS: Record<WorkDayMaterialType, string> = {
  song_collection: 'colección de canciones',
  youtube_playlist: 'lista de YouTube',
  folder: 'carpeta del drive',
  sound_collection: 'pack de sonidos',
}
/** Texto en español de cada consulta que falla: llega al modelo y a la fila de la consulta. */
const FAILURES: Record<AssistantLookupName, string> = {
  consultarCalendario: 'No se pudo leer el calendario.',
  buscarCanciones: 'No se pudieron leer las canciones.',
  listarColeccionesDeCanciones: 'No se pudieron leer las colecciones de canciones.',
  buscarSonidos: 'No se pudieron leer los sonidos.',
  listarPacksDeSonidos: 'No se pudieron leer los packs de sonidos.',
  buscarVideos: 'No se pudo leer el historial de YouTube.',
  listarPlaylistsDeYoutube: 'No se pudieron leer las listas de YouTube.',
}

/** Día de la semana de una fecha `AAAA-MM-DD` (de pared). */
export function weekday(date: string): string {
  return WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()]!
}

/** `m:ss` (o `h:mm:ss`) de una duración. */
export function formatDuration(totalSeconds: number | null | undefined): string | null {
  if (totalSeconds === null || totalSeconds === undefined || !Number.isFinite(totalSeconds)) return null
  const seconds = Math.max(0, Math.round(totalSeconds))
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = String(seconds % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

/**
 * Rango de días de la consulta: sin fechas, de hoy a 30 días; «hasta» antes que «desde» se invierte; nunca más de 31 días.
 */
export function lookupRange(input: { desde?: string, hasta?: string }, today: string): { desde: string, hasta: string } {
  const valid = (value?: string) => (value && parseIsoDate(value) !== null ? value : undefined)
  let desde = valid(input.desde) ?? today
  let hasta = valid(input.hasta) ?? addDays(desde, LOOKUP_MAX_DAYS - 1)
  if (hasta < desde) [desde, hasta] = [hasta, desde]
  const last = addDays(desde, LOOKUP_MAX_DAYS - 1)
  return { desde, hasta: hasta > last ? last : hasta }
}

/**
 * Acota un resultado a `LOOKUP_MAX_CHARS` serializado y lo marca `truncado` (el modelo debe decir que puede faltar
 * algo). Primero aligera cada elemento con `slimmers`, en orden y solo mientras no quepa (el detalle anidado pesa más
 * que los elementos); después quita elementos del final. Nunca quita el último: una lista vacía le diría al modelo que no
 * hay nada, cuando sí lo hay.
 */
export function capResult<T extends Record<string, unknown>>(
  result: T,
  listKey: keyof T & string,
  slimmers: ((item: Record<string, unknown>) => Record<string, unknown>)[] = [],
): T & { truncado?: true } {
  const list = result[listKey]
  if (!Array.isArray(list)) return result
  let items = list.slice(0, LOOKUP_MAX_ITEMS)
  let truncated = items.length < list.length
  const build = () => ({ ...result, [listKey]: items, ...(truncated ? { truncado: true as const } : {}) })
  const fits = () => JSON.stringify(build()).length <= LOOKUP_MAX_CHARS
  for (const slim of slimmers) {
    if (fits()) break
    items = items.map(item => slim(item as Record<string, unknown>))
    truncated = true
  }
  while (items.length > 1 && !fits()) {
    items = items.slice(0, -1)
    truncated = true
  }
  return build()
}

/** Un día sin los títulos de su material (quedan tipo, nombre y cantidad). */
function withoutTitles(day: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(day.material)) return day
  return { ...day, material: (day.material as Record<string, unknown>[]).map(({ titulos: _titulos, ...material }) => material) }
}

/** Un día con su material reducido a cuántos adjuntos tiene. */
function withMaterialCount(day: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(day.material)) return day
  const { material, ...rest } = day
  return { ...rest, materialAdjunto: (material as unknown[]).length }
}

/**
 * Error de una consulta. El AI SDK lo convierte en texto con `String(error)`: con `name` vacío eso es solo el mensaje en
 * español (sin el prefijo «Error: »), que es lo que lee el modelo.
 */
function lookupError(name: AssistantLookupName) {
  return Object.assign(new Error(FAILURES[name]), { name: '' })
}

/** Ejecuta una consulta: si falla, el modelo recibe el texto en español y la respuesta sigue (solo se registra el nombre). */
async function guarded<T>(name: AssistantLookupName, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  }
  catch {
    console.warn(`[assistant] lookup_failed tool=${name}`)
    throw lookupError(name)
  }
}

/**
 * Nombres para el modelo. Un perfil creado sin nombre lleva su correo como nombre (`server/utils/session.ts`): ese no
 * sale de Cloudy, va una etiqueta neutra.
 */
export const lookupName = (name: string) => (name.includes('@') ? 'Integrante' : name)
const names = (people: { name: string }[]) => people.map(person => lookupName(person.name))

function toDay(day: WorkDay, detail?: WorkDayDetail) {
  return {
    titulo: day.title,
    fecha: day.date,
    dia: weekday(day.date),
    tipo: day.kind === 'special' ? 'especial' : 'normal',
    estado: WORK_DAY_STATUS_LABELS[day.status].toLowerCase(),
    auditorio: day.auditorium,
    turnos: day.slots.map(slot => ({ inicio: slot.start, fin: slot.end, estado: WORK_DAY_STATUS_LABELS[slot.status].toLowerCase() })),
    personas: names(day.members),
    ...(detail
      ? {
          material: detail.materials.map(material => ({
            tipo: MATERIAL_LABELS[material.type],
            nombre: material.name,
            elementos: material.itemCount,
            titulos: material.items.slice(0, ITEM_TITLES).map(item => item.title),
          })),
        }
      : { materialAdjunto: day.materialCount }),
    pagina: `/calendario?fecha=${day.date}`,
  }
}

async function consultarCalendario(input: DateRange) {
  const today = todayInCalendarZone()
  const { desde, hasta } = lookupRange(input, today)
  const days = await listWorkDays(desde, hasta)
  const shown = days.slice(0, LOOKUP_MAX_ITEMS)
  const details = await Promise.all(shown.slice(0, DETAILED_DAYS).map(day => getWorkDayDetail(day.id)))
  return capResult({
    hoy: { fecha: today, dia: weekday(today) },
    desde,
    hasta,
    total: days.length,
    dias: shown.map((day, index) => toDay(day, details[index])),
    pagina: `/calendario?fecha=${desde}`,
  }, 'dias', [withoutTitles, withMaterialCount])
}

async function buscarCanciones(input: TextQuery) {
  const page = await listSongHistory({ limit: LOOKUP_MAX_ITEMS, q: input.consulta?.trim() || undefined })
  return capResult({
    canciones: page.items.map(song => ({ titulo: song.title, artista: song.artist })),
    pagina: '/canciones',
  }, 'canciones')
}

async function listarColeccionesDeCanciones() {
  const collections = (await listCollectionsQuery()).slice(0, LOOKUP_MAX_ITEMS)
  const withTitles = collections.slice(0, COLLECTIONS_WITH_TITLES)
  const items = await Promise.all(withTitles.map(collection => collectionItemsQuery(collection.id)))
  return capResult({
    colecciones: collections.map((collection, index) => ({
      nombre: collection.name,
      canciones: Number(collection.itemCount ?? 0),
      ...(index < withTitles.length
        ? { titulos: items[index]!.slice(-ITEM_TITLES).map(item => item.title) }
        : {}),
    })),
    pagina: '/canciones',
  }, 'colecciones')
}

async function buscarSonidos(input: TextQuery, userId: string) {
  const matching = (await listSounds(userId)).filter(sound => soundMatches(input.consulta, sound.name, sound.category))
  return capResult({
    total: matching.length,
    sonidos: matching.map(sound => ({
      nombre: sound.name,
      categoria: sound.category,
      duracion: formatDuration(sound.durationMs / 1000),
      favorito: sound.isFavorite,
    })),
    pagina: '/soundboard',
  }, 'sonidos')
}

async function listarPacksDeSonidos(userId: string) {
  const [packs, board] = await Promise.all([listSoundPacks(), listSounds(userId)])
  const nameOf = new Map(board.map(sound => [sound.id, sound.name]))
  return capResult({
    packs: packs.map(pack => ({
      nombre: pack.name,
      sonidos: pack.itemCount,
      nombres: pack.soundIds.flatMap(id => nameOf.get(id) ?? []).slice(0, ITEM_TITLES),
    })),
    pagina: '/soundboard',
  }, 'packs')
}

async function buscarVideos(input: TextQuery) {
  const page = await listHistory({ limit: LOOKUP_MAX_ITEMS, q: input.consulta?.trim() || undefined })
  return capResult({
    videos: page.items.map(video => ({ titulo: video.title, canal: video.channel, duracion: formatDuration(video.durationSeconds) })),
    pagina: '/youtube',
  }, 'videos')
}

async function listarPlaylistsDeYoutube() {
  const playlists = await listPlaylistsQuery()
  return capResult({
    listas: playlists.map(playlist => ({ nombre: playlist.name, videos: Number(playlist.itemCount ?? 0) })),
    pagina: '/youtube',
  }, 'listas')
}

/** Las siete consultas para la persona que pregunta (los favoritos de sonidos son suyos). */
export function createAssistantLookups(profile: Pick<ProfileRow, 'userId'>) {
  return {
    consultarCalendario: (input: DateRange) => guarded('consultarCalendario', () => consultarCalendario(input)),
    buscarCanciones: (input: TextQuery) => guarded('buscarCanciones', () => buscarCanciones(input)),
    listarColeccionesDeCanciones: (_input?: object) => guarded('listarColeccionesDeCanciones', () => listarColeccionesDeCanciones()),
    buscarSonidos: (input: TextQuery) => guarded('buscarSonidos', () => buscarSonidos(input, profile.userId)),
    listarPacksDeSonidos: (_input?: object) => guarded('listarPacksDeSonidos', () => listarPacksDeSonidos(profile.userId)),
    buscarVideos: (input: TextQuery) => guarded('buscarVideos', () => buscarVideos(input)),
    listarPlaylistsDeYoutube: (_input?: object) => guarded('listarPlaylistsDeYoutube', () => listarPlaylistsDeYoutube()),
  }
}
