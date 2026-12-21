// Esquema de Cloudy (Drizzle ORM).
import { relations, sql } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}

// ---------------------------------------------------------------- enums

export const userRole = pgEnum('user_role', ['admin', 'editor'])
export const userStatus = pgEnum('user_status', ['pending', 'active', 'disabled', 'removed'])
export const fileCategory = pgEnum('file_category', ['image', 'audio', 'video', 'presentation', 'document'])
export const fileOrigin = pgEnum('file_origin', ['team', 'guest'])
export const uploadStatus = pgEnum('upload_status', ['uploading', 'ready'])
export const submissionStatus = pgEnum('submission_status', ['pending', 'approved', 'rejected', 'expired'])
export const activityAction = pgEnum('activity_action', [
  'file.upload',
  'file.rename',
  'file.move',
  'file.trash',
  'file.restore',
  'file.purge',
  'folder.create',
  'folder.rename',
  'folder.move',
  'folder.trash',
  'folder.restore',
  'folder.purge',
  'trash.empty',
  'submission.approve',
  'submission.reject',
  'comment.admin_delete',
  'user.activate',
  'user.disable',
  'user.role_change',
  'user.remove',
  // Ya no se escriben (la lectura del texto de las imágenes y la solicitud de acceso de invitados se retiraron),
  // pero Postgres no borra valores de un enum y el registro de actividad antiguo los usa.
  'file.text_edit',
  'access.approve',
  'access.reject',
])

// ---------------------------------------------------------------- profiles

export const profiles = pgTable('profiles', {
  /** id de Neon Auth */
  userId: text('user_id').primaryKey(),
  /** copiado de la sesión; minúsculas */
  email: text('email').notNull().unique(),
  /** 1–80 caracteres */
  name: text('name').notNull(),
  /** null mientras `pending` */
  role: userRole('role'),
  status: userStatus('status').notNull().default('pending'),
  ...timestamps,
  approvedBy: text('approved_by').references((): AnyPgColumn => profiles.userId),
}, t => [
  // Lista de usuarios (pendientes primero, recientes primero) y conteo de pendientes del pulso.
  index('profiles_status_created_idx').on(t.status, t.createdAt),
])

// ---------------------------------------------------------------- folders

export const folders = pgTable('folders', {
  id: uuid('id').primaryKey().defaultRandom(),
  parentId: uuid('parent_id').references((): AnyPgColumn => folders.id, { onDelete: 'cascade' }),
  /** 1–120 car., sin / \ : * ? " < > | */
  name: text('name').notNull(),
  createdBy: text('created_by').notNull().references(() => profiles.userId),
  ...timestamps,
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: text('deleted_by').references(() => profiles.userId),
  trashRootId: uuid('trash_root_id'),
  /**
   * Carpeta que crea el sistema y vuelve a encontrar por esta clave (`'soundboard'`: el audio del panel de sonidos).
   * Es una carpeta normal: se puede renombrar, mover o mandar a la papelera; entonces se crea otra.
   */
  systemKey: text('system_key'),
}, t => [
  index('folders_parent_idx').on(t.parentId),
  index('folders_deleted_at_idx').on(t.deletedAt),
  index('folders_trash_root_idx').on(t.trashRootId),
  // Una sola carpeta viva por clave; la que está en la papelera no cuenta.
  uniqueIndex('folders_system_key_key').on(t.systemKey).where(sql`${t.systemKey} IS NOT NULL AND ${t.deletedAt} IS NULL`),
])

/**
 * Copia JPEG de vista previa `textsrc/<id>.jpg` de una HEIC **antigua** (solo Safari decodifica HEIC): misma columna
 * en `files` y `guest_submission_files`. Desde que las HEIC se convierten a JPEG en el navegador ya no se escribe;
 * queda para mostrar las HEIC subidas antes (`GET /api/files/:id/preview`) y para que la aprobación la pase al archivo
 * y la papelera, el rechazo y la limpieza diaria la borren con el original.
 */
const previewColumns = () => ({
  previewKey: text('preview_key'),
})

// ---------------------------------------------------------------- guest submissions

