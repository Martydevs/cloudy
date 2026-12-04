// Áreas del panel de búsqueda (change `search-redesign`, design D2/D3): qué se busca en cada página del panel, con qué
// categorías y cómo se ve cada categoría. Módulo puro: la ruta decide el área; los datos los traen `search-sources.ts`.
import type { FileKind } from '#shared/validation/files'

export type SearchCategoryId =
  | 'folder' | 'image' | 'video' | 'audio' | 'presentation' | 'document' | 'file'
  | 'prayer' | 'collection' | 'song' | 'playlist' | 'submission' | 'person' | 'activity' | 'workday' | 'sound' | 'pack'

/** Token de color de daisyUI de cada categoría (solo el punto decorativo; el significado va en el texto). */
export type SearchTone = 'primary' | 'secondary' | 'accent' | 'info' | 'success' | 'warning' | 'neutral'

export interface SearchCategory {
  id: SearchCategoryId
  label: string
  icon: string
  tone: SearchTone
}

export const SEARCH_CATEGORIES: Record<SearchCategoryId, SearchCategory> = {
  folder: { id: 'folder', label: 'Carpeta', icon: 'lucide:folder', tone: 'warning' },
  image: { id: 'image', label: 'Imagen', icon: 'lucide:image', tone: 'info' },
  video: { id: 'video', label: 'Video', icon: 'lucide:film', tone: 'accent' },
  audio: { id: 'audio', label: 'Audio', icon: 'lucide:music-2', tone: 'success' },
  presentation: { id: 'presentation', label: 'Presentación', icon: 'lucide:presentation', tone: 'secondary' },
  document: { id: 'document', label: 'Documento', icon: 'lucide:file-text', tone: 'primary' },
  file: { id: 'file', label: 'Archivo', icon: 'lucide:file', tone: 'info' },
  prayer: { id: 'prayer', label: 'Petición', icon: 'lucide:hand-heart', tone: 'secondary' },
  collection: { id: 'collection', label: 'Colección', icon: 'lucide:library', tone: 'primary' },
  song: { id: 'song', label: 'Canción', icon: 'lucide:music', tone: 'success' },
  playlist: { id: 'playlist', label: 'Lista', icon: 'lucide:list-video', tone: 'info' },
  submission: { id: 'submission', label: 'Solicitud', icon: 'lucide:inbox', tone: 'neutral' },
  person: { id: 'person', label: 'Persona', icon: 'lucide:user', tone: 'neutral' },
  activity: { id: 'activity', label: 'Actividad', icon: 'lucide:activity', tone: 'neutral' },
  workday: { id: 'workday', label: 'Día', icon: 'lucide:calendar-days', tone: 'neutral' },
  sound: { id: 'sound', label: 'Sonido', icon: 'lucide:audio-lines', tone: 'accent' },
  pack: { id: 'pack', label: 'Pack', icon: 'lucide:package', tone: 'primary' },
}

/** Clases completas del punto de color (Tailwind solo ve nombres enteros). */
export const TONE_DOT: Record<SearchTone, string> = {
  primary: 'bg-primary',
  secondary: 'bg-secondary',
  accent: 'bg-accent',
  info: 'bg-info',
  success: 'bg-success',
  warning: 'bg-warning',
  neutral: 'bg-neutral',
}

/** Las categorías del drive en el orden de sus etiquetas (son los tipos de `?type=`). */
export const DRIVE_CATEGORIES = ['folder', 'image', 'video', 'audio', 'presentation', 'document'] as const satisfies readonly (SearchCategoryId & FileKind)[]

export type SearchAreaId =
  | 'drive' | 'archivos' | 'peticiones' | 'canciones' | 'youtube' | 'solicitudes'
  | 'usuarios' | 'actividad' | 'papelera' | 'calendario' | 'soundboard' | 'find'

export type SearchMode = 'global' | 'page'

export interface SearchArea {
  id: SearchAreaId
  /** Dónde se busca, para la indicación: «Escribe para buscar en {label}». */
  label: string
  categories: readonly SearchCategoryId[]
  /** El texto del panel es el filtro de la página (`?buscar=` o su propio buscador). */
  syncsPage: boolean
  /** La página muestra el texto en su propio buscador: no hace falta el aviso «Filtrando por…». */
  pageControl: boolean
}

