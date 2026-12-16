// Interacciones del layout del dashboard (US5/US9): contraer la barra lateral se recuerda; bajo `lg` el menú es una hoja
// inferior (cambio `mobile-bottom-navigation`) que se abre con «Abrir menú» y se cierra con su botón, el fondo, Esc, al
// navegar y al pasar a escritorio.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { nextTick } from 'vue'
import type { Me } from '#shared/types/api'
import DashboardLayout from '~/layouts/dashboard.vue'
import { flush, mockApi, resetCalls } from './helpers/api'

const me: Me = {
  user: { id: 'u1', email: 'ana@iglesia.org', name: 'Ana' },
  profile: { userId: 'u1', email: 'ana@iglesia.org', name: 'Ana', role: 'editor', status: 'active', createdAt: '' },
}

/** `useBreakpoints` lee el ancho con `matchMedia`; happy-dom lo reevalúa al cambiar el viewport. */
function resize(width: number) {
  const { happyDOM } = window as unknown as { happyDOM: { setViewport: (viewport: { width: number, height: number }) => void } }
  happyDOM.setViewport({ width, height: 800 })
}

// Sin animación la hoja se cierra en el acto; la prueba de la bajada la activa.
const { motion } = await vi.hoisted(async () => ({ motion: (await import('vue')).ref<'reduce' | 'no-preference'>('reduce') }))
mockNuxtImport('usePreferredReducedMotion', () => () => motion)

const mount = () => mountSuspended(DashboardLayout, { slots: { default: () => 'página' } })
type Layout = Awaited<ReturnType<typeof mount>>
const sheet = (wrapper: Layout) => wrapper.get('dialog#app-mobile-menu').element as HTMLDialogElement

/** Abre el menú móvil y espera a su contenido, que llega diferido (`LazyAppMobileMenu`). */
async function open(wrapper: Layout) {
  await wrapper.get('button[aria-label="Abrir menú"]').trigger('click')
  await nextTick()
  expect(sheet(wrapper).open).toBe(true)
  await vi.waitUntil(() => wrapper.find('dialog#app-mobile-menu nav a').exists(), { timeout: 5000 })
}

beforeEach(() => {
  resetCalls()
  motion.value = 'reduce'
  localStorage.clear()
  useMe().me.value = me
  mockApi('GET', '/api/me', me)
  mockApi('GET', '/api/realtime/pulse', { cursor: '2026-10-14T10:00:00.000Z', pendingCount: 0, newSubmissions: [], pendingUsers: 0 })
})