export const guestSubmissions = pgTable('guest_submissions', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** 1–80 car. */
  senderName: text('sender_name').notNull(),
  /** ≤ 500 car. */
  note: text('note'),
  status: submissionStatus('status').notNull().default('pending'),
  /** hash SHA-256 de IP + sal */
  senderKey: text('sender_key').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  /** Momento en que el invitado cerró la subida; el aviso en vivo se basa en esto, no en `created_at`. */
  completedAt: timestamp('completed_at', { withTimezone: true }),
  reviewedBy: text('reviewed_by').references(() => profiles.userId),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  targetFolderId: uuid('target_folder_id').references(() => folders.id, { onDelete: 'set null' }),
  /** ≤ 300 car. */
  rejectionReason: text('rejection_reason'),
}, t => [
  index('guest_submissions_status_created_idx').on(t.status, t.createdAt),
  // Página Peticiones (feature 007): aprobados por fecha de aprobación, con desempate por id.
  index('guest_submissions_status_reviewed_idx').on(t.status, t.reviewedAt, t.id),
])

export const guestSubmissionFiles = pgTable('guest_submission_files', {
  id: uuid('id').primaryKey().defaultRandom(),
  submissionId: uuid('submission_id').notNull().references(() => guestSubmissions.id, { onDelete: 'cascade' }),
  originalName: text('original_name').notNull(),
  extension: text('extension').notNull(),
  mimeType: text('mime_type').notNull(),
  category: fileCategory('category').notNull(),
  sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
  storageKey: text('storage_key').notNull().unique(),
  uploadStatus: uploadStatus('upload_status').notNull().default('uploading'),
  ...previewColumns(),
}, t => [
  index('guest_submission_files_submission_idx').on(t.submissionId),
])

// ---------------------------------------------------------------- files

export const files = pgTable('files', {
  id: uuid('id').primaryKey().defaultRandom(),
  folderId: uuid('folder_id').references(() => folders.id, { onDelete: 'cascade' }),
  /** nombre visible con extensión, 1–200 car. */
  name: text('name').notNull(),
  extension: text('extension').notNull(),
  mimeType: text('mime_type').notNull(),
  category: fileCategory('category').notNull(),
  /** 1–250 MiB para audio; 1–100 MiB para las demás categorías. */
  sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
  storageKey: text('storage_key').notNull().unique(),
  thumbKey: text('thumb_key'),
  uploadStatus: uploadStatus('upload_status').notNull().default('uploading'),
  origin: fileOrigin('origin').notNull(),
  uploadedBy: text('uploaded_by').references(() => profiles.userId),
  /** requerido si origin='guest' */
  guestName: text('guest_name'),
  submissionId: uuid('submission_id').references(() => guestSubmissions.id, { onDelete: 'set null' }),
  ...timestamps,
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: text('deleted_by').references(() => profiles.userId),
  trashRootId: uuid('trash_root_id'),
  ...previewColumns(),
}, t => [
  check('files_size_range', sql`${t.sizeBytes} BETWEEN 1 AND CASE WHEN ${t.category} = 'audio' THEN 262144000 ELSE 104857600 END`),
  index('files_folder_created_idx').on(t.folderId, t.createdAt.desc()),
  index('files_category_idx').on(t.category),
  index('files_deleted_at_idx').on(t.deletedAt),
  index('files_trash_root_idx').on(t.trashRootId),
  index('files_upload_status_created_idx').on(t.uploadStatus, t.createdAt),
  // La FK `submission_id` no tenía índice: lo usa el JOIN de Peticiones (feature 007) y la aprobación.
  index('files_submission_idx').on(t.submissionId).where(sql`${t.submissionId} IS NOT NULL`),
])

// ---------------------------------------------------------------- comments

export const comments = pgTable('comments', {
  id: uuid('id').primaryKey().defaultRandom(),
  fileId: uuid('file_id').notNull().references(() => files.id, { onDelete: 'cascade' }),
  authorId: text('author_id').notNull().references(() => profiles.userId),
  /** 1–2 000 car. tras trim */
  body: text('body').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  editedAt: timestamp('edited_at', { withTimezone: true }),
}, t => [
  index('comments_file_created_idx').on(t.fileId, t.createdAt),
])

// ---------------------------------------------------------------- activity log

export const activityLog = pgTable('activity_log', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  /** null = sistema (cron) */
  actorId: text('actor_id').references(() => profiles.userId),
  actorLabel: text('actor_label').notNull(),
  action: activityAction('action').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id'),
  targetLabel: text('target_label').notNull(),
  meta: jsonb('meta').$type<Record<string, unknown>>(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  index('activity_log_created_idx').on(t.createdAt.desc()),
  index('activity_log_actor_idx').on(t.actorId),
])

