// Bandeja del reproductor en segundo plano: sin pista no hay nada; con pista muestra nombre (enlace a su página), avance y
// tiempo, reproducir / pausar, «Abrir» y «Cerrar» (lo detiene y la quita); es la bandeja de más arriba de la pila (sobre
// la barra flotante y las bandejas de YouTube y Canciones) y publica `--audio-tray-h`. En el armazón se ve en cualquier
// página salvo la del sonido, y el audio sigue aunque el armazón se desmonte (cambio de layout).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import type { Me } from '#shared/types/api'
import SoundMiniPlayer from '~/components/soundboard/SoundMiniPlayer.vue'
import DashboardLayout from '~/layouts/dashboard.vue'
import CalendarLayout from '~/layouts/calendar.vue'
import { closeLongPlayer, useLongPlayer } from '~/composables/useLongPlayer'
import { flush, mockApi } from './helpers/api'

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
  closeLongPlayer()
  vi.unstubAllGlobals()
})

describe('SoundMiniPlayer', () => {
  it('sin pista no muestra nada ni publica su alto', async () => {
    const wrapper = await mountSuspended(SoundMiniPlayer)
    expect(wrapper.find('section').exists()).toBe(false)
    wrapper.unmount()
  })

  it('muestra la pista, reproduce y pausa, abre su página y «Cerrar» la detiene', async () => {
    useLongPlayer().open(track, { autoplay: true })
    const wrapper = await mountSuspended(SoundMiniPlayer)
    await flush()
    const section = wrapper.get('section')
    expect(section.get('h2').text()).toBe('Reproductor en segundo plano')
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
    const wrapper = await mountSuspended(SoundMiniPlayer)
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
    const wrapper = await mountSuspended(SoundMiniPlayer)
    await flush()
    expect(wrapper.text()).toContain('No pudimos reproducir el audio.')
    await wrapper.get('button[aria-label="Volver a cargar Prédica del domingo"]').trigger('click')
    expect(useLongPlayer().status.value).toBe('playing')
    wrapper.unmount()
  })
})

describe('el armazón y la bandeja', () => {
  const tray = '[aria-label="Avance de Prédica del domingo"]'

  it('sin pista no se monta; con pista se ve en otras páginas, no en la del sonido', async () => {
    let wrapper = await mountSuspended(DashboardLayout, { route: '/archivos', slots: { default: () => 'página' } })
    await flush()
    expect(wrapper.find(tray).exists()).toBe(false)
    wrapper.unmount()

    useLongPlayer().open(track, { autoplay: true })
    wrapper = await mountSuspended(DashboardLayout, { route: '/archivos', slots: { default: () => 'página' } })
    await vi.waitUntil(() => wrapper.find(tray).exists(), { timeout: 5000 })
    wrapper.unmount()

    wrapper = await mountSuspended(DashboardLayout, { route: `/soundboard/${ID}`, slots: { default: () => 'página' } })
    await flush(10)
    expect(wrapper.find(tray).exists()).toBe(false)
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
