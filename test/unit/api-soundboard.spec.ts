// Panel de sonidos (`/soundboard`): carpeta del sistema, lista con favoritos propios, alta con las comprobaciones en una
// sentencia (409 `sound_invalid` / `soundboard_full`), borrado a la papelera con `skipped`, favoritos idempotentes y
// packs (permisos de autor o admin, conteo sin sonidos en la papelera, tope por pack).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { QueryBuilder } from 'drizzle-orm/pg-core'
import { SOUNDBOARD_MESSAGES, SOUND_INSTANT_MAX_BYTES, SOUND_MAX_BYTES, SOUND_MAX_COUNT, SOUND_PACK_MAX_SOUNDS } from '../../shared/constants/soundboard'
import { authAs, created, expectGuarded, expectStatus, installNitro, loadHandler, makeEvent, sqlText, UUID, UUID2 } from './helpers/nitro'
import { canDeleteSound, listSoundsQuery, ownSoundByFileQuery, soundDetailQuery, toSound } from '../../server/utils/sounds'
import { canManageSoundPack, listSoundPacksQuery, toSoundPack } from '../../server/utils/sound-collections'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const otherEditor = authAs({ userId: 'u2', name: 'Luis', role: 'editor' })
const admin = authAs({ userId: 'u9', name: 'Pastor', role: 'admin' })
const UUID3 = '11111111-2222-4333-8444-555555555555'
const FOLDER = '22222222-2222-4333-8444-555555555555'

const soundRow = (changes: Record<string, unknown> = {}) => ({
  id: UUID, name: 'Aplausos', category: 'Juegos', fileId: UUID2, extension: 'mp3', durationMs: 4200,
  createdBy: 'u1', createdAt: created, authorName: 'Ana', authorStatus: 'active', isFavorite: true, ...changes,
})
const packRow = (changes: Record<string, unknown> = {}) => ({
  id: UUID3, name: 'Juegos de hoy', createdBy: 'u1', createdAt: created, updatedAt: created, authorName: 'Ana', authorStatus: 'active', soundIds: [UUID], ...changes,
})

/** Lo que responde el turno del archivo (`soundFileTurn`): la primera sentencia del lote del alta y del descarte. */
const TURN = { rows: [{ '?column?': 1 }] }

/** Las sentencias de `db.batch` del lote `index` (0 = el primero). */
const batchSize = (fake: ReturnType<typeof installNitro>, index = 0) => (fake.db.batch.mock.calls[index]![0] as unknown[]).length

describe('consultas', () => {
  it('la lista solo trae sonidos con audio visible y el favorito es de quien pide', () => {
    installNitro([], { useDb: () => new QueryBuilder() })
    const query = listSoundsQuery('u7').toSQL()
    expect(query.sql).toContain('inner join "files" on ("files"."id" = "sounds"."file_id" and ("files"."deleted_at" is null and "files"."upload_status" = $')
    expect(query.sql).toContain('fav.sound_id = "sounds"."id" and fav.user_id = $1')
    expect(query.params[0]).toBe('u7')
    expect(query.sql).toContain('order by "sounds"."category" asc, "sounds"."name" asc, "sounds"."id" asc')
  })

  it('los packs traen los ids de sus sonidos visibles en la misma sentencia', () => {
    installNitro([], { useDb: () => new QueryBuilder() })
    const sql = listSoundPacksQuery().toSQL().sql
    expect(sql).toContain('json_agg(i.sound_id ORDER BY i.added_at, i.sound_id)')
    expect(sql).toContain('i.collection_id = "sound_collections"."id" AND f.deleted_at IS NULL')
    expect(sql).toContain('order by "sound_collections"."updated_at" desc')
  })

  it('autor o admin borran sonidos y cambian packs', () => {
    for (const can of [canDeleteSound, canManageSoundPack]) {
      expect(can({ userId: 'u1', role: 'editor' }, { createdBy: 'u1' })).toBe(true)
      expect(can({ userId: 'u2', role: 'editor' }, { createdBy: 'u1' })).toBe(false)
      expect(can({ userId: 'u9', role: 'admin' }, { createdBy: 'u1' })).toBe(true)
      expect(can({ userId: 'u3', role: null }, { createdBy: 'u1' })).toBe(false)
    }
  })

  it('toSound y toSoundPack: favorito nulo = no, ids como texto JSON o ausentes', () => {
    expect(toSound(soundRow({ isFavorite: null })).isFavorite).toBe(false)
    expect(toSoundPack(packRow({ soundIds: `["${UUID}","${UUID2}"]` }))).toMatchObject({ itemCount: 2, soundIds: [UUID, UUID2] })
    expect(toSoundPack(packRow({ soundIds: null }))).toMatchObject({ itemCount: 0, soundIds: [] })
  })
})

