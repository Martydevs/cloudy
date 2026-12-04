// Días de trabajo del equipo (`/calendario`): todo el SQL de `work_days`, `work_day_slots` y `work_day_members` vive aquí
// (el del material, en `work-day-materials.ts`); los endpoints no tocan drizzle (`architecture.spec.ts`). Cada lectura es un
// solo `db.batch` sin N+1 y cada escritura otro: un día nunca queda a medias (sin rangos, o con parte de sus miembros).
// Cada rango (turno) tiene su estado; el del día (`work_days.status`) se deriva de sus turnos en el mismo lote que cada
// cambio (`dayStatusQuery`). El estado lo cambia solo quien está asignado al día, también si administra; finalizar un
// turno exige su foto de evidencia, un archivo normal del drive en la carpeta del día.
import { randomUUID } from 'node:crypto'
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, notInArray, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { createError } from 'h3'
import { CALENDAR_MESSAGES } from '#shared/constants/calendar'
import type { WorkSlotTargetStatus } from '#shared/constants/calendar'
import type { ActiveWorkDay, CalendarMember, WorkDay, WorkDayDetail, WorkDayMember, WorkDaySearchPage, WorkDaySlot, WorkDayStatus } from '#shared/types/api'
import type { SlotInput, WorkDayInput } from '#shared/validation/calendar'
import { WORK_DAY_SEARCH_PAGE, evidenceFileName, evidenceFolderName } from '#shared/validation/calendar'
import { files, folders, profiles, workDayMembers, workDays, workDaySlots } from '../db/schema'
import { activityInsert } from './activity'
import { retryOnUniqueViolation, takenNames, visibleFilesWhere } from './files'
import { withSuffix } from './naming'
import { decodeCursor, encodeCursor } from './pagination'
import { textMatch } from './search'
import type { ProfileRow } from './session'
import { toSongPerson } from './songs'
import {
  dayMaterialQueries,
  deleteMaterialsQuery,
  existingMaterialQueries,
  insertMaterialsQuery,
  materialCountSql,
  missingMaterials,
  toWorkDayMaterials,
} from './work-day-materials'

type DayRow = Pick<typeof workDays.$inferSelect, 'id' | 'title' | 'workDate' | 'kind' | 'status' | 'auditorium'> & {
  materialCount: number | string | null
}
interface SlotRow {
  id: string
  workDayId: string
  startTime: string
  endTime: string
  status: WorkDayStatus
  endedAt: Date | null
  /** De `files` (unión externa): vacíos si no hay foto o si ya no está visible en el drive. */
  evidenceFileId: string | null
  evidenceFileName: string | null
}
interface MemberRow { workDayId: string, userId: string, name: string | null, status: string | null }

const dayColumns = {
  id: workDays.id,
  title: workDays.title,
  workDate: workDays.workDate,
  kind: workDays.kind,
  status: workDays.status,
  auditorium: workDays.auditorium,
  materialCount: materialCountSql(),
}

const slotColumns = {
  id: workDaySlots.id,
  workDayId: workDaySlots.workDayId,
  startTime: workDaySlots.startTime,
  endTime: workDaySlots.endTime,
  status: workDaySlots.status,
  endedAt: workDaySlots.endedAt,
  evidenceFileId: files.id,
  evidenceFileName: files.name,
}

/** La foto de un turno solo cuenta si sigue visible en el drive (lista y fuera de la papelera). */
const evidenceJoin = () => and(eq(files.id, workDaySlots.evidenceFileId), visibleFilesWhere())

const memberColumns = {
  workDayId: workDayMembers.workDayId,
  userId: workDayMembers.userId,
  name: profiles.name,
  status: profiles.status,
}

/** Postgres devuelve `HH:MM:SS`; la interfaz trabaja con `HH:MM`. */
const hhmm = (time: string) => time.slice(0, 5)

function toSlot(row: SlotRow): WorkDaySlot {
  return {
    id: row.id,
    start: hhmm(row.startTime),
    end: hhmm(row.endTime),
    status: row.status,
    endedAt: row.endedAt ? row.endedAt.toISOString() : null,
    evidence: row.evidenceFileId && row.evidenceFileName ? { fileId: row.evidenceFileId, fileName: row.evidenceFileName } : null,
  }
}

