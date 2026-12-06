// Calendario de días de trabajo: lectura por rango en un solo lote sin N+1, detalle con el material resuelto, y las
// escrituras del administrador (crear, editar, estado, borrar) con sus guardas, sus 404/409 y sin días a medias.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { QueryBuilder } from 'drizzle-orm/pg-core'
import { CALENDAR_MESSAGES, DEFAULT_AUDITORIUM } from '../../shared/constants/calendar'
import { authAs, created, expectGuarded, expectStatus, installNitro, loadHandler, makeEvent, sqlText, UUID, UUID2 } from './helpers/nitro'
import { dayMaterialQueries, existingMaterialQueries, insertMaterialsQuery, materialCountSql, missingMaterials, toWorkDayMaterials } from '../../server/utils/work-day-materials'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const admin = authAs({ userId: 'u9', name: 'Pastor', role: 'admin' })
const UUID3 = '11111111-2222-4333-8444-555555555555'
const DAY2 = '22222222-2222-4333-8444-555555555555'

const dayRow = (changes: Record<string, unknown> = {}) => ({
  id: UUID, title: 'Servicio dominical', workDate: '2026-11-22', kind: 'normal', status: 'not_started', auditorium: DEFAULT_AUDITORIUM, materialCount: 2, ...changes,
})
const detailRow = (changes: Record<string, unknown> = {}) => dayRow({ createdBy: 'u9', createdAt: created, updatedAt: created, authorName: 'Pastor', authorStatus: 'active', ...changes })
const slotRow = (changes: Record<string, unknown> = {}) => ({
  id: 's1', workDayId: UUID, startTime: '09:00:00', endTime: '11:00:00', status: 'not_started', endedAt: null, evidenceFileId: null, evidenceFileName: null, ...changes,
})
/** Un turno como lo entrega la API. */
const slot = (changes: Record<string, unknown> = {}) => ({ id: 's1', start: '09:00', end: '11:00', status: 'not_started', endedAt: null, evidence: null, ...changes })
const memberRow = (changes: Record<string, unknown> = {}) => ({ workDayId: UUID, userId: 'u1', name: 'Ana', status: 'active', ...changes })

const body = (changes: Record<string, unknown> = {}) => ({
  title: 'Conferencia de jóvenes',
  date: '2026-11-21',
  kind: 'special',
  auditorium: DEFAULT_AUDITORIUM,
  slots: [{ start: '18:00', end: '20:00' }, { start: '09:00', end: '12:00' }],
  memberIds: ['u1', 'u2'],
  songCollectionIds: [UUID2],
  youtubePlaylistIds: [],
  folderIds: [UUID3],
  ...changes,
})

/** Respuestas de la comprobación previa: cuentas activas, el día (al editar), sus miembros, sus rangos y lo que existe del material. */
const checks = ({ active = ['u1', 'u2'], day = [] as unknown[], current = [] as string[], slots = [] as string[], collections = [UUID2], playlists = [] as string[], folders = [UUID3], packs = [] as string[] } = {}) => [
  active.map(id => ({ id })), day, current.map(id => ({ id })), slots.map(id => ({ id })), collections.map(id => ({ id })), playlists.map(id => ({ id })), folders.map(id => ({ id })), packs.map(id => ({ id })),
]
/** Respuestas del detalle que devuelven crear y editar. */
const detail = (row = detailRow()) => [[row], [slotRow()], [memberRow()], [], [], [], [], [], [], []]

