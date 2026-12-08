// Regresión: un 401/403 que llega tarde, de una petición mandada en una sesión anterior, no puede cerrar la sesión
// actual, detener su reproductor ni redirigirla (`plugins/api-errors.ts` + el contador de sesión de `useMe`).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import type { Me } from '#shared/types/api'
import { failWith, flush, mockApi } from './helpers/api'

const { navigateToMock, closeLongPlayerMock } = vi.hoisted(() => ({ navigateToMock: vi.fn(), closeLongPlayerMock: vi.fn() }))
mockNuxtImport('navigateTo', () => navigateToMock)
vi.mock('~/composables/useLongPlayer', async importOriginal => ({
  ...await importOriginal<typeof import('~/composables/useLongPlayer')>(),
  closeLongPlayer: closeLongPlayerMock,
}))

function account(id: string, name: string): Me {
  const email = `${id}@x.org`
  return { user: { id, email, name }, profile: { userId: id, email, name, role: 'editor', status: 'active', createdAt: '' } }
}
const ana = account('u-ana', 'Ana')
const beto = account('u-beto', 'Beto')

// Las rutas de prueba no existen en el árbol tipado de Nitro: se usa `useApi` como fetch genérico.
const apiGet = (url: string) => (useApi() as unknown as (u: string) => Promise<unknown>)(url)

/** Deja `who` como la sesión actual, por el mismo camino que un inicio de sesión (`refreshMe`). */
async function signIn(who: Me) {
  mockApi('GET', '/api/me', who)
  await useMe().refreshMe()
}

let seq = 0

/** Un endpoint que no responde hasta `release()`, y entonces falla con `status`. La petición ya salió al volver. */
async function heldRequest(status: number, data?: Record<string, unknown>) {
  const url = `/api/held-${++seq}`
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  let arrived = false
  mockApi('GET', url, async (event) => {
    arrived = true
    await gate
    return failWith(status, data)(event)
  })
  const outcome = apiGet(url).then(() => 'ok', () => 'rejected')
  await vi.waitFor(() => expect(arrived).toBe(true))
  return { release, outcome }
}

beforeEach(async () => {
  useMe().clearMe()
  await signIn(ana)
  navigateToMock.mockReset()
  closeLongPlayerMock.mockReset()
})

describe('respuesta de una sesión anterior', () => {
  it.each([
    ['401', 401, undefined],
    ['403 por estado de cuenta', 403, { reason: 'disabled' }],
    ['403 sin motivo', 403, undefined],
  ] as const)('%s que llega cuando ya entró otra cuenta: no cierra su sesión, no detiene su reproductor y no redirige', async (_name, status, data) => {
    const held = await heldRequest(status, data)

    useMe().clearMe()
    await signIn(beto)
    held.release()

    // Quien llamó sí recibe el error.
    expect(await held.outcome).toBe('rejected')
    await flush()
    expect(useMe().me.value).toEqual(beto)
    expect(navigateToMock).not.toHaveBeenCalled()
    expect(closeLongPlayerMock).not.toHaveBeenCalled()
  })

  it('la misma persona que sale y vuelve a entrar: decide el contador, no el id del usuario', async () => {
    for (const [status, data] of [[401, undefined], [403, { reason: 'removed' }], [403, undefined]] as const) {
      const held = await heldRequest(status, data)
      useMe().clearMe()
      await signIn(ana)
      held.release()

      expect(await held.outcome).toBe('rejected')
      await flush()
      expect(useMe().me.value).toEqual(ana)
      expect(navigateToMock).not.toHaveBeenCalled()
      expect(closeLongPlayerMock).not.toHaveBeenCalled()
    }
  })

  it('una sesión que se cerró mientras la petición viajaba: el 401 tardío no vuelve a redirigir', async () => {
    const held = await heldRequest(401)
    useMe().clearMe()
    held.release()
    expect(await held.outcome).toBe('rejected')
    expect(navigateToMock).not.toHaveBeenCalled()
    expect(closeLongPlayerMock).not.toHaveBeenCalled()
  })
})

describe('respuesta de la sesión actual (sin cambios)', () => {
  it('401: cierra el reproductor, limpia el perfil y lleva a login conservando la ruta', async () => {
    const held = await heldRequest(401)
    held.release()
    expect(await held.outcome).toBe('rejected')
    expect(closeLongPlayerMock).toHaveBeenCalledTimes(1)
    expect(useMe().me.value).toBeNull()
    expect(navigateToMock).toHaveBeenCalledTimes(1)
    expect(navigateToMock).toHaveBeenCalledWith(`/login?redirect=${encodeURIComponent(useRoute().fullPath)}`)
  })

  it('403 por estado de cuenta: cierra el reproductor, refresca el perfil y lleva a /pendiente', async () => {
    const disabled: Me = { ...ana, profile: { ...ana.profile!, status: 'disabled' } }
    mockApi('GET', '/api/me', disabled)
    const held = await heldRequest(403, { reason: 'disabled' })
    held.release()
    expect(await held.outcome).toBe('rejected')
    expect(closeLongPlayerMock).toHaveBeenCalledTimes(1)
    expect(useMe().me.value).toEqual(disabled)
    expect(navigateToMock).toHaveBeenCalledWith('/pendiente')
  })

  it('403 sin motivo lleva a acceso denegado sin tocar el reproductor; un 500 no hace nada', async () => {
    const denied = await heldRequest(403)
    denied.release()
    expect(await denied.outcome).toBe('rejected')
    expect(navigateToMock).toHaveBeenCalledWith('/acceso-denegado')
    expect(closeLongPlayerMock).not.toHaveBeenCalled()
    expect(useMe().me.value).toEqual(ana)

    navigateToMock.mockReset()
    const broken = await heldRequest(500)
    broken.release()
    expect(await broken.outcome).toBe('rejected')
    expect(navigateToMock).not.toHaveBeenCalled()
    expect(closeLongPlayerMock).not.toHaveBeenCalled()
    expect(useMe().me.value).toEqual(ana)
  })

  it('varios 401 de la misma sesión: el primero la cierra y los demás ya no redirigen', async () => {
    const first = await heldRequest(401)
    const second = await heldRequest(401)
    first.release()
    second.release()
    expect([await first.outcome, await second.outcome]).toEqual(['rejected', 'rejected'])
    await flush()
    expect(navigateToMock).toHaveBeenCalledTimes(1)
    expect(closeLongPlayerMock).toHaveBeenCalledTimes(1)
  })
})

describe('contador de sesión de useMe', () => {
  it('no cambia si refreshMe devuelve al mismo usuario; sube con otro usuario, con una sesión perdida y con clearMe', async () => {
    const { sessionEpoch, refreshMe, clearMe } = useMe()
    const start = sessionEpoch.value

    // El mismo usuario con otro estado o rol es la misma sesión (sondeo de /pendiente, 403 por estado de cuenta).
    mockApi('GET', '/api/me', { ...ana, profile: { ...ana.profile!, role: 'admin' } })
    await refreshMe()
    await refreshMe()
    expect(sessionEpoch.value).toBe(start)

    await signIn(beto)
    expect(sessionEpoch.value).toBe(start + 1)

    mockApi('GET', '/api/me', failWith(401))
    await refreshMe()
    expect(sessionEpoch.value).toBe(start + 2)
    // Sin sesión antes y después: nada cambió.
    await refreshMe()
    expect(sessionEpoch.value).toBe(start + 2)

    clearMe()
    expect(sessionEpoch.value).toBe(start + 3)
  })
})
