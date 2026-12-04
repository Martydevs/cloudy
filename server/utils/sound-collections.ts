// Packs de sonidos del equipo (`/soundboard`; misma forma que las colecciones de canciones). Todo el SQL de
// `sound_collections` y `sound_collection_items` vive aquí: los endpoints no tocan drizzle (`architecture.spec.ts`). La
// lista trae, en la misma sentencia, los ids de los sonidos visibles de cada pack (un pack tiene como mucho 100), así el
// navegador filtra `?pack=` sin otra petición. Renombrar o eliminar: su autor o quien tiene `sounds.moderate` (admin);
// agregar o quitar sonidos, cualquier persona del equipo. Eliminar un pack no borra sus sonidos.
import { randomUUID } from 'node:crypto'
import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm'
import { createError } from 'h3'
import { SOUNDBOARD_MESSAGES, SOUND_PACK_MAX_SOUNDS } from '#shared/constants/soundboard'
import type { Role } from '#shared/permissions'
import { can } from '#shared/permissions'
import type { SoundPack } from '#shared/types/api'
import { files, profiles, soundCollectionItems, soundCollections, sounds } from '../db/schema'
import type { Actor } from './activity'
import { visibleFilesWhere } from './files'
import { toSongPerson } from './songs'

type Me = Actor & { role: Role | null, status: string }

export function packNotFound() {
  return createError({ statusCode: 404, statusMessage: 'No encontrado', message: SOUNDBOARD_MESSAGES.packNotFound })
}

function packFull() {
  return createError({ statusCode: 409, statusMessage: 'Conflict', message: SOUNDBOARD_MESSAGES.packFull, data: { code: 'pack_full' } })
}

/**
 * Ids de los sonidos visibles de un pack, en el orden en que se agregaron, como JSON (llega como arreglo). Un sonido cuyo
 * audio está en la papelera no se muestra ni se cuenta.
 */
const packSoundIdsSql = () => sql<string[] | null>`(
  SELECT coalesce(json_agg(i.sound_id ORDER BY i.added_at, i.sound_id), '[]'::json)
  FROM sound_collection_items i
  INNER JOIN sounds s ON s.id = i.sound_id
  INNER JOIN files f ON f.id = s.file_id
  WHERE i.collection_id = ${soundCollections.id} AND f.deleted_at IS NULL AND f.upload_status = 'ready'
)`

const packColumns = {
  id: soundCollections.id,
  name: soundCollections.name,
  createdBy: soundCollections.createdBy,
  createdAt: soundCollections.createdAt,
  updatedAt: soundCollections.updatedAt,
  authorName: profiles.name,
  authorStatus: profiles.status,
  soundIds: packSoundIdsSql(),
}

export interface PackRow {
  id: string
  name: string
  createdBy: string
  createdAt: Date
  updatedAt: Date
  authorName: string | null
  authorStatus: string | null
  soundIds: string[] | string | null
}

/** El conductor puede devolver el JSON ya leído o como texto. */
function parseIds(value: PackRow['soundIds']): string[] {
  if (Array.isArray(value)) return value
  if (typeof value === 'string' && value) return JSON.parse(value) as string[]
  return []
}