describe('consultas', () => {
  it('el conteo de adjuntos es una subconsulta que no cuenta carpetas en la papelera y nombra el día exterior completo', async () => {
    const sql = sqlText(materialCountSql())
    expect(sql).toContain('SELECT count(*)::int FROM work_day_materials m')
    expect(sql).toContain('m.folder_id IS NULL OR f.deleted_at IS NULL')
    // Regresión: en la consulta por rango (sin join) un `"id"` a secas se resolvería contra `m.id` y el conteo sería 0.
    expect(sql).toContain('m.work_day_id = "work_days"."id"')
    const { listWorkDays } = await import('../../server/utils/work-days')
    const statements: string[] = []
    const builder = new QueryBuilder()
    installNitro([], { useDb: () => Object.assign(builder, { batch: async (queries: { toSQL: () => { sql: string } }[]) => (statements.push(...queries.map(q => q.toSQL().sql)), [[], [], []]) }) })
    await listWorkDays('2026-11-01', '2026-11-30')
    expect(statements).toHaveLength(3)
    expect(statements[0]).toContain('m.work_day_id = "work_days"."id"')
    expect(statements[0]).toContain('order by "work_days"."work_date" asc, "work_days"."id" asc')
    // La foto de cada turno llega por unión externa y solo si sigue visible en el drive (`$1` = 'ready').
    expect(statements[1]).toContain('left join "files" on ("files"."id" = "work_day_slots"."evidence_file_id" and ("files"."deleted_at" is null and "files"."upload_status" = $1))')
    expect(statements[1]).toContain('"work_days"."work_date" >= $2')
  })

  it('las lecturas del material van agrupadas por tipo y ocultan las carpetas en la papelera', () => {
    installNitro([], { useDb: () => new QueryBuilder() })
    const [collections, playlists, folders, songs, videos, packs, packSounds] = dayMaterialQueries(UUID).map(query => query.toSQL().sql)
    expect(collections).toContain('inner join "song_collections"')
    // Con join, drizzle califica la columna exterior de cada conteo.
    expect(collections).toContain('i.collection_id = "song_collections"."id"')
    expect(playlists).toContain('i.playlist_id = "youtube_playlists"."id"')
    expect(folders).toContain('c.parent_id = "folders"."id"')
    expect(playlists).toContain('inner join "youtube_playlists"')
    expect(folders).toContain('"folders"."deleted_at" is null')
    expect(songs).toContain('inner join "songs"')
    expect(songs).not.toContain('lyrics')
    expect(videos).toContain('inner join "youtube_videos"')
    // Packs: el conteo y la lista de sonidos dejan fuera los sonidos cuyo audio está en la papelera.
    expect(packs).toContain('inner join "sound_collections"')
    expect(packs).toContain('i.collection_id = "sound_collections"."id" AND x.deleted_at IS NULL')
    expect(packSounds).toContain('inner join "sounds"')
    expect(packSounds).toContain('"files"."deleted_at" is null')
    // Lo elegido se comprueba con una consulta por tipo; la de carpetas ignora las que están en la papelera.
    const existing = existingMaterialQueries({ songCollectionIds: [UUID], youtubePlaylistIds: [], folderIds: [UUID2], soundCollectionIds: [UUID3] }).map(query => query.toSQL().sql)
    expect(existing).toHaveLength(4)
    expect(existing[2]).toContain('"folders"."deleted_at" is null')
    expect(existing[3]).toContain('from "sound_collections"')
  })

  it('missingMaterials: lo elegido que ya no existe', () => {
    const refs = { songCollectionIds: [UUID], youtubePlaylistIds: [UUID2], folderIds: [UUID3], soundCollectionIds: [DAY2] }
    expect(missingMaterials(refs, [[{ id: UUID }], [{ id: UUID2 }], [{ id: UUID3 }], [{ id: DAY2 }]])).toEqual([])
    expect(missingMaterials(refs, [[{ id: UUID }], [], [], []])).toEqual([UUID2, UUID3, DAY2])
  })

  it('insertMaterialsQuery: una sentencia con todos los adjuntos, o ninguna', () => {
    const fake = installNitro()
    expect(insertMaterialsQuery(UUID, { songCollectionIds: [], youtubePlaylistIds: [], folderIds: [], soundCollectionIds: [] }, 'u9', created)).toBeNull()
    insertMaterialsQuery(UUID, { songCollectionIds: [UUID2], youtubePlaylistIds: [UUID3], folderIds: [DAY2], soundCollectionIds: [UUID] }, 'u9', created)
    expect(fake.calls.find(call => call.method === 'values')!.args[0]).toEqual([
      { workDayId: UUID, addedBy: 'u9', addedAt: created, songCollectionId: UUID2 },
      { workDayId: UUID, addedBy: 'u9', addedAt: created, youtubePlaylistId: UUID3 },
      { workDayId: UUID, addedBy: 'u9', addedAt: created, folderId: DAY2 },
      { workDayId: UUID, addedBy: 'u9', addedAt: created, soundCollectionId: UUID },
    ])
  })

  it('toWorkDayMaterials: cada adjunto con sus elementos (hasta 50) y las carpetas sin elementos', () => {
    const songs = Array.from({ length: 60 }, (_, i) => ({ refId: UUID, id: `s${i}`, title: `Canción ${i}` }))
    const materials = toWorkDayMaterials(
      [{ refId: UUID, name: 'Domingo', itemCount: '60' }],
      [{ refId: UUID2, name: 'Entrada', itemCount: 1 }],
      [{ refId: UUID3, name: 'Fotos', itemCount: null }],
      [...songs, { refId: 'otra', id: 'x', title: 'Ajena' }],
      [{ refId: UUID2, id: 'okShortVid1', title: 'Video' }],
      [{ refId: DAY2, name: 'Juegos', itemCount: 2 }],
      [{ refId: DAY2, id: 'snd-1', title: 'Aplausos' }, { refId: DAY2, id: 'snd-2', title: 'Fanfarria' }],
    )
    expect(materials.map(m => [m.type, m.refId, m.name, m.itemCount, m.items.length])).toEqual([
      ['song_collection', UUID, 'Domingo', 60, 50],
      ['youtube_playlist', UUID2, 'Entrada', 1, 1],
      ['folder', UUID3, 'Fotos', 0, 0],
      ['sound_collection', DAY2, 'Juegos', 2, 2],
    ])
    expect(materials[3]!.items).toEqual([{ id: 'snd-1', title: 'Aplausos' }, { id: 'snd-2', title: 'Fanfarria' }])
    expect(materials[0]!.items[0]).toEqual({ id: 's0', title: 'Canción 0' })
    expect(materials[1]!.items).toEqual([{ id: 'okShortVid1', title: 'Video' }])
  })
})

