import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { backgroundTasks, created, expectGuarded, expectStatus, installNitro, loadHandler, makeEvent, sqlText, UUID, UUID2 } from './helpers/nitro'

const s3 = vi.hoisted(() => ({
  presignPut: vi.fn(async (key: string) => `https://s3.test/put/${key}`),
  presignGet: vi.fn(async (key: string, opts: { download?: string } = {}) => `https://s3.test/get/${key}${opts.download ? `?dl=${opts.download}` : ''}`),
  head: vi.fn(),
  readRange: vi.fn(),
  deleteMany: vi.fn(async () => {}),
}))

vi.mock('../../server/utils/storage', () => ({
  key: (path: string) => `pre/${path}`,
  listPrefix: vi.fn(),
  ...s3,
}))

const JPEG = new Uint8Array(readFileSync(new URL('../fixtures/files/foto.jpg', import.meta.url))).subarray(0, 4096)
const FAKE = new Uint8Array(readFileSync(new URL('../fixtures/files/falso.jpg', import.meta.url)))

beforeEach(() => {
  for (const fn of Object.values(s3)) fn.mockClear()
  s3.head.mockReset()
  s3.readRange.mockReset()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const fileRow = (changes: Record<string, unknown> = {}) => ({
  id: UUID, folderId: null, name: 'foto.jpg', extension: 'jpg', mimeType: 'image/jpeg', category: 'image', sizeBytes: 8386,
  storageKey: `pre/files/${UUID}`, thumbKey: null, uploadStatus: 'ready', origin: 'team', uploadedBy: 'u1', guestName: null,
  submissionId: null, createdAt: created, updatedAt: created, deletedAt: null, deletedBy: null, trashRootId: null,
  uploaderName: 'Ana', commentCount: 1, ...changes,
})
const folder = { id: UUID2, parentId: null, name: 'Fotos', createdBy: 'u1', createdAt: created, updatedAt: created, deletedAt: null, deletedBy: null, trashRootId: null }

describe('POST /api/uploads', () => {
  const body = { folderId: null, name: 'foto.jpg', size: 8386, mimeType: 'image/jpeg', withThumbnail: true }

  it('reserva el registro y firma el archivo y la miniatura', async () => {
    const fake = installNitro([[]])
    const handler = await loadHandler('api/uploads/index.post.ts')
    const event = makeEvent({ body })
    const ticket = await handler(event) as { fileId: string, uploadUrl: string, thumbUploadUrl: string, headers: Record<string, string> }
    expect(event.node.res.statusCode).toBe(201)
    expect(ticket.uploadUrl).toBe(`https://s3.test/put/pre/files/${ticket.fileId}`)
    expect(ticket.thumbUploadUrl).toBe(`https://s3.test/put/pre/thumbs/${ticket.fileId}.webp`)
    expect(ticket.headers).toEqual({ 'content-type': 'image/jpeg' })
    expect(s3.presignPut).toHaveBeenCalledWith(`pre/files/${ticket.fileId}`, { contentType: 'image/jpeg', contentLength: 8386 })
    expect(fake.calls.find(c => c.method === 'values')?.args[0]).toMatchObject({
      uploadStatus: 'uploading', origin: 'team', uploadedBy: 'u1', category: 'image', extension: 'jpg',
    })
  })

  it('sin miniatura, con carpeta destino y nombre saneado; MIME desconocido usa el canónico', async () => {
    const fake = installNitro([[folder], []])
    const handler = await loadHandler('api/uploads/index.post.ts')
    const ticket = await handler(makeEvent({ body: { ...body, folderId: UUID2, name: 'Ensayo: coro.mp3', mimeType: '', withThumbnail: false } })) as Record<string, unknown>
    expect(ticket).not.toHaveProperty('thumbUploadUrl')
    expect(ticket.headers).toEqual({ 'content-type': 'audio/mpeg' })
    expect(fake.calls.find(c => c.method === 'values')?.args[0]).toMatchObject({ name: 'Ensayo- coro.mp3', folderId: UUID2 })
  })

  it('413 por tamaño, 415 por formato y 422 por datos inválidos antes de reservar nada', async () => {
    const fake = installNitro([[]])
    const handler = await loadHandler('api/uploads/index.post.ts')
    const big = await expectStatus(Promise.resolve(handler(makeEvent({ body: { ...body, name: 'culto.mp4', mimeType: 'video/mp4', size: 120 * 1024 * 1024 } }))), 413)
    expect(big.message).toBe('«culto.mp4» supera 100 MB')
    await expectStatus(Promise.resolve(handler(makeEvent({ body: { ...body, name: 'setup.exe' } }))), 415)
    await expectStatus(Promise.resolve(handler(makeEvent({ body: { ...body, size: 0 } }))), 422)
    await expectStatus(Promise.resolve(handler(makeEvent({ body: 'no-json' }))), 415)
    await expectStatus(Promise.resolve(handler(makeEvent({ body: { ...body, folderId: UUID2 } }))), 404)
    expect(fake.calls.some(c => c.method === 'insert')).toBe(false)
    expect(s3.presignPut).not.toHaveBeenCalled()
    await expectGuarded(handler, { body })
  })
})

describe('POST /api/uploads/:fileId/complete', () => {
  const uploading = () => fileRow({ uploadStatus: 'uploading' })

  it('verifica tamaño y firma, registra la miniatura, aplica sufijo y publica', async () => {
    s3.head.mockResolvedValueOnce({ size: 8386 }).mockResolvedValueOnce({ size: 2000 })
    s3.readRange.mockResolvedValueOnce(JPEG)
    const fake = installNitro([[uploading()], [{ name: 'foto.jpg' }], [fileRow({ name: 'foto (2).jpg', thumbKey: `pre/thumbs/${UUID}.webp` })], []])
    const handler = await loadHandler('api/uploads/[fileId]/complete.post.ts')
    const file = await handler(makeEvent({ params: { fileId: UUID } }))
    expect(file).toMatchObject({ name: 'foto (2).jpg', hasThumbnail: true, uploadedBy: { id: 'u1', name: 'Ana' } })
    expect(fake.calls.find(c => c.method === 'set')?.args[0]).toMatchObject({ name: 'foto (2).jpg', uploadStatus: 'ready', thumbKey: `pre/thumbs/${UUID}.webp` })
    expect(fake.calls.filter(c => c.method === 'values').map(c => c.args[0])).toEqual([
      expect.objectContaining({ action: 'file.upload', meta: { size: 8386 } }),
    ])
    expect(s3.deleteMany).not.toHaveBeenCalled()
  })

  it('una importación de YouTube deja su origen en la actividad; un origen no válido es 422 sin tocar nada', async () => {
    s3.head.mockResolvedValueOnce({ size: 8386 }).mockResolvedValueOnce(null)
    s3.readRange.mockResolvedValueOnce(JPEG)
    const fake = installNitro([[uploading()], [], [fileRow()], []])
    const handler = await loadHandler('api/uploads/[fileId]/complete.post.ts')
    await handler(makeEvent({ params: { fileId: UUID }, body: { source: { videoId: 'okShortVid1', format: 'mp3' } } }))
    expect(fake.calls.filter(c => c.method === 'values').map(c => c.args[0])).toEqual([
      expect.objectContaining({ action: 'file.upload', meta: { size: 8386, source: 'youtube', videoId: 'okShortVid1', format: 'mp3' } }),
    ])

    const none = installNitro([])
    for (const source of [{ videoId: 'okShortVid1', format: 'mp4_1080' }, { videoId: 'corto', format: 'mp3' }, 'youtube']) {
      await expectStatus(Promise.resolve(handler(makeEvent({ params: { fileId: UUID }, body: { source } }))), 422)
    }
    expect(none.calls).toHaveLength(0)
  })

  it('el panel de sonidos deja `source: soundboard` en la actividad (sin un valor nuevo en el enum)', async () => {
    s3.head.mockResolvedValueOnce({ size: 8386 }).mockResolvedValueOnce(null)
    s3.readRange.mockResolvedValueOnce(JPEG)
    const fake = installNitro([[uploading()], [], [fileRow()], []])
    const handler = await loadHandler('api/uploads/[fileId]/complete.post.ts')
    await handler(makeEvent({ params: { fileId: UUID }, body: { source: 'soundboard' } }))
    expect(fake.calls.filter(c => c.method === 'values').map(c => c.args[0])).toEqual([
      expect.objectContaining({ action: 'file.upload', meta: { size: 8386, source: 'soundboard' } }),
    ])
  })

  it('una miniatura demasiado grande se descarta sin afectar al archivo', async () => {
    s3.head.mockResolvedValueOnce({ size: 8386 }).mockResolvedValueOnce({ size: 5_000_000 })
    s3.readRange.mockResolvedValueOnce(JPEG)
    const fake = installNitro([[uploading()], [], [fileRow()], []])
    const handler = await loadHandler('api/uploads/[fileId]/complete.post.ts')
    await handler(makeEvent({ params: { fileId: UUID } }))
    expect(s3.deleteMany).toHaveBeenCalledWith([`pre/thumbs/${UUID}.webp`])
    expect(fake.calls.find(c => c.method === 'set')?.args[0]).toMatchObject({ thumbKey: null })
  })

  it('si el objeto no llegó responde 422 y conserva la reserva para reintentar', async () => {
    s3.head.mockResolvedValueOnce(null)
    const fake = installNitro([[uploading()]])
    const handler = await loadHandler('api/uploads/[fileId]/complete.post.ts')
    const error = await expectStatus(Promise.resolve(handler(makeEvent({ params: { fileId: UUID } }))), 422)
    expect(error.message).toBe('No recibimos el archivo. Vuelve a subirlo.')
    expect(fake.calls.some(c => c.method === 'delete')).toBe(false)
  })

  it('tamaño distinto: borra objeto, miniatura y registro (sin huérfanos)', async () => {
    s3.head.mockResolvedValueOnce({ size: 10 })
    const fake = installNitro([[uploading()], []])
    const handler = await loadHandler('api/uploads/[fileId]/complete.post.ts')
    await expectStatus(Promise.resolve(handler(makeEvent({ params: { fileId: UUID } }))), 422)
    expect(s3.deleteMany).toHaveBeenCalledWith([`pre/files/${UUID}`, `pre/thumbs/${UUID}.webp`])
    expect(fake.calls.some(c => c.method === 'delete')).toBe(true)
  })

  it('firma binaria falsa: 422 con mensaje claro y limpieza completa', async () => {
    s3.head.mockResolvedValueOnce({ size: 8386 })
    s3.readRange.mockResolvedValueOnce(FAKE)
    const fake = installNitro([[uploading()], []])
    const handler = await loadHandler('api/uploads/[fileId]/complete.post.ts')
    const error = await expectStatus(Promise.resolve(handler(makeEvent({ params: { fileId: UUID } }))), 422)
    expect(error.message).toBe('El contenido no corresponde al tipo de archivo')
    expect(s3.deleteMany).toHaveBeenCalledTimes(1)
    expect(fake.calls.some(c => c.method === 'delete')).toBe(true)
  })

  it('404 si la subida no es del usuario o ya terminó', async () => {
    installNitro([[]])
    const handler = await loadHandler('api/uploads/[fileId]/complete.post.ts')
    await expectStatus(Promise.resolve(handler(makeEvent({ params: { fileId: UUID } }))), 404)
    await expectGuarded(handler, { params: { fileId: UUID } })
  })
})

describe('DELETE /api/uploads/:fileId', () => {
  it('cancela la subida: borra objetos y registro y responde 204', async () => {
    const fake = installNitro([[fileRow({ uploadStatus: 'uploading' })], []])
    const handler = await loadHandler('api/uploads/[fileId].delete.ts')
    const event = makeEvent({ method: 'DELETE', params: { fileId: UUID } })
    expect(await handler(event)).toBeNull()
    expect(event.node.res.statusCode).toBe(204)
    expect(s3.deleteMany).toHaveBeenCalledWith([`pre/files/${UUID}`, `pre/thumbs/${UUID}.webp`])
    expect(fake.calls.some(c => c.method === 'delete')).toBe(true)
    await expectGuarded(handler, { method: 'DELETE', params: { fileId: UUID } })
  })
})

// Las HEIC llegan ya convertidas a JPEG desde el navegador; si la conversión falló llega la HEIC y se guarda tal cual.
// El servidor ya no firma ni valida copias de vista previa.
describe('HEIC al subir', () => {
  const heicBody = { folderId: null, name: 'IMG_0001.heic', size: 3_000_000, mimeType: 'image/heic', withThumbnail: false, withPreview: true }

  it('POST /api/uploads firma solo el archivo (una bandera withPreview vieja se ignora)', async () => {
    installNitro([[]])
    const handler = await loadHandler('api/uploads/index.post.ts')
    const ticket = await handler(makeEvent({ body: heicBody })) as Record<string, unknown>
    expect(Object.keys(ticket).sort()).toEqual(['fileId', 'headers', 'uploadUrl'])
    expect(s3.presignPut).toHaveBeenCalledTimes(1)
    expect(s3.presignPut).toHaveBeenCalledWith(`pre/files/${ticket.fileId}`, { contentType: 'image/heic', contentLength: 3_000_000 })
  })

  it('completar una HEIC sin convertir la publica sin buscar copia (hasPreview false)', async () => {
    const heic = { name: 'IMG.heic', extension: 'heic', mimeType: 'image/heic', sizeBytes: 3_000_000 }
    installNitro([[fileRow({ uploadStatus: 'uploading', ...heic })], [], [fileRow(heic)], []])
    s3.head.mockResolvedValueOnce({ size: 3_000_000 }).mockResolvedValueOnce(null)
    s3.readRange.mockResolvedValueOnce(new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]))
    const handler = await loadHandler('api/uploads/[fileId]/complete.post.ts')
    const file = await handler(makeEvent({ params: { fileId: UUID } }))
    expect(file).toMatchObject({ id: UUID, name: 'IMG.heic', hasPreview: false })
    // Solo el original y la miniatura: ninguna consulta a textsrc/.
    expect(s3.head.mock.calls.map(c => c[0])).toEqual([`pre/files/${UUID}`, `pre/thumbs/${UUID}.webp`])
    expect(backgroundTasks).toHaveLength(0)
  })
})

