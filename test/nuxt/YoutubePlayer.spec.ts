// T022/T067 — Reproductor (feature 005, research D5 revisado): la miniatura no carga nada de YouTube hasta pulsar Play;
// al pulsar crea el iframe oficial (dominio sin cookies) de toda la app sobre su hueco y avisa con `preconnect` al
// acercarse. Al desmontarse (otra página) el iframe sigue, fuera de la pantalla; al volver, se coloca otra vez sin recargar.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import YoutubePlayer from '~/components/youtube/YoutubePlayer.vue'
import { closeYoutubePlayback, useYoutubePlayback } from '~/composables/useYoutubePlayback'

const overlay = () => document.querySelector<HTMLElement>('[data-media-overlay="youtube"]')
const frames = () => [...document.querySelectorAll<HTMLIFrameElement>('[data-media-overlay="youtube"] iframe')]

afterEach(() => {
  closeYoutubePlayback()
})

const preconnects = () => [...document.head.querySelectorAll('link[rel="preconnect"]')].map(link => link.getAttribute('href'))

async function mount(props: Record<string, unknown> = {}) {
  return mountSuspended(YoutubePlayer, {
    props: { videoId: 'okShortVid1', poster: 'https://i.ytimg.com/vi/okShortVid1/hq.jpg', title: 'Alabanza', ...props },
    attachTo: document.body,
  })
}

describe('YoutubePlayer', () => {
  it('muestra la miniatura y el botón Reproducir, sin iframe ni conexiones a YouTube', async () => {
    const wrapper = await mount()
    expect(wrapper.find('iframe').exists()).toBe(false)
    const play = wrapper.get('button')
    expect(play.attributes('aria-label')).toBe('Reproducir: Alabanza')
    expect(wrapper.get('img').attributes('src')).toBe('https://i.ytimg.com/vi/okShortVid1/hq.jpg')
    expect(wrapper.get('[role="region"]').attributes('aria-label')).toBe('Reproductor: Alabanza')
    expect(preconnects()).toEqual([])
    wrapper.unmount()
  })

  it('al acercar el cursor abre la conexión con YouTube antes de pulsar', async () => {
    const wrapper = await mount()
    await wrapper.get('button').trigger('pointerenter')
    await vi.waitFor(() => expect(preconnects()).toEqual(['https://www.youtube-nocookie.com', 'https://i.ytimg.com']))
    wrapper.unmount()
  })

  it('al enfocar el botón (teclado) también la abre', async () => {
    const wrapper = await mount()
    await wrapper.get('button').trigger('focus')
    await vi.waitFor(() => expect(preconnects()).toContain('https://www.youtube-nocookie.com'))
    wrapper.unmount()
  })

  it('Reproducir crea el reproductor oficial de toda la app, en español y controlable, sobre su hueco', async () => {
    const wrapper = await mount()
    await wrapper.get('button').trigger('click')
    expect(wrapper.find('button').exists()).toBe(false)
    expect(wrapper.find('[data-youtube-slot]').exists()).toBe(true)
    // El iframe no está dentro del componente: va en una capa colgada de <body> que nunca se mueve.
    expect(wrapper.find('iframe').exists()).toBe(false)
    expect(frames()).toHaveLength(1)
    const frame = frames()[0]!
    const url = new URL(frame.getAttribute('src')!)
    expect(url.origin).toBe('https://www.youtube-nocookie.com')
    expect(url.pathname).toBe('/embed/okShortVid1')
    expect(Object.fromEntries(url.searchParams)).toEqual({ autoplay: '1', rel: '0', playsinline: '1', hl: 'es', enablejsapi: '1', origin: window.location.origin })
    expect(frame.getAttribute('title')).toBe('YouTube: Alabanza')
    expect(frame.getAttribute('allow')).toContain('fullscreen')
    expect(frame.allowFullscreen).toBe(true)
    expect(overlay()!.getAttribute('aria-hidden')).toBeNull()
    expect(useYoutubePlayback().current.value).toEqual({ videoId: 'okShortVid1', title: 'Alabanza' })
    wrapper.unmount()
  })

  it('al salir de la ficha el iframe sigue sonando fuera de la pantalla; al volver se coloca sin recargar ni duplicarse', async () => {
    const first = await mount()
    await first.get('button').trigger('click')
    const frame = frames()[0]!
    const src = frame.getAttribute('src')
    first.unmount()
    expect(frame.isConnected).toBe(true)
    expect(overlay()!.getAttribute('aria-hidden')).toBe('true')
    expect(overlay()!.inert).toBe(true)
    expect(overlay()!.style.left).toBe('-10000px')
    expect(useYoutubePlayback().anchoredId.value).toBeNull()

    const again = await mount()
    expect(again.find('button').exists()).toBe(false)
    expect(again.find('[data-youtube-slot]').exists()).toBe(true)
    expect(frames()).toEqual([frame])
    expect(frame.getAttribute('src')).toBe(src)
    expect(overlay()!.getAttribute('aria-hidden')).toBeNull()
    expect(useYoutubePlayback().anchoredId.value).toBe('okShortVid1')
    again.unmount()
  })

  it('sin miniatura propia usa la de YouTube; sin título, nombres genéricos; con autoplay arranca ya con su propio iframe', async () => {
    const idle = await mount({ poster: null, title: '' })
    expect(idle.get('img').attributes('src')).toBe('https://i.ytimg.com/vi/okShortVid1/hqdefault.jpg')
    expect(idle.get('button').attributes('aria-label')).toBe('Reproducir')
    expect(idle.get('[role="region"]').attributes('aria-label')).toBe('Reproductor')
    idle.unmount()

    // La ventana externa es otra pestaña: su iframe es propio y no pasa a la bandeja.
    const auto = await mount({ autoplay: true, title: '', fill: true })
    expect(auto.get('iframe').attributes('title')).toBe('Reproductor de YouTube')
    expect(auto.get('iframe').attributes('src')).not.toContain('enablejsapi')
    expect(auto.get('[role="region"]').classes()).toContain('flex-1')
    expect(useYoutubePlayback().current.value).toBeNull()
    auto.unmount()
  })

  it('otro video muestra su miniatura mientras el anterior sigue; reproducirlo lo reemplaza sin dejar dos', async () => {
    const wrapper = await mount()
    await wrapper.get('button').trigger('click')
    await wrapper.setProps({ videoId: 'lowResVid01' })
    expect(wrapper.find('[data-youtube-slot]').exists()).toBe(false)
    expect(wrapper.find('button').exists()).toBe(true)
    expect(frames()).toHaveLength(1)
    expect(useYoutubePlayback().anchoredId.value).toBeNull()

    await wrapper.get('button').trigger('click')
    expect(frames()).toHaveLength(1)
    expect(frames()[0]!.getAttribute('src')).toContain('/embed/lowResVid01')
    expect(useYoutubePlayback().current.value?.videoId).toBe('lowResVid01')
    wrapper.unmount()

    const auto = await mount({ autoplay: true })
    await auto.setProps({ videoId: 'lowResVid01' })
    expect(auto.get('iframe').attributes('src')).toContain('/embed/lowResVid01')
    auto.unmount()
  })

  it('el título que llega después se usa en la bandeja y en el iframe', async () => {
    const wrapper = await mount({ title: '' })
    await wrapper.get('button').trigger('click')
    await wrapper.setProps({ title: 'Alabanza nueva' })
    expect(useYoutubePlayback().current.value?.title).toBe('Alabanza nueva')
    expect(frames()[0]!.getAttribute('title')).toBe('YouTube: Alabanza nueva')
    wrapper.unmount()
  })
})
