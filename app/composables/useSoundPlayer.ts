// Reproductor de los efectos cortos del panel de sonidos. Es de toda la app, no de la página: lo que suena sigue al cambiar
// de página o de layout (la bandeja `MediaTray` lo muestra fuera del panel) y solo lo detienen la persona o el cierre de
// sesión (`stopSoundEffects`). El estado que ve la interfaz (qué suena, qué está en pausa, el avance, qué falló y el nombre
// de cada uno) vive en el módulo y solo se escribe en el navegador; los sonidos de howler (`SoundHandle`, no serializables)
// van en un mapa del módulo. Cada sonido tiene una sola instancia (tocar otra vez pausa o reanuda) y varios suenan a la vez.
// Los controles globales actúan sobre todo: «Pausa» congela lo que suena y lo recuerda, «Reproducir» reanuda solo eso,
// «Detener» lo silencia y vuelve todo al principio. El volumen global se recuerda en el navegador. Al salir del panel solo
// se libera lo que está en reposo (la precarga), así no queda audio decodificado ocupando memoria (`releaseIdle`). Los
// sonidos «largos» (más de 30 s) no pasan por aquí: decodificarlos enteros costaría cientos de MB; se escuchan con
// `useLongPlayer`, que los transmite.
import type { EffectScope } from 'vue'
import { SOUND_DEFAULT_VOLUME, SOUND_PRELOAD_BUDGET_MS } from '#shared/constants/soundboard'
import { isLongSound } from '#shared/validation/soundboard'
import type { Sound } from '#shared/types/api'
import type { SoundHandle } from '~/utils/sound-engine'
import { createSound, setMasterVolume } from '~/utils/sound-engine'

export type SoundPlayStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error'

export type PlayableSound = Pick<Sound, 'id' | 'name' | 'fileId' | 'extension' | 'durationMs'>

export interface SoundPlayerState {
  /** Solo los sonidos que no están en reposo. */
  status: Record<string, SoundPlayStatus>
  /** Milisegundos transcurridos de lo que suena o está en pausa. */
  position: Record<string, number>
  /** Lo que congeló la «Pausa» global, para que «Reproducir» reanude solo eso. */
  pausedByGlobal: string[]
  /** Texto de la región en vivo («Reproduciendo Fanfarria»). */
  announcement: string
  /** Los sonidos que no están en reposo, para la bandeja (que no tiene la lista del panel). */
  sounds: Record<string, PlayableSound>
}

interface Entry {
  sound: PlayableSound
  /** Se resuelve cuando howler terminó de cargar el módulo y creó el sonido. */
  handle: Promise<SoundHandle>
  /** El mismo sonido ya creado (para leer el avance en cada cuadro sin esperar). */
  ready: SoundHandle | null
  preloaded: boolean
  /** Alguien lo tocó (tarjeta o bandeja): un error suyo se muestra fuera del panel; uno de la precarga, no. */
  requested: boolean
}

const VOLUME_KEY = 'soundboard-volume'

const emptyState = (): SoundPlayerState => ({ status: {}, position: {}, pausedByGlobal: [], announcement: '', sounds: {} })

const state = ref<SoundPlayerState>(emptyState())
const entries = new Map<string, Entry>()
/** El panel (`/soundboard`) está en pantalla: sus tarjetas ya muestran los efectos y la bandeja no los repite. */
const boardShown = shallowRef(false)
/** Al fallar la carga de un audio (p. ej. alguien mandó el archivo a la papelera), el panel vuelve a pedir la lista. */
let loadErrorListener: (() => void) | null = null
/** El avance y el volumen corren en un alcance propio (no de un componente): siguen al salir del panel. */
let runtime: EffectScope | null = null
/** Sube con cada `dispose` (cierre de sesión): lo que esperaba desde antes no vuelve a crear ni a hacer sonar nada. */
let generation = 0

const m = () => messages.soundboard.player

function statusOf(id: string): SoundPlayStatus {
  return state.value.status[id] ?? 'idle'
}