describe('GET /api/files/search', () => {
  it('busca archivos y carpetas y arma sus rutas en una sola consulta', async () => {
    const fake = installNitro([
      [fileRow({ folderId: UUID2 })],
      [{ ...folder, id: UUID, name: 'Domingo', parentId: UUID2 }],
      { rows: [{ start_id: UUID2, name: 'Fotos', depth: 0 }] },
    ])
    const handler = await loadHandler('api/files/search.get.ts')
    const result = await handler(makeEvent({ url: '/api/files/search?q=fo%25to' }))
    expect(result).toEqual({
      folders: [expect.objectContaining({ name: 'Domingo', path: ['Fotos'] })],
      files: [expect.objectContaining({ name: 'foto.jpg', path: ['Fotos'], commentCount: 1 })],
      nextCursor: null,
    })
    expect(fake.db.execute).toHaveBeenCalledTimes(1)
  })

  it('con tipo no busca carpetas; resultados en la raíz no tienen ruta', async () => {
    const fake = installNitro([[fileRow()]])
    const handler = await loadHandler('api/files/search.get.ts')
    const result = await handler(makeEvent({ url: '/api/files/search?q=foto&type=image&sort=size&dir=desc' }))
    expect(result).toMatchObject({ folders: [], files: [expect.objectContaining({ path: [] })] })
    expect(fake.db.execute).not.toHaveBeenCalled()
  })

  it('busca solo por nombre: ya no mira el texto de las imágenes', async () => {
    const fake = installNitro([[fileRow(), fileRow({ id: UUID2, name: 'abuela.jpg' })], [], { rows: [] }])
    const handler = await loadHandler('api/files/search.get.ts')
    const result = await handler(makeEvent({ url: '/api/files/search?q=abue_la&type=image&sort=date&dir=desc' })) as { files: Record<string, unknown>[] }
    expect(result.files).toHaveLength(2)
    expect(result.files.every(f => !('matchedIn' in f))).toBe(true)
    const where = sqlText(fake.calls.find(c => c.method === 'where')!.args[0])
    // Un solo ILIKE, con el `_` escapado (JSON duplica la barra); sigue excluyendo papelera y subidas pendientes.
    expect(where).toMatch(/"files"."name" ILIKE \$\d+/)
    expect(where).not.toContain('text_content')
    expect(where.match(/%abue\\\\_la%/g)).toHaveLength(1)
    expect(where).toMatch(/deleted_at.*upload_status|upload_status.*deleted_at/s)
    expect(where).toMatch(/"files"."category" in \(\$\d+\)/)
    const select = fake.calls.find(c => c.method === 'select')!.args[0] as Record<string, unknown>
    expect(select.matchedIn).toBeUndefined()
  })

  it('`type` es una lista de tipos: carpetas y categorías se combinan (cualquiera de ellas)', async () => {
    const fake = installNitro([[fileRow()], [{ ...folder, id: UUID, name: 'Domingo', parentId: null }], { rows: [] }])
    const handler = await loadHandler('api/files/search.get.ts')
    const result = await handler(makeEvent({ url: '/api/files/search?q=do&type=folder,audio,image' }))
    expect(result).toMatchObject({ folders: [expect.objectContaining({ name: 'Domingo' })], files: [expect.objectContaining({ name: 'foto.jpg' })] })
    const where = sqlText(fake.calls.find(c => c.method === 'where')!.args[0])
    expect(where).toMatch(/"files"."category" in \(\$\d+, \$\d+\)/)
    expect(where).toContain('"audio","image"')
  })

  it('solo `folder`: ningún archivo, solo carpetas', async () => {
    const fake = installNitro([[], [{ ...folder, id: UUID, name: 'Domingo', parentId: null }], { rows: [] }])
    const handler = await loadHandler('api/files/search.get.ts')
    const result = await handler(makeEvent({ url: '/api/files/search?q=do&type=folder' }))
    expect(result).toMatchObject({ folders: [expect.objectContaining({ name: 'Domingo' })], files: [] })
    expect(sqlText(fake.calls.find(c => c.method === 'where')!.args[0])).toContain('false')
  })

  it('exige q y rol; rechaza tipos desconocidos', async () => {
    installNitro()
    const handler = await loadHandler('api/files/search.get.ts')
    await expectStatus(Promise.resolve().then(() => handler(makeEvent({ url: '/api/files/search?q=a&type=image,zip' }))), 422)
    await expectStatus(Promise.resolve().then(() => handler(makeEvent({ url: '/api/files/search' }))), 422)
    await expectGuarded(handler, { url: '/api/files/search?q=a' })
  })
})

