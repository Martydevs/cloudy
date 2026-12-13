// Reproductor del panel de sonidos con howler simulado: una instancia por sonido, varios a la vez, pausa / reanudar /
// detener globales, «nada que reanudar», volumen recordado en el navegador, error con reintento, precarga con presupuesto
// y que al desmontar la página todo se detenga y se libere.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { SOUND_PRELOAD_BUDGET_MS } from '#shared/constants/soundboard'
import type { PlayableSound } from '~/composables/useSoundPlayer'
import { stopSoundEffects } from '~/composables/useSoundPlayer'

const fake = vi.hoisted(() => {
  type Options = Record<string, ((...args: unknown[]) => void) | unknown>
  const howls: FakeHowl[] = []
  class FakeHowl {
    options: Options
    loadState: 'unloaded' | 'loading' | 'loaded' = 'unloaded'
    sounds = new Map<number, { playing: boolean, seek: number }>()
    queue: (() => void)[] = []
    nextId = 1
    unloaded = false
    /** Veces que empezó la descarga (la petición del audio). */
    loads = 0
    constructor(options: Options) {
      this.options = options
      if (options.preload) this.load()
      howls.push(this)
    }

    /** Como howler: empieza la descarga sin mirar si ya había una en curso. */
    load() {
      this.loads++
      this.loadState = 'loading'
    }

    private emit(name: string, ...args: unknown[]) {
      (this.options[name] as ((...a: unknown[]) => void) | undefined)?.(...args)
    }

    get src() {
      return (this.options.src as string[])[0]
    }

    state() {
      return this.loadState
    }

    /** La descarga y decodificación terminaron: corre lo que esperaba. */
    finishLoad() {
      // Sin `preload` ni `load()` howler nunca pide el audio: un `play()` solo se queda en su cola.
      if (this.loadState !== 'loading') throw new Error('La descarga nunca empezó')
      this.loadState = 'loaded'
      this.emit('onload')
      for (const run of this.queue.splice(0)) run()
    }

    failLoad() {
      if (this.loadState !== 'loading') throw new Error('La descarga nunca empezó')
      this.loadState = 'unloaded'
      this.emit('onloaderror', 0, 'x')
    }

    play(id?: number) {
      const sid = id ?? this.nextId++
      const run = () => {
        this.sounds.set(sid, { playing: true, seek: this.sounds.get(sid)?.seek ?? 0 })
        this.emit('onplay', sid)
      }
      // Como howler (`howler.core.js`, `play`): sin cargar solo encola; la descarga no empieza por esto.
      if (this.loadState !== 'loaded') this.queue.push(run)
      else run()
      return sid
    }

    pause(id: number) {
      const sound = this.sounds.get(id)
      if (sound) sound.playing = false
    }

    stop(id: number) {
      if (this.loadState !== 'loaded') {
        this.queue.push(() => this.stop(id))
        return
      }
      this.sounds.set(id, { playing: false, seek: 0 })
      this.emit('onstop', id)
    }

    seek(id: number) {
      return this.sounds.get(id)?.seek ?? 0
    }

    /** Avanza o termina un sonido. */
    advance(id: number, seconds: number) {
      this.sounds.get(id)!.seek = seconds
    }

    end(id: number) {
      this.sounds.set(id, { playing: false, seek: 0 })
      this.emit('onend', id)
    }

    unload() {
      this.unloaded = true
    }

    /** Un evento que llega tarde (de una carga o reproducción que empezó antes de liberar el sonido). */
    emitLate(name: string, ...args: unknown[]) {
      this.emit(name, ...args)
    }
  }
  return { howls, FakeHowl, Howler: { volume: vi.fn() } }
})

vi.mock('howler', () => ({ Howl: fake.FakeHowl, Howler: fake.Howler }))

const sound = (id: string, durationMs = 4000): PlayableSound => ({ id, name: `Sonido ${id}`, fileId: `file-${id}`, extension: 'mp3', durationMs })
const howlOf = (id: string) => fake.howls.find(howl => howl.src === `/api/files/file-${id}/content`)!
/** Deja correr las promesas (carga dinámica de howler) y los watchers. */
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0))
  await nextTick()
}

let player: ReturnType<typeof useSoundPlayer>

beforeEach(() => {
  fake.howls.length = 0
  fake.Howler.volume.mockClear()
  localStorage.clear()
  player = useSoundPlayer()
  player.dispose()
})

afterEach(() => {
  player.dispose()
})

