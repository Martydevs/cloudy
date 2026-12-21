// DTOs del contrato HTTP.
import type { FileCategory } from '../constants/files'
import type { Role } from '../permissions'
import type { YoutubeBlockReason, YoutubeFormat } from '../constants/youtube'
import type { SongPresentationItemError } from '../constants/songs'
import type { WorkDayKind, WorkDayMaterialType, WorkDayStatus } from '../constants/calendar'
import type { AssistantRatingValue } from '../constants/assistant'

export type UserStatus = 'pending' | 'active' | 'disabled' | 'removed'
export type FileOrigin = 'team' | 'guest'
export type SubmissionStatus = 'pending' | 'approved' | 'rejected' | 'expired'

export interface AuthUser {
  id: string
  email: string
  name: string
}

export interface Profile {
  userId: string
  email: string
  name: string
  role: Role | null
  status: UserStatus
  createdAt: string
}

export interface Me {
  user: AuthUser
  profile: Profile
}

export interface UsersPage {
  items: Profile[]
  total: number
}

/**
 * Por qué una cuenta de la selección no cambió: `last_admin` (dejaría el sistema sin administradores), `not_found`
 * (ya no existe o fue eliminada) o `unchanged` (la acción no le aplica: ya estaba así, o no está activa).
 */
export interface UsersBatchSkip { id: string, reason: 'last_admin' | 'not_found' | 'unchanged' }

/** `POST /api/users/batch`: las cuentas que cambiaron y las que no, con su motivo. */
export interface UsersBatchResult {
  updated: string[]
  skipped: UsersBatchSkip[]
}

export interface Breadcrumb {
  id: string | null
  name: string
}

export interface FolderItem {
  id: string
  name: string
  parentId: string | null
  createdAt: string
  updatedAt: string
  itemCount?: number
}

export interface FileItem {
  id: string
  folderId: string | null
  name: string
  extension: string
  mimeType: string
  category: FileCategory
  sizeBytes: number
  hasThumbnail: boolean
  /**
   * Una HEIC antigua con copia JPEG de vista previa (`GET /api/files/:id/preview`). Las HEIC nuevas se convierten a
   * JPEG al subir y ya no llevan copia; esto solo cubre las que se subieron antes.
   */
  hasPreview: boolean
  origin: FileOrigin
  uploadedBy: { id: string, name: string } | null
  guestName: string | null
  createdAt: string
  updatedAt: string
  /** Nombres de las carpetas ancestro (búsqueda y detalle). */
  path?: string[]
  commentCount?: number
}

export interface FolderChildren {
  folder: FolderItem | null
  breadcrumbs: Breadcrumb[]
  folders: FolderItem[]
  files: FileItem[]
  nextCursor: string | null
}

export interface FolderTreeNode {
  id: string
  name: string
  parentId: string | null
}

export interface TrashItem {
  id: string
  kind: 'file' | 'folder'
  name: string
  originalPath: string[]
  deletedBy: string | null
  deletedAt: string
  daysLeft: number
  itemCount: number
  bytes: number
}

/** `POST /api/items/trash`: cuántos elementos de la selección fueron a la papelera y cuáles ya no estaban visibles. */
export interface TrashItemsResult {
  trashed: number
  skipped: string[]
}

export interface TrashRestoreResult {
  /** Nombre final (con sufijo si el original ya estaba en uso). */
  name: string
  restoredTo: { folderId: string | null, path: string[] }
  /** La carpeta original sigue en la papelera: el elemento quedó en "Archivos". */
  movedToRoot: boolean
}

export interface SubmissionFile {
  id: string
  name: string
  category: FileCategory
  size: number
  previewUrl: string
}

export interface Submission {
  id: string
  senderName: string
  note: string | null
  status: SubmissionStatus
  createdAt: string
  expiresAt: string
  files: SubmissionFile[]
}

export interface Comment {
  id: string
  body: string
  author: { id: string, name: string }
  createdAt: string
  editedAt: string | null
  canEdit: boolean
  canDelete: boolean
}

export interface ActivityEntry {
  id: number
  actorId: string | null
  actorLabel: string
  action: string
  targetType: string
  targetId: string | null
  targetLabel: string
  meta: Record<string, unknown> | null
  createdAt: string
}

export interface Pulse {
  cursor: string
  pendingCount: number
  newSubmissions: { id: string, senderName: string, fileCount: number, createdAt: string }[]
  /** Cuentas por aprobar; solo el admin recibe el valor real (los demás, 0). */
  pendingUsers: number
  /** Días de trabajo de hoy que están «En proceso» (aviso en todas las páginas del equipo). */
  activeWorkDays: ActiveWorkDay[]
}

/** Un día en curso, para el aviso «Día activo»: sin nombres ni fotos. */
export interface ActiveWorkDay {
  id: string
  title: string
  auditorium: string
  /** `AAAA-MM-DD`. */
  date: string
  finishedSlots: number
  totalSlots: number
}

