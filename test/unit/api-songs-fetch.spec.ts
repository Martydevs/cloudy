// T022 — Obtener la letra, abrir la ficha y volver a obtenerla (feature 006, contracts/api.md § 1–3). `useDb` y
// `extractLyrics` (la llamada a `cloudy-api`) simulados: sin red ni base. Un fallo no escribe nada (FR-009).
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SongContent } from '../../server/utils/songs'
import { songError } from '../../server/utils/songs'
import { expectGuarded, expectStatus, installNitro, loadHandler, makeEvent, UUID } from './helpers/nitro'

afterEach(() => {
  vi.unstubAllGlobals()
})

const URL = 'https://letras.com/musiko/de-buenas-part-josh-gamez'
const created = new Date('2026-11-05T10:00:00.000Z')

const row = (changes: Record<string, unknown> = {}) => ({
  id: UUID,
  sourceUrl: URL,
  title: 'De Buenas',
  artist: 'Musiko',
  lyrics: [['uno', 'dos'], ['tres']],
  lastViewedAt: created,
  lastViewedBy: 'u1',
  createdAt: created,
  updatedAt: created,
  ...changes,
})

const detail = (changes: Record<string, unknown> = {}) => ({
  id: UUID,
  title: 'De Buenas',
  artist: 'Musiko',
  sourceUrl: URL,
  lyrics: [['uno', 'dos'], ['tres']],
  lineCount: 3,
  createdAt: created.toISOString(),
  updatedAt: created.toISOString(),
  ...changes,
})

const content = (changes: Partial<SongContent> = {}): SongContent => ({ title: 'De Buenas', artist: 'Musiko', stanzas: [['uno', 'dos'], ['tres']], ...changes })

const writes = (fake: { calls: { method: string }[] }) => fake.calls.filter(c => c.method === 'insert' || c.method === 'onConflictDoUpdate')

