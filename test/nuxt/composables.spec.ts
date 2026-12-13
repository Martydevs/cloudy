import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { defineComponent, h } from 'vue'
import type { FileItem, FolderItem, Me, Profile } from '#shared/types/api'
import { baseName } from '~/composables/useItemActions'
import { closeLongPlayer } from '~/composables/useLongPlayer'
import { calls, failWith, flush, mockApi, resetCalls } from './helpers/api'

const { navigateToMock } = vi.hoisted(() => ({ navigateToMock: vi.fn() }))
mockNuxtImport('navigateTo', () => navigateToMock)

const auth = vi.hoisted(() => {
  const ok = () => Promise.resolve({ data: {}, error: null })
  return {
    client: {
      signUp: { email: vi.fn(ok) },
      signIn: { email: vi.fn(ok) },
      signOut: vi.fn(ok),
      requestPasswordReset: vi.fn(ok),
      resetPassword: vi.fn(ok),
      changePassword: vi.fn(ok),
      updateUser: vi.fn(ok),
    },
    createAuthClient: vi.fn(),
  }
})
vi.mock('@neondatabase/auth', () => ({ createAuthClient: auth.createAuthClient.mockImplementation(() => auth.client) }))

const me: Me = {
  user: { id: 'u1', email: 'a@x.org', name: 'Ana' },
  profile: { userId: 'u1', email: 'a@x.org', name: 'Ana', role: 'editor', status: 'active', createdAt: '' },
}

const file: FileItem = {
  id: 'f1', folderId: null, name: 'foto.jpg', extension: 'jpg', mimeType: 'image/jpeg', category: 'image', sizeBytes: 1,
  hasThumbnail: false, hasPreview: false, origin: 'team', uploadedBy: null, guestName: null, createdAt: '', updatedAt: '',
}
const folder: FolderItem = { id: 'd1', name: 'Domingo', parentId: null, createdAt: '', updatedAt: '' }