function toMember(row: MemberRow): WorkDayMember {
  return toSongPerson(row.userId, row.name, row.status)
}

function toWorkDay(row: DayRow, slots: readonly SlotRow[], members: readonly MemberRow[]): WorkDay {
  return {
    id: row.id,
    title: row.title,
    date: row.workDate,
    kind: row.kind,
    status: row.status,
    auditorium: row.auditorium,
    slots: slots.filter(slot => slot.workDayId === row.id).map(toSlot),
    members: members.filter(member => member.workDayId === row.id).map(toMember),
    materialCount: Number(row.materialCount ?? 0),
  }
}

export function workDayNotFound() {
  return createError({ statusCode: 404, statusMessage: 'No encontrado', message: CALENDAR_MESSAGES.notFound })
}

function notAssigned() {
  return createError({ statusCode: 403, statusMessage: 'Forbidden', message: CALENDAR_MESSAGES.notAssigned, data: { code: 'not_assigned' } })
}

function evidenceError(code: 'evidence_required' | 'evidence_invalid') {
  const message = code === 'evidence_required' ? CALENDAR_MESSAGES.evidenceRequired : CALENDAR_MESSAGES.evidenceInvalid
  return createError({ statusCode: 409, statusMessage: 'Conflict', message, data: { code } })
}

function unavailable(code: 'member_unavailable' | 'material_unavailable', ids: string[]) {
  const message = code === 'member_unavailable' ? CALENDAR_MESSAGES.memberUnavailable : CALENDAR_MESSAGES.materialUnavailable
  return createError({ statusCode: 409, statusMessage: 'Conflict', message, data: { code, ids } })
}

/** Días de un rango de fechas (ambas incluidas) con sus rangos, miembros y cantidad de adjuntos: un viaje, tres consultas. */
export async function listWorkDays(from: string, to: string): Promise<WorkDay[]> {
  const db = useDb()
  const inRange = and(gte(workDays.workDate, from), lte(workDays.workDate, to))
  const [days, slots, members] = await db.batch([
    db.select(dayColumns).from(workDays).where(inRange).orderBy(asc(workDays.workDate), asc(workDays.id)),
    db.select(slotColumns)
      .from(workDaySlots)
      .innerJoin(workDays, eq(workDaySlots.workDayId, workDays.id))
      .leftJoin(files, evidenceJoin())
      .where(inRange)
      .orderBy(asc(workDaySlots.startTime), asc(workDaySlots.id)),
    db.select(memberColumns)
      .from(workDayMembers)
      .innerJoin(workDays, eq(workDayMembers.workDayId, workDays.id))
      .leftJoin(profiles, eq(workDayMembers.userId, profiles.userId))
      .where(inRange)
      .orderBy(asc(sql`lower(${profiles.name})`), asc(workDayMembers.userId)),
  ])
  return days.map(day => toWorkDay(day, slots, members))
}

/**
 * Días cuyo título contiene `q`, de cualquier fecha, del más reciente al más antiguo (change `search-redesign`). Keyset
 * sobre `(work_date DESC, id DESC)`; el índice trigram de `work_days.title` (migración 0018) sostiene el filtro.
 */
export async function searchWorkDays(q: string, cursor?: string): Promise<WorkDaySearchPage> {
  const after = decodeCursor(cursor)
  const rows = await useDb()
    .select({ id: workDays.id, title: workDays.title, workDate: workDays.workDate, kind: workDays.kind, status: workDays.status })
    .from(workDays)
    .where(and(
      textMatch(q, [workDays.title]),
      after ? sql`(${workDays.workDate}, ${workDays.id}) < (${after.v}::date, ${after.id}::uuid)` : undefined,
    ))
    .orderBy(desc(workDays.workDate), desc(workDays.id))
    .limit(WORK_DAY_SEARCH_PAGE)
  const last = rows[rows.length - 1]
  return {
    items: rows.map(row => ({ id: row.id, title: row.title, date: row.workDate, kind: row.kind, status: row.status })),
    nextCursor: rows.length === WORK_DAY_SEARCH_PAGE && last ? encodeCursor({ v: last.workDate, id: last.id }) : null,
  }
}