// ---------------------------------------------------------------- rate limits

export const rateLimits = pgTable('rate_limits', {
  key: text('key').notNull(),
  windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
  count: integer('count').notNull().default(0),
}, t => [
  primaryKey({ columns: [t.key, t.windowStart] }),
])

// ---------------------------------------------------------------- YouTube (feature 005, data-model.md)

/** Video conocido + historial compartido en la misma fila: `last_viewed_at` `NULL` = fuera del historial. */
export const youtubeVideos = pgTable('youtube_videos', {
  videoId: text('video_id').primaryKey(),
  /** 1–300 car. (se recorta al guardar) */
  title: text('title').notNull(),
  /** ≤ 200 car. */
  channel: text('channel'),
  /** `NULL` en vivo o desconocida; ≥ 0 */
  durationSeconds: integer('duration_seconds'),
  /** Solo `https://` */
  thumbnailUrl: text('thumbnail_url'),
  lastViewedAt: timestamp('last_viewed_at', { withTimezone: true }),
  lastViewedBy: text('last_viewed_by').references(() => profiles.userId),
  ...timestamps,
}, t => [
  index('youtube_videos_history_idx').on(t.lastViewedAt.desc(), t.videoId.desc()).where(sql`${t.lastViewedAt} IS NOT NULL`),
  check('youtube_videos_video_id_format', sql`${t.videoId} ~ '^[A-Za-z0-9_-]{11}$'`),
  check('youtube_videos_title_length', sql`char_length(${t.title}) BETWEEN 1 AND 300`),
  check('youtube_videos_channel_length', sql`${t.channel} IS NULL OR char_length(${t.channel}) <= 200`),
  check('youtube_videos_duration', sql`${t.durationSeconds} IS NULL OR ${t.durationSeconds} >= 0`),
  check('youtube_videos_thumbnail_https', sql`${t.thumbnailUrl} IS NULL OR ${t.thumbnailUrl} LIKE 'https://%'`),
  check('youtube_videos_last_viewed_pair', sql`(${t.lastViewedAt} IS NULL) = (${t.lastViewedBy} IS NULL)`),
])

/** Lista global del equipo; los nombres pueden repetirse. */
export const youtubePlaylists = pgTable('youtube_playlists', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** 1–80 car., sin espacios al borde */
  name: text('name').notNull(),
  createdBy: text('created_by').notNull().references(() => profiles.userId),
  ...timestamps,
}, t => [
  index('youtube_playlists_updated_idx').on(t.updatedAt.desc(), t.id),
  check('youtube_playlists_name_length', sql`char_length(${t.name}) BETWEEN 1 AND 80 AND ${t.name} = btrim(${t.name})`),
])

/** Un video una sola vez por lista (FR-018). Sin cascada al video: no se borra mientras una lista lo use. */
export const youtubePlaylistItems = pgTable('youtube_playlist_items', {
  playlistId: uuid('playlist_id').notNull().references(() => youtubePlaylists.id, { onDelete: 'cascade' }),
  videoId: text('video_id').notNull().references(() => youtubeVideos.videoId),
  addedBy: text('added_by').notNull().references(() => profiles.userId),
  addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  primaryKey({ columns: [t.playlistId, t.videoId] }),
  index('youtube_playlist_items_video_idx').on(t.videoId),
])

/**
 * Última descarga de cada video, compartida por el equipo (sección «Descargas» de /youtube). Una fila por video: bajar el
 * mismo video otra vez la actualiza, así la tabla crece como mucho al ritmo de los videos conocidos. Sin cascada: la
 * limpieza diaria no borra un video mientras tenga aquí su fila.
 */