beforeEach(() => {
  navigateToMock.mockReset()
  resetCalls()
  useToast().toasts.value = []
  mockApi('GET', '/api/me', me)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useItemActions', () => {
  it('crea carpetas e informa si se agregó un sufijo', async () => {
    const changed = vi.fn()
    const actions = useItemActions(changed)
    mockApi('POST', '/api/folders', { ...folder, name: 'Domingo (2)' })
    actions.open({ type: 'create', parentId: null })
    await actions.submitName('Domingo')
    expect(calls.at(-1)).toMatchObject({ method: 'POST', body: { name: 'Domingo', parentId: null } })
    expect(useToast().toasts.value.at(-1)?.message).toBe('Ya existía «Domingo»: se creó «Domingo (2)»')
    expect(changed).toHaveBeenCalledWith('created', 'folder', expect.objectContaining({ name: 'Domingo (2)' }))
    expect(actions.dialog.value).toBeNull()

    mockApi('POST', '/api/folders', folder)
    actions.open({ type: 'create', parentId: 'd0' })
    await actions.submitName('Domingo')
    expect(useToast().toasts.value.at(-1)?.message).toBe('Carpeta «Domingo» creada')
  })

  it('renombra archivos agregando su extensión y carpetas tal cual', async () => {
    const changed = vi.fn()
    const actions = useItemActions(changed)
    mockApi('PATCH', '/api/files/f1', { ...file, name: 'portada.jpg' })
    actions.open({ type: 'rename', kind: 'file', item: file })
    await actions.submitName('portada')
    expect(calls.at(-1)).toMatchObject({ method: 'PATCH', url: '/api/files/f1', body: { name: 'portada.jpg' } })

    mockApi('PATCH', '/api/folders/d1', { ...folder, name: 'Ensayo' })
    actions.open({ type: 'rename', kind: 'folder', item: folder })
    await actions.submitName('Ensayo')
    expect(calls.at(-1)).toMatchObject({ url: '/api/folders/d1', body: { name: 'Ensayo' } })
    expect(changed).toHaveBeenLastCalledWith('renamed', 'folder', expect.objectContaining({ name: 'Ensayo' }))
  })

  it('muestra el error del servidor en el diálogo y lo mantiene abierto', async () => {
    const actions = useItemActions(vi.fn())
    mockApi('PATCH', '/api/folders/d1', failWith(422, { errors: { name: 'No uses los caracteres / \\ : * ? " < > |' } }))
    actions.open({ type: 'rename', kind: 'folder', item: folder })
    await actions.submitName('a')
    expect(actions.serverError.value).toBe('No uses los caracteres / \\ : * ? " < > |')
    expect(actions.dialog.value?.type).toBe('rename')
    expect(actions.busy.value).toBe(false)
  })

  it('mueve archivos y carpetas; un fallo al mover avisa con un toast', async () => {
    const changed = vi.fn()
    const actions = useItemActions(changed)
    mockApi('PATCH', '/api/files/f1', { ...file, folderId: 'd1' })
    actions.open({ type: 'move', kind: 'file', item: file })
    await actions.submitMove('d1')
    expect(calls.at(-1)?.body).toEqual({ folderId: 'd1' })
    expect(useToast().toasts.value.at(-1)?.message).toBe('Se movió «foto.jpg»')

    mockApi('PATCH', '/api/folders/d1', failWith(409, undefined, 'No puedes mover una carpeta dentro de una de sus subcarpetas'))
    actions.open({ type: 'move', kind: 'folder', item: folder })
    await actions.submitMove(null)
    expect(calls.at(-1)?.body).toEqual({ parentId: null })
    // El endpoint simulado no transmite `message` (el servidor real sí; lo cubre el e2e del 422).
    expect(useToast().toasts.value.at(-1)).toMatchObject({ type: 'error', message: 'No pudimos mover el elemento. Inténtalo de nuevo.' })

    // Sin diálogo abierto no hace nada.
    actions.close()
    await actions.submitMove('d1')
    await actions.submitName('x')
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it('pide confirmación con el número de elementos antes de enviar una carpeta a la papelera', async () => {
    const changed = vi.fn()
    const actions = useItemActions(changed)
    const confirm = useConfirm()
    mockApi('GET', '/api/folders/d1/count', { items: 3 })
    mockApi('DELETE', '/api/folders/d1', { trashedItems: 4 })

    const pending = actions.trash('folder', folder)
    await flush()
    expect(confirm.options.value).toMatchObject({ title: '¿Eliminar «Domingo»?', danger: true })
    expect(confirm.options.value?.message).toContain('Se enviarán 3 elementos a la papelera')
    confirm.accept()
    await pending
    expect(changed).toHaveBeenCalledWith('trashed', 'folder', folder)
    expect(useToast().toasts.value.at(-1)?.message).toBe('«Domingo» se envió a la papelera')
  })

  it('cancelar la confirmación no borra nada; un fallo se informa', async () => {
    const changed = vi.fn()
    const actions = useItemActions(changed)
    const confirm = useConfirm()
    mockApi('DELETE', '/api/files/f1', failWith(500))

    const canceled = actions.trash('file', file)
    await flush()
    expect(confirm.options.value?.message).toBe('Podrás restaurarlo desde la papelera durante 30 días.')
    confirm.cancel()
    await canceled
    expect(calls.some(c => c.method === 'DELETE')).toBe(false)

    const failed = actions.trash('file', file)
    await flush()
    confirm.accept()
    await failed
    expect(changed).not.toHaveBeenCalled()
    expect(useToast().toasts.value.at(-1)).toMatchObject({ type: 'error', message: 'No pudimos eliminarlo. Inténtalo de nuevo.' })
  })

  it('baseName quita solo la extensión propia del archivo', () => {
    expect(baseName(file, 'file')).toBe('foto')
    expect(baseName({ ...file, name: 'raro' }, 'file')).toBe('raro')
    expect(baseName(folder, 'folder')).toBe('Domingo')
  })

  // ---- selección múltiple de Archivos: una confirmación, una petición y un aviso para todo lo marcado.
  const trashPosts = () => calls.filter(c => c.method === 'POST' && c.url === '/api/items/trash')

  it('trashMany: sin nada marcado no pregunta ni envía; con selección confirma una vez y manda todo en una petición', async () => {
    const changed = vi.fn()
    const actions = useItemActions(changed)
    const confirm = useConfirm()
    mockApi('POST', '/api/items/trash', { trashed: 2, skipped: [] })

    expect(await actions.trashMany({ files: [], folders: [] })).toBe(false)
    expect(confirm.options.value).toBeNull()
    expect(trashPosts()).toHaveLength(0)

    const pending = actions.trashMany({ files: [], folders: [folder, { ...folder, id: 'd2', name: 'Ensayo' }] })
    await flush()
    expect(confirm.options.value).toEqual({
      title: '¿Enviar 2 elementos a la papelera?',
      message: 'Las carpetas se envían con todo su contenido. Puedes recuperarlos desde Papelera.',
      confirmLabel: 'Enviar a la papelera',
      danger: true,
    })
    // Hasta confirmar no se envía nada.
    expect(trashPosts()).toHaveLength(0)
    confirm.accept()
    expect(await pending).toBe(true)
    expect(trashPosts().map(c => c.body)).toEqual([{ fileIds: [], folderIds: ['d1', 'd2'] }])
    expect(useToast().toasts.value.at(-1)).toMatchObject({ type: 'success', message: 'Se enviaron 2 elementos a la papelera' })
    expect(actions.busy.value).toBe(false)
    // Quien llama decide qué recargar con el `true`: aquí no se avisa elemento por elemento.
    expect(changed).not.toHaveBeenCalled()
  })

  it('trashMany: true si la lista cambió (aunque nada fuera a la papelera); false si se canceló o la petición falló', async () => {
    const actions = useItemActions(vi.fn())
    const confirm = useConfirm()
    const selection = { files: [file], folders: [folder] }

    // Otra persona ya había quitado todo: no es un error, pero la lista hay que recargarla.
    mockApi('POST', '/api/items/trash', { trashed: 0, skipped: ['f1', 'd1'] })
    const none = actions.trashMany(selection)
    await flush()
    expect(confirm.options.value?.message).toBe('La carpeta se envía con todo su contenido. Puedes recuperarlos desde Papelera.')
    confirm.accept()
    expect(await none).toBe(true)
    expect(trashPosts().at(-1)!.body).toEqual({ fileIds: ['f1'], folderIds: ['d1'] })
    expect(useToast().toasts.value.at(-1)).toMatchObject({ type: 'info', message: 'Esos elementos ya no estaban disponibles. Actualizamos la lista.' })

    const canceled = actions.trashMany(selection)
    await flush()
    confirm.cancel()
    expect(await canceled).toBe(false)
    expect(trashPosts()).toHaveLength(1)

    mockApi('POST', '/api/items/trash', failWith(500))
    const failed = actions.trashMany(selection)
    await flush()
    confirm.accept()
    expect(await failed).toBe(false)
    expect(trashPosts()).toHaveLength(2)
    expect(useToast().toasts.value.at(-1)).toMatchObject({ type: 'error', message: 'No pudimos enviar la selección a la papelera. Inténtalo de nuevo.' })
    expect(actions.busy.value).toBe(false)
  })

  it('trashMany: con el envío en curso marca busy e ignora otra llamada (doble clic)', async () => {
    let release: ((value: unknown) => void) | undefined
    mockApi('POST', '/api/items/trash', () => new Promise((resolve) => {
      release = resolve
    }))
    const actions = useItemActions(vi.fn())
    const confirm = useConfirm()

    const first = actions.trashMany({ files: [file], folders: [] })
    await flush()
    confirm.accept()
    await vi.waitFor(() => expect(release).toBeDefined())
    expect(actions.busy.value).toBe(true)

    expect(await actions.trashMany({ files: [file], folders: [] })).toBe(false)
    // Ni una segunda confirmación ni una segunda petición.
    expect(confirm.options.value).toBeNull()
    expect(trashPosts()).toHaveLength(1)

    release!({ trashed: 1, skipped: [] })
    expect(await first).toBe(true)
    expect(actions.busy.value).toBe(false)
    expect(useToast().toasts.value.at(-1)?.message).toBe('Se envió 1 elemento a la papelera')
  })
})

// Selección múltiple de Usuarios: `bulk` desactiva, elimina o cambia el rol de varias cuentas en una petición.
describe('useUserAdmin · bulk', () => {
  const account = (userId: string, changes: Partial<Profile> = {}): Profile => ({
    userId, email: `${userId}@x.org`, name: `Persona ${userId}`, role: 'editor', status: 'active', createdAt: '', ...changes,
  })
  const batchPosts = () => calls.filter(c => c.method === 'POST' && c.url === '/api/users/batch')
  const meRequests = () => calls.filter(c => c.url === '/api/me')
  const lastToast = () => useToast().toasts.value.at(-1)
  let previous: Me | null = null

  beforeEach(() => {
    previous = useMe().me.value
    useMe().me.value = { ...me, profile: { ...me.profile, role: 'admin' } }
    mockApi('POST', '/api/users/batch', { updated: ['u2'], skipped: [] })
  })

  afterEach(() => {
    useMe().me.value = previous
  })

  it('sin cuentas no hace nada; cada acción manda solo lo suyo, sin preguntar si son cuentas ajenas', async () => {
    const changed = vi.fn()
    const admin = useUserAdmin(changed)
    expect(await admin.bulk('disable', [])).toBe(false)
    expect(batchPosts()).toHaveLength(0)
    expect(changed).not.toHaveBeenCalled()

    expect(await admin.bulk('disable', [account('u2'), account('u3')])).toBe(true)
    expect(await admin.bulk('role', [account('u2')], 'admin')).toBe(true)
    // Un rol que llegue con otra acción no viaja en la petición.
    expect(await admin.bulk('disable', [account('u2')], 'admin')).toBe(true)
    expect(batchPosts().map(c => c.body)).toEqual([
      { ids: ['u2', 'u3'], action: 'disable' },
      { ids: ['u2'], action: 'role', role: 'admin' },
      { ids: ['u2'], action: 'disable' },
    ])
    expect(useConfirm().options.value).toBeNull()
    // Cada cambio recarga la lista de quien llama.
    expect(changed).toHaveBeenCalledTimes(3)
    // La propia cuenta no cambió: ni se vuelve a pedir el perfil ni se navega.
    expect(meRequests()).toHaveLength(0)
    expect(navigateToMock).not.toHaveBeenCalled()
    expect(admin.bulkBusy.value).toBe(false)
  })

  it('eliminar una sola cuenta confirma en singular; cancelar no envía nada y aceptar la elimina', async () => {
    const admin = useUserAdmin(vi.fn())
    const confirm = useConfirm()

    const canceled = admin.bulk('remove', [account('u2')])
    await flush()
    expect(confirm.options.value).toEqual({
      title: '¿Eliminar 1 cuenta?',
      message: 'Perderá el acceso a Cloudy. Sus archivos y su historial se conservan.',
      confirmLabel: 'Eliminar cuenta',
      danger: true,
    })
    confirm.cancel()
    expect(await canceled).toBe(false)
    expect(batchPosts()).toHaveLength(0)

    const accepted = admin.bulk('remove', [account('u2')])
    await flush()
    confirm.accept()
    expect(await accepted).toBe(true)
    expect(batchPosts().map(c => c.body)).toEqual([{ ids: ['u2'], action: 'remove' }])
    expect(lastToast()).toMatchObject({ type: 'success', message: '1 cuenta actualizada.' })
  })

  it('si ninguna cuenta cambió el aviso es informativo y dice por qué, en plural', async () => {
    mockApi('POST', '/api/users/batch', { updated: [], skipped: [{ id: 'u2', reason: 'not_found' }, { id: 'u3', reason: 'unchanged' }] })
    const admin = useUserAdmin(vi.fn())
    expect(await admin.bulk('disable', [account('u2'), account('u3')])).toBe(true)
    expect(lastToast()).toMatchObject({ type: 'info', message: '0 cuentas actualizadas. 2 ya estaban así o ya no existen.' })

    mockApi('POST', '/api/users/batch', { updated: ['u4'], skipped: [{ id: 'u2', reason: 'last_admin' }, { id: 'u3', reason: 'last_admin' }] })
    expect(await admin.bulk('role', [account('u2'), account('u3'), account('u4')], 'editor')).toBe(true)
    expect(lastToast()).toMatchObject({
      type: 'success',
      message: '1 cuenta actualizada. 2 no se cambiaron: debe existir al menos un administrador activo.',
    })
  })

  it('cambiar el rol no pregunta aunque la propia cuenta esté en la selección; si cambió, se vuelve a pedir el perfil', async () => {
    mockApi('POST', '/api/users/batch', { updated: ['u1'], skipped: [] })
    mockApi('GET', '/api/me', { ...me, profile: { ...me.profile, role: 'editor' } })
    const admin = useUserAdmin(vi.fn())
    expect(await admin.bulk('role', [account('u1', { role: 'admin' }), account('u2')], 'editor')).toBe(true)
    expect(useConfirm().options.value).toBeNull()
    expect(batchPosts().map(c => c.body)).toEqual([{ ids: ['u1', 'u2'], action: 'role', role: 'editor' }])
    expect(meRequests()).toHaveLength(1)
    expect(useMe().me.value?.profile.role).toBe('editor')
  })

  it('con un cambio en curso marca bulkBusy e ignora otra llamada; un fallo avisa y lo libera', async () => {
    let release: ((value: unknown) => void) | undefined
    mockApi('POST', '/api/users/batch', () => new Promise((resolve) => {
      release = resolve
    }))
    const admin = useUserAdmin(vi.fn())
    const first = admin.bulk('disable', [account('u2')])
    await vi.waitFor(() => expect(release).toBeDefined())
    expect(admin.bulkBusy.value).toBe(true)
    expect(await admin.bulk('disable', [account('u3')])).toBe(false)
    expect(batchPosts()).toHaveLength(1)

    release!({ updated: ['u2'], skipped: [] })
    expect(await first).toBe(true)
    expect(admin.bulkBusy.value).toBe(false)

    mockApi('POST', '/api/users/batch', failWith(500))
    const changed = vi.fn()
    const failing = useUserAdmin(changed)
    expect(await failing.bulk('disable', [account('u2')])).toBe(false)
    expect(lastToast()).toMatchObject({ type: 'error', message: 'No pudimos cambiar las cuentas seleccionadas. Inténtalo de nuevo.' })
    expect(failing.bulkBusy.value).toBe(false)
    // Sin cambio no hay nada que recargar.
    expect(changed).not.toHaveBeenCalled()
  })
})

// Las rutas de prueba no existen en el árbol tipado de Nitro: se usa `useApi` como fetch genérico.
const apiGet = (url: string) => (useApi() as unknown as (u: string) => Promise<unknown>)(url)

describe('useApi + plugin de errores', () => {
  it('401 limpia la sesión y lleva a login conservando la ruta', async () => {
    useMe().me.value = me
    mockApi('GET', '/api/x401', failWith(401))
    await expect(apiGet('/api/x401')).rejects.toBeTruthy()
    expect(useMe().me.value).toBeNull()
    expect(navigateToMock).toHaveBeenCalledWith(expect.stringMatching(/^\/login\?redirect=/))
  })

  it('401 y 403 por estado de cuenta detienen el reproductor de sonidos largos (login y /pendiente no tienen su bandeja); otro 403 no', async () => {
    class StubAudio extends EventTarget {
      paused = true
      attrs = new Map<string, string>()
      set src(value: string) { this.attrs.set('src', value) }
      getAttribute(name: string) { return this.attrs.get(name) ?? null }
      removeAttribute(name: string) { this.attrs.delete(name) }
      querySelectorAll() { return [] }
      load() {}
      play() { this.paused = false; return Promise.resolve() }
      pause() { this.paused = true }
    }
    vi.stubGlobal('Audio', StubAudio)
    try {
      const player = useLongPlayer()
      const open = () => player.open({ id: 's1', name: 'Prédica', category: 'Cultos', fileId: 'f1', durationMs: 5_400_000 }, { autoplay: true })

      open()
      mockApi('GET', '/api/x403c', failWith(403))
      await expect(apiGet('/api/x403c')).rejects.toBeTruthy()
      expect(player.track.value?.id).toBe('s1')

      mockApi('GET', '/api/x401b', failWith(401))
      await expect(apiGet('/api/x401b')).rejects.toBeTruthy()
      expect(player.track.value).toBeNull()

      open()
      mockApi('GET', '/api/x403d', failWith(403, { reason: 'disabled' }))
      await expect(apiGet('/api/x403d')).rejects.toBeTruthy()
      expect(player.track.value).toBeNull()
    }
    finally {
      closeLongPlayer()
      vi.unstubAllGlobals()
    }
  })

  it('403 por estado de cuenta refresca el perfil y lleva a /pendiente', async () => {
    mockApi('GET', '/api/x403a', failWith(403, { reason: 'disabled' }))
    await expect(apiGet('/api/x403a')).rejects.toBeTruthy()
    expect(navigateToMock).toHaveBeenCalledWith('/pendiente')
    expect(calls.some(c => c.url === '/api/me')).toBe(true)
  })

  it('otro 403 lleva a acceso denegado; otros errores no navegan', async () => {
    mockApi('GET', '/api/x403b', failWith(403))
    await expect(apiGet('/api/x403b')).rejects.toBeTruthy()
    expect(navigateToMock).toHaveBeenCalledWith('/acceso-denegado')

    navigateToMock.mockReset()
    mockApi('GET', '/api/x500', failWith(500))
    await expect(apiGet('/api/x500')).rejects.toBeTruthy()
    expect(navigateToMock).not.toHaveBeenCalled()
    mockApi('GET', '/api/ok', { ok: true })
    expect(await apiGet('/api/ok')).toEqual({ ok: true })
  })
})

describe('useMe', () => {
  it('carga el perfil y deriva el rol; un 401 deja la sesión vacía', async () => {
    const { refreshMe, isActive, isEditor, isAdmin, clearMe, loaded } = useMe()
    await refreshMe()
    expect(isActive.value && isEditor.value && !isAdmin.value).toBe(true)
    mockApi('GET', '/api/me', failWith(401))
    expect(await refreshMe()).toBeNull()
    expect(isActive.value).toBe(false)
    clearMe()
    expect(loaded.value).toBe(true)
    mockApi('GET', '/api/me', me)
  })
})

describe('useAuthClient', () => {
  beforeEach(() => {
    for (const fn of [auth.client.signUp.email, auth.client.signIn.email, auth.client.signOut, auth.client.requestPasswordReset, auth.client.resetPassword, auth.client.changePassword, auth.client.updateUser]) {
      fn.mockClear()
    }
  })

  it('registra e inicia sesión contra el proxy y recarga el perfil', async () => {
    const client = useAuthClient()
    expect(await client.signUp({ name: 'Ana', email: 'a@x.org', password: '12345678' })).toEqual(me)
    expect(await client.signIn({ email: 'a@x.org', password: '12345678' })).toEqual(me)
    expect(auth.createAuthClient).toHaveBeenCalledTimes(1)
    expect(auth.createAuthClient.mock.calls[0]![0]).toMatch(/\/api\/auth$/)
  })

  it('convierte los errores de Better Auth en AuthRequestError', async () => {
    auth.client.signIn.email.mockResolvedValueOnce({ data: null, error: { status: 401, code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid' } } as never)
    await expect(useAuthClient().signIn({ email: 'a@x.org', password: 'x' })).rejects.toMatchObject({ status: 401, code: 'INVALID_EMAIL_OR_PASSWORD' })
    auth.client.resetPassword.mockResolvedValueOnce({ data: null, error: { status: 400, statusText: 'Bad Request' } } as never)
    await expect(useAuthClient().resetPassword({ newPassword: '12345678', token: 't' })).rejects.toThrow('Bad Request')
    // Sin mensaje ni texto de estado, el error sigue siendo un AuthRequestError reconocible.
    auth.client.requestPasswordReset.mockResolvedValueOnce({ data: null, error: {} } as never)
    await expect(useAuthClient().requestPasswordReset({ email: 'a@x.org', redirectTo: 'http://x' })).rejects.toThrow('Error')
  })

  it('un enlace de restablecimiento inválido llega como INVALID_TOKEN aunque el cliente de Neon lance bad_jwt (T162, defecto 2)', async () => {
    // El cliente de Neon normaliza el `INVALID_TOKEN` (400) de Better Auth y lanza un error de sesión.
    auth.client.resetPassword.mockRejectedValueOnce(Object.assign(new Error('Invalid or expired session token'), { status: 401, code: 'bad_jwt' }))
    await expect(useAuthClient().resetPassword({ newPassword: '12345678', token: 'usado' })).rejects.toMatchObject({ code: 'INVALID_TOKEN', status: 401 })
    // Cualquier otro error lanzado se propaga tal cual.
    auth.client.resetPassword.mockRejectedValueOnce(Object.assign(new Error('red'), { status: 503, code: 'network_error' }))
    await expect(useAuthClient().resetPassword({ newPassword: '12345678', token: 't' })).rejects.toMatchObject({ code: 'network_error' })
  })

  it('un correo ya registrado llega como USER_ALREADY_EXISTS aunque el cliente de Neon lance validation_failed', async () => {
    // Better Auth responde 422 USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL; el cliente de Neon no lo conoce y lo normaliza.
    auth.client.signUp.email.mockRejectedValueOnce(Object.assign(new Error('User already exists. Use another email.'), { status: 422, code: 'validation_failed' }))
    await expect(useAuthClient().signUp({ name: 'Ana', email: 'a@x.org', password: '12345678' })).rejects.toMatchObject({ code: 'USER_ALREADY_EXISTS', status: 422 })
    auth.client.signUp.email.mockRejectedValueOnce(Object.assign(new Error('User already exists'), { status: 409, code: 'user_already_exists' }))
    await expect(useAuthClient().signUp({ name: 'Ana', email: 'a@x.org', password: '12345678' })).rejects.toMatchObject({ code: 'USER_ALREADY_EXISTS', status: 409 })
    // Otro 422 o cualquier otro error se propaga tal cual.
    auth.client.signUp.email.mockRejectedValueOnce(Object.assign(new Error('Invalid input'), { status: 422, code: 'validation_failed' }))
    await expect(useAuthClient().signUp({ name: 'Ana', email: 'a@x.org', password: '12345678' })).rejects.toMatchObject({ code: 'validation_failed' })
    auth.client.signUp.email.mockRejectedValueOnce(new Error('red'))
    await expect(useAuthClient().signUp({ name: 'Ana', email: 'a@x.org', password: '12345678' })).rejects.toThrow('red')
  })

  it('una contraseña actual incorrecta llega como INVALID_PASSWORD aunque el cliente de Neon lance invalid_credentials', async () => {
    // Better Auth responde 400 INVALID_PASSWORD; el cliente de Neon lo normaliza a invalid_credentials (401).
    auth.client.changePassword.mockRejectedValueOnce(Object.assign(new Error('Invalid login credentials'), { status: 401, code: 'invalid_credentials' }))
    await expect(useAuthClient().changePassword({ currentPassword: 'mala', newPassword: '12345678' })).rejects.toMatchObject({ code: 'INVALID_PASSWORD' })
    auth.client.changePassword.mockRejectedValueOnce(Object.assign(new Error('red'), { status: 503, code: 'network_error' }))
    await expect(useAuthClient().changePassword({ currentPassword: 'a', newPassword: '12345678' })).rejects.toMatchObject({ code: 'network_error' })
  })

  it('la página de restablecer muestra «El enlace caducó o ya se usó» y «Pedir un enlace nuevo» con un token usado', async () => {
    auth.client.resetPassword.mockRejectedValueOnce(Object.assign(new Error('Invalid or expired session token'), { status: 401, code: 'bad_jwt' }))
    const { default: RestablecerPage } = await import('~/pages/restablecer.vue')
    const wrapper = await mountSuspended(RestablecerPage, { route: '/restablecer?token=usado' })
    const [password, confirm] = wrapper.findAll('input[type="password"]')
    await password!.setValue('nueva-clave-123')
    await confirm!.setValue('nueva-clave-123')
    await wrapper.get('form').trigger('submit')
    await flush()
    expect(wrapper.text()).toContain('El enlace caducó o ya se usó')
    expect(wrapper.text()).not.toContain('Correo o contraseña incorrectos')
    expect(wrapper.get('a[href="/recuperar"]').text()).toBe('Pedir un enlace nuevo')
  })

  it('recuperación, cambio de contraseña y nombre', async () => {
    const client = useAuthClient()
    await client.requestPasswordReset({ email: 'a@x.org', redirectTo: 'http://x/restablecer' })
    await client.resetPassword({ newPassword: '12345678', token: 't' })
    await client.changePassword({ currentPassword: 'a', newPassword: '12345678' })
    await client.updateUser({ name: 'Ana' })
    expect(auth.client.changePassword).toHaveBeenCalledWith({ currentPassword: 'a', newPassword: '12345678', revokeOtherSessions: false })
    expect(auth.client.requestPasswordReset).toHaveBeenCalledWith({ email: 'a@x.org', redirectTo: 'http://x/restablecer' })
  })

  it('logout cierra la sesión y vuelve a login aunque Neon Auth falle', async () => {
    useMe().me.value = me
    await useAuthClient().logout()
    expect(useMe().me.value).toBeNull()
    expect(navigateToMock).toHaveBeenCalledWith('/login')

    auth.client.signOut.mockRejectedValueOnce(new Error('red'))
    useMe().me.value = me
    await useAuthClient().logout()
    expect(useMe().me.value).toBeNull()
  })

  it('logout detiene el reproductor de sonidos largos, aunque Neon Auth falle', async () => {
    class StubAudio extends EventTarget {
      paused = true
      attrs = new Map<string, string>()
      set src(value: string) { this.attrs.set('src', value) }
      getAttribute(name: string) { return this.attrs.get(name) ?? null }
      removeAttribute(name: string) { this.attrs.delete(name) }
      querySelectorAll() { return [] }
      load() {}
      play() { this.paused = false; return Promise.resolve() }
      pause() { this.paused = true }
    }
    vi.stubGlobal('Audio', StubAudio)
    try {
      const player = useLongPlayer()
      player.open({ id: 's1', name: 'Prédica', category: 'Cultos', fileId: 'f1', durationMs: 5_400_000 }, { autoplay: true })
      expect(player.track.value?.id).toBe('s1')
      auth.client.signOut.mockRejectedValueOnce(new Error('red'))
      await useAuthClient().logout()
      expect(player.track.value).toBeNull()
    }
    finally {
      vi.unstubAllGlobals()
    }
  })

  it('logout ignora los clics repetidos mientras cierra la sesión', async () => {
    let finish!: (value: { data: object, error: null }) => void
    auth.client.signOut.mockImplementationOnce(() => new Promise((resolve) => {
      finish = resolve
    }))
    navigateToMock.mockClear()
    const { logout, loggingOut } = useAuthClient()
    const first = logout()
    await flush()
    expect(loggingOut.value).toBe(true)
    await logout()
    await logout()
    expect(auth.client.signOut).toHaveBeenCalledTimes(1)

    finish({ data: {}, error: null })
    await first
    expect(loggingOut.value).toBe(false)
    expect(navigateToMock).toHaveBeenCalledTimes(1)
    expect(navigateToMock).toHaveBeenCalledWith('/login')
  })
})

describe('usePulsePolling', () => {
  it('pide un pulso al montar, guarda el contador y avanza el cursor', async () => {
    let n = 0
    const active = { id: 'd1', title: 'Servicio', auditorium: 'Skykids Auditorium', date: '2026-10-14', finishedSlots: 0, totalSlots: 2 }
    // El primer pulso trae un día en proceso; el segundo ya no (y un servidor viejo sin el campo cuenta como vacío).
    mockApi('GET', '/api/realtime/pulse', () => ({ cursor: `2026-10-14T10:00:0${++n}.000Z`, pendingCount: n, newSubmissions: [], ...(n === 1 ? { activeWorkDays: [active] } : {}) }))
    const Probe = defineComponent({
      setup() {
        const { poll } = usePulsePolling()
        return () => h('button', { onClick: poll }, 'pulso')
      },
    })
    const wrapper = await mountSuspended(Probe)
    await flush(10)
    const { pendingCount, cursor, activeWorkDays } = usePulse()
    expect(pendingCount.value).toBe(1)
    expect(cursor.value).toBe('2026-10-14T10:00:01.000Z')
    expect(activeWorkDays.value).toEqual([active])
    await wrapper.get('button').trigger('click')
    await flush(10)
    expect(pendingCount.value).toBe(2)
    expect(activeWorkDays.value).toEqual([])

    // Un pulso fallido no rompe nada.
    mockApi('GET', '/api/realtime/pulse', failWith(500))
    await wrapper.get('button').trigger('click')
    await flush(10)
    expect(pendingCount.value).toBe(2)
    wrapper.unmount()
  })

  it('con el cursor solapado, un envío que vuelve en el pulso siguiente se anuncia una sola vez', async () => {
    useToast().toasts.value = []
    const submission = { id: 's1', senderName: 'Luis', fileCount: 2, createdAt: '2026-10-14T10:00:00.000Z' }
    mockApi('GET', '/api/realtime/pulse', () => ({
      cursor: '2026-10-14T10:00:00.000Z', pendingCount: 1, newSubmissions: [submission],
    }))
    const Probe = defineComponent({
      setup() {
        const { poll } = usePulsePolling()
        return () => h('button', { onClick: poll }, 'pulso')
      },
    })
    const wrapper = await mountSuspended(Probe)
    await flush(10)
    await wrapper.get('button').trigger('click')
    await flush(10)
    const messages = useToast().toasts.value.map(t => t.message)
    expect(messages.filter(m => m.includes('Luis'))).toHaveLength(1)
    // La lista de envíos nuevos solo trae lo que aún no se anunció.
    expect(usePulse().newSubmissions.value).toEqual([])
    wrapper.unmount()
  })

  it('no sondea con la pestaña oculta ni sin conexión, sondea al volver y, desmontado, refreshPulse no hace nada', async () => {
    mockApi('GET', '/api/realtime/pulse', { cursor: '2026-10-14T10:00:00.000Z', pendingCount: 1, newSubmissions: [] })
    const Probe = defineComponent({
      setup() {
        usePulsePolling()
        return () => h('div')
      },
    })
    const wrapper = await mountSuspended(Probe)
    await flush(10)
    const pulses = () => calls.filter(c => c.url === '/api/realtime/pulse').length
    const visibility = (state: 'hidden' | 'visible') => {
      Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    }
    const online = (value: boolean) => {
      Object.defineProperty(navigator, 'onLine', { value, configurable: true })
      window.dispatchEvent(new Event(value ? 'online' : 'offline'))
    }

    visibility('hidden')
    await flush()
    let before = pulses()
    await refreshPulse()
    expect(pulses()).toBe(before)
    visibility('visible')
    await flush(10)
    expect(pulses()).toBeGreaterThan(before)

    online(false)
    await flush()
    before = pulses()
    await refreshPulse()
    expect(pulses()).toBe(before)
    online(true)
    await flush(10)
    expect(pulses()).toBeGreaterThan(before)

    wrapper.unmount()
    before = pulses()
    await refreshPulse()
    expect(pulses()).toBe(before)
  })
})

describe('useAccountWatch', () => {
  const pending: Me = { user: me.user, profile: { ...me.profile, role: null, status: 'pending' } }
  const meCalls = () => calls.filter(c => c.url === '/api/me').length
  const tick = async (ms: number) => {
    vi.advanceTimersByTime(ms)
    await flush(10)
  }
  const visibility = (state: 'hidden' | 'visible') => {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  }
  const online = (value: boolean) => {
    Object.defineProperty(navigator, 'onLine', { value, configurable: true })
    window.dispatchEvent(new Event(value ? 'online' : 'offline'))
  }
  const mountWatch = async () => {
    let watcher!: ReturnType<typeof useAccountWatch>
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        watcher = useAccountWatch()
        return () => h('div')
      },
    }))
    return { wrapper, watcher }
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    useMe().me.value = structuredClone(pending)
    mockApi('GET', '/api/me', pending)
  })
  afterEach(() => {
    visibility('visible')
    online(true)
    vi.useRealTimers()
    useMe().me.value = null
  })

  it('sondea cada 5 s con la pestaña visible, cada 30 s oculta, y nada sin conexión; al volver sondea de inmediato', async () => {
    const { wrapper, watcher } = await mountWatch()
    await tick(4900)
    expect(meCalls()).toBe(0)
    await tick(100)
    expect(meCalls()).toBe(1)
    await tick(5000)
    expect(meCalls()).toBe(2)

    visibility('hidden')
    await flush()
    await tick(25_000)
    expect(meCalls()).toBe(2)
    await tick(5000)
    expect(meCalls()).toBe(3)

    // Al volver a la pestaña no se espera al intervalo.
    visibility('visible')
    await flush(10)
    expect(meCalls()).toBe(4)

    online(false)
    await flush()
    await tick(20_000)
    expect(meCalls()).toBe(4)
    online(true)
    await flush(10)
    expect(meCalls()).toBe(5)
    expect(watcher.approved.value).toBe(false)

    // Desmontada, la página ya no sondea.
    wrapper.unmount()
    await tick(60_000)
    expect(meCalls()).toBe(5)
  })

  it('al activarse la cuenta guarda el perfil, marca approved y se detiene', async () => {
    const { wrapper, watcher } = await mountWatch()
    mockApi('GET', '/api/me', me)
    await tick(5000)
    expect(watcher.approved.value).toBe(true)
    expect(watcher.reactivated.value).toBe(false)
    expect(useMe().profile.value).toMatchObject({ status: 'active', role: 'editor' })
    await tick(60_000)
    expect(meCalls()).toBe(1)
    wrapper.unmount()
  })

  it('si pasa a eliminada deja de sondear; una respuesta que llega tras cerrar la sesión se descarta', async () => {
    const { wrapper, watcher } = await mountWatch()
    mockApi('GET', '/api/me', { user: me.user, profile: { ...me.profile, role: null, status: 'removed' } })
    await tick(5000)
    expect(useMe().profile.value?.status).toBe('removed')
    await tick(30_000)
    expect(meCalls()).toBe(1)
    expect(watcher.approved.value).toBe(false)
    wrapper.unmount()

    useMe().me.value = structuredClone(pending)
    const second = await mountWatch()
    mockApi('GET', '/api/me', me)
    const request = second.watcher.poll()
    useMe().clearMe()
    await request
    expect(useMe().me.value).toBeNull()
    expect(second.watcher.approved.value).toBe(false)
    second.wrapper.unmount()
  })
})