describe('POST /api/songs/fetch', () => {
  it('enlace inválido → 400 con data.reason, sin tocar la base ni el servicio', async () => {
    const extractLyrics = vi.fn()
    const fake = installNitro([], { extractLyrics })
    const handler = await loadHandler('api/songs/fetch.post.ts')
    for (const [url, reason] of [['hola', 'not_url'], ['http://www.letras.com/a/b/', 'not_https'], ['https://letras.com.otro.test/a/b/', 'not_letras'], ['https://www.letras.com/musiko/', 'not_song']]) {
      const error = await expectStatus(Promise.resolve().then(() => handler(makeEvent({ body: { url } }))), 400)
      expect(error.data).toEqual({ reason })
      expect(error.message).toMatch(/\S/)
    }
    expect(extractLyrics).not.toHaveBeenCalled()
    expect(fake.calls).toHaveLength(0)
  })

  it('sin url → 422 de validación', async () => {
    installNitro([], { extractLyrics: vi.fn() })
    const handler = await loadHandler('api/songs/fetch.post.ts')
    await expectStatus(Promise.resolve().then(() => handler(makeEvent({ body: {} }))), 422)
  })

  it('ya guardada (mismo enlace normalizado) → 200 fetched false, registra la vista y no llama al servicio', async () => {
    const extractLyrics = vi.fn()
    const fake = installNitro([[row()]], { extractLyrics })
    const handler = await loadHandler('api/songs/fetch.post.ts')
    const event = makeEvent({ body: { url: ' https://www.letras.com/Musiko/de-buenas-part-josh-gamez/?utm_source=x ' } })
    expect(await handler(event)).toEqual({ song: detail(), fetched: false })
    expect(extractLyrics).not.toHaveBeenCalled()
    expect(fake.calls.map(c => c.method)).toEqual(['update', 'set', 'where', 'returning'])
    expect(event.node.res.statusCode).toBe(200)
    expect(event.node.res.getHeader('Cache-Control')).toBe('no-store')
  })

  it('nueva con letra → pide el enlace normalizado, upsert + vista en un db.batch y 201 fetched true', async () => {
    const extractLyrics = vi.fn(async () => content())
    const fake = installNitro([[], [row()]], { extractLyrics })
    const handler = await loadHandler('api/songs/fetch.post.ts')
    const event = makeEvent({ body: { url: 'https://www.letras.com/musiko/de-buenas-part-josh-gamez/' } })
    expect(await handler(event)).toEqual({ song: detail(), fetched: true })
    expect(extractLyrics).toHaveBeenCalledTimes(1)
    expect(extractLyrics).toHaveBeenCalledWith(URL)
    expect(fake.db.batch).toHaveBeenCalledTimes(1)
    const values = fake.calls.find(c => c.method === 'values')!.args[0] as Record<string, unknown>
    expect(values).toMatchObject({ sourceUrl: URL, title: 'De Buenas', artist: 'Musiko', lyrics: [['uno', 'dos'], ['tres']], lastViewedBy: 'u1' })
    expect(values.lastViewedAt).toBeInstanceOf(Date)
    expect(fake.calls.some(c => c.method === 'onConflictDoUpdate')).toBe(true)
    expect(event.node.res.statusCode).toBe(201)
  })

  it.each([
    ['not_configured', 503],
    ['misconfigured', 502],
    ['busy', 503],
    ['fetch_failed', 502],
    ['no_lyrics', 404],
    ['lyrics_too_long', 422],
    ['waking', 503],
    ['invalid', 502],
  ] as const)('el error %s del servicio sale tal cual y no escribe', async (code, status) => {
    const fake = installNitro([[]], { extractLyrics: vi.fn(async () => { throw songError(code) }) })
    const handler = await loadHandler('api/songs/fetch.post.ts')
    const error = await expectStatus(Promise.resolve(handler(makeEvent({ body: { url: URL } }))), status)
    expect(error.data).toEqual({ code })
    expect(error.message).toMatch(/\S/)
    expect(writes(fake)).toEqual([])
    expect(fake.db.batch).not.toHaveBeenCalled()
  })

  it('sin letra → 404 con su texto', async () => {
    installNitro([[]], { extractLyrics: vi.fn(async () => { throw songError('no_lyrics') }) })
    const handler = await loadHandler('api/songs/fetch.post.ts')
    const error = await expectStatus(Promise.resolve(handler(makeEvent({ body: { url: URL } }))), 404)
    expect(error.message).toBe('No encontramos una letra en ese enlace.')
  })

  it('si el upsert no devuelve fila → 502 fetch_failed', async () => {
    installNitro([[], []], { extractLyrics: vi.fn(async () => content()) })
    const handler = await loadHandler('api/songs/fetch.post.ts')
    await expectStatus(Promise.resolve(handler(makeEvent({ body: { url: URL } }))), 502)
  })

  it('exige sesión de equipo', async () => {
    installNitro([], { extractLyrics: vi.fn() })
    const handler = await loadHandler('api/songs/fetch.post.ts')
    await expectGuarded(handler, { body: { url: URL } })
  })
})

