// Reproductor de sonidos largos con un `<audio>` simulado: reproducir / pausar, saltar y mover la posición (sin pasarse),
// reemplazar la pista, recuperarse una vez de un error y luego mostrarlo, «Reintentar», cerrar, que el audio siga aunque
// se desmonte quien lo abrió, el volumen propio y los controles del sistema (Media Session).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import type { LongTrack } from '~/composables/useLongPlayer'
import { closeLongPlayer, LONG_PLAYER_VOLUME_KEY, streamUrl, useLongPlayer } from '~/composables/useLongPlayer'

const audios: FakeAudio[] = []

class FakeAudio extends EventTarget {
  preload = ''
  volume = 1
  muted = false
  playbackRate = 1
  paused = true
  ended = false
  duration = Number.NaN
  textTracks = [] as unknown[]
  buffered = { length: 0 }
  private time = 0
  private attrs = new Map<string, string>()
  /** `deferred`: el `play()` queda pendiente (el audio aún carga) y la prueba decide cuándo y cómo termina. */
  playResult: 'ok' | 'notAllowed' | 'deferred' = 'ok'
  pendingPlays: { resolve: () => void, reject: (name: string) => void }[] = []
  loads = 0

  constructor() {
    super()
    audios.push(this)
  }

  get currentTime() {
    return this.time
  }

  set currentTime(value: number) {
    this.time = value
    this.dispatchEvent(new Event('timeupdate'))
  }

  get src() {
    return this.attrs.get('src') ?? ''
  }

  set src(value: string) {
    this.attrs.set('src', value)
    // Como el elemento real: una carga nueva empieza desde el principio (y lo avisa si el reloj iba más adelante).
    const moved = this.time !== 0
    this.time = 0
    if (moved) this.dispatchEvent(new Event('timeupdate'))
    this.paused = true
    this.ended = false
    this.loads++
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
    if (this.playResult === 'notAllowed') {
      const error = Object.assign(new Error('no'), { name: 'NotAllowedError' })
      return Promise.reject(error)
    }
    if (this.playResult === 'deferred') {
      this.paused = false
      this.dispatchEvent(new Event('play'))
      return new Promise<void>((resolve, reject) => {
        this.pendingPlays.push({
          resolve: () => {
            this.dispatchEvent(new Event('playing'))
            resolve()
          },
          reject: name => reject(Object.assign(new Error(name), { name })),
        })
      })
    }
    this.paused = false
    this.dispatchEvent(new Event('play'))
    this.dispatchEvent(new Event('playing'))
    return Promise.resolve()
  }

  pause() {
    if (this.paused) return
    this.paused = true
    this.dispatchEvent(new Event('pause'))
  }

  /** Los metadatos llegaron: la duración real. */
  metadata(seconds: number) {
    this.duration = seconds
    this.dispatchEvent(new Event('durationchange'))
    this.dispatchEvent(new Event('loadedmetadata'))
  }

  fail() {
    this.dispatchEvent(new Event('error'))
  }

  finish() {
    this.paused = true
    this.ended = true
    this.dispatchEvent(new Event('pause'))
    this.dispatchEvent(new Event('ended'))
  }

  waiting() {
    this.dispatchEvent(new Event('waiting'))
  }
}

const sermon: LongTrack = { id: 's1', name: 'Prédica', category: 'Cultos', fileId: 'f1', durationMs: 5_400_000 }
const rehearsal: LongTrack = { id: 's2', name: 'Ensayo', category: 'Coro', fileId: 'f2', durationMs: 600_000 }
const jingle: LongTrack = { id: 's3', name: 'Cortina', category: 'Coro', fileId: 'f3', durationMs: 40_000 }
/** Deja correr las promesas pendientes (los `catch` de `play()`). */
const tick = () => new Promise(resolve => setTimeout(resolve))