/** El día con su material resuelto (nombres actuales y hasta 50 elementos por adjunto), en un solo viaje. */
export async function getWorkDayDetail(id: string): Promise<WorkDayDetail> {
  const db = useDb()
  const [[day], slots, members, ...material] = await db.batch([
    db.select({
      ...dayColumns,
      createdBy: workDays.createdBy,
      createdAt: workDays.createdAt,
      updatedAt: workDays.updatedAt,
      authorName: profiles.name,
      authorStatus: profiles.status,
    })
      .from(workDays)
      .leftJoin(profiles, eq(workDays.createdBy, profiles.userId))
      .where(eq(workDays.id, id))
      .limit(1),
    db.select(slotColumns)
      .from(workDaySlots)
      .leftJoin(files, evidenceJoin())
      .where(eq(workDaySlots.workDayId, id))
      .orderBy(asc(workDaySlots.startTime), asc(workDaySlots.id)),
    db.select(memberColumns)
      .from(workDayMembers)
      .leftJoin(profiles, eq(workDayMembers.userId, profiles.userId))
      .where(eq(workDayMembers.workDayId, id))
      .orderBy(asc(sql`lower(${profiles.name})`), asc(workDayMembers.userId)),
    ...dayMaterialQueries(id),
  ])
  if (!day) throw workDayNotFound()
  return {
    ...toWorkDay(day, slots, members),
    materials: toWorkDayMaterials(...material),
    createdBy: toSongPerson(day.createdBy, day.authorName, day.authorStatus),
    createdAt: day.createdAt.toISOString(),
    updatedAt: day.updatedAt.toISOString(),
  }
}

/**
 * Antes de escribir: las cuentas elegidas que siguen activas, lo que sigue existiendo del material y, al editar, el día,
 * sus miembros actuales (alguien ya asignado puede seguir aunque su cuenta se haya desactivado) y sus rangos. Un viaje.
 * Devuelve los ids de los rangos que el día tiene ahora.
 */
async function checkReferences(input: WorkDayInput, editingId?: string): Promise<Set<string>> {
  const db = useDb()
  const [activeMembers, currentDay, currentMembers, currentSlots, ...found] = await db.batch([
    db.select({ id: profiles.userId })
      .from(profiles)
      .where(and(inArray(profiles.userId, input.memberIds), eq(profiles.status, 'active'), isNotNull(profiles.role))),
    db.select({ id: workDays.id }).from(workDays).where(editingId ? eq(workDays.id, editingId) : sql`false`).limit(1),
    db.select({ id: workDayMembers.userId }).from(workDayMembers).where(editingId ? eq(workDayMembers.workDayId, editingId) : sql`false`),
    db.select({ id: workDaySlots.id }).from(workDaySlots).where(editingId ? eq(workDaySlots.workDayId, editingId) : sql`false`),
    ...existingMaterialQueries(input),
  ])
  if (editingId && currentDay.length === 0) throw workDayNotFound()

  const allowed = new Set([...activeMembers, ...currentMembers].map(row => row.id))
  const goneMembers = input.memberIds.filter(id => !allowed.has(id))
  if (goneMembers.length > 0) throw unavailable('member_unavailable', goneMembers)

  const goneMaterials = missingMaterials(input, found)
  if (goneMaterials.length > 0) throw unavailable('material_unavailable', goneMaterials)
  return new Set(currentSlots.map(row => row.id))
}

/**
 * Deja el estado del día como lo dicen sus turnos: todos finalizados → finalizado; alguno empezado → en proceso; ninguno
 * → sin iniciar. Va al final del mismo lote que cambia los turnos. El día exterior se nombra completo en crudo (dentro de
 * un `UPDATE`, drizzle imprime la columna como `"id"` a secas y se resolvería contra la tabla de la subconsulta).
 */
function dayStatusQuery(id: string, now: Date) {
  const day = sql.raw('"work_days"."id"')
  return useDb()
    .update(workDays)
    .set({
      status: sql`(select (case when count(*) > 0 and bool_and(s.status = 'finished') then 'finished' when bool_or(s.status <> 'not_started') then 'in_progress' else 'not_started' end)::work_day_status from work_day_slots s where s.work_day_id = ${day})`,
      updatedAt: now,
    })
    .where(eq(workDays.id, id))
}