describe('GET /api/songs/:id', () => {
  it('id que no es UUID → 404 sin consultar', async () => {
    const fake = installNitro([])
    const handler = await loadHandler('api/songs/[id]/index.get.ts')
    await expectStatus(Promise.resolve().then(() => handler(makeEvent({ params: { id: 'abc' } }))), 404)
    expect(fake.calls).toHaveLength(0)
  })

  it('inexistente → 404', async () => {
    installNitro([[]])
    const handler = await loadHandler('api/songs/[id]/index.get.ts')
    const error = await expectStatus(Promise.resolve(handler(makeEvent({ params: { id: UUID } }))), 404)
    expect(error.message).toBe('Esa canción ya no existe.')
  })

  it('existente → SongDetail con lineCount y la vista registrada en la misma sentencia', async () => {
    const fake = installNitro([[row()]])
    const handler = await loadHandler('api/songs/[id]/index.get.ts')
    const event = makeEvent({ params: { id: UUID } })
    expect(await handler(event)).toEqual(detail())
    expect(fake.calls.map(c => c.method)).toEqual(['update', 'set', 'where', 'returning'])
    expect(fake.calls[1]!.args[0]).toMatchObject({ lastViewedBy: 'u1' })
    expect(event.node.res.getHeader('Cache-Control')).toBe('no-store')
  })

  it('una letra guardada que no es arreglo se muestra vacía', async () => {
    installNitro([[row({ lyrics: null })]])
    const handler = await loadHandler('api/songs/[id]/index.get.ts')
    expect(await handler(makeEvent({ params: { id: UUID } }))).toMatchObject({ lyrics: [], lineCount: 0 })
  })

  it('exige sesión de equipo', async () => {
    installNitro([])
    await expectGuarded(await loadHandler('api/songs/[id]/index.get.ts'), { params: { id: UUID } })
  })
})

describe('POST /api/songs/:id/refresh', () => {
  it('con letra válida reemplaza lyrics, title, artist y updated_at', async () => {
    const extractLyrics = vi.fn(async () => content({ title: 'Nuevo', artist: null, stanzas: [['otra']] }))
    const updated = row({ title: 'Nuevo', artist: null, lyrics: [['otra']], updatedAt: new Date('2026-11-06T10:00:00.000Z') })
    const fake = installNitro([[row()], [updated]], { extractLyrics })
    const handler = await loadHandler('api/songs/[id]/refresh.post.ts')
    expect(await handler(makeEvent({ method: 'POST', params: { id: UUID } }))).toEqual(detail({ title: 'Nuevo', artist: null, lyrics: [['otra']], lineCount: 1, updatedAt: '2026-11-06T10:00:00.000Z' }))
    expect(extractLyrics).toHaveBeenCalledWith(URL)
    const set = fake.calls.find(c => c.method === 'set')!.args[0] as Record<string, unknown>
    expect(set).toMatchObject({ title: 'Nuevo', artist: null, lyrics: [['otra']] })
    expect(set.updatedAt).toBeDefined()
  })

  it.each(['no_lyrics', 'fetch_failed', 'busy', 'waking', 'lyrics_too_long'] as const)('con el error %s deja la fila intacta', async (code) => {
    const fake = installNitro([[row()]], { extractLyrics: vi.fn(async () => { throw songError(code) }) })
    const handler = await loadHandler('api/songs/[id]/refresh.post.ts')
    await expect(Promise.resolve(handler(makeEvent({ method: 'POST', params: { id: UUID } })))).rejects.toMatchObject({ data: { code } })
    expect(fake.calls.some(c => c.method === 'update')).toBe(false)
  })

  it('inexistente → 404 sin llamar al servicio; si desaparece al guardar, también 404', async () => {
    const extractLyrics = vi.fn(async () => content())
    installNitro([[]], { extractLyrics })
    let handler = await loadHandler('api/songs/[id]/refresh.post.ts')
    await expectStatus(Promise.resolve(handler(makeEvent({ method: 'POST', params: { id: UUID } }))), 404)
    expect(extractLyrics).not.toHaveBeenCalled()

    installNitro([[row()], []], { extractLyrics })
    handler = await loadHandler('api/songs/[id]/refresh.post.ts')
    await expectStatus(Promise.resolve(handler(makeEvent({ method: 'POST', params: { id: UUID } }))), 404)
  })

  it('exige sesión de equipo; id sin forma → 404', async () => {
    installNitro([])
    const handler = await loadHandler('api/songs/[id]/refresh.post.ts')
    await expectGuarded(handler, { method: 'POST', params: { id: UUID } })
    await expectStatus(Promise.resolve().then(() => handler(makeEvent({ method: 'POST', params: { id: 'x' } }))), 404)
  })
})