describe('useUploadDialog', () => {
  it('abre en la carpeta indicada o en la raíz y avisa a las vistas', () => {
    const dialog = useUploadDialog()
    dialog.open('d1')
    expect([dialog.isOpen.value, dialog.folderId.value]).toEqual([true, 'd1'])
    dialog.open(null)
    expect(dialog.folderId.value).toBeNull()
    dialog.open()
    expect(dialog.folderId.value).toBeNull()
    const before = dialog.version.value
    dialog.notifyUploaded()
    expect(dialog.version.value).toBe(before + 1)
    dialog.close()
    expect(dialog.isOpen.value).toBe(false)
  })
})

describe('utilidades del cliente', () => {
  it('authErrorMessage traduce los códigos de Neon Auth', () => {
    expect(authErrorMessage({ status: 429 }, 'x')).toContain('Demasiados intentos')
    expect(authErrorMessage({ code: 'INVALID_EMAIL_OR_PASSWORD' }, 'x')).toBe('Correo o contraseña incorrectos.')
    expect(authErrorMessage({ code: 'USER_ALREADY_EXISTS' }, 'x')).toContain('Ya existe una cuenta')
    expect(authErrorMessage({ code: 'PASSWORD_TOO_SHORT' }, 'x')).toContain('8 caracteres')
    expect(authErrorMessage({ code: 'INVALID_TOKEN' }, 'x')).toBe('El enlace caducó o ya se usó.')
    expect(authErrorMessage({ status: 401 }, 'x')).toBe('Correo o contraseña incorrectos.')
    expect(authErrorMessage({ status: 503 }, 'x')).toContain('no responde')
    expect(authErrorMessage(null, 'Genérico')).toBe('Genérico')
  })

  it('fileIcon, formatBytes, menús y tiempo relativo', () => {
    expect(fileIcon('audio')).toBe('lucide:music')
    // Una categoría desconocida (datos viejos) no rompe la vista: ícono genérico.
    expect(fileIcon('otra' as never)).toBe('lucide:file')
    expect(useFileIcon().CATEGORY_LABELS.presentation).toBe('Presentaciones')
    expect(useFormatBytes().formatBytes(0)).toBe('0 B')
    expect(formatBytes(1536)).toBe('1,5 KB')
    expect(formatBytes(250 * 1024 * 1024)).toBe('250 MB')
    expect(fileMenuItems('f1', { includeOpen: false }).map(i => i.key)).toEqual(['download', 'rename', 'move', 'trash'])
    expect(folderMenuItems.map(i => i.key)).toEqual(['open', 'rename', 'move', 'trash'])
    expect(timeAgo(new Date(Date.now() - 2 * 3600_000).toISOString())).toBe('hace 2 horas')
    expect(isNavActive({ to: '/archivos' }, '/archivos/d1')).toBe(true)
    expect(isNavActive({ to: '/' }, '/archivos')).toBe(false)
  })

  it('makeThumbnail genera WEBP de 320 px o devuelve null si no puede', async () => {
    expect(await makeThumbnail(new File(['x'], 'a.heic', { type: 'image/heic' }))).toBeNull()
    // happy-dom no decodifica imágenes: sin createImageBitmap se usa el ícono.
    expect(await makeThumbnail(new File(['x'], 'a.jpg', { type: 'image/jpeg' }))).toBeNull()

    const close = vi.fn()
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 1280, height: 640, close })))
    const toBlob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, cb: BlobCallback) {
      cb(new Blob([`${this.width}x${this.height}`], { type: 'image/webp' }))
    })
    const thumb = await makeThumbnail(new File(['x'], 'a.png', { type: 'image/png' }))
    expect(await thumb!.text()).toBe('320x160')
    expect(close).toHaveBeenCalled()
    toBlob.mockRestore()
  })
})