describe('/api/files/:id', () => {
  it('GET devuelve el archivo con su ruta', async () => {
    installNitro([[fileRow({ folderId: UUID2 })], { rows: [{ start_id: UUID2, name: 'Fotos', depth: 0 }] }, [fileRow()]])
    const handler = await loadHandler('api/files/[id].get.ts')
    expect(await handler(makeEvent({ params: { id: UUID } }))).toMatchObject({ name: 'foto.jpg', path: ['Fotos'], commentCount: 1 })
    expect(await handler(makeEvent({ params: { id: UUID } }))).toMatchObject({ path: [] })
    await expectGuarded(handler, { params: { id: UUID } })
  })

  it('GET 404 si está en la papelera', async () => {
    installNitro([[]])
    const handler = await loadHandler('api/files/[id].get.ts')
    await expectStatus(Promise.resolve(handler(makeEvent({ params: { id: UUID } }))), 404)
  })

  it('PATCH renombra conservando la extensión', async () => {
    const fake = installNitro([[fileRow()], [], [fileRow({ name: 'portada.jpg' })], []])
    const handler = await loadHandler('api/files/[id].patch.ts')
    const result = await handler(makeEvent({ method: 'PATCH', params: { id: UUID }, body: { name: 'portada' } }))
    expect(result).toMatchObject({ name: 'portada.jpg', commentCount: 1 })
    expect(fake.calls.find(c => c.method === 'set')?.args[0]).toMatchObject({ name: 'portada.jpg', folderId: null })
    expect(fake.calls.filter(c => c.method === 'values').map(c => c.args[0])).toEqual([
      expect.objectContaining({ action: 'file.rename', meta: { from: 'foto.jpg', to: 'portada.jpg' } }),
    ])
  })

  it('PATCH mueve a otra carpeta (con sufijo si choca) y a la raíz', async () => {
    const fake = installNitro([
      [fileRow()], [folder], [{ name: 'foto.jpg' }], [fileRow({ name: 'foto (2).jpg', folderId: UUID2 })], [], [],
      [fileRow({ folderId: UUID2 })], [], [fileRow()], [],
    ])
    const handler = await loadHandler('api/files/[id].patch.ts')
    await handler(makeEvent({ method: 'PATCH', params: { id: UUID }, body: { folderId: UUID2 } }))
    expect(fake.calls.find(c => c.method === 'set')?.args[0]).toMatchObject({ name: 'foto (2).jpg', folderId: UUID2 })
    const actions = fake.calls.filter(c => c.method === 'values').map(c => (c.args[0] as { action: string }).action)
    expect(actions).toEqual(['file.rename', 'file.move'])

    await handler(makeEvent({ method: 'PATCH', params: { id: UUID }, body: { folderId: null } }))
    expect(fake.calls.filter(c => c.method === 'set').at(-1)?.args[0]).toMatchObject({ folderId: null })
  })

  it('PATCH valida y responde 404 si el destino no existe', async () => {
    installNitro([[fileRow()], []])
    const handler = await loadHandler('api/files/[id].patch.ts')
    await expectStatus(Promise.resolve(handler(makeEvent({ method: 'PATCH', params: { id: UUID }, body: { folderId: UUID2 } }))), 404)
    await expectStatus(Promise.resolve(handler(makeEvent({ method: 'PATCH', params: { id: UUID }, body: { name: 'a|b' } }))), 422)
    await expectGuarded(handler, { method: 'PATCH', params: { id: UUID }, body: { name: 'b' } })
  })

  it('DELETE envía a la papelera con su actividad en el mismo lote', async () => {
    const fake = installNitro([[fileRow()], [], []])
    const handler = await loadHandler('api/files/[id].delete.ts')
    const event = makeEvent({ method: 'DELETE', params: { id: UUID } })
    await handler(event)
    expect(event.node.res.statusCode).toBe(204)
    expect(fake.db.batch).toHaveBeenCalledTimes(1)
    expect(fake.calls.find(c => c.method === 'set')?.args[0]).toMatchObject({ deletedBy: 'u1', trashRootId: UUID })
    await expectGuarded(handler, { method: 'DELETE', params: { id: UUID } })
  })
})

