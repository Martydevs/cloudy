// Peticiones de oración (feature 007, data-model.md § Consulta, research D3–D4): imágenes de envíos de invitados aprobados,
// leídas de `files ⋈ guest_submissions`. Único lugar con SQL de la feature: una consulta por llamada (sin N+1) y sin las
// columnas de `files` que la tarjeta no usa.
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { createError } from 'h3'
import { PRAYER_PAGE_SIZE } from '#shared/constants/prayers'
import { uuid } from '#shared/validation/core'
import type { Paginated, PrayerRequest } from '#shared/types/api'
import type { PrayersDir } from '#shared/validation/prayers'
import { files, guestSubmissions, prayerRequestUsage } from '../db/schema'
import { decodeCursor, encodeCursor } from './pagination'

const ACCENTED = 'áéíóúüñ'
const PLAIN = 'aeiouun'

/**
 * La búsqueda en JS, igual que `translate(lower(…), 'áéíóúüñ', 'aeiouun')` en SQL, con `%`, `_` y `\` escapados para
 * `LIKE … ESCAPE '\'`.
 */
export function normalizeSearch(q: string): string {
  const lower = q.toLowerCase()
  let out = ''
  for (const char of lower) {
    const i = ACCENTED.indexOf(char)
    out += i === -1 ? char : PLAIN[i]
  }
  return out.replace(/[\\%_]/g, m => `\\${m}`)
}

// Postgres guarda microsegundos y el cursor viaja en milisegundos: orden y comparación usan la misma precisión.
const approvedKey = sql`date_trunc('milliseconds', ${guestSubmissions.reviewedAt})`

/** Peticiones visibles: imagen lista, fuera de la papelera, de un envío aprobado. */
const visible = () => and(
  eq(guestSubmissions.status, 'approved'),
  eq(files.category, 'image'),
  eq(files.uploadStatus, 'ready'),
  sql`${files.deletedAt} IS NULL`,
)

const columns = {
  id: files.id,
  name: files.name,
  senderName: guestSubmissions.senderName,
  note: guestSubmissions.note,
  sentAt: guestSubmissions.createdAt,
  approvedAt: guestSubmissions.reviewedAt,
}

export interface PrayerRow {
  id: string
  name: string
  senderName: string
  note: string | null
  sentAt: Date
  approvedAt: Date | null
}

const baseQuery = () => useDb()
  .select(columns)
  .from(files)
  .innerJoin(guestSubmissions, eq(guestSubmissions.id, files.submissionId))

export function toPrayerRequest(row: PrayerRow): PrayerRequest {
  return {
    id: row.id,
    name: row.name,
    senderName: row.senderName,
    note: row.note,
    sentAt: row.sentAt.toISOString(),
    // Aprobado ⇒ `reviewed_at` existe; el respaldo solo cubre datos viejos inconsistentes.
    approvedAt: (row.approvedAt ?? row.sentAt).toISOString(),
    previewUrl: `/api/files/${row.id}/content`,
  }
}

export interface PrayerListQuery {
  q?: string
  from?: string
  to?: string
  dir?: PrayersDir
  cursor?: string
}

/**
 * El cursor tal como lo escribe `encodeCursor` aquí: instante ISO exacto e id UUID. Uno manipulado responde 422 en vez de
 * llegar a Postgres como un cast inválido (500).
 */
export function decodePrayerCursor(cursor: string | undefined) {
  const after = decodeCursor(cursor)
  if (after && (Number.isNaN(Date.parse(after.v)) || new Date(after.v).toISOString() !== after.v || !uuid()(after.id).ok)) {
    throw createError({ statusCode: 422, statusMessage: 'Validation failed', data: { errors: { cursor: 'Cursor no válido' } } })
  }
  return after
}

/**
 * Página del listado (contracts/api.md § 1): keyset sobre `(reviewed_at en ms, id)`, 12 por página. Sin las peticiones ya
 * usadas en una imagen guardada (`prayer_request_usage`): solo la lista las oculta; `visible()` las sigue aceptando para
 * transcribir y regenerar.
 */