/** La persona está asignada al día: va dentro del mismo `UPDATE`, así no hay carrera entre comprobar y escribir. */
function assignedSql(dayId: string, userId: string): SQL {
  return sql`exists (select 1 from work_day_members m where m.work_day_id = ${dayId} and m.user_id = ${userId})`
}

/**
 * No se escribió nada: una lectura dice por qué. 404 si el día (o el turno) ya no existe y 403 `not_assigned` si la
 * persona no está asignada. Si todo eso está bien, vuelve sin lanzar.
 */
async function explainRefusal(dayId: string, userId: string, slotId?: string): Promise<void> {
  const db = useDb()
  const [day, slot, member] = await db.batch([
    db.select({ id: workDays.id }).from(workDays).where(eq(workDays.id, dayId)).limit(1),
    db.select({ id: workDaySlots.id })
      .from(workDaySlots)
      .where(slotId ? and(eq(workDaySlots.id, slotId), eq(workDaySlots.workDayId, dayId)) : eq(workDaySlots.workDayId, dayId))
      .limit(1),
    db.select({ id: workDayMembers.userId })
      .from(workDayMembers)
      .where(and(eq(workDayMembers.workDayId, dayId), eq(workDayMembers.userId, userId)))
      .limit(1),
  ])
  if (day.length === 0 || slot.length === 0) throw workDayNotFound()
  if (member.length === 0) throw notAssigned()
}

/** Lo elegido se borró entre la comprobación y la escritura: la clave foránea falla y el lote entero se deshace. */
async function writeBatch(queries: unknown[]): Promise<void> {
  const db = useDb()
  try {
    // `db.batch` pide una tupla no vacía; aquí la lista depende de lo que se eligió.
    await db.batch(queries as unknown as Parameters<typeof db.batch>[0])
  }
  catch (error) {
    const code = (error as { code?: string }).code ?? (error as { cause?: { code?: string } }).cause?.code
    if (code === '23503') throw unavailable('material_unavailable', [])
    throw error
  }
}

/** Los rangos de `slots` nacen «Sin iniciar». */
function childInserts(id: string, input: WorkDayInput, slots: readonly SlotInput[], userId: string, now: Date): unknown[] {
  const db = useDb()
  return [
    slots.length > 0 ? db.insert(workDaySlots).values(slots.map(slot => ({ workDayId: id, startTime: slot.start, endTime: slot.end }))) : null,
    input.memberIds.length > 0 ? db.insert(workDayMembers).values(input.memberIds.map(memberId => ({ workDayId: id, userId: memberId }))) : null,
    insertMaterialsQuery(id, input, userId, now),
  ].filter(query => query !== null)
}

/** Crea el día («Sin iniciar») con sus rangos, miembros y adjuntos en un solo lote. Devuelve su id. */
export async function createWorkDay(input: WorkDayInput, me: Pick<ProfileRow, 'userId'>): Promise<string> {
  await checkReferences(input)
  const id = randomUUID()
  const now = new Date()
  await writeBatch([
    useDb().insert(workDays).values({
      id,
      title: input.title,
      workDate: input.date,
      kind: input.kind,
      auditorium: input.auditorium,
      createdBy: me.userId,
      createdAt: now,
      updatedAt: now,
    }),
    ...childInserts(id, input, input.slots, me.userId, now),
  ])
  return id
}

/**
 * Guarda los datos del día y reemplaza sus miembros y adjuntos en un solo lote (404 si ya no existe). Los rangos se
 * conservan por `id`: el que sigue en la lista mantiene su estado y su foto (solo cambian sus horas), el que no trae id
 * (o trae uno que ya no es del día) nace «Sin iniciar» y el que falta se borra. Las fotos se quedan en su carpeta del
 * drive: aquí no se borra ningún archivo. Al final el estado del día se vuelve a derivar.
 */
