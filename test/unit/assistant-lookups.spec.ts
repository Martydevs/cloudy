// Consultas del asistente (`server/utils/assistant-lookups.ts`): campos mínimos (sin correos, ids, claves ni enlaces
// firmados), topes, rango del calendario y fallos en español. Las utilidades de cada página se reemplazan por dobles.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const utils = vi.hoisted(() => ({
  listWorkDays: vi.fn(),
  getWorkDayDetail: vi.fn(),
  listSongHistory: vi.fn(),
  listCollectionsQuery: vi.fn(),
  collectionItemsQuery: vi.fn(),
  listSounds: vi.fn(),
  listSoundPacks: vi.fn(),
  listHistory: vi.fn(),
  listPlaylistsQuery: vi.fn(),
}))
vi.mock('../../server/utils/work-days', () => ({ listWorkDays: utils.listWorkDays, getWorkDayDetail: utils.getWorkDayDetail }))
vi.mock('../../server/utils/songs', () => ({ listSongHistory: utils.listSongHistory }))
vi.mock('../../server/utils/song-collections', () => ({ listCollectionsQuery: utils.listCollectionsQuery, collectionItemsQuery: utils.collectionItemsQuery }))
vi.mock('../../server/utils/sounds', () => ({ listSounds: utils.listSounds }))
vi.mock('../../server/utils/sound-collections', () => ({ listSoundPacks: utils.listSoundPacks }))
vi.mock('../../server/utils/youtube-videos', () => ({ listHistory: utils.listHistory }))
vi.mock('../../server/utils/youtube-playlists', () => ({ listPlaylistsQuery: utils.listPlaylistsQuery }))

const { capResult, createAssistantLookups, formatDuration, LOOKUP_MAX_CHARS, LOOKUP_MAX_ITEMS, lookupName, lookupRange, weekday } = await import('../../server/utils/assistant-lookups')

const UUID = '3f2504e0-4f89-11d3-9a0c-0305e82c3301'
const EMAIL = 'ana@iglesia.org'
// El correo va en los datos de origen (como en un perfil real): así «sin correos» prueba que la consulta no lo copia.
const person = { userId: 'user_abc123', name: 'Ana', email: EMAIL, active: true }
const day = {
  id: UUID,
  title: 'Servicio dominical',
  date: '2026-12-20',
  kind: 'normal',
  status: 'not_started',
  auditorium: 'Skykids Auditorium',
  slots: [{ id: UUID, start: '09:00', end: '12:00', status: 'in_progress', endedAt: null, evidence: { fileId: UUID, fileName: 'turno-0900-1200.jpg' } }],
  members: [person, { userId: 'user_def', name: 'Luis', email: 'luis@iglesia.org', active: false }],
  materialCount: 1,
}
const detail = {
  ...day,
  materials: [{ type: 'song_collection', refId: UUID, name: 'Domingo', itemCount: 3, items: [{ id: UUID, title: 'Sublime gracia' }] }],
  createdBy: person,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
}
const sound = { id: UUID, name: 'Aplausos', category: 'Efectos', fileId: UUID, extension: 'mp3', durationMs: 4500, author: person, isFavorite: true, createdAt: '2026-12-01T10:00:00.000Z' }

/** Nada de lo que no debe salir hacia el proveedor: correo, ids de personas o archivos, claves y enlaces. */
function expectMinimal(result: unknown) {
  const json = JSON.stringify(result)
  expect(json).not.toContain(EMAIL)
  expect(json).not.toContain(UUID)
  expect(json).not.toMatch(/user_|fileId|storage|https?:\/\/|X-Amz|\.jpg|@/)
}

const lookups = createAssistantLookups({ userId: 'u1' })