describe('GET /api/calendario', () => {
  it('devuelve los días del rango con rangos, miembros y cantidad de adjuntos en un solo db.batch de 3 consultas', async () => {
    const fake = installNitro([
      [dayRow(), dayRow({ id: DAY2, title: 'Ensayo', workDate: '2026-11-25', kind: 'special', status: 'in_progress', materialCount: null })],
      [
        slotRow(),
        slotRow({ id: 's2', startTime: '18:00:00', endTime: '20:30:00', status: 'finished', endedAt: created, evidenceFileId: UUID3, evidenceFileName: 'turno-1800-2030.jpg' }),
        // Finalizado con una foto que ya no está visible en el drive: la unión externa no trae el archivo.
        slotRow({ id: 's3', workDayId: DAY2, status: 'finished', endedAt: created }),
      ],
      [memberRow(), memberRow({ userId: 'u2', name: null, status: 'disabled' })],
    ])
    const handler = await loadHandler('api/calendario/index.get.ts')
    const event = makeEvent({ url: '/api/calendario?from=2026-11-01&to=2026-11-30' })
    expect(await handler(event)).toEqual({
      items: [
        {
          id: UUID, title: 'Servicio dominical', date: '2026-11-22', kind: 'normal', status: 'not_started', auditorium: DEFAULT_AUDITORIUM,
          slots: [
            slot(),
            slot({ id: 's2', start: '18:00', end: '20:30', status: 'finished', endedAt: created.toISOString(), evidence: { fileId: UUID3, fileName: 'turno-1800-2030.jpg' } }),
          ],
          members: [{ userId: 'u1', name: 'Ana', active: true }, { userId: 'u2', name: 'Usuario', active: false }],
          materialCount: 2,
        },
        {
          id: DAY2, title: 'Ensayo', date: '2026-11-25', kind: 'special', status: 'in_progress', auditorium: DEFAULT_AUDITORIUM,
          slots: [slot({ id: 's3', status: 'finished', endedAt: created.toISOString() })], members: [], materialCount: 0,
        },
      ],
    })
    expect(event.node.res.getHeader('Cache-Control')).toBe('no-store')
    expect(fake.db.batch).toHaveBeenCalledTimes(1)
    expect((fake.db.batch.mock.calls[0]![0] as unknown[]).length).toBe(3)
    await expectGuarded(handler, { url: '/api/calendario?from=2026-11-01&to=2026-11-30' })
  })

  it.each([
    ['sin fechas', '/api/calendario'],
    ['más de 62 días', '/api/calendario?from=2026-01-01&to=2026-12-31'],
    ['al revés', '/api/calendario?from=2026-11-30&to=2026-11-01'],
  ])('422 %s sin tocar la base', async (_, url) => {
    const fake = installNitro()
    const handler = await loadHandler('api/calendario/index.get.ts')
    await expectStatus(Promise.resolve().then(() => handler(makeEvent({ url }))), 422)
    expect(fake.calls).toHaveLength(0)
  })
})

describe('GET /api/calendario/buscar', () => {
  it('busca por título en cualquier fecha, del más reciente al más antiguo, sin rangos ni miembros', async () => {
    const fake = installNitro([[{ id: UUID, title: 'Retiro de jóvenes', workDate: '2025-03-08', kind: 'special', status: 'finished' }]])
    const handler = await loadHandler('api/calendario/buscar.get.ts')
    const event = makeEvent({ url: '/api/calendario/buscar?q=retiro' })
    expect(await handler(event)).toEqual({
      items: [{ id: UUID, title: 'Retiro de jóvenes', date: '2025-03-08', kind: 'special', status: 'finished' }],
      nextCursor: null,
    })
    expect(event.node.res.getHeader('Cache-Control')).toBe('no-store')
    const where = sqlText(fake.calls.find(c => c.method === 'where')!.args[0])
    expect(where).toMatch(/"work_days"."title" ILIKE \$\d+/)
    expect(where).toContain('%retiro%')
    expect(where).not.toContain('work_date" >=')
    expect(sqlText(fake.calls.find(c => c.method === 'orderBy')!.args[0])).toContain('desc')
    expect(fake.calls.find(c => c.method === 'limit')!.args[0]).toBe(20)
  })

  it('página llena → cursor de la última fila, que la siguiente petición usa', async () => {
    const rows = Array.from({ length: 20 }, (_, i) => dayRow({ id: `${UUID.slice(0, -2)}${String(i).padStart(2, '0')}`, workDate: `2026-01-${String(28 - i).padStart(2, '0')}` }))
    const fake = installNitro([rows, []])
    const handler = await loadHandler('api/calendario/buscar.get.ts')
    const page = await handler(makeEvent({ url: '/api/calendario/buscar?q=servicio' })) as { nextCursor: string }
    expect(page.nextCursor).toBe(Buffer.from(JSON.stringify({ v: '2026-01-09', id: rows[19]!.id })).toString('base64url'))
    await handler(makeEvent({ url: `/api/calendario/buscar?q=servicio&cursor=${page.nextCursor}` }))
    const second = sqlText(fake.calls.filter(c => c.method === 'where')[1]!.args[0])
    expect(second).toContain('2026-01-09')
    expect(second).toContain('::date')
  })

  it('exige texto y sesión de equipo; un cursor inválido es 422', async () => {
    installNitro()
    const handler = await loadHandler('api/calendario/buscar.get.ts')
    await expectStatus(Promise.resolve().then(() => handler(makeEvent({ url: '/api/calendario/buscar' }))), 422)
    await expectStatus(Promise.resolve().then(() => handler(makeEvent({ url: '/api/calendario/buscar?q=a&cursor=zzz' }))), 422)
    await expectGuarded(handler, { url: '/api/calendario/buscar?q=retiro' })
  })
})

