// Reproducción de YouTube que sigue al cambiar de página. Un solo reproductor incrustado oficial para toda la app: un
// `<iframe>` en una capa colgada de `<body>` (`createMediaOverlay`) que se crea al pulsar Reproducir y no se mueve nunca
// (moverlo lo recargaría). En la ficha del video (`YoutubePlayer`) se coloca sobre su hueco; en las demás páginas queda
// fuera de la pantalla, sigue sonando y la bandeja (`MediaTray`) muestra sus controles: reproducir / pausar, el avance,
// volver a la ficha y cerrar. Las órdenes y el estado van por `postMessage` (`connectYoutubeEmbed`); mientras el
// reproductor no confirma un estado no se dice «Sonando». Empezar otro video reemplaza al anterior; «Cerrar» y el cierre de
// sesión (`closeYoutubePlayback`) lo quitan. El estado vive en el módulo y solo se escribe en el navegador.
import type { MediaOverlay } from '~/utils/media-overlay'
import type { YoutubeEmbedConnection, YoutubeEmbedState } from '~/utils/youtube-embed'
import { createMediaOverlay } from '~/utils/media-overlay'
import { connectYoutubeEmbed, youtubeEmbedUrl } from '~/utils/youtube-embed'

export type YoutubePlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'error' | 'unresponsive'

export interface YoutubeNowPlaying {
  videoId: string
  title: string
}

/** Sin respuesta del reproductor en este plazo, la bandeja dice que no lo puede controlar (sigue con sus propios controles). */
export const YOUTUBE_READY_TIMEOUT_MS = 15_000
/**
 * Tras «Reproducir» (o tras avisar que está listo), si el reproductor no informa ningún estado en este plazo, también se dice que no responde: sin esto
 * la bandeja se quedaría en «Cargando» para siempre (pasó en el navegador con un iframe que dejó de contestar).
 */
export const YOUTUBE_COMMAND_TIMEOUT_MS = 10_000

interface Player {
  overlay: MediaOverlay
  iframe: HTMLIFrameElement
  connection: YoutubeEmbedConnection
  readyTimer: ReturnType<typeof setTimeout>
  /** Espera la respuesta a «Reproducir». */
  commandTimer: ReturnType<typeof setTimeout> | null
}

const current = shallowRef<YoutubeNowPlaying | null>(null)
const status = shallowRef<YoutubePlaybackStatus>('idle')
const positionS = shallowRef(0)
const durationS = shallowRef(0)
/** Texto de la región en vivo de la bandeja («Reproduciendo …», «… en pausa»). */
const announcement = shallowRef('')
/** La ficha cuyo hueco está en pantalla (la bandeja no repite sus controles). */
const anchored = shallowRef<{ videoId: string, el: HTMLElement } | null>(null)
let player: Player | null = null

const STATUS_BY_STATE: Record<YoutubeEmbedState, YoutubePlaybackStatus> = {
  unstarted: 'paused',
  cued: 'paused',
  buffering: 'loading',
  playing: 'playing',
  paused: 'paused',
  ended: 'ended',
}

function place() {
  if (!player || !current.value) return
  player.overlay.anchor(anchored.value?.videoId === current.value.videoId ? anchored.value.el : null)
}

/** Espera un estado del reproductor: si no llega en el plazo, se dice que no responde (no «Cargando» para siempre). */
function awaitState(waiting: Player) {
  if (waiting.commandTimer) clearTimeout(waiting.commandTimer)
  waiting.commandTimer = setTimeout(() => {
    waiting.commandTimer = null
    if (player === waiting && status.value === 'loading') status.value = 'unresponsive'
  }, YOUTUBE_COMMAND_TIMEOUT_MS)
}

function close() {
  const previous = player
  player = null
  current.value = null
  status.value = 'idle'
  positionS.value = 0
  durationS.value = 0
  announcement.value = ''
  if (!previous) return
  clearTimeout(previous.readyTimer)
  if (previous.commandTimer) clearTimeout(previous.commandTimer)
  previous.connection.dispose()
  previous.iframe.removeAttribute('src')
  previous.overlay.destroy()
}

