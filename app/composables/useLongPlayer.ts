// Reproductor de pistas largas: los sonidos largos del panel (`/soundboard/<id>`) y el audio o video de la vista previa de
// un archivo del drive (`/archivos/ver/<id>`), con su fila en la bandeja `MediaTray`. Un solo elemento para toda la app
// que transmite el archivo (`/api/files/<id>/content?stream=1`, pedidos `Range`) sin bajarlo entero: nada de howler, que
// decodificaría horas de audio en memoria. El audio es un `<audio>` fuera del DOM; un video necesita verse, así que es un
// `<video>` en una capa colgada de `<body>` (`createMediaOverlay`) que su página coloca sobre su hueco (`attach`) y que,
// fuera de ella, queda fuera de la pantalla y sigue sonando.
//
// El motor es un singleton del módulo que se crea en el navegador con la primera reproducción: el elemento y un
// `effectScope` desprendido donde corre `useMediaControls` de VueUse. Como ese alcance no es de ningún componente, el
// audio sigue sonando al cambiar de página o de layout (el `AppShell` del calendario es otro). La pista también vive ahí
// (en el servidor nunca se escribe, así que el SSR siempre ve «nada cargado»), y así los controles del sistema (Media
// Session) y el cierre de sesión pueden actuar sin un contexto de Nuxt. Solo «Cerrar» (`close`) o salir de la cuenta lo
// detienen. Una pista a la vez: abrir otra la reemplaza.
//
// Las acciones tocan el elemento directamente (`play()` dentro del clic conserva el gesto que iOS exige). Si el audio
// falla, se vuelve a pedir una vez por apertura, en el mismo punto y sonando si sonaba; si falla otra vez, error con
// «Reintentar». El volumen es propio (el de los efectos no lo toca) y se recuerda en el navegador.
import type { EffectScope, Ref, ShallowRef } from 'vue'
import { SOUND_PLAYER_DEFAULT_VOLUME, SOUND_PLAYER_SKIP_S } from '#shared/constants/soundboard'
import type { Sound } from '#shared/types/api'
import type { MediaOverlay } from '~/utils/media-overlay'
import { createMediaOverlay } from '~/utils/media-overlay'

export type LongTrack = Pick<Sound, 'id' | 'name' | 'category' | 'fileId' | 'durationMs'> & {
  /** `video` se reproduce en un `<video>` visible; sin valor, audio. */
  kind?: 'audio' | 'video'
  /** La página de la pista (la bandeja lleva a ella); sin valor, la del sonido en el panel. */
  href?: string
}

/** La página de una pista: la suya o la del sonido. */
export const trackHref = (track: LongTrack) => track.href ?? `/soundboard/${track.id}`
export type LongPlayerStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error'

export const LONG_PLAYER_VOLUME_KEY = 'soundboard-player-volume'
/** Reintentos automáticos por apertura antes de mostrar el error. */
export const LONG_PLAYER_RECOVERIES = 1

/** URL del audio: el 302 a una URL firmada por 3 h, sin caché (otra petición da otra URL). */
export const streamUrl = (fileId: string) => `/api/files/${fileId}/content?stream=1`

interface Engine {
  el: HTMLMediaElement
  kind: 'audio' | 'video'
  /** Solo con video: la capa donde se ve. */
  overlay: MediaOverlay | null
  scope: EffectScope
  /** Segundos (de `useMediaControls`, al ritmo de `timeupdate`). */
  currentTime: Ref<number>
  duration: Ref<number>
  /**
   * El audio suena de verdad: `true` con el `playing` del elemento y `false` mientras carga o espera datos, en pausa o al
   * terminar. No es el `playing` de `useMediaControls`, que ya vale `true` con el evento `play` (la intención), antes de
   * que haya sonido: con él, una carga que termina fallando se vería «Sonando» un instante.
   */
  playing: ShallowRef<boolean>
  /** Lo que pidió la persona: que suene (aunque esté esperando datos) o que no. */
  wanted: ShallowRef<boolean>
  failed: ShallowRef<boolean>
  recoveries: number
  /**
   * Segundos a los que saltar cuando lleguen los metadatos de la carga en curso (0 = desde el principio). Se conserva
   * mientras no se aplique: si la carga falla antes, la siguiente (recuperación o «Reintentar») retoma ahí y no en el
   * reloj del elemento, que una carga nueva ya puso en cero.
   */
  pendingSeek: ShallowRef<number>
  /** Llegaron los metadatos de la fuente en curso: hasta entonces `duration` es todavía la de la fuente anterior. */
  metadata: ShallowRef<boolean>
  /** Número del intento en curso: cada carga y cada `play()` lo suben, y el resultado de un `play()` anterior se ignora. */
  attempt: number
}

