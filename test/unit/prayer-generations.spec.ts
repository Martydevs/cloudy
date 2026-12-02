// Generaciones de Peticiones (página de generación): que una imagen pertenezca a uno de los grupos de su generación, la
// generación con la imagen más reciente de cada grupo, su endpoint y la imagen ligada a su generación.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prayerError } from '../../server/utils/prayer-errors'
import { assertPrayerGenerationGroup, getPrayerGeneration } from '../../server/utils/prayer-generations'
import { authAs, created, expectGuarded, expectStatus, installNitro, loadHandler, makeEvent, sqlText, UUID, UUID2 } from './helpers/nitro'

const s3 = vi.hoisted(() => ({ putObject: vi.fn(async () => {}), deleteMany: vi.fn(async (_keys: string[]) => {}), presignGet: vi.fn(async () => 'https://bucket.test/signed') }))
vi.mock('../../server/utils/storage', () => ({ key: (path: string) => `pre/${path}`, ...s3 }))

const GENERATION = '7c9e6679-7425-40de-944b-e07fc1f90ae7'
const FILE3 = '1b4e28ba-2fa1-11d2-883f-0016d3cca427'
const IMAGE_OLD = '10000000-0000-4000-8000-000000000001'
const IMAGE_NEW = '10000000-0000-4000-8000-000000000002'

const generationRow = (changes: Record<string, unknown> = {}) => ({
  id: GENERATION, groups: [[UUID, UUID2], [FILE3]], createdBy: 'u1', createdAt: created, authorName: 'Ana', authorStatus: 'active', ...changes,
})
const imageRow = (id: string, fileIds: string[], createdAt: Date) => ({
  id, storageKey: `pre/peticiones/${id}.png`, mediaType: 'image/png', fileIds, createdBy: 'u1', createdAt, generationId: GENERATION, authorName: 'Ana', authorStatus: 'active',
})