describe('reproducir', () => {
  it('carga al primer toque, muestra «cargando» y suena al terminar de cargar, con el formato de la extensión', async () => {
    await player.toggle(sound('a'))
    const howl = howlOf('a')
    expect(howl.options).toMatchObject({ html5: false, preload: false, format: ['mp3'] })
    expect(player.statusOf('a')).toBe('loading')
    howl.finishLoad()
    expect(player.statusOf('a')).toBe('playing')
    expect(player.state.value.announcement).toBe('Reproduciendo Sonido a')
  })

  it('el mismo botón pausa y reanuda la misma instancia; dos sonidos suenan a la vez', async () => {
    await player.toggle(sound('a'))
    howlOf('a').finishLoad()
    await player.toggle(sound('b'))
    howlOf('b').finishLoad()
    expect([player.statusOf('a'), player.statusOf('b')]).toEqual(['playing', 'playing'])

    await player.toggle(sound('a'))
    expect(player.statusOf('a')).toBe('paused')
    await player.toggle(sound('a'))
    expect(player.statusOf('a')).toBe('playing')
    // Una sola instancia: reanudar no crea otra.
    expect([...howlOf('a').sounds.keys()]).toEqual([1])
  })

  it('al terminar vuelve a reposo, listo para sonar otra vez', async () => {
    await player.toggle(sound('a'))
    const howl = howlOf('a')
    howl.finishLoad()
    howl.end(1)
    expect(player.statusOf('a')).toBe('idle')
    expect(player.anyActive.value).toBe(false)
    await player.toggle(sound('a'))
    expect(player.statusOf('a')).toBe('playing')
  })

  it('tocar mientras carga cancela: al terminar de cargar no suena, y el siguiente toque suena sin otra descarga', async () => {
    await player.toggle(sound('a'))
    await player.toggle(sound('a'))
    expect(player.statusOf('a')).toBe('idle')
    const howl = howlOf('a')
    howl.finishLoad()
    expect(player.statusOf('a')).toBe('idle')
    expect(howl.sounds.size).toBe(0)
    expect(player.state.value.announcement).toBe('')

    await player.toggle(sound('a'))
    expect(player.statusOf('a')).toBe('playing')
    expect(howl.loads).toBe(1)
  })

  it('volver a tocar un sonido que sigue cargando no repite la descarga', async () => {
    await player.toggle(sound('a'))
    await player.toggle(sound('a'))
    await player.toggle(sound('a'))
    const howl = howlOf('a')
    expect(howl.loads).toBe(1)
    expect(player.statusOf('a')).toBe('loading')
    howl.finishLoad()
    expect(player.statusOf('a')).toBe('playing')
    expect([...howl.sounds.keys()]).toEqual([1])
  })

  it('el avance se lee de howler mientras suena', async () => {
    await player.toggle(sound('a'))
    const howl = howlOf('a')
    howl.finishLoad()
    howl.advance(1, 3.2)
    await vi.waitFor(() => expect(player.positionOf('a')).toBe(3200))
  })
})

describe('controles globales', () => {
  async function playing(...ids: string[]) {
    for (const id of ids) {
      await player.toggle(sound(id))
      howlOf(id).finishLoad()
    }
  }

  it('Pausa congela todo lo que suena y Reproducir reanuda solo eso', async () => {
    await playing('a', 'b', 'c')
    await player.toggle(sound('c'))
    await player.pauseAll()
    expect(['a', 'b', 'c'].map(player.statusOf)).toEqual(['paused', 'paused', 'paused'])
    expect([...player.state.value.pausedByGlobal].sort()).toEqual(['a', 'b'])
    expect(player.canResume.value).toBe(true)

    await player.resumeAll()
    expect(['a', 'b', 'c'].map(player.statusOf)).toEqual(['playing', 'playing', 'paused'])
    expect(player.canResume.value).toBe(false)
  })

  it('sin nada en pausa, Reproducir no empieza nada', async () => {
    await playing('a')
    howlOf('a').end(1)
    expect(player.canResume.value).toBe(false)
    await player.resumeAll()
    expect(player.statusOf('a')).toBe('idle')
  })

  it('Detener silencia lo que suena y lo que está en pausa y vuelve todo a reposo', async () => {
    await playing('a', 'b')
    await player.pauseAll()
    await playing('c')
    await player.stopAll()
    expect(['a', 'b', 'c'].map(player.statusOf)).toEqual(['idle', 'idle', 'idle'])
    expect(player.canResume.value).toBe(false)
    expect(player.anyActive.value).toBe(false)
    expect(player.state.value.announcement).toBe('Se detuvieron todos los sonidos')
  })

  it('un sonido que termina o se borra deja la lista de pausados', async () => {
    await playing('a', 'b')
    await player.pauseAll()
    player.forget(['a'])
    await settle()
    expect(player.state.value.pausedByGlobal).toEqual(['a'])
    expect(howlOf('b').unloaded).toBe(true)
  })
})

