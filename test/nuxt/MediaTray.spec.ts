// Bandeja de reproducción: sin nada sonando no hay nada; con una pista larga muestra nombre (enlace a su página), avance y
// tiempo, reproducir / pausar, «Abrir» y «Cerrar» (lo detiene y la quita); es la bandeja de más arriba de la pila (sobre
// la barra flotante y las bandejas de YouTube y Canciones) y publica `--audio-tray-h`. En el armazón se ve en cualquier
// página salvo mientras el reproductor completo está en pantalla (si su página no carga, la bandeja sigue), y lo que suena
// sigue aunque el armazón se desmonte (cambio de layout). También lista los efectos cortos fuera del panel y el video de
// YouTube fuera de su ficha, y con varias filas se puede plegar.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h } from 'vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import type { Me, SoundDetail } from '#shared/types/api'
import SoundPage from '~/pages/soundboard/[id].vue'
import MediaTray from '~/components/media/MediaTray.vue'
import DashboardLayout from '~/layouts/dashboard.vue'
import CalendarLayout from '~/layouts/calendar.vue'
import { useLongPlayer } from '~/composables/useLongPlayer'
import { stopAllMedia } from '~/utils/stop-all-media'
import { failWith, flush, mockApi } from './helpers/api'

const ID = '0b6c3c1e-9a43-4d55-8a3e-1f2d3c4b5a69'
const track = { id: ID, name: 'Prédica del domingo', category: 'Cultos', fileId: 'file-9', durationMs: 5_400_000 }

class StubAudio extends EventTarget {
  static last: StubAudio | null = null
  preload = ''
  volume = 1
  paused = true
  ended = false
  duration = Number.NaN
  currentTime = 0
  attrs = new Map<string, string>()
  constructor() {
    super()
    StubAudio.last = this
  }

  set src(value: string) {
    this.attrs.set('src', value)
  }

  getAttribute(name: string) {
    return this.attrs.get(name) ?? null
  }

  removeAttribute(name: string) {
    this.attrs.delete(name)
  }

  querySelectorAll() {
    return []
  }

  load() {}
  play() {
    this.paused = false
    this.dispatchEvent(new Event('play'))
    this.dispatchEvent(new Event('playing'))
    return Promise.resolve()
  }

  pause() {
    this.paused = true
    this.dispatchEvent(new Event('pause'))
  }
}

const me: Me = {
  user: { id: 'u1', email: 'ana@iglesia.org', name: 'Ana' },
  profile: { userId: 'u1', email: 'ana@iglesia.org', name: 'Ana', role: 'editor', status: 'active', createdAt: '2026-10-01T00:00:00.000Z' },
}

beforeEach(() => {
  vi.stubGlobal('Audio', StubAudio)
  useMe().me.value = me
  mockApi('GET', '/api/me', me)
  mockApi('GET', '/api/realtime/pulse', { cursor: '2026-10-14T10:00:00.000Z', pendingCount: 0, newSubmissions: [], pendingUsers: 0, activeWorkDays: [] })
})

afterEach(() => {
  stopAllMedia()
  vi.unstubAllGlobals()
})