const handlers = new Map<string, ((details: Record<string, unknown>) => void) | null>()
const session = {
  metadata: null as unknown,
  setActionHandler: vi.fn((action: string, handler: ((details: Record<string, unknown>) => void) | null) => {
    handlers.set(action, handler)
  }),
}

beforeEach(() => {
  audios.length = 0
  handlers.clear()
  session.metadata = null
  localStorage.removeItem(LONG_PLAYER_VOLUME_KEY)
  vi.stubGlobal('Audio', FakeAudio)
  vi.stubGlobal('MediaMetadata', class { constructor(public init: Record<string, string>) {} })
  Object.defineProperty(navigator, 'mediaSession', { value: session, configurable: true })
})

afterEach(() => {
  closeLongPlayer()
  vi.unstubAllGlobals()
})

async function setup() {
  let player!: ReturnType<typeof useLongPlayer>
  const wrapper = await mountSuspended(defineComponent({
    setup() {
      player = useLongPlayer()
      return () => h('div')
    },
  }))
  return { player, wrapper }
}

const el = () => audios.at(-1)!

describe('useLongPlayer', () => {
  it('sin pista no hay nada cargado ni se crea el elemento', async () => {
    const { player } = await setup()
    expect(player.status.value).toBe('idle')
    expect(player.track.value).toBeNull()
    expect(player.durationMs.value).toBe(0)
    player.play()
    player.pause()
    player.seek(1000)
    player.skip(15)
    player.retry()
    expect(audios).toHaveLength(0)
  })

  it('abre por la URL de transmisión, reproduce, pausa y anuncia; la duración real reemplaza a la guardada', async () => {
    const { player } = await setup()
    player.open(sermon)
    expect(el().src).toBe(streamUrl('f1'))
    expect(streamUrl('f1')).toBe('/api/files/f1/content?stream=1')
    expect(el().preload).toBe('metadata')
    expect(player.status.value).toBe('paused')
    expect(player.durationMs.value).toBe(5_400_000)
    el().metadata(5_401.5)
    expect(player.durationMs.value).toBe(5_401_500)

    player.toggle()
    await nextTick()
    expect(player.status.value).toBe('playing')
    expect(player.announcement.value).toBe('Reproduciendo Prédica')

    el().waiting()
    expect(player.status.value).toBe('loading')
    el().dispatchEvent(new Event('playing'))
    expect(player.status.value).toBe('playing')

    player.toggle()
    expect(el().paused).toBe(true)
    expect(player.status.value).toBe('paused')
    expect(player.announcement.value).toBe('Prédica en pausa')
  })

  it('mover la posición y saltar 15 s nunca se pasa del principio ni del final', async () => {
    const { player } = await setup()
    player.open(sermon)
    el().metadata(100)
    player.seek(50_000)
    expect(el().currentTime).toBe(50)
    expect(player.positionMs.value).toBe(50_000)
    player.skip(15)
    expect(el().currentTime).toBe(65)
    player.skip(-15)
    player.skip(-15)
    expect(el().currentTime).toBe(35)
    player.seek(-5)
    expect(el().currentTime).toBe(0)
    player.skip(-15)
    expect(el().currentTime).toBe(0)
    player.seek(999_000)
    expect(el().currentTime).toBe(100)
  })

  it('abrir la misma pista no la recarga; abrir otra la reemplaza y empieza desde cero', async () => {
    const { player } = await setup()
    player.open(sermon, { autoplay: true })
    expect(el().loads).toBe(1)
    player.open(sermon)
    expect(el().loads).toBe(1)
    expect(player.status.value).toBe('playing')

    player.open(rehearsal, { autoplay: false })
    expect(audios).toHaveLength(1)
    expect(el().loads).toBe(2)
    expect(el().src).toBe(streamUrl('f2'))
    expect(player.track.value?.id).toBe('s2')
    expect(player.isCurrent('s2')).toBe(true)
    expect(player.isCurrent('s1')).toBe(false)
    expect(player.status.value).toBe('paused')
  })

  it('al terminar vuelve a pausa; si el navegador no deja reproducir, también', async () => {
    const { player } = await setup()
    player.open(sermon, { autoplay: true })
    el().finish()
    expect(player.status.value).toBe('paused')

    el().playResult = 'notAllowed'
    player.play()
    expect(player.status.value).toBe('loading')
    await new Promise(resolve => setTimeout(resolve))
    expect(player.status.value).toBe('paused')
  })

  it('un error se recupera solo una vez (mismo punto, sigue sonando); el segundo muestra el error y «Reintentar» vuelve a pedirlo', async () => {
    const { player } = await setup()
    player.open(sermon, { autoplay: true })
    el().metadata(5_400)
    player.seek(1_200_000)
    el().fail()
    expect(el().loads).toBe(2)
    expect(player.status.value).toBe('playing')
    el().metadata(5_400)
    expect(el().currentTime).toBe(1200)

    el().fail()
    expect(el().loads).toBe(2)
    expect(player.status.value).toBe('error')
    expect(player.announcement.value).toContain('Reintentar')

    player.retry()
    expect(el().loads).toBe(3)
    expect(player.status.value).toBe('playing')
    el().metadata(5_400)
    expect(el().currentTime).toBe(1200)
    // Tras «Reintentar» hay otra recuperación automática.
    el().fail()
    expect(el().loads).toBe(4)
  })

  it('un salto pendiente de una carga fallida no pasa a la pista que se abre después', async () => {
    const { player } = await setup()
    player.open(sermon, { autoplay: true })
    el().metadata(5_400)
    player.seek(1_200_000)
    // La recuperación (que saltaría a 20:00) también falla, sin llegar a los metadatos.
    el().fail()
    el().fail()
    expect(player.status.value).toBe('error')

    player.open(rehearsal, { autoplay: true })
    el().metadata(600)
    expect(el().currentTime).toBe(0)
  })

  it('el rechazo tardío del intento que falló no desarma la recuperación: sigue «sonando» y Pausa funciona', async () => {
    const { player } = await setup()
    player.open(sermon)
    el().metadata(5_400)
    player.seek(1_200_000)
    // El `play()` queda pendiente (cargando) cuando la fuente falla.
    el().playResult = 'deferred'
    player.play()
    // El evento `play` (la intención) todavía no es sonido.
    expect(player.status.value).toBe('loading')
    el().playResult = 'ok'
    el().fail()
    expect(el().loads).toBe(2)
    expect(player.status.value).toBe('playing')

    // El navegador rechaza después la promesa del intento anterior (`NotSupportedError`: su fuente falló).
    el().pendingPlays[0]!.reject('NotSupportedError')
    await tick()
    expect(player.status.value).toBe('playing')

    player.toggle()
    expect(el().paused).toBe(true)
    expect(player.status.value).toBe('paused')
  })

  it('el rechazo del intento en curso sí cuenta (el navegador no dejó reproducir)', async () => {
    const { player } = await setup()
    player.open(sermon)
    el().playResult = 'deferred'
    player.play()
    el().pendingPlays[0]!.reject('NotAllowedError')
    await tick()
    expect(player.status.value).toBe('paused')
  })

  it('si la recuperación falla antes de los metadatos, «Reintentar» retoma en 20:00 aunque el reloj del audio ya esté en cero', async () => {
    const { player } = await setup()
    player.open(sermon, { autoplay: true })
    el().metadata(5_400)
    player.seek(1_200_000)
    el().fail()
    // La carga de la recuperación puso el reloj en cero y falla sin llegar a los metadatos.
    expect(el().currentTime).toBe(0)
    el().fail()
    expect(player.status.value).toBe('error')
    expect(player.positionMs.value).toBe(1_200_000)

    player.retry()
    expect(el().loads).toBe(3)
    expect(player.positionMs.value).toBe(1_200_000)
    el().metadata(5_400)
    expect(el().currentTime).toBe(1200)
    expect(player.status.value).toBe('playing')

    // Y otra vez, ahora fallando dos cargas seguidas tras el reintento.
    el().fail()
    el().fail()
    player.retry()
    el().metadata(5_400)
    expect(el().currentTime).toBe(1200)
  })

  it('al cambiar de pista, la duración y el tope para saltar son los de la nueva aunque sus metadatos tarden', async () => {
    const { player } = await setup()
    player.open(jingle, { autoplay: true })
    el().metadata(40)
    expect(player.durationMs.value).toBe(40_000)

    player.open(sermon, { autoplay: true })
    // Sin metadatos de la pista nueva: vale su duración guardada, no los 40 s de la anterior.
    expect(player.durationMs.value).toBe(5_400_000)
    expect(player.positionMs.value).toBe(0)
    player.seek(1_200_000)
    expect(player.positionMs.value).toBe(1_200_000)
    player.skip(15)
    expect(player.positionMs.value).toBe(1_215_000)

    el().metadata(5_401)
    expect(el().currentTime).toBe(1215)
    expect(player.durationMs.value).toBe(5_401_000)
    expect(player.positionMs.value).toBe(1_215_000)
  })

  it('con error, reproducir es reintentar', async () => {
    const { player } = await setup()
    player.open(sermon)
    el().fail()
    el().fail()
    expect(player.status.value).toBe('error')
    player.toggle()
    expect(el().loads).toBe(3)
    expect(player.status.value).toBe('playing')
  })

  it('sigue sonando aunque se desmonte el componente que lo abrió; «Cerrar» lo detiene y lo suelta', async () => {
    const { player, wrapper } = await setup()
    player.open(sermon, { autoplay: true })
    wrapper.unmount()
    expect(el().paused).toBe(false)
    el().waiting()
    el().dispatchEvent(new Event('playing'))

    const again = (await setup()).player
    expect(again.track.value?.id).toBe('s1')
    expect(again.status.value).toBe('playing')

    again.close()
    expect(el().paused).toBe(true)
    expect(el().getAttribute('src')).toBeNull()
    expect(again.track.value).toBeNull()
    expect(again.status.value).toBe('idle')
    // Un error después de cerrar no hace nada.
    el().fail()
    expect(again.status.value).toBe('idle')
  })

  it('el volumen es propio y se recuerda; el guardado se aplica al crear el elemento', async () => {
    localStorage.setItem(LONG_PLAYER_VOLUME_KEY, '0.4')
    const { player } = await setup()
    player.open(sermon)
    expect(el().volume).toBe(0.4)
    player.volume.value = 0.25
    await nextTick()
    expect(el().volume).toBe(0.25)
    player.close()
    localStorage.setItem(LONG_PLAYER_VOLUME_KEY, 'basura')
    player.open(rehearsal)
    expect(el().volume).toBe(1)
  })

  it('publica el nombre en los controles del sistema y responde a ellos; al cerrar los quita', async () => {
    const { player } = await setup()
    player.open(sermon)
    expect((session.metadata as { init: Record<string, string> }).init).toEqual({ title: 'Prédica', artist: 'Cloudy', album: 'Cultos' })
    el().metadata(5_400)
    handlers.get('play')!({})
    expect(player.status.value).toBe('playing')
    handlers.get('seekforward')!({})
    expect(el().currentTime).toBe(15)
    handlers.get('seekforward')!({ seekOffset: 30 })
    expect(el().currentTime).toBe(45)
    handlers.get('seekbackward')!({})
    expect(el().currentTime).toBe(30)
    handlers.get('seekto')!({ seekTime: 600 })
    expect(el().currentTime).toBe(600)
    handlers.get('seekto')!({})
    expect(el().currentTime).toBe(600)
    handlers.get('pause')!({})
    expect(player.status.value).toBe('paused')
    handlers.get('stop')!({})
    expect(player.track.value).toBeNull()
    expect(session.metadata).toBeNull()
    expect(handlers.get('play')).toBeNull()
  })
})
