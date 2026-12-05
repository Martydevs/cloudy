import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { nextTick } from 'vue'
import type { DashboardSummary, Me } from '#shared/types/api'
import AccesoDenegadoPage from '~/pages/acceso-denegado.vue'
import App from '~/app.vue'
import AppTopbar from '~/components/app/AppTopbar.vue'
import AuthLayout from '~/layouts/auth.vue'
import DashboardLayout from '~/layouts/dashboard.vue'
import ErrorPage from '~/error.vue'
import HomePage from '~/pages/index.vue'
import LoginPage from '~/pages/login.vue'
import PendientePage from '~/pages/pendiente.vue'
import PerfilPage from '~/pages/perfil.vue'
import PublicLayout from '~/layouts/public.vue'
import RecuperarPage from '~/pages/recuperar.vue'
import RegistroPage from '~/pages/registro.vue'
import RestablecerPage from '~/pages/restablecer.vue'
import authMiddleware from '~/middleware/auth.global'
import { AuthRequestError } from '~/composables/useAuthClient'
import type { Queryable, QueryableWithGet } from './helpers/api'
import { buttonsWithText, calls, failWith, flush, mockApi, resetCalls } from './helpers/api'

const { navigateToMock, clearErrorMock, client, loggingOut } = await vi.hoisted(async () => ({
  navigateToMock: vi.fn(),
  clearErrorMock: vi.fn(),
  client: {
    signUp: vi.fn(),
    signIn: vi.fn(),
    signOut: vi.fn(),
    logout: vi.fn(),
    requestPasswordReset: vi.fn(),
    resetPassword: vi.fn(),
    changePassword: vi.fn(),
    updateUser: vi.fn(),
  },
  loggingOut: (await import('vue')).ref(false),
}))
mockNuxtImport('navigateTo', () => navigateToMock)
mockNuxtImport('clearError', () => clearErrorMock)
mockNuxtImport('useAuthClient', () => () => ({ ...client, loggingOut }))

const profile = (changes: Partial<Me['profile']> = {}): Me['profile'] => ({
  userId: 'u1', email: 'ana@iglesia.org', name: 'Ana Pérez', role: 'editor', status: 'active', createdAt: '', ...changes,
})
const setMe = (changes: Partial<Me['profile']> = {}) => {
  useMe().me.value = { user: { id: 'u1', email: 'ana@iglesia.org', name: 'Ana Pérez' }, profile: profile(changes) }
}

const summary = (changes: Partial<DashboardSummary> = {}): DashboardSummary => ({
  recentFiles: [],
  pendingCount: 0,
  totalsByCategory: {
    image: { count: 3, bytes: 3072 }, audio: { count: 0, bytes: 0 }, video: { count: 0, bytes: 0 },
    presentation: { count: 0, bytes: 0 }, document: { count: 0, bytes: 0 },
  },
  storage: { activeBytes: 3072, trashBytes: 1024 },
  ...changes,
})

async function fill(wrapper: QueryableWithGet, label: string, value: string) {
  const labelEl = wrapper.findAll('label').find(l => l.text().trim() === label)!
  await wrapper.get(`#${labelEl.attributes('for')}`).setValue(value)
}

const button = (wrapper: Queryable, text: string) => buttonsWithText(wrapper, text)[0]!

beforeEach(() => {
  clearNuxtData()
  resetCalls()
  navigateToMock.mockReset()
  clearErrorMock.mockReset()
  for (const fn of Object.values(client)) fn.mockReset()
  loggingOut.value = false
  useToast().toasts.value = []
  setMe()
  mockApi('GET', '/api/me', () => useMe().me.value)
  mockApi('GET', '/api/realtime/pulse', { cursor: '2026-10-14T10:00:00.000Z', pendingCount: 0, newSubmissions: [] })
})

