// Reproductor del panel de sonidos. El estado que ve la interfaz (qué suena, qué está en pausa, el avance y qué falló)
// vive en `useState('soundboard-player')`; los sonidos de howler (`SoundHandle`, no serializables) van en un mapa del
// módulo. Cada sonido tiene una sola instancia (tocar otra vez pausa o reanuda) y varios suenan a la vez. Los controles
// globales actúan sobre todo: «Pausa» congela lo que suena y lo recuerda, «Reproducir» reanuda solo eso, «Detener» lo
// silencia y vuelve todo al principio. El volumen global se recuerda en el navegador. Salir de la página lo detiene y
// libera todo (`dispose`). Los sonidos «largos» (más de 30 s) no pasan por aquí: decodificarlos enteros costaría cientos
// de MB; se escuchan en su página con `useLongPlayer`, que los transmite.
import { SOUND_DEFAULT_VOLUME, SOUND_PRELOAD_BUDGET_MS } from '#shared/constants/soundboard'
import { isLongSound } from '#shared/validation/soundboard'
import type { Sound } from '#shared/types/api'
import type { SoundHandle } from '~/utils/sound-engine'
import { createSound, setMasterVolume } from '~/utils/sound-engine'

export type SoundPlayStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error'

export interface SoundPlayerState {
  /** Solo los sonidos que no están en reposo. */
  status: Record<string, SoundPlayStatus>
  /** Milisegundos transcurridos de lo que suena o está en pausa. */
  position: Record<string, number>
  /** Lo que congeló la «Pausa» global, para que «Reproducir» reanude solo eso. */
  pausedByGlobal: string[]
  /** Texto de la región en vivo («Reproduciendo Fanfarria»). */
  announcement: string
}

export type PlayableSound = Pick<Sound, 'id' | 'name' | 'fileId' | 'extension' | 'durationMs'>

interface Entry {
  sound: PlayableSound
  /** Se resuelve cuando howler terminó de cargar el módulo y creó el sonido. */
  handle: Promise<SoundHandle>
  /** El mismo sonido ya creado (para leer el avance en cada cuadro sin esperar). */
  ready: SoundHandle | null
  preloaded: boolean
}

const entries = new Map<string, Entry>()
/** Al fallar la carga de un audio (p. ej. alguien mandó el archivo a la papelera), la página vuelve a pedir la lista. */
let loadErrorListener: (() => void) | null = null

const emptyState = (): SoundPlayerState => ({ status: {}, position: {}, pausedByGlobal: [], announcement: '' })

