// T067 — Datos y acciones de la ficha (feature 005, FR-006–FR-008, FR-013): Descargar con formato o deshabilitado con
// el motivo, Crear lista y Abrir en ventana nueva (siempre disponible: el reproductor es el incrustado de YouTube).
import { beforeEach, describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import type { YoutubeVideoDetail } from '#shared/types/api'
import { BLOCK_REASON_MESSAGES } from '#shared/constants/youtube'
import YoutubeVideoMeta from '~/components/youtube/YoutubeVideoMeta.vue'
import type { Queryable } from './helpers/api'
import { buttonsWithText, calls, failWith, flush, mockApi, resetCalls } from './helpers/api'

const video = (changes: Partial<YoutubeVideoDetail> = {}): YoutubeVideoDetail => ({
  videoId: 'okShortVid1', title: 'Alabanza', channel: 'Iglesia', durationSeconds: 185, thumbnailUrl: null,
  availableHeights: [360, 720, 1080], downloadable: true, reason: null, ...changes,
})

const button = (wrapper: Queryable, text: string) => buttonsWithText(wrapper, text)[0]

beforeEach(() => {
  resetCalls()
  useState('youtube-downloads').value = { rows: [], groups: [] }
  useState('youtube-drive-imports').value = {}
  mockApi('POST', '/api/youtube/jobs', { jobId: 'f'.repeat(32), status: 'queued', format: 'mp3', progress: 0, items: [], downloadUrl: null, filename: null, sizeBytes: null, expiresAt: null })
})

describe('YoutubeVideoMeta', () => {
  it('título, canal, duración y calidades; Descargar → Audio MP3 encola ese video', async () => {
    const wrapper = await mountSuspended(YoutubeVideoMeta, { props: { video: video() } })
    // El título se ve, pero el encabezado con ese nombre es el `h1` de la página: aquí no se repite como encabezado.
    const title = wrapper.get('[data-video-title]')
    expect(title.text()).toBe('Alabanza')
    expect(title.attributes('aria-hidden')).toBe('true')
    expect(wrapper.find('h1, h2, h3').exists()).toBe(false)
    expect(wrapper.text()).toContain('Iglesia')
    expect(wrapper.text()).toContain('3:05')
    expect(wrapper.text()).toContain('Duración: 3 min 5 s')
    expect(wrapper.findAll('.badge').map(b => b.text())).toEqual(['1080p', '720p', '360p'])
    expect(wrapper.text()).toContain('Descarga solo contenido que el equipo tenga permiso de usar.')
    await button(wrapper, 'Descargar')!.trigger('click')
    await wrapper.findAll('[role="menuitemradio"]').find(o => o.text().includes('Audio MP3'))!.trigger('click')
    await flush()
    expect(calls.find(c => c.method === 'POST')?.body).toEqual({ videoIds: ['okShortVid1'], format: 'mp3' })
  })

  it('Guardar en el drive ofrece audio o video 720p y arranca la importación del video', async () => {
    mockApi('POST', '/api/youtube/jobs', failWith(503))
    const wrapper = await mountSuspended(YoutubeVideoMeta, { props: { video: video() } })
    await button(wrapper, 'Guardar en el drive')!.trigger('click')
    const options = wrapper.findAll('[role="menuitemradio"]')
    expect(options.map(o => o.text().trim())).toEqual(['Video 720p', 'Audio MP3'])
    await options.find(o => o.text().includes('Audio MP3'))!.trigger('click')
    await flush(10)
    expect(calls.find(c => c.method === 'POST')?.body).toEqual({ videoIds: ['okShortVid1'], format: 'mp3' })
    // El servicio dormido deja el error visible junto a las acciones y se puede volver a intentar.
    expect(wrapper.get('[role="alert"]').text()).toContain('Despertando el servicio')
    expect(button(wrapper, 'Guardar en el drive')!.attributes('disabled')).toBeUndefined()
  })

  it('muestra el avance de la importación (con la acción deshabilitada) y el aviso al terminar', async () => {
    const state = { videoId: 'okShortVid1', title: 'Alabanza', format: 'mp3', stage: 'uploading', progress: 40, message: null }
    useState('youtube-drive-imports').value = { okShortVid1: state }
    const wrapper = await mountSuspended(YoutubeVideoMeta, { props: { video: video() } })
    expect(wrapper.get('[role="status"]').text()).toContain('Subiendo al drive…')
    expect(wrapper.get('progress').attributes('value')).toBe('40')
    expect(button(wrapper, 'Guardar en el drive')!.attributes('disabled')).toBeDefined()

    useState('youtube-drive-imports').value = { okShortVid1: { ...state, stage: 'done', progress: 100, message: 'Alabanza.mp3' } }
    await flush()
    expect(wrapper.text()).toContain('«Alabanza.mp3» ya está en el drive')
    expect(wrapper.find('progress').exists()).toBe(false)
    expect(button(wrapper, 'Guardar en el drive')!.attributes('disabled')).toBeUndefined()
  })

  it('sin permiso de descarga, Guardar en el drive también queda deshabilitado', async () => {
    const wrapper = await mountSuspended(YoutubeVideoMeta, { props: { video: video({ downloadable: false, reason: 'too_long' }) } })
    expect(button(wrapper, 'Guardar en el drive')!.attributes('disabled')).toBeDefined()
  })

  it('sin 1080p avisa que se entregará la mayor calidad disponible', async () => {
    const wrapper = await mountSuspended(YoutubeVideoMeta, { props: { video: video({ availableHeights: [240, 480] }) } })
    await button(wrapper, 'Descargar')!.trigger('click')
    expect(wrapper.text()).toContain('se entregará la mayor calidad disponible')
  })

  it('no descargable: Descargar deshabilitado con el motivo en español', async () => {
    const wrapper = await mountSuspended(YoutubeVideoMeta, { props: { video: video({ downloadable: false, reason: 'too_long' }) } })
    expect(button(wrapper, 'Descargar')!.attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('Este video dura más de 30 minutos')
  })

  it('Abrir en ventana nueva y Crear lista están siempre habilitadas y avisan; no hay botón de pantalla completa propio', async () => {
    const wrapper = await mountSuspended(YoutubeVideoMeta, { props: { video: video() } })
    expect(button(wrapper, 'Abrir en ventana nueva')!.attributes('disabled')).toBeUndefined()
    expect(button(wrapper, 'Pantalla completa')).toBeUndefined()
    await button(wrapper, 'Abrir en ventana nueva')!.trigger('click')
    await button(wrapper, 'Crear lista')!.trigger('click')
    expect(wrapper.emitted('openWindow')).toHaveLength(1)
    expect(wrapper.emitted('playlist')).toHaveLength(1)
  })
})

describe('YoutubeVideoMeta · Mover a soundboard', () => {
  const state = (changes: Record<string, unknown> = {}) => ({
    okShortVid1: { videoId: 'okShortVid1', title: 'Alabanza', name: 'Aplausos', category: 'Juegos', stage: 'downloading', progress: 40, message: null, soundId: null, retry: null, ...changes },
  })
  const line = (wrapper: Awaited<ReturnType<typeof mountSuspended>>) => wrapper.get('[data-soundboard-import]')

  beforeEach(() => {
    useState('youtube-soundboard-imports').value = {}
  })

  it('un video descargable ofrece la acción, que solo avisa a la página (el diálogo confirma antes de pedir nada)', async () => {
    const wrapper = await mountSuspended(YoutubeVideoMeta, { props: { video: video() } })
    const action = button(wrapper, 'Mover a soundboard')!
    expect(action.attributes('disabled')).toBeUndefined()
    expect(action.attributes('aria-describedby')).toBeUndefined()
    await action.trigger('click')
    expect(wrapper.emitted('soundboard')).toHaveLength(1)
    expect(calls).toHaveLength(0)
    expect(wrapper.find('[data-soundboard-import]').exists()).toBe(false)
  })

  it('un video que no se puede descargar la deshabilita y la asocia al mismo motivo', async () => {
    const wrapper = await mountSuspended(YoutubeVideoMeta, { props: { video: video({ downloadable: false, reason: 'live' }) } })
    const action = button(wrapper, 'Mover a soundboard')!
    expect(action.attributes('disabled')).toBeDefined()
    expect(wrapper.get(`[id="${action.attributes('aria-describedby')}"]`).text()).toBe(BLOCK_REASON_MESSAGES.live)
    await action.trigger('click')
    expect(wrapper.emitted('soundboard')).toBeUndefined()
  })

  it('con un traslado en curso muestra su etapa y avance, y la acción sigue disponible para ver el diálogo', async () => {
    useState('youtube-soundboard-imports').value = state()
    const wrapper = await mountSuspended(YoutubeVideoMeta, { props: { video: video() } })
    expect(line(wrapper).get('[role="status"]').text()).toContain('Descargando del servicio…')
    expect(line(wrapper).text()).toContain('40 %')
    expect(line(wrapper).get('progress').attributes()).toMatchObject({ 'value': '40', 'aria-label': 'Descargando del servicio…' })
    expect(button(wrapper, 'Mover a soundboard')!.attributes('disabled')).toBeUndefined()
  })

  it.each([
    ['queued', 'En cola', false],
    ['preparing', 'Preparando el audio…', true],
    ['measuring', 'Revisando el audio…', true],
    ['uploading', 'Subiendo al soundboard…', true],
    ['saving', 'Guardando el sonido…', true],
  ])('etapa %s: «%s»', async (stage, text, bar) => {
    useState('youtube-soundboard-imports').value = state({ stage, progress: 0 })
    const wrapper = await mountSuspended(YoutubeVideoMeta, { props: { video: video() } })
    expect(line(wrapper).get('[role="status"]').text()).toContain(text)
    expect(line(wrapper).find('progress').exists()).toBe(bar)
    // Revisar y guardar no tienen porcentaje: la barra queda indeterminada.
    expect(line(wrapper).text().includes('%')).toBe(['preparing', 'uploading'].includes(stage))
  })

  it('el fallo se muestra como alerta y el final enlaza al sonido', async () => {
    useState('youtube-soundboard-imports').value = state({ stage: 'error', message: 'El panel ya tiene 300 sonidos.', retry: 'all' })
    const wrapper = await mountSuspended(YoutubeVideoMeta, { props: { video: video() } })
    expect(line(wrapper).attributes('role')).toBe('alert')
    expect(line(wrapper).text()).toBe('El panel ya tiene 300 sonidos.')

    useState('youtube-soundboard-imports').value = state({ stage: 'done', progress: 100, soundId: 's7' })
    await flush()
    expect(line(wrapper).attributes('role')).toBe('status')
    expect(line(wrapper).text()).toContain('“Aplausos” ya está en el soundboard')
    expect(line(wrapper).get('a').attributes('href')).toBe('/soundboard/s7')
    expect(line(wrapper).get('a').text()).toBe('Abrir en el soundboard')
  })
})
