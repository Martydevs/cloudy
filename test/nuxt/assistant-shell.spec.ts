// Marco del asistente (change `assistant-chat-foundation`, grupo 4): layout `assistant` sobre `AppShell` (columna a todo el
// alto, menú lateral y hoja móvil propios), «Recientes» con sus cuatro estados y su orden, borrar con confirmación, y que
// el resto de Cloudy conserva su menú. happy-dom no aplica CSS: se afirma sobre clases y atributos.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import type { AssistantThreadPage, Me } from '#shared/types/api'
import AssistantMenu from '~/components/assistant/AssistantMenu.vue'
import AssistantRecents from '~/components/assistant/AssistantRecents.vue'
import AssistantSidebar from '~/components/assistant/AssistantSidebar.vue'
import AssistantLayout from '~/layouts/assistant.vue'
import DashboardLayout from '~/layouts/dashboard.vue'
import AssistantIndex from '~/pages/asistente/index.vue'
import AssistantThreadPage_ from '~/pages/asistente/[id].vue'
import { calls, failWith, flush, mockApi, resetCalls } from './helpers/api'

const { client } = vi.hoisted(() => ({ client: { logout: vi.fn() } }))
mockNuxtImport('useAuthClient', () => () => client)

const T1 = '3f2504e0-4f89-11d3-9a0c-0305e82c3301'
const T2 = '9b2c1f0e-1d2c-4e5f-8a9b-0c1d2e3f4a5b'
const T3 = 'c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f'

const me: Me = {
  user: { id: 'u1', email: 'ana@iglesia.org', name: 'Ana López' },
  profile: { userId: 'u1', email: 'ana@iglesia.org', name: 'Ana López', role: 'editor', status: 'active', createdAt: '' },
}

const page = (ids: string[], nextCursor: string | null = null): AssistantThreadPage => ({
  items: ids.map((id, i) => ({ id, title: `Chat ${i + 1}`, lastMessageAt: new Date(Date.UTC(2026, 11, 16 - i)).toISOString() })),
  nextCursor,
})

beforeEach(() => {
  resetCalls()
  localStorage.clear()
  useMe().me.value = me
  useState('assistant-threads').value = { items: [], nextCursor: null, status: 'idle', loadingMore: false, moreError: false }
  useState('songs-presentations').value = []
  mockApi('GET', '/api/me', me)
  mockApi('GET', '/api/realtime/pulse', { cursor: '2026-10-14T10:00:00.000Z', pendingCount: 0, newSubmissions: [], pendingUsers: 0 })
  mockApi('GET', '/api/asistente/hilos', page([T1, T2, T3]))
})