export async function updateWorkDay(id: string, input: WorkDayInput, me: Pick<ProfileRow, 'userId'>): Promise<void> {
  const current = await checkReferences(input, id)
  const db = useDb()
  const now = new Date()
  const kept = input.slots.filter(slot => slot.id && current.has(slot.id))
  const added = input.slots.filter(slot => !kept.includes(slot))
  const keptIds = kept.map(slot => slot.id!)
  await writeBatch([
    db.update(workDays)
      .set({ title: input.title, workDate: input.date, kind: input.kind, auditorium: input.auditorium, updatedAt: now })
      .where(eq(workDays.id, id)),
    db.delete(workDaySlots).where(keptIds.length > 0 ? and(eq(workDaySlots.workDayId, id), notInArray(workDaySlots.id, keptIds)) : eq(workDaySlots.workDayId, id)),
    ...kept.map(slot => db.update(workDaySlots)
      .set({ startTime: slot.start, endTime: slot.end })
      .where(and(eq(workDaySlots.id, slot.id!), eq(workDaySlots.workDayId, id)))),
    db.delete(workDayMembers).where(eq(workDayMembers.workDayId, id)),
    deleteMaterialsQuery(id),
    ...childInserts(id, input, added, me.userId, now),
    dayStatusQuery(id, now),
  ])
}

/**
 * Cambia el estado de un turno. Solo quien está asignado al día (también si administra): la condición va en el mismo
 * `UPDATE`. Finalizar exige la foto (`409 evidence_required`), que tiene que ser una imagen lista y visible, estar en la
 * carpeta de evidencia de este día, haberla subido quien finaliza y no ser ya la foto de otro turno
 * (`409 evidence_invalid`). Volver a «En proceso» conserva la foto hasta que otra la reemplace. El estado del día se
 * deriva en el mismo lote.
 */
export async function setWorkSlotStatus(
  dayId: string,
  slotId: string,
  input: { status: WorkSlotTargetStatus, fileId?: string },
  actor: Pick<ProfileRow, 'userId'>,
): Promise<void> {
  const finishing = input.status === 'finished'
  if (finishing && !input.fileId) throw evidenceError('evidence_required')
  const db = useDb()
  const now = new Date()
  const conditions = [eq(workDaySlots.id, slotId), eq(workDaySlots.workDayId, dayId), assignedSql(dayId, actor.userId)]
  if (finishing) {
    conditions.push(
      sql`exists (select 1 from files f inner join work_days d on d.evidence_folder_id = f.folder_id where d.id = ${dayId} and f.id = ${input.fileId} and f.upload_status = 'ready' and f.deleted_at is null and f.category = 'image' and f.uploaded_by = ${actor.userId})`,
      sql`not exists (select 1 from work_day_slots o where o.evidence_file_id = ${input.fileId} and o.id <> ${slotId})`,
    )
  }
  const [rows] = await db.batch([
    db.update(workDaySlots)
      .set(finishing
        ? { status: 'finished', endedAt: now, endedBy: actor.userId, evidenceFileId: input.fileId }
        : { status: 'in_progress', endedAt: null, endedBy: null })
      .where(and(...conditions))
      .returning({ id: workDaySlots.id }),
    dayStatusQuery(dayId, now),
  ])
  if (rows.length > 0) return
  await explainRefusal(dayId, actor.userId, slotId)
  // El día, el turno y la asignación están bien: lo que no sirvió fue la foto.
  throw finishing ? evidenceError('evidence_invalid') : workDayNotFound()
}

/**
 * Pone «En proceso» todos los turnos del día que siguen sin iniciar (lo usa el formulario de edición). Solo quien está
 * asignado; si no había turnos por iniciar no pasa nada.
 */
export async function startWorkDay(dayId: string, actor: Pick<ProfileRow, 'userId'>): Promise<void> {
  const db = useDb()
  const now = new Date()
  const [rows] = await db.batch([
    db.update(workDaySlots)
      .set({ status: 'in_progress' })
      .where(and(eq(workDaySlots.workDayId, dayId), eq(workDaySlots.status, 'not_started'), assignedSql(dayId, actor.userId)))
      .returning({ id: workDaySlots.id }),
    dayStatusQuery(dayId, now),
  ])
  if (rows.length === 0) await explainRefusal(dayId, actor.userId)
}

/** Finalizar con foto se hace turno por turno: el día entero no se finaliza de un golpe. */
export function dayFinishRefused() {
  return evidenceError('evidence_required')
}

/**
 * La carpeta del drive donde va la foto de un turno, y el nombre de esa foto. Solo para quien está asignado al día. La
 * carpeta es una por día, se crea la primera vez (en la raíz, `<título> AAAA-MM-DD HHMM-HHMM`, con sufijo si el nombre ya
 * existe) y es una carpeta normal: si la mandaron a la papelera o la borraron, se crea otra.
 */