export async function listPrayerRequests({ q, from, to, dir = 'desc', cursor }: PrayerListQuery): Promise<Paginated<PrayerRequest>> {
  const after = decodePrayerCursor(cursor)
  const op = dir === 'asc' ? sql`>` : sql`<`
  const search = q?.trim()
  const conditions: (SQL | undefined)[] = [
    visible(),
    sql`NOT EXISTS (SELECT 1 FROM ${prayerRequestUsage} WHERE ${prayerRequestUsage.fileId} = ${files.id})`,
    from ? sql`${guestSubmissions.reviewedAt} >= ${from}::timestamptz` : undefined,
    to ? sql`${guestSubmissions.reviewedAt} < ${to}::timestamptz` : undefined,
    search
      ? sql`translate(lower(${guestSubmissions.senderName} || ' ' || coalesce(${guestSubmissions.note}, '')), ${ACCENTED}, ${PLAIN}) LIKE ${`%${normalizeSearch(search)}%`} ESCAPE '\\'`
      : undefined,
    after ? sql`(${approvedKey}, ${files.id}) ${op} (${after.v}::timestamptz, ${after.id}::uuid)` : undefined,
  ]
  const rows = await baseQuery()
    .where(and(...conditions))
    .orderBy(...(dir === 'asc' ? [asc(approvedKey), asc(files.id)] : [desc(approvedKey), desc(files.id)]))
    .limit(PRAYER_PAGE_SIZE + 1)

  const page = rows.slice(0, PRAYER_PAGE_SIZE)
  const last = page[page.length - 1]
  const nextCursor = rows.length > PRAYER_PAGE_SIZE && last?.approvedAt
    ? encodeCursor({ v: last.approvedAt.toISOString(), id: last.id })
    : null
  return { items: page.map(row => toPrayerRequest(row)), nextCursor }
}

/**
 * Las peticiones de una generación que siguen disponibles («Generar de nuevo»), usadas o no, para abrir la revisión. Una
 * sola consulta que lee los ids de los grupos en la misma sentencia (así corre en paralelo con la generación), en el orden
 * de las imágenes.
 */
export async function loadGenerationRequests(generationId: string): Promise<PrayerRequest[]> {
  const rows = await baseQuery()
    .where(and(
      visible(),
      sql`${files.id} IN (SELECT jsonb_array_elements_text(jsonb_array_elements(g.groups))::uuid FROM prayer_generations g WHERE g.id = ${generationId}::uuid)`,
    ))
    .orderBy(asc(guestSubmissions.reviewedAt), asc(guestSubmissions.createdAt), asc(files.id))
  return rows.map(row => toPrayerRequest(row))
}

/** La foto de una petición tal como la necesita la generación: nunca sale al navegador (no es parte de `PrayerRequest`). */
export interface PrayerPhoto {
  id: string
  storageKey: string
  /** Copia JPEG de las HEIC antiguas (`textsrc/<id>.jpg`); `null` en el resto. */
  previewKey: string | null
  mimeType: string
}

/**
 * Peticiones que pueden ir a una imagen ahora (FR-027): las mismas condiciones del listado, con lo justo para firmar su
 * foto. `found` va en el orden de las imágenes `(reviewed_at, sent_at, id)` ascendente; `missing` son los ids que ya no
 * están disponibles.
 */
export async function loadEligibleRequests(fileIds: string[]): Promise<{ found: PrayerPhoto[], missing: string[] }> {
  if (fileIds.length === 0) return { found: [], missing: [] }
  const found = await useDb()
    .select({ id: files.id, storageKey: files.storageKey, previewKey: files.previewKey, mimeType: files.mimeType })
    .from(files)
    .innerJoin(guestSubmissions, eq(guestSubmissions.id, files.submissionId))
    .where(and(
      visible(),
      inArray(files.id, fileIds),
    ))
    .orderBy(asc(guestSubmissions.reviewedAt), asc(guestSubmissions.createdAt), asc(files.id))
  const ids = new Set(found.map(r => r.id))
  return { found, missing: fileIds.filter(id => !ids.has(id)) }
}