describe('POST /api/soundboard/carpeta', () => {
  it('devuelve la carpeta viva sin escribir', async () => {
    const fake = installNitro([[{ id: FOLDER }]])
    const handler = await loadHandler('api/soundboard/carpeta.post.ts')
    expect(await handler(makeEvent({ method: 'POST' }))).toEqual({ folderId: FOLDER })
    expect(fake.db.batch).not.toHaveBeenCalled()
    await expectGuarded(handler, { method: 'POST' })
  })

  it('sin carpeta (o en la papelera) crea «Soundboard» en la raíz con su clave y registra la actividad; un nombre ocupado lleva sufijo', async () => {
    const fake = installNitro([[], [], [{ name: 'Soundboard' }], [], []])
    const handler = await loadHandler('api/soundboard/carpeta.post.ts')
    const { folderId } = await handler(makeEvent({ method: 'POST' })) as { folderId: string }
    expect(batchSize(fake)).toBe(2)
    const values = fake.calls.filter(call => call.method === 'values').map(call => call.args[0]) as Record<string, unknown>[]
    expect(values[0]).toEqual({ id: folderId, name: 'Soundboard (2)', parentId: null, createdBy: 'u1', systemKey: 'soundboard' })
    expect(values[1]).toMatchObject({ action: 'folder.create', targetId: folderId, targetLabel: 'Soundboard (2)' })
  })

  it('si otra subida la creó al mismo tiempo, el reintento encuentra la suya', async () => {
    const unique = Object.assign(new Error('dup'), { code: '23505' })
    installNitro([[], [], [], unique, [], [{ id: FOLDER }]])
    const handler = await loadHandler('api/soundboard/carpeta.post.ts')
    expect(await handler(makeEvent({ method: 'POST' }))).toEqual({ folderId: FOLDER })
  })
})

describe('GET /api/soundboard/sonidos', () => {
  it('devuelve { items } sin caché, con autor y favorito', async () => {
    installNitro([[soundRow(), soundRow({ id: UUID3, isFavorite: false, authorName: null, authorStatus: 'disabled' })]])
    const handler = await loadHandler('api/soundboard/sonidos/index.get.ts')
    const event = makeEvent()
    expect(await handler(event)).toEqual({
      items: [
        { id: UUID, name: 'Aplausos', category: 'Juegos', fileId: UUID2, extension: 'mp3', durationMs: 4200, author: { userId: 'u1', name: 'Ana', active: true }, isFavorite: true, createdAt: created.toISOString() },
        { id: UUID3, name: 'Aplausos', category: 'Juegos', fileId: UUID2, extension: 'mp3', durationMs: 4200, author: { userId: 'u1', name: 'Usuario', active: false }, isFavorite: false, createdAt: created.toISOString() },
      ],
    })
    expect(event.node.res.getHeader('Cache-Control')).toBe('no-store')
    await expectGuarded(handler)
  })
})