export async function ensureEvidenceFolder(
  dayId: string,
  slotId: string,
  actor: Pick<ProfileRow, 'userId' | 'name'>,
): Promise<{ folderId: string, fileName: string }> {
  const db = useDb()
  const [[day], slots, member] = await db.batch([
    db.select({ title: workDays.title, workDate: workDays.workDate, folderId: folders.id })
      .from(workDays)
      .leftJoin(folders, and(eq(folders.id, workDays.evidenceFolderId), isNull(folders.deletedAt)))
      .where(eq(workDays.id, dayId))
      .limit(1),
    db.select({ id: workDaySlots.id, startTime: workDaySlots.startTime, endTime: workDaySlots.endTime }).from(workDaySlots).where(eq(workDaySlots.workDayId, dayId)),
    db.select({ id: workDayMembers.userId })
      .from(workDayMembers)
      .where(and(eq(workDayMembers.workDayId, dayId), eq(workDayMembers.userId, actor.userId)))
      .limit(1),
  ])
  const ranges = slots.map(slot => ({ id: slot.id, start: hhmm(slot.startTime), end: hhmm(slot.endTime) }))
  const slot = ranges.find(range => range.id === slotId)
  if (!day || !slot) throw workDayNotFound()
  if (member.length === 0) throw notAssigned()

  const fileName = evidenceFileName(slot)
  if (day.folderId) return { folderId: day.folderId, fileName }

  const name = evidenceFolderName(day.title, day.workDate, ranges)
  const folderId = randomUUID()
  await retryOnUniqueViolation(async () => {
    const finalName = withSuffix(name, await takenNames('folder', null, name))
    await db.batch([
      db.insert(folders).values({ id: folderId, name: finalName, parentId: null, createdBy: actor.userId }),
      activityInsert(actor, 'folder.create', { type: 'folder', id: folderId, label: finalName }),
      db.update(workDays).set({ evidenceFolderId: folderId }).where(eq(workDays.id, dayId)),
    ])
  })
  return { folderId, fileName }
}

/**
 * Los días de `today` que están «En proceso», para el aviso «Día activo» del pulso: una consulta para componer en su
 * `db.batch`. Sin nombres ni fotos.
 */
export function activeWorkDaysQuery(today: string) {
  const day = sql.raw('"work_days"."id"')
  return useDb()
    .select({
      id: workDays.id,
      title: workDays.title,
      auditorium: workDays.auditorium,
      date: workDays.workDate,
      finishedSlots: sql<number>`(select count(*)::int from work_day_slots s where s.work_day_id = ${day} and s.status = 'finished')`,
      totalSlots: sql<number>`(select count(*)::int from work_day_slots s where s.work_day_id = ${day})`,
    })
    .from(workDays)
    .where(and(eq(workDays.workDate, today), eq(workDays.status, 'in_progress')))
    .orderBy(asc(workDays.title), asc(workDays.id))
}

export function toActiveWorkDays(rows: readonly (Omit<ActiveWorkDay, 'finishedSlots' | 'totalSlots'> & { finishedSlots: number | string | null, totalSlots: number | string | null })[]): ActiveWorkDay[] {
  return rows.map(row => ({ ...row, finishedSlots: Number(row.finishedSlots ?? 0), totalSlots: Number(row.totalSlots ?? 0) }))
}

/** Borra el día; sus rangos, miembros y adjuntos se van por cascada. */
export async function deleteWorkDay(id: string): Promise<void> {
  const rows = await useDb().delete(workDays).where(eq(workDays.id, id)).returning({ id: workDays.id })
  if (rows.length === 0) throw workDayNotFound()
}

/** Cuentas activas que se pueden asignar a un día. */
export async function listCalendarMembers(): Promise<CalendarMember[]> {
  const rows = await useDb()
    .select({ id: profiles.userId, name: profiles.name, role: profiles.role })
    .from(profiles)
    .where(and(eq(profiles.status, 'active'), isNotNull(profiles.role)))
    .orderBy(asc(sql`lower(${profiles.name})`), asc(profiles.userId))
  return rows.map(row => ({ id: row.id, name: row.name, role: row.role! }))
}