describe('GET /api/calendario/:id', () => {
  it('trae el día con su autor y el material resuelto en un solo viaje', async () => {
    const fake = installNitro([
      [detailRow({ authorStatus: 'removed' })],
      [slotRow()],
      [memberRow()],
      [{ refId: UUID2, name: 'Domingo', itemCount: 1 }],
      [{ refId: UUID3, name: 'Entrada', itemCount: 2 }],
      [{ refId: DAY2, name: 'Fotos', itemCount: 4 }],
      [{ refId: UUID2, id: 'song-1', title: 'Canción' }],
      [{ refId: UUID3, id: 'okShortVid1', title: 'Video 1' }, { refId: UUID3, id: 'okShortVid2', title: 'Video 2' }],
      [{ refId: UUID, name: 'Juegos de hoy', itemCount: 1 }],
      [{ refId: UUID, id: 'snd-1', title: 'Aplausos' }],
    ])
    const handler = await loadHandler('api/calendario/[id]/index.get.ts')
    const event = makeEvent({ params: { id: UUID } })
    expect(await handler(event)).toEqual({
      id: UUID, title: 'Servicio dominical', date: '2026-11-22', kind: 'normal', status: 'not_started', auditorium: DEFAULT_AUDITORIUM,
      slots: [slot()],
      members: [{ userId: 'u1', name: 'Ana', active: true }],
      materialCount: 2,
      materials: [
        { type: 'song_collection', refId: UUID2, name: 'Domingo', itemCount: 1, items: [{ id: 'song-1', title: 'Canción' }] },
        { type: 'youtube_playlist', refId: UUID3, name: 'Entrada', itemCount: 2, items: [{ id: 'okShortVid1', title: 'Video 1' }, { id: 'okShortVid2', title: 'Video 2' }] },
        { type: 'folder', refId: DAY2, name: 'Fotos', itemCount: 4, items: [] },
        { type: 'sound_collection', refId: UUID, name: 'Juegos de hoy', itemCount: 1, items: [{ id: 'snd-1', title: 'Aplausos' }] },
      ],
      createdBy: { userId: 'u9', name: 'Pastor', active: false },
      createdAt: created.toISOString(),
      updatedAt: created.toISOString(),
    })
    expect(event.node.res.getHeader('Cache-Control')).toBe('no-store')
    expect(fake.db.batch).toHaveBeenCalledTimes(1)
    await expectGuarded(handler, { params: { id: UUID } })
  })

  it('404 si el día no existe o el id no es un uuid', async () => {
    installNitro([[], [], [], [], [], [], [], [], [], []])
    const handler = await loadHandler('api/calendario/[id]/index.get.ts')
    const error = await expectStatus(Promise.resolve().then(() => handler(makeEvent({ params: { id: UUID } }))), 404)
    expect(error.message).toBe(CALENDAR_MESSAGES.notFound)
    await expectStatus(Promise.resolve().then(() => handler(makeEvent({ params: { id: 'abc' } }))), 404)
  })
})

describe('POST /api/calendario', () => {
  it('solo administradores: editor 403, sin sesión 401', async () => {
    installNitro()
    const handler = await loadHandler('api/calendario/index.post.ts')
    await expectGuarded(handler, { body: body() }, 'admin')
  })

  it('crea el día, sus rangos ordenados, miembros y adjuntos en un solo db.batch (201)', async () => {
    vi.useFakeTimers({ now: created, toFake: ['Date'] })
    const fake = installNitro([...checks(), [], [], [], [], ...detail()])
    const handler = await loadHandler('api/calendario/index.post.ts')
    const event = makeEvent({ auth: admin, body: body({ title: '  Conferencia de jóvenes  ' }) })
    await handler(event)
    expect(event.node.res.statusCode).toBe(201)

    // Tres lotes: comprobación, escritura y lectura del detalle.
    expect(fake.db.batch).toHaveBeenCalledTimes(3)
    expect((fake.db.batch.mock.calls[1]![0] as unknown[]).length).toBe(4)
    const values = fake.calls.filter(call => call.method === 'values').map(call => call.args[0]) as Record<string, unknown>[]
    const id = (values[0] as { id: string }).id
    expect(values[0]).toEqual({
      id, title: 'Conferencia de jóvenes', workDate: '2026-11-21', kind: 'special', auditorium: DEFAULT_AUDITORIUM,
      createdBy: 'u9', createdAt: created, updatedAt: created,
    })
    expect(values[1]).toEqual([
      { workDayId: id, startTime: '09:00', endTime: '12:00' },
      { workDayId: id, startTime: '18:00', endTime: '20:00' },
    ])
    expect(values[2]).toEqual([{ workDayId: id, userId: 'u1' }, { workDayId: id, userId: 'u2' }])
    expect(values[3]).toEqual([
      { workDayId: id, addedBy: 'u9', addedAt: created, songCollectionId: UUID2 },
      { workDayId: id, addedBy: 'u9', addedAt: created, folderId: UUID3 },
    ])
  })

  it('sin miembros ni material el lote solo lleva el día y sus rangos; un estado en el cuerpo se ignora (nace «Sin iniciar»)', async () => {
    const fake = installNitro([...checks({ active: [], collections: [], folders: [] }), [], [], ...detail()])
    const handler = await loadHandler('api/calendario/index.post.ts')
    await handler(makeEvent({ auth: admin, body: body({ status: 'finished', memberIds: [], songCollectionIds: [], folderIds: [] }) }))
    expect((fake.db.batch.mock.calls[1]![0] as unknown[]).length).toBe(2)
    expect(fake.calls.find(call => call.method === 'values')!.args[0]).not.toHaveProperty('status')
  })

  it('422 sin tipo, aunque la fecha sea domingo: no se guarda nada por suposición', async () => {
    const fake = installNitro()
    const handler = await loadHandler('api/calendario/index.post.ts')
    const error = await expectStatus(Promise.resolve(handler(makeEvent({ auth: admin, body: body({ date: '2026-11-22', kind: '' }) }))), 422)
    expect(error.data).toEqual({ errors: { kind: CALENDAR_MESSAGES.kindRequired } })
    expect(fake.calls).toHaveLength(0)
  })

  it('409 si una persona elegida ya no está activa; no se escribe nada', async () => {
    const fake = installNitro(checks({ active: ['u1'] }))
    const handler = await loadHandler('api/calendario/index.post.ts')
    const error = await expectStatus(Promise.resolve(handler(makeEvent({ auth: admin, body: body() }))), 409)
    expect(error.message).toBe(CALENDAR_MESSAGES.memberUnavailable)
    expect(error.data).toEqual({ code: 'member_unavailable', ids: ['u2'] })
    expect(fake.db.batch).toHaveBeenCalledTimes(1)
    expect(fake.calls.some(call => call.method === 'insert')).toBe(false)
  })

  it('409 si parte del material ya no existe; no se escribe nada', async () => {
    const fake = installNitro(checks({ folders: [] }))
    const handler = await loadHandler('api/calendario/index.post.ts')
    const error = await expectStatus(Promise.resolve(handler(makeEvent({ auth: admin, body: body() }))), 409)
    expect(error.message).toBe(CALENDAR_MESSAGES.materialUnavailable)
    expect(error.data).toEqual({ code: 'material_unavailable', ids: [UUID3] })
    expect(fake.calls.some(call => call.method === 'insert')).toBe(false)
  })

  it('adjunta packs de sonidos como cuarto tipo de material; un pack que ya no existe responde 409 sin escribir', async () => {
    vi.useFakeTimers({ now: created, toFake: ['Date'] })
    let fake = installNitro([...checks({ packs: [DAY2] }), [], [], [], [], ...detail()])
    const handler = await loadHandler('api/calendario/index.post.ts')
    await handler(makeEvent({ auth: admin, body: body({ songCollectionIds: [], folderIds: [], soundCollectionIds: [DAY2] }) }))
    const values = fake.calls.filter(call => call.method === 'values').map(call => call.args[0]) as Record<string, unknown>[]
    const id = (values[0] as { id: string }).id
    expect(values[3]).toEqual([{ workDayId: id, addedBy: 'u9', addedAt: created, soundCollectionId: DAY2 }])

    fake = installNitro(checks({ packs: [] }))
    const error = await expectStatus(Promise.resolve(handler(makeEvent({ auth: admin, body: body({ soundCollectionIds: [DAY2] }) }))), 409)
    expect(error.data).toEqual({ code: 'material_unavailable', ids: [DAY2] })
    expect(fake.calls.some(call => call.method === 'insert')).toBe(false)
  })

  it('borrar un pack quita su adjunto por cascada (el día se queda) y lo cuenta con el resto del material', async () => {
    const { workDayMaterials } = await import('../../server/db/schema')
    const { getTableConfig } = await import('drizzle-orm/pg-core')
    const config = getTableConfig(workDayMaterials)
    const fk = config.foreignKeys.find(key => key.reference().columns.some(column => column.name === 'sound_collection_id'))!
    expect(fk.onDelete).toBe('cascade')
    expect(sqlText(config.checks.find(check => check.name === 'work_day_materials_one_ref')!.value)).toContain('"sound_collection_id") = 1')
    // El conteo de la lista y del calendario cuenta cada fila de material que no sea una carpeta en la papelera.
    expect(sqlText(materialCountSql())).toContain('m.folder_id IS NULL OR f.deleted_at IS NULL')
  })

  it('si el material se borra justo antes de escribir, la clave foránea falla y responde 409; otros fallos se propagan', async () => {
    const fk = Object.assign(new Error('fk'), { cause: { code: '23503' } })
    installNitro([...checks(), fk])
    const handler = await loadHandler('api/calendario/index.post.ts')
    const error = await expectStatus(Promise.resolve(handler(makeEvent({ auth: admin, body: body() }))), 409)
    expect(error.data).toEqual({ code: 'material_unavailable', ids: [] })

    installNitro([...checks(), Object.assign(new Error('fk'), { code: '23503' })])
    await expectStatus(Promise.resolve(handler(makeEvent({ auth: admin, body: body() }))), 409)

    installNitro([...checks(), new Error('sin conexión')])
    await expect(Promise.resolve(handler(makeEvent({ auth: admin, body: body() })))).rejects.toThrow('sin conexión')
  })
})