describe('volumen', () => {
  it('se aplica a howler y se recuerda en el navegador', async () => {
    await player.toggle(sound('a'))
    await settle()
    expect(fake.Howler.volume).toHaveBeenLastCalledWith(0.7)
    player.volume.value = 0.4
    await settle()
    expect(fake.Howler.volume).toHaveBeenLastCalledWith(0.4)
    expect(localStorage.getItem('soundboard-volume')).toBe('0.4')

    const Probe = defineComponent({ setup: () => ({ volume: useSoundPlayer().volume }), render: () => h('div') })
    const wrapper = await mountSuspended(Probe)
    await settle()
    expect((wrapper.vm as unknown as { volume: number }).volume).toBe(0.4)
  })
})

describe('errores', () => {
  it('si el audio no carga, la tarjeta queda en error, la página puede refrescar la lista y el reintento vuelve a cargarlo', async () => {
    const refresh = vi.fn()
    player.onLoadError(refresh)
    await player.toggle(sound('a'))
    howlOf('a').failLoad()
    expect(player.statusOf('a')).toBe('error')
    expect(refresh).toHaveBeenCalledTimes(1)

    await player.toggle(sound('b'))
    howlOf('b').finishLoad()
    expect(player.statusOf('b')).toBe('playing')

    await player.retry(sound('a'))
    const retried = fake.howls.filter(howl => howl.src === '/api/files/file-a/content')
    expect(retried).toHaveLength(2)
    expect(retried[0]!.unloaded).toBe(true)
    retried[1]!.finishLoad()
    expect(player.statusOf('a')).toBe('playing')
    player.onLoadError(null)
  })
})

describe('precarga', () => {
  it('precarga en el orden dado hasta el presupuesto y salta lo que no cabe', () => {
    expect(SOUND_PRELOAD_BUDGET_MS).toBe(180_000)
    const order = [sound('fav', 30_000), sound('a', 30_000), sound('b', 30_000), sound('c', 30_000), sound('d', 30_000), sound('x', 30_000), sound('y', 10_000), sound('fav', 30_000)]
    player.preload(order)
    return settle().then(() => {
      expect(fake.howls.map(howl => [howl.src, howl.options.preload])).toEqual([
        ['/api/files/file-fav/content', true],
        ['/api/files/file-a/content', true],
        ['/api/files/file-b/content', true],
        ['/api/files/file-c/content', true],
        ['/api/files/file-d/content', true],
        ['/api/files/file-x/content', true],
      ])
      // Lo ya precargado cuenta: no queda presupuesto para otro de 6 s.
      player.preload([sound('z', 6_000)])
      return settle()
    }).then(() => expect(fake.howls).toHaveLength(6))
  })

  it('con el presupuesto agotado, el primer toque de un sonido sin precargar pide su audio y suena una sola vez', async () => {
    player.preload(Array.from({ length: 6 }, (_, i) => sound(`p${i}`, 30_000)))
    player.preload([sound('frio', 4000)])
    await settle()
    expect(fake.howls).toHaveLength(6)

    await player.toggle(sound('frio', 4000))
    const howl = howlOf('frio')
    expect(howl.options.preload).toBe(false)
    expect(howl.loads).toBe(1)
    expect(player.statusOf('frio')).toBe('loading')
    howl.finishLoad()
    expect(player.statusOf('frio')).toBe('playing')
    expect([...howl.sounds.keys()]).toEqual([1])
    expect(howl.queue).toHaveLength(0)
  })

  it('un sonido precargado que aún descarga suena al terminar, sin pedirlo otra vez', async () => {
    player.preload([sound('pre', 4000)])
    await settle()
    const howl = howlOf('pre')
    await player.toggle(sound('pre', 4000))
    expect(howl.loads).toBe(1)
    howl.finishLoad()
    expect(player.statusOf('pre')).toBe('playing')
  })

  it('un sonido largo (más de 30 s) nunca se precarga ni suena desde su tarjeta', async () => {
    player.preload([sound('largo', 30_001), sound('corto', 30_000)])
    await player.toggle(sound('otro-largo', 5_400_000))
    await settle()
    expect(fake.howls.map(howl => howl.src)).toEqual(['/api/files/file-corto/content'])
    expect(player.statusOf('otro-largo')).toBe('idle')
  })
})

