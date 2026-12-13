// Reproducción que sigue al cambiar de página y su bandeja: el reproductor de YouTube (órdenes y estado por `postMessage`,
// sin decir «Sonando» antes de que el reproductor lo confirme, sin respuesta → aviso), el video del drive (capa colgada de
// <body>, sobre su hueco en la vista previa y fuera de la pantalla al salir, con recuperación de la URL firmada), los efectos
// cortos fuera del panel (una fila por efecto, plegable con varias) y el cierre de sesión, que lo detiene todo sin que un
// evento tardío de la sesión anterior lo reviva.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import type { FileItem } from '#shared/types/api'
import MediaTray from '~/components/media/MediaTray.vue'
import FilePreview from '~/components/files/FilePreview.vue'
import YoutubePlayer from '~/components/youtube/YoutubePlayer.vue'
import { useLongPlayer } from '~/composables/useLongPlayer'
import { useSoundPlayer } from '~/composables/useSoundPlayer'
import { useYoutubePlayback, YOUTUBE_COMMAND_TIMEOUT_MS, YOUTUBE_READY_TIMEOUT_MS } from '~/composables/useYoutubePlayback'
import { stopAllMedia } from '~/utils/stop-all-media'
import { flush } from './helpers/api'

// howler simulado: carga al instante y avisa al reproducir y al terminar.
const howls = vi.hoisted(() => [] as { options: Record<string, (...args: unknown[]) => void>, end: () => void }[])
vi.mock('howler', () => {
  class Howl {
    options: Record<string, (...args: unknown[]) => void>
    constructor(options: Record<string, (...args: unknown[]) => void>) {
      this.options = options
      howls.push(this)
    }

    state() {
      return 'loaded'
    }

    play() {
      this.options.onplay?.(1)
      return 1
    }

    pause() {}
    stop() {
      this.options.onstop?.(1)
    }

    seek() {
      return 0
    }

    end() {
      this.options.onend?.(1)
    }

    unload() {}
  }
  return { Howl, Howler: { volume: () => {} } }
})

const YT = 'https://www.youtube-nocookie.com'
const ytOverlay = () => document.querySelector<HTMLElement>('[data-media-overlay="youtube"]')
const ytFrame = () => document.querySelector<HTMLIFrameElement>('[data-media-overlay="youtube"] iframe')
const videoOverlay = () => document.querySelector<HTMLElement>('[data-media-overlay="video"]')
const videoEl = () => document.querySelector<HTMLVideoElement>('[data-media-overlay="video"] video')

/** Un mensaje del reproductor de YouTube (`source`: su ventana; se puede falsear para probar que se ignora). */
function fromEmbed(data: unknown, { origin = YT, source = ytFrame()?.contentWindow }: { origin?: string, source?: unknown } = {}) {
  window.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data), origin, source: source as Window }))
}

function effect(id: string, name: string) {
  return { id, name, fileId: `file-${id}`, extension: 'mp3', durationMs: 4000 }
}

function videoFile(changes: Partial<FileItem> = {}): FileItem {
  return {
    id: 'v1',
    folderId: null,
    name: 'Ensayo.mp4',
    extension: 'mp4',
    mimeType: 'video/mp4',
    category: 'video',
    sizeBytes: 1000,
    hasThumbnail: false,
    hasPreview: false,
    origin: 'team',
    uploadedBy: null,
    guestName: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...changes,
  }
}

beforeEach(() => {
  howls.length = 0
  // happy-dom no reproduce: `play()` y `pause()` solo avisan como el navegador.
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
    this.dispatchEvent(new Event('play'))
    this.dispatchEvent(new Event('playing'))
    return Promise.resolve()
  })
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
    this.dispatchEvent(new Event('pause'))
  })
})