describe('GET /api/soundboard/sonidos/:id', () => {
  it('devuelve el sonido con los datos de su archivo, sin caché', async () => {
    installNitro([[soundRow({ sizeBytes: 180_000_000, mimeType: 'audio/mpeg', fileName: 'Prédica.mp3', durationMs: 5_400_000 })]])
    const handler = await loadHandler('api/soundboard/sonidos/[id]/index.get.ts')
    const event = makeEvent({ params: { id: UUID } })
    expect(await handler(event)).toEqual({
      id: UUID, name: 'Aplausos', category: 'Juegos', fileId: UUID2, extension: 'mp3', durationMs: 5_400_000,
      author: { userId: 'u1', name: 'Ana', active: true }, isFavorite: true, createdAt: created.toISOString(),
      sizeBytes: 180_000_000, mimeType: 'audio/mpeg', fileName: 'Prédica.mp3',
    })
    expect(event.node.res.getHeader('Cache-Control')).toBe('no-store')
    await expectGuarded(handler, { params: { id: UUID } })
  })

  it('la consulta une el archivo visible y el favorito de quien pide', () => {
    installNitro([], { useDb: () => new QueryBuilder() })
    const query = soundDetailQuery(UUID, 'u7').toSQL()
    expect(query.sql).toContain('inner join "files" on ("files"."id" = "sounds"."file_id" and ("files"."deleted_at" is null')
    expect(query.sql).toContain('fav.user_id = $')
    expect(query.sql).toContain('"sounds"."id" = $')
    expect(query.params).toContain('u7')
    expect(query.params).toContain(UUID)
  })

  it('404 si el sonido no existe, su audio está en la papelera o el id no es válido', async () => {
    installNitro([[]])
    const handler = await loadHandler('api/soundboard/sonidos/[id]/index.get.ts')
    const error = await expectStatus(Promise.resolve(handler(makeEvent({ params: { id: UUID } }))), 404)
    expect(error.message).toBe(SOUNDBOARD_MESSAGES.soundNotFound)
    await expectStatus(Promise.resolve(handler(makeEvent({ params: { id: 'no-es-uuid' } }))), 404)
  })
})