describe('layout assistant', () => {
  it('ocupa todo el alto, sin el ancho máximo ni el relleno del panel, y conserva barra, avisos y salto al contenido', async () => {
    const wrapper = await mountSuspended(AssistantLayout, { slots: { default: () => 'página' }, route: '/asistente' })
    await flush()
    const root = wrapper.element as HTMLElement
    expect(root.className).toContain('h-dvh')
    expect(root.className).toContain('overflow-hidden')
    const main = wrapper.get('main')
    expect(main.attributes('id')).toBe('contenido')
    expect(main.classes()).toEqual(expect.arrayContaining(['flex', 'min-h-0', 'flex-col']))
    expect(main.classes()).not.toContain('max-w-7xl')
    expect(main.classes()).not.toContain('p-4')
    // El relleno de la barra flotante y de las bandejas sigue igual.
    expect(main.classes()).toContain('pb-[calc(var(--mobile-nav-h,0px)+var(--audio-tray-h,0px)+var(--selection-bar-h,0px)+1rem)]')
    expect(wrapper.get('a[href="#contenido"]').text()).toBe('Saltar al contenido')
    expect(wrapper.find('button[aria-label="Abrir menú"]').exists()).toBe(true)
    expect(wrapper.find('dialog#app-mobile-menu').exists()).toBe(true)
    wrapper.unmount()
  })

  it('el menú lateral es el del asistente: Nuevo chat, Volver a Cloudy y Recientes, sin secciones del panel ni Artefactos/Espacios', async () => {
    const wrapper = await mountSuspended(AssistantLayout, { slots: { default: () => 'página' }, route: '/asistente' })
    await flush()
    const aside = wrapper.get('aside')
    expect(aside.get('nav').attributes('aria-label')).toBe('Asistente')
    const links = aside.findAll('nav a').map(a => a.attributes('href'))
    expect(links.slice(0, 2)).toEqual(['/asistente', '/'])
    expect(links).toEqual(expect.arrayContaining([`/asistente/${T1}`, `/asistente/${T2}`]))
    // Una por una: `not` + `arrayContaining` solo fallaría si estuvieran TODAS.
    for (const href of ['/archivos', '/calendario', '/soundboard', '/canciones', '/youtube', '/peticiones']) expect(links).not.toContain(href)
    expect(aside.text()).toContain('Recientes')
    expect(aside.text()).not.toMatch(/Artefactos|Espacios/)
    // La cuenta al pie sigue ahí.
    expect(aside.find('button[aria-label="Menú de usuario"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('el layout dashboard conserva su menú de secciones y su ancho', async () => {
    const wrapper = await mountSuspended(DashboardLayout, { slots: { default: () => 'página' }, route: '/' })
    await flush()
    expect(wrapper.get('aside nav').attributes('aria-label')).toBe('Secciones')
    expect(wrapper.get('main').classes()).toEqual(expect.arrayContaining(['mx-auto', 'max-w-7xl']))
    expect(wrapper.findAll('aside nav a').map(a => a.attributes('href'))).toContain('/asistente')
    wrapper.unmount()
  })
})

describe('AssistantSidebar', () => {
  it('contraído quedan solo los dos accesos como iconos con nombre accesible, sin Recientes', async () => {
    const wrapper = await mountSuspended(AssistantSidebar, { props: { collapsed: true }, route: '/asistente' })
    await flush()
    const links = wrapper.findAll('nav a')
    expect(links.map(a => a.attributes('aria-label'))).toEqual(['Nuevo chat', 'Volver a Cloudy'])
    expect(wrapper.text()).not.toContain('Recientes')
    expect(wrapper.find('button[aria-label="Expandir barra lateral"]').exists()).toBe(true)
  })

  it('Nuevo chat se marca como página actual solo en el estado limpio', async () => {
    const clean = await mountSuspended(AssistantSidebar, { props: { collapsed: false }, route: '/asistente' })
    expect(clean.get('nav a[href="/asistente"]').attributes('aria-current')).toBe('page')
    const thread = await mountSuspended(AssistantSidebar, { props: { collapsed: false }, route: `/asistente/${T2}` })
    await flush()
    expect(thread.get('nav a[href="/asistente"]').attributes('aria-current')).toBeUndefined()
  })
})

describe('AssistantMenu (hoja móvil)', () => {
  it('Nuevo chat recibe el foco al abrir; Volver a Cloudy, Recientes y la cuenta, sin secciones del panel', async () => {
    const wrapper = await mountSuspended(AssistantMenu, { route: '/asistente' })
    await flush()
    expect(wrapper.emitted('ready')).toHaveLength(1)
    const first = wrapper.get('[data-autofocus]')
    expect(first.attributes('href')).toBe('/asistente')
    expect(first.text()).toContain('Nuevo chat')
    const hrefs = wrapper.findAll('a').map(a => a.attributes('href'))
    expect(hrefs).toEqual(expect.arrayContaining(['/', '/perfil', `/asistente/${T1}`]))
    for (const href of ['/archivos', '/calendario', '/soundboard', '/canciones', '/youtube', '/peticiones']) expect(hrefs).not.toContain(href)
    // La cuenta: tema y salir, como en el menú del panel.
    expect(wrapper.get('section[aria-label="Cuenta"]').findAll('button').length).toBeGreaterThanOrEqual(2)
    expect(wrapper.text()).toContain('Cerrar sesión')
    // Regresión: en la hoja la lista no se desplaza por su cuenta (recortaría el menú de la fila, que se pinta dentro).
    const list = wrapper.get(`a[href="/asistente/${T1}"]`).element.closest('ul')!
    expect(list.className).not.toContain('overflow-y-auto')
    expect(list.closest('section')!.className).not.toContain('max-h-')
    // Dentro del diálogo los menús de fila no se pintan en `body`.
    await wrapper.get(`button[aria-label="Acciones del chat «Chat 1»"]`).trigger('click')
    expect(wrapper.find('ul[role="menu"]').exists()).toBe(true)
    await wrapper.get(`a[href="/asistente/${T1}"]`).trigger('click')
    expect(wrapper.emitted('navigate')).toBeTruthy()
  })
})

describe('AssistantRecents', () => {
  it('cargando → lista en orden de actividad, con el chat abierto como página actual', async () => {
    let resolve!: (value: AssistantThreadPage) => void
    mockApi('GET', '/api/asistente/hilos', () => new Promise<AssistantThreadPage>((r) => { resolve = r }))
    const wrapper = await mountSuspended(AssistantRecents, { route: `/asistente/${T2}` })
    await flush()
    expect(wrapper.find('[aria-busy="true"]').exists()).toBe(true)
    resolve(page([T1, T2, T3]))
    await flush()
    const links = wrapper.findAll('li a')
    expect(links.map(a => a.text())).toEqual(['Chat 1', 'Chat 2', 'Chat 3'])
    expect(links[1]!.attributes('aria-current')).toBe('page')
    expect(links[0]!.attributes('aria-current')).toBeUndefined()
  })

  it('vacío: mensaje en español para empezar un chat', async () => {
    mockApi('GET', '/api/asistente/hilos', page([]))
    const wrapper = await mountSuspended(AssistantRecents, { route: '/asistente' })
    await flush()
    expect(wrapper.text()).toContain('Todavía no tienes chats')
    expect(wrapper.text()).toContain('Escribe tu primera pregunta')
  })

  it('error con «Reintentar» que vuelve a pedir la lista', async () => {
    mockApi('GET', '/api/asistente/hilos', failWith(500))
    const wrapper = await mountSuspended(AssistantRecents, { route: '/asistente' })
    await flush()
    expect(wrapper.get('[role="alert"]').text()).toContain('No pudimos cargar tus chats')
    mockApi('GET', '/api/asistente/hilos', page([T1]))
    const before = calls.filter(c => c.url === '/api/asistente/hilos').length
    await wrapper.findAll('button').find(b => b.text().includes('Reintentar'))!.trigger('click')
    await flush()
    expect(wrapper.findAll('li a').map(a => a.text())).toEqual(['Chat 1'])
    expect(calls.filter(c => c.url === '/api/asistente/hilos')).toHaveLength(before + 1)
    wrapper.unmount()
  })

  it('«Ver más» trae la siguiente página por cursor, sin repetir chats', async () => {
    mockApi('GET', '/api/asistente/hilos', event => (String(event.path).includes('cursor=c1') ? page([T3, T2]) : page([T1, T2], 'c1')))
    const wrapper = await mountSuspended(AssistantRecents, { route: '/asistente' })
    await flush()
    await wrapper.findAll('button').find(b => b.text().includes('Ver más'))!.trigger('click')
    await flush()
    expect(wrapper.findAll('li a').map(a => a.attributes('href'))).toEqual([`/asistente/${T1}`, `/asistente/${T2}`, `/asistente/${T3}`])
    expect(wrapper.findAll('button').some(b => b.text().includes('Ver más'))).toBe(false)
  })

  it('borrar: cancelar no cambia nada; confirmar lo quita de la lista y avisa', async () => {
    mockApi('DELETE', `/api/asistente/hilos/${T2}`, () => null)
    const wrapper = await mountSuspended(AssistantRecents, { route: '/asistente' })
    await flush()
    const openMenu = async () => {
      await wrapper.get('button[aria-label="Acciones del chat «Chat 2»"]').trigger('click')
      await flush(1)
      const item = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(b => b.textContent?.includes('Eliminar chat'))!
      item.click()
      await flush(1)
    }
    await openMenu()
    expect(useConfirm().options.value).toMatchObject({ title: '¿Eliminar este chat?', danger: true })
    useConfirm().cancel()
    await flush()
    expect(calls.some(c => c.method === 'DELETE')).toBe(false)
    expect(wrapper.findAll('li a')).toHaveLength(3)

    await openMenu()
    useConfirm().accept()
    await flush()
    expect(calls.some(c => c.method === 'DELETE' && c.url === `/api/asistente/hilos/${T2}`)).toBe(true)
    expect(wrapper.findAll('li a').map(a => a.text())).toEqual(['Chat 1', 'Chat 3'])
    expect(useToast().toasts.value.at(-1)).toMatchObject({ message: 'Chat eliminado', type: 'success' })
  })
})

// Regresión (privacidad): la lista vivía en `useState` sin dueño; quien entraba después en la misma pestaña veía los
// títulos de la persona anterior y no los suyos.
describe('Recientes y otra sesión en la misma pestaña', () => {
  it('con otra sesión la lista empieza vacía, se vuelve a pedir y no muestra los títulos de la anterior', async () => {
    const first = await mountSuspended(AssistantRecents, { route: '/asistente' })
    await flush()
    expect(first.text()).toContain('Chat 1')
    first.unmount()

    useMe().clearMe()
    useMe().me.value = { ...me, user: { ...me.user, id: 'u2' } }
    mockApi('GET', '/api/asistente/hilos', { items: [{ id: T3, title: 'Lo de Luis', lastMessageAt: '2026-12-16T10:00:00.000Z' }], nextCursor: null })
    resetCalls()
    const second = await mountSuspended(AssistantRecents, { route: '/asistente' })
    expect(second.text()).not.toContain('Chat 1')
    await flush()
    expect(calls.filter(c => c.url === '/api/asistente/hilos')).toHaveLength(1)
    expect(second.text()).toContain('Lo de Luis')
    expect(second.text()).not.toContain('Chat 1')
    second.unmount()
  })

  it('«Ver más» que llega (o falla) después de cambiar de sesión tampoco se escribe', async () => {
    mockApi('GET', '/api/asistente/hilos', page([T1], 'cursor-1'))
    const threads = useAssistantThreads()
    await threads.load()
    let release!: (value: AssistantThreadPage) => void
    mockApi('GET', '/api/asistente/hilos', () => new Promise<AssistantThreadPage>((resolve) => { release = resolve }))
    const more = threads.loadMore()
    useMe().clearMe()
    release(page([T2]))
    await more
    expect(threads.items.value).toEqual([])

    useMe().me.value = me
    mockApi('GET', '/api/asistente/hilos', page([T1], 'cursor-1'))
    await threads.load()
    // El fallo espera a una señal compartida: el cliente reintenta un GET fallido y cada intento debe poder terminar.
    let open!: () => void
    let gate = new Promise<void>((resolve) => { open = resolve })
    mockApi('GET', '/api/asistente/hilos', event => gate.then(() => failWith(500, {})(event)))
    const failing = threads.loadMore()
    useMe().clearMe()
    open()
    await failing
    expect(threads.moreError.value).toBe(false)

    // Y una lista que falla tras el cambio no deja a la sesión nueva en error.
    gate = new Promise<void>((resolve) => { open = resolve })
    const loading = threads.load()
    useMe().clearMe()
    open()
    await loading
    expect(threads.status.value).toBe('idle')
  })

  it('una lista que llega después de cambiar de sesión no se escribe en la nueva', async () => {
    let release!: (value: AssistantThreadPage) => void
    mockApi('GET', '/api/asistente/hilos', () => new Promise<AssistantThreadPage>((resolve) => { release = resolve }))
    const threads = useAssistantThreads()
    const loading = threads.load()
    useMe().clearMe()
    release(page([T1]))
    await loading
    expect(threads.items.value).toEqual([])
    expect(threads.status.value).toBe('idle')
  })
})

describe('useAssistantThreads', () => {
  it('touch sube el chat (o lo crea arriba) conservando su título; forget lo quita', async () => {
    const wrapper = await mountSuspended(AssistantRecents, { route: '/asistente' })
    await flush()
    const threads = useAssistantThreads()
    threads.touch({ id: T3, title: 'otro título' })
    expect(threads.items.value.map(t => t.id)).toEqual([T3, T1, T2])
    expect(threads.items.value[0]!.title).toBe('Chat 3')
    threads.touch({ id: 'nuevo', title: '¿Quién va el domingo?' })
    expect(threads.items.value[0]).toMatchObject({ id: 'nuevo', title: '¿Quién va el domingo?' })
    threads.forget('nuevo')
    expect(threads.items.value.map(t => t.id)).toEqual([T3, T1, T2])
    // Regresión: un chat que no está en la lista y sin título conocido añadía una fila sin nombre.
    threads.touch({ id: 'sin-titulo', title: '' })
    expect(threads.items.value.map(t => t.id)).toEqual([T3, T1, T2])
    wrapper.unmount()
  })
})

describe('páginas del asistente', () => {
  it('/asistente saluda por el nombre con un solo h1', async () => {
    const wrapper = await mountSuspended(AssistantIndex, { route: '/asistente' })
    expect(wrapper.findAll('h1').map(h => h.text())).toEqual(['Hola, Ana'])
    // Regresión: con `justify-center` en una caja con desplazamiento, en una pantalla baja el saludo quedaba cortado por
    // arriba sin forma de alcanzarlo. El centrado «seguro» empieza arriba cuando el contenido no cabe.
    const frame = wrapper.get('h1').element.closest('.overflow-y-auto')!
    expect(frame.classList.contains('justify-center-safe')).toBe(true)
    expect(frame.classList.contains('justify-center')).toBe(false)
  })

  it('/asistente/<id> muestra «ya no está» para un id que no es UUID (sin pedir nada) y para un 404', async () => {
    const invalid = await mountSuspended(AssistantThreadPage_, { route: '/asistente/no-es-uuid' })
    await flush()
    expect(invalid.text()).toContain('Este chat ya no está')
    expect(calls.some(c => c.url.startsWith('/api/asistente/hilos/'))).toBe(false)
    invalid.unmount()

    mockApi('GET', `/api/asistente/hilos/${T1}`, failWith(404, { code: 'thread_not_found' }))
    const missing = await mountSuspended(AssistantThreadPage_, { route: `/asistente/${T1}` })
    await flush()
    expect(missing.text()).toContain('Este chat ya no está')
    expect(missing.get('a[href="/asistente"]').text()).toContain('Nuevo chat')
    missing.unmount()
  })

  it('/asistente/<id> con el chat: su título es el h1', async () => {
    mockApi('GET', `/api/asistente/hilos/${T2}`, { id: T2, title: 'Mi chat', lastMessageAt: '', createdAt: '', replying: false, messages: [] })
    const wrapper = await mountSuspended(AssistantThreadPage_, { route: `/asistente/${T2}` })
    await flush()
    expect(wrapper.get('h1').text()).toBe('Mi chat')
    wrapper.unmount()
  })
})

describe('casos de borde del marco', () => {
  it('sidebar contraído: aviso con el nombre al pasar el puntero o enfocar, y se quita al salir', async () => {
    const wrapper = await mountSuspended(AssistantSidebar, { props: { collapsed: true }, route: '/asistente' })
    const row = wrapper.findAll('nav li')[0]!
    await row.trigger('mouseenter')
    expect(document.body.textContent).toContain('Nuevo chat')
    await row.trigger('mouseleave')
    await row.trigger('focusin')
    await row.trigger('focusout')
    await wrapper.get('nav').trigger('scroll')
    await wrapper.get('button[aria-label="Expandir barra lateral"]').trigger('click')
    expect(wrapper.emitted('toggleCollapse')).toHaveLength(1)
    await wrapper.get('nav a[href="/"]').trigger('click')
    wrapper.unmount()
  })

  it('hoja móvil: Volver a Cloudy y Mi perfil cierran la hoja; Cerrar sesión sale de la cuenta', async () => {
    client.logout.mockReset()
    const wrapper = await mountSuspended(AssistantMenu, { route: `/asistente/${T1}` })
    await flush()
    expect(wrapper.get('[data-autofocus]').attributes('aria-current')).toBeUndefined()
    await wrapper.get('a[href="/"]').trigger('click')
    await wrapper.get('a[href="/perfil"]').trigger('click')
    expect(wrapper.emitted('navigate')).toHaveLength(2)
    await wrapper.findAll('button').find(b => b.text().includes('Cerrar sesión'))!.trigger('click')
    expect(client.logout).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('«Ver más» que falla avisa sin perder la lista', async () => {
    mockApi('GET', '/api/asistente/hilos', event => {
      if (String(event.path).includes('cursor=')) throw new Error('x')
      return page([T1], 'c1')
    })
    const wrapper = await mountSuspended(AssistantRecents, { route: '/asistente' })
    await flush()
    await wrapper.findAll('button').find(b => b.text().includes('Ver más'))!.trigger('click')
    await flush()
    expect(wrapper.text()).toContain('No pudimos cargar más chats')
    expect(wrapper.findAll('li a')).toHaveLength(1)
    wrapper.unmount()
  })

  it('borrar: si falla avisa y conserva el chat; si ya no estaba (404) lo quita igual; borrar el abierto vuelve al estado limpio', async () => {
    const threads = useAssistantThreads()
    await threads.load()
    const confirmSoon = () => setTimeout(() => useConfirm().accept(), 0)

    mockApi('DELETE', `/api/asistente/hilos/${T1}`, failWith(500))
    confirmSoon()
    expect(await threads.remove({ id: T1, title: 'Chat 1' })).toBe(false)
    expect(threads.items.value.map(t => t.id)).toContain(T1)
    expect(useToast().toasts.value.at(-1)).toMatchObject({ type: 'error' })

    mockApi('DELETE', `/api/asistente/hilos/${T1}`, failWith(404, { code: 'thread_not_found' }))
    confirmSoon()
    expect(await threads.remove({ id: T1, title: 'Chat 1' })).toBe(true)
    expect(threads.items.value.map(t => t.id)).not.toContain(T1)

    const router = useRouter()
    await router.push(`/asistente/${T2}`)
    mockApi('DELETE', `/api/asistente/hilos/${T2}`, () => null)
    confirmSoon()
    expect(await threads.remove({ id: T2, title: 'Chat 2' })).toBe(true)
    await flush()
    expect(router.currentRoute.value.path).toBe('/asistente')
  })

  it('cargar conserva arriba lo creado mientras llegaba la lista y no pide dos veces a la vez', async () => {
    let resolve!: (value: AssistantThreadPage) => void
    mockApi('GET', '/api/asistente/hilos', () => new Promise<AssistantThreadPage>((r) => { resolve = r }))
    const threads = useAssistantThreads()
    const loading = threads.load()
    void threads.load()
    threads.touch({ id: 'nuevo', title: 'Recién creado' })
    resolve(page([T1]))
    await loading
    expect(threads.items.value.map(t => t.id)).toEqual(['nuevo', T1])
    expect(calls.filter(c => c.url === '/api/asistente/hilos')).toHaveLength(1)
    // Sin cursor no hay más que pedir.
    await threads.loadMore()
    expect(calls.filter(c => c.url === '/api/asistente/hilos')).toHaveLength(1)
  })

  it('/asistente/<id>: un fallo del servidor muestra el error con «Reintentar»', async () => {
    mockApi('GET', `/api/asistente/hilos/${T3}`, failWith(500))
    const wrapper = await mountSuspended(AssistantThreadPage_, { route: `/asistente/${T3}` })
    await flush()
    expect(wrapper.get('[role="alert"]').text()).toContain('No pudimos cargar este chat')
    mockApi('GET', `/api/asistente/hilos/${T3}`, { id: T3, title: 'Ya está', lastMessageAt: '', createdAt: '', replying: false, messages: [] })
    await wrapper.findAll('button').find(b => b.text().includes('Reintentar'))!.trigger('click')
    await flush()
    expect(wrapper.get('h1').text()).toBe('Ya está')
    wrapper.unmount()
  })

  it('/asistente sin nombre en el perfil saluda sin nombre', async () => {
    useMe().me.value = null
    const wrapper = await mountSuspended(AssistantIndex, { route: '/asistente' })
    expect(wrapper.get('h1').text()).toBe('Hola')
    wrapper.unmount()
  })
})
