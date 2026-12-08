// Página de un sonido (`/soundboard/<id>`): cuatro estados (cargando, error con reintento, «ya no está» —también con un id
// que no es UUID, sin llamar a la API— y el contenido), datos del archivo, el reproductor (abre la pista al tocar
// «Reproducir», espera mientras suena otro, mueve la posición y salta 15 s) y las acciones: volver, descargar, agregar a
// un pack y reproducir en segundo plano (suena, avisa y vuelve al panel).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import type { VueWrapper } from '@vue/test-utils'
import type { SoundDetail } from '#shared/types/api'
import SoundPage from '~/pages/soundboard/[id].vue'
import { closeLongPlayer, useLongPlayer } from '~/composables/useLongPlayer'
import { calls, failWith, flush, mockApi, resetCalls } from './helpers/api'
import { pack, setMe, sound, toasts } from './soundboard-fixtures'

const { navigateToMock } = vi.hoisted(() => ({ navigateToMock: vi.fn() }))
mockNuxtImport('navigateTo', () => navigateToMock)

const ID = '0b6c3c1e-9a43-4d55-8a3e-1f2d3c4b5a69'
const OTHER = '1c7d4d2f-0b54-4e66-9b4f-2a3e4d5c6b70'

class StubAudio extends EventTarget {
  static last: StubAudio | null = null
  /** `delayed`: `play()` se acepta pero el sonido no empieza hasta que la prueba despacha `playing`; `rejected`: el navegador se niega. */
  static mode: 'ok' | 'delayed' | 'rejected' = 'ok'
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

  get src() {
    return this.attrs.get('src') ?? ''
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
    if (StubAudio.mode === 'rejected') return Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' }))
    this.paused = false
    this.dispatchEvent(new Event('play'))
    if (StubAudio.mode === 'delayed') return Promise.resolve()
    this.dispatchEvent(new Event('playing'))
    return Promise.resolve()
  }

  pause() {
    this.paused = true
    this.dispatchEvent(new Event('pause'))
  }
}

const detail = (changes: Partial<SoundDetail> = {}): SoundDetail => ({
  ...sound({ id: ID, name: 'Prédica del domingo', category: 'Cultos', fileId: 'file-9', durationMs: 5_400_000 }),
  sizeBytes: 188_743_680,
  mimeType: 'audio/mpeg',
  fileName: 'Prédica del domingo.mp3',
  ...changes,
})

let mounted: VueWrapper | null = null

beforeEach(() => {
  clearNuxtData()
  resetCalls()
  navigateToMock.mockReset()
  useToast().toasts.value = []
  setMe('editor')
  vi.stubGlobal('Audio', StubAudio)
  StubAudio.mode = 'ok'
  mockApi('GET', '/api/me', () => useMe().me.value)
  mockApi('GET', `/api/soundboard/sonidos/${ID}`, detail())
  mockApi('GET', '/api/soundboard/packs', { items: [pack()] })
})

afterEach(() => {
  mounted?.unmount()
  mounted = null
  closeLongPlayer()
  vi.unstubAllGlobals()
})

async function mount(id = ID) {
  mounted = await mountSuspended(SoundPage, { route: `/soundboard/${id}`, attachTo: document.body })
  await flush(10)
  return mounted
}

const button = (wrapper: VueWrapper, name: string) => wrapper.get(`button[aria-label="${name}"]`)

