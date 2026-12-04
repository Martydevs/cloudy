// Validadores del calendario de días de trabajo (`/calendario`). Cliente y servidor usan las mismas reglas; el servidor
// es la autoridad. Fechas `AAAA-MM-DD` y horas `HH:MM` «de pared»: nunca llevan zona horaria.
import {
  CALENDAR_MAX_RANGE_DAYS,
  CALENDAR_MESSAGES,
  CALENDAR_TIME_ZONE,
  WORK_DAY_AUDITORIUM_MAX,
  WORK_DAY_KINDS,
  WORK_DAY_MAX_MATERIALS,
  WORK_DAY_MAX_MEMBERS,
  WORK_DAY_MAX_SLOTS,
  WORK_SLOT_TARGET_STATUSES,
  WORK_DAY_TITLE_MAX,
} from '../constants/calendar'
import type { Field, Validator } from './core'
import { FOLDER_NAME_MAX } from './files'
import { SEARCH_TEXT_MAX, object, oneOf, optional, str, uuid } from './core'
import type { WorkDayStatus } from '../constants/calendar'

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/
const DAY_MS = 86_400_000

/** Milisegundos UTC de una fecha `AAAA-MM-DD` real (no acepta 2026-02-30), o `null`. */
export function parseIsoDate(value: unknown): number | null {
  const match = typeof value === 'string' ? DATE_RE.exec(value.trim()) : null
  if (!match) return null
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const time = Date.UTC(year, month - 1, day)
  const date = new Date(time)
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? time : null
}

export function isoDate(message: string = CALENDAR_MESSAGES.date): Field<string> {
  return input => parseIsoDate(input) === null
    ? { ok: false, error: message }
    : { ok: true, value: (input as string).trim() }
}

/** Suma días a una fecha `AAAA-MM-DD`. */
export function addDays(date: string, days: number): string {
  return new Date(parseIsoDate(date)! + days * DAY_MS).toISOString().slice(0, 10)
}