afterEach(() => {
  stopAllMedia()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('YouTube · control por mensajes', () => {
  async function started() {
    const page = await mountSuspended(YoutubePlayer, { props: { videoId: 'okShortVid1', title: 'Alabanza' }, attachTo: document.body })
    await page.get('button').trigger('click')
    return page
  }

  it('no dice «Sonando» hasta que el reproductor lo confirma; sigue su avance; ignora mensajes de otros', async () => {
    const page = await started()
    const yt = useYoutubePlayback()
    expect(yt.status.value).toBe('loading')
    fromEmbed({ event: 'infoDelivery', info: { playerState: 1, currentTime: 30, duration: 120 } }, { origin: 'https://otro.example' })
    fromEmbed({ event: 'infoDelivery', info: { playerState: 1, currentTime: 30, duration: 120 } }, { source: window })
    expect(yt.status.value).toBe('loading')
    fromEmbed({ event: 'onReady' })
    fromEmbed({ event: 'infoDelivery', info: { playerState: 1, currentTime: 30, duration: 120 } })
    expect(yt.status.value).toBe('playing')
    expect([yt.positionMs.value, yt.durationMs.value]).toEqual([30_000, 120_000])
    expect(yt.announcement.value).toBe('Reproduciendo Alabanza')
    page.unmount()
  })

  it('al cargar el iframe se presenta (`listening`) y pausar o reproducir le manda la orden', async () => {
    const page = await started()
    // happy-dom no carga la página del iframe: su ventana es un doble que solo recibe mensajes.
    const post = vi.fn()
    Object.defineProperty(ytFrame()!, 'contentWindow', { value: { postMessage: post }, configurable: true })
    ytFrame()!.dispatchEvent(new Event('load'))
    expect(JSON.parse(post.mock.calls[0]![0] as string)).toMatchObject({ event: 'listening', channel: 'widget' })
    expect(post.mock.calls[0]![1]).toBe(YT)
    fromEmbed({ event: 'onStateChange', info: 1 })
    const yt = useYoutubePlayback()
    yt.toggle()
    expect(JSON.parse(post.mock.lastCall![0] as string)).toMatchObject({ event: 'command', func: 'pauseVideo', args: [] })
    fromEmbed({ event: 'onStateChange', info: 2 })
    expect(yt.status.value).toBe('paused')
    yt.toggle()
    expect(JSON.parse(post.mock.lastCall![0] as string)).toMatchObject({ event: 'command', func: 'playVideo' })
    expect(yt.status.value).toBe('loading')
    page.unmount()
  })

  it('sin respuesta del reproductor, la bandeja lo dice y no ofrece reproducir ni pausar', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const page = await started()
    page.unmount()
    vi.advanceTimersByTime(YOUTUBE_READY_TIMEOUT_MS)
    expect(useYoutubePlayback().status.value).toBe('unresponsive')
    vi.useRealTimers()
    const tray = await mountSuspended(MediaTray)
    const row = tray.get('li[data-kind="youtube"]')
    expect(row.get('[data-error]').text()).toContain('No podemos controlar este video desde aquí')
    expect(row.find('button[aria-label="Pausar Alabanza"]').exists()).toBe(false)
    expect(row.find('button[aria-label="Reproducir Alabanza"]').exists()).toBe(false)
    expect(row.get('a[aria-label="Abrir Alabanza"]').attributes('href')).toBe('/youtube/okShortVid1')
    await row.get('button[aria-label="Cerrar el reproductor de Alabanza"]').trigger('click')
    expect(ytOverlay()).toBeNull()
    tray.unmount()
  })

  // Regresión (navegador, dev): un iframe que dejó de contestar dejaba la bandeja en «Cargando» para siempre.
  it('si «Reproducir» no recibe respuesta, la bandeja dice que no responde; un estado posterior lo recupera', async () => {
    const page = await started()
    fromEmbed({ event: 'onStateChange', info: 2 })
    page.unmount()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const yt = useYoutubePlayback()
    yt.play()
    expect(yt.status.value).toBe('loading')
    vi.advanceTimersByTime(YOUTUBE_COMMAND_TIMEOUT_MS - 1)
    expect(yt.status.value).toBe('loading')
    vi.advanceTimersByTime(1)
    expect(yt.status.value).toBe('unresponsive')
    fromEmbed({ event: 'onStateChange', info: 1 })
    expect(yt.status.value).toBe('playing')

    // Con respuesta a tiempo, el plazo no hace nada.
    yt.pause()
    fromEmbed({ event: 'onStateChange', info: 2 })
    yt.play()
    fromEmbed({ event: 'onStateChange', info: 1 })
    vi.advanceTimersByTime(YOUTUBE_COMMAND_TIMEOUT_MS)
    expect(yt.status.value).toBe('playing')
  })

  // Regresión (revisión): listo pero sin informar nunca un estado, la bandeja se quedaba en «Cargando» para siempre.
  it('si el reproductor avisa que está listo pero no informa ningún estado, la bandeja dice que no responde', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const page = await started()
    page.unmount()
    const yt = useYoutubePlayback()
    fromEmbed({ event: 'onReady' })
    vi.advanceTimersByTime(YOUTUBE_READY_TIMEOUT_MS)
    expect(yt.status.value).toBe('unresponsive')
    fromEmbed({ event: 'onStateChange', info: 1 })
    expect(yt.status.value).toBe('playing')
  })

  it('un error de YouTube (no se puede incrustar) se dice en la bandeja, sin «Sonando»', async () => {
    const page = await started()
    page.unmount()
    fromEmbed({ event: 'onError', info: 150 })
    const tray = await mountSuspended(MediaTray)
    const row = tray.get('li[data-kind="youtube"]')
    expect(row.attributes('data-status')).toBe('error')
    expect(row.text()).toContain('YouTube no deja reproducir este video aquí')
    expect(row.text()).not.toContain('Sonando')
    tray.unmount()
  })
})

