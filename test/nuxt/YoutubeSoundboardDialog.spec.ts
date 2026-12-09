// Diálogo de «Mover a soundboard» (change `youtube-soundboard-import`): el formulario (nombre propuesto del título,
// categorías existentes como sugerencia, validación con foco, panel lleno, un solo envío) y, con un traslado para el
// video, su avance, «Cancelar», el fallo con «Reintentar» / «Descartar» y el enlace al sonido al terminar.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import type { Sound } from '#shared/types/api'
import { SOUNDBOARD_MESSAGES } from '#shared/constants/soundboard'
import YoutubeSoundboardDialog from '~/components/youtube/YoutubeSoundboardDialog.vue'
import type { SoundboardImport } from '~/composables/useYoutubeSoundboardImport'
import type { Queryable } from './helpers/api'
import { buttonsWithText, calls, failWith, flush, mockApi, resetCalls } from './helpers/api'

const STATE = 'youtube-soundboard-imports'
const LONG_TITLE = `Aplausos del público en el concierto de Navidad, versión extendida ${'x'.repeat(30)}`
const sound = (id: string, category: string): Sound => ({
  id, name: `Sonido ${id}`, category, fileId: `f-${id}`, extension: 'mp3', durationMs: 4000,
  author: { userId: 'u1', name: 'Ana', active: true }, isFavorite: false, createdAt: '2026-12-01T00:00:00.000Z',
})
const item = (changes: Partial<SoundboardImport> = {}): SoundboardImport => ({
  videoId: 'okShortVid1', title: 'Alabanza', name: 'Aplausos', category: 'Juegos', stage: 'downloading', progress: 40, message: null, soundId: null, retry: null, ...changes,
})

const button = (wrapper: Queryable, text: string) => buttonsWithText(wrapper, text)[0]
const jobPosts = () => calls.filter(c => c.method === 'POST' && c.url === '/api/youtube/jobs')
const setImport = (value: SoundboardImport | null) => {
  useState(STATE).value = value ? { [value.videoId]: value } : {}
}

async function mountDialog(videoTitle = 'Alabanza') {
  const wrapper = await mountSuspended(YoutubeSoundboardDialog, { props: { videoId: 'okShortVid1', videoTitle }, attachTo: document.body })
  await flush()
  return wrapper
}
type Wrapper = Awaited<ReturnType<typeof mountDialog>>
const field = (wrapper: Wrapper, label: string) => {
  const found = wrapper.findAll('label').find(l => l.text() === label)!
  return wrapper.get<HTMLInputElement>(`[id="${found.attributes('for')}"]`)
}
const describedBy = (wrapper: Wrapper, element: Element) =>
  (element.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean).map(id => wrapper.get(`[id="${id}"]`).text()).join(' ')

let mounted: Wrapper | null = null
async function open(videoTitle?: string) {
  mounted = await mountDialog(videoTitle)
  return mounted
}

beforeEach(() => {
  resetCalls()
  useToast().toasts.value = []
  setImport(null)
  mockApi('GET', '/api/soundboard/sonidos', { items: [sound('1', 'Transiciones'), sound('2', 'Juegos'), sound('3', 'Juegos'), sound('4', 'Ánimo')] })
  // El servicio no responde: un traslado empezado se queda «Preparando».
  mockApi('POST', '/api/youtube/jobs', () => new Promise(() => {}))
  mockApi('POST', '/api/soundboard/sonidos/descartar', { discarded: true, registered: false })
})

afterEach(async () => {
  const board = useYoutubeSoundboardImport()
  for (const entry of board.list.value) board.cancel(entry.videoId)
  await flush()
  mounted?.unmount()
  mounted = null
  setImport(null)
})