export const youtubeDownloads = pgTable('youtube_downloads', {
  videoId: text('video_id').primaryKey().references(() => youtubeVideos.videoId),
  /** `mp4_720` | `mp4_1080` | `mp3` */
  format: text('format').notNull(),
  downloadedBy: text('downloaded_by').notNull().references(() => profiles.userId),
  downloadedAt: timestamp('downloaded_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  index('youtube_downloads_recent_idx').on(t.downloadedAt.desc(), t.videoId.desc()),
  check('youtube_downloads_format', sql`${t.format} IN ('mp4_720', 'mp4_1080', 'mp3')`),
])

// ---------------------------------------------------------------- Canciones (feature 006, data-model.md)

/** Canción conocida + historial compartido en la misma fila (`last_viewed_at` `NULL` = fuera del historial). */
export const songs = pgTable('songs', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** `https://letras.com/<artista>/<cancion>` normalizada (research D6). */
  sourceUrl: text('source_url').notNull(),
  /** 1–200 car. (se recorta al guardar) */
  title: text('title').notNull(),
  /** ≤ 200 car.; `NULL` si la página no lo indica */
  artist: text('artist'),
  /** Estrofas → líneas, sin vacías. Nunca HTML (research D5). */
  lyrics: jsonb('lyrics').$type<string[][]>().notNull(),
  lastViewedAt: timestamp('last_viewed_at', { withTimezone: true }),
  lastViewedBy: text('last_viewed_by').references(() => profiles.userId),
  ...timestamps,
}, t => [
  uniqueIndex('songs_source_url_key').on(t.sourceUrl),
  index('songs_history_idx').on(t.lastViewedAt.desc(), t.id.desc()).where(sql`${t.lastViewedAt} IS NOT NULL`),
  check('songs_source_url_format', sql`${t.sourceUrl} ~ '^https://letras\\.com/[a-z0-9-]+/[a-z0-9-]+$'`),
  check('songs_title_length', sql`char_length(${t.title}) BETWEEN 1 AND 200`),
  check('songs_artist_length', sql`${t.artist} IS NULL OR char_length(${t.artist}) <= 200`),
  check('songs_lyrics_array', sql`jsonb_typeof(${t.lyrics}) = 'array' AND jsonb_array_length(${t.lyrics}) >= 1`),
  check('songs_last_viewed_pair', sql`(${t.lastViewedAt} IS NULL) = (${t.lastViewedBy} IS NULL)`),
])

/** Colección global del equipo; los nombres pueden repetirse. */
export const songCollections = pgTable('song_collections', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** 1–80 car., sin espacios al borde */
  name: text('name').notNull(),
  createdBy: text('created_by').notNull().references(() => profiles.userId),
  ...timestamps,
}, t => [
  index('song_collections_updated_idx').on(t.updatedAt.desc(), t.id),
  check('song_collections_name_length', sql`char_length(${t.name}) BETWEEN 1 AND 80 AND ${t.name} = btrim(${t.name})`),
])

/** Una canción una sola vez por colección (FR-023). Sin cascada a la canción: no se borra mientras una colección la use. */
export const songCollectionItems = pgTable('song_collection_items', {
  collectionId: uuid('collection_id').notNull().references(() => songCollections.id, { onDelete: 'cascade' }),
  songId: uuid('song_id').notNull().references(() => songs.id),
  addedBy: text('added_by').notNull().references(() => profiles.userId),
  addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  primaryKey({ columns: [t.collectionId, t.songId] }),
  index('song_collection_items_song_idx').on(t.songId),
])

// ---------------------------------------------------------------- peticiones (feature 007, enmienda de historial)

/**
 * Generación (enmienda «Página de generación», 2026-11-15): todo lo que produce un clic en «Generar imágenes». Guarda los
 * grupos de peticiones en orden (uno por imagen, 1–4 ids cada uno), nunca su texto. Sin imágenes y con más de 30 días, la
 * limpieza diaria la borra.
 */
export const prayerGenerations = pgTable('prayer_generations', {
  id: uuid('id').primaryKey().defaultRandom(),
  createdBy: text('created_by').notNull().references(() => profiles.userId),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  /** `string[][]`: un grupo de ids de `files` por imagen, en el orden de la generación. */
  groups: jsonb('groups').$type<string[][]>().notNull(),
}, t => [
  index('prayer_generations_created_idx').on(t.createdAt.desc(), t.id.desc()),
  check('prayer_generations_groups_count', sql`jsonb_typeof(${t.groups}) = 'array' AND jsonb_array_length(${t.groups}) BETWEEN 1 AND 10`),
])

/**
 * Imagen de «peticiones del día» ya generada y guardada en el bucket. Guarda los ids de sus peticiones (para «Generar de
 * nuevo»), nunca su texto. Sin colección, la limpieza diaria la borra a los 30 días.
 */