const engine = shallowRef<Engine | null>(null)
const track = shallowRef<LongTrack | null>(null)
const announcement = shallowRef('')
/**
 * Id del sonido cuyo reproductor completo (`SoundLongPlayer`) está en pantalla. La bandeja se oculta solo entonces: la
 * dirección de la página no basta, porque si su petición falla (404, 500) la página no muestra ningún control y lo que
 * suena quedaría sin Pausa ni Cerrar.
 */
const fullPlayerId = shallowRef<string | null>(null)
/** Hueco del video en su página (`attach`): la capa del `<video>` se coloca encima. */
const anchorTarget = shallowRef<{ id: string, el: HTMLElement } | null>(null)

function storedVolume(): number {
  try {
    const raw = localStorage.getItem(LONG_PLAYER_VOLUME_KEY)
    const value = raw === null ? Number.NaN : Number(raw)
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : SOUND_PLAYER_DEFAULT_VOLUME
  }
  catch {
    return SOUND_PLAYER_DEFAULT_VOLUME
  }
}

function createVideo(): { el: HTMLVideoElement, overlay: MediaOverlay } {
  const overlay = createMediaOverlay('video')
  const el = document.createElement('video')
  el.playsInline = true
  el.className = 'size-full bg-neutral object-contain'
  overlay.el.appendChild(el)
  return { el, overlay }
}

function createEngine(kind: 'audio' | 'video'): Engine {
  const video = kind === 'video' ? createVideo() : null
  const el: HTMLMediaElement = video?.el ?? new Audio()
  el.preload = 'metadata'
  el.volume = storedVolume()
  const scope = effectScope(true)
  const parts = scope.run(() => {
    const { currentTime, duration } = useMediaControls(el)
    const playing = shallowRef(false)
    useEventListener(el, 'playing', () => {
      playing.value = true
    })
    useEventListener(el, ['waiting', 'loadstart', 'pause', 'ended', 'emptied', 'error'], () => {
      playing.value = false
    })
    const wanted = shallowRef(false)
    const failed = shallowRef(false)
    // `play` / `pause` también llegan de fuera (teclas multimedia, auriculares, otra pestaña de audio): se siguen aquí.
    useEventListener(el, 'play', () => {
      wanted.value = true
      if (track.value) announcement.value = messages.soundboard.longPlayer.playing(track.value.name)
    })
    useEventListener(el, 'pause', () => {
      wanted.value = false
      if (track.value && !el.ended) announcement.value = messages.soundboard.longPlayer.paused(track.value.name)
    })
    useEventListener(el, 'ended', () => {
      wanted.value = false
    })
    useEventListener(el, 'error', onError)
    // Un solo oyente para el salto pendiente: cada carga lo reemplaza, así una carga fallida no deja el suyo a la siguiente.
    const pendingSeek = shallowRef(0)
    const metadata = shallowRef(false)
    useEventListener(el, 'loadedmetadata', () => {
      metadata.value = true
      if (pendingSeek.value <= 0) return
      el.currentTime = pendingSeek.value
      pendingSeek.value = 0
    })
    return { currentTime, duration, playing, wanted, failed, pendingSeek, metadata }
  })!
  return { el, kind, overlay: video?.overlay ?? null, scope, recoveries: 0, attempt: 0, ...parts }
}

function ensureEngine(kind: 'audio' | 'video'): Engine {
  if (engine.value && engine.value.kind !== kind) close()
  engine.value ??= createEngine(kind)
  return engine.value
}

/** El video se ve sobre su hueco (con los controles del navegador) mientras su página lo muestra; si no, fuera de la pantalla. */
function placeVideo() {
  const current = engine.value
  if (!current?.overlay) return
  const target = anchorTarget.value && anchorTarget.value.id === track.value?.id ? anchorTarget.value.el : null
  current.overlay.anchor(target)
  current.el.controls = !!target
}

