// Menú móvil del panel (cambio `mobile-bottom-navigation`, design D7): las mismas secciones, contadores y página activa
// que el menú lateral, como cuadrícula de iconos con nombre, y la cuenta a la vista (sin submenú ni teletransporte).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import type { VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import type { Me } from '#shared/types/api'
import AppMobileMenu from '~/components/app/AppMobileMenu.vue'
import AppSidebar from '~/components/app/AppSidebar.vue'

const { client } = vi.hoisted(() => ({ client: { logout: vi.fn() } }))
mockNuxtImport('useAuthClient', () => () => client)

function setRole(role: 'admin' | 'editor') {
  useState<Me | null>('me').value = {
    user: { id: 'u1', email: 'ana@iglesia.org', name: 'Ana' },
    profile: { userId: 'u1', email: 'ana@iglesia.org', name: 'Ana', role, status: 'active', createdAt: '2026-10-14T00:00:00Z' },
  }
}

type Wrapper = VueWrapper
const sections = (wrapper: Wrapper) => wrapper.findAll('nav a')
const hrefs = (wrapper: Wrapper) => sections(wrapper).map(a => a.attributes('href'))
const link = (wrapper: Wrapper, href: string) => wrapper.get(`nav a[href="${href}"]`)

beforeEach(() => {
  client.logout.mockReset()
  useState('theme').value = 'cloudy'
})

