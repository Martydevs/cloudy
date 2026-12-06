// Panel de búsqueda (change `search-redesign`): áreas por ruta, categorías, coincidencia en el navegador y las fuentes de
// resultados de cada área (qué endpoint llaman, con qué filtros, y cómo arman cada resultado).
import { describe, expect, it, vi } from 'vitest'
import {
  SEARCH_AREAS,
  SEARCH_CATEGORIES,
  TONE_DOT,
  categoriesIn,
  defaultSearchMode,
  formatDriveKinds,
  parseDriveKinds,
  searchAreaFor,
  showsCategoryTags,
} from '../../app/utils/search-areas'
import type { SearchAreaId, SearchCategoryId } from '../../app/utils/search-areas'
import { LOCAL_PAGE, activeSources, searchSourcesFor } from '../../app/utils/search-sources'
import type { SearchContext, SearchRequest } from '../../app/utils/search-sources'
import { matchesText, normalizeSearch, splitMatch } from '../../app/utils/search-text'

const FOLDER = '3f2504e0-4f89-11d3-9a0c-0305e82c3301'

describe('search-text', () => {
  it('coincide por subcadena sin distinguir mayúsculas (como ILIKE); sin texto todo coincide', () => {
    expect(matchesText('ACTA', 'Acta de la reunión')).toBe(true)
    expect(matchesText(' reu ', null, 'Acta de la REUNIÓN')).toBe(true)
    expect(matchesText('xyz', 'Acta', undefined)).toBe(false)
    expect(matchesText('', 'lo que sea')).toBe(true)
    expect(normalizeSearch('  hola ')).toBe('hola')
    expect(normalizeSearch(null)).toBe('')
  })

  it('splitMatch separa la primera coincidencia para resaltarla', () => {
    expect(splitMatch('Ensayo coro', 'CORO')).toEqual({ before: 'Ensayo ', match: 'coro', after: '' })
    expect(splitMatch('Ensayo', 'x')).toEqual({ before: 'Ensayo', match: '', after: '' })
    expect(splitMatch('Ensayo', '')).toEqual({ before: 'Ensayo', match: '', after: '' })
  })
})

describe('search-areas', () => {
  it.each([
    ['/archivos', 'archivos'],
    [`/archivos/${FOLDER}`, 'archivos'],
    [`/archivos/ver/${FOLDER}`, 'find'],
    ['/peticiones', 'peticiones'],
    ['/peticiones/generaciones/x', 'find'],
    ['/canciones/', 'canciones'],
    ['/youtube', 'youtube'],
    ['/solicitudes', 'solicitudes'],
    ['/usuarios', 'usuarios'],
    ['/actividad', 'actividad'],
    ['/papelera', 'papelera'],
    ['/calendario', 'calendario'],
    ['/calendario/nuevo', 'find'],
    ['/soundboard', 'soundboard'],
    ['/', 'find'],
    ['/perfil', 'find'],
  ])('%s → %s', (path, area) => {
    expect(searchAreaFor(path).id).toBe(area)
  })

  it('abre en «Esta página» donde hay colección; en «Global» en el resto y en los resultados del drive', () => {
    expect(defaultSearchMode('/peticiones')).toBe('page')
    expect(defaultSearchMode('/archivos')).toBe('page')
    expect(defaultSearchMode('/archivos', { q: 'coro' })).toBe('global')
    expect(defaultSearchMode('/archivos', { q: '  ' })).toBe('page')
    expect(defaultSearchMode('/perfil')).toBe('global')
  })

  it('solo hay etiquetas con dos categorías o más; las elegidas que no son del área se ignoran', () => {
    expect(showsCategoryTags(SEARCH_AREAS.drive)).toBe(true)
    expect(showsCategoryTags(SEARCH_AREAS.usuarios)).toBe(false)
    expect(categoriesIn(SEARCH_AREAS.canciones, ['song', 'folder'])).toEqual(['song'])
  })

  it('cada categoría tiene texto, icono lucide y una clase de color completa', () => {
    for (const category of Object.values(SEARCH_CATEGORIES)) {
      expect(category.label).toMatch(/^\p{Lu}/u)
      expect(category.icon).toMatch(/^lucide:/)
      expect(TONE_DOT[category.tone]).toMatch(/^bg-/)
    }
    for (const area of Object.values(SEARCH_AREAS)) {
      for (const id of area.categories) expect(SEARCH_CATEGORIES[id]).toBeDefined()
    }
  })

  it('`?type=` del drive ⇄ etiquetas: solo tipos conocidos, sin repetidos y en el orden de las etiquetas', () => {
    expect(parseDriveKinds('video, image,image,zip')).toEqual(['video', 'image'])
    expect(parseDriveKinds(undefined)).toEqual([])
    expect(parseDriveKinds(['image'])).toEqual([])
    expect(formatDriveKinds(['video', 'folder', 'song'])).toBe('folder,video')
    expect(formatDriveKinds([])).toBeUndefined()
  })
})

