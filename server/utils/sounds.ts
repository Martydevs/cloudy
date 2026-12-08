// Panel de sonidos (`/soundboard`): todo el SQL de `sounds` y `sound_favorites` vive aquí (el de los packs, en
// `sound-collections.ts`); los endpoints no tocan drizzle (`architecture.spec.ts`). El audio es un archivo normal del
// drive en la carpeta «Soundboard»: un sonido solo se ve mientras su archivo está listo y fuera de la papelera, así que
// borrar un sonido es mandar su archivo a la papelera (se restaura desde Papelera y la purga lo borra por cascada).
import { randomUUID } from 'node:crypto'
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { createError } from 'h3'
import { SOUNDBOARD_FOLDER_KEY, SOUNDBOARD_FOLDER_NAME, SOUNDBOARD_MESSAGES, SOUND_INSTANT_MAX_BYTES, SOUND_MAX_BYTES, SOUND_MAX_COUNT } from '#shared/constants/soundboard'
import type { SoundErrorCode } from '#shared/constants/soundboard'
import type { Role } from '#shared/permissions'
import { can } from '#shared/permissions'
import type { Sound, SoundDetail, SoundTrashResult, SoundUploadDiscard } from '#shared/types/api'
import type { SoundInput } from '#shared/validation/soundboard'
import { isLongSound, resolveCategory } from '#shared/validation/soundboard'
import { files, folders, profiles, soundFavorites, sounds } from '../db/schema'
import type { Actor } from './activity'
import { activityInsert } from './activity'
import { retryOnUniqueViolation, takenNames, visibleFilesWhere } from './files'
import { withSuffix } from './naming'
import { toSongPerson } from './songs'
import { trashFileOps } from './trash'

type Me = Actor & { role: Role | null }

export function soundError(code: SoundErrorCode) {
  const message = code === 'soundboard_full' ? SOUNDBOARD_MESSAGES.soundboardFull : SOUNDBOARD_MESSAGES.soundInvalid
  return createError({ statusCode: 409, statusMessage: 'Conflict', message, data: { code } })
}

export function soundNotFound() {
  return createError({ statusCode: 404, statusMessage: 'No encontrado', message: SOUNDBOARD_MESSAGES.soundNotFound })
}

/** Un sonido se ve mientras su audio está listo y fuera de la papelera. */
const visibleSoundJoin = () => and(eq(files.id, sounds.fileId), visibleFilesWhere())

/** Sonidos visibles del equipo, contados en SQL (para el tope de `SOUND_MAX_COUNT`). */
const visibleSoundCountSql = (): SQL<number> => sql<number>`(
  SELECT count(*)::int FROM sounds s
  INNER JOIN files f ON f.id = s.file_id
  WHERE f.deleted_at IS NULL AND f.upload_status = 'ready'
)`

/** La carpeta «Soundboard» viva (0 o 1 fila). */
function soundboardFolderQuery() {
  return useDb()
    .select({ id: folders.id })
    .from(folders)
    .where(and(eq(folders.systemKey, SOUNDBOARD_FOLDER_KEY), isNull(folders.deletedAt)))
    .limit(1)
}

/**
 * La carpeta del drive donde se sube el audio. Se crea en la raíz la primera vez, o cuando la anterior está en la
 * papelera; si alguien ya tiene una carpeta «Soundboard» propia, la nueva lleva sufijo (` (2)`). Dos subidas a la vez
 * chocan con el índice único de `system_key` y la segunda encuentra la que creó la primera.
 */
export async function ensureSoundboardFolder(actor: Actor): Promise<{ folderId: string }> {
  const [existing] = await soundboardFolderQuery()
  if (existing) return { folderId: existing.id }
  const db = useDb()
  return retryOnUniqueViolation(async () => {
    const [again] = await soundboardFolderQuery()
    if (again) return { folderId: again.id }
    const id = randomUUID()
    const name = withSuffix(SOUNDBOARD_FOLDER_NAME, await takenNames('folder', null, SOUNDBOARD_FOLDER_NAME))
    await db.batch([
      db.insert(folders).values({ id, name, parentId: null, createdBy: actor.userId, systemKey: SOUNDBOARD_FOLDER_KEY }),
      activityInsert(actor, 'folder.create', { type: 'folder', id, label: name }),
    ])
    return { folderId: id }
  })
}