export const prayerImages = pgTable('prayer_images', {
  id: uuid('id').primaryKey().defaultRandom(),
  storageKey: text('storage_key').notNull(),
  mediaType: text('media_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  /** 1–4 ids de `files` (sin FK: la petición puede ir a la papelera y la imagen sigue siendo válida). */
  fileIds: uuid('file_ids').array().notNull(),
  createdBy: text('created_by').notNull().references(() => profiles.userId),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  /** Generación de la que salió; `null` en las imágenes anteriores a la página de generación o si la generación se borró. */
  generationId: uuid('generation_id').references(() => prayerGenerations.id, { onDelete: 'set null' }),
}, t => [
  uniqueIndex('prayer_images_storage_key_key').on(t.storageKey),
  index('prayer_images_history_idx').on(t.createdAt.desc(), t.id.desc()),
  index('prayer_images_generation_idx').on(t.generationId).where(sql`${t.generationId} IS NOT NULL`),
  check('prayer_images_file_ids_count', sql`cardinality(${t.fileIds}) BETWEEN 1 AND 4`),
  check('prayer_images_size', sql`${t.sizeBytes} BETWEEN 1 AND 4000000`),
])

/**
 * Peticiones ya usadas (cambio `peticiones-usadas-y-regenerar`): una fila por foto que entró en una imagen guardada. La
 * lista de aprobadas las oculta; siguen siendo válidas para transcribir y regenerar. Borrar o purgar la imagen no las
 * devuelve. Se borra con su foto (FK en cascada): no necesita limpieza.
 */
export const prayerRequestUsage = pgTable('prayer_request_usage', {
  fileId: uuid('file_id').primaryKey().references(() => files.id, { onDelete: 'cascade' }),
  usedAt: timestamp('used_at', { withTimezone: true }).notNull().defaultNow(),
})

export const prayerTranscriptStatus = pgEnum('prayer_transcript_status', ['draft', 'verified'])
export const prayerTranscriptOrigin = pgEnum('prayer_transcript_origin', ['model', 'manual'])

/**
 * Texto de la foto de una petición (revisión antes de generar): una fila por foto, compartida por el equipo. Lo escribe el
 * modelo (`model`, borrador) o una persona (`manual`); solo una fila `verified` puede ir a una imagen. Un borrador del
 * modelo con texto vacío = no encontró texto. Se borra con su foto (FK en cascada): no necesita limpieza.
 */
export const prayerTranscripts = pgTable('prayer_transcripts', {
  fileId: uuid('file_id').primaryKey().references(() => files.id, { onDelete: 'cascade' }),
  /** Hasta 1000 caracteres (`PRAYER_TEXT_MAX_LENGTH`), texto plano. */
  text: text('text').notNull(),
  status: prayerTranscriptStatus('status').notNull().default('draft'),
  origin: prayerTranscriptOrigin('origin').notNull(),
  /** Ambos `null` mientras es borrador. */
  verifiedBy: text('verified_by').references(() => profiles.userId),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  updatedBy: text('updated_by').notNull().references(() => profiles.userId),
  ...timestamps,
}, t => [
  check('prayer_transcripts_text_length', sql`char_length(${t.text}) <= 1000`),
  check('prayer_transcripts_verified', sql`(${t.status} = 'verified') = (${t.verifiedAt} IS NOT NULL AND ${t.verifiedBy} IS NOT NULL) AND (${t.status} = 'draft' OR btrim(${t.text}) <> '')`),
])

/** Colección global del equipo de imágenes generadas; los nombres pueden repetirse. */
export const prayerImageCollections = pgTable('prayer_image_collections', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** 1–80 car., sin espacios al borde */
  name: text('name').notNull(),
  createdBy: text('created_by').notNull().references(() => profiles.userId),
  ...timestamps,
}, t => [
  index('prayer_image_collections_updated_idx').on(t.updatedAt.desc(), t.id),
  check('prayer_image_collections_name_length', sql`char_length(${t.name}) BETWEEN 1 AND 80 AND ${t.name} = btrim(${t.name})`),
])

/** Una imagen una sola vez por colección. Borrar la colección o la imagen borra el elemento. */
export const prayerImageCollectionItems = pgTable('prayer_image_collection_items', {
  collectionId: uuid('collection_id').notNull().references(() => prayerImageCollections.id, { onDelete: 'cascade' }),
  imageId: uuid('image_id').notNull().references(() => prayerImages.id, { onDelete: 'cascade' }),
  addedBy: text('added_by').notNull().references(() => profiles.userId),
  addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  primaryKey({ columns: [t.collectionId, t.imageId] }),
  index('prayer_image_collection_items_image_idx').on(t.imageId),
])

// ---------------------------------------------------------------- panel de sonidos (`/soundboard`)