/** `owner`: quien lo usa es la página; al desmontarse se detiene y libera todo. */
export function useSoundPlayer(options: { owner?: boolean } = {}) {
  const state = useState<SoundPlayerState>('soundboard-player', emptyState)
  // `initOnMounted`: el HTML del servidor y el primer render del navegador muestran lo mismo; después se lee lo guardado.
  const volume = useLocalStorage('soundboard-volume', SOUND_DEFAULT_VOLUME, { initOnMounted: true })
  const m = messages.soundboard.player

  const statusOf = (id: string): SoundPlayStatus => state.value.status[id] ?? 'idle'
  const positionOf = (id: string): number => state.value.position[id] ?? 0

  function setStatus(id: string, status: SoundPlayStatus) {
    const next = { ...state.value.status }
    if (status === 'idle') delete next[id]
    else next[id] = status
    state.value.status = next
    if (status === 'idle' || status === 'error' || status === 'loading') {
      const position = { ...state.value.position }
      delete position[id]
      state.value.position = position
    }
    if (status !== 'paused') state.value.pausedByGlobal = state.value.pausedByGlobal.filter(item => item !== id)
  }

  const playingIds = computed(() => Object.keys(state.value.status).filter(id => state.value.status[id] === 'playing'))
  const anyPlaying = computed(() => playingIds.value.length > 0)
  const anyActive = computed(() => Object.values(state.value.status).some(status => status === 'playing' || status === 'paused' || status === 'loading'))
  const canResume = computed(() => state.value.pausedByGlobal.length > 0)

  // El avance se lee de howler en cada cuadro, pero solo mientras algo suena.
  const progress = useRafFn(() => {
    const next = { ...state.value.position }
    for (const id of playingIds.value) {
      const handle = entries.get(id)?.ready
      if (handle) next[id] = Math.round(handle.position() * 1000)
    }
    state.value.position = next
  }, { immediate: false })
  watch(anyPlaying, playing => (playing ? progress.resume() : progress.pause()))

  // El volumen es de howler entero: se aplica al crear cada sonido y cada vez que cambia.
  watch(volume, (value) => {
    if (entries.size > 0) setMasterVolume(value)
  })

  function ensure(sound: PlayableSound, preload: boolean): Entry {
    const known = entries.get(sound.id)
    if (known) return known
    const entry: Entry = {
      sound,
      ready: null,
      preloaded: preload,
      handle: createSound(`/api/files/${sound.fileId}/content`, sound.extension, preload, {
        onLoad: () => {},
        onLoadError: () => {
          setStatus(sound.id, 'error')
          loadErrorListener?.()
        },
        onPlay: () => {
          setStatus(sound.id, 'playing')
          state.value.announcement = m.playing(sound.name)
        },
        onPlayError: () => setStatus(sound.id, 'error'),
        onEnd: () => setStatus(sound.id, 'idle'),
        onStop: () => setStatus(sound.id, 'idle'),
      }),
    }
    entries.set(sound.id, entry)
    entry.handle.then((handle) => {
      entry.ready = handle
      return setMasterVolume(volume.value)
    }).catch(() => setStatus(sound.id, 'error'))
    return entry
  }

  /**
   * Precarga en orden (favoritos, luego el pack abierto, luego lo que se ve) hasta sumar `SOUND_PRELOAD_BUDGET_MS` de
   * audio, contando lo que ya estaba precargado. Lo demás se descarga al primer toque.
   */
  function preload(ordered: readonly PlayableSound[]) {
    let budget = SOUND_PRELOAD_BUDGET_MS - [...entries.values()].filter(entry => entry.preloaded).reduce((sum, entry) => sum + entry.sound.durationMs, 0)
    for (const sound of ordered) {
      if (entries.has(sound.id) || isLongSound(sound.durationMs)) continue
      if (sound.durationMs > budget) continue
      budget -= sound.durationMs
      ensure(sound, true)
    }
  }

  /** El botón de una tarjeta: reproduce, pausa o reanuda ese sonido. */
  async function toggle(sound: PlayableSound) {
    if (isLongSound(sound.durationMs)) return
    const status = statusOf(sound.id)
    if (status === 'error') return retry(sound)
    const entry = ensure(sound, false)
    let handle: SoundHandle
    try {
      handle = await entry.handle
    }
    catch {
      return
    }
    if (status === 'playing') {
      handle.pause()
      setStatus(sound.id, 'paused')
      state.value.announcement = m.paused(sound.name)
      return
    }
    if (status === 'loading') {
      handle.stop()
      setStatus(sound.id, 'idle')
      return
    }
    // Sin decodificar todavía, la tarjeta muestra que carga; el motor empieza la descarga si hace falta y suena al
    // terminar (`onPlay`).
    if (!handle.loaded()) setStatus(sound.id, 'loading')
    handle.play()
  }

  /** Vuelve a cargar un sonido que falló. */
  async function retry(sound: PlayableSound) {
    await release(sound.id)
    setStatus(sound.id, 'idle')
    await toggle(sound)
  }

  async function pauseAll() {
    const ids = playingIds.value
    for (const id of ids) {
      const entry = entries.get(id)
      if (!entry) continue
      ;(await entry.handle).pause()
      setStatus(id, 'paused')
    }
    state.value.pausedByGlobal = [...new Set([...state.value.pausedByGlobal, ...ids])]
    if (ids.length > 0) state.value.announcement = m.pausedAll
  }

  async function resumeAll() {
    const ids = state.value.pausedByGlobal
    state.value.pausedByGlobal = []
    for (const id of ids) {
      const entry = entries.get(id)
      if (entry && statusOf(id) === 'paused') (await entry.handle).play()
    }
  }

  async function stopAll() {
    for (const [id, entry] of entries) {
      if (statusOf(id) === 'idle' || statusOf(id) === 'error') continue
      ;(await entry.handle).stop()
      setStatus(id, 'idle')
    }
    state.value.pausedByGlobal = []
    state.value.announcement = m.stoppedAll
  }

  /** Detiene y libera un sonido (p. ej. porque se borró). */
  async function release(id: string) {
    const entry = entries.get(id)
    entries.delete(id)
    if (entry) {
      try {
        const handle = await entry.handle
        handle.stop()
        handle.unload()
      }
      catch {}
    }
    setStatus(id, 'idle')
  }

  /** Suelta los sonidos que ya no están en la lista. */
  function forget(keep: readonly string[]) {
    const alive = new Set(keep)
    // Quitar del mapa mientras se recorre es seguro: `release` solo borra la clave que se está visitando.
    for (const id of entries.keys()) if (!alive.has(id)) release(id)
  }

  /** Al salir de la página: todo se detiene y se libera la memoria del audio decodificado. */
  function dispose() {
    for (const id of entries.keys()) release(id)
    progress.pause()
    state.value = emptyState()
  }

  function onLoadError(listener: (() => void) | null) {
    loadErrorListener = listener
  }

  if (options.owner) {
    tryOnScopeDispose(() => {
      dispose()
      loadErrorListener = null
    })
  }

  return {
    state: readonly(state),
    volume,
    statusOf,
    positionOf,
    anyPlaying,
    anyActive,
    canResume,
    preload,
    toggle,
    retry,
    pauseAll,
    resumeAll,
    stopAll,
    forget,
    dispose,
    onLoadError,
  }
}