export interface DashboardSummary {
  recentFiles: FileItem[]
  pendingCount: number
  totalsByCategory: Record<FileCategory, { count: number, bytes: number }>
  storage: { activeBytes: number, trashBytes: number }
}

export interface Paginated<T> {
  items: T[]
  nextCursor: string | null
}

export interface UploadTicket {
  fileId: string
  uploadUrl: string
  thumbUploadUrl?: string
  headers: Record<string, string>
}

export interface GuestUploadTicket {
  fileId: string
  uploadUrl: string
  headers: Record<string, string>
}

// ---------------------------------------------------------------- Peticiones (feature 007, data-model § Petición)

/** Una imagen de un envío de invitado aprobado (tarjeta de la página Peticiones). */
export interface PrayerRequest {
  /** `files.id`: también el id para `/content`. */
  id: string
  name: string
  senderName: string
  note: string | null
  /** ISO: cuándo lo envió el invitado. */
  sentAt: string
  /** ISO: cuándo se aprobó (orden y filtro). */
  approvedAt: string
  previewUrl: string
}

export type PrayerTranscriptStatus = 'draft' | 'verified'
export type PrayerTranscriptOrigin = 'model' | 'manual'

/**
 * El texto de la foto de una petición (una fila por foto, compartida por el equipo). `draft` con texto vacío y origen
 * `model` = el modelo no encontró texto. Solo una transcripción `verified` puede ir a una imagen.
 */
export interface PrayerTranscript {
  /** `files.id` de la foto. */
  fileId: string
  text: string
  status: PrayerTranscriptStatus
  /** Quién escribió el texto guardado: el modelo o una persona. */
  origin: PrayerTranscriptOrigin
  /** ISO; `null` mientras es borrador. */
  verifiedAt: string | null
  verifiedBy: PrayerPerson | null
  /** ISO */
  updatedAt: string
}

/** Quien generó una imagen, creó una colección o agregó una imagen: la misma forma que en Canciones. */
export type PrayerPerson = SongPerson

/** Una imagen de peticiones ya generada y guardada (historial). Las URLs pasan por `/content`: no caducan. */
export interface PrayerGeneratedImage {
  id: string
  /** `/api/peticiones/imagenes/:id/content` → 302 a una URL firmada. */
  previewUrl: string
  /** Lo mismo con `?download=1` (`Content-Disposition: attachment`). */
  downloadUrl: string
  /** Ids de las peticiones que entraron en la imagen. */
  fileIds: string[]
  requestCount: number
  author: PrayerPerson
  /** ISO */
  createdAt: string
  /** Generación de la que salió (`/peticiones/generaciones/:id`); `null` en las anteriores a esa página. */
  generationId: string | null
}

/** Un grupo de una generación: las peticiones de una imagen y la imagen, si ya se guardó. */
export interface PrayerGenerationGroup {
  /** 1-based: la posición de la imagen en la generación. */
  index: number
  fileIds: string[]
  /** La más reciente guardada con esas peticiones; `null` si todavía no se generó o falló. */
  image: PrayerGeneratedImage | null
  /**
   * Las peticiones del grupo que siguen disponibles (aprobadas, visibles), en el orden de las imágenes: «Generar de nuevo»
   * abre su revisión. Menos que `fileIds` = alguna ya no está y no se puede regenerar.
   */
  requests: PrayerRequest[]
}

/** Todo lo que produjo un clic en «Generar imágenes» (`GET /api/peticiones/generaciones/:id`). */
export interface PrayerGeneration {
  id: string
  /** ISO */
  createdAt: string
  author: PrayerPerson
  groups: PrayerGenerationGroup[]
}

/** Respuesta `201` de `POST /api/peticiones/generaciones`. */
export interface PrayerGenerationCreated { id: string }

/** Colección del equipo con imágenes generadas. */
export interface PrayerImageCollection {
  id: string
  name: string
  author: PrayerPerson
  /** Conteo por subconsulta en el mismo select (sin N+1). */
  itemCount: number
  createdAt: string
  updatedAt: string
}
export interface PrayerImageCollectionItem extends PrayerGeneratedImage { addedAt: string, addedBy: PrayerPerson }
export interface PrayerImageCollectionDetail extends PrayerImageCollection { items: PrayerImageCollectionItem[] }

// ---------------------------------------------------------------- YouTube (feature 005, data-model § DTOs)

export type { YoutubeBlockReason, YoutubeFormat } from '../constants/youtube'

export interface YoutubePerson { userId: string, name: string, active: boolean }

export interface YoutubeVideo {
  videoId: string
  title: string
  channel: string | null
  durationSeconds: number | null
  thumbnailUrl: string | null
}