beforeEach(() => {
  s3.putObject.mockClear()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('assertPrayerGenerationGroup', () => {
  it('pasa si las peticiones son uno de los grupos, en cualquier orden', async () => {
    const fake = installNitro([[{ groups: [[UUID, UUID2], [FILE3]] }]])
    await expect(assertPrayerGenerationGroup(GENERATION, [UUID2, UUID])).resolves.toBeUndefined()
    expect(sqlText(fake.calls.find(c => c.method === 'where')!.args[0])).toContain(GENERATION)
  })

  it('la generación no existe → 404 generation_not_found', async () => {
    installNitro([[]])
    const error = await expectStatus(assertPrayerGenerationGroup(GENERATION, [UUID]), 404)
    expect(error.data).toEqual({ code: 'generation_not_found' })
  })

  it.each([
    ['una parte de un grupo', [UUID]],
    ['peticiones de dos grupos', [UUID, FILE3]],
    ['una petición de fuera', [UUID, UUID2, FILE3]],
  ])('%s → 409 generation_mismatch', async (_, fileIds) => {
    installNitro([[{ groups: [[UUID, UUID2], [FILE3]] }]])
    const error = await expectStatus(assertPrayerGenerationGroup(GENERATION, fileIds), 409)
    expect(error.data).toEqual({ code: 'generation_mismatch' })
  })
})

describe('getPrayerGeneration', () => {
  it('devuelve sus grupos en orden y, para cada uno, la imagen guardada más reciente (o null), en tres consultas', async () => {
    const newer = new Date(created.getTime() + 60_000)
    // Las imágenes salen primero, luego las peticiones disponibles y al final la fila (las tres van en paralelo). Las imágenes
    // llegan de la más reciente a la más antigua; las dos son del primer grupo.
    const fake = installNitro([[imageRow(IMAGE_NEW, [UUID2, UUID], newer), imageRow(IMAGE_OLD, [UUID, UUID2], created)], [], [generationRow()]])
    const generation = await getPrayerGeneration(GENERATION)
    expect(generation).toMatchObject({ id: GENERATION, createdAt: created.toISOString(), author: { userId: 'u1', name: 'Ana', active: true } })
    expect(generation.groups.map(group => [group.index, group.fileIds, group.image?.id ?? null])).toEqual([
      [1, [UUID, UUID2], IMAGE_NEW],
      [2, [FILE3], null],
    ])
    expect(generation.groups[0]!.image).toMatchObject({ previewUrl: `/api/peticiones/imagenes/${IMAGE_NEW}/content`, generationId: GENERATION, requestCount: 2 })
    expect(generation.groups.map(group => group.requests)).toEqual([[], []])
    expect(fake.calls.filter(c => c.method === 'select')).toHaveLength(3)
  })

  it('quien la creó ya no está activa: se muestra como inactiva', async () => {
    installNitro([[], [], [generationRow({ authorName: null, authorStatus: 'removed' })]])
    expect((await getPrayerGeneration(GENERATION)).author).toEqual({ userId: 'u1', name: 'Usuario', active: false })
  })

  it('no existe → 404 generation_not_found', async () => {
    installNitro([[], [], []])
    const error = await expectStatus(getPrayerGeneration(GENERATION), 404)
    expect(error.data).toEqual({ code: 'generation_not_found' })
  })
})

describe('GET /api/peticiones/generaciones/:id', () => {
  const FILE = 'api/peticiones/generaciones/[id].get.ts'

  it('devuelve la generación con no-store', async () => {
    const generation = { id: GENERATION, groups: [] }
    const getPrayerGeneration = vi.fn(async () => generation)
    installNitro([], { getPrayerGeneration })
    const handler = await loadHandler(FILE)
    const event = makeEvent({ url: `/api/peticiones/generaciones/${GENERATION}`, params: { id: GENERATION } })
    expect(await handler(event)).toBe(generation)
    expect(getPrayerGeneration).toHaveBeenCalledWith(GENERATION)
    expect(event.node.res.getHeader('Cache-Control')).toBe('no-store')
  })

  it('un id que no es UUID → 404 sin consultar', async () => {
    const getPrayerGeneration = vi.fn()
    installNitro([], { getPrayerGeneration })
    const handler = await loadHandler(FILE)
    await expectStatus(Promise.resolve().then(() => handler(makeEvent({ url: '/api/peticiones/generaciones/x', params: { id: 'x' } }))), 404)
    expect(getPrayerGeneration).not.toHaveBeenCalled()
  })

  it('exige sesión de equipo', async () => {
    installNitro([])
    await expectGuarded(await loadHandler(FILE), { url: `/api/peticiones/generaciones/${GENERATION}`, params: { id: GENERATION } })
  })
})

describe('POST /api/peticiones/imagenes con generationId', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4E, 0x47])
  const FILE = 'api/peticiones/imagenes/index.post.ts'

  function install(assert: (...args: unknown[]) => Promise<void> = async () => {}) {
    const createPrayerImage = vi.fn(async () => ({ mediaType: 'image/png', data: PNG, count: 2 }))
    const assertPrayerGenerationGroup = vi.fn(assert)
    const fake = installNitro([], { createPrayerImage, assertPrayerGenerationGroup, hitRateLimit: vi.fn(async () => {}) })
    return { createPrayerImage, assertPrayerGenerationGroup, fake }
  }

  const post = async (body: unknown) => {
    const handler = await loadHandler<Record<string, unknown>>(FILE)
    return Promise.resolve().then(() => handler(makeEvent({ method: 'POST', url: '/api/peticiones/imagenes', body })))
  }

  it('comprueba que las peticiones sean un grupo de la generación y guarda la imagen ligada a ella', async () => {
    const { assertPrayerGenerationGroup, fake } = install()
    const image = await post({ fileIds: [UUID, UUID2], generationId: GENERATION })
    expect(assertPrayerGenerationGroup).toHaveBeenCalledWith(GENERATION, [UUID, UUID2])
    expect(image.generationId).toBe(GENERATION)
    expect(fake.calls.find(c => c.method === 'values')?.args[0]).toMatchObject({ fileIds: [UUID, UUID2], generationId: GENERATION })
  })

  it('sin generationId no se comprueba ninguna generación', async () => {
    const { assertPrayerGenerationGroup } = install()
    expect((await post({ fileIds: [UUID] })).generationId).toBeNull()
    expect(assertPrayerGenerationGroup).not.toHaveBeenCalled()
  })

  it.each([
    ['generation_not_found', 404],
    ['generation_mismatch', 409],
  ] as const)('%s → %i sin generar ni subir nada', async (code, status) => {
    const { createPrayerImage } = install(async () => { throw prayerError(code) })
    const error = await expectStatus(post({ fileIds: [UUID], generationId: GENERATION }), status)
    expect(error.data).toEqual({ code })
    expect(createPrayerImage).not.toHaveBeenCalled()
    expect(s3.putObject).not.toHaveBeenCalled()
  })

  it('un generationId que no es UUID → 422', async () => {
    const { createPrayerImage } = install()
    await expectStatus(post({ fileIds: [UUID], generationId: 'x' }), 422)
    expect(createPrayerImage).not.toHaveBeenCalled()
  })
})

