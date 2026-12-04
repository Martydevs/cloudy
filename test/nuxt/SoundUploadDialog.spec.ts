// «Subir sonido»: revisa tipo, tamaño y duración antes de subir; sube a la carpeta «Soundboard» con el flujo de siempre
// (`source: 'soundboard'`) y registra el sonido; si solo falla el registro, reintenta sin volver a subir; al cancelar o si el
// servidor rechaza el archivo, el audio subido va a la papelera.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import type { VueWrapper } from '@vue/test-utils'
import { SOUND_MAX_BYTES } from '#shared/constants/soundboard'
import SoundUploadDialog from '~/components/soundboard/SoundUploadDialog.vue'
import { calls, failFromServer, failWith, flush, mockApi, resetCalls } from './helpers/api'
import { sound, toasts } from './soundboard-fixtures'

const { put, measure } = vi.hoisted(() => ({ put: vi.fn(async () => {}), measure: vi.fn(async () => 4200 as number | null) }))
mockNuxtImport('putWithProgress', () => put)
mockNuxtImport('measureAudioDuration', () => measure)

type Wrapper = VueWrapper

beforeEach(() => {
  resetCalls()
  useToast().toasts.value = []
  put.mockClear()
  measure.mockReset()
  measure.mockResolvedValue(4200)
  mockApi('POST', '/api/soundboard/carpeta', { folderId: 'folder-1' })
  mockApi('POST', '/api/uploads', { fileId: 'file-1', uploadUrl: 'https://s3.test/put', headers: { 'content-type': 'audio/mpeg' } })
  mockApi('POST', '/api/uploads/file-1/complete', { id: 'file-1' })
  mockApi('DELETE', '/api/uploads/file-1', () => null)
  mockApi('DELETE', '/api/files/file-1', () => null)
  mockApi('POST', '/api/soundboard/sonidos', sound({ id: 'new', name: 'Aplausos fuertes', fileId: 'file-1' }))
})

let mounted: Wrapper | null = null
afterEach(() => {
  mounted?.unmount()
  mounted = null
})

async function mount(categories: string[] = ['Juegos', 'Comedia']) {
  mounted = await mountSuspended(SoundUploadDialog, { props: { categories }, attachTo: document.body })
  return mounted
}

async function choose(wrapper: Wrapper, file: File) {
  const input = wrapper.get('input[type="file"]')
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
  await input.trigger('change')
  await flush(5)
}

const audio = (name = 'aplausos_fuertes.mp3', size = 1000) => new File([new Uint8Array(size)], name, { type: 'audio/mpeg' })
const field = (wrapper: Wrapper, label: string) => {
  const id = wrapper.findAll('label').find(l => l.text().trim() === label)!.attributes('for')
  return wrapper.get(`#${id}`)
}
const posts = (url: string) => calls.filter(c => c.method === 'POST' && c.url === url)

describe('SoundUploadDialog — el audio', () => {
  it.each([
    ['un tipo que no es audio del panel', audio('clip.mp4'), 'Elige un audio MP3, WAV, M4A, AAC u OGG.'],
    ['más de 5 MB', audio('largo.wav', SOUND_MAX_BYTES + 1), 'El audio pesa más de 5 MB. Recórtalo o elige otro.'],
  ])('rechaza %s sin subir nada', async (_, file, message) => {
    const wrapper = await mount()
    await choose(wrapper, file)
    expect(wrapper.get('[role="alert"]').text()).toBe(message)
    expect(measure).not.toHaveBeenCalled()
    await wrapper.get('form').trigger('submit')
    await flush(5)
    expect(calls).toHaveLength(0)
  })

  it('rechaza un audio de más de 30 s o que no se puede leer', async () => {
    const wrapper = await mount()
    measure.mockResolvedValueOnce(30_500)
    await choose(wrapper, audio())
    expect(wrapper.get('[role="alert"]').text()).toBe('El audio dura más de 30 segundos. Recórtalo o elige otro.')
    measure.mockResolvedValueOnce(null)
    await choose(wrapper, audio())
    expect(wrapper.get('[role="alert"]').text()).toBe('No pudimos leer ese audio. Prueba con otro archivo.')
  })

  it('sin audio, nombre ni categoría pide cada uno', async () => {
    const wrapper = await mount()
    await wrapper.get('form').trigger('submit')
    await flush(5)
    expect(wrapper.text()).toContain('Elige un audio')
    expect(field(wrapper, 'Nombre').attributes('aria-invalid')).toBe('true')
    expect(field(wrapper, 'Categoría').attributes('aria-invalid')).toBe('true')
    expect(calls).toHaveLength(0)
  })
})