export interface YoutubeVideoDetail extends YoutubeVideo {
  availableHeights: number[]
  downloadable: boolean
  reason: YoutubeBlockReason | null
}

export interface YoutubeHistoryItem extends YoutubeVideo { viewedAt: string, viewedBy: YoutubePerson | null }
export interface YoutubeHistoryPage { items: YoutubeHistoryItem[], nextCursor: string | null }

/** Una descarga guardada (sección «Descargas»): el video, quién lo bajó, cuándo y en qué formato. */
export interface YoutubeDownloadItem extends YoutubeVideo { format: YoutubeFormat, downloadedAt: string, downloadedBy: YoutubePerson | null }
export interface YoutubeDownloadsPage { items: YoutubeDownloadItem[], nextCursor: string | null }

export interface YoutubePlaylist {
  id: string
  name: string
  author: YoutubePerson
  itemCount: number
  /** Hasta 4 miniaturas de los videos agregados más recientemente. */
  covers: string[]
  createdAt: string
  updatedAt: string
}
export interface YoutubePlaylistItem extends YoutubeVideo { addedAt: string, addedBy: YoutubePerson }
export interface YoutubePlaylistDetail extends YoutubePlaylist { items: YoutubePlaylistItem[] }

export type YoutubeJobStatus = 'queued' | 'running' | 'zipping' | 'done' | 'failed' | 'expired'
export interface YoutubeJobItem {
  videoId: string
  title: string | null
  status: 'queued' | 'running' | 'done' | 'failed'
  /** 0–100. */
  progress: number
  error: { code: string, message: string } | null
  actualHeight: number | null
}
export interface YoutubeJob {
  jobId: string
  status: YoutubeJobStatus
  format: YoutubeFormat
  /** 0–100. */
  progress: number
  items: YoutubeJobItem[]
  downloadUrl: string | null
  filename: string | null
  sizeBytes: number | null
  /** ISO del vencimiento del archivo. */
  expiresAt: string | null
}
export interface YoutubeServiceHealth { state: 'up' | 'waking' | 'down' }

// ---------------------------------------------------------------- Canciones (feature 006, data-model § DTOs)

export type { SongErrorCode } from '../constants/songs'

export interface SongPerson { userId: string, name: string, active: boolean }

/** Lo que muestran tarjetas e historial (sin letra). */
export interface Song {
  id: string
  title: string
  artist: string | null
  sourceUrl: string
}

export interface SongHistoryItem extends Song {
  /** ISO */
  viewedAt: string
  viewedBy: SongPerson | null
}
export interface SongHistoryPage { items: SongHistoryItem[], nextCursor: string | null }

/** Ficha: la canción más la letra y fechas. */
export interface SongDetail extends Song {
  /** Estrofas → líneas. */
  lyrics: string[][]
  lineCount: number
  createdAt: string
  updatedAt: string
}
export interface SongFetchResult { song: SongDetail, fetched: boolean }

export interface SongCollection {
  id: string
  name: string
  author: SongPerson
  /** Conteo por subconsulta en el mismo select (sin N+1). */
  itemCount: number
  createdAt: string
  updatedAt: string
}
export interface SongCollectionItem extends Song { addedAt: string, addedBy: SongPerson }
export interface SongCollectionDetail extends SongCollection { items: SongCollectionItem[] }

export interface SongPresentationMeta { slideCount: number | null, arrangedBy: 'llm' | 'fallback' | null, filename: string }

/**
 * Una canción de `POST /api/songs/presentations`, en el orden pedido. `done` → `filename` es su entrada en el `.zip`;
 * `failed` → `errorCode` dice por qué (los textos están en `SONG_PRESENTATION_ITEM_MESSAGES`).
 */
export interface SongPresentationBatchItem {
  songId: string
  status: 'done' | 'failed'
  filename: string | null
  slideCount: number | null
  arrangedBy: 'llm' | 'fallback' | null
  errorCode: SongPresentationItemError | null
}

// ---------------------------------------------------------------- panel de sonidos (`/soundboard`)

/** Un sonido del panel: su audio es un archivo del drive (`GET /api/files/:fileId/content`). */
export interface Sound {
  id: string
  name: string
  category: string
  fileId: string
  /** Extensión del audio en minúsculas (`mp3`, `wav`, …): el reproductor la necesita porque la URL no la lleva. */
  extension: string
  durationMs: number
  author: SongPerson
  /** Favorito de quien pide la lista (cada persona tiene los suyos). */
  isFavorite: boolean
  createdAt: string
}

export interface SoundList { items: Sound[] }

/** Un sonido con los datos de su archivo, para su página (`/soundboard/<id>`). */
export interface SoundDetail extends Sound {
  sizeBytes: number
  mimeType: string
  /** Nombre del archivo en el drive (`Prédica.mp3`). */
  fileName: string
}