const soundColumns = (userId: string) => ({
  id: sounds.id,
  name: sounds.name,
  category: sounds.category,
  fileId: sounds.fileId,
  extension: files.extension,
  durationMs: sounds.durationMs,
  createdBy: sounds.createdBy,
  createdAt: sounds.createdAt,
  authorName: profiles.name,
  authorStatus: profiles.status,
  isFavorite: sql<boolean>`exists (select 1 from sound_favorites fav where fav.sound_id = ${sounds.id} and fav.user_id = ${userId})`,
})

export interface SoundRow {
  id: string
  name: string
  category: string
  fileId: string
  extension: string
  durationMs: number
  createdBy: string
  createdAt: Date
  authorName: string | null
  authorStatus: string | null
  isFavorite: boolean | null
}

export function toSound(row: SoundRow): Sound {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    fileId: row.fileId,
    extension: row.extension,
    durationMs: row.durationMs,
    author: toSongPerson(row.createdBy, row.authorName, row.authorStatus),
    isFavorite: !!row.isFavorite,
    createdAt: row.createdAt.toISOString(),
  }
}

/** Todos los sonidos visibles (como mucho `SOUND_MAX_COUNT`), por categoría y nombre, con los favoritos de quien pide. */
export function listSoundsQuery(userId: string) {
  return useDb()
    .select(soundColumns(userId))
    .from(sounds)
    .innerJoin(files, visibleSoundJoin())
    .leftJoin(profiles, eq(sounds.createdBy, profiles.userId))
    .orderBy(asc(sounds.category), asc(sounds.name), asc(sounds.id))
}

export async function listSounds(userId: string): Promise<Sound[]> {
  const rows = await listSoundsQuery(userId)
  return rows.map(toSound)
}

/** Un sonido visible con los datos de su archivo (0 o 1 fila), con el favorito de quien pide. */
export function soundDetailQuery(id: string, userId: string) {
  return useDb()
    .select({ ...soundColumns(userId), sizeBytes: files.sizeBytes, mimeType: files.mimeType, fileName: files.name })
    .from(sounds)
    .innerJoin(files, visibleSoundJoin())
    .leftJoin(profiles, eq(sounds.createdBy, profiles.userId))
    .where(eq(sounds.id, id))
    .limit(1)
}

/** La página de un sonido. 404 si no existe o su audio está en la papelera. */
export async function getSound(id: string, userId: string): Promise<SoundDetail> {
  const [row] = await soundDetailQuery(id, userId)
  if (!row) throw soundNotFound()
  return { ...toSound(row), sizeBytes: Number(row.sizeBytes), mimeType: row.mimeType, fileName: row.fileName }
}

/** El sonido visible que quien llama ya registró con ese archivo (0 o 1 fila): para que repetir el alta sea inofensivo. */
export function ownSoundByFileQuery(fileId: string, userId: string) {
  return useDb()
    .select(soundColumns(userId))
    .from(sounds)
    .innerJoin(files, visibleSoundJoin())
    .leftJoin(profiles, eq(sounds.createdBy, profiles.userId))
    .where(and(eq(sounds.fileId, fileId), eq(sounds.createdBy, userId)))
    .limit(1)
}

/**
 * Turno por archivo para el alta (`registerSound`) y el descarte (`discardSoundUpload`) del mismo audio: bloquea la fila
 * de `files` hasta que termine la transacción. Va **como primera sentencia del mismo `db.batch`** (una transacción
 * `READ COMMITTED`) que la sentencia que decide, nunca dentro de ella: una sentencia que espera un bloqueo sigue leyendo
 * con la foto que tomó al empezar, así que no vería lo que confirmó la transacción a la que esperó; la sentencia
 * siguiente toma una foto nueva, ya con el bloqueo en la mano. Sin esto las dos pasaban a la vez (el alta veía el archivo
 * fuera de la papelera, el descarte no veía ningún sonido) y quedaba un sonido registrado con su audio en la papelera.
 * `NO KEY UPDATE` es el bloqueo que ya toma el `UPDATE` del descarte: no estorba a las claves foráneas que apuntan al
 * archivo, y cada archivo tiene su fila (los demás no esperan). Un id que no existe no bloquea nada.
 */
function soundFileTurn(fileId: string) {
  return useDb().execute(sql`SELECT 1 FROM files WHERE id = ${fileId}::uuid FOR NO KEY UPDATE`)
}