describe('fuera del panel', () => {
  it('lo que suena o está en pausa sigue al salir; solo se suelta la precarga en reposo', async () => {
    player.setBoardShown(true)
    player.preload([sound('pre', 2000)])
    await player.toggle(sound('a'))
    howlOf('a').finishLoad()
    await player.toggle(sound('b'))
    howlOf('b').finishLoad()
    await player.toggle(sound('b'))
    expect([player.statusOf('a'), player.statusOf('b')]).toEqual(['playing', 'paused'])
    // Lo que hace la página al desmontarse.
    player.setBoardShown(false)
    player.releaseIdle()
    await settle()
    expect(howlOf('pre').unloaded).toBe(true)
    expect([howlOf('a').unloaded, howlOf('b').unloaded]).toEqual([false, false])
    expect([player.statusOf('a'), player.statusOf('b')]).toEqual(['playing', 'paused'])
    expect(player.boardShown.value).toBe(false)
    // La bandeja tiene el nombre de cada uno sin la lista del panel.
    expect(Object.values(player.state.value.sounds).map(item => item.name).sort()).toEqual(['Sonido a', 'Sonido b'])
  })

  it('una precarga que falló sin tocarla se suelta al salir; un error al tocarlo sigue para la bandeja', async () => {
    player.setBoardShown(true)
    player.preload([sound('pre', 2000)])
    await settle()
    howlOf('pre').failLoad()
    await player.toggle(sound('a'))
    howlOf('a').failLoad()
    expect([player.statusOf('pre'), player.statusOf('a')]).toEqual(['error', 'error'])
    player.setBoardShown(false)
    player.releaseIdle()
    await settle()
    expect(player.statusOf('pre')).toBe('idle')
    expect(howlOf('pre').unloaded).toBe(true)
    expect(player.statusOf('a')).toBe('error')
    expect(howlOf('a').unloaded).toBe(false)
  })

  it('«Detener» de un efecto lo silencia sin tocar a los demás y lo quita de la lista', async () => {
    await player.toggle(sound('a'))
    howlOf('a').finishLoad()
    await player.toggle(sound('b'))
    howlOf('b').finishLoad()
    await player.stop('a')
    expect([player.statusOf('a'), player.statusOf('b')]).toEqual(['idle', 'playing'])
    expect(Object.keys(player.state.value.sounds)).toEqual(['b'])
  })

  it('un efecto que termina deja la lista sin interrumpir a los demás', async () => {
    await player.toggle(sound('a'))
    howlOf('a').finishLoad()
    await player.toggle(sound('b'))
    howlOf('b').finishLoad()
    howlOf('a').end(1)
    expect([player.statusOf('a'), player.statusOf('b')]).toEqual(['idle', 'playing'])
    expect(Object.keys(player.state.value.sounds)).toEqual(['b'])
  })
})

describe('al cerrar sesión', () => {
  it('se detiene y libera todo', async () => {
    await player.toggle(sound('a'))
    howlOf('a').finishLoad()
    stopSoundEffects()
    await settle()
    expect(howlOf('a').unloaded).toBe(true)
    expect(player.statusOf('a')).toBe('idle')
    expect(player.state.value.sounds).toEqual({})
  })

  it('un sonido que terminaba de cargar después no suena ni vuelve a aparecer', async () => {
    await player.toggle(sound('a'))
    expect(player.statusOf('a')).toBe('loading')
    stopSoundEffects()
    await settle()
    howlOf('a').emitLate('onload')
    howlOf('a').emitLate('onplay', 1)
    expect(player.statusOf('a')).toBe('idle')
    expect(player.state.value.status).toEqual({})
  })

  // Regresión (revisión): el reintento esperaba a liberar el sonido y después creaba otro, ya sin sesión.
  it('un reintento en curso no vuelve a cargar ni a sonar si la sesión se cerró mientras tanto', async () => {
    await player.toggle(sound('a'))
    howlOf('a').failLoad()
    const pending = player.retry(sound('a'))
    stopSoundEffects()
    await pending
    await settle()
    expect(fake.howls.filter(howl => howl.src === '/api/files/file-a/content')).toHaveLength(1)
    expect(player.state.value.status).toEqual({})
  })

  it('un toque que esperaba al motor de audio no suena si la sesión se cerró mientras tanto', async () => {
    const pending = player.toggle(sound('a'))
    stopSoundEffects()
    await pending
    await settle()
    expect(player.statusOf('a')).toBe('idle')
    expect(howlOf('a').queue).toHaveLength(0)
    expect(howlOf('a').loads).toBe(0)
  })
})