describe('Inicio', () => {
  it('saluda y muestra resumen, tipos y estado vacío de recientes', async () => {
    mockApi('GET', '/api/dashboard', summary({ pendingCount: 2 }))
    const wrapper = await mountSuspended(HomePage)
    await flush()
    expect(wrapper.get('h1').text()).toBe('Hola, Ana')
    expect(wrapper.text()).toContain('Solicitudes por atender')
    expect(wrapper.findAll('a[href="/solicitudes"]').map(a => a.text())).toEqual(expect.arrayContaining(['Ver solicitudes']))
    expect(wrapper.text()).toContain('3 KB')
    expect(wrapper.text()).toContain('Imágenes')
    expect(wrapper.text()).toContain('Sube tu primer archivo')
    await button(wrapper, 'Subir archivo').trigger('click')
    expect(useUploadDialog()).toMatchObject({ isOpen: { value: true }, folderId: { value: null } })
    useUploadDialog().close()
  })

  it('lista los archivos recientes', async () => {
    mockApi('GET', '/api/dashboard', summary({
      recentFiles: [{
        id: 'f1', folderId: null, name: 'foto.jpg', extension: 'jpg', mimeType: 'image/jpeg', category: 'image', sizeBytes: 10,
        hasThumbnail: false, hasPreview: false, origin: 'team', uploadedBy: null, guestName: null, createdAt: new Date().toISOString(), updatedAt: '',
      }],
    }))
    const wrapper = await mountSuspended(HomePage)
    await flush()
    expect(wrapper.find('a[aria-label="Abrir foto.jpg"]').exists()).toBe(true)
    expect(wrapper.find('a[href="/archivos"]').text()).toBe('Ver todos')
  })

  it('el contador usa el resumen hasta el primer pulso y desde entonces el pulso, que también baja; sin perfil saluda a secas', async () => {
    usePulse().cursor.value = null
    mockApi('GET', '/api/dashboard', summary({ pendingCount: 2 }))
    usePulse().pendingCount.value = 5
    const wrapper = await mountSuspended(HomePage)
    await flush()
    // Sin pulso todavía (cursor nulo) manda el resumen del servidor.
    expect(wrapper.get('.stat-value').text()).toBe('2')

    // Con el primer pulso manda el pulso.
    usePulse().cursor.value = '2026-10-14T10:00:00.000Z'
    await nextTick()
    expect(wrapper.get('.stat-value').text()).toBe('5')
    // Bajar a 0 (se aprobaron o rechazaron) se ve: el resumen viejo no lo tapa.
    usePulse().pendingCount.value = 0
    await nextTick()
    expect(wrapper.get('.stat-value').text()).toBe('0')

    // "Solicitudes por atender" son solo los envíos por revisar (ya no hay solicitudes de acceso).
    usePulse().cursor.value = null
    clearNuxtData()
    mockApi('GET', '/api/dashboard', summary({ pendingCount: 2 }))
    const fromSummary = await mountSuspended(HomePage)
    await flush()
    expect(fromSummary.get('.stat-value').text()).toBe('2')

    useMe().me.value = null
    clearNuxtData()
    const anonymous = await mountSuspended(HomePage)
    await flush()
    expect(anonymous.get('h1').text()).toBe('Hola')
  })

  it('carga, error con reintento y copiar el enlace de invitados', async () => {
    mockApi('GET', '/api/dashboard', () => new Promise(() => {}))
    const loading = await mountSuspended(HomePage)
    expect(loading.find('[aria-busy="true"]').exists()).toBe(true)

    clearNuxtData()
    mockApi('GET', '/api/dashboard', failWith(500))
    const wrapper = await mountSuspended(HomePage)
    await flush()
    expect(wrapper.get('[role="alert"]').text()).toContain('No pudimos cargar el resumen')

    await button(wrapper, 'Copiar enlace para invitados').trigger('click')
    await flush()
    expect(useToast().toasts.value.at(-1)?.message).toBe('Enlace para invitados copiado')
    expect(await navigator.clipboard.readText()).toMatch(/\/upload$/)
  })
})