/**
 * Registra un sonido cuyo audio ya se subió al drive. En una sola sentencia comprueba que el archivo esté listo, sea
 * audio de hasta `SOUND_MAX_BYTES` (250 MB; `SOUND_INSTANT_MAX_BYTES`, 10 MB, si se registra como efecto de hasta 30 s: la
 * duración la informa el navegador y un efecto se decodifica entero en cada equipo), esté en la carpeta «Soundboard» actual, lo haya subido quien registra y no sea ya otro sonido, y
 * que el equipo tenga menos de `SOUND_MAX_COUNT` sonidos. Esa sentencia va detrás del turno del archivo (`soundFileTurn`):
 * nunca se cruza con un descarte del mismo audio. Si no se escribió nada, una lectura dice por qué: `409
 * soundboard_full` o `409 sound_invalid`. La categoría reutiliza la escritura de una existente con la misma clave.
 *
 * **Repetir el alta es inofensivo**: si quien llama ya registró ese mismo archivo (la respuesta del primer intento se
 * perdió en la red y el navegador reintenta), se devuelve ese sonido tal como quedó guardado, sin escribir nada y antes de
 * mirar el tope. Sin esto el reintento recibía `sound_invalid` y el navegador mandaba a la papelera un audio ya registrado.
 */
export async function registerSound(input: SoundInput, actor: Actor & { status: string }): Promise<Sound> {
  const db = useDb()
  const existing = await db.select({ category: sounds.category }).from(sounds).groupBy(sounds.category)
  const category = resolveCategory(input.category, existing.map(row => row.category))
  const id = randomUUID()
  const maxBytes = isLongSound(input.durationMs) ? SOUND_MAX_BYTES : SOUND_INSTANT_MAX_BYTES
  // El turno del archivo y el alta, en ese orden y en la misma transacción (ver `soundFileTurn`).
  const [, result] = await db.batch([soundFileTurn(input.fileId), db.execute<{ id: string, created_at: string | Date, extension: string }>(sql`
    WITH inserted AS (
      INSERT INTO sounds (id, name, category, file_id, duration_ms, created_by)
      SELECT ${id}::uuid, ${input.name}::text, ${category}::text, ${input.fileId}::uuid, ${input.durationMs}::int, ${actor.userId}::text
      WHERE EXISTS (
        SELECT 1 FROM files f
        WHERE f.id = ${input.fileId}
          AND f.upload_status = 'ready' AND f.deleted_at IS NULL
          AND f.category = 'audio' AND f.size_bytes <= ${maxBytes}
          AND f.uploaded_by = ${actor.userId}
          AND f.folder_id = (SELECT id FROM folders WHERE system_key = ${SOUNDBOARD_FOLDER_KEY} AND deleted_at IS NULL LIMIT 1)
      )
      AND ${visibleSoundCountSql()} < ${SOUND_MAX_COUNT}
      ON CONFLICT (file_id) DO NOTHING
      RETURNING id, file_id, created_at
    )
    SELECT inserted.id, inserted.created_at, f.extension FROM inserted INNER JOIN files f ON f.id = inserted.file_id
  `)])
  const row = result.rows[0]
  if (!row) {
    const [same] = await ownSoundByFileQuery(input.fileId, actor.userId)
    if (same) return toSound(same)
    const counted = await db.execute<{ count: number | string }>(sql`SELECT ${visibleSoundCountSql()} AS count`)
    throw soundError(Number(counted.rows[0]?.count ?? 0) >= SOUND_MAX_COUNT ? 'soundboard_full' : 'sound_invalid')
  }
  return {
    id: row.id,
    name: input.name,
    category,
    fileId: input.fileId,
    extension: row.extension,
    durationMs: input.durationMs,
    author: toSongPerson(actor.userId, actor.name, actor.status),
    isFavorite: false,
    createdAt: new Date(row.created_at).toISOString(),
  }
}

/**
 * Descarta el audio de una subida que no llegó a ser sonido (la fila se quitó, el diálogo se cerró o el alta falló): lo
 * manda a la papelera **solo si ningún sonido lo usa**, en una sola sentencia que va detrás del turno del archivo
 * (`soundFileTurn`, el mismo del alta): un alta del mismo audio que iba delante ya está confirmada cuando esta decide, y
 * una que viene detrás ya encuentra el archivo en la papelera. El navegador no siempre sabe si el alta se
 * guardó (una respuesta perdida no es un fallo del servidor), así que nunca borra el archivo a ciegas: pregunta aquí.
 * Solo quien subió el archivo; uno ajeno, ya en la papelera o inexistente no cambia nada. `registered` dice si el archivo
 * es un sonido (el navegador entonces lo muestra en vez de darlo por perdido).
 */