describe('search-sources', () => {
  function request(fetch: (url: string, options: { query?: Record<string, unknown> }) => unknown, changes: Partial<SearchRequest> = {}): SearchRequest {
    return {
      q: 'do',
      categories: [],
      cursor: null,
      context: {},
      fetch: vi.fn(async (url: string, options: { query?: Record<string, unknown> }) => fetch(url, options)) as unknown as SearchRequest['fetch'],
      cache: new Map(),
      ...changes,
    }
  }
  const load = (area: SearchAreaId, index: number, req: SearchRequest) => searchSourcesFor(area)[index]!.load(req)

  it('ninguna etiqueta = todas las fuentes; con etiquetas, solo las que tocan y con sus categorías', () => {
    expect(activeSources('canciones', []).map(s => s.source.id)).toEqual(['canciones', 'canciones-colecciones'])
    expect(activeSources('canciones', ['collection']).map(s => [s.source.id, s.categories])).toEqual([['canciones-colecciones', ['collection']]])
    expect(activeSources('drive', ['folder', 'audio'])[0]!.categories).toEqual(['folder', 'audio'])
    expect(activeSources('find', [])).toEqual([])
    // «Global»: el drive, y además los sonidos (con la etiqueta «Audio») y los packs (sin etiquetas).
    expect(activeSources('drive', []).map(s => s.source.id)).toEqual(['drive', 'drive-sonidos', 'drive-packs'])
    expect(activeSources('drive', ['audio']).map(s => s.source.id)).toEqual(['drive', 'drive-sonidos'])
    expect(activeSources('drive', ['image']).map(s => s.source.id)).toEqual(['drive'])
    expect(activeSources('soundboard', ['pack']).map(s => s.source.id)).toEqual(['soundboard-packs'])
  })

  it('Soundboard: sonidos y packs se piden una vez y se filtran sin mayúsculas ni acentos', async () => {
    const sounds = { items: [{ id: 's1', name: 'Aplausos', category: 'Celebración' }, { id: 's2', name: 'León', category: 'Animales' }] }
    const packs = { items: [{ id: 'k1', name: 'Juegos de hoy', itemCount: 1 }, { id: 'k2', name: 'Leones', itemCount: 3 }] }
    const fetch = (url: string) => (url === '/api/soundboard/sonidos' ? sounds : packs)
    const cache = new Map()
    const page = await load('soundboard', 0, request(fetch, { q: 'celebracion', cache }))
    expect(page.hits).toEqual([{ key: 'sound:s1', id: 's1', category: 'sound', title: 'Aplausos', detail: 'Celebración', reveal: true }])
    const leon = await load('soundboard', 0, request(fetch, { q: 'leon', cache }))
    expect(leon.hits.map(h => h.id)).toEqual(['s2'])
    const pack = await load('soundboard', 1, request(fetch, { q: 'LEON' }))
    expect(pack.hits).toEqual([{ key: 'pack:k2', id: 'k2', category: 'pack', title: 'Leones', detail: '3 sonidos', to: '/soundboard?pack=k2' }])
    // En «Global», elegir un sonido abre el soundboard y lo muestra.
    const global = await load('drive', 1, request(fetch, { q: 'aplau' }))
    expect(global.hits[0]).toMatchObject({ key: 'sound:s1', to: '/soundboard', reveal: true })
  })

  it('Global: busca en el drive con los tipos elegidos y muestra la ruta', async () => {
    const req = request(() => ({
      folders: [{ id: 'd1', name: 'Domingo', path: [] }],
      files: [{ id: 'f1', name: 'domingo.mp3', category: 'audio', path: ['Música'] }],
      nextCursor: 'c2',
    }), { categories: ['folder', 'audio'] })
    const page = await load('drive', 0, req)
    expect(req.fetch).toHaveBeenCalledWith('/api/files/search', expect.objectContaining({ query: { q: 'do', type: 'folder,audio', cursor: undefined } }))
    expect(page).toEqual({
      hits: [
        { key: 'folder:d1', id: 'd1', category: 'folder', title: 'Domingo', to: '/archivos/d1', detail: 'Archivos' },
        { key: 'audio:f1', id: 'f1', category: 'audio', title: 'domingo.mp3', to: '/archivos/ver/f1', detail: 'Archivos / Música' },
      ],
      cursor: 'c2',
    })
  })

  it('Archivos: hijos directos de la carpeta de la página, con su orden', async () => {
    const req = request(() => ({ folder: null, breadcrumbs: [], folders: [], files: [], nextCursor: null }), {
      context: { folderId: FOLDER, sort: 'date', dir: 'desc' }, cursor: 'c1',
    })
    await load('archivos', 0, req)
    expect(req.fetch).toHaveBeenCalledWith(`/api/folders/${FOLDER}/children`, expect.objectContaining({ query: { q: 'do', type: undefined, sort: 'date', dir: 'desc', cursor: 'c1' } }))
    await load('archivos', 0, request(() => ({ folders: [], files: [], nextCursor: null })))
  })

  it('Peticiones: aplica las fechas y el orden de la página; las peticiones se muestran en la página', async () => {
    const context: SearchContext = { from: '2026-11-01T06:00:00.000Z', to: '2026-11-02T06:00:00.000Z', dir: 'asc' }
    const req = request(() => ({ items: [{ id: 'p1', senderName: 'Ana', note: null }, { id: 'p2', senderName: 'Luis', note: 'Salud' }], nextCursor: null }), { context })
    const page = await load('peticiones', 0, req)
    expect(req.fetch).toHaveBeenCalledWith('/api/peticiones', expect.objectContaining({ query: { q: 'do', ...context, cursor: undefined } }))
    expect(page.hits).toEqual([
      { key: 'prayer:p1', id: 'p1', category: 'prayer', title: 'Ana', detail: undefined, reveal: true },
      { key: 'prayer:p2', id: 'p2', category: 'prayer', title: 'Luis', detail: 'Salud', reveal: true },
    ])
  })

  it('las listas completas se piden una vez por apertura, se filtran aquí y se reparten en páginas', async () => {
    const collections = Array.from({ length: LOCAL_PAGE + 3 }, (_, i) => ({ id: `c${i}`, name: i % 2 ? `Domingo ${i}` : 'Otra', itemCount: i }))
    const fetch = vi.fn(() => ({ items: [...collections, { id: 'x', name: 'DOMINGO único', itemCount: 1 }] }))
    const cache = new Map()
    const first = await load('canciones', 1, request(fetch, { cache }))
    expect(first.hits).toHaveLength(12)
    expect(first.hits[0]).toEqual({ key: 'collection:c1', id: 'c1', category: 'collection', title: 'Domingo 1', detail: '1 canción', reveal: true })
    expect(first.cursor).toBeNull()

    const many = Array.from({ length: 45 }, (_, i) => ({ id: `p${i}`, name: `Domingo ${i}`, itemCount: 2 }))
    const big = request(() => ({ items: many }), { cache: new Map() })
    const page1 = await load('youtube', 1, big)
    expect(page1.hits).toHaveLength(LOCAL_PAGE)
    expect(page1.hits[0]!.detail).toBe('2 videos')
    expect(page1.cursor).toBe(String(LOCAL_PAGE))
    const page3 = await load('youtube', 1, { ...big, cursor: String(LOCAL_PAGE * 2) })
    expect(page3).toMatchObject({ cursor: null })
    expect(page3.hits).toHaveLength(5)
    expect(big.fetch).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('un fallo de una lista completa no queda guardado: se vuelve a pedir', async () => {
    const cache = new Map()
    const failing = request(() => {
      throw new Error('red')
    }, { cache })
    await expect(load('peticiones', 1, failing)).rejects.toThrow('red')
    await Promise.resolve()
    expect(cache.size).toBe(0)
  })

  it('Solicitudes: la pestaña de la página y el nombre o la nota', async () => {
    const req = request(() => [
      { id: 's1', senderName: 'Ana', note: null, files: [{}] },
      { id: 's2', senderName: 'Luis', note: 'Fotos del domingo', files: [] },
      { id: 's3', senderName: 'Rosa', note: null, files: [{}, {}] },
    ], { context: { status: 'approved' }, q: 'domingo' })
    const page = await load('solicitudes', 0, req)
    expect(req.fetch).toHaveBeenCalledWith('/api/submissions', expect.objectContaining({ query: { status: 'approved' } }))
    expect(page.hits.map(h => h.id)).toEqual(['s2'])
    const all = await load('solicitudes', 0, request(() => [{ id: 's1', senderName: 'Ana', note: null, files: [{}] }, { id: 's3', senderName: 'Ana', note: null, files: [{}, {}] }], { q: 'ana' }))
    expect(all.hits.map(h => h.detail)).toEqual(['1 archivo', '2 archivos'])
  })

  it('Usuarios: páginas por número (offset) hasta cubrir el total', async () => {
    const req = request(() => ({ items: [{ userId: 'u1', name: 'Ana', email: 'ana@iglesia.org' }], total: 25 }))
    expect(await load('usuarios', 0, req)).toEqual({ hits: [{ key: 'person:u1', id: 'u1', category: 'person', title: 'Ana', detail: 'ana@iglesia.org', reveal: true }], cursor: '2' })
    expect(req.fetch).toHaveBeenCalledWith('/api/users', expect.objectContaining({ query: { q: 'do', page: 1, pageSize: 20 } }))
    expect((await load('usuarios', 0, { ...req, cursor: '2' })).cursor).toBeNull()
  })

  it('Actividad: con el actor y la acción de la página', async () => {
    const req = request(() => ({ items: [{ id: 7, actorLabel: 'Ana', action: 'file.upload', targetLabel: 'foto.jpg', createdAt: '2026-10-14T10:00:00.000Z' }], nextCursor: null }), { context: { actor: 'u1', action: 'file.upload' } })
    const page = await load('actividad', 0, req)
    expect(req.fetch).toHaveBeenCalledWith('/api/activity', expect.objectContaining({ query: { q: 'do', actor: 'u1', action: 'file.upload', cursor: undefined } }))
    expect(page.hits[0]).toMatchObject({ key: 'activity:7', title: expect.stringMatching(/^Ana · /), detail: expect.stringMatching(/^foto\.jpg · /), reveal: true })
  })

  it('Papelera: carpetas y archivos con su etiqueta y su ruta original', async () => {
    const items = [
      { id: 't1', kind: 'folder', name: 'Acta vieja', originalPath: [] },
      { id: 't2', kind: 'file', name: 'acta.pdf', originalPath: ['Docs'] },
      { id: 't3', kind: 'file', name: 'otro.pdf', originalPath: [] },
    ]
    const page = await load('papelera', 0, request(() => items, { q: 'acta' }))
    expect(page.hits.map(h => [h.key, h.detail])).toEqual([['folder:t1', 'Archivos'], ['file:t2', 'Archivos / Docs']])
    const onlyFiles = await load('papelera', 0, request(() => items, { q: 'acta', categories: ['file'] as SearchCategoryId[] }))
    expect(onlyFiles.hits.map(h => h.id)).toEqual(['t2'])
  })

  it('Canciones, YouTube y Calendario abren su página; el día además se muestra en el calendario', async () => {
    const song = await load('canciones', 0, request(() => ({ items: [{ id: 's1', title: 'Gracia', artist: null }], nextCursor: null })))
    expect(song.hits[0]).toMatchObject({ to: '/canciones/s1', detail: undefined })
    const video = await load('youtube', 0, request(() => ({ items: [{ videoId: 'abcdefghijk', title: 'Alabanza', channel: 'Coro' }], nextCursor: 'n' })))
    expect(video).toMatchObject({ hits: [{ key: 'video:abcdefghijk', to: '/youtube/abcdefghijk', detail: 'Coro' }], cursor: 'n' })
    const days = await load('calendario', 0, request(() => ({ items: [{ id: 'w1', title: 'Retiro', date: '2025-03-08', kind: 'special', status: 'finished' }], nextCursor: null })))
    expect(days.hits[0]).toMatchObject({ key: 'workday:w1', to: '/calendario?fecha=2025-03-08', reveal: true, detail: expect.stringContaining('2025') })
  })
})