describe('POST /api/peticiones/imagenes con replaceImageId («Generar de nuevo»)', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4E, 0x47])
  const FILE = 'api/peticiones/imagenes/index.post.ts'
  const OLD = imageRow(IMAGE_OLD, [UUID2, UUID], created)

  /** Cola de la base: la imagen a reemplazar (o nada), las dos inserciones del guardado y el borrado de la anterior. */
  function install(target: unknown[] = [OLD], { deleted = [] as unknown } = {}) {
    const order: string[] = []
    const createPrayerImage = vi.fn(async () => {
      order.push('create')
      return { mediaType: 'image/png', data: PNG, count: 2 }
    })
    const fake = installNitro([target, [], [], deleted], {
      createPrayerImage,
      assertPrayerGenerationGroup: vi.fn(async () => { order.push('group') }),
      hitRateLimit: vi.fn(async () => { order.push('limit') }),
    })
    return { createPrayerImage, fake, order }
  }

  const post = async (body: unknown, auth = authAs()) => {
    const handler = await loadHandler<Record<string, unknown>>(FILE)
    return Promise.resolve().then(() => handler(makeEvent({ method: 'POST', url: '/api/peticiones/imagenes', body, auth })))
  }
  const body = { fileIds: [UUID, UUID2], generationId: GENERATION, replaceImageId: IMAGE_OLD }

  beforeEach(() => {
    s3.deleteMany.mockReset().mockResolvedValue(undefined)
  })

  it('comprueba la imagen antes de gastar crédito, guarda la nueva y después borra la anterior (fila y objeto)', async () => {
    const { createPrayerImage, fake, order } = install()
    const image = await post(body)
    expect(order).toEqual(['limit', 'group', 'create'])
    expect(createPrayerImage).toHaveBeenCalledTimes(1)
    expect(image.generationId).toBe(GENERATION)
    expect(image.id).not.toBe(IMAGE_OLD)
    // La comprobación lee la imagen a reemplazar; el borrado va contra esa misma fila.
    expect(fake.calls.filter(c => c.method === 'delete')).toHaveLength(1)
    const wheres = fake.calls.filter(c => c.method === 'where').map(c => sqlText(c.args[0]))
    expect(wheres.at(-1)).toContain(IMAGE_OLD)
    expect(s3.deleteMany).toHaveBeenCalledWith([OLD.storageKey])
  })

  it('un administrador puede reemplazar la imagen de otra persona', async () => {
    install([{ ...OLD, createdBy: 'otra' }])
    await post(body, authAs({ role: 'admin' }))
    expect(s3.deleteMany).toHaveBeenCalledWith([OLD.storageKey])
  })

  it('una editora que no la generó → 403 sin generar nada', async () => {
    const { createPrayerImage } = install([{ ...OLD, createdBy: 'otra' }])
    const error = await expectStatus(post(body), 403)
    expect(error.message).toBe('Solo quien la generó o un administrador puede eliminar esta imagen.')
    expect(createPrayerImage).not.toHaveBeenCalled()
    expect(s3.putObject).not.toHaveBeenCalled()
  })

  it.each([
    ['de otra generación', { ...OLD, generationId: '00000000-0000-4000-8000-0000000000aa' }],
    ['sin generación', { ...OLD, generationId: null }],
    ['con otras peticiones', { ...OLD, fileIds: [UUID] }],
  ])('una imagen %s → 409 generation_mismatch sin generar nada', async (_, row) => {
    const { createPrayerImage } = install([row])
    const error = await expectStatus(post(body), 409)
    expect(error.data).toEqual({ code: 'generation_mismatch' })
    expect(createPrayerImage).not.toHaveBeenCalled()
  })

  it('si la imagen ya no existe (otra persona la reemplazó), la nueva se guarda igual y no se borra nada', async () => {
    const { createPrayerImage, fake } = install([])
    const image = await post(body)
    expect(createPrayerImage).toHaveBeenCalledTimes(1)
    expect(image.generationId).toBe(GENERATION)
    expect(fake.calls.some(c => c.method === 'delete')).toBe(false)
    expect(s3.deleteMany).not.toHaveBeenCalled()
  })

  it('si no se puede borrar la anterior, se registra y la nueva sigue guardada (201)', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    install([OLD], { deleted: new Error('db caída') })
    const image = await post(body)
    expect(image.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(error).toHaveBeenCalledWith('[prayer-image] replace_failed')
    expect(s3.deleteMany).not.toHaveBeenCalled()
    error.mockRestore()
  })

  it('si la fila se borró pero el objeto no, se registra y responde 201', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    s3.deleteMany.mockRejectedValue(new Error('bucket'))
    install()
    await post(body)
    expect(error).toHaveBeenCalledWith('[prayer-image] object not deleted')
    error.mockRestore()
  })

  it('si la imagen nueva no se guarda, la anterior no se toca', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const fake = installNitro([[OLD], new Error('db caída')], {
      createPrayerImage: vi.fn(async () => ({ mediaType: 'image/png', data: PNG, count: 2 })),
      assertPrayerGenerationGroup: vi.fn(async () => {}),
      hitRateLimit: vi.fn(async () => {}),
    })
    expect((await expectStatus(post(body), 502)).data).toEqual({ code: 'save_failed' })
    expect(fake.calls.some(c => c.method === 'delete')).toBe(false)
    // Solo se borra el objeto nuevo que quedó suelto.
    expect(s3.deleteMany).toHaveBeenCalledTimes(1)
    expect(s3.deleteMany.mock.calls[0]![0]).not.toEqual([OLD.storageKey])
    error.mockRestore()
  })

  it('replaceImageId sin generationId → 422 sin límite ni generación', async () => {
    const { createPrayerImage, order } = install()
    const error = await expectStatus(post({ fileIds: [UUID], replaceImageId: IMAGE_OLD }), 422)
    expect((error.data as { errors: Record<string, string> }).errors).toEqual({ generationId: 'Para reemplazar una imagen indica su generación' })
    expect(order).toEqual([])
    expect(createPrayerImage).not.toHaveBeenCalled()
  })

  it('un replaceImageId que no es UUID → 422', async () => {
    install()
    await expectStatus(post({ ...body, replaceImageId: 'x' }), 422)
  })
})