describe('layout dashboard', () => {
  it('en escritorio, contraer la barra lateral se recuerda para la próxima visita', async () => {
    resize(1280)
    const wrapper = await mount()
    await flush()
    await wrapper.get('button[aria-label="Contraer barra lateral"]').trigger('click')
    await nextTick()
    expect(wrapper.find('button[aria-label="Expandir barra lateral"]').exists()).toBe(true)
    expect(JSON.parse(localStorage.getItem('cloudy-sidebar-collapsed') ?? 'false')).toBe(true)

    await wrapper.get('button[aria-label="Expandir barra lateral"]').trigger('click')
    await nextTick()
    expect(wrapper.find('button[aria-label="Contraer barra lateral"]').exists()).toBe(true)
    expect(JSON.parse(localStorage.getItem('cloudy-sidebar-collapsed') ?? 'true')).toBe(false)
    wrapper.unmount()
  })

  describe('menú móvil (hoja inferior)', () => {
    it('al cargar está cerrado y su contenido aún no se ha pedido; «Abrir menú» lo abre y lo anuncia', async () => {
      resize(360)
      const wrapper = await mount()
      await flush()
      const trigger = wrapper.get('button[aria-label="Abrir menú"]')
      expect(sheet(wrapper).open).toBe(false)
      expect(trigger.attributes()).toMatchObject({ 'aria-expanded': 'false', 'aria-controls': 'app-mobile-menu', 'aria-haspopup': 'dialog' })
      expect(wrapper.find('dialog#app-mobile-menu nav').exists()).toBe(false)

      await open(wrapper)
      expect(trigger.attributes('aria-expanded')).toBe('true')
      expect(wrapper.get('dialog#app-mobile-menu h2').text()).toBe('Menú')
      // Las secciones del rol, con «Archivos» y sin «Usuarios» (la persona es editora).
      const links = wrapper.findAll('dialog#app-mobile-menu nav a').map(a => a.text())
      expect(links).toContain('Archivos')
      expect(links).not.toContain('Usuarios')
      wrapper.unmount()
    })

    it('se cierra con «Cerrar menú», al tocar el fondo, con Esc, al navegar y al pasar a escritorio; volver a teléfono no lo reabre', async () => {
      resize(360)
      const wrapper = await mount()
      await flush()
      const closed = async () => {
        await flush()
        expect(sheet(wrapper).open).toBe(false)
        expect(wrapper.get('button[aria-label="Abrir menú"]').attributes('aria-expanded')).toBe('false')
      }

      await open(wrapper)
      await wrapper.get('dialog#app-mobile-menu button[aria-label="Cerrar menú"]').trigger('click')
      await closed()

      await open(wrapper)
      await wrapper.get('dialog#app-mobile-menu .modal-backdrop button').trigger('click')
      await closed()

      await open(wrapper)
      await wrapper.get('dialog#app-mobile-menu').trigger('keydown', { key: 'Escape' })
      await closed()

      await open(wrapper)
      await wrapper.get('dialog#app-mobile-menu').trigger('cancel')
      await closed()

      await open(wrapper)
      await useRouter().push('/perfil')
      await closed()

      // Tocar la sección en la que ya se está no navega: el enlace igual cierra la hoja.
      await open(wrapper)
      await wrapper.get('dialog#app-mobile-menu a[href="/perfil"]').trigger('click')
      await closed()

      await open(wrapper)
      resize(1280)
      await closed()
      resize(360)
      await closed()
      wrapper.unmount()
    })

    it('al abrirse el foco va a su primer enlace; con Esc vuelve a «Abrir menú»', async () => {
      resize(360)
      const wrapper = await mountSuspended(DashboardLayout, { attachTo: document.body, slots: { default: () => 'página' } })
      await flush()
      const opener = wrapper.get('button[aria-label="Abrir menú"]')
      ;(opener.element as HTMLElement).focus()
      expect(document.activeElement).toBe(opener.element)

      await open(wrapper)
      // El contenido llega diferido: al montarse, la hoja enfoca su primer enlace («Inicio»).
      await vi.waitFor(() => expect(document.activeElement).toBe(wrapper.get('dialog#app-mobile-menu nav a').element))
      expect(document.activeElement?.textContent?.trim()).toBe('Inicio')
      // El diálogo modal ya deja inerte el resto: el armazón no marca nada con `inert` ni bloquea el scroll a mano.
      expect(wrapper.find('[inert]').exists()).toBe(false)
      expect(document.body.style.overflow).not.toBe('hidden')

      await wrapper.get('dialog#app-mobile-menu').trigger('keydown', { key: 'Escape' })
      await flush()
      expect(sheet(wrapper).open).toBe(false)
      expect(document.activeElement).toBe(opener.element)

      // Segunda apertura: el contenido ya está montado y el foco vuelve a ir al primer enlace.
      await open(wrapper)
      await vi.waitFor(() => expect(document.activeElement?.textContent?.trim()).toBe('Inicio'))
      wrapper.unmount()
    })

    it('si se cierra porque la pantalla pasó a escritorio, el foco no se queda en el botón oculto: va al contenido', async () => {
      resize(360)
      const wrapper = await mountSuspended(DashboardLayout, { attachTo: document.body, slots: { default: () => 'página' } })
      await flush()
      const opener = wrapper.get('button[aria-label="Abrir menú"]').element as HTMLButtonElement
      opener.focus()
      await open(wrapper)
      // happy-dom no aplica `lg:hidden`: se simula que el botón dejó de verse.
      opener.checkVisibility = () => false
      resize(1280)
      await flush()
      expect(sheet(wrapper).open).toBe(false)
      expect(document.activeElement).toBe(wrapper.get('main#contenido').element)
      wrapper.unmount()
    })

    it('con animación, el menú sigue montado y la hoja abierta mientras baja; al terminar se cierra y el contenido queda listo para reabrir', async () => {
      motion.value = 'no-preference'
      resize(360)
      const wrapper = await mount()
      await flush()
      await open(wrapper)
      await wrapper.get('dialog#app-mobile-menu button[aria-label="Cerrar menú"]').trigger('click')
      await nextTick()
      expect(sheet(wrapper).open).toBe(true)
      expect(sheet(wrapper).dataset.phase).toBe('closing')
      expect(wrapper.find('dialog#app-mobile-menu nav a').exists()).toBe(true)

      // Reabrir a media bajada la deja abierta.
      await wrapper.get('button[aria-label="Abrir menú"]').trigger('click')
      await nextTick()
      expect(sheet(wrapper).dataset.phase).toBe('open')

      await wrapper.get('dialog#app-mobile-menu button[aria-label="Cerrar menú"]').trigger('click')
      await nextTick()
      const end = new Event('transitionend', { bubbles: true })
      Object.defineProperty(end, 'propertyName', { value: 'translate' })
      wrapper.get('dialog#app-mobile-menu .modal-box').element.dispatchEvent(end)
      await nextTick()
      expect(sheet(wrapper).open).toBe(false)
      expect(wrapper.find('dialog#app-mobile-menu nav a').exists()).toBe(true)
      wrapper.unmount()
    })

    it('los contadores del pulso llegan al menú móvil', async () => {
      mockApi('GET', '/api/realtime/pulse', { cursor: '2026-10-14T10:00:00.000Z', pendingCount: 3, newSubmissions: [], pendingUsers: 0 })
      resize(360)
      const wrapper = await mount()
      await flush()
      await open(wrapper)
      await vi.waitFor(() => expect(wrapper.get('dialog#app-mobile-menu a[href="/solicitudes"] .badge').text()).toBe('3'))
      wrapper.unmount()
    })
  })

  it('el menú lateral solo se muestra desde lg y el contenido va antes en el DOM (orden de tabulación de siempre)', async () => {
    const wrapper = await mount()
    await flush()
    const side = wrapper.get('aside').element.parentElement!
    expect([...side.classList]).toEqual(expect.arrayContaining(['hidden', 'lg:block', 'lg:sticky', 'lg:h-dvh']))
    const main = wrapper.get('main').element
    expect(main.compareDocumentPosition(side) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // Ya no hay cajón de daisyUI ni su casilla.
    expect(wrapper.find('.drawer, .drawer-toggle, .drawer-side, .drawer-overlay').exists()).toBe(false)
    wrapper.unmount()
  })

  it('el contenido siempre deja libre la barra flotante (bajo lg) y, desde lg, conserva su relleno', async () => {
    useState('songs-presentations').value = []
    const wrapper = await mount()
    await flush()
    const classes = wrapper.get('main').classes()
    // La barra de selección (`--selection-bar-h`, 0 sin selección) se suma bajo `lg`; desde `lg` flota junto a las bandejas
    // y manda la mayor de las dos (su separación `min(alto, 1rem)` vale 0 sin barra: el relleno sin selección es el de antes).
    expect(classes).toContain('pb-[calc(var(--mobile-nav-h,0px)+var(--audio-tray-h,0px)+var(--selection-bar-h,0px)+1rem)]')
    expect(classes).toContain('lg:pb-[max(calc(var(--audio-tray-h,0px)+1rem),calc(var(--selection-bar-h,0px)+min(var(--selection-bar-h,0px),1rem)+1rem))]')
    expect(classes).toEqual(expect.arrayContaining(['p-4', 'lg:p-6']))
    wrapper.unmount()
  })

  it('la bandeja de presentaciones solo se monta con elementos en la cola y el contenido deja su alto libre (feature 006)', async () => {
    useState('songs-presentations').value = []
    const wrapper = await mount()
    await flush()
    expect(wrapper.find('[aria-label="Presentaciones de canciones"]').exists()).toBe(false)
    expect(wrapper.get('main').classes().join(' ')).not.toContain('--song-tray-h')

    useState('songs-presentations').value = [{ songId: 's1', title: 'Canción', status: 'done', slides: 3 }]
    // La bandeja es diferida (`Lazy*`): se espera a que llegue su chunk.
    await vi.waitUntil(() => wrapper.find('[aria-label="Presentaciones de canciones"]').exists(), { timeout: 5000 })
    const padding = wrapper.get('main').classes().join(' ')
    expect(padding).toContain('--song-tray-h')
    // Bajo `lg` la barra flotante se suma una sola vez; desde `lg` el relleno es el de antes.
    expect(padding).toContain('pb-[calc(var(--mobile-nav-h,0px)+var(--youtube-tray-h,0px)+var(--song-tray-h,12rem)+var(--audio-tray-h,0px)+var(--selection-bar-h,0px)+1.5rem)]')
    expect(padding).toContain('lg:pb-[max(calc(var(--youtube-tray-h,0px)+var(--song-tray-h,12rem)+var(--audio-tray-h,0px)+1.5rem),calc(var(--selection-bar-h,0px)+min(var(--selection-bar-h,0px),1rem)+1rem))]')
    useState('songs-presentations').value = []
  })

  it('la bandeja de YouTube también se monta con un traslado al soundboard, y el contenido deja su alto libre', async () => {
    useState('songs-presentations').value = []
    useState('youtube-soundboard-imports').value = {}
    const wrapper = await mount()
    await flush()
    expect(wrapper.find('ul[aria-label="Mover a soundboard"]').exists()).toBe(false)
    expect(wrapper.get('main').classes().join(' ')).not.toContain('--youtube-tray-h')

    useState('youtube-soundboard-imports').value = {
      okShortVid1: { videoId: 'okShortVid1', title: 'Alabanza', name: 'Aplausos', category: 'Juegos', stage: 'done', progress: 100, message: null, soundId: 's1', retry: null },
    }
    await vi.waitUntil(() => wrapper.find('ul[aria-label="Mover a soundboard"]').exists(), { timeout: 5000 })
    const padding = wrapper.get('main').classes().join(' ')
    expect(padding).toContain('pb-[calc(var(--mobile-nav-h,0px)+var(--youtube-tray-h,18rem)+var(--audio-tray-h,0px)+var(--selection-bar-h,0px)+1.5rem)]')
    expect(padding).toContain('lg:pb-[max(calc(var(--youtube-tray-h,18rem)+var(--audio-tray-h,0px)+1.5rem),calc(var(--selection-bar-h,0px)+min(var(--selection-bar-h,0px),1rem)+1rem))]')

    useState('youtube-soundboard-imports').value = {}
    await flush()
    expect(wrapper.find('ul[aria-label="Mover a soundboard"]').exists()).toBe(false)
    wrapper.unmount()
  })
})