const area = (id: SearchAreaId, label: string, categories: readonly SearchCategoryId[], options: Partial<Pick<SearchArea, 'syncsPage' | 'pageControl'>> = {}): SearchArea =>
  ({ id, label, categories, syncsPage: options.syncsPage ?? true, pageControl: options.pageControl ?? false })

export const SEARCH_AREAS: Record<SearchAreaId, SearchArea> = {
  drive: area('drive', 'todo el drive', DRIVE_CATEGORIES, { syncsPage: false }),
  archivos: area('archivos', 'esta carpeta', DRIVE_CATEGORIES),
  peticiones: area('peticiones', 'Peticiones', ['prayer', 'collection'], { pageControl: true }),
  canciones: area('canciones', 'Canciones', ['song', 'collection']),
  youtube: area('youtube', 'YouTube', ['video', 'playlist']),
  solicitudes: area('solicitudes', 'Solicitudes', ['submission']),
  usuarios: area('usuarios', 'Usuarios', ['person']),
  actividad: area('actividad', 'Actividad', ['activity']),
  papelera: area('papelera', 'la papelera', ['folder', 'file']),
  calendario: area('calendario', 'el calendario', ['workday'], { syncsPage: false }),
  soundboard: area('soundboard', 'el soundboard', ['sound', 'pack']),
  find: area('find', 'esta página', [], { syncsPage: false }),
}

/** Rutas con colección propia; el resto del panel (inicio, perfil, fichas, formularios) busca texto en la página. */
const AREA_BY_PATH: Record<string, SearchAreaId> = {
  '/archivos': 'archivos',
  '/peticiones': 'peticiones',
  '/canciones': 'canciones',
  '/youtube': 'youtube',
  '/solicitudes': 'solicitudes',
  '/usuarios': 'usuarios',
  '/actividad': 'actividad',
  '/papelera': 'papelera',
  '/calendario': 'calendario',
  '/soundboard': 'soundboard',
}

const FOLDER_PAGE_RE = /^\/archivos\/[0-9a-f-]{36}$/i

/** El área de «Esta página» para una ruta. */
export function searchAreaFor(path: string): SearchArea {
  const clean = path.length > 1 ? path.replace(/\/+$/, '') : path
  if (FOLDER_PAGE_RE.test(clean)) return SEARCH_AREAS.archivos
  const id = AREA_BY_PATH[clean]
  return SEARCH_AREAS[id ?? 'find']
}

/** Modo con que abre el panel: «Esta página» donde hay colección; «Global» en el resto y en los resultados del drive. */
export function defaultSearchMode(path: string, query: Record<string, unknown> = {}): SearchMode {
  const current = searchAreaFor(path)
  if (current.id === 'find') return 'global'
  if (current.id === 'archivos' && typeof query.q === 'string' && query.q.trim()) return 'global'
  return 'page'
}

/** Solo se muestran etiquetas donde hay más de una categoría. */
export function showsCategoryTags(area: SearchArea): boolean {
  return area.categories.length > 1
}

/** Las etiquetas elegidas que valen en el área (las demás se ignoran). */
export function categoriesIn(area: SearchArea, selected: readonly SearchCategoryId[]): SearchCategoryId[] {
  return area.categories.filter(id => selected.includes(id))
}

/** `?type=` del drive ⇄ etiquetas: solo tipos conocidos, sin repetidos. */
export function parseDriveKinds(raw: unknown): FileKind[] {
  if (typeof raw !== 'string' || !raw) return []
  const kinds = raw.split(',').map(part => part.trim()).filter((part): part is FileKind => (DRIVE_CATEGORIES as readonly string[]).includes(part))
  return [...new Set(kinds)]
}

export function formatDriveKinds(kinds: readonly string[]): string | undefined {
  const known = DRIVE_CATEGORIES.filter(kind => kinds.includes(kind))
  return known.length > 0 ? known.join(',') : undefined
}