describe('/soundboard/<id> — estados', () => {
  it('cargando muestra el esqueleto', async () => {
    let release: () => void = () => {}
    mockApi('GET', `/api/soundboard/sonidos/${ID}`, () => new Promise(resolve => (release = () => resolve(detail()))))
    mounted = await mountSuspended(SoundPage, { route: `/soundboard/${ID}` })
    await flush()
    expect(mounted.find('[aria-busy="true"]').exists()).toBe(true)
    release()
    await flush(10)
    expect(mounted.find('[aria-busy="true"]').exists()).toBe(false)
    expect(mounted.get('h1').text()).toBe('Prédica del domingo')
  })

  it('un sonido que ya no está (404) dice por qué y ofrece volver al panel', async () => {
    mockApi('GET', `/api/soundboard/sonidos/${ID}`, failWith(404))
    const wrapper = await mount()
    expect(wrapper.text()).toContain('Este sonido ya no está en el panel')
    expect(wrapper.text()).toContain('Puede que lo hayan eliminado o que su audio esté en la papelera.')
    const back = wrapper.findAll('a').find(a => a.text() === 'Volver al soundboard')!
    expect(back.attributes('href')).toBe('/soundboard')
  })

  it('un id que no es UUID no llama a la API y muestra el mismo estado', async () => {
    const wrapper = await mount('no-es-un-id')
    expect(wrapper.text()).toContain('Este sonido ya no está en el panel')
    expect(calls.filter(call => call.url.startsWith('/api/soundboard/sonidos'))).toEqual([])
  })

  it('otro error muestra el reintento, que vuelve a pedirlo', async () => {
    mockApi('GET', `/api/soundboard/sonidos/${ID}`, failWith(500))
    const wrapper = await mount()
    expect(wrapper.text()).toContain('No pudimos cargar el sonido.')
    mockApi('GET', `/api/soundboard/sonidos/${ID}`, detail())
    await wrapper.findAll('button').find(b => b.text().includes('Reintentar'))!.trigger('click')
    await flush(10)
    expect(wrapper.get('h1').text()).toBe('Prédica del domingo')
  })
})