describe('YoutubeSoundboardDialog · formulario', () => {
  it('se abre como diálogo con título, dice que el video sigue en YouTube y propone el título como nombre', async () => {
    const wrapper = await open()
    const dialog = wrapper.get('dialog')
    expect((dialog.element as HTMLDialogElement).open).toBe(true)
    expect(wrapper.get(`[id="${dialog.attributes('aria-labelledby')}"]`).text()).toBe('Mover a soundboard')
    expect(wrapper.text()).toContain('El video sigue en YouTube: se guarda una copia de su audio en el soundboard.')
    expect(field(wrapper, 'Nombre del sonido').element.value).toBe('Alabanza')
    expect(field(wrapper, 'Categoría').element.value).toBe('')
    // Abrir no pide nada al servicio de YouTube ni al drive: solo las sugerencias.
    expect(calls.map(c => `${c.method} ${c.url}`)).toEqual(['GET /api/soundboard/sonidos'])
  })

  it('un título de más de 60 caracteres se recorta a los primeros 60 y se puede editar', async () => {
    const wrapper = await open(LONG_TITLE)
    const name = field(wrapper, 'Nombre del sonido')
    expect(name.element.value).toBe(LONG_TITLE.slice(0, 60))
    await name.setValue('Aplausos')
    expect(name.element.value).toBe('Aplausos')
  })

  it('sugiere las categorías existentes, sin repetir y en orden alfabético', async () => {
    const wrapper = await open()
    const category = field(wrapper, 'Categoría')
    const options = wrapper.get(`datalist[id="${category.attributes('list')}"]`).findAll('option').map(o => o.attributes('value'))
    expect(options).toEqual(['Ánimo', 'Juegos', 'Transiciones'])
    expect(describedBy(wrapper, category.element)).toContain('Elige una existente o escribe una nueva.')
  })

  it('si las sugerencias no cargan, la categoría se escribe libre y se puede confirmar', async () => {
    mockApi('GET', '/api/soundboard/sonidos', failWith(500))
    const wrapper = await open()
    expect(wrapper.findAll('datalist option')).toHaveLength(0)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    await field(wrapper, 'Categoría').setValue('Nueva')
    await wrapper.get('form').trigger('submit')
    await flush()
    expect(jobPosts()).toHaveLength(1)
  })

  it('con el nombre vacío dice qué cambiar junto al campo, lleva el foco ahí y no empieza nada', async () => {
    const wrapper = await open()
    const name = field(wrapper, 'Nombre del sonido')
    await name.setValue('   ')
    await field(wrapper, 'Categoría').setValue('Juegos')
    await wrapper.get('form').trigger('submit')
    await flush()
    expect(name.attributes('aria-invalid')).toBe('true')
    expect(describedBy(wrapper, name.element)).not.toBe('')
    expect(document.activeElement).toBe(name.element)
    expect(jobPosts()).toHaveLength(0)
    expect(useYoutubeSoundboardImport().hasImports.value).toBe(false)
  })

  it('con la categoría vacía o de más de 40 caracteres el foco va a la categoría y no empieza nada', async () => {
    const wrapper = await open()
    const category = field(wrapper, 'Categoría')
    await wrapper.get('form').trigger('submit')
    await flush()
    expect(category.attributes('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(category.element)

    await category.setValue('c'.repeat(41))
    await wrapper.get('form').trigger('submit')
    await flush()
    expect(describedBy(wrapper, category.element)).toContain('40')
    expect(document.activeElement).toBe(category.element)
    expect(jobPosts()).toHaveLength(0)
  })

  it('confirmar empieza un solo traslado aunque se envíe dos veces, y muestra su avance en lugar del formulario', async () => {
    const wrapper = await open()
    await field(wrapper, 'Nombre del sonido').setValue('  Aplausos  ')
    await field(wrapper, 'Categoría').setValue('juegos')
    const form = wrapper.get('form')
    void form.trigger('submit')
    void form.trigger('submit')
    await flush(10)
    expect(jobPosts().map(c => c.body)).toEqual([{ videoIds: ['okShortVid1'], format: 'mp3' }])
    expect(useYoutubeSoundboardImport().of('okShortVid1')).toMatchObject({ name: 'Aplausos', category: 'juegos', stage: 'preparing' })
    expect(wrapper.find('form').exists()).toBe(false)
    expect(wrapper.get('[data-view="progress"]').text()).toContain('Preparando el audio…')
    // El foco no se queda en un botón que ya no existe.
    expect(document.activeElement).toBe(wrapper.get('[data-view="progress"]').element)
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('con el panel lleno lo dice antes de bajar nada y no deja confirmar', async () => {
    mockApi('GET', '/api/soundboard/sonidos', { items: Array.from({ length: 300 }, (_, i) => sound(String(i), 'Juegos')) })
    const wrapper = await open()
    const confirm = wrapper.get<HTMLButtonElement>('button[type="submit"]')
    expect(confirm.element.disabled).toBe(true)
    expect(describedBy(wrapper, confirm.element)).toBe(SOUNDBOARD_MESSAGES.soundboardFull)
    await field(wrapper, 'Categoría').setValue('Juegos')
    await wrapper.get('form').trigger('submit')
    await flush()
    expect(jobPosts()).toHaveLength(0)
  })

  it('cerrar sin confirmar (botón, fondo o Escape) no pide nada', async () => {
    const wrapper = await open()
    await wrapper.get('button[aria-label="Cerrar"]').trigger('click')
    await wrapper.get('.modal-backdrop button').trigger('click')
    await wrapper.get('dialog').trigger('cancel')
    await button(wrapper, 'Cancelar')!.trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(4)
    expect(calls.filter(c => c.method !== 'GET')).toHaveLength(0)
  })
})

describe('YoutubeSoundboardDialog · con un traslado para el video', () => {
  it('al reabrir muestra el avance y «Cancelar», sin campos que reenviar', async () => {
    setImport(item())
    const wrapper = await open()
    expect(wrapper.find('form').exists()).toBe(false)
    expect(wrapper.findAll('input')).toHaveLength(0)
    const view = wrapper.get('[data-view="progress"]')
    expect(view.text()).toContain('Aplausos')
    expect(view.text()).toContain('Descargando del servicio…')
    expect(view.text()).toContain('40 %')
    expect(wrapper.get('progress').attributes()).toMatchObject({ 'value': '40', 'aria-label': 'Avance de Aplausos' })
    // El lector de pantalla oye la etapa y el avance de 25 en 25.
    expect(wrapper.get('[role="status"]').text()).toBe('Descargando del servicio… 25 %')
    expect(button(wrapper, 'Cancelar')).toBeDefined()
    expect(button(wrapper, 'Reintentar')).toBeUndefined()
  })

  it.each([
    ['queued', 'En cola', false, true],
    ['measuring', 'Revisando el audio…', true, true],
    ['saving', 'Guardando el sonido…', true, false],
  ] as const)('en la etapa %s dice «%s» (sin porcentaje) y ofrece «Cancelar» solo si se puede', async (stage, text, bar, cancellable) => {
    setImport(item({ stage, progress: 0 }))
    const wrapper = await open()
    expect(wrapper.get('[role="status"]').text()).toBe(text)
    expect(wrapper.get('[data-view="progress"]').text()).not.toContain('%')
    expect(wrapper.find('progress').exists()).toBe(bar)
    if (bar) expect(wrapper.get('progress').attributes('value')).toBeUndefined()
    expect(!!button(wrapper, 'Cancelar')).toBe(cancellable)
  })

  it('«Cancelar» detiene el traslado y vuelve al formulario; cerrar el diálogo no lo detiene', async () => {
    const wrapper = await open()
    await field(wrapper, 'Categoría').setValue('Juegos')
    await wrapper.get('form').trigger('submit')
    await flush(10)
    await button(wrapper, 'Cerrar')!.trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(useYoutubeSoundboardImport().of('okShortVid1')?.stage).toBe('preparing')

    await button(wrapper, 'Cancelar')!.trigger('click')
    await flush(10)
    expect(useYoutubeSoundboardImport().of('okShortVid1')).toBeNull()
    expect(wrapper.find('form').exists()).toBe(true)
    expect(document.activeElement).toBe(field(wrapper, 'Nombre del sonido').element)
  })

  it('un fallo muestra el motivo con «Reintentar» y «Descartar»', async () => {
    setImport(item({ stage: 'error', message: 'YouTube bloqueó la descarga.', retry: 'all' }))
    const wrapper = await open()
    expect(wrapper.get('[role="alert"]').text()).toBe('YouTube bloqueó la descarga.')
    expect(wrapper.find('progress').exists()).toBe(false)
    expect(button(wrapper, 'Cancelar')).toBeUndefined()

    await button(wrapper, 'Reintentar')!.trigger('click')
    await flush(10)
    expect(jobPosts()).toHaveLength(1)
    expect(wrapper.get('[data-view="progress"]').text()).toContain('Preparando el audio…')
  })

  it('«Descartar» quita el traslado fallido y vuelve al formulario', async () => {
    setImport(item({ stage: 'error', message: 'No se pudo.', retry: 'register' }))
    const wrapper = await open()
    await button(wrapper, 'Descartar')!.trigger('click')
    await flush()
    expect(useYoutubeSoundboardImport().hasImports.value).toBe(false)
    expect(wrapper.find('form').exists()).toBe(true)
  })

  it('si la sesión cambió no ofrece «Reintentar», solo «Descartar»', async () => {
    setImport(item({ stage: 'error', message: messages.common.sessionChanged, retry: null }))
    const wrapper = await open()
    expect(button(wrapper, 'Reintentar')).toBeUndefined()
    expect(button(wrapper, 'Descartar')).toBeDefined()
  })

  it('al terminar con el diálogo abierto enlaza al sonido, sin navegar ni cerrarse', async () => {
    setImport(item({ stage: 'saving', progress: 100 }))
    const wrapper = await open()
    setImport(item({ stage: 'done', progress: 100, soundId: 's9' }))
    await flush()
    expect(wrapper.get('[data-view="progress"]').text()).toContain('“Aplausos” ya está en el soundboard')
    const link = wrapper.get('a')
    expect(link.text()).toBe('Abrir en el soundboard')
    expect(link.attributes('href')).toBe('/soundboard/s9')
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(button(wrapper, 'Cancelar')).toBeUndefined()
  })

  it('abrirlo de nuevo sobre un traslado ya terminado ofrece el formulario otra vez', async () => {
    setImport(item({ stage: 'done', progress: 100, soundId: 's9' }))
    const wrapper = await open()
    expect(wrapper.find('form').exists()).toBe(true)
    expect(useYoutubeSoundboardImport().hasImports.value).toBe(false)
    expect(calls.filter(c => c.method !== 'GET')).toHaveLength(0)
  })
})