describe('YouTube · bandeja', () => {
  it('fuera de la ficha muestra sus controles (no el video); en la ficha no se repite; sin reproducir no aparece', async () => {
    let page = await mountSuspended(YoutubePlayer, { props: { videoId: 'okShortVid1', title: 'Alabanza' }, attachTo: document.body })
    page.unmount()
    expect(useMediaTray().visible.value).toBe(false)

    page = await mountSuspended(YoutubePlayer, { props: { videoId: 'okShortVid1', title: 'Alabanza' }, attachTo: document.body })
    await page.get('button').trigger('click')
    fromEmbed({ event: 'infoDelivery', info: { playerState: 1, currentTime: 60, duration: 120 } })
    const tray = await mountSuspended(MediaTray)
    expect(tray.find('section').exists()).toBe(false)

    page.unmount()
    await flush()
    const row = tray.get('li[data-kind="youtube"]')
    expect(row.find('iframe').exists()).toBe(false)
    expect(row.get('a').attributes('href')).toBe('/youtube/okShortVid1')
    expect(row.text()).toContain('YouTube · 1:00 / 2:00 · Sonando')
    expect(row.get('progress').attributes('value')).toBe('50')
    expect(ytFrame()!.isConnected).toBe(true)

    // Volver a la ficha: el mismo iframe, sin la fila.
    page = await mountSuspended(YoutubePlayer, { props: { videoId: 'okShortVid1', title: 'Alabanza' }, attachTo: document.body })
    await flush()
    expect(tray.find('section').exists()).toBe(false)
    page.unmount()
    tray.unmount()
  })
})