describe('POST /api/soundboard/sonidos', () => {
  const body = (changes: Record<string, unknown> = {}) => ({ fileId: UUID2, name: ' Aplausos ', category: 'juegos', durationMs: 4200, ...changes })

  it('registra con la escritura de la categoría que ya existe (201) y comprueba todo en la misma sentencia', async () => {
    const fake = installNitro([[{ category: 'Comedia' }, { category: 'Juegos' }], TURN, { rows: [{ id: UUID, created_at: created, extension: 'mp3' }] }])
    const handler = await loadHandler('api/soundboard/sonidos/index.post.ts')
    const event = makeEvent({ body: body() })
    expect(await handler(event)).toEqual({
      id: UUID, name: 'Aplausos', category: 'Juegos', fileId: UUID2, extension: 'mp3', durationMs: 4200,
      author: { userId: 'u1', name: 'Ana', active: true }, isFavorite: false, createdAt: created.toISOString(),
    })
    expect(event.node.res.statusCode).toBe(201)
    // El turno del archivo va primero y en la misma transacción (un `db.batch`) que el alta.
    expect(fake.db.batch).toHaveBeenCalledTimes(1)
    expect(batchSize(fake)).toBe(2)
    const turn = sqlText(fake.db.execute.mock.calls[0]![0])
    expect(turn).toContain('SELECT 1 FROM files WHERE id = $1::uuid FOR NO KEY UPDATE')
    expect(turn).toContain(UUID2)
    const insert = sqlText(fake.db.execute.mock.calls[1]![0])
    expect(insert).not.toContain('FOR NO KEY UPDATE')
    for (const piece of [
      'f.upload_status = \'ready\' AND f.deleted_at IS NULL',
      'f.category = \'audio\' AND f.size_bytes <=',
      'f.uploaded_by = $',
      'system_key = $',
      'ON CONFLICT (file_id) DO NOTHING',
    ]) expect(insert).toContain(piece)
    expect(insert).toContain('"Juegos"')
    expect(insert).toContain(String(SOUND_MAX_COUNT))
  })

  it('el tope de tamaño depende de la duración informada: 10 MB para un efecto (se decodifica entero), 250 MB para uno largo', async () => {
    const handler = await loadHandler('api/soundboard/sonidos/index.post.ts')
    const params = async (durationMs: number) => {
      const fake = installNitro([[], TURN, { rows: [{ id: UUID, created_at: created, extension: 'mp3' }] }])
      await handler(makeEvent({ body: body({ durationMs }) }))
      const text = sqlText(fake.db.execute.mock.calls[1]![0])
      return JSON.parse(text.slice(text.lastIndexOf(' [') + 1)) as unknown[]
    }
    const short = await params(30_000)
    expect(short).toContain(SOUND_INSTANT_MAX_BYTES)
    expect(short).not.toContain(SOUND_MAX_BYTES)
    const long = await params(30_001)
    expect(long).toContain(SOUND_MAX_BYTES)
    expect(long).not.toContain(SOUND_INSTANT_MAX_BYTES)
  })

  it('409 sound_invalid si el archivo no sirve (ajeno, fuera de la carpeta, no listo, no audio o ya usado)', async () => {
    installNitro([[], TURN, { rows: [] }, [], { rows: [{ count: 3 }] }])
    const handler = await loadHandler('api/soundboard/sonidos/index.post.ts')
    const error = await expectStatus(Promise.resolve(handler(makeEvent({ body: body() }))), 409)
    expect(error.data).toEqual({ code: 'sound_invalid' })
    expect(error.message).toBe(SOUNDBOARD_MESSAGES.soundInvalid)
  })

  it('409 soundboard_full con el equipo en el tope', async () => {
    installNitro([[], TURN, { rows: [] }, [], { rows: [{ count: String(SOUND_MAX_COUNT) }] }])
    const handler = await loadHandler('api/soundboard/sonidos/index.post.ts')
    const error = await expectStatus(Promise.resolve(handler(makeEvent({ body: body() }))), 409)
    expect(error.data).toEqual({ code: 'soundboard_full' })
  })

  it('repetir el alta del mismo archivo (la primera respuesta se perdió) devuelve el sonido ya guardado, sin error ni otra fila, aun con el panel lleno', async () => {
    // El `INSERT` no escribe (`ON CONFLICT (file_id) DO NOTHING`); la lectura siguiente encuentra el sonido propio.
    const saved = soundRow({ name: 'Aplausos', category: 'Juegos', isFavorite: false })
    const fake = installNitro([[{ category: 'Juegos' }], TURN, { rows: [] }, [saved]])
    const handler = await loadHandler('api/soundboard/sonidos/index.post.ts')
    const event = makeEvent({ body: body({ name: 'Otro nombre' }) })
    expect(await handler(event)).toEqual({
      id: UUID, name: 'Aplausos', category: 'Juegos', fileId: UUID2, extension: 'mp3', durationMs: 4200,
      author: { userId: 'u1', name: 'Ana', active: true }, isFavorite: false, createdAt: created.toISOString(),
    })
    expect(event.node.res.statusCode).toBe(201)
    // Solo el turno del archivo y el alta, en un lote: no llegó a contar el tope ni escribió otra cosa.
    expect(fake.db.execute).toHaveBeenCalledTimes(2)
    expect(fake.db.batch).toHaveBeenCalledTimes(1)
  })

  it('la lectura del alta repetida solo acepta un sonido visible de quien llama con ese archivo', () => {
    installNitro([], { useDb: () => new QueryBuilder() })
    const query = ownSoundByFileQuery(UUID2, 'u7').toSQL()
    expect(query.sql).toContain('inner join "files" on ("files"."id" = "sounds"."file_id" and ("files"."deleted_at" is null and "files"."upload_status" = $')
    expect(query.sql).toContain('where ("sounds"."file_id" = $')
    expect(query.sql).toContain('"sounds"."created_by" = $')
    expect(query.params).toEqual(expect.arrayContaining([UUID2, 'u7']))
  })

  it('422 con nombre o categoría vacíos o largos, sin tocar la base', async () => {
    const fake = installNitro()
    const handler = await loadHandler('api/soundboard/sonidos/index.post.ts')
    for (const changes of [{ name: '' }, { category: '  ' }, { name: 'a'.repeat(61) }, { category: 'b'.repeat(41) }, { durationMs: 7_200_001 }, { durationMs: 0 }, { fileId: 'x' }]) {
      await expectStatus(Promise.resolve(handler(makeEvent({ body: body(changes) }))), 422)
    }
    expect(fake.calls).toHaveLength(0)
    await expectGuarded(handler, { body: body() })
  })
})