describe('MediaTray · pista larga', () => {
  it('sin pista no muestra nada ni publica su alto', async () => {
    const wrapper = await mountSuspended(MediaTray)
    expect(wrapper.find('section').exists()).toBe(false)
    wrapper.unmount()
  })

  it('muestra la pista, reproduce y pausa, abre su página y «Cerrar» la detiene', async () => {
    useLongPlayer().open(track, { autoplay: true })
    const wrapper = await mountSuspended(MediaTray)
    await flush()
    const section = wrapper.get('section')
    expect(section.get('h2').text()).toBe('Reproducción en curso')
    expect(section.text()).toContain('Audio')
    const name = section.findAll('a').find(a => a.text() === 'Prédica del domingo')!
    expect(name.attributes('href')).toBe(`/soundboard/${ID}`)
    expect(section.text()).toContain('0:00:00 / 1:30:00')
    expect(section.text()).toContain('Sonando')
    expect(section.get('progress').attributes('aria-label')).toBe('Avance de Prédica del domingo')
    expect(section.get('a[aria-label="Abrir Prédica del domingo"]').attributes('href')).toBe(`/soundboard/${ID}`)
    expect(section.get('a[aria-label="Abrir Prédica del domingo"]').text()).toBe('Abrir')

    StubAudio.last!.currentTime = 2700
    StubAudio.last!.dispatchEvent(new Event('timeupdate'))
    await flush()
    expect(section.text()).toContain('0:45:00 / 1:30:00')
    expect(section.get('progress').attributes('value')).toBe('50')

    await section.get('button[aria-label="Pausar Prédica del domingo"]').trigger('click')
    expect(StubAudio.last!.paused).toBe(true)
    expect(section.text()).toContain('En pausa')
    await section.get('button[aria-label="Reproducir Prédica del domingo"]').trigger('click')
    expect(StubAudio.last!.paused).toBe(false)

    await section.get('button[aria-label="Cerrar el reproductor de Prédica del domingo"]').trigger('click')
    expect(StubAudio.last!.paused).toBe(true)
    expect(useLongPlayer().track.value).toBeNull()
    expect(wrapper.find('section').exists()).toBe(false)
    wrapper.unmount()
  })

  it('va arriba de la pila inferior y publica `--audio-tray-h`, que quita al desmontarse', async () => {
    useLongPlayer().open(track)
    const wrapper = await mountSuspended(MediaTray)
    await flush()
    const classes = wrapper.get('section').classes()
    expect(classes).toContain('bottom-[calc(var(--mobile-nav-h,0px)+var(--youtube-tray-h,0px)+var(--song-tray-h,0px)+0.5rem)]')
    expect(classes).toContain('lg:bottom-[calc(var(--youtube-tray-h,0px)+var(--song-tray-h,0px)+1rem)]')
    expect(classes).toEqual(expect.arrayContaining(['fixed', 'inset-x-3', 'z-40', 'sm:w-96', 'lg:right-4']))
    expect(document.documentElement.style.getPropertyValue('--audio-tray-h')).toMatch(/px$/)
    wrapper.unmount()
    expect(document.documentElement.style.getPropertyValue('--audio-tray-h')).toBe('')
  })

  it('con error lo dice y el botón vuelve a cargar', async () => {
    useLongPlayer().open(track, { autoplay: true })
    StubAudio.last!.dispatchEvent(new Event('error'))
    StubAudio.last!.dispatchEvent(new Event('error'))
    const wrapper = await mountSuspended(MediaTray)
    await flush()
    expect(wrapper.text()).toContain('No pudimos reproducir el audio.')
    await wrapper.get('button[aria-label="Volver a cargar Prédica del domingo"]').trigger('click')
    expect(useLongPlayer().status.value).toBe('playing')
    wrapper.unmount()
  })

  it('el error va en su propia línea, completo (sin truncar), con un «Reintentar» de etiqueta visible', async () => {
    useLongPlayer().open({ ...track, name: 'Prédica del domingo por la mañana, primera parte, versión larga sin cortes' }, { autoplay: true })
    StubAudio.last!.dispatchEvent(new Event('error'))
    StubAudio.last!.dispatchEvent(new Event('error'))
    const wrapper = await mountSuspended(MediaTray)
    await flush()
    const error = wrapper.get('[data-error]')
    const message = error.get('p')
    expect(message.text()).toBe('No pudimos reproducir el audio. Revisa tu conexión y usa «Reintentar».')
    expect(message.classes()).not.toContain('truncate')
    // La línea del tiempo (truncada) ya no carga con el mensaje.
    expect(wrapper.findAll('.truncate').some(line => line.text().includes('No pudimos'))).toBe(false)
    const retry = error.get('button')
    expect(retry.text()).toBe('Reintentar')
    expect(retry.classes().some(c => /^btn-(sm|xs)$/.test(c))).toBe(false)
    await retry.trigger('click')
    expect(useLongPlayer().status.value).toBe('playing')
    expect(wrapper.find('[data-error]').exists()).toBe(false)
    wrapper.unmount()
  })
})