/**
 * Efecto de sonido del panel. El audio es un archivo normal del drive (carpeta «Soundboard»); esta fila solo agrega lo
 * del panel. Mandar el archivo a la papelera lo oculta en todas partes; purgarlo borra el sonido por cascada.
 */
export const sounds = pgTable('sounds', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** 1–60 car., sin espacios al borde */
  name: text('name').notNull(),
  /** 1–40 car.; se reutiliza la escritura de una categoría existente (sin distinguir mayúsculas ni acentos) */
  category: text('category').notNull(),
  fileId: uuid('file_id').notNull().references(() => files.id, { onDelete: 'cascade' }),
  /** La informa el navegador (1 … 7 200 000 ms = 2 h); solo sirve para mostrar el tiempo y decidir si es «largo». */
  durationMs: integer('duration_ms').notNull(),
  createdBy: text('created_by').notNull().references(() => profiles.userId),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex('sounds_file_id_key').on(t.fileId),
  // Lista completa del panel en su orden (categoría, nombre, id).
  index('sounds_category_name_idx').on(t.category, t.name, t.id),
  check('sounds_name_length', sql`char_length(${t.name}) BETWEEN 1 AND 60 AND ${t.name} = btrim(${t.name})`),
  check('sounds_category_length', sql`char_length(${t.category}) BETWEEN 1 AND 40 AND ${t.category} = btrim(${t.category})`),
  check('sounds_duration', sql`${t.durationMs} BETWEEN 1 AND 7200000`),
])

/** Favoritos de cada persona: siguen a la cuenta en cualquier dispositivo. */
export const soundFavorites = pgTable('sound_favorites', {
  userId: text('user_id').notNull().references(() => profiles.userId),
  soundId: uuid('sound_id').notNull().references(() => sounds.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  primaryKey({ columns: [t.userId, t.soundId] }),
  index('sound_favorites_sound_idx').on(t.soundId),
])

/** Pack de sonidos del equipo; los nombres pueden repetirse. */
export const soundCollections = pgTable('sound_collections', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** 1–60 car., sin espacios al borde */
  name: text('name').notNull(),
  createdBy: text('created_by').notNull().references(() => profiles.userId),
  ...timestamps,
}, t => [
  index('sound_collections_updated_idx').on(t.updatedAt.desc(), t.id),
  check('sound_collections_name_length', sql`char_length(${t.name}) BETWEEN 1 AND 60 AND ${t.name} = btrim(${t.name})`),
])

/** Un sonido una sola vez por pack. Borrar el pack o el sonido borra el elemento. */
export const soundCollectionItems = pgTable('sound_collection_items', {
  collectionId: uuid('collection_id').notNull().references(() => soundCollections.id, { onDelete: 'cascade' }),
  soundId: uuid('sound_id').notNull().references(() => sounds.id, { onDelete: 'cascade' }),
  addedBy: text('added_by').notNull().references(() => profiles.userId),
  addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  primaryKey({ columns: [t.collectionId, t.soundId] }),
  index('sound_collection_items_sound_idx').on(t.soundId),
])

// ---------------------------------------------------------------- calendario de días de trabajo (`/calendario`)

export const workDayKind = pgEnum('work_day_kind', ['normal', 'special'])
export const workDayStatus = pgEnum('work_day_status', ['not_started', 'in_progress', 'finished'])

/**
 * Día de trabajo del equipo. `kind` no tiene valor por defecto: quien agenda lo elige siempre (nada se asume por el día
 * de la semana). Fecha y horas son «de pared», sin zona. Los días pasados quedan como historial.
 */
export const workDays = pgTable('work_days', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** 1–120 car.; es el texto que se ve en el calendario */
  title: text('title').notNull(),
  workDate: date('work_date', { mode: 'string' }).notNull(),
  kind: workDayKind('kind').notNull(),
  status: workDayStatus('status').notNull().default('not_started'),
  /** 1–80 car. */
  auditorium: text('auditorium').notNull().default('Skykids Auditorium'),
  createdBy: text('created_by').notNull().references(() => profiles.userId),
  /** Carpeta del drive con las fotos de evidencia del día; se crea al finalizar el primer turno. */
  evidenceFolderId: uuid('evidence_folder_id').references(() => folders.id, { onDelete: 'set null' }),
  ...timestamps,
}, t => [
  // Consulta por rango del calendario y de «Próximos días», en orden estable.
  index('work_days_date_idx').on(t.workDate, t.id),
  check('work_days_title_length', sql`char_length(${t.title}) BETWEEN 1 AND 120 AND ${t.title} = btrim(${t.title})`),
  check('work_days_auditorium_length', sql`char_length(${t.auditorium}) BETWEEN 1 AND 80 AND ${t.auditorium} = btrim(${t.auditorium})`),
])