describe('PATCH /api/calendario/:id', () => {
  const options = (changes: Record<string, unknown> = {}) => ({ auth: admin, method: 'PATCH', params: { id: UUID }, body: body(changes) })

  it('solo administradores', async () => {
    installNitro()
    const handler = await loadHandler('api/calendario/[id]/index.patch.ts')
    await expectGuarded(handler, { method: 'PATCH', params: { id: UUID }, body: body() }, 'admin')
  })

  it('guarda los datos y reemplaza miembros y adjuntos en un solo db.batch; al final vuelve a derivar el estado del día', async () => {
    vi.useFakeTimers({ now: created, toFake: ['Date'] })
    const fake = installNitro([...checks({ day: [{ id: UUID }] }), [], [], [], [], [], [], [], [], ...detail()])
    const handler = await loadHandler('api/calendario/[id]/index.patch.ts')
    expect(await handler(makeEvent(options({ status: 'finished' })))).toMatchObject({ id: UUID })
    // Actualizar + 3 borrados + 3 inserciones + derivar el estado.
    expect((fake.db.batch.mock.calls[1]![0] as unknown[]).length).toBe(8)
    const sets = fake.calls.filter(call => call.method === 'set').map(call => call.args[0] as Record<string, unknown>)
    // El estado del cuerpo se ignora: no se escribe con los datos.
    expect(sets[0]).toEqual({ title: 'Conferencia de jóvenes', workDate: '2026-11-21', kind: 'special', auditorium: DEFAULT_AUDITORIUM, updatedAt: created })
    const derived = sqlText(sets.at(-1)!.status)
    expect(derived).toContain(`bool_and(s.status = 'finished')`)
    expect(derived).toContain('s.work_day_id = "work_days"."id"')
    expect(fake.calls.filter(call => call.method === 'delete')).toHaveLength(3)
  })

  it('los rangos que llegan con su id se conservan (solo cambian sus horas); los demás nacen y los que faltan se borran', async () => {
    const S1 = 'aaaaaaaa-1111-4111-8111-111111111111'
    const S2 = 'bbbbbbbb-2222-4222-8222-222222222222'
    const STALE = 'cccccccc-3333-4333-8333-333333333333'
    // El día tiene S1 y S2. Llegan S1 (con otra hora), uno con un id que ya no es del día y uno nuevo.
    const fake = installNitro([...checks({ day: [{ id: UUID }], slots: [S1, S2] }), [], [], [], [], [], [], [], [], [], ...detail()])
    const handler = await loadHandler('api/calendario/[id]/index.patch.ts')
    await handler(makeEvent(options({ slots: [{ id: S1, start: '08:00', end: '10:00' }, { id: STALE, start: '11:00', end: '12:00' }, { start: '18:00', end: '20:00' }] })))
    expect((fake.db.batch.mock.calls[1]![0] as unknown[]).length).toBe(9)
    const sets = fake.calls.filter(call => call.method === 'set').map(call => call.args[0])
    // El rango conservado: ni estado ni foto se tocan.
    expect(sets[1]).toEqual({ startTime: '08:00', endTime: '10:00' })
    const wheres = fake.calls.filter(call => call.method === 'where').map(call => sqlText(call.args[0]))
    // Se borran los que no siguen (S2), nunca el conservado.
    expect(wheres.some(text => text.includes('not in') && text.includes(S1) && !text.includes(S2))).toBe(true)
    const inserted = fake.calls.filter(call => call.method === 'values').map(call => call.args[0])[0]
    expect(inserted).toEqual([{ workDayId: UUID, startTime: '11:00', endTime: '12:00' }, { workDayId: UUID, startTime: '18:00', endTime: '20:00' }])
  })

  it('alguien ya asignado puede seguir aunque su cuenta se haya desactivado; alguien nuevo inactivo, no', async () => {
    installNitro([...checks({ active: ['u1'], day: [{ id: UUID }], current: ['u2'] }), [], [], [], [], [], [], [], [], ...detail()])
    const handler = await loadHandler('api/calendario/[id]/index.patch.ts')
    await expect(Promise.resolve(handler(makeEvent(options())))).resolves.toMatchObject({ id: UUID })

    installNitro(checks({ active: ['u1'], day: [{ id: UUID }], current: [] }))
    const error = await expectStatus(Promise.resolve(handler(makeEvent(options()))), 409)
    expect(error.data).toEqual({ code: 'member_unavailable', ids: ['u2'] })
  })

  it('404 si el día ya no existe, sin escribir; 422 con datos inválidos', async () => {
    const fake = installNitro(checks())
    const handler = await loadHandler('api/calendario/[id]/index.patch.ts')
    await expectStatus(Promise.resolve(handler(makeEvent(options()))), 404)
    expect(fake.calls.some(call => call.method === 'update')).toBe(false)
    await expectStatus(Promise.resolve(handler(makeEvent(options({ slots: [] })))), 422)
    await expectStatus(Promise.resolve().then(() => handler(makeEvent({ ...options(), params: { id: 'x' } }))), 404)
  })
})