describe('AppMobileMenu', () => {
  it('un editor ve las secciones del equipo y no Usuarios ni Actividad; un admin, todas', async () => {
    setRole('editor')
    const editor = await mountSuspended(AppMobileMenu)
    const labels = sections(editor).map(a => a.text())
    expect(labels).toEqual(expect.arrayContaining(['Inicio', 'Archivos', 'Solicitudes', 'Peticiones', 'Calendario', 'Papelera', 'YouTube', 'Canciones', 'Soundboard']))
    expect(labels.join(' ')).not.toMatch(/Usuarios|Actividad/)
    expect(editor.get('nav').attributes('aria-label')).toBe('Secciones')

    setRole('admin')
    const admin = await mountSuspended(AppMobileMenu)
    expect(sections(admin).map(a => a.text())).toEqual(expect.arrayContaining(['Usuarios', 'Actividad']))
  })

  it.each(['editor', 'admin'] as const)('%s: exactamente los mismos destinos, en el mismo orden, que el menú lateral', async (role) => {
    setRole(role)
    const menu = await mountSuspended(AppMobileMenu)
    const sidebar = await mountSuspended(AppSidebar, { props: { collapsed: false } })
    expect(hrefs(menu).length).toBeGreaterThan(0)
    expect(hrefs(menu)).toEqual(sidebar.findAll('nav a').map(a => a.attributes('href')))
  })

  it('oculta, como el lateral, las secciones que todavía no tienen página', async () => {
    setRole('admin')
    const router = useRouter()
    const page = router.getRoutes().find(r => r.path === '/papelera')!
    router.removeRoute(page.name!)
    const wrapper = await mountSuspended(AppMobileMenu)
    expect(hrefs(wrapper)).not.toContain('/papelera')
    router.addRoute({ name: page.name, path: page.path, meta: page.meta, component: page.components!.default! })
  })

  it('sin perfil no lista secciones', async () => {
    useState<Me | null>('me').value = null
    const wrapper = await mountSuspended(AppMobileMenu)
    expect(sections(wrapper)).toHaveLength(0)
  })

  it('cada sección es un enlace con icono y nombre, de alto táctil; el primero recibe el foco inicial', async () => {
    setRole('admin')
    const wrapper = await mountSuspended(AppMobileMenu)
    const links = sections(wrapper)
    for (const a of links) {
      expect(a.classes(), a.text()).toContain('min-h-18')
      expect(a.find('[aria-hidden="true"]').exists(), a.text()).toBe(true)
      expect(a.text().length, a.attributes('href')).toBeGreaterThan(0)
    }
    expect(links[0]!.attributes('data-autofocus')).toBeDefined()
    expect(links.filter(a => a.attributes('data-autofocus') !== undefined)).toHaveLength(1)
    expect(wrapper.get('nav ul').classes()).toEqual(expect.arrayContaining(['grid', 'grid-cols-3', 'sm:grid-cols-4']))
  })

  it('los contadores se ven sobre el icono y se anuncian en el nombre del enlace; en 0 no aparecen', async () => {
    setRole('admin')
    const wrapper = await mountSuspended(AppMobileMenu, { props: { badges: { '/solicitudes': 3, '/usuarios': 1, '/archivos': 0 } } })
    const requests = link(wrapper, '/solicitudes')
    expect(requests.get('.badge').text()).toBe('3')
    // El globo es visual; el lector de pantalla oye «Solicitudes, 3 pendientes».
    expect(requests.get('.badge').attributes('aria-hidden')).toBe('true')
    expect(requests.attributes('aria-label')).toBe('Solicitudes, 3 pendientes')
    expect(link(wrapper, '/usuarios').attributes('aria-label')).toBe('Usuarios, 1 pendiente')
    expect(link(wrapper, '/archivos').find('.badge').exists()).toBe(false)
    // Sin contador el nombre es el texto visible.
    expect(link(wrapper, '/archivos').attributes('aria-label')).toBeUndefined()
    expect(wrapper.findAll('.badge')).toHaveLength(2)

    const none = await mountSuspended(AppMobileMenu)
    expect(none.find('.badge').exists()).toBe(false)
  })

  it.each([
    ['/', '/'],
    ['/archivos', '/archivos'],
    ['/youtube/okShortVid1', '/youtube'],
  ])('en %s solo %s está marcada como página actual', async (path, href) => {
    setRole('editor')
    const wrapper = await mountSuspended(AppMobileMenu, { route: path })
    const current = sections(wrapper).filter(a => a.attributes('aria-current') === 'page')
    expect(current.map(a => a.attributes('href'))).toEqual([href])
    expect(current[0]!.classes()).toEqual(expect.arrayContaining(['bg-primary/10', 'text-primary']))
  })

  it('al montarse avisa con ready (llega diferido: la hoja enfoca entonces su primer enlace)', async () => {
    setRole('editor')
    const wrapper = await mountSuspended(AppMobileMenu)
    expect(wrapper.emitted('ready')).toHaveLength(1)
  })

  it('elegir una sección o «Mi perfil» emite navigate', async () => {
    setRole('editor')
    const wrapper = await mountSuspended(AppMobileMenu)
    await link(wrapper, '/archivos').trigger('click')
    expect(wrapper.emitted('navigate')).toHaveLength(1)
    const profile = wrapper.get('a[href="/perfil"]')
    expect(profile.text()).toBe('Mi perfil')
    await profile.trigger('click')
    expect(wrapper.emitted('navigate')).toHaveLength(2)
  })

  it('la cuenta va a la vista: nombre, correo, Mi perfil, tema y Cerrar sesión, todos de alto táctil y sin submenú', async () => {
    setRole('editor')
    const wrapper = await mountSuspended(AppMobileMenu, { attachTo: document.body })
    const account = wrapper.get('section[aria-label="Cuenta"]')
    expect(account.text()).toContain('Ana')
    expect(account.text()).toContain('ana@iglesia.org')
    const controls = account.findAll('a, button')
    expect(controls.map(c => c.attributes('aria-label') ?? c.text())).toEqual(['Mi perfil', 'Cambiar a tema claro', 'Cerrar sesión'])
    for (const control of controls) {
      expect(control.classes()).toContain('min-h-11')
      expect(control.classes().join(' ')).not.toMatch(/\bbtn-(sm|xs)\b/)
    }
    // Enlaces y botones normales: ni roles de menú ni nada pintado fuera del componente (quedaría bajo el diálogo).
    expect(wrapper.find('[role="menu"], [role="menuitem"], [aria-haspopup]').exists()).toBe(false)
    expect(wrapper.element.contains(account.element)).toBe(true)
    expect(document.body.querySelectorAll('section[aria-label="Cuenta"]')).toHaveLength(1)
    wrapper.unmount()
  })

  it('el tema cambia en el acto sin cerrar el menú; «Cerrar sesión» cierra la sesión', async () => {
    setRole('editor')
    const wrapper = await mountSuspended(AppMobileMenu)
    const theme = wrapper.get('button[aria-label="Cambiar a tema claro"]')
    await theme.trigger('click')
    await nextTick()
    expect(useState('theme').value).toBe('cloudy-light')
    expect(wrapper.find('button[aria-label="Cambiar a tema oscuro"]').exists()).toBe(true)
    expect(wrapper.emitted('navigate')).toBeUndefined()

    const logout = wrapper.findAll('button').find(b => b.text() === 'Cerrar sesión')!
    await logout.trigger('click')
    expect(client.logout).toHaveBeenCalledTimes(1)
  })
})