describe('el armazón y la bandeja', () => {
  const tray = '[aria-label="Avance de Prédica del domingo"]'

  const detail: SoundDetail = {
    ...track,
    extension: 'mp3',
    author: { userId: 'u1', name: 'Ana', active: true },
    isFavorite: false,
    createdAt: '2026-12-01T10:00:00.000Z',
    sizeBytes: 1000,
    mimeType: 'audio/mpeg',
    fileName: 'predica.mp3',
  }
  const soundPage = () => mountSuspended(DashboardLayout, { route: `/soundboard/${ID}`, slots: { default: () => h(SoundPage) }, attachTo: document.body })

  it('sin pista no se monta; con pista se ve en otras páginas y se oculta mientras el reproductor completo está en pantalla', async () => {
    let wrapper = await mountSuspended(DashboardLayout, { route: '/archivos', slots: { default: () => 'página' } })
    await flush()
    expect(wrapper.find(tray).exists()).toBe(false)
    wrapper.unmount()

    useLongPlayer().open(track, { autoplay: true })
    wrapper = await mountSuspended(DashboardLayout, { route: '/archivos', slots: { default: () => 'página' } })
    await vi.waitUntil(() => wrapper.find(tray).exists(), { timeout: 5000 })
    wrapper.unmount()

    clearNuxtData()
    mockApi('GET', `/api/soundboard/sonidos/${ID}`, detail)
    wrapper = await soundPage()
    await vi.waitUntil(() => wrapper.find('button[aria-label="Pausar Prédica del domingo"]').exists(), { timeout: 5000 })
    await flush(10)
    expect(wrapper.find(tray).exists()).toBe(false)
    wrapper.unmount()

    // Al salir de la página del sonido la bandeja vuelve.
    wrapper = await mountSuspended(DashboardLayout, { route: '/archivos', slots: { default: () => 'página' } })
    await vi.waitUntil(() => wrapper.find(tray).exists(), { timeout: 5000 })
    wrapper.unmount()
  })

  it.each([404, 500])('si la página del sonido que suena responde %i, la bandeja sigue a la vista y Pausa y Cerrar funcionan', async (status) => {
    clearNuxtData()
    mockApi('GET', `/api/soundboard/sonidos/${ID}`, failWith(status))
    useLongPlayer().open(track, { autoplay: true })
    const wrapper = await soundPage()
    // La página no muestra ningún control de reproducción: la bandeja es lo único que gobierna lo que suena.
    await vi.waitUntil(() => wrapper.find(tray).exists(), { timeout: 5000 })
    await flush(10)
    expect(wrapper.find('input[aria-label="Posición"]').exists()).toBe(false)
    expect(wrapper.find(tray).exists()).toBe(true)

    const pause = wrapper.get('li[data-kind="audio"] button[aria-label="Pausar Prédica del domingo"]')
    ;(pause.element as HTMLElement).focus()
    expect(document.activeElement).toBe(pause.element)
    await pause.trigger('click')
    expect(StubAudio.last!.paused).toBe(true)
    expect(useLongPlayer().status.value).toBe('paused')

    await wrapper.get('button[aria-label="Cerrar el reproductor de Prédica del domingo"]').trigger('click')
    expect(useLongPlayer().track.value).toBeNull()
    wrapper.unmount()
  })

  it('el audio sigue al cambiar de layout (el armazón se desmonta y se vuelve a montar)', async () => {
    useLongPlayer().open(track, { autoplay: true })
    const dashboard = await mountSuspended(DashboardLayout, { route: '/archivos', slots: { default: () => 'página' } })
    await flush()
    dashboard.unmount()
    expect(StubAudio.last!.paused).toBe(false)
    const calendar = await mountSuspended(CalendarLayout, { route: '/calendario', slots: { default: () => 'página' } })
    await vi.waitUntil(() => calendar.find(tray).exists(), { timeout: 5000 })
    expect(StubAudio.last!.paused).toBe(false)
    calendar.unmount()
  })
})