/** La fecha de «hoy» en la zona de la iglesia: la misma en el servidor (UTC) y en cualquier navegador. */
export function todayInCalendarZone(now: Date = new Date()): string {
  // `en-CA` da `AAAA-MM-DD`.
  return new Intl.DateTimeFormat('en-CA', { timeZone: CALENDAR_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

/** Miércoles o domingo: los días que suelen ser «normales». Solo sirve para mostrar una pista; nada se guarda por esto. */
export function usualWorkDay(date: unknown): boolean {
  const time = parseIsoDate(date)
  if (time === null) return false
  const weekday = new Date(time).getUTCDay()
  return weekday === 0 || weekday === 3
}

/** Hora `HH:MM` (acepta `HH:MM:SS`, como la devuelve Postgres) normalizada a `HH:MM`, o `null`. */
export function parseTime(value: unknown): string | null {
  return typeof value === 'string' && TIME_RE.test(value.trim()) ? value.trim().slice(0, 5) : null
}

/** `id`: el del rango que ya existe (al editar), para conservar su estado y su foto; sin él, el rango es nuevo. */
export interface SlotInput { id?: string, start: string, end: string }

export type SlotsResult =
  | { ok: true, slots: SlotInput[] }
  /** `rows`: error de cada fila por su índice; `error`: el primero, o el de la lista (vacía o demasiado larga). */
  | { ok: false, error: string, rows: Record<number, string> }

/**
 * Rangos de hora de un día: de 1 a 6, cada uno con inicio anterior al fin y sin cruzarse (uno puede empezar justo cuando
 * termina otro). Devuelve los rangos ordenados por hora de inicio.
 */
export function validateSlots(input: unknown): SlotsResult {
  if (!Array.isArray(input) || input.length === 0) return { ok: false, error: CALENDAR_MESSAGES.slotsMin, rows: {} }
  if (input.length > WORK_DAY_MAX_SLOTS) return { ok: false, error: CALENDAR_MESSAGES.slotsMax, rows: {} }

  const rows: Record<number, string> = {}
  const parsed: (SlotInput & { index: number })[] = []
  for (const [index, raw] of input.entries()) {
    const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
    const start = parseTime(source.start)
    const end = parseTime(source.end)
    if (!start || !end) rows[index] = CALENDAR_MESSAGES.time
    else if (start >= end) rows[index] = CALENDAR_MESSAGES.slotOrder
    else {
      const id = uuid()(source.id)
      parsed.push({ index, start, end, ...(id.ok ? { id: id.value } : {}) })
    }
  }

  const sorted = [...parsed].sort((a, b) => a.start.localeCompare(b.start) || a.index - b.index)
  for (let i = 1; i < sorted.length; i++) {
    const [previous, current] = [sorted[i - 1]!, sorted[i]!]
    if (current.start < previous.end) {
      rows[previous.index] ??= CALENDAR_MESSAGES.slotOverlap
      rows[current.index] ??= CALENDAR_MESSAGES.slotOverlap
    }
  }

  const failed = Object.keys(rows).map(Number).sort((a, b) => a - b)
  if (failed.length > 0) return { ok: false, error: rows[failed[0]!]!, rows }
  return { ok: true, slots: sorted.map(({ index: _index, ...slot }) => slot) }
}

const slots: Field<SlotInput[]> = (input) => {
  const res = validateSlots(input)
  return res.ok ? { ok: true, value: res.slots } : { ok: false, error: res.error }
}

/** Lista de identificadores sin repetidos, con tope. `undefined` cuenta como lista vacía. */
function idList(item: Field<string>, max: number, tooMany: string): Field<string[]> {
  return (input) => {
    if (input === undefined || input === null) return { ok: true, value: [] }
    if (!Array.isArray(input)) return { ok: false, error: 'Lista no válida' }
    const values: string[] = []
    for (const raw of input) {
      const res = item(raw)
      if (!res.ok) return { ok: false, error: res.error }
      if (!values.includes(res.value)) values.push(res.value)
    }
    return values.length > max ? { ok: false, error: tooMany } : { ok: true, value: values }
  }
}

export const workDayTitle = () => str({ max: WORK_DAY_TITLE_MAX })
export const workDayAuditorium = () => str({ max: WORK_DAY_AUDITORIUM_MAX })
export const workDayKind = () => oneOf(WORK_DAY_KINDS, CALENDAR_MESSAGES.kindRequired)

const materialIds = () => idList(uuid(), WORK_DAY_MAX_MATERIALS, CALENDAR_MESSAGES.materialsMax)

/**
 * Crear o editar un día: comparten forma. El estado no se envía: un día nace «Sin iniciar» y después se deriva de sus
 * turnos. Al editar, cada rango lleva su `id` para conservar su estado y su foto.
 */
export const workDayInput = object({
  title: workDayTitle(),
  date: isoDate(),
  kind: workDayKind(),
  auditorium: workDayAuditorium(),
  slots,
  // Los ids de las cuentas vienen de Neon Auth: texto, no necesariamente uuid.
  memberIds: idList(str({ max: 200 }), WORK_DAY_MAX_MEMBERS, CALENDAR_MESSAGES.membersMax),
  songCollectionIds: materialIds(),
  youtubePlaylistIds: materialIds(),
  folderIds: materialIds(),
  soundCollectionIds: materialIds(),
})

export type WorkDayInput = typeof workDayInput extends Validator<infer T> ? T : never

/** Los campos de texto del formulario (el resto son listas): con ellos se compara el esquema zod del cliente. */
export const workDayFieldsInput = object({
  title: workDayTitle(),
  date: isoDate(),
  kind: workDayKind(),
  auditorium: workDayAuditorium(),
})

/** Cambiar el estado de un turno (o iniciar el día entero): `fileId` es la foto de evidencia, obligatoria al finalizar. */
export const workSlotStatusInput = object({
  status: oneOf(WORK_SLOT_TARGET_STATUSES, 'Estado no válido'),
  fileId: optional(uuid('Foto no válida')),
})

/** El estado de un día sale de sus turnos: todos finalizados → finalizado; alguno empezado → en proceso. */
export function deriveWorkDayStatus(slots: readonly WorkDayStatus[]): WorkDayStatus {
  if (slots.length > 0 && slots.every(status => status === 'finished')) return 'finished'
  return slots.some(status => status !== 'not_started') ? 'in_progress' : 'not_started'
}

const compact = (time: string) => time.slice(0, 5).replace(':', '')
/** Espacio que se deja al final del nombre para el sufijo ` (2)` de un nombre repetido. */
const SUFFIX_ROOM = 6

/**
 * Nombre de la carpeta de evidencia de un día: `<título> AAAA-MM-DD HHMM-HHMM` (del primer inicio al último fin, sin
 * dos puntos: no se admiten en nombres de carpeta). El título se limpia y se recorta para que todo quepa.
 */
export function evidenceFolderName(title: string, date: string, slots: readonly { start: string, end: string }[]): string {
  const start = slots.map(slot => slot.start).sort()[0] ?? '00:00'
  const end = slots.map(slot => slot.end).sort().at(-1) ?? '00:00'
  const tail = ` ${date} ${compact(start)}-${compact(end)}`
  const clean = title.replace(/[/\\:*?"<>|\u0000-\u001F]/g, '-').replace(/\s+/g, ' ').trim()
  return (clean.slice(0, FOLDER_NAME_MAX - SUFFIX_ROOM - tail.length).trim() || 'Evento') + tail
}

/** Nombre de la foto de evidencia de un turno: `turno-HHMM-HHMM.jpg`. */
export function evidenceFileName(slot: { start: string, end: string }): string {
  return `turno-${compact(slot.start)}-${compact(slot.end)}.jpg`
}

/** `?from&to`: dos fechas en orden que cubren como mucho `CALENDAR_MAX_RANGE_DAYS` días (ambas incluidas). */
export const calendarRangeQuery = object({ from: isoDate(), to: isoDate() }, (raw) => {
  const [from, to] = [parseIsoDate(raw.from), parseIsoDate(raw.to)]
  if (from === null || to === null) return null
  const days = (to - from) / DAY_MS + 1
  return days < 1 || days > CALENDAR_MAX_RANGE_DAYS ? { to: CALENDAR_MESSAGES.range } : null
})

/** Días por página en la búsqueda por título. */
export const WORK_DAY_SEARCH_PAGE = 20

/** `?q&cursor` de `GET /api/calendario/buscar`: el título contiene `q` (obligatorio), de cualquier fecha. */
export const workDaySearchQuery = object({
  q: str({ max: SEARCH_TEXT_MAX }),
  cursor: optional(str({ max: 500 })),
})