/** Pack de sonidos del equipo, con los ids de sus sonidos visibles (como mucho 100). */
export interface SoundPack {
  id: string
  name: string
  author: SongPerson
  /** Sin contar los sonidos cuyo audio está en la papelera. */
  itemCount: number
  /** En el orden en que se agregaron. */
  soundIds: string[]
  createdAt: string
  updatedAt: string
}

export interface SoundPackList { items: SoundPack[] }

/** Borrado de sonidos: los que no se pudieron (ajenos o que ya no están) van en `skipped`, sin fallar el resto. */
export interface SoundTrashResult {
  trashed: number
  skipped: string[]
}

/**
 * Descartar el audio de una subida sin sonido: `discarded` si fue a la papelera; `registered` si en realidad ya era un
 * sonido (el alta se había guardado aunque el navegador no recibió la respuesta) y por eso se conservó.
 */
export interface SoundUploadDiscard {
  discarded: boolean
  registered: boolean
}

/** La carpeta del drive donde se sube el audio. */
export interface SoundboardFolder { folderId: string }

// ---------------------------------------------------------------- calendario de días de trabajo (`/calendario`)

export type { WorkDayKind, WorkDayMaterialType, WorkDayStatus }

/** Rango de hora «de pared» (`HH:MM`), sin zona: un turno, con su propio estado y su foto de evidencia. */
export interface WorkDaySlot {
  id: string
  start: string
  end: string
  status: WorkDayStatus
  /** Cuándo se finalizó; `null` si no está finalizado o si lo estaba antes de exigir evidencia. */
  endedAt: string | null
  /** La foto en el drive; `null` si no hay o si ya no está disponible (en la papelera o borrada). */
  evidence: { fileId: string, fileName: string } | null
}

/** `active: false` → la interfaz muestra «Persona inactiva». */
export type WorkDayMember = SongPerson

/** Un día como lo traen el calendario y la lista «Próximos días». */
export interface WorkDay {
  id: string
  title: string
  /** `AAAA-MM-DD`. */
  date: string
  kind: WorkDayKind
  /** Derivado de los turnos. */
  status: WorkDayStatus
  auditorium: string
  /** Ordenados por hora de inicio. */
  slots: WorkDaySlot[]
  members: WorkDayMember[]
  materialCount: number
}

export interface WorkDayList { items: WorkDay[] }

/** Un día encontrado por título (`GET /api/calendario/buscar`, change `search-redesign`): lo justo para listarlo y abrirlo. */
export interface WorkDaySearchHit {
  id: string
  title: string
  /** `AAAA-MM-DD`. */
  date: string
  kind: WorkDayKind
  status: WorkDayStatus
}

export interface WorkDaySearchPage { items: WorkDaySearchHit[], nextCursor: string | null }

/** Material adjunto ya resuelto: el nombre actual de la colección, lista, carpeta o pack y, salvo en carpetas, sus elementos. */
export interface WorkDayMaterial {
  type: WorkDayMaterialType
  /** Id de la colección, lista, carpeta o pack. */
  refId: string
  name: string
  itemCount: number
  /** Hasta 50: canciones (`id` = canción), videos (`id` = id de YouTube) o sonidos (`id` = sonido). Vacío en carpetas. */
  items: { id: string, title: string }[]
}

export interface WorkDayDetail extends WorkDay {
  materials: WorkDayMaterial[]
  createdBy: SongPerson
  createdAt: string
  updatedAt: string
}

/** Persona que se puede asignar a un día (cuentas activas). */
export interface CalendarMember { id: string, name: string, role: Role }

// ---------------------------------------------------------------- asistente (`/asistente`)

/** Un chat en «Recientes». */
export interface AssistantThreadSummary {
  id: string
  title: string
  lastMessageAt: string
}

export interface AssistantThreadPage { items: AssistantThreadSummary[], nextCursor: string | null }

/**
 * Parte de un mensaje guardado: la misma forma que las `parts` del `UIMessage` del AI SDK (texto, razonamiento, consultas
 * `tool-*`). Se pinta sin el AI SDK.
 */
export type AssistantMessagePart = { type: string } & Record<string, unknown>

export interface AssistantStoredMessage {
  id: string
  role: 'user' | 'assistant'
  webSearch: boolean
  parts: AssistantMessagePart[]
  createdAt: string
  /** Valoración de quien pide (solo en respuestas del asistente). */
  rating: AssistantRatingValue | null
}

export interface AssistantThreadDetail extends AssistantThreadSummary {
  createdAt: string
  /** Hay una respuesta en curso (otra pestaña o una que se cortó hace menos de 130 s). */
  replying: boolean
  messages: AssistantStoredMessage[]
}

/** `available: false` = sin clave de OpenRouter: la caja se desactiva con el motivo. */
export interface AssistantStatus { available: boolean, webSearchAvailable: boolean }