const SLOT = 'aaaaaaaa-1111-4111-8111-111111111111'
const FILE = 'ffffffff-4444-4444-8444-444444444444'
const editor = authAs({ userId: 'u1', name: 'Ana', role: 'editor' })
/** Lectura que explica por qué no se escribió nada: el día, el turno y la asignación. */
const refusal = ({ day = true, slot = true, member = true } = {}) => [day ? [{ id: UUID }] : [], slot ? [{ id: SLOT }] : [], member ? [{ id: 'u1' }] : []]
const wheres = (fake: ReturnType<typeof installNitro>) => fake.calls.filter(call => call.method === 'where').map(call => sqlText(call.args[0]))

describe('PATCH /api/calendario/:id/estado (iniciar el día)', () => {
  const patch = (auth: typeof admin, status = 'in_progress') => makeEvent({ auth, method: 'PATCH', params: { id: UUID }, body: { status } })

  it('quien está asignado inicia todos los turnos sin iniciar; la condición de miembro va en el mismo UPDATE y el día se deriva en el lote', async () => {
    const fake = installNitro([[{ id: SLOT }], []])
    const handler = await loadHandler('api/calendario/[id]/estado.patch.ts')
    expect(await handler(patch(editor))).toEqual({ id: UUID, status: 'in_progress' })
    expect(fake.db.batch).toHaveBeenCalledTimes(1)
    expect((fake.db.batch.mock.calls[0]![0] as unknown[]).length).toBe(2)
    expect(fake.calls.find(call => call.method === 'set')!.args[0]).toEqual({ status: 'in_progress' })
    const text = wheres(fake)[0]!
    expect(text).toContain('exists (select 1 from work_day_members m where m.work_day_id =')
    expect(text).toContain('not_started')
    expect(fake.calls.filter(call => call.method === 'select')).toHaveLength(0)
    await expectGuarded(handler, { method: 'PATCH', params: { id: UUID }, body: { status: 'in_progress' } })
  })

  it('sin turnos por iniciar no pasa nada si la persona está asignada', async () => {
    installNitro([[], [], ...refusal()])
    const handler = await loadHandler('api/calendario/[id]/estado.patch.ts')
    expect(await handler(patch(editor))).toEqual({ id: UUID, status: 'in_progress' })
  })

  it('403 not_assigned para quien no está asignado, también si administra', async () => {
    installNitro([[], [], ...refusal({ member: false })])
    const handler = await loadHandler('api/calendario/[id]/estado.patch.ts')
    const error = await expectStatus(Promise.resolve(handler(patch(admin))), 403)
    expect(error.message).toBe(CALENDAR_MESSAGES.notAssigned)
    expect(error.data).toEqual({ code: 'not_assigned' })
  })

  it('404 si el día ya no existe', async () => {
    installNitro([[], [], ...refusal({ day: false, slot: false, member: false })])
    const handler = await loadHandler('api/calendario/[id]/estado.patch.ts')
    const error = await expectStatus(Promise.resolve(handler(patch(editor))), 404)
    expect(error.message).toBe(CALENDAR_MESSAGES.notFound)
  })

  it('finalizar el día entero se rechaza (409 evidence_required) sin tocar la base; 422 con un estado desconocido o «Sin iniciar»', async () => {
    const fake = installNitro()
    const handler = await loadHandler('api/calendario/[id]/estado.patch.ts')
    const error = await expectStatus(Promise.resolve(handler(patch(editor, 'finished'))), 409)
    expect(error.data).toEqual({ code: 'evidence_required' })
    await expectStatus(Promise.resolve(handler(patch(editor, 'listo'))), 422)
    await expectStatus(Promise.resolve(handler(patch(editor, 'not_started'))), 422)
    expect(fake.calls).toHaveLength(0)
  })
})