describe('contenido y miniatura', () => {
  it('content redirige a una URL firmada, con descarga si se pide', async () => {
    installNitro([[fileRow()], [fileRow()]])
    const handler = await loadHandler('api/files/[id]/content.get.ts')
    const view = makeEvent({ params: { id: UUID } })
    await handler(view)
    expect(view.node.res.statusCode).toBe(302)
    expect(view.node.res.getHeader('location')).toBe(`https://s3.test/get/pre/files/${UUID}`)
    expect(view.node.res.getHeader('cache-control')).toBe('private, max-age=600')

    const download = makeEvent({ params: { id: UUID }, url: '/api/x?download=1' })
    await handler(download)
    expect(download.node.res.getHeader('location')).toContain('?dl=foto.jpg')
    await expectGuarded(handler, { params: { id: UUID } })
  })

  it.each([
    ['audio', '?stream=1', 10_800, 'no-store'],
    ['video', '?stream=1', 10_800, 'no-store'],
    ['image', '?stream=1', undefined, 'private, max-age=600'],
    ['audio', '', undefined, 'private, max-age=600'],
    ['audio', '?stream=1&download=1', undefined, 'private, max-age=600'],
  ] as const)('content: %s %s firma con la vigencia y la caché de su modo', async (category, query, ttl, cache) => {
    const row = category === 'audio'
      ? fileRow({ category, name: 'audio.mp3', extension: 'mp3', mimeType: 'audio/mpeg' })
      : category === 'video' ? fileRow({ category, name: 'video.mp4', extension: 'mp4', mimeType: 'video/mp4' }) : fileRow()
    installNitro([[row]])
    const handler = await loadHandler('api/files/[id]/content.get.ts')
    const event = makeEvent({ params: { id: UUID }, url: `/api/x${query}` })
    await handler(event)
    expect(event.node.res.statusCode).toBe(302)
    expect(event.node.res.getHeader('cache-control')).toBe(cache)
    expect(s3.presignGet).toHaveBeenLastCalledWith(row.storageKey, query.includes('download') ? { download: row.name } : {}, ttl)
  })

  it('thumbnail redirige o responde 404 si no hay miniatura', async () => {
    installNitro([[fileRow({ thumbKey: 'pre/thumbs/x.webp' })], [fileRow()]])
    const handler = await loadHandler('api/files/[id]/thumbnail.get.ts')
    const ok = makeEvent({ params: { id: UUID } })
    await handler(ok)
    expect(ok.node.res.getHeader('location')).toBe('https://s3.test/get/pre/thumbs/x.webp')
    await expectStatus(Promise.resolve(handler(makeEvent({ params: { id: UUID } }))), 404)
    await expectGuarded(handler, { params: { id: UUID } })
  })

  it('preview redirige a la copia JPEG de una HEIC o responde 404 si no tiene', async () => {
    const heic = { name: 'IMG.heic', extension: 'heic', mimeType: 'image/heic' }
    installNitro([[fileRow({ ...heic, previewKey: `pre/textsrc/${UUID}.jpg` })], [fileRow(heic)]])
    const handler = await loadHandler('api/files/[id]/preview.get.ts')
    const ok = makeEvent({ params: { id: UUID } })
    await handler(ok)
    expect(ok.node.res.statusCode).toBe(302)
    expect(ok.node.res.getHeader('location')).toBe(`https://s3.test/get/pre/textsrc/${UUID}.jpg`)
    expect(ok.node.res.getHeader('cache-control')).toBe('private, max-age=600')
    await expectStatus(Promise.resolve(handler(makeEvent({ params: { id: UUID } }))), 404)
    await expectGuarded(handler, { params: { id: UUID } })
  })
})