describe('video del drive', () => {
  it('se ve sobre su hueco; al salir sigue sonando fuera de la pantalla con su fila; al volver se coloca sin empezar de nuevo', async () => {
    let preview = await mountSuspended(FilePreview, { props: { file: videoFile() }, attachTo: document.body })
    expect(videoEl()).toBeNull()
    await preview.get('button[aria-label="Reproducir Ensayo.mp4"]').trigger('click')
    await flush()
    const video = videoEl()!
    expect(video.getAttribute('src')).toBe('/api/files/v1/content?stream=1')
    expect(preview.find('[data-video-slot]').exists()).toBe(true)
    expect(video.controls).toBe(true)
    expect(videoOverlay()!.getAttribute('aria-hidden')).toBeNull()
    const tray = await mountSuspended(MediaTray)
    expect(tray.find('section').exists()).toBe(false)

    video.currentTime = 42
    preview.unmount()
    await flush()
    expect(video.isConnected).toBe(true)
    expect(video.controls).toBe(false)
    expect(videoOverlay()!.getAttribute('aria-hidden')).toBe('true')
    const row = tray.get('li[data-kind="video"]')
    expect(row.get('a').attributes('href')).toBe('/archivos/ver/v1')
    await row.get('button[aria-label="Pausar Ensayo.mp4"]').trigger('click')
    expect(useLongPlayer().status.value).toBe('paused')

    preview = await mountSuspended(FilePreview, { props: { file: videoFile() }, attachTo: document.body })
    await flush()
    expect(videoEl()).toBe(video)
    expect(video.currentTime).toBe(42)
    expect(video.controls).toBe(true)
    expect(tray.find('section').exists()).toBe(false)
    preview.unmount()
    tray.unmount()
  })

  it('si la URL firmada vence, vuelve a pedirla en el mismo punto; si falla otra vez, error con «Reintentar»', async () => {
    const preview = await mountSuspended(FilePreview, { props: { file: videoFile() }, attachTo: document.body })
    await preview.get('button[aria-label="Reproducir Ensayo.mp4"]').trigger('click')
    const video = videoEl()!
    video.currentTime = 90
    video.dispatchEvent(new Event('error'))
    expect(video.getAttribute('src')).toBe('/api/files/v1/content?stream=1')
    expect(useLongPlayer().status.value).not.toBe('error')
    expect(useLongPlayer().positionMs.value).toBe(90_000)
    video.dispatchEvent(new Event('error'))
    await flush()
    expect(useLongPlayer().status.value).toBe('error')
    expect(preview.get('[role="alert"]').text()).toContain('No pudimos reproducir el video.')
    // La región en vivo también habla del video, no del audio.
    expect(useLongPlayer().announcement.value).toContain('No pudimos reproducir el video.')
    await preview.get('[role="alert"] button').trigger('click')
    expect(useLongPlayer().status.value).toBe('playing')
    preview.unmount()
  })

  it('otro archivo en la misma vista previa: el video que suena pasa a la bandeja y su capa sale de la pantalla', async () => {
    const preview = await mountSuspended(FilePreview, { props: { file: videoFile() }, attachTo: document.body })
    await preview.get('button[aria-label="Reproducir Ensayo.mp4"]').trigger('click')
    await flush()
    const tray = await mountSuspended(MediaTray)
    expect(tray.find('section').exists()).toBe(false)
    await preview.setProps({ file: videoFile({ id: 'v2', name: 'Otro.mp4' }) })
    await flush()
    expect(useLongPlayer().fullPlayerId.value).toBe('v2')
    expect(tray.get('li[data-kind="video"]').get('a').attributes('href')).toBe('/archivos/ver/v1')
    expect(videoOverlay()!.getAttribute('aria-hidden')).toBe('true')
    expect(videoEl()!.controls).toBe(false)
    preview.unmount()
    tray.unmount()
  })

  it('un audio del drive tampoco se corta: misma pista larga, con su página de vuelta', async () => {
    useLongPlayer().open(fileTrack(videoFile({ id: 'a1', name: 'Ensayo.mp3', category: 'audio', extension: 'mp3' })), { autoplay: true })
    const tray = await mountSuspended(MediaTray)
    const row = tray.get('li[data-kind="audio"]')
    expect(row.get('a').attributes('href')).toBe('/archivos/ver/a1')
    expect(videoOverlay()).toBeNull()
    tray.unmount()
  })
})

