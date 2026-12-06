// Fuentes de resultados del panel de búsqueda (change `search-redesign`, design D4): de dónde salen los resultados de cada
// área y cómo se ve cada uno. Cada fuente llama al endpoint del listado que busca (con su guarda de rol y su paginación) o,
// si el listado llega completo, lo trae una vez y filtra aquí con la misma regla que el servidor (`matchesText`).
import type {
  ActivityEntry,
  FileItem,
  FolderChildren,
  FolderItem,
  Paginated,
  PrayerImageCollection,
  PrayerRequest,
  SongCollection,
  SongHistoryPage,
  SoundList,
  SoundPackList,
  Submission,
  TrashItem,
  UsersPage,
  WorkDaySearchPage,
  YoutubeHistoryPage,
  YoutubePlaylist,
} from '#shared/types/api'
import { activityLabel } from './activity-labels'
import { formatDate, formatDateTime } from './dates'
import type { SearchAreaId, SearchCategoryId } from './search-areas'
import { DRIVE_CATEGORIES, formatDriveKinds } from './search-areas'
import { matchesText } from './search-text'
import { soundMatches } from '#shared/validation/soundboard'
import { localDate } from './work-calendar'

export interface SearchHit {
  /** `<categoría>:<id>`: único en el panel y valor de `data-search-hit` en la página. */
  key: string
  id: string
  category: SearchCategoryId
  title: string
  detail?: string
  /** Página propia del registro. */
  to?: string
  /** Al elegirlo se busca en la página (`data-search-hit`); con `to`, después de navegar. */
  reveal?: boolean
}

export interface SearchPage { hits: SearchHit[], cursor: string | null }

/** Filtros de la página que el panel respeta (carpeta, fechas, pestaña…). Los publica cada página. */
export type SearchContext = Record<string, string | undefined>

type Fetcher = <T>(url: string, options: { query?: Record<string, unknown>, signal?: AbortSignal }) => Promise<T>

export interface SearchRequest {
  q: string
  /** Etiquetas elegidas que tocan a esta fuente; vacío = todas. */
  categories: SearchCategoryId[]
  cursor: string | null
  context: SearchContext
  fetch: Fetcher
  signal?: AbortSignal
  /** Listas completas ya traídas en esta apertura del panel (se piden una vez). */
  cache: Map<string, Promise<unknown>>
}

export interface SearchSource {
  id: string
  /** Encabezado del grupo de resultados. */
  label: string
  categories: readonly SearchCategoryId[]
  load: (request: SearchRequest) => Promise<SearchPage>
}

/** Resultados por página de las listas que se filtran en el navegador. */
export const LOCAL_PAGE = 20
const USERS_PAGE = 20

const hit = (category: SearchCategoryId, id: string, title: string, extra: Partial<SearchHit> = {}): SearchHit =>
  ({ key: `${category}:${id}`, id, category, title, ...extra })

const where = (path: string[]) => ['Archivos', ...path].join(' / ')

/** Trae la lista completa una vez por apertura y la reparte en páginas de `LOCAL_PAGE`. */
async function localPage<T>(request: SearchRequest, url: string, query: Record<string, unknown>, pick: (body: unknown) => T[], keep: (item: T) => boolean, toHit: (item: T) => SearchHit): Promise<SearchPage> {
  const key = `${url}?${JSON.stringify(query)}`
  let list = request.cache.get(key)
  if (!list) {
    list = request.fetch<unknown>(url, { query, signal: request.signal })
    request.cache.set(key, list)
    // Un fallo no queda guardado: «Reintentar» vuelve a pedirla.
    list.catch(() => request.cache.delete(key))
  }
  const matches = pick(await list).filter(keep)
  const start = Number(request.cursor ?? 0)
  const end = start + LOCAL_PAGE
  return { hits: matches.slice(start, end).map(toHit), cursor: end < matches.length ? String(end) : null }
}

const items = <T>(body: unknown) => (body as { items: T[] }).items

/** Archivos y carpetas del drive o de una carpeta (sus hijos directos): la misma forma de respuesta. */
function driveHits(body: { folders: (FolderItem & { path?: string[] })[], files: FileItem[] }, withPath: boolean): SearchHit[] {
  return [
    ...body.folders.map(folder => hit('folder', folder.id, folder.name, {
      to: `/archivos/${folder.id}`,
      ...(withPath ? { detail: where(folder.path ?? []) } : {}),
    })),
    ...body.files.map(file => hit(file.category, file.id, file.name, {
      to: `/archivos/ver/${file.id}`,
      ...(withPath ? { detail: where(file.path ?? []) } : {}),
    })),
  ]
}