export function toSoundPack(row: PackRow): SoundPack {
  const soundIds = parseIds(row.soundIds)
  return {
    id: row.id,
    name: row.name,
    author: toSongPerson(row.createdBy, row.authorName, row.authorStatus),
    itemCount: soundIds.length,
    soundIds,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

const packsQuery = () => useDb()
  .select(packColumns)
  .from(soundCollections)
  .leftJoin(profiles, eq(soundCollections.createdBy, profiles.userId))

/** Todos los packs (son decenas), el que cambió más reciente primero. */
export function listSoundPacksQuery() {
  return packsQuery().orderBy(desc(soundCollections.updatedAt), asc(soundCollections.id))
}

export async function listSoundPacks(): Promise<SoundPack[]> {
  return (await listSoundPacksQuery()).map(toSoundPack)
}

function packQuery(id: string) {
  return packsQuery().where(eq(soundCollections.id, id)).limit(1)
}

/** Renombrar o eliminar: su autor o quien tiene `sounds.moderate` (admin). */
export function canManageSoundPack(me: { userId: string, role: Role | null }, pack: { createdBy: string }): boolean {
  return pack.createdBy === me.userId || can(me.role, 'sounds.moderate')
}

/** El pack, si quien llama puede cambiarlo; si no, 403 (y 404 si no existe). */
async function getManagedPack(id: string, me: Me): Promise<PackRow> {
  const [row] = await packQuery(id)
  if (!row) throw packNotFound()
  if (!canManageSoundPack(me, row)) {
    throw createError({ statusCode: 403, statusMessage: 'Forbidden', message: SOUNDBOARD_MESSAGES.packForbidden })
  }
  return row
}

/** De `ids`, los sonidos que siguen visibles (en el orden pedido). */
async function visibleSoundIds(ids: string[]): Promise<string[]> {
  if (ids.length === 0) return []
  const rows = await useDb()
    .select({ id: sounds.id })
    .from(sounds)
    .innerJoin(files, and(eq(files.id, sounds.fileId), visibleFilesWhere()))
    .where(inArray(sounds.id, ids))
  const found = new Set(rows.map(row => row.id))
  return ids.filter(id => found.has(id))
}

/** Lo elegido desapareció entre la lectura y la escritura: la clave foránea falla y el lote entero se deshace. */
async function writeBatch(queries: unknown[]): Promise<void> {
  const db = useDb()
  try {
    // `db.batch` pide una tupla no vacía; aquí la lista depende de lo que se eligió.
    await db.batch(queries as unknown as Parameters<typeof db.batch>[0])
  }
  catch (error) {
    const code = (error as { code?: string }).code ?? (error as { cause?: { code?: string } }).cause?.code
    if (code === '23503') {
      throw createError({ statusCode: 409, statusMessage: 'Conflict', message: SOUNDBOARD_MESSAGES.soundsGone, data: { code: 'sounds_gone' } })
    }
    throw error
  }
}

/**
 * Crea un pack, si se pide ya con sonidos («Agregar a pack» → pack nuevo), en un solo lote. Los sonidos que ya no se ven
 * se omiten. Los nombres pueden repetirse.
 */
export async function createSoundPack(input: { name: string, soundIds: string[] }, me: Me): Promise<SoundPack> {
  const soundIds = await visibleSoundIds(input.soundIds)
  const db = useDb()
  const id = randomUUID()
  const now = new Date()
  await writeBatch([
    db.insert(soundCollections).values({ id, name: input.name, createdBy: me.userId, createdAt: now, updatedAt: now }),
    ...soundIds.length > 0
      ? [db.insert(soundCollectionItems).values(soundIds.map((soundId, index) => ({
          collectionId: id,
          soundId,
          addedBy: me.userId,
          // Un milisegundo por sonido: el pack conserva el orden de la selección.
          addedAt: new Date(now.getTime() + index),
        })))]
      : [],
  ])
  return {
    id,
    name: input.name,
    author: toSongPerson(me.userId, me.name, me.status),
    itemCount: soundIds.length,
    soundIds,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  }
}

export async function renameSoundPack(id: string, name: string, me: Me): Promise<SoundPack> {
  const row = await getManagedPack(id, me)
  const [updated] = await useDb()
    .update(soundCollections)
    .set({ name, updatedAt: sql`now()` })
    .where(eq(soundCollections.id, id))
    .returning({ updatedAt: soundCollections.updatedAt })
  if (!updated) throw packNotFound()
  return toSoundPack({ ...row, name, updatedAt: updated.updatedAt })
}

/** La cascada borra sus elementos y sus adjuntos del calendario; los sonidos se quedan. */
export async function deleteSoundPack(id: string, me: Me): Promise<void> {
  await getManagedPack(id, me)
  await useDb().delete(soundCollections).where(eq(soundCollections.id, id))
}

/**
 * Agrega sonidos a un pack sin duplicarlos (cualquier persona del equipo). Los que ya no se ven se omiten; si el pack
 * pasaría de `SOUND_PACK_MAX_SOUNDS` elementos, 409 sin agregar nada. El pack sube al inicio solo si cambió.
 */
export async function addSoundsToPack(id: string, soundIds: string[], me: Me): Promise<SoundPack> {
  const db = useDb()
  const [[pack], [current], existing] = await db.batch([
    packQuery(id),
    db.select({ total: count() }).from(soundCollectionItems).where(eq(soundCollectionItems.collectionId, id)),
    db.select({ soundId: soundCollectionItems.soundId })
      .from(soundCollectionItems)
      .where(and(eq(soundCollectionItems.collectionId, id), inArray(soundCollectionItems.soundId, soundIds))),
  ])
  if (!pack) throw packNotFound()
  const already = new Set(existing.map(row => row.soundId))
  const fresh = (await visibleSoundIds(soundIds)).filter(soundId => !already.has(soundId))
  if (Number(current?.total ?? 0) + fresh.length > SOUND_PACK_MAX_SOUNDS) throw packFull()
  if (fresh.length > 0) {
    const now = new Date()
    await writeBatch([
      db.insert(soundCollectionItems)
        .values(fresh.map((soundId, index) => ({ collectionId: id, soundId, addedBy: me.userId, addedAt: new Date(now.getTime() + index) })))
        .onConflictDoNothing(),
      db.update(soundCollections).set({ updatedAt: now }).where(eq(soundCollections.id, id)),
    ])
  }
  const [updated] = await packQuery(id)
  if (!updated) throw packNotFound()
  return toSoundPack(updated)
}

/** Quita un sonido de un pack (cualquier persona del equipo); si no estaba, no pasa nada. No toca el sonido. */
export async function removeSoundFromPack(id: string, soundId: string): Promise<void> {
  const db = useDb()
  const removed = await db
    .delete(soundCollectionItems)
    .where(and(eq(soundCollectionItems.collectionId, id), eq(soundCollectionItems.soundId, soundId)))
    .returning({ soundId: soundCollectionItems.soundId })
  if (removed.length > 0) await db.update(soundCollections).set({ updatedAt: sql`now()` }).where(eq(soundCollections.id, id))
}