/** Rango de hora de un día (1–6, sin cruzarse: lo valida el servidor). Cada rango es un evento del calendario. */
export const workDaySlots = pgTable('work_day_slots', {
  id: uuid('id').primaryKey().defaultRandom(),
  workDayId: uuid('work_day_id').notNull().references(() => workDays.id, { onDelete: 'cascade' }),
  startTime: time('start_time').notNull(),
  endTime: time('end_time').notNull(),
  /** Estado del turno. El del día (`work_days.status`) se deriva de sus turnos en el mismo lote que cada cambio. */
  status: workDayStatus('status').notNull().default('not_started'),
  /** Cuándo y quién lo finalizó; vacío en los turnos finalizados antes de exigir evidencia. */
  endedAt: timestamp('ended_at', { withTimezone: true }),
  endedBy: text('ended_by').references(() => profiles.userId),
  /** Foto de evidencia: un archivo normal del drive. */
  evidenceFileId: uuid('evidence_file_id').references(() => files.id, { onDelete: 'set null' }),
}, t => [
  index('work_day_slots_day_idx').on(t.workDayId, t.startTime),
  check('work_day_slots_order', sql`${t.endTime} > ${t.startTime}`),
])

/** Persona asignada a un día. Sin cascada al perfil: los perfiles no se borran (quedan `removed`). */
export const workDayMembers = pgTable('work_day_members', {
  workDayId: uuid('work_day_id').notNull().references(() => workDays.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => profiles.userId),
}, t => [
  primaryKey({ columns: [t.workDayId, t.userId] }),
  index('work_day_members_user_idx').on(t.userId),
])

/**
 * Material adjunto a un día: una referencia (no una copia) a una colección de canciones, una lista de YouTube, una
 * carpeta del drive o un pack de sonidos. Exactamente una de las cuatro. Borrar lo referido (o purgar la carpeta) elimina
 * el adjunto.
 */
export const workDayMaterials = pgTable('work_day_materials', {
  id: uuid('id').primaryKey().defaultRandom(),
  workDayId: uuid('work_day_id').notNull().references(() => workDays.id, { onDelete: 'cascade' }),
  songCollectionId: uuid('song_collection_id').references(() => songCollections.id, { onDelete: 'cascade' }),
  youtubePlaylistId: uuid('youtube_playlist_id').references(() => youtubePlaylists.id, { onDelete: 'cascade' }),
  folderId: uuid('folder_id').references(() => folders.id, { onDelete: 'cascade' }),
  soundCollectionId: uuid('sound_collection_id').references(() => soundCollections.id, { onDelete: 'cascade' }),
  addedBy: text('added_by').notNull().references(() => profiles.userId),
  addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  check('work_day_materials_one_ref', sql`num_nonnulls(${t.songCollectionId}, ${t.youtubePlaylistId}, ${t.folderId}, ${t.soundCollectionId}) = 1`),
  // Una misma colección, lista o carpeta solo una vez por día; el primero sirve también para leer los adjuntos de un día.
  uniqueIndex('work_day_materials_song_collection_key').on(t.workDayId, t.songCollectionId).where(sql`${t.songCollectionId} IS NOT NULL`),
  uniqueIndex('work_day_materials_youtube_playlist_key').on(t.workDayId, t.youtubePlaylistId).where(sql`${t.youtubePlaylistId} IS NOT NULL`),
  uniqueIndex('work_day_materials_folder_key').on(t.workDayId, t.folderId).where(sql`${t.folderId} IS NOT NULL`),
  uniqueIndex('work_day_materials_sound_collection_key').on(t.workDayId, t.soundCollectionId).where(sql`${t.soundCollectionId} IS NOT NULL`),
  // Las cascadas al borrar una colección, lista, carpeta o pack buscan por estas columnas.
  index('work_day_materials_song_collection_idx').on(t.songCollectionId),
  index('work_day_materials_youtube_playlist_idx').on(t.youtubePlaylistId),
  index('work_day_materials_folder_idx').on(t.folderId),
  index('work_day_materials_sound_collection_idx').on(t.soundCollectionId),
])