/** Carga la fuente y, si se pide, salta a `at` (segundos) cuando ya se conocen los metadatos. */
function load(current: Engine, fileId: string, at = 0) {
  current.attempt++
  current.failed.value = false
  current.metadata.value = false
  current.pendingSeek.value = at
  current.el.src = streamUrl(fileId)
}

/** Dónde retomar: el salto que una carga fallida dejó sin aplicar o, si no hay, el reloj del audio. */
function resumePoint(current: Engine): number {
  return current.pendingSeek.value > 0 ? current.pendingSeek.value : current.el.currentTime || current.currentTime.value
}

function start(current: Engine) {
  const attempt = ++current.attempt
  current.wanted.value = true
  const promise = current.el.play()
  // El navegador puede negarse (sin gesto, `NotAllowedError`); un `AbortError` es una carga nueva que ya sigue sola. El
  // rechazo de un intento anterior (p. ej. el `play()` de la carga que falló, que llega después de que la recuperación
  // ya suena) no es de este: no toca lo que la persona pidió.
  promise?.catch?.((error: unknown) => {
    if (current.attempt !== attempt) return
    if ((error as { name?: string })?.name !== 'AbortError') current.wanted.value = false
  })
}

function onError() {
  const current = engine.value
  const loaded = track.value
  if (!current || !loaded || !current.el.getAttribute('src')) return
  if (current.recoveries < LONG_PLAYER_RECOVERIES) {
    current.recoveries++
    const resume = current.wanted.value
    load(current, loaded.fileId, resumePoint(current))
    if (resume) start(current)
    return
  }
  current.failed.value = true
  current.wanted.value = false
  announcement.value = loaded.kind === 'video' ? messages.soundboard.longPlayer.failedVideo : messages.soundboard.longPlayer.failed
}

/** La duración real del audio una vez que llegaron sus metadatos; hasta entonces, la guardada del sonido. */
function durationMsOf(current: Engine | null, loaded: LongTrack | null): number {
  const seconds = current?.metadata.value ? current.duration.value : Number.NaN
  if (Number.isFinite(seconds) && seconds > 0) return Math.round(seconds * 1000)
  return loaded?.durationMs ?? 0
}

function play() {
  const current = engine.value
  if (!current || !track.value) return
  if (current.failed.value) return retry()
  start(current)
}

function pause() {
  const current = engine.value
  if (!current) return
  current.wanted.value = false
  current.el.pause()
}

function seek(ms: number) {
  const current = engine.value
  if (!current || !track.value) return
  const clamped = Math.min(Math.max(0, ms), durationMsOf(current, track.value))
  // Sin metadatos todavía el salto espera a que lleguen (el oyente de `loadedmetadata` lo aplica): el elemento aún no
  // sabe cuánto dura y, si había un salto pendiente, este lo reemplaza.
  if (!current.metadata.value) {
    current.pendingSeek.value = clamped / 1000
    return
  }
  // Solo el elemento: `timeupdate` (que llega al saltar) mueve el avance; tocar el ref volvería a saltar.
  current.el.currentTime = clamped / 1000
}

function skip(seconds: number) {
  const current = engine.value
  if (!current) return
  seek((current.metadata.value ? current.el.currentTime : resumePoint(current)) * 1000 + seconds * 1000)
}

/** Vuelve a pedir el audio tras un error, en el mismo punto, y lo reproduce. */
function retry() {
  const current = engine.value
  const loaded = track.value
  if (!current || !loaded) return
  current.recoveries = 0
  load(current, loaded.fileId, resumePoint(current))
  start(current)
}

function clearMediaSession() {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
  navigator.mediaSession.metadata = null
  for (const action of ['play', 'pause', 'seekbackward', 'seekforward', 'seekto', 'stop'] as MediaSessionAction[]) {
    try {
      navigator.mediaSession.setActionHandler(action, null)
    }
    catch {}
  }
}