const driveKinds = (categories: SearchCategoryId[]) => formatDriveKinds(categories)

/**
 * Sonidos y packs del panel de sonidos: las listas llegan completas (como mucho 300 sonidos) y se filtran aquí, sin
 * distinguir mayúsculas ni acentos, como la propia página. `global`: en «Global» los resultados abren `/soundboard`.
 */
function soundboardSources(global: boolean): SearchSource[] {
  return [
    {
      id: global ? 'drive-sonidos' : 'soundboard',
      label: 'Sonidos',
      // En «Global» la etiqueta «Audio» del drive también los muestra.
      categories: global ? ['audio'] : ['sound'],
      load: request => localPage(request, '/api/soundboard/sonidos', {}, items<SoundList['items'][number]>, s => soundMatches(request.q, s.name, s.category),
        s => hit('sound', s.id, s.name, { detail: s.category, reveal: true, ...(global ? { to: '/soundboard' } : {}) })),
    },
    {
      id: global ? 'drive-packs' : 'soundboard-packs',
      label: 'Packs',
      // En «Global» no hay etiqueta de packs: aparecen solo sin etiquetas elegidas.
      categories: global ? [] : ['pack'],
      load: request => localPage(request, '/api/soundboard/packs', {}, items<SoundPackList['items'][number]>, p => soundMatches(request.q, p.name),
        p => hit('pack', p.id, p.name, { detail: `${p.itemCount} ${p.itemCount === 1 ? 'sonido' : 'sonidos'}`, to: `/soundboard?pack=${p.id}` })),
    },
  ]
}