describe('SoundUploadDialog — subir', () => {
  it('propone el nombre del archivo, sugiere categorías, sube a la carpeta y registra el sonido', async () => {
    const wrapper = await mount()
    await choose(wrapper, audio())
    expect((field(wrapper, 'Nombre').element as HTMLInputElement).value).toBe('aplausos fuertes')
    expect(wrapper.text()).toContain('aplausos_fuertes.mp3 · 0:05')
    expect(wrapper.findAll('datalist option').map(o => o.attributes('value'))).toEqual(['Juegos', 'Comedia'])
    await field(wrapper, 'Nombre').setValue('Aplausos fuertes')
    const juegos = wrapper.findAll('button').find(b => b.text() === 'Juegos')!
    await juegos.trigger('click')
    expect(juegos.attributes('aria-pressed')).toBe('true')
    await wrapper.get('form').trigger('submit')
    await flush(20)

    expect(posts('/api/soundboard/carpeta')).toHaveLength(1)
    expect(posts('/api/uploads')[0]!.body).toEqual({ folderId: 'folder-1', name: 'Aplausos fuertes.mp3', size: 1000, mimeType: 'audio/mpeg', withThumbnail: false })
    expect(put).toHaveBeenCalledTimes(1)
    expect(posts('/api/uploads/file-1/complete')[0]!.body).toEqual({ source: 'soundboard' })
    expect(posts('/api/soundboard/sonidos')[0]!.body).toEqual({ fileId: 'file-1', name: 'Aplausos fuertes', category: 'Juegos', durationMs: 4200 })
    expect(toasts()).toContain('Se agregó «Aplausos fuertes» al panel')
    expect(wrapper.emitted('uploaded')?.[0]?.[0]).toMatchObject({ id: 'new' })
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('si la subida falla libera la reserva y el reintento vuelve a subir', async () => {
    put.mockRejectedValueOnce(new Error('network'))
    const wrapper = await mount()
    await choose(wrapper, audio())
    await field(wrapper, 'Categoría').setValue('Juegos')
    await wrapper.get('form').trigger('submit')
    await flush(20)
    expect(wrapper.text()).toContain('No pudimos subir el audio. Inténtalo de nuevo.')
    expect(calls.some(c => c.method === 'DELETE' && c.url === '/api/uploads/file-1')).toBe(true)
    await wrapper.get('form').trigger('submit')
    await flush(20)
    expect(put).toHaveBeenCalledTimes(2)
    expect(wrapper.emitted('uploaded')).toHaveLength(1)
  })

  it('si solo falla el registro, «Reintentar» no vuelve a subir; cancelar manda el audio a la papelera', async () => {
    mockApi('POST', '/api/soundboard/sonidos', failWith(500))
    const wrapper = await mount()
    await choose(wrapper, audio())
    await field(wrapper, 'Categoría').setValue('Juegos')
    await wrapper.get('form').trigger('submit')
    await flush(20)
    expect(wrapper.text()).toContain('El audio se subió, pero no pudimos guardarlo en el panel.')
    expect(wrapper.get('button[type="submit"]').text()).toBe('Reintentar')

    await wrapper.get('form').trigger('submit')
    await flush(20)
    expect(put).toHaveBeenCalledTimes(1)
    expect(posts('/api/soundboard/sonidos')).toHaveLength(2)

    await wrapper.findAll('button').find(b => b.text() === 'Cancelar')!.trigger('click')
    await flush(5)
    expect(calls.some(c => c.method === 'DELETE' && c.url === '/api/files/file-1')).toBe(true)
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('un 409 (archivo que no sirve o panel lleno) manda el audio a la papelera y muestra el texto del servidor', async () => {
    mockApi('POST', '/api/soundboard/sonidos', failFromServer(409, 'Conflict', 'El panel ya tiene 300 sonidos. Elimina alguno antes de subir otro.', { code: 'soundboard_full' }))
    const wrapper = await mount()
    await choose(wrapper, audio())
    await field(wrapper, 'Categoría').setValue('Juegos')
    await wrapper.get('form').trigger('submit')
    await flush(20)
    expect(wrapper.get('.alert').text()).toBe('El panel ya tiene 300 sonidos. Elimina alguno antes de subir otro.')
    expect(calls.some(c => c.method === 'DELETE' && c.url === '/api/files/file-1')).toBe(true)
    expect(wrapper.get('button[type="submit"]').text()).toBe('Subir sonido')
  })
})