describe('PATCH /api/calendario/:id/rangos/:slotId/estado', () => {
  const patch = (auth: typeof admin, body: Record<string, unknown>) => makeEvent({ auth, method: 'PATCH', params: { id: UUID, slotId: SLOT }, body })

  it('quien está asignado inicia un turno: una escritura con la condición de miembro, y el día se deriva en el mismo lote', async () => {
    const fake = installNitro([[{ id: SLOT }], []])
    const handler = await loadHandler('api/calendario/[id]/rangos/[slotId]/estado.patch.ts')
    expect(await handler(patch(editor, { status: 'in_progress' }))).toEqual({ id: UUID, slotId: SLOT, status: 'in_progress' })
    // Volver a «En proceso» no toca la foto: se conserva hasta que otra la reemplace.
    expect(fake.calls.find(call => call.method === 'set')!.args[0]).toEqual({ status: 'in_progress', endedAt: null, endedBy: null })
    expect((fake.db.batch.mock.calls[0]![0] as unknown[]).length).toBe(2)
    expect(wheres(fake)[0]).toContain('work_day_members m')
    expect(fake.calls.filter(call => call.method === 'select')).toHaveLength(0)
    await expectGuarded(handler, { method: 'PATCH', params: { id: UUID, slotId: SLOT }, body: { status: 'in_progress' } })
  })

  it('finalizar guarda quién, cuándo y la foto; la foto se comprueba en la misma escritura', async () => {
    vi.useFakeTimers({ now: created, toFake: ['Date'] })
    const fake = installNitro([[{ id: SLOT }], []])
    const handler = await loadHandler('api/calendario/[id]/rangos/[slotId]/estado.patch.ts')
    expect(await handler(patch(editor, { status: 'finished', fileId: FILE }))).toEqual({ id: UUID, slotId: SLOT, status: 'finished' })
    expect(fake.calls.find(call => call.method === 'set')!.args[0]).toEqual({ status: 'finished', endedAt: created, endedBy: 'u1', evidenceFileId: FILE })
    const text = wheres(fake)[0]!
    // Una imagen lista y visible, en la carpeta de evidencia del día, subida por quien finaliza y sin usar en otro turno.
    expect(text).toContain('d.evidence_folder_id = f.folder_id')
    expect(text).toContain(`f.upload_status = 'ready' and f.deleted_at is null and f.category = 'image' and f.uploaded_by =`)
    expect(text).toContain('not exists (select 1 from work_day_slots o where o.evidence_file_id =')
    expect(text).toContain(FILE)
  })

  it('409 evidence_required al finalizar sin foto, sin tocar la base', async () => {
    const fake = installNitro()
    const handler = await loadHandler('api/calendario/[id]/rangos/[slotId]/estado.patch.ts')
    const error = await expectStatus(Promise.resolve(handler(patch(editor, { status: 'finished' }))), 409)
    expect(error.message).toBe(CALENDAR_MESSAGES.evidenceRequired)
    expect(error.data).toEqual({ code: 'evidence_required' })
    expect(fake.calls).toHaveLength(0)
  })

  it('409 evidence_invalid si la foto no sirve (el día, el turno y la asignación están bien)', async () => {
    installNitro([[], [], ...refusal()])
    const handler = await loadHandler('api/calendario/[id]/rangos/[slotId]/estado.patch.ts')
    const error = await expectStatus(Promise.resolve(handler(patch(editor, { status: 'finished', fileId: FILE }))), 409)
    expect(error.message).toBe(CALENDAR_MESSAGES.evidenceInvalid)
    expect(error.data).toEqual({ code: 'evidence_invalid' })
  })

  it('403 not_assigned para quien no está asignado, también si administra', async () => {
    installNitro([[], [], ...refusal({ member: false }), [], [], ...refusal({ member: false })])
    const handler = await loadHandler('api/calendario/[id]/rangos/[slotId]/estado.patch.ts')
    const error = await expectStatus(Promise.resolve(handler(patch(admin, { status: 'in_progress' }))), 403)
    expect(error.data).toEqual({ code: 'not_assigned' })
    await expectStatus(Promise.resolve(handler(patch(admin, { status: 'finished', fileId: FILE }))), 403)
  })

  it('404 si el día o el turno ya no existen (o los ids no son uuid); 422 con un estado desconocido o una foto mal formada', async () => {
    installNitro([[], [], ...refusal({ slot: false }), [], [], ...refusal()])
    const handler = await loadHandler('api/calendario/[id]/rangos/[slotId]/estado.patch.ts')
    await expectStatus(Promise.resolve(handler(patch(editor, { status: 'in_progress' }))), 404)
    // Todo existe y aun así no se escribió (el turno cambió entre medias): 404.
    await expectStatus(Promise.resolve(handler(patch(editor, { status: 'in_progress' }))), 404)
    await expectStatus(Promise.resolve().then(() => handler(makeEvent({ auth: editor, method: 'PATCH', params: { id: UUID, slotId: 'x' }, body: { status: 'in_progress' } }))), 404)
    await expectStatus(Promise.resolve(handler(patch(editor, { status: 'not_started' }))), 422)
    await expectStatus(Promise.resolve(handler(patch(editor, { status: 'finished', fileId: 'foto' }))), 422)
  })
})