beforeEach(() => {
  for (const fn of Object.values(utils)) fn.mockReset()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('funciones puras', () => {
  it('weekday y formatDuration', () => {
    expect(weekday('2026-12-20')).toBe('domingo')
    expect(weekday('2026-12-16')).toBe('miércoles')
    expect(formatDuration(65)).toBe('1:05')
    expect(formatDuration(3725)).toBe('1:02:05')
    expect(formatDuration(null)).toBeNull()
  })

  it('lookupRange: sin fechas de hoy a 30 días; invierte; nunca más de 31 días; ignora fechas no válidas', () => {
    expect(lookupRange({}, '2026-12-16')).toEqual({ desde: '2026-12-16', hasta: '2027-01-15' })
    expect(lookupRange({ desde: '2026-12-20', hasta: '2026-12-10' }, '2026-12-16')).toEqual({ desde: '2026-12-10', hasta: '2026-12-20' })
    expect(lookupRange({ desde: '2026-01-01', hasta: '2026-12-31' }, '2026-12-16')).toEqual({ desde: '2026-01-01', hasta: '2026-01-31' })
    expect(lookupRange({ desde: '2026-02-30' }, '2026-12-16').desde).toBe('2026-12-16')
  })

  it('capResult: como mucho 20 elementos y ~6 KB, marcando truncado', () => {
    const many = capResult({ lista: Array.from({ length: 50 }, (_, i) => i), pagina: '/x' }, 'lista')
    expect(many.lista).toHaveLength(LOOKUP_MAX_ITEMS)
    expect(many.truncado).toBe(true)
    const big = capResult({ lista: Array.from({ length: 20 }, () => 'x'.repeat(1000)) }, 'lista')
    expect(JSON.stringify(big).length).toBeLessThanOrEqual(LOOKUP_MAX_CHARS)
    expect(big.truncado).toBe(true)
    expect(capResult({ lista: [1, 2] }, 'lista')).toEqual({ lista: [1, 2] })
  })

  // Regresión: un solo elemento enorme dejaba la lista vacía y el modelo contestaba «no hay nada».
  it('capResult: nunca quita el último elemento y aligera el detalle antes de quitar elementos', () => {
    const huge = capResult({ lista: ['x'.repeat(LOOKUP_MAX_CHARS * 2)] }, 'lista')
    expect(huge.lista).toHaveLength(1)
    const heavy = (n: number) => ({ nombre: `día ${n}`, detalle: 'x'.repeat(2000) })
    const slim = (item: Record<string, unknown>) => ({ nombre: item.nombre })
    const slimmed = capResult({ lista: [heavy(1), heavy(2), heavy(3), heavy(4)] }, 'lista', [slim])
    // Con el detalle fuera caben los cuatro: no se pierde ninguno.
    expect(slimmed.lista).toEqual([{ nombre: 'día 1' }, { nombre: 'día 2' }, { nombre: 'día 3' }, { nombre: 'día 4' }])
    expect(slimmed.truncado).toBe(true)
    // Si ya cabe, el detalle se queda.
    expect(capResult({ lista: [heavy(1)] }, 'lista', [slim])).toEqual({ lista: [heavy(1)] })
  })
})

describe('consultarCalendario', () => {
  it('días con turnos, personas por nombre y material, sin ids ni archivos de evidencia, con «hoy» y la página', async () => {
    utils.listWorkDays.mockResolvedValue([day])
    utils.getWorkDayDetail.mockResolvedValue(detail)
    const result = await lookups.consultarCalendario({ desde: '2026-12-14', hasta: '2026-12-21' }) as Record<string, unknown>
    expect(utils.listWorkDays).toHaveBeenCalledWith('2026-12-14', '2026-12-21')
    expect(result).toMatchObject({
      hoy: { fecha: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) },
      desde: '2026-12-14',
      dias: [{
        titulo: 'Servicio dominical',
        fecha: '2026-12-20',
        dia: 'domingo',
        estado: 'sin iniciar',
        turnos: [{ inicio: '09:00', fin: '12:00', estado: 'en proceso' }],
        personas: ['Ana', 'Luis'],
        material: [{ tipo: 'colección de canciones', nombre: 'Domingo', elementos: 3, titulos: ['Sublime gracia'] }],
        pagina: '/calendario?fecha=2026-12-20',
      }],
    })
    expectMinimal(result)
  })

  // Regresión: un perfil creado sin nombre lleva su correo como nombre, y ese «nombre» salía hacia el proveedor.
  it('una persona cuyo nombre es su correo sale como «Integrante»', async () => {
    expect(lookupName('Ana López')).toBe('Ana López')
    expect(lookupName(EMAIL)).toBe('Integrante')
    utils.listWorkDays.mockResolvedValue([{ ...day, members: [{ ...person, name: EMAIL }, { userId: 'user_def', name: 'Luis', active: true }] }])
    utils.getWorkDayDetail.mockResolvedValue(detail)
    const result = await lookups.consultarCalendario({}) as { dias: { personas: string[] }[] }
    expect(result.dias[0]!.personas).toEqual(['Integrante', 'Luis'])
    expectMinimal(result)
  })

  // El resultado completo de un día, campo por campo: una clave nueva (un id, un correo) haría fallar esta prueba.
  it('un día lleva exactamente estos campos', async () => {
    utils.listWorkDays.mockResolvedValue([day])
    utils.getWorkDayDetail.mockResolvedValue(detail)
    const result = await lookups.consultarCalendario({ desde: '2026-12-14', hasta: '2026-12-21' }) as { dias: unknown[] }
    expect(Object.keys(result).sort()).toEqual(['desde', 'dias', 'hasta', 'hoy', 'pagina', 'total'])
    expect(result.dias).toEqual([{
      titulo: 'Servicio dominical',
      fecha: '2026-12-20',
      dia: 'domingo',
      tipo: 'normal',
      estado: 'sin iniciar',
      auditorio: 'Skykids Auditorium',
      turnos: [{ inicio: '09:00', fin: '12:00', estado: 'en proceso' }],
      personas: ['Ana', 'Luis'],
      material: [{ tipo: 'colección de canciones', nombre: 'Domingo', elementos: 3, titulos: ['Sublime gracia'] }],
      pagina: '/calendario?fecha=2026-12-20',
    }])
  })

  // Regresión: un día con mucho material adjunto pasaba solo de 6 KB y el resultado volvía con `dias: []`.
  it('un día con mucho material conserva el día: pierde los títulos (y, si hace falta, el material) y queda truncado', async () => {
    const materials = Array.from({ length: 8 }, (_, m) => ({
      type: 'song_collection', refId: UUID, name: `Colección ${m}`, itemCount: 10,
      items: Array.from({ length: 10 }, (_, i) => ({ id: UUID, title: `${'Título muy largo '.repeat(6)}${i}` })),
    }))
    utils.listWorkDays.mockResolvedValue([day])
    utils.getWorkDayDetail.mockResolvedValue({ ...detail, materials })
    const result = await lookups.consultarCalendario({}) as { dias: { titulo: string, material?: Record<string, unknown>[] }[], truncado?: boolean }
    expect(result.dias).toHaveLength(1)
    expect(result.dias[0]!.titulo).toBe('Servicio dominical')
    expect(result.truncado).toBe(true)
    expect(JSON.stringify(result).length).toBeLessThanOrEqual(LOOKUP_MAX_CHARS)
    // Los nombres del material siguen; lo que se fue son los títulos.
    expect(result.dias[0]!.material).toHaveLength(8)
    expect(result.dias[0]!.material![0]).toEqual({ tipo: 'colección de canciones', nombre: 'Colección 0', elementos: 10 })
  })

  it('trae el material solo de los primeros cinco días y como mucho 20 días', async () => {
    utils.listWorkDays.mockResolvedValue(Array.from({ length: 25 }, (_, i) => ({ ...day, date: `2026-12-${String(i + 1).padStart(2, '0')}` })))
    utils.getWorkDayDetail.mockResolvedValue(detail)
    const result = await lookups.consultarCalendario({}) as { dias: Record<string, unknown>[], total: number, truncado?: boolean }
    expect(utils.getWorkDayDetail).toHaveBeenCalledTimes(5)
    expect(result.total).toBe(25)
    expect(result.dias.length).toBeLessThanOrEqual(LOOKUP_MAX_ITEMS)
    expect(result.dias[5]).toHaveProperty('materialAdjunto', 1)
  })

  it('un fallo llega como error en español (sin detalle) y solo registra el nombre', async () => {
    utils.listWorkDays.mockRejectedValue(new Error('connection refused at 10.0.0.1'))
    const error = await lookups.consultarCalendario({}).catch((e: unknown) => e) as Error
    expect(String(error)).toBe('No se pudo leer el calendario.')
    expect(console.warn).toHaveBeenCalledWith('[assistant] lookup_failed tool=consultarCalendario')
  })
})

describe('canciones, sonidos y YouTube', () => {
  it('buscarCanciones: título y artista, con el texto de búsqueda', async () => {
    utils.listSongHistory.mockResolvedValue({ items: [{ id: UUID, title: 'Way Maker', artist: 'Sinach', sourceUrl: 'https://letras.com/sinach/way-maker', viewedAt: 'x', viewedBy: person }], nextCursor: null })
    const result = await lookups.buscarCanciones({ consulta: ' way ' })
    expect(utils.listSongHistory).toHaveBeenCalledWith({ limit: 20, q: 'way' })
    expect(result).toEqual({ canciones: [{ titulo: 'Way Maker', artista: 'Sinach' }], pagina: '/canciones' })
    expectMinimal(result)
  })

  it('listarColeccionesDeCanciones: nombres, cantidad y los títulos más recientes de las primeras cinco', async () => {
    const collections = Array.from({ length: 7 }, (_, i) => ({ id: `${UUID.slice(0, -1)}${i}`, name: `Colección ${i}`, itemCount: '2', createdBy: 'user_x', authorName: 'Ana' }))
    utils.listCollectionsQuery.mockResolvedValue(collections)
    utils.collectionItemsQuery.mockResolvedValue([{ id: UUID, title: 'Primera', sourceUrl: 'https://letras.com/a/b' }, { id: UUID, title: 'Segunda' }])
    const result = await lookups.listarColeccionesDeCanciones({}) as { colecciones: Record<string, unknown>[] }
    expect(utils.collectionItemsQuery).toHaveBeenCalledTimes(5)
    expect(result.colecciones[0]).toEqual({ nombre: 'Colección 0', canciones: 2, titulos: ['Primera', 'Segunda'] })
    expect(result.colecciones[6]).toEqual({ nombre: 'Colección 6', canciones: 2 })
    expectMinimal(result)
  })

  it('buscarSonidos: filtra sin acentos, con duración y favorito de quien pregunta', async () => {
    utils.listSounds.mockResolvedValue([sound, { ...sound, name: 'Campana', category: 'Música' }])
    const result = await lookups.buscarSonidos({ consulta: 'efectos' })
    expect(utils.listSounds).toHaveBeenCalledWith('u1')
    expect(result).toEqual({ total: 1, sonidos: [{ nombre: 'Aplausos', categoria: 'Efectos', duracion: '0:05', favorito: true }], pagina: '/soundboard' })
    expectMinimal(result)
  })

  it('listarPacksDeSonidos: nombres de los sonidos visibles de cada pack', async () => {
    utils.listSoundPacks.mockResolvedValue([{ id: UUID, name: 'Niños', author: person, itemCount: 2, soundIds: [UUID, 'oculto'], createdAt: 'x', updatedAt: 'x' }])
    utils.listSounds.mockResolvedValue([sound])
    const result = await lookups.listarPacksDeSonidos({})
    expect(result).toEqual({ packs: [{ nombre: 'Niños', sonidos: 2, nombres: ['Aplausos'] }], pagina: '/soundboard' })
    expectMinimal(result)
  })

  it('buscarVideos y listarPlaylistsDeYoutube: sin miniaturas, ids ni quién lo vio', async () => {
    utils.listHistory.mockResolvedValue({ items: [{ videoId: 'okShortVid1', title: 'Alabanza', channel: 'Iglesia', durationSeconds: 245, thumbnailUrl: 'https://i.ytimg.com/vi/x/hq.jpg', viewedAt: 'x', viewedBy: person }], nextCursor: null })
    const videos = await lookups.buscarVideos({})
    expect(videos).toEqual({ videos: [{ titulo: 'Alabanza', canal: 'Iglesia', duracion: '4:05' }], pagina: '/youtube' })
    expect(JSON.stringify(videos)).not.toContain('okShortVid1')
    expectMinimal(videos)

    utils.listPlaylistsQuery.mockResolvedValue([{ id: UUID, name: 'Domingo', itemCount: 4, covers: ['https://i.ytimg.com/a.jpg'], createdBy: 'user_x' }])
    const lists = await lookups.listarPlaylistsDeYoutube({})
    expect(lists).toEqual({ listas: [{ nombre: 'Domingo', videos: 4 }], pagina: '/youtube' })
    expectMinimal(lists)
  })

  it('cada consulta que falla tiene su texto en español', async () => {
    for (const fn of Object.values(utils)) fn.mockRejectedValue(new Error('x'))
    const texts = await Promise.all([
      lookups.buscarCanciones({}), lookups.listarColeccionesDeCanciones({}), lookups.buscarSonidos({}),
      lookups.listarPacksDeSonidos({}), lookups.buscarVideos({}), lookups.listarPlaylistsDeYoutube({}),
    ].map(p => p.then(() => 'ok', (e: unknown) => String(e))))
    expect(texts.every(text => /^No se pudi?e?r?o?n? leer/.test(text))).toBe(true)
  })
})