/** Controles del sistema (pantalla bloqueada, auriculares): nombre del sonido y reproducir, pausar y saltar 15 s. */
function setMediaSession(loaded: LongTrack) {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
  navigator.mediaSession.metadata = typeof MediaMetadata === 'undefined'
    ? null
    : new MediaMetadata({ title: loaded.name, artist: 'Cloudy', album: loaded.category })
  const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
    ['play', () => play()],
    ['pause', () => pause()],
    ['seekbackward', details => skip(-(details.seekOffset ?? SOUND_PLAYER_SKIP_S))],
    ['seekforward', details => skip(details.seekOffset ?? SOUND_PLAYER_SKIP_S)],
    ['seekto', (details) => {
      if (details.seekTime != null) seek(details.seekTime * 1000)
    }],
    ['stop', () => close()],
  ]
  for (const [action, handler] of handlers) {
    try {
      navigator.mediaSession.setActionHandler(action, handler)
    }
    catch {}
  }
}

/**
 * Carga un sonido (o se queda con el que ya está, si es el mismo) y, con `autoplay`, lo reproduce. Abrir otro reemplaza
 * al que sonaba. Llamarlo desde el clic: el `play()` necesita el gesto.
 */
function open(next: LongTrack, { autoplay = false }: { autoplay?: boolean } = {}) {
  const current = ensureEngine(next.kind ?? 'audio')
  if (track.value?.id !== next.id || !current.el.getAttribute('src')) {
    current.el.pause()
    current.recoveries = 0
    current.wanted.value = false
    current.currentTime.value = 0
    track.value = next
    load(current, next.fileId)
    setMediaSession(next)
  }
  else {
    track.value = next
  }
  placeVideo()
  if (autoplay) play()
}

/** Detiene, suelta el audio y la memoria, y quita la pista (la bandeja desaparece). */
function close() {
  const current = engine.value
  engine.value = null
  track.value = null
  announcement.value = ''
  if (current) {
    current.el.pause()
    current.el.removeAttribute('src')
    current.el.load()
    current.scope.stop()
    current.overlay?.destroy()
  }
  clearMediaSession()
}

/** Para cerrar sesión sin un contexto de Nuxt. */
export const closeLongPlayer = close

export function useLongPlayer() {
  // `initOnMounted`: el HTML del servidor y el primer render del navegador muestran lo mismo.
  const volume = useLocalStorage(LONG_PLAYER_VOLUME_KEY, SOUND_PLAYER_DEFAULT_VOLUME, { initOnMounted: true })
  watch(volume, (value) => {
    if (engine.value) engine.value.el.volume = Math.min(1, Math.max(0, value))
  })

  const status = computed<LongPlayerStatus>(() => {
    const current = engine.value
    if (!track.value || !current) return 'idle'
    if (current.failed.value) return 'error'
    if (current.wanted.value) return current.playing.value ? 'playing' : 'loading'
    return 'paused'
  })
  // Con un salto pendiente (se retoma una carga que falló, o se movió la posición antes de los metadatos) se muestra ese
  // punto y no el cero de la carga nueva.
  const positionMs = computed(() => {
    const current = engine.value
    if (!current) return 0
    return Math.round((current.pendingSeek.value > 0 ? current.pendingSeek.value : current.currentTime.value) * 1000)
  })
  const durationMs = computed(() => durationMsOf(engine.value, track.value))

  function toggle() {
    if (status.value === 'playing' || status.value === 'loading') pause()
    else play()
  }

  return {
    track: readonly(track),
    status,
    positionMs,
    durationMs,
    announcement: readonly(announcement),
    volume,
    isCurrent: (id: string) => track.value?.id === id,
    fullPlayerId: readonly(fullPlayerId),
    /** El reproductor completo de ese sonido se montó (`null`: se desmontó). */
    showFullPlayer: (id: string) => {
      fullPlayerId.value = id
    },
    hideFullPlayer: (id: string) => {
      if (fullPlayerId.value === id) fullPlayerId.value = null
    },
    /** El hueco del video `id` en su página (`null`: ya no está): si es la pista cargada, el video se ve ahí. */
    attach: (id: string, el: HTMLElement | null) => {
      if (el) anchorTarget.value = { id, el }
      else if (anchorTarget.value?.id === id) anchorTarget.value = null
      placeVideo()
    },
    open,
    play,
    pause,
    toggle,
    seek,
    skip,
    retry,
    close,
  }
}