// ---------------------------------------------------------------- asistente (`/asistente`)

export const assistantMessageRole = pgEnum('assistant_message_role', ['user', 'assistant'])
export const assistantRating = pgEnum('assistant_rating', ['up', 'down'])

/**
 * Chat del asistente: privado de quien lo creó (toda consulta filtra por `user_id`). El id lo genera el navegador al
 * enviar el primer mensaje, así la dirección `/asistente/<id>` se conoce antes de la respuesta. `reply_started_at` es el
 * turno de respuesta: una sola respuesta a la vez por chat; caduca a los 130 s por si la función muere a medias.
 */
export const assistantThreads = pgTable('assistant_threads', {
  id: uuid('id').primaryKey(),
  userId: text('user_id').notNull().references(() => profiles.userId),
  /** 1–60 car., el primer mensaje acortado */
  title: text('title').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastMessageAt: timestamp('last_message_at', { withTimezone: true }).notNull().defaultNow(),
  replyStartedAt: timestamp('reply_started_at', { withTimezone: true }),
}, t => [
  // «Recientes» de cada persona, la actividad más reciente primero (keyset).
  index('assistant_threads_user_activity_idx').on(t.userId, t.lastMessageAt.desc(), t.id),
  // Limpieza diaria de los chats sin actividad.
  index('assistant_threads_activity_idx').on(t.lastMessageAt),
  check('assistant_threads_title_length', sql`char_length(${t.title}) BETWEEN 1 AND 60`),
])

/** Mensaje de un chat: las `parts` son las del `UIMessage` del AI SDK (texto, razonamiento, consultas). */
export const assistantMessages = pgTable('assistant_messages', {
  id: uuid('id').primaryKey(),
  threadId: uuid('thread_id').notNull().references(() => assistantThreads.id, { onDelete: 'cascade' }),
  role: assistantMessageRole('role').notNull(),
  webSearch: boolean('web_search').notNull().default(false),
  parts: jsonb('parts').notNull(),
  /** Orden dentro del chat, desde 1. */
  seq: integer('seq').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  // Lee un chat en orden y evita dos mensajes en la misma posición.
  uniqueIndex('assistant_messages_thread_seq_key').on(t.threadId, t.seq),
])

/** Valoración de una respuesta: una por persona y mensaje. Borrar el mensaje (o el chat) la borra. */
export const assistantFeedback = pgTable('assistant_feedback', {
  messageId: uuid('message_id').notNull().references(() => assistantMessages.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => profiles.userId),
  rating: assistantRating('rating').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  primaryKey({ columns: [t.messageId, t.userId] }),
])

// ---------------------------------------------------------------- relations

export const profilesRelations = relations(profiles, ({ many }) => ({
  folders: many(folders),
  files: many(files),
  comments: many(comments),
}))

export const foldersRelations = relations(folders, ({ one, many }) => ({
  parent: one(folders, { fields: [folders.parentId], references: [folders.id], relationName: 'folder_parent' }),
  children: many(folders, { relationName: 'folder_parent' }),
  files: many(files),
  creator: one(profiles, { fields: [folders.createdBy], references: [profiles.userId] }),
}))

export const filesRelations = relations(files, ({ one, many }) => ({
  folder: one(folders, { fields: [files.folderId], references: [folders.id] }),
  uploader: one(profiles, { fields: [files.uploadedBy], references: [profiles.userId] }),
  submission: one(guestSubmissions, { fields: [files.submissionId], references: [guestSubmissions.id] }),
  comments: many(comments),
}))

export const guestSubmissionsRelations = relations(guestSubmissions, ({ many }) => ({
  files: many(guestSubmissionFiles),
  approvedFiles: many(files),
}))

export const guestSubmissionFilesRelations = relations(guestSubmissionFiles, ({ one }) => ({
  submission: one(guestSubmissions, { fields: [guestSubmissionFiles.submissionId], references: [guestSubmissions.id] }),
}))

export const commentsRelations = relations(comments, ({ one }) => ({
  file: one(files, { fields: [comments.fileId], references: [files.id] }),
  author: one(profiles, { fields: [comments.authorId], references: [profiles.userId] }),
}))

export const activityLogRelations = relations(activityLog, ({ one }) => ({
  actor: one(profiles, { fields: [activityLog.actorId], references: [profiles.userId] }),
}))