function positionOf(id: string): number {
  return state.value.position[id] ?? 0
}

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
  const sounds = { ...state.value.sounds }
  const sound = entries.get(id)?.sound
  if (status === 'idle' || !sound) delete sounds[id]
  else sounds[id] = sound
  state.value.sounds = sounds
}

const playingIds = computed(() => Object.keys(state.value.status).filter(id => state.value.status[id] === 'playing'))
const anyPlaying = computed(() => playingIds.value.length > 0)
const anyActive = computed(() => Object.values(state.value.status).some(status => status === 'playing' || status === 'paused' || status === 'loading'))
const canResume = computed(() => state.value.pausedByGlobal.length > 0)

/** Se crea en el navegador con el primer sonido: lee el avance mientras algo suena y aplica el volumen guardado. */
function ensureRuntime() {
  if (runtime || !import.meta.client) return
  runtime = effectScope(true)
  runtime.run(() => {
    const volume = useLocalStorage(VOLUME_KEY, SOUND_DEFAULT_VOLUME)
    watch(volume, (value) => {
      if (entries.size > 0) setMasterVolume(value)
    })
    const progress = useRafFn(() => {
      const next = { ...state.value.position }
      for (const id of playingIds.value) {
        const handle = entries.get(id)?.ready
        if (handle) next[id] = Math.round(handle.position() * 1000)
      }
      state.value.position = next
    }, { immediate: false })
    watch(anyPlaying, playing => (playing ? progress.resume() : progress.pause()), { immediate: true })
  })
}

function storedVolume(): number {
  try {
    const raw = localStorage.getItem(VOLUME_KEY)
    const value = raw === null ? Number.NaN : Number(raw)
    return Number.isFinite(value) ? value : SOUND_DEFAULT_VOLUME
  }
  catch {
    return SOUND_DEFAULT_VOLUME
  }
}

/** El evento es del sonido que sigue en el mapa (no de uno que ya se liberó, p. ej. al cerrar sesión). */
const alive = (entry: Entry) => entries.get(entry.sound.id) === entry