describe('/soundboard/<id> — contenido', () => {
  it('muestra los datos del archivo con `h:mm:ss`', async () => {
    const wrapper = await mount()
    const details = wrapper.get('section[aria-labelledby="sound-details"]').text()
    for (const piece of ['Cultos', '1:30:00', 'MP3', 'audio/mpeg', '180 MB', 'Ana']) expect(details).toContain(piece)
    expect(wrapper.get('section[aria-labelledby="sound-details"] time').attributes('datetime')).toBe('2026-12-01T10:00:00.000Z')
  })

  it('«Reproducir» abre la pista por la URL de transmisión; la posición y los saltos mueven el audio', async () => {
    const wrapper = await mount()
    expect((wrapper.get('input[aria-label="Posición"]').element as HTMLInputElement).disabled).toBe(true)
    expect(wrapper.get('input[aria-label="Posición"]').attributes('aria-valuetext')).toBe('0:00:00 de 1:30:00')
    await button(wrapper, 'Reproducir Prédica del domingo').trigger('click')
    await flush()
    expect(StubAudio.last!.src).toBe('/api/files/file-9/content?stream=1')
    expect(useLongPlayer().track.value?.id).toBe(ID)
    expect(wrapper.find('button[aria-label="Pausar Prédica del domingo"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('Sonando')
    expect(wrapper.find('[role="status"]').text()).toBe('Reproduciendo Prédica del domingo')

    // Llegan los metadatos del audio: a partir de aquí los saltos van directo al elemento.
    StubAudio.last!.dispatchEvent(new Event('loadedmetadata'))
    const position = wrapper.get('input[aria-label="Posición"]')
    expect((position.element as HTMLInputElement).disabled).toBe(false)
    ;(position.element as HTMLInputElement).value = '2700000'
    await position.trigger('input')
    expect(position.attributes('aria-valuetext')).toBe('0:45:00 de 1:30:00')
    await position.trigger('change')
    expect(StubAudio.last!.currentTime).toBe(2700)

    await button(wrapper, 'Adelantar 15 segundos').trigger('click')
    expect(StubAudio.last!.currentTime).toBe(2715)
    await button(wrapper, 'Retroceder 15 segundos').trigger('click')
    expect(StubAudio.last!.currentTime).toBe(2700)

    await button(wrapper, 'Pausar Prédica del domingo').trigger('click')
    expect(StubAudio.last!.paused).toBe(true)
    expect(wrapper.text()).toContain('En pausa')
  })

  it('si suena otro sonido lo dice y los controles esperan; «Reproducir» lo reemplaza', async () => {
    useLongPlayer().open({ id: OTHER, name: 'Ensayo', category: 'Coro', fileId: 'file-2', durationMs: 600_000 }, { autoplay: true })
    const wrapper = await mount()
    expect(wrapper.text()).toContain('Ahora suena «Ensayo».')
    expect((wrapper.get('button[aria-label="Adelantar 15 segundos"]').element as HTMLButtonElement).disabled).toBe(true)
    await button(wrapper, 'Reproducir Prédica del domingo').trigger('click')
    await flush()
    expect(useLongPlayer().track.value?.id).toBe(ID)
    expect(StubAudio.last!.src).toBe('/api/files/file-9/content?stream=1')
    expect(wrapper.text()).not.toContain('Ahora suena')
  })

  it('el volumen del reproductor es propio y se aplica al audio', async () => {
    const wrapper = await mount()
    await button(wrapper, 'Reproducir Prédica del domingo').trigger('click')
    const volume = wrapper.get('input[aria-label="Volumen del reproductor"]')
    await volume.setValue('40')
    await flush()
    expect(StubAudio.last!.volume).toBe(0.4)
    expect(volume.attributes('aria-valuetext')).toBe('40 %')
  })
})

describe('/soundboard/<id> — acciones', () => {
  it('volver y descargar son enlaces', async () => {
    const wrapper = await mount()
    const actions = wrapper.get('section[aria-labelledby="sound-actions"]')
    expect(actions.get('h2').text()).toBe('Acciones')
    expect(actions.findAll('a').find(a => a.text() === 'Volver')!.attributes('href')).toBe('/soundboard')
    const download = actions.findAll('a').find(a => a.text() === 'Descargar')!
    expect(download.attributes('href')).toBe('/api/files/file-9/content?download=1')
    expect(download.attributes('download')).toBeDefined()
  })

  it('«Agregar a un pack» abre el diálogo con este sonido y lo agrega', async () => {
    mockApi('POST', '/api/soundboard/packs/k1/sonidos', pack({ soundIds: ['s1', 's4', ID], itemCount: 3 }))
    const wrapper = await mount()
    await wrapper.findAll('button').find(b => b.text() === 'Agregar a un pack')!.trigger('click')
    // El diálogo es un chunk diferido.
    await vi.waitFor(() => expect(wrapper.find('dialog').exists()).toBe(true), { timeout: 5000 })
    await flush(10)
    const dialog = wrapper.get('dialog')
    expect(dialog.get('h2').text()).toBe('Agregar 1 sonido a un pack')
    await dialog.findAll('button').find(b => b.text().includes('Juegos de hoy'))!.trigger('click')
    await flush(10)
    expect(calls.find(call => call.method === 'POST')).toMatchObject({ url: '/api/soundboard/packs/k1/sonidos', body: { soundIds: [ID] } })
  })

  it('«Reproducir en segundo plano» hace sonar el audio, avisa y vuelve al panel', async () => {
    const wrapper = await mount()
    await wrapper.findAll('button').find(b => b.text() === 'Reproducir en segundo plano')!.trigger('click')
    await flush()
    expect(useLongPlayer().track.value?.id).toBe(ID)
    expect(StubAudio.last!.paused).toBe(false)
    expect(toasts()).toContain('Reproduciendo en segundo plano')
    expect(navigateToMock).toHaveBeenCalledWith('/soundboard')

    // Si ya sonaba, no la recarga.
    const audio = StubAudio.last!
    audio.pause()
    await wrapper.findAll('button').find(b => b.text() === 'Reproducir en segundo plano')!.trigger('click')
    expect(StubAudio.last).toBe(audio)
    expect(audio.paused).toBe(false)
  })

  const background = (wrapper: VueWrapper) => wrapper.findAll('button').find(b => b.text() === 'Reproducir en segundo plano')!
  const SUCCESS = 'Reproduciendo en segundo plano'

  it('con un arranque lento confirma una sola vez, y solo cuando el audio ya suena', async () => {
    StubAudio.mode = 'delayed'
    const wrapper = await mount()
    await background(wrapper).trigger('click')
    await flush()
    // El `play()` salió dentro del clic, pero todavía no hay sonido: ni aviso ni vuelta al panel.
    expect(StubAudio.last!.paused).toBe(false)
    expect(toasts()).not.toContain(SUCCESS)
    expect(navigateToMock).not.toHaveBeenCalled()
    expect(background(wrapper).attributes('aria-busy')).toBe('true')
    // Otro clic mientras espera no duplica nada.
    await background(wrapper).trigger('click')

    StubAudio.last!.dispatchEvent(new Event('playing'))
    await flush()
    expect(toasts().filter(text => text === SUCCESS)).toHaveLength(1)
    expect(navigateToMock).toHaveBeenCalledTimes(1)
    expect(navigateToMock).toHaveBeenCalledWith('/soundboard')
  })

  it('si la persona sale de la página antes de que el audio suene, la confirmación tardía no avisa ni la lleva al panel, y el audio sigue', async () => {
    StubAudio.mode = 'delayed'
    const wrapper = await mount()
    await background(wrapper).trigger('click')
    await flush()
    const audio = StubAudio.last!
    expect(background(wrapper).attributes('aria-busy')).toBe('true')

    // La página se desmonta (la persona abrió otra) con la confirmación todavía pendiente.
    wrapper.unmount()
    mounted = null
    navigateToMock.mockClear()
    audio.dispatchEvent(new Event('playing'))
    await flush()
    expect(toasts()).toEqual([])
    expect(navigateToMock).not.toHaveBeenCalled()
    // El audio es del reproductor de toda la app: nadie lo detuvo y ya suena.
    expect(useLongPlayer().track.value?.id).toBe(ID)
    expect(useLongPlayer().status.value).toBe('playing')
    expect(audio.paused).toBe(false)
  })

  it('empezar a navegar a otra página también cancela la confirmación pendiente (un cambio solo de la consulta no)', async () => {
    StubAudio.mode = 'delayed'
    const wrapper = await mount()
    const router = useRouter()
    await background(wrapper).trigger('click')
    await flush()
    const audio = StubAudio.last!

    // El buscador escribe `?buscar=` en la misma página: la confirmación sigue pendiente.
    await router.push({ path: `/soundboard/${ID}`, query: { buscar: 'x' } })
    expect(background(wrapper).attributes('aria-busy')).toBe('true')

    // Otra página: la navegación empieza con esta todavía montada.
    await router.push('/calendario')
    await flush()
    navigateToMock.mockClear()
    audio.dispatchEvent(new Event('playing'))
    await flush()
    expect(toasts()).toEqual([])
    expect(navigateToMock).not.toHaveBeenCalled()
    expect(useLongPlayer().status.value).toBe('playing')
    expect(audio.paused).toBe(false)
  })

  it('si el audio no llega a sonar no anuncia éxito: se queda en la página, con el error y «Reintentar»', async () => {
    StubAudio.mode = 'delayed'
    const wrapper = await mount()
    await background(wrapper).trigger('click')
    // Falla la carga y también la recuperación automática.
    StubAudio.last!.dispatchEvent(new Event('error'))
    StubAudio.last!.dispatchEvent(new Event('error'))
    await flush()
    expect(toasts()).not.toContain(SUCCESS)
    expect(toasts()).toContain('El audio no empezó a sonar. Revisa tu conexión y vuelve a intentarlo.')
    expect(navigateToMock).not.toHaveBeenCalled()
    expect(wrapper.get('[role="alert"]').text()).toContain('Reintentar')
    expect(background(wrapper).attributes('aria-busy')).toBe('false')
  })

  it('si el navegador rechaza el `play()`, tampoco anuncia éxito', async () => {
    StubAudio.mode = 'rejected'
    const wrapper = await mount()
    await background(wrapper).trigger('click')
    await flush()
    expect(toasts()).not.toContain(SUCCESS)
    expect(navigateToMock).not.toHaveBeenCalled()
  })
})