describe('POST /api/soundboard/sonidos/descartar', () => {
  it('manda a la papelera el audio propio solo si ningún sonido lo usa, en una sentencia tras el turno del archivo, y registra la actividad', async () => {
    const fake = installNitro([TURN, { rows: [{ trashed: 1, registered: false }] }])
    const handler = await loadHandler('api/soundboard/sonidos/descartar.post.ts')
    expect(await handler(makeEvent({ body: { fileId: UUID2 } }))).toEqual({ discarded: true, registered: false })
    // El mismo turno que el alta, primero y en la misma transacción.
    expect(fake.db.batch).toHaveBeenCalledTimes(1)
    expect(batchSize(fake)).toBe(2)
    const turn = sqlText(fake.db.execute.mock.calls[0]![0])
    expect(turn).toContain('SELECT 1 FROM files WHERE id = $1::uuid FOR NO KEY UPDATE')
    expect(turn).toContain(UUID2)
    const statement = sqlText(fake.db.execute.mock.calls[1]![0])
    for (const piece of [
      'UPDATE files SET deleted_at = now()',
      'trash_root_id = id',
      'deleted_at IS NULL AND upload_status = \'ready\' AND uploaded_by = $',
      'AND NOT EXISTS (SELECT 1 FROM sounds s WHERE s.file_id = files.id)',
      '\'file.trash\', \'file\', trashed.id::text, trashed.name FROM trashed',
    ]) expect(statement).toContain(piece)
  })

  it('un archivo que ya es sonido (el alta sí se guardó) se conserva y lo dice', async () => {
    installNitro([TURN, { rows: [{ trashed: 0, registered: true }] }])
    const handler = await loadHandler('api/soundboard/sonidos/descartar.post.ts')
    expect(await handler(makeEvent({ body: { fileId: UUID2 } }))).toEqual({ discarded: false, registered: true })
  })

  it('un archivo ajeno, inexistente o ya en la papelera no cambia nada; 422 sin un id válido', async () => {
    const fake = installNitro([TURN, { rows: [{ trashed: '0', registered: false }] }, TURN, { rows: [] }])
    const handler = await loadHandler('api/soundboard/sonidos/descartar.post.ts')
    expect(await handler(makeEvent({ auth: otherEditor, body: { fileId: UUID2 } }))).toEqual({ discarded: false, registered: false })
    expect(await handler(makeEvent({ body: { fileId: UUID2 } }))).toEqual({ discarded: false, registered: false })
    await expectStatus(Promise.resolve(handler(makeEvent({ body: { fileId: 'x' } }))), 422)
    await expectStatus(Promise.resolve(handler(makeEvent({ body: {} }))), 422)
    expect(fake.db.execute).toHaveBeenCalledTimes(4)
    await expectGuarded(handler, { body: { fileId: UUID2 } })
  })
})