describe('efectos fuera del panel', () => {
  it('una fila por efecto, con pausa / reanudar y detener; el panel en pantalla los oculta', async () => {
    const player = useSoundPlayer()
    await player.toggle(effect('a', 'Aplausos'))
    await player.toggle(effect('b', 'Tambores'))
    await flush()
    const tray = await mountSuspended(MediaTray)
    expect(tray.findAll('li[data-kind="effect"]').map(li => li.find('.font-medium').text())).toEqual(['Aplausos', 'Tambores'])
    expect(tray.text()).toContain('Reproduciendo · 2')
    // Los efectos no tienen página propia.
    expect(tray.find('li[data-kind="effect"] a').exists()).toBe(false)

    await tray.get('button[aria-label="Pausar Aplausos"]').trigger('click')
    await flush()
    expect(player.statusOf('a')).toBe('paused')
    await tray.get('button[aria-label="Reanudar Aplausos"]').trigger('click')
    await flush()
    expect(player.statusOf('a')).toBe('playing')

    await tray.get('button[aria-label="Detener Tambores"]').trigger('click')
    await flush()
    expect(player.statusOf('b')).toBe('idle')
    expect(tray.findAll('li[data-kind="effect"]')).toHaveLength(1)
    // Con una sola fila no hay encabezado ni pliegue.
    expect(tray.text()).not.toContain('Reproduciendo ·')

    player.setBoardShown(true)
    await nextTick()
    expect(tray.find('section').exists()).toBe(false)
    player.setBoardShown(false)
    tray.unmount()
  })

  it('un efecto que termina deja la bandeja sin interrumpir a la pista larga', async () => {
    useLongPlayer().open({ id: 'l1', name: 'Prédica', category: 'Cultos', fileId: 'f-l1', durationMs: 600_000 }, { autoplay: true })
    await useSoundPlayer().toggle(effect('a', 'Aplausos'))
    await flush()
    const tray = await mountSuspended(MediaTray)
    expect(tray.findAll('li').map(li => li.attributes('data-kind'))).toEqual(['audio', 'effect'])
    howls[0]!.end()
    await flush()
    expect(tray.findAll('li').map(li => li.attributes('data-kind'))).toEqual(['audio'])
    expect(useLongPlayer().status.value).toBe('playing')
    tray.unmount()
  })

  it('con varias filas se puede plegar la lista y volver a abrirla', async () => {
    const player = useSoundPlayer()
    await player.toggle(effect('a', 'Aplausos'))
    await player.toggle(effect('b', 'Tambores'))
    await flush()
    const tray = await mountSuspended(MediaTray)
    const toggle = tray.get('button[aria-label="Ocultar la lista de reproducción"]')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    const list = tray.get(`#${toggle.attributes('aria-controls')}`)
    expect(list.classes()).toEqual(expect.arrayContaining(['max-h-[30dvh]', 'overflow-y-auto']))
    await toggle.trigger('click')
    expect((list.element as HTMLElement).style.display).toBe('none')
    expect(tray.get('button[aria-label="Mostrar la lista de reproducción"]').attributes('aria-expanded')).toBe('false')
    tray.unmount()
  })
})

describe('al cerrar sesión', () => {
  it('se detiene todo y la bandeja se va; un mensaje tardío del reproductor anterior no revive nada', async () => {
    const page = await mountSuspended(YoutubePlayer, { props: { videoId: 'okShortVid1', title: 'Alabanza' }, attachTo: document.body })
    await page.get('button').trigger('click')
    page.unmount()
    const oldWindow = ytFrame()!.contentWindow
    const preview = await mountSuspended(FilePreview, { props: { file: videoFile() }, attachTo: document.body })
    await preview.get('button[aria-label="Reproducir Ensayo.mp4"]').trigger('click')
    preview.unmount()
    await useSoundPlayer().toggle(effect('a', 'Aplausos'))
    await flush()
    const tray = await mountSuspended(MediaTray)
    expect(tray.findAll('li')).toHaveLength(3)

    stopAllMedia()
    await flush()
    expect(tray.find('section').exists()).toBe(false)
    expect(ytOverlay()).toBeNull()
    expect(videoOverlay()).toBeNull()
    expect(useSoundPlayer().statusOf('a')).toBe('idle')

    fromEmbed({ event: 'infoDelivery', info: { playerState: 1, currentTime: 5, duration: 10 } }, { source: oldWindow })
    howls[0]!.options.onplay?.(1)
    await flush()
    expect(useYoutubePlayback().status.value).toBe('idle')
    expect(useSoundPlayer().statusOf('a')).toBe('idle')
    expect(tray.find('section').exists()).toBe(false)
    tray.unmount()
  })
})