function ensure(sound: PlayableSound, preload: boolean): Entry {
  const known = entries.get(sound.id)
  if (known) return known
  ensureRuntime()
  const entry = { sound, ready: null, preloaded: preload, requested: false } as Entry
  const guard = (fn: () => void) => () => {
    if (alive(entry)) fn()
  }
  entry.handle = createSound(`/api/files/${sound.fileId}/content`, sound.extension, preload, {
    onLoad: () => {},
    onLoadError: guard(() => {
      setStatus(sound.id, 'error')
      loadErrorListener?.()
    }),
    onPlay: guard(() => {
      setStatus(sound.id, 'playing')
      state.value.announcement = m().playing(sound.name)
    }),
    onPlayError: guard(() => setStatus(sound.id, 'error')),
    onEnd: guard(() => setStatus(sound.id, 'idle')),
    onStop: guard(() => setStatus(sound.id, 'idle')),
  })
  entries.set(sound.id, entry)
  entry.handle.then((handle) => {
    entry.ready = handle
    return setMasterVolume(storedVolume())
  }).catch(() => {
    if (alive(entry)) setStatus(sound.id, 'error')
  })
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

/** El botón de una tarjeta (o de la bandeja): reproduce, pausa o reanuda ese sonido. */
async function toggle(sound: PlayableSound) {
  if (isLongSound(sound.durationMs)) return
  const status = statusOf(sound.id)
  if (status === 'error') return retry(sound)
  const entry = ensure(sound, false)
  entry.requested = true
  let handle: SoundHandle
  try {
    handle = await entry.handle
  }
  catch {
    return
  }
  // Mientras se esperaba, el sonido se liberó (se borró, o se cerró la sesión): no se toca nada.
  if (!alive(entry)) return
  if (status === 'playing') {
    handle.pause()
    setStatus(sound.id, 'paused')
    state.value.announcement = m().paused(sound.name)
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
  const started = generation
  await release(sound.id)
  // Mientras se liberaba, la sesión se cerró: no se crea otro sonido.
  if (started !== generation) return
  setStatus(sound.id, 'idle')
  await toggle(sound)
}

/** Silencia un sonido y lo vuelve al principio (la «×» de su fila en la bandeja). */
async function stop(id: string) {
  const entry = entries.get(id)
  if (!entry) return setStatus(id, 'idle')
  if (statusOf(id) === 'error') return release(id)
  try {
    const handle = await entry.handle
    if (alive(entry)) handle.stop()
  }
  catch {}
  if (alive(entry)) setStatus(id, 'idle')
}

async function pauseAll() {
  const ids = playingIds.value
  for (const id of ids) {
    const entry = entries.get(id)
    if (!entry) continue
    const handle = await entry.handle
    if (!alive(entry)) continue
    handle.pause()
    setStatus(id, 'paused')
  }
  state.value.pausedByGlobal = [...new Set([...state.value.pausedByGlobal, ...ids.filter(id => statusOf(id) === 'paused')])]
  if (ids.length > 0) state.value.announcement = m().pausedAll
}

async function resumeAll() {
  const ids = state.value.pausedByGlobal
  state.value.pausedByGlobal = []
  for (const id of ids) {
    const entry = entries.get(id)
    if (!entry || statusOf(id) !== 'paused') continue
    const handle = await entry.handle
    if (alive(entry)) handle.play()
  }
}

async function stopAll() {
  for (const [id, entry] of [...entries]) {
    if (statusOf(id) === 'idle' || statusOf(id) === 'error') continue
    const handle = await entry.handle
    if (!alive(entry)) continue
    handle.stop()
    setStatus(id, 'idle')
  }
  state.value.pausedByGlobal = []
  state.value.announcement = m().stoppedAll
}

/** Detiene y libera un sonido (p. ej. porque se borró). */
async function release(id: string) {
  const entry = entries.get(id)
  entries.delete(id)
  setStatus(id, 'idle')
  if (!entry) return
  try {
    const handle = await entry.handle
    handle.stop()
    handle.unload()
  }
  catch {}
}

/** Suelta los sonidos que ya no están en la lista. */
function forget(keep: readonly string[]) {
  const known = new Set(keep)
  for (const id of [...entries.keys()]) if (!known.has(id)) release(id)
}

/**
 * Al salir del panel: suelta lo que está en reposo (la precarga) y la precarga que falló sin que nadie la tocara (si
 * no, cada una sería una fila de error en la bandeja); lo que suena, está en pausa, carga o falló al tocarlo sigue.
 */
function releaseIdle() {
  for (const [id, entry] of [...entries]) {
    const status = statusOf(id)
    if (status === 'idle' || (status === 'error' && !entry.requested)) release(id)
  }
}

/** Todo se detiene y se libera la memoria del audio decodificado (cierre de sesión). */
function dispose() {
  generation++
  for (const id of [...entries.keys()]) release(id)
  state.value = emptyState()
  loadErrorListener = null
}

function onLoadError(listener: (() => void) | null) {
  loadErrorListener = listener
}

/** Para cerrar sesión sin un contexto de Nuxt. */
export const stopSoundEffects = dispose

export function useSoundPlayer() {
  // `initOnMounted`: el HTML del servidor y el primer render del navegador muestran lo mismo; después se lee lo guardado.
  // Cada componente tiene su propia referencia y VueUse las mantiene iguales; el motor la aplica desde `ensureRuntime`.
  const volume = useLocalStorage(VOLUME_KEY, SOUND_DEFAULT_VOLUME, { initOnMounted: true })

  return {
    state: readonly(state),
    volume,
    statusOf,
    positionOf,
    anyPlaying,
    anyActive,
    canResume,
    boardShown: readonly(boardShown),
    /** El panel se montó (`true`) o se desmontó (`false`). */
    setBoardShown: (shown: boolean) => {
      boardShown.value = shown
    },
    preload,
    toggle,
    retry,
    stop,
    pauseAll,
    resumeAll,
    stopAll,
    forget,
    releaseIdle,
    dispose,
    onLoadError,
  }
}