describe('POST /api/soundboard/sonidos/papelera', () => {
  const rows = [
    { id: UUID, createdBy: 'u1', fileId: UUID2, fileName: 'aplausos.mp3' },
    { id: UUID3, createdBy: 'u2', fileId: FOLDER, fileName: 'risa.mp3' },
  ]

  it('un editor manda a la papelera solo los suyos; los ajenos y los que ya no están se saltan', async () => {
    const fake = installNitro([rows])
    const handler = await loadHandler('api/soundboard/sonidos/papelera.post.ts')
    const gone = '33333333-2222-4333-8444-555555555555'
    expect(await handler(makeEvent({ body: { ids: [UUID, UUID3, gone] } }))).toEqual({ trashed: 1, skipped: [UUID3, gone] })
    expect(batchSize(fake)).toBe(2)
    const set = fake.calls.find(call => call.method === 'set')!.args[0] as Record<string, unknown>
    expect(set).toMatchObject({ deletedBy: 'u1', trashRootId: UUID2 })
    expect(fake.calls.filter(call => call.method === 'values').map(call => (call.args[0] as { action: string }).action)).toEqual(['file.trash'])
  })

  it('un admin borra los de cualquiera en un solo lote', async () => {
    const fake = installNitro([rows])
    const handler = await loadHandler('api/soundboard/sonidos/papelera.post.ts')
    expect(await handler(makeEvent({ auth: admin, body: { ids: [UUID, UUID3] } }))).toEqual({ trashed: 2, skipped: [] })
    expect(fake.db.batch).toHaveBeenCalledTimes(1)
    expect(batchSize(fake)).toBe(4)
  })

  it('si no puede borrar ninguno no escribe nada; 422 sin ids o con más de 100', async () => {
    const fake = installNitro([rows.slice(0, 1)])
    const handler = await loadHandler('api/soundboard/sonidos/papelera.post.ts')
    expect(await handler(makeEvent({ auth: otherEditor, body: { ids: [UUID] } }))).toEqual({ trashed: 0, skipped: [UUID] })
    expect(fake.db.batch).not.toHaveBeenCalled()
    await expectStatus(Promise.resolve(handler(makeEvent({ body: { ids: [] } }))), 422)
    await expectGuarded(handler, { body: { ids: [UUID] } })
  })
})

describe('favoritos', () => {
  it('PUT marca (idempotente: ON CONFLICT DO NOTHING) y responde 204; un sonido que ya no se ve es 404', async () => {
    // El INSERT (`db.execute`) se arma antes de que el lote espere la lectura: su resultado va primero en la cola.
    const fake = installNitro([{ rows: [] }, [{ id: UUID }]])
    const handler = await loadHandler('api/soundboard/sonidos/[id]/favorito.put.ts')
    const event = makeEvent({ method: 'PUT', params: { id: UUID } })
    await handler(event)
    expect(event.node.res.statusCode).toBe(204)
    const insert = sqlText(fake.db.execute.mock.calls[0]![0])
    expect(insert).toContain('INSERT INTO sound_favorites')
    expect(insert).toContain('ON CONFLICT DO NOTHING')
    expect(insert).toContain('"u1"')

    installNitro([{ rows: [] }, []])
    const error = await expectStatus(Promise.resolve(handler(makeEvent({ method: 'PUT', params: { id: UUID } }))), 404)
    expect(error.message).toBe(SOUNDBOARD_MESSAGES.soundNotFound)
    await expectGuarded(handler, { method: 'PUT', params: { id: UUID } })
  })

  it('DELETE quita solo el favorito de quien llama, aunque no estuviera (204)', async () => {
    const fake = installNitro([[]])
    const handler = await loadHandler('api/soundboard/sonidos/[id]/favorito.delete.ts')
    const event = makeEvent({ method: 'DELETE', params: { id: UUID } })
    await handler(event)
    expect(event.node.res.statusCode).toBe(204)
    expect(sqlText(fake.calls.find(call => call.method === 'where')!.args[0])).toContain('"sound_favorites"."user_id" = $1')
    await expectGuarded(handler, { method: 'DELETE', params: { id: UUID } })
  })
})

