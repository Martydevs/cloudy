// Comunicación con el reproductor incrustado oficial de YouTube por `postMessage`: el mismo protocolo que usa su IFrame
// Player API (`listening` → `onReady`, `infoDelivery`, `onStateChange`, `onError`; órdenes con `command`), sin cargar su
// script externo. La URL lleva `enablejsapi=1` y nuestro `origin` para que el reproductor acepte las órdenes. Si YouTube
// cambia el protocolo, el reproductor sigue sonando con sus propios controles y quien lo usa ve que no responde.

export const YOUTUBE_EMBED_ORIGIN = 'https://www.youtube-nocookie.com'

/** Cada cuánto se repite `listening` hasta que el reproductor responde. */
const LISTEN_INTERVAL_MS = 250

export type YoutubeEmbedState = 'unstarted' | 'ended' | 'playing' | 'paused' | 'buffering' | 'cued'

const STATES: Record<number, YoutubeEmbedState> = { [-1]: 'unstarted', 0: 'ended', 1: 'playing', 2: 'paused', 3: 'buffering', 5: 'cued' }

export interface YoutubeEmbedEvents {
  onReady: () => void
  onState: (state: YoutubeEmbedState) => void
  /** Segundos transcurridos y duración (0 si aún no se conoce). */
  onTime: (current: number, duration: number) => void
  /** Código de error de YouTube (p. ej. 101/150: el dueño no permite incrustarlo). */
  onError: (code: number) => void
}

export interface YoutubeEmbedConnection {
  command: (func: 'playVideo' | 'pauseVideo' | 'stopVideo' | 'seekTo', args?: unknown[]) => void
  dispose: () => void
}

/** URL del reproductor incrustado: arranca solo (se crea con un clic), en español y con el control por mensajes. */
export function youtubeEmbedUrl(videoId: string, { api = true }: { api?: boolean } = {}): string {
  const params = new URLSearchParams({ autoplay: '1', rel: '0', playsinline: '1', hl: 'es' })
  if (api && typeof window !== 'undefined') {
    params.set('enablejsapi', '1')
    params.set('origin', window.location.origin)
  }
  return `${YOUTUBE_EMBED_ORIGIN}/embed/${encodeURIComponent(videoId)}?${params}`
}

/** Escucha al reproductor de `iframe` y le manda órdenes. Solo acepta mensajes de ese iframe y del dominio de YouTube. */
export function connectYoutubeEmbed(iframe: HTMLIFrameElement, events: YoutubeEmbedEvents): YoutubeEmbedConnection {
  let ready = false
  let timer: ReturnType<typeof setInterval> | null = null
  let duration = 0

  function post(message: Record<string, unknown>) {
    iframe.contentWindow?.postMessage(JSON.stringify({ ...message, id: 1, channel: 'widget' }), YOUTUBE_EMBED_ORIGIN)
  }

  function stopListening() {
    if (timer) clearInterval(timer)
    timer = null
  }

  function onLoad() {
    // Cada carga del iframe (también la primera) vuelve a presentarse hasta que el reproductor conteste.
    ready = false
    stopListening()
    post({ event: 'listening' })
    timer = setInterval(() => post({ event: 'listening' }), LISTEN_INTERVAL_MS)
  }

  function markReady() {
    stopListening()
    if (ready) return
    ready = true
    events.onReady()
  }

  function onMessage(event: MessageEvent) {
    if (event.origin !== YOUTUBE_EMBED_ORIGIN || event.source !== iframe.contentWindow) return
    let data: { event?: string, info?: unknown }
    try {
      data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data
    }
    catch {
      return
    }
    if (!data || typeof data !== 'object') return
    switch (data.event) {
      case 'onReady':
        markReady()
        break
      case 'initialDelivery':
      case 'infoDelivery': {
        markReady()
        const info = (data.info ?? {}) as { currentTime?: unknown, duration?: unknown, playerState?: unknown }
        if (typeof info.duration === 'number' && Number.isFinite(info.duration)) duration = info.duration
        if (typeof info.currentTime === 'number' && Number.isFinite(info.currentTime)) events.onTime(info.currentTime, duration)
        if (typeof info.playerState === 'number' && STATES[info.playerState]) events.onState(STATES[info.playerState]!)
        break
      }
      case 'onStateChange':
        markReady()
        if (typeof data.info === 'number' && STATES[data.info]) events.onState(STATES[data.info]!)
        break
      case 'onError':
        if (typeof data.info === 'number') events.onError(data.info)
        break
    }
  }

  iframe.addEventListener('load', onLoad)
  window.addEventListener('message', onMessage)
  return {
    command: (func, args = []) => post({ event: 'command', func, args }),
    dispose: () => {
      stopListening()
      iframe.removeEventListener('load', onLoad)
      window.removeEventListener('message', onMessage)
    },
  }
}