/** Crea el reproductor de `video` y lo hace sonar (reemplaza al que hubiera). Llamarlo desde el clic de Reproducir. */
function start(video: YoutubeNowPlaying) {
  close()
  const overlay = createMediaOverlay('youtube')
  const iframe = document.createElement('iframe')
  iframe.title = messages.media.youtube.frameTitle(video.title)
  iframe.className = 'size-full border-0'
  iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'
  iframe.allowFullscreen = true
  iframe.referrerPolicy = 'strict-origin-when-cross-origin'
  const connection = connectYoutubeEmbed(iframe, {
    onReady: () => {
      if (player?.iframe !== iframe) return
      clearTimeout(player.readyTimer)
      if (status.value === 'unresponsive') status.value = 'loading'
      // Listo pero aún sin estado: si nunca lo informa, el plazo de respuesta lo dice.
      if (status.value === 'loading' && !player.commandTimer) awaitState(player)
    },
    onState: (state) => {
      if (player?.iframe !== iframe) return
      if (player.commandTimer) clearTimeout(player.commandTimer)
      player.commandTimer = null
      const next = STATUS_BY_STATE[state]
      const name = current.value?.title || messages.media.youtube.untitledSpoken
      if (next !== status.value && next === 'playing') announcement.value = messages.media.youtube.playing(name)
      else if (next !== status.value && next === 'paused') announcement.value = messages.media.youtube.paused(name)
      status.value = next
      if (state === 'ended') positionS.value = durationS.value
    },
    onTime: (time, duration) => {
      if (player?.iframe !== iframe) return
      positionS.value = time
      if (duration > 0) durationS.value = duration
    },
    onError: () => {
      if (player?.iframe === iframe) status.value = 'error'
    },
  })
  const readyTimer = setTimeout(() => {
    if (player?.iframe === iframe && status.value === 'loading') status.value = 'unresponsive'
  }, YOUTUBE_READY_TIMEOUT_MS)
  player = { overlay, iframe, connection, readyTimer, commandTimer: null }
  current.value = { ...video }
  status.value = 'loading'
  iframe.src = youtubeEmbedUrl(video.videoId)
  overlay.el.appendChild(iframe)
  place()
}

function play() {
  if (!player || status.value === 'error' || status.value === 'unresponsive') return
  status.value = 'loading'
  player.connection.command('playVideo')
  awaitState(player)
}

function pause() {
  if (!player || status.value === 'error' || status.value === 'unresponsive') return
  player.connection.command('pauseVideo')
}

/** Para cerrar sesión sin un contexto de Nuxt. */
export const closeYoutubePlayback = close

export function useYoutubePlayback() {
  return {
    current: readonly(current),
    status: readonly(status),
    announcement: readonly(announcement),
    positionMs: computed(() => Math.round(positionS.value * 1000)),
    durationMs: computed(() => Math.round(durationS.value * 1000)),
    /** El hueco de la ficha de ese video está en pantalla. */
    anchoredId: computed(() => anchored.value?.videoId ?? null),
    isCurrent: (videoId: string) => current.value?.videoId === videoId,
    start,
    play,
    pause,
    toggle: () => (status.value === 'playing' || status.value === 'loading' ? pause() : play()),
    close,
    /** El título llegó después de empezar (la ficha lo pide aparte). */
    setTitle: (videoId: string, title: string) => {
      if (current.value?.videoId !== videoId || !title || current.value.title === title) return
      current.value = { ...current.value, title }
      if (player) player.iframe.title = messages.media.youtube.frameTitle(title)
    },
    /** El hueco del reproductor de la ficha `videoId` (`null`: se desmontó). */
    attach: (videoId: string, el: HTMLElement | null) => {
      if (el) anchored.value = { videoId, el }
      else if (anchored.value?.videoId === videoId) anchored.value = null
      place()
    },
  }
}