describe('packs', () => {
  it('GET lista los packs con autor, conteo e ids', async () => {
    installNitro([[packRow(), packRow({ id: UUID2, soundIds: [] })]])
    const handler = await loadHandler('api/soundboard/packs/index.get.ts')
    const result = await handler(makeEvent()) as { items: { itemCount: number, soundIds: string[] }[] }
    expect(result.items.map(item => [item.itemCount, item.soundIds])).toEqual([[1, [UUID]], [0, []]])
    await expectGuarded(handler)
  })

  it('POST crea el pack con los sonidos visibles de la selección, en orden y en un solo lote (201)', async () => {
    vi.useFakeTimers({ now: created, toFake: ['Date'] })
    const fake = installNitro([[{ id: UUID3 }, { id: UUID }], [], []])
    const handler = await loadHandler('api/soundboard/packs/index.post.ts')
    const event = makeEvent({ body: { name: ' Juegos de hoy ', soundIds: [UUID, UUID2, UUID3] } })
    const pack = await handler(event) as { id: string }
    expect(event.node.res.statusCode).toBe(201)
    expect(pack).toMatchObject({ name: 'Juegos de hoy', itemCount: 2, soundIds: [UUID, UUID3], author: { userId: 'u1', name: 'Ana', active: true } })
    expect(batchSize(fake)).toBe(2)
    const items = fake.calls.filter(call => call.method === 'values')[1]!.args[0] as { soundId: string, addedAt: Date }[]
    expect(items.map(item => item.soundId)).toEqual([UUID, UUID3])
    expect(items[1]!.addedAt.getTime()).toBeGreaterThan(items[0]!.addedAt.getTime())
  })

  it('POST sin sonidos crea un pack vacío sin leer sonidos; 422 con un nombre inválido', async () => {
    const fake = installNitro([[]])
    const handler = await loadHandler('api/soundboard/packs/index.post.ts')
    expect(await handler(makeEvent({ body: { name: 'Vacío' } }))).toMatchObject({ itemCount: 0, soundIds: [] })
    expect(fake.calls.some(call => call.method === 'select')).toBe(false)
    await expectStatus(Promise.resolve(handler(makeEvent({ body: { name: '' } }))), 422)
    await expectGuarded(handler, { body: { name: 'A' } })
  })

  it('POST: si un sonido se purga justo antes de escribir, 409 y nada queda a medias', async () => {
    installNitro([[{ id: UUID }], Object.assign(new Error('fk'), { cause: { code: '23503' } })])
    const handler = await loadHandler('api/soundboard/packs/index.post.ts')
    const error = await expectStatus(Promise.resolve(handler(makeEvent({ body: { name: 'A', soundIds: [UUID] } }))), 409)
    expect(error.data).toEqual({ code: 'sounds_gone' })
  })

  it('PATCH: el autor y un admin renombran; un editor ajeno recibe 403 sin escribir; 404 si no existe', async () => {
    const later = new Date('2026-12-01T10:00:00.000Z')
    installNitro([[packRow()], [{ updatedAt: later }]])
    const handler = await loadHandler('api/soundboard/packs/[id]/index.patch.ts')
    expect(await handler(makeEvent({ method: 'PATCH', params: { id: UUID3 }, body: { name: ' Otro ' } }))).toMatchObject({ name: 'Otro', updatedAt: later.toISOString() })

    installNitro([[packRow()], [{ updatedAt: later }]])
    expect(await handler(makeEvent({ auth: admin, method: 'PATCH', params: { id: UUID3 }, body: { name: 'Otro' } }))).toMatchObject({ name: 'Otro' })

    let fake = installNitro([[packRow()]])
    const error = await expectStatus(Promise.resolve(handler(makeEvent({ auth: otherEditor, method: 'PATCH', params: { id: UUID3 }, body: { name: 'Otro' } }))), 403)
    expect(error.message).toBe(SOUNDBOARD_MESSAGES.packForbidden)
    expect(fake.calls.some(call => call.method === 'update')).toBe(false)

    fake = installNitro([[]])
    await expectStatus(Promise.resolve(handler(makeEvent({ method: 'PATCH', params: { id: UUID3 }, body: { name: 'Otro' } }))), 404)
    await expectGuarded(handler, { method: 'PATCH', params: { id: UUID3 }, body: { name: 'Otro' } })
  })

  it('DELETE: autor o admin (la cascada quita elementos y adjuntos); un editor ajeno recibe 403', async () => {
    let fake = installNitro([[packRow()], []])
    const handler = await loadHandler('api/soundboard/packs/[id]/index.delete.ts')
    const event = makeEvent({ method: 'DELETE', params: { id: UUID3 } })
    await handler(event)
    expect(event.node.res.statusCode).toBe(204)
    expect(fake.calls.some(call => call.method === 'delete')).toBe(true)

    fake = installNitro([[packRow()]])
    await expectStatus(Promise.resolve(handler(makeEvent({ auth: otherEditor, method: 'DELETE', params: { id: UUID3 } }))), 403)
    expect(fake.calls.some(call => call.method === 'delete')).toBe(false)
    await expectGuarded(handler, { method: 'DELETE', params: { id: UUID3 } })
  })

  it('agregar sonidos: cualquier persona, sin duplicar, omite los que ya no se ven y devuelve el pack', async () => {
    const fake = installNitro([
      [packRow({ createdBy: 'u9' })], [{ total: 1 }], [{ soundId: UUID }],
      [{ id: UUID }, { id: UUID2 }],
      [], [],
      [packRow({ soundIds: [UUID, UUID2] })],
    ])
    const handler = await loadHandler('api/soundboard/packs/[id]/sonidos/index.post.ts')
    expect(await handler(makeEvent({ auth: otherEditor, params: { id: UUID3 }, body: { soundIds: [UUID, UUID2, FOLDER] } }))).toMatchObject({ itemCount: 2 })
    const values = fake.calls.filter(call => call.method === 'values').map(call => call.args[0]) as { soundId: string }[][]
    expect(values[0]!.map(item => item.soundId)).toEqual([UUID2])
    expect(fake.calls.some(call => call.method === 'onConflictDoNothing')).toBe(true)
  })

  it(`agregar: 409 si el pack pasaría de ${SOUND_PACK_MAX_SOUNDS}; 404 si no existe; nada que agregar no escribe`, async () => {
    installNitro([[packRow()], [{ total: SOUND_PACK_MAX_SOUNDS }], [], [{ id: UUID2 }]])
    const handler = await loadHandler('api/soundboard/packs/[id]/sonidos/index.post.ts')
    const error = await expectStatus(Promise.resolve(handler(makeEvent({ params: { id: UUID3 }, body: { soundIds: [UUID2] } }))), 409)
    expect(error.data).toEqual({ code: 'pack_full' })

    installNitro([[], [{ total: 0 }], []])
    await expectStatus(Promise.resolve(handler(makeEvent({ params: { id: UUID3 }, body: { soundIds: [UUID2] } }))), 404)

    const fake = installNitro([[packRow()], [{ total: 1 }], [{ soundId: UUID }], [{ id: UUID }], [packRow()]])
    await handler(makeEvent({ params: { id: UUID3 }, body: { soundIds: [UUID] } }))
    expect(fake.db.batch).toHaveBeenCalledTimes(1)
    await expectGuarded(handler, { params: { id: UUID3 }, body: { soundIds: [UUID] } })
  })

  it('quitar un sonido: cualquier persona, idempotente; el pack sube solo si cambió', async () => {
    let fake = installNitro([[{ soundId: UUID }], []])
    const handler = await loadHandler('api/soundboard/packs/[id]/sonidos/[soundId].delete.ts')
    const event = makeEvent({ auth: otherEditor, method: 'DELETE', params: { id: UUID3, soundId: UUID } })
    await handler(event)
    expect(event.node.res.statusCode).toBe(204)
    expect(fake.calls.some(call => call.method === 'update')).toBe(true)

    fake = installNitro([[]])
    await handler(makeEvent({ method: 'DELETE', params: { id: UUID3, soundId: UUID } }))
    expect(fake.calls.some(call => call.method === 'update')).toBe(false)
    await expectGuarded(handler, { method: 'DELETE', params: { id: UUID3, soundId: UUID } })
  })
})
