// Lo que la bandeja de reproducción (`MediaTray`) muestra: una fila por cada cosa que suena o quedó en pausa fuera de sus
// controles completos. El video de YouTube, salvo en su ficha; la pista larga (sonido largo, audio o video del drive), salvo
// mientras su reproductor completo está en pantalla; y cada efecto corto activo, salvo en el panel, cuyas tarjetas ya los
// muestran. Las filas aparecen solas al salir de la página o de la vista previa; no hay una acción para «mandar» algo a la
// bandeja. `AppShell` monta la bandeja solo con alguna fila.
import { trackHref } from '~/composables/useLongPlayer'

export type MediaRowKind = 'youtube' | 'video' | 'audio' | 'effect'
export type MediaRowStatus = 'loading' | 'playing' | 'paused' | 'ended' | 'error' | 'unresponsive'

export interface MediaRow {
  key: string
  kind: MediaRowKind
  name: string
  /** La página con sus controles completos (los efectos no tienen: su lugar es el panel). */
  href: string | null
  status: MediaRowStatus
  /**
   * El avance, leído por la fila que lo pinta: el de un efecto cambia en cada cuadro y, como valor, reharía todas las
   * filas de la bandeja cada vez.
   */
  positionMs: () => number
  durationMs: number
  /** Texto del error, en su propia línea. */
  error: string | null
  /** Reproducir / pausar (no se ofrece en error ni sin respuesta). */
  toggle: (() => void) | null
  retry: (() => void) | null
  /** Quita la fila: cierra el reproductor o detiene el efecto. */
  close: () => void
  /** «Cerrar» (reproductor) o «Detener» (efecto). */
  closeKind: 'close' | 'stop'
}

export function useMediaTray() {
  const youtube = useYoutubePlayback()
  const long = useLongPlayer()
  const effects = useSoundPlayer()
  const t = messages.media

  const youtubeRow = computed<MediaRow | null>(() => {
    const video = youtube.current.value
    if (!video || youtube.anchoredId.value === video.videoId || youtube.status.value === 'idle') return null
    const status = youtube.status.value as MediaRowStatus
    return {
      key: `youtube:${video.videoId}`,
      kind: 'youtube',
      name: video.title || t.youtube.untitled,
      href: `/youtube/${video.videoId}`,
      status,
      positionMs: () => youtube.positionMs.value,
      durationMs: youtube.durationMs.value,
      error: status === 'error' ? t.youtube.failed : status === 'unresponsive' ? t.youtube.unresponsive : null,
      toggle: status === 'error' || status === 'unresponsive' ? null : youtube.toggle,
      retry: null,
      close: youtube.close,
      closeKind: 'close',
    }
  })

  const longRow = computed<MediaRow | null>(() => {
    const track = long.track.value
    if (!track || long.fullPlayerId.value === track.id || long.status.value === 'idle') return null
    const status = long.status.value as MediaRowStatus
    return {
      key: `long:${track.id}`,
      kind: track.kind === 'video' ? 'video' : 'audio',
      name: track.name,
      href: trackHref(track),
      status,
      positionMs: () => long.positionMs.value,
      durationMs: long.durationMs.value,
      error: status === 'error' ? (track.kind === 'video' ? messages.soundboard.longPlayer.failedVideo : messages.soundboard.longPlayer.failed) : null,
      toggle: long.toggle,
      retry: long.retry,
      close: long.close,
      closeKind: 'close',
    }
  })

  const effectRows = computed<MediaRow[]>(() => {
    if (effects.boardShown.value) return []
    const { status, sounds } = effects.state.value
    return Object.keys(status).flatMap((id) => {
      const sound = sounds[id]
      const current = status[id]
      if (!sound || !current || current === 'idle') return []
      return [{
        key: `effect:${id}`,
        kind: 'effect' as const,
        name: sound.name,
        href: null,
        status: current,
        positionMs: () => effects.positionOf(id),
        durationMs: sound.durationMs,
        error: current === 'error' ? t.effectFailed : null,
        toggle: () => effects.toggle(sound),
        retry: () => effects.retry(sound),
        close: () => effects.stop(id),
        closeKind: 'stop' as const,
      }]
    })
  })

  const rows = computed<MediaRow[]>(() => [youtubeRow.value, longRow.value, ...effectRows.value].filter((row): row is MediaRow => !!row))

  /** Los textos de las regiones en vivo de cada reproductor que la bandeja representa. */
  const announcements = computed(() => [
    youtubeRow.value ? youtube.announcement.value : '',
    longRow.value ? long.announcement.value : '',
    effectRows.value.length > 0 ? effects.state.value.announcement : '',
  ])

  return { rows, visible: computed(() => rows.value.length > 0), announcements }
}