describe('POST /api/calendario/:id/rangos/:slotId/evidencia', () => {
  const post = (auth: typeof admin) => makeEvent({ auth, method: 'POST', params: { id: UUID, slotId: SLOT } })
  const dayRead = (folderId: string | null = null) => [{ title: 'Servicio: domingo', workDate: '2026-11-22', folderId }]
  const slotsRead = [{ id: SLOT, startTime: '18:00:00', endTime: '20:00:00' }, { id: 's0', startTime: '09:00:00', endTime: '11:00:00' }]

  it('la primera vez crea la carpeta del día en la raíz del drive, la guarda en el día y registra la actividad, en un lote', async () => {
    const fake = installNitro([dayRead(), slotsRead, [{ id: 'u1' }], [], [], [], []])
    const handler = await loadHandler('api/calendario/[id]/rangos/[slotId]/evidencia.post.ts')
    const result = await handler(post(editor)) as { folderId: string, fileName: string }
    expect(result.fileName).toBe('turno-1800-2000.jpg')
    const values = fake.calls.filter(call => call.method === 'values').map(call => call.args[0]) as Record<string, unknown>[]
    // Del primer inicio al último fin del día, sin dos puntos; el título, sin caracteres prohibidos.
    expect(values[0]).toEqual({ id: result.folderId, name: 'Servicio- domingo 2026-11-22 0900-2000', parentId: null, createdBy: 'u1' })
    expect(values[1]).toMatchObject({ action: 'folder.create', targetId: result.folderId, actorId: 'u1' })
    expect(fake.calls.find(call => call.method === 'set')!.args[0]).toEqual({ evidenceFolderId: result.folderId })
    expect((fake.db.batch.mock.calls[1]![0] as unknown[]).length).toBe(3)
    await expectGuarded(handler, { method: 'POST', params: { id: UUID, slotId: SLOT } })
  })

  it('si el nombre ya existe en la raíz recibe sufijo', async () => {
    const fake = installNitro([dayRead(), slotsRead, [{ id: 'u1' }], [{ name: 'Servicio- domingo 2026-11-22 0900-2000' }], [], [], []])
    const handler = await loadHandler('api/calendario/[id]/rangos/[slotId]/evidencia.post.ts')
    await handler(post(editor))
    expect(fake.calls.find(call => call.method === 'values')!.args[0]).toMatchObject({ name: 'Servicio- domingo 2026-11-22 0900-2000 (2)' })
  })

  it('con la carpeta ya creada y visible la reutiliza sin escribir nada', async () => {
    const fake = installNitro([dayRead(UUID3), slotsRead, [{ id: 'u1' }]])
    const handler = await loadHandler('api/calendario/[id]/rangos/[slotId]/evidencia.post.ts')
    expect(await handler(post(editor))).toEqual({ folderId: UUID3, fileName: 'turno-1800-2000.jpg' })
    expect(fake.calls.some(call => call.method === 'insert')).toBe(false)
    // La carpeta en la papelera no cuenta: la unión la ignora y se crearía otra.
    expect(fake.calls.filter(call => call.method === 'leftJoin').map(call => sqlText(call.args[1])).join(' ')).toContain('"folders"."deleted_at" is null')
  })

  it('403 not_assigned si no está asignado (también si administra) y 404 si el día o el turno no existen; nada se crea', async () => {
    const fake = installNitro([dayRead(), slotsRead, [], [], slotsRead, [{ id: 'u1' }], dayRead(), [], [{ id: 'u1' }]])
    const handler = await loadHandler('api/calendario/[id]/rangos/[slotId]/evidencia.post.ts')
    const error = await expectStatus(Promise.resolve(handler(post(admin))), 403)
    expect(error.data).toEqual({ code: 'not_assigned' })
    await expectStatus(Promise.resolve(handler(post(editor))), 404)
    await expectStatus(Promise.resolve(handler(post(editor))), 404)
    expect(fake.calls.some(call => call.method === 'insert')).toBe(false)
  })
})

describe('DELETE /api/calendario/:id', () => {
  it('borra el día (204); sus rangos, miembros y adjuntos se van por cascada', async () => {
    const fake = installNitro([[{ id: UUID }]])
    const handler = await loadHandler('api/calendario/[id]/index.delete.ts')
    const event = makeEvent({ auth: admin, method: 'DELETE', params: { id: UUID } })
    expect(await handler(event)).toBeNull()
    expect(event.node.res.statusCode).toBe(204)
    expect(fake.calls.filter(call => call.method === 'delete')).toHaveLength(1)
    await expectGuarded(handler, { method: 'DELETE', params: { id: UUID } }, 'admin')
  })

  it('404 si ya no existe', async () => {
    installNitro([[]])
    const handler = await loadHandler('api/calendario/[id]/index.delete.ts')
    await expectStatus(Promise.resolve(handler(makeEvent({ auth: admin, method: 'DELETE', params: { id: UUID } }))), 404)
  })
})

describe('GET /api/calendario/miembros', () => {
  it('lista las cuentas activas con su rol, solo para administradores', async () => {
    installNitro([[{ id: 'u1', name: 'Ana', role: 'editor' }, { id: 'u9', name: 'Pastor', role: 'admin' }]])
    const handler = await loadHandler('api/calendario/miembros.get.ts')
    expect(await handler(makeEvent({ auth: admin }))).toEqual({
      items: [{ id: 'u1', name: 'Ana', role: 'editor' }, { id: 'u9', name: 'Pastor', role: 'admin' }],
    })
    await expectGuarded(handler, {}, 'admin')
  })
})