const SOURCES: Record<SearchAreaId, SearchSource[]> = {
  drive: [{
    id: 'drive',
    label: 'Drive',
    categories: DRIVE_CATEGORIES,
    async load({ q, categories, cursor, fetch, signal }) {
      const body = await fetch<{ folders: (FolderItem & { path: string[] })[], files: FileItem[], nextCursor: string | null }>('/api/files/search', {
        query: { q, type: driveKinds(categories), cursor: cursor ?? undefined },
        signal,
      })
      return { hits: driveHits(body, true), cursor: body.nextCursor }
    },
  }, ...soundboardSources(true)],
  archivos: [{
    id: 'archivos',
    label: 'En esta carpeta',
    categories: DRIVE_CATEGORIES,
    async load({ q, categories, cursor, context, fetch, signal }) {
      const body = await fetch<FolderChildren>(`/api/folders/${context.folderId ?? 'root'}/children`, {
        query: { q, type: driveKinds(categories), sort: context.sort, dir: context.dir, cursor: cursor ?? undefined },
        signal,
      })
      return { hits: driveHits(body, false), cursor: body.nextCursor }
    },
  }],
  peticiones: [
    {
      id: 'peticiones',
      label: 'Peticiones',
      categories: ['prayer'],
      async load({ q, cursor, context, fetch, signal }) {
        const body = await fetch<Paginated<PrayerRequest>>('/api/peticiones', {
          query: { q, from: context.from, to: context.to, dir: context.dir, cursor: cursor ?? undefined },
          signal,
        })
        return {
          hits: body.items.map(request => hit('prayer', request.id, request.senderName, { detail: request.note ?? undefined, reveal: true })),
          cursor: body.nextCursor,
        }
      },
    },
    {
      id: 'peticiones-colecciones',
      label: 'Colecciones',
      categories: ['collection'],
      load: request => localPage(request, '/api/peticiones/colecciones', {}, items<PrayerImageCollection>, c => matchesText(request.q, c.name),
        c => hit('collection', c.id, c.name, { detail: `${c.itemCount} ${c.itemCount === 1 ? 'imagen' : 'imágenes'}`, reveal: true })),
    },
  ],
  canciones: [
    {
      id: 'canciones',
      label: 'Canciones',
      categories: ['song'],
      async load({ q, cursor, fetch, signal }) {
        const body = await fetch<SongHistoryPage>('/api/songs/history', { query: { q, cursor: cursor ?? undefined }, signal })
        return { hits: body.items.map(song => hit('song', song.id, song.title, { detail: song.artist ?? undefined, to: `/canciones/${song.id}` })), cursor: body.nextCursor }
      },
    },
    {
      id: 'canciones-colecciones',
      label: 'Colecciones',
      categories: ['collection'],
      load: request => localPage(request, '/api/songs/collections', {}, items<SongCollection>, c => matchesText(request.q, c.name),
        c => hit('collection', c.id, c.name, { detail: `${c.itemCount} ${c.itemCount === 1 ? 'canción' : 'canciones'}`, reveal: true })),
    },
  ],
  youtube: [
    {
      id: 'youtube',
      label: 'Videos',
      categories: ['video'],
      async load({ q, cursor, fetch, signal }) {
        const body = await fetch<YoutubeHistoryPage>('/api/youtube/history', { query: { q, cursor: cursor ?? undefined }, signal })
        return { hits: body.items.map(video => hit('video', video.videoId, video.title, { detail: video.channel ?? undefined, to: `/youtube/${video.videoId}` })), cursor: body.nextCursor }
      },
    },
    {
      id: 'youtube-listas',
      label: 'Listas',
      categories: ['playlist'],
      load: request => localPage(request, '/api/youtube/playlists', {}, items<YoutubePlaylist>, p => matchesText(request.q, p.name),
        p => hit('playlist', p.id, p.name, { detail: `${p.itemCount} ${p.itemCount === 1 ? 'video' : 'videos'}`, reveal: true })),
    },
  ],
  solicitudes: [{
    id: 'solicitudes',
    label: 'Solicitudes',
    categories: ['submission'],
    load: request => localPage(request, '/api/submissions', { status: request.context.status ?? 'pending' }, body => body as Submission[],
      s => matchesText(request.q, s.senderName, s.note),
      s => hit('submission', s.id, s.senderName, { detail: s.note ?? `${s.files.length} ${s.files.length === 1 ? 'archivo' : 'archivos'}`, reveal: true })),
  }],
  usuarios: [{
    id: 'usuarios',
    label: 'Personas',
    categories: ['person'],
    async load({ q, cursor, fetch, signal }) {
      const page = Number(cursor ?? 1)
      const body = await fetch<UsersPage>('/api/users', { query: { q, page, pageSize: USERS_PAGE }, signal })
      return {
        hits: body.items.map(person => hit('person', person.userId, person.name, { detail: person.email, reveal: true })),
        cursor: page * USERS_PAGE < body.total ? String(page + 1) : null,
      }
    },
  }],
  actividad: [{
    id: 'actividad',
    label: 'Actividad',
    categories: ['activity'],
    async load({ q, cursor, context, fetch, signal }) {
      const body = await fetch<Paginated<ActivityEntry>>('/api/activity', {
        query: { q, actor: context.actor, action: context.action, cursor: cursor ?? undefined },
        signal,
      })
      return {
        hits: body.items.map(entry => hit('activity', String(entry.id), `${entry.actorLabel} · ${activityLabel(entry.action)}`, {
          detail: `${entry.targetLabel} · ${formatDateTime(entry.createdAt)}`,
          reveal: true,
        })),
        cursor: body.nextCursor,
      }
    },
  }],
  papelera: [{
    id: 'papelera',
    label: 'Papelera',
    categories: ['folder', 'file'],
    load: request => localPage(request, '/api/trash', {}, body => body as TrashItem[],
      item => matchesText(request.q, item.name) && (request.categories.length === 0 || request.categories.includes(item.kind)),
      item => hit(item.kind, item.id, item.name, { detail: where(item.originalPath), reveal: true })),
  }],
  calendario: [{
    id: 'calendario',
    label: 'Días de trabajo',
    categories: ['workday'],
    async load({ q, cursor, fetch, signal }) {
      const body = await fetch<WorkDaySearchPage>('/api/calendario/buscar', { query: { q, cursor: cursor ?? undefined }, signal })
      return {
        hits: body.items.map(day => hit('workday', day.id, day.title, {
          detail: formatDate(localDate(day.date).toISOString()),
          to: `/calendario?fecha=${day.date}`,
          reveal: true,
        })),
        cursor: body.nextCursor,
      }
    },
  }],
  soundboard: soundboardSources(false),
  find: [],
}

/** Fuentes de un área. */
export function searchSourcesFor(area: SearchAreaId): SearchSource[] {
  return SOURCES[area]
}

/** Las fuentes que tocan con las etiquetas elegidas (ninguna elegida = todas), cada una con sus categorías elegidas. */
export function activeSources(area: SearchAreaId, selected: readonly SearchCategoryId[]): { source: SearchSource, categories: SearchCategoryId[] }[] {
  return SOURCES[area]
    .map(source => ({ source, categories: source.categories.filter(id => selected.includes(id)) }))
    .filter(entry => selected.length === 0 || entry.categories.length > 0)
}