export async function discardSoundUpload(fileId: string, actor: Actor): Promise<SoundUploadDiscard> {
  const db = useDb()
  const [, result] = await db.batch([soundFileTurn(fileId), db.execute<{ trashed: number | string, registered: boolean }>(sql`
    WITH trashed AS (
      UPDATE files SET deleted_at = now(), deleted_by = ${actor.userId}, trash_root_id = id
      WHERE id = ${fileId}::uuid AND deleted_at IS NULL AND upload_status = 'ready' AND uploaded_by = ${actor.userId}
        AND NOT EXISTS (SELECT 1 FROM sounds s WHERE s.file_id = files.id)
      RETURNING id, name
    ),
    activity AS (
      INSERT INTO activity_log (actor_id, actor_label, action, target_type, target_id, target_label)
      SELECT ${actor.userId}, ${actor.name}, 'file.trash', 'file', trashed.id::text, trashed.name FROM trashed
      RETURNING id
    )
    SELECT (SELECT count(*)::int FROM trashed) AS trashed,
           EXISTS (SELECT 1 FROM sounds s WHERE s.file_id = ${fileId}::uuid) AS registered
  `)])
  const row = result.rows[0]
  return { discarded: Number(row?.trashed ?? 0) > 0, registered: !!row?.registered }
}

/** Borrar un sonido: su autor o quien tiene `sounds.moderate` (admin). */
export function canDeleteSound(me: { userId: string, role: Role | null }, sound: { createdBy: string }): boolean {
  return sound.createdBy === me.userId || can(me.role, 'sounds.moderate')
}

/**
 * Manda a la papelera el audio de los sonidos que quien llama puede borrar, en un solo `db.batch` (o todo o nada). Los
 * ajenos (sin ser admin) y los que ya no están se saltan y se informan en `skipped`, sin fallar el resto. Las filas de
 * `sounds`, favoritos y packs se quedan: el sonido vuelve si se restaura el archivo, y la purga los borra por cascada.
 */
export async function trashSounds(ids: string[], me: Me): Promise<SoundTrashResult> {
  const db = useDb()
  const rows = await db
    .select({ id: sounds.id, createdBy: sounds.createdBy, fileId: files.id, fileName: files.name })
    .from(sounds)
    .innerJoin(files, visibleSoundJoin())
    .where(inArray(sounds.id, ids))
  const allowed = rows.filter(row => canDeleteSound(me, row))
  if (allowed.length > 0) {
    const queries = allowed.flatMap(row => trashFileOps({ id: row.fileId, name: row.fileName }, me))
    // `db.batch` pide una tupla no vacía; aquí la lista depende de la selección.
    await db.batch(queries as unknown as Parameters<typeof db.batch>[0])
  }
  const done = new Set(allowed.map(row => row.id))
  return { trashed: done.size, skipped: ids.filter(id => !done.has(id)) }
}

/** El sonido visible (0 o 1 fila), para componer en un `db.batch`. */
function visibleSoundQuery(id: string) {
  return useDb().select({ id: sounds.id }).from(sounds).innerJoin(files, visibleSoundJoin()).where(eq(sounds.id, id)).limit(1)
}

/** Marca un favorito de quien llama; repetirlo no cambia nada. 404 si el sonido ya no se ve. */
export async function setFavorite(soundId: string, userId: string): Promise<void> {
  const db = useDb()
  const [found] = await db.batch([
    visibleSoundQuery(soundId),
    // Sin la fila del sonido el `SELECT` no inserta nada (y la clave foránea nunca falla).
    db.execute(sql`
      INSERT INTO sound_favorites (user_id, sound_id)
      SELECT ${userId}::text, s.id FROM sounds s
      INNER JOIN files f ON f.id = s.file_id AND f.deleted_at IS NULL AND f.upload_status = 'ready'
      WHERE s.id = ${soundId}
      ON CONFLICT DO NOTHING
    `),
  ])
  if (found.length === 0) throw soundNotFound()
}

/** Quita un favorito de quien llama; si no estaba, no pasa nada. */
export async function clearFavorite(soundId: string, userId: string): Promise<void> {
  await useDb().delete(soundFavorites).where(and(eq(soundFavorites.userId, userId), eq(soundFavorites.soundId, soundId)))
}