describe('Mi perfil', () => {
  it('muestra correo y rol y guarda el nombre en Cloudy y en Neon Auth', async () => {
    mockApi('PATCH', '/api/me', profile({ name: 'Ana María' }))
    client.updateUser.mockResolvedValue(undefined)
    const wrapper = await mountSuspended(PerfilPage)
    expect(wrapper.text()).toContain('ana@iglesia.org')
    expect(wrapper.text()).toContain('Editor')
    // Un solo h1 en la página: los formularios del perfil titulan con h2.
    expect(wrapper.findAll('h1').map(h => h.text())).toEqual(['Mi perfil'])
    expect(wrapper.findAll('legend h2').map(h => h.text())).toEqual(['Nombre visible', 'Cambiar contraseña'])
    // La tarjeta «Cuenta» lleva el avatar grande con la inicial: arriba y centrado en teléfono, a la derecha desde `sm`.
    const account = wrapper.get('section[aria-labelledby="cuenta-title"]')
    const avatar = account.get('span[aria-hidden="true"].rounded-full')
    expect(avatar.text()).toBe(useMe().me.value!.profile.name.trim().slice(0, 1).toUpperCase())
    expect(avatar.classes()).toEqual(expect.arrayContaining(['size-20', 'self-center', 'sm:order-last']))
    expect(account.get('.card-body').classes()).toEqual(expect.arrayContaining(['flex-col', 'sm:flex-row', 'sm:items-center']))
    // El correo puede partirse: la tarjeta no fuerza desplazamiento horizontal a 360 px.
    expect(account.get('dd').classes()).toContain('break-all')

    await fill(wrapper, 'Nombre', 'Ana María')
    await wrapper.findAll('form')[0]!.trigger('submit')
    await flush()
    expect(calls.find(c => c.method === 'PATCH')?.body).toEqual({ name: 'Ana María' })
    expect(client.updateUser).toHaveBeenCalledWith({ name: 'Ana María' })
    expect(useMe().me.value?.profile.name).toBe('Ana María')
    expect(useToast().toasts.value.at(-1)?.message).toBe('Nombre actualizado')
    // El avatar sigue al nombre guardado.
    expect(wrapper.get('section[aria-labelledby="cuenta-title"] span[aria-hidden="true"].rounded-full').text()).toBe('A')
  })

  it('si Neon Auth no guarda su copia del nombre, Cloudy lo conserva igual y avisa', async () => {
    mockApi('PATCH', '/api/me', profile({ name: 'Ana María' }))
    client.updateUser.mockRejectedValue(new Error('red'))
    const wrapper = await mountSuspended(PerfilPage)
    await fill(wrapper, 'Nombre', 'Ana María')
    await wrapper.findAll('form')[0]!.trigger('submit')
    await flush()
    expect(useMe().me.value?.profile.name).toBe('Ana María')
    expect(useToast().toasts.value.at(-1)?.message).toBe('Nombre actualizado')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('si falla guardar el nombre lo dice en el formulario', async () => {
    mockApi('PATCH', '/api/me', failWith(500))
    const wrapper = await mountSuspended(PerfilPage)
    await wrapper.findAll('form')[0]!.trigger('submit')
    await flush()
    expect(wrapper.text()).toContain('No pudimos guardar el nombre')
  })

  it('si el servidor rechaza el nombre, muestra su motivo en el formulario', async () => {
    mockApi('PATCH', '/api/me', failWith(422, { errors: { name: 'Ese nombre ya lo usa otra cuenta' } }))
    const wrapper = await mountSuspended(PerfilPage)
    await fill(wrapper, 'Nombre', 'Ana María')
    await wrapper.findAll('form')[0]!.trigger('submit')
    await flush()
    expect(wrapper.get('[role="alert"]').text()).toContain('Ese nombre ya lo usa otra cuenta')
  })

  it('cambia la contraseña y explica si la actual es incorrecta', async () => {
    setMe({ role: 'admin' })
    const wrapper = await mountSuspended(PerfilPage)
    expect(wrapper.text()).toContain('Administrador')
    const form = () => wrapper.findAll('form')[1]!

    client.changePassword.mockRejectedValueOnce(new AuthRequestError('bad', 400, 'INVALID_PASSWORD'))
    await fill(wrapper, 'Contraseña actual', 'vieja')
    await fill(wrapper, 'Nueva contraseña', '12345678')
    await fill(wrapper, 'Confirmar contraseña', '12345678')
    await form().trigger('submit')
    await flush()
    expect(wrapper.text()).toContain('La contraseña actual no es correcta.')

    client.changePassword.mockResolvedValueOnce(undefined)
    await form().trigger('submit')
    await flush()
    expect(client.changePassword).toHaveBeenLastCalledWith({ currentPassword: 'vieja', newPassword: '12345678' })
    expect(useToast().toasts.value.at(-1)?.message).toBe('Contraseña actualizada')
  })
})

describe('inicio de sesión y registro', () => {
  it('login lleva al redirect seguro, a / o a /pendiente', async () => {
    client.signIn.mockResolvedValue({ profile: profile() })
    const wrapper = await mountSuspended(LoginPage, { route: '/login?redirect=/archivos%3Fq%3Ddom' })
    await fill(wrapper, 'Correo electrónico', 'ana@iglesia.org')
    await fill(wrapper, 'Contraseña', 'secreta')
    await wrapper.get('form').trigger('submit')
    await flush()
    expect(client.signIn).toHaveBeenCalledWith({ email: 'ana@iglesia.org', password: 'secreta' })
    expect(navigateToMock).toHaveBeenLastCalledWith('/archivos?q=dom')

    const evil = await mountSuspended(LoginPage, { route: '/login?redirect=//evil.com' })
    await fill(evil, 'Correo electrónico', 'ana@iglesia.org')
    await fill(evil, 'Contraseña', 'secreta')
    await evil.get('form').trigger('submit')
    await flush()
    expect(navigateToMock).toHaveBeenLastCalledWith('/')

    client.signIn.mockResolvedValue({ profile: profile({ status: 'pending', role: null }) })
    await evil.get('form').trigger('submit')
    await flush()
    expect(navigateToMock).toHaveBeenLastCalledWith('/pendiente')
  })

  it('login ofrece a los invitados "Enviar archivos" hacia /upload (feature 003, FR-001)', async () => {
    const wrapper = await mountSuspended(LoginPage)
    expect(wrapper.text()).toContain('¿Eres invitado?')
    const link = wrapper.get('a[href="/upload"]')
    expect(link.text()).toBe('Enviar archivos')
    expect(link.classes()).toEqual(expect.arrayContaining(['btn', 'btn-outline', 'btn-block']))
    // El divisor lleva la pregunta (cambio rediseno-pantallas-acceso).
    expect(wrapper.get('.divider').text()).toBe('¿Eres invitado?')
  })

  it('login: subtítulo, íconos y «¿Olvidaste tu contraseña?» justo después de la contraseña (rediseno-pantallas-acceso)', async () => {
    const wrapper = await mountSuspended(LoginPage)
    expect(wrapper.get('legend h1').text()).toBe('Iniciar sesión')
    expect(wrapper.text()).toContain('Inicia sesión para entrar al drive del equipo.')
    expect(wrapper.findAll('[data-field-icon]')).toHaveLength(2)

    const forgot = wrapper.get('a[href="/recuperar"]')
    expect(forgot.text()).toBe('¿Olvidaste tu contraseña?')
    const password = wrapper.get('input[name="password"]').element
    const submit = wrapper.get('button[type="submit"]').element
    expect(password.compareDocumentPosition(forgot.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(forgot.element.compareDocumentPosition(submit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(wrapper.get('a[href="/registro"]').text()).toBe('Regístrate')
  })

  it('login y registro no ofrecen funciones que no existen (recordarme, redes, términos)', async () => {
    for (const page of [LoginPage, RegistroPage]) {
      const wrapper = await mountSuspended(page)
      expect(wrapper.find('input[type="checkbox"]').exists()).toBe(false)
      expect(wrapper.text()).not.toMatch(/Recordarme|Google|GitHub|Términos/i)
    }
  })

  it('registro: aviso de revisión, íconos en los cuatro campos y la pista de 8 caracteres', async () => {
    const wrapper = await mountSuspended(RegistroPage)
    expect(wrapper.get('legend h1').text()).toBe('Crear cuenta')
    expect(wrapper.text()).toContain('Un administrador revisará tu cuenta antes de darte acceso.')
    expect(wrapper.findAll('[data-field-icon]')).toHaveLength(4)
    expect(wrapper.text()).toContain('Mínimo 8 caracteres.')
    expect(wrapper.get('a[href="/login"]').text()).toBe('Inicia sesión')
  })

  it('login muestra el error traducido', async () => {
    client.signIn.mockRejectedValue(new AuthRequestError('x', 429))
    const wrapper = await mountSuspended(LoginPage)
    await fill(wrapper, 'Correo electrónico', 'ana@iglesia.org')
    await fill(wrapper, 'Contraseña', 'secreta')
    await wrapper.get('form').trigger('submit')
    await flush()
    expect(wrapper.get('[role="alert"]').text()).toContain('Demasiados intentos')
  })

  it('registro: activo va a /, pendiente a /pendiente, error en el formulario', async () => {
    const wrapper = await mountSuspended(RegistroPage)
    await fill(wrapper, 'Nombre', 'Ana')
    await fill(wrapper, 'Correo electrónico', 'ana@iglesia.org')
    await fill(wrapper, 'Contraseña', '12345678')
    await fill(wrapper, 'Confirmar contraseña', '12345678')

    client.signUp.mockResolvedValueOnce({ profile: profile() })
    await wrapper.get('form').trigger('submit')
    await flush()
    expect(client.signUp).toHaveBeenCalledWith({ name: 'Ana', email: 'ana@iglesia.org', password: '12345678' })
    expect(navigateToMock).toHaveBeenLastCalledWith('/')

    client.signUp.mockResolvedValueOnce({ profile: profile({ status: 'pending', role: null }) })
    await wrapper.get('form').trigger('submit')
    await flush()
    expect(navigateToMock).toHaveBeenLastCalledWith('/pendiente')

    client.signUp.mockRejectedValueOnce(new AuthRequestError('exists', 422, 'USER_ALREADY_EXISTS'))
    await wrapper.get('form').trigger('submit')
    await flush()
    expect(wrapper.get('[role="alert"]').text()).toContain('Ya existe una cuenta con ese correo')
  })

  it('recuperar muestra siempre el mensaje neutro salvo el límite de intentos', async () => {
    const wrapper = await mountSuspended(RecuperarPage)
    await fill(wrapper, 'Correo electrónico', 'ana@iglesia.org')
    client.requestPasswordReset.mockRejectedValueOnce(new AuthRequestError('x', 429))
    await wrapper.get('form').trigger('submit')
    await flush()
    expect(wrapper.get('[role="alert"]').text()).toContain('Demasiados intentos')

    client.requestPasswordReset.mockRejectedValueOnce(new AuthRequestError('no existe', 404))
    await wrapper.get('form').trigger('submit')
    await flush()
    expect(wrapper.text()).toContain('Si el correo existe, te enviamos un enlace')
    expect(client.requestPasswordReset.mock.calls[0]![0]).toMatchObject({ email: 'ana@iglesia.org', redirectTo: expect.stringMatching(/\/restablecer$/) })
  })

  it('recuperar con éxito', async () => {
    client.requestPasswordReset.mockResolvedValue(undefined)
    const wrapper = await mountSuspended(RecuperarPage)
    await fill(wrapper, 'Correo electrónico', 'ana@iglesia.org')
    await wrapper.get('form').trigger('submit')
    await flush()
    expect(wrapper.get('h1').text()).toBe('Revisa tu correo')
  })

  it('restablecer: éxito, enlace caducado y otros errores', async () => {
    const wrapper = await mountSuspended(RestablecerPage, { route: '/restablecer?token=abc' })
    await fill(wrapper, 'Nueva contraseña', '12345678')
    await fill(wrapper, 'Confirmar contraseña', '12345678')

    client.resetPassword.mockRejectedValueOnce(new AuthRequestError('x', 500))
    await wrapper.get('form').trigger('submit')
    await flush()
    expect(wrapper.get('[role="alert"]').text()).toContain('no responde')

    client.resetPassword.mockResolvedValueOnce(undefined)
    await wrapper.get('form').trigger('submit')
    await flush()
    expect(client.resetPassword).toHaveBeenLastCalledWith({ newPassword: '12345678', token: 'abc' })
    expect(navigateToMock).toHaveBeenLastCalledWith('/login')
    expect(useToast().toasts.value.at(-1)?.message).toContain('Contraseña actualizada')

    client.resetPassword.mockRejectedValueOnce(new AuthRequestError('x', 400, 'INVALID_TOKEN'))
    await wrapper.get('form').trigger('submit')
    await flush()
    expect(wrapper.get('h1').text()).toBe('El enlace caducó o ya se usó')

    const noToken = await mountSuspended(RestablecerPage, { route: '/restablecer' })
    expect(noToken.get('a[href="/recuperar"]').text()).toBe('Pedir un enlace nuevo')
  })
})

describe('cuenta pendiente, acceso denegado y errores', () => {
  it.each([
    ['pending', 'Tu cuenta está pendiente de aprobación'],
    ['disabled', 'Tu cuenta fue desactivada'],
    ['removed', 'Tu cuenta fue eliminada'],
  ] as const)('pendiente (%s)', async (status, title) => {
    setMe({ status, role: null })
    const wrapper = await mountSuspended(PendientePage)
    expect(wrapper.get('h1').text()).toBe(title)
    await button(wrapper, 'Cerrar sesión').trigger('click')
    expect(client.logout).toHaveBeenCalled()
    wrapper.unmount()
  })

  it('pendiente: mientras se cierra la sesión el botón muestra el progreso y no admite más clics', async () => {
    setMe({ status: 'pending', role: null })
    loggingOut.value = true
    const wrapper = await mountSuspended(PendientePage)
    const logout = wrapper.get('button')
    expect(logout.text()).toBe('Cerrando sesión…')
    // Sin `disabled` (se vería gris e ilegible): los clics repetidos los ignora `logout()` (composables.spec).
    expect(logout.attributes('disabled')).toBeUndefined()
    expect(logout.attributes('aria-disabled')).toBe('true')
    expect(logout.attributes('aria-busy')).toBe('true')
    expect(logout.find('.loading').exists()).toBe(true)

    loggingOut.value = false
    await nextTick()
    expect(logout.text()).toBe('Cerrar sesión')
    expect(logout.attributes('aria-disabled')).toBeUndefined()
    expect(logout.attributes('aria-busy')).toBe('false')
    wrapper.unmount()
  })

  describe('pendiente: la cuenta se aprueba con la página abierta', () => {
    const meCalls = () => calls.filter(c => c.url === '/api/me').length
    const tick = async (ms = 5000) => {
      vi.advanceTimersByTime(ms)
      await flush(10)
    }
    const approve = (changes: Partial<Me['profile']> = {}) =>
      mockApi('GET', '/api/me', { user: { id: 'u1', email: 'ana@iglesia.org', name: 'Ana Pérez' }, profile: profile(changes) })

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    it('pasa a «¡Tu cuenta fue aprobada!» sin recargar, con el foco en «Entrar a Cloudy», y deja de sondear', async () => {
      setMe({ status: 'pending', role: null })
      const wrapper = await mountSuspended(PendientePage, { attachTo: document.body })
      expect(wrapper.get('[data-account-state]').attributes('aria-live')).toBe('polite')
      expect(wrapper.text()).toContain('Esta página se actualiza sola')
      expect(buttonsWithText(wrapper, 'Entrar a Cloudy')).toHaveLength(0)
      // El estado inicial viene recién leído: el primer sondeo espera un intervalo.
      expect(meCalls()).toBe(0)

      // Sigue pendiente: nada cambia.
      await tick()
      expect(meCalls()).toBe(1)
      expect(wrapper.get('h1').text()).toBe('Tu cuenta está pendiente de aprobación')

      approve({ role: 'admin' })
      await tick()
      expect(wrapper.get('h1').text()).toBe('¡Tu cuenta fue aprobada!')
      expect(wrapper.get('[data-account-state]').text()).toContain('Ya puedes entrar a Cloudy como administrador.')
      expect(wrapper.text()).toContain('ana@iglesia.org')
      const enter = button(wrapper, 'Entrar a Cloudy')
      expect(document.activeElement).toBe(enter.element)
      expect(useToast().toasts.value.map(t => t.message)).toEqual(['Tu cuenta fue aprobada. Ya puedes entrar a Cloudy.'])
      // No se redirige sola.
      expect(navigateToMock).not.toHaveBeenCalled()
      expect(buttonsWithText(wrapper, 'Cerrar sesión')).toHaveLength(1)

      const polled = meCalls()
      await tick(60_000)
      expect(meCalls()).toBe(polled)

      await enter.trigger('click')
      expect(navigateToMock).toHaveBeenCalledWith('/')
      wrapper.unmount()
    })

    it('una cuenta desactivada que se reactiva ve «Tu cuenta vuelve a estar activa»', async () => {
      setMe({ status: 'disabled', role: 'editor' })
      const wrapper = await mountSuspended(PendientePage)
      approve()
      await tick()
      expect(wrapper.get('h1').text()).toBe('Tu cuenta vuelve a estar activa')
      expect(wrapper.text()).toContain('como editor')
      expect(useToast().toasts.value.at(-1)?.message).toBe('Tu cuenta vuelve a estar activa. Ya puedes entrar a Cloudy.')
      wrapper.unmount()
    })

    it('una cuenta eliminada no sondea', async () => {
      setMe({ status: 'removed', role: null })
      const wrapper = await mountSuspended(PendientePage)
      await tick(60_000)
      expect(meCalls()).toBe(0)
      expect(wrapper.get('h1').text()).toBe('Tu cuenta fue eliminada')
      wrapper.unmount()
    })

    it('un sondeo fallido conserva el correo y el estado, y el siguiente reintenta', async () => {
      setMe({ status: 'pending', role: null })
      const wrapper = await mountSuspended(PendientePage)
      mockApi('GET', '/api/me', failWith(500))
      await tick()
      expect(meCalls()).toBe(1)
      expect(wrapper.get('h1').text()).toBe('Tu cuenta está pendiente de aprobación')
      expect(wrapper.text()).toContain('ana@iglesia.org')
      expect(navigateToMock).not.toHaveBeenCalled()

      approve()
      await tick()
      expect(wrapper.get('h1').text()).toBe('¡Tu cuenta fue aprobada!')
      wrapper.unmount()
    })

    it('si se está cerrando la sesión, la aprobación no le quita el foco', async () => {
      setMe({ status: 'pending', role: null })
      loggingOut.value = true
      const wrapper = await mountSuspended(PendientePage, { attachTo: document.body })
      approve()
      await tick()
      expect(wrapper.get('h1').text()).toBe('¡Tu cuenta fue aprobada!')
      expect(document.activeElement).not.toBe(button(wrapper, 'Entrar a Cloudy').element)
      wrapper.unmount()
    })
  })

  it('acceso denegado usa el dashboard con sesión activa y la tarjeta sin ella', async () => {
    const active = await mountSuspended(AccesoDenegadoPage)
    expect(active.text()).toContain('No tienes permiso para ver esta página')
    expect(active.find('nav[aria-label="Secciones"]').exists()).toBe(true)

    useMe().me.value = null
    const anonymous = await mountSuspended(AccesoDenegadoPage)
    expect(anonymous.find('nav[aria-label="Secciones"]').exists()).toBe(false)
    expect(anonymous.findAll('a[href="/"]').some(a => a.text().includes('Volver al inicio'))).toBe(true)
  })

  it('error.vue distingue 404 del resto y vuelve al inicio', async () => {
    const notFound = await mountSuspended(ErrorPage, { props: { error: { statusCode: 404 } as never } })
    expect(notFound.get('h1').text()).toBe('Página no encontrada')
    await notFound.get('button').trigger('click')
    expect(clearErrorMock).toHaveBeenCalledWith({ redirect: '/' })
    const other = await mountSuspended(ErrorPage, { props: { error: { statusCode: 500 } as never } })
    expect(other.get('h1').text()).toBe('Algo salió mal')
  })

  // Regresión: Nuxt pinta error.vue en lugar de app.vue, y el 404 salía oscuro con el tema claro elegido.
  it('error.vue aplica el tema elegido a <html>', async () => {
    useTheme().set('cloudy-light')
    await mountSuspended(ErrorPage, { props: { error: { statusCode: 404 } as never } })
    await vi.waitFor(() => expect(document.documentElement.getAttribute('data-theme')).toBe('cloudy-light'))
    useTheme().set('cloudy')
    await vi.waitFor(() => expect(document.documentElement.getAttribute('data-theme')).toBe('cloudy'))
  })
})

describe('shell', () => {
  it('app.vue monta los avisos y el diálogo de confirmación compartido', async () => {
    const wrapper = await mountSuspended(App)
    expect(wrapper.find('[role="status"][aria-live="polite"]').exists()).toBe(true)
    const pending = useConfirm().confirm({ title: '¿Seguro?' })
    await nextTick()
    expect(wrapper.find('dialog[open] h2').text()).toBe('¿Seguro?')
    useConfirm().cancel()
    expect(await pending).toBe(false)
    // Si queda montada, sus metas (`useSeoMeta`) siguen en `document.head` para las pruebas siguientes.
    wrapper.unmount()
  })

  it('app.vue publica las metas Open Graph con la imagen absoluta, y la omite sin URL pública', async () => {
    const config = useRuntimeConfig()
    const meta = (selector: string) => document.head.querySelector(selector)?.getAttribute('content') ?? null
    expect(config.public.siteUrl).toMatch(/^https?:\/\//)

    const wrapper = await mountSuspended(App)
    await flush()
    expect(meta('meta[property="og:title"]')).toBe('Cloudy')
    expect(meta('meta[property="og:type"]')).toBe('website')
    expect(meta('meta[property="og:description"]')).toContain('disco multimedia')
    expect(meta('meta[name="description"]')).toContain('disco multimedia')
    expect(meta('meta[name="twitter:card"]')).toBe('summary_large_image')
    expect(meta('meta[property="og:image"]')).toBe(`${config.public.siteUrl}/og-cloudy.png`)
    wrapper.unmount()
    await flush()

    // Los rastreadores exigen una URL absoluta: sin `siteUrl` no se publica una imagen relativa.
    const siteUrl = config.public.siteUrl
    config.public.siteUrl = ''
    try {
      expect(config.public.siteUrl).toBe('')
      const bare = await mountSuspended(App)
      await flush()
      expect(meta('meta[property="og:image"]')).toBeNull()
      expect(meta('meta[property="og:title"]')).toBe('Cloudy')
      bare.unmount()
    }
    finally {
      config.public.siteUrl = siteUrl
    }
  })

  it('app.vue cambia el theme-color con el tema', async () => {
    const wrapper = await mountSuspended(App)
    await flush()
    const themeColor = () => document.head.querySelector('meta[name="theme-color"]')?.getAttribute('content')
    expect(themeColor()).toBe('#0a0a0a')
    useTheme().set('cloudy-light')
    await flush()
    expect(themeColor()).toBe('#fcfbf9')
    useTheme().set('cloudy')
    await flush()
    expect(themeColor()).toBe('#0a0a0a')
    wrapper.unmount()
  })

  it('layouts de autenticación y público', async () => {
    const auth = await mountSuspended(AuthLayout, { slots: { default: () => 'contenido' } })
    expect(auth.text()).toContain('contenido')
    expect(auth.find('button[aria-label="Cambiar a tema claro"]').exists()).toBe(true)
    const pub = await mountSuspended(PublicLayout, { slots: { default: () => 'público' } })
    expect(pub.get('main#contenido').text()).toBe('público')
  })

  it('dashboard: barra lateral, salto al contenido y contraer', async () => {
    const wrapper = await mountSuspended(DashboardLayout, { slots: { default: () => 'página' } })
    expect(wrapper.get('main#contenido').text()).toBe('página')
    expect(wrapper.get('a[href="#contenido"]').text()).toBe('Saltar al contenido')

    // El menú móvil es una hoja inferior (un `<dialog>`): se abre con «Abrir menú» y pide cerrarse con su botón o con Esc.
    const sheet = wrapper.get('dialog#app-mobile-menu')
    const trigger = wrapper.get('button[aria-label="Abrir menú"]')
    expect(trigger.attributes('aria-expanded')).toBe('false')
    await trigger.trigger('click')
    await nextTick()
    expect((sheet.element as HTMLDialogElement).open).toBe(true)
    expect(trigger.attributes('aria-expanded')).toBe('true')
    await sheet.get('button[aria-label="Cerrar menú"]').trigger('click')
    await nextTick()
    expect(trigger.attributes('aria-expanded')).toBe('false')
    await trigger.trigger('click')
    await sheet.trigger('keydown', { key: 'Escape' })
    await nextTick()
    expect(trigger.attributes('aria-expanded')).toBe('false')

    wrapper.unmount()
  })

  it('topbar: búsqueda, atajo "/" y menú; la cuenta y el tema ya no viven aquí', async () => {
    const wrapper = await mountSuspended(AppTopbar, { attachTo: document.body, route: '/archivos?q=coro' })
    const search = wrapper.get('input[aria-label="Buscar"]')
    expect((search.element as HTMLInputElement).value).toBe('coro')

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }))
    expect(document.activeElement).toBe(search.element)
    // Mientras se escribe en un campo, "/" no roba el foco.
    search.element.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }))
    expect(wrapper.get('kbd').text()).toBe('/')

    // En los resultados del drive (`?q=`) el panel abre en «Global»: Enter sin elegir lleva a los resultados.
    await search.setValue('  domingo ')
    await wrapper.get('form[role="search"]').trigger('submit')
    expect(navigateToMock).toHaveBeenLastCalledWith({ path: '/archivos', query: { q: 'domingo' } })
    // Sin texto, Enter no navega (el panel muestra la indicación).
    navigateToMock.mockClear()
    await search.setValue('')
    await wrapper.get('form[role="search"]').trigger('submit')
    expect(navigateToMock).not.toHaveBeenCalled()

    const menu = wrapper.get('button[aria-label="Abrir menú"]')
    await menu.trigger('click')
    expect(wrapper.emitted('toggleMenu')).toHaveLength(1)
    // Anuncia la hoja que controla y si está abierta.
    expect(menu.attributes()).toMatchObject({ 'aria-controls': 'app-mobile-menu', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' })
    await wrapper.setProps({ menuOpen: true })
    expect(menu.attributes('aria-expanded')).toBe('true')

    // El menú de usuario y el tema se movieron al pie de la barra lateral.
    expect(wrapper.find('button[aria-label="Menú de usuario"]').exists()).toBe(false)
    expect(wrapper.find('button[aria-label^="Cambiar a tema"]').exists()).toBe(false)
    wrapper.unmount()
  })

  describe('barra flotante bajo lg', () => {
    const { happyDOM } = window as unknown as { happyDOM: { setViewport: (viewport: { width: number, height: number }) => void } }
    const barHeight = () => document.documentElement.style.getPropertyValue('--mobile-bar-h')
    const navHeight = () => document.documentElement.style.getPropertyValue('--mobile-nav-h')

    beforeEach(() => {
      // happy-dom no hace layout: la barra mide 62 px (campo de 44 + relleno + borde).
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(62)
    })
    afterEach(() => {
      vi.restoreAllMocks()
      Reflect.deleteProperty(window, 'visualViewport')
      happyDOM.setViewport({ width: 1024, height: 768 })
    })

    it('es un solo header con un «Abrir menú» y una búsqueda; flota abajo bajo lg y es la barra superior desde lg', async () => {
      const wrapper = await mountSuspended(AppTopbar, { route: '/' })
      expect(wrapper.findAll('header')).toHaveLength(1)
      expect(wrapper.findAll('button[aria-label="Abrir menú"]')).toHaveLength(1)
      expect(wrapper.findAll('input[aria-label="Buscar"]')).toHaveLength(1)
      const classes = wrapper.get('header').classes()
      expect(classes).toEqual(expect.arrayContaining(['fixed', 'inset-x-3', 'rounded-box', 'border', 'shadow-lg']))
      expect(classes).toEqual(expect.arrayContaining(['lg:sticky', 'lg:top-0', 'lg:h-16', 'lg:rounded-none', 'lg:shadow-none']))
      // Objetivos táctiles: el botón por defecto del tema (45 px) y el campo con `min-h-11`.
      expect(wrapper.get('button[aria-label="Abrir menú"]').classes().join(' ')).not.toMatch(/\bbtn-(sm|xs)\b/)
      expect(wrapper.get('label.input').classes()).toContain('min-h-11')
      wrapper.unmount()
    })

    it('publica su alto en --mobile-bar-h (y --mobile-nav-h con la barra anclada encima) solo bajo lg y los retira en escritorio y al desmontarse', async () => {
      happyDOM.setViewport({ width: 360, height: 800 })
      const wrapper = await mountSuspended(AppTopbar, { attachTo: document.body, route: '/' })
      await flush()
      expect(barHeight()).toBe('62px')
      // Lo que se apila encima cuenta también la barra de página anclada sobre la flotante (`--mobile-dock-h`, Soundboard).
      expect(navHeight()).toBe('calc(62px + var(--mobile-dock-h, 0px))')

      happyDOM.setViewport({ width: 1280, height: 800 })
      await flush()
      expect(barHeight()).toBe('')
      expect(navHeight()).toBe('')

      happyDOM.setViewport({ width: 360, height: 800 })
      await flush()
      expect(barHeight()).toBe('62px')
      wrapper.unmount()
      expect(barHeight()).toBe('')
      expect(navHeight()).toBe('')
    })

    it('con el teclado virtual abierto y la búsqueda enfocada, la barra sube lo que el teclado quita; sin foco vuelve a su sitio', async () => {
      happyDOM.setViewport({ width: 360, height: 800 })
      const viewport = Object.assign(new EventTarget(), { height: 800, offsetTop: 0 })
      Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true })
      const wrapper = await mountSuspended(AppTopbar, { attachTo: document.body, route: '/' })
      await flush()
      const header = wrapper.get('header').element as HTMLElement
      const inset = () => header.style.getPropertyValue('--keyboard-inset')
      const search = wrapper.get('input[aria-label="Buscar"]')

      // El viewport visual se encoge sin foco en la búsqueda (zoom con los dedos): la barra no se mueve.
      viewport.height = 500
      viewport.dispatchEvent(new Event('resize'))
      await nextTick()
      expect(inset()).toBe('')

      ;(search.element as HTMLInputElement).focus()
      await nextTick()
      expect(inset()).toBe('300px')
      // El alto publicado no incluye el teclado: bandejas y barras de selección no saltan al escribir.
      expect(barHeight()).toBe('62px')

      viewport.height = 800
      viewport.dispatchEvent(new Event('resize'))
      await nextTick()
      expect(inset()).toBe('')

      viewport.height = 500
      viewport.dispatchEvent(new Event('resize'))
      await nextTick()
      expect(inset()).toBe('300px')
      ;(search.element as HTMLInputElement).blur()
      await nextTick()
      expect(inset()).toBe('')
      wrapper.unmount()
    })
  })
})

describe('middleware de rutas', () => {
  const route = (path: string, meta: Record<string, unknown>, matched = 1) =>
    ({ path, fullPath: path, meta, matched: Array.from({ length: matched }) }) as never

  it('carga el perfil una vez y aplica la matriz de acceso', async () => {
    useMe().me.value = null
    useMe().loaded.value = false
    mockApi('GET', '/api/me', failWith(401))
    await authMiddleware(route('/archivos', { access: 'private' }), route('/', {}))
    expect(navigateToMock).toHaveBeenLastCalledWith('/login?redirect=%2Farchivos')
    expect(useMe().loaded.value).toBe(true)

    navigateToMock.mockReset()
    await authMiddleware(route('/login', { access: 'guest-only' }), route('/', {}))
    expect(navigateToMock).not.toHaveBeenCalled()
  })

  it('las rutas inexistentes pasan para que se muestre el 404', async () => {
    await authMiddleware(route('/no-existe', {}, 0), route('/', {}))
    expect(navigateToMock).not.toHaveBeenCalled()
  })
})
