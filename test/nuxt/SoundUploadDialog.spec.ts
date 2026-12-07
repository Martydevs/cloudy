import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import type { VueWrapper } from '@vue/test-utils'
import { readBody } from 'h3'
import { SOUND_MAX_BYTES } from '#shared/constants/soundboard'
import SoundUploadDialog from '~/components/soundboard/SoundUploadDialog.vue'
import { calls, failFromServer, failWith, flush, mockApi, resetCalls } from './helpers/api'
import { sound, toasts } from './soundboard-fixtures'

const { put, measure } = vi.hoisted(() => ({
  put: vi.fn<typeof import('~/utils/upload-put')['putWithProgress']>(async () => {}),
  measure: vi.fn<typeof import('~/utils/audio-duration')['measureAudioDuration']>(async () => 4200),
}))
mockNuxtImport('putWithProgress', () => put)
mockNuxtImport('measureAudioDuration', () => measure)

const registration = '/api/soundboard/sonidos'
const posts = (url: string) => calls.filter(c => c.method === 'POST' && c.url === url)
const deletions = () => calls.filter(c => c.method === 'DELETE').map(c => c.url)
const picker = 'input[type="file"]'
const audio = (name = 'aplausos_fuertes.mp3', size = 1000) => new File([new Uint8Array(size)], name, { type: 'audio/mpeg' })

let mounted: VueWrapper | null = null
beforeEach(() => {
  resetCalls()
  useToast().toasts.value = []
  put.mockReset()
  put.mockResolvedValue(undefined)
  measure.mockReset()
  measure.mockResolvedValue(4200)
  let files = 0
  mockApi('POST', '/api/soundboard/carpeta', { folderId: 'folder-1' })
  mockApi('POST', '/api/uploads', () => ({
    fileId: `file-${++files}`,
    uploadUrl: 'https://s3.test/put',
    headers: { 'content-type': 'audio/mpeg' },
  }))
  for (const id of ['file-1', 'file-2', 'file-3']) {
    mockApi('POST', `/api/uploads/${id}/complete`, { id })
    mockApi('DELETE', `/api/uploads/${id}`, null)
    mockApi('DELETE', `/api/files/${id}`, null)
  }
  mockApi('POST', registration, async (event) => {
    const body = await readBody(event)
    return sound({ ...body, id: `sound-${body.fileId}` })
  })
})

afterEach(() => {
  mounted?.unmount()
  mounted = null
})

async function mount() {
  mounted = await mountSuspended(SoundUploadDialog, {
    props: { categories: ['Juegos', 'Comedia'] },
    attachTo: document.body,
  })
  return mounted
}

async function choose(wrapper: VueWrapper, ...files: File[]) {
  const input = wrapper.get(picker)
  Object.defineProperty(input.element, 'files', { value: files, configurable: true })
  await input.trigger('change')
  await flush()
}

const rows = (wrapper: VueWrapper) => wrapper.findAll('li')
const nameInput = 'input[id$="-name"]'
const categoryInput = 'input[id$="-category"]'

async function submit(wrapper: VueWrapper) {
  await wrapper.get('form').trigger('submit')
  await flush(20)
}

describe('SoundUploadDialog — preparar el lote', () => {
  it('permite seleccionar varios, añadir y quitar; conserva campos y sugerencias por fila', async () => {
    const wrapper = await mount()
    expect(wrapper.get(picker).attributes('multiple')).toBeDefined()
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined()
    await submit(wrapper)
    expect(calls).toHaveLength(0)
    await choose(wrapper, audio(), audio('risa.mp3'))
    const [first, second] = rows(wrapper)
    expect(first!.get<HTMLInputElement>(nameInput).element.value).toBe('aplausos fuertes')
    expect(second!.get<HTMLInputElement>(nameInput).element.value).toBe('risa')
    expect(first!.text()).toContain('0:05')
    expect(wrapper.findAll('datalist option').map(o => o.attributes('value'))).toEqual(['Juegos', 'Comedia'])
    expect(second!.get(categoryInput).attributes('list')).toBe(wrapper.get('datalist').attributes('id'))
    await first!.get(nameInput).setValue('Aplausos de cierre')
    await first!.get(categoryInput).setValue('Juegos')
    await second!.get(categoryInput).setValue('Comedia')
    await choose(wrapper, audio('campana.mp3'))
    expect(rows(wrapper)).toHaveLength(3)
    await second!.get('button[aria-label="Quitar risa.mp3"]').trigger('click')
    expect(rows(wrapper).map(row => row.get<HTMLInputElement>(nameInput).element.value)).toEqual(['Aplausos de cierre', 'campana'])
    expect(rows(wrapper)[0]!.get<HTMLInputElement>(categoryInput).element.value).toBe('Juegos')
    expect(document.activeElement).toBe(wrapper.get(picker).element)
  })

  it('muestra errores de tipo, tamaño, duración y lectura en sus filas', async () => {
    const wrapper = await mount()
    measure.mockResolvedValueOnce(30_500).mockResolvedValueOnce(null)
    await choose(wrapper, audio('clip.mp4'), audio('pesado.mp3', SOUND_MAX_BYTES + 1), audio('largo.mp3'), audio('roto.mp3'))
    expect(rows(wrapper).map(row => row.get('[role="alert"]').text())).toEqual([
      'Elige un audio MP3, WAV, M4A, AAC u OGG.',
      'El audio pesa más de 5 MB. Recórtalo o elige otro.',
      'El audio dura más de 30 segundos. Recórtalo o elige otro.',
      'No pudimos leer ese audio. Prueba con otro archivo.',
    ])
    expect(measure).toHaveBeenCalledTimes(2)
    await submit(wrapper)
    expect(calls).toHaveLength(0)
  })

  it('marca los nombres y categorías inválidos de su fila y sube las demás', async () => {
    const wrapper = await mount()
    await choose(wrapper, audio('edición.mp3'), audio('clip.mov'), audio())
    const [invalid, badFile, valid] = rows(wrapper)
    await invalid!.get(nameInput).setValue(' '.repeat(3))
    await invalid!.get(categoryInput).setValue('x'.repeat(41))
    await valid!.get(nameInput).setValue('Aplausos fuertes')
    await valid!.get(categoryInput).setValue('Juegos')
    await submit(wrapper)

    expect(invalid!.get(nameInput).attributes('aria-invalid')).toBe('true')
    expect(invalid!.get(categoryInput).attributes('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(invalid!.get(nameInput).element)
    expect(badFile!.get('[role="alert"]').text()).toContain('Elige un audio')
    expect(valid!.get('[role="status"]').text()).toBe('Agregado al panel')
    expect(posts('/api/uploads').map(c => c.body)).toEqual([
      { folderId: 'folder-1', name: 'Aplausos fuertes.mp3', size: 1000, mimeType: 'audio/mpeg', withThumbnail: false },
    ])
    expect(posts('/api/uploads/file-1/complete')[0]!.body).toEqual({ source: 'soundboard' })
    expect(posts(registration)[0]!.body).toEqual({ fileId: 'file-1', name: 'Aplausos fuertes', category: 'Juegos', durationMs: 4200 })
    expect(toasts()).toContain('Se agregó «Aplausos fuertes» al panel')
    expect(wrapper.emitted('close')).toBeUndefined()

    await invalid!.get(nameInput).setValue('Edición')
    await invalid!.get(categoryInput).setValue('Comedia')
    await submit(wrapper)
    expect(posts(registration)).toHaveLength(2)
    expect(wrapper.emitted('uploaded')).toHaveLength(2)
  })
})

describe('SoundUploadDialog — envío, reintentos y limpieza', () => {
  it('muestra progreso y publica cada éxito mientras la siguiente fila sigue subiendo', async () => {
    const first = Promise.withResolvers<void>()
    const second = Promise.withResolvers<void>()
    put.mockImplementationOnce((_url, _file, _headers, onProgress) => {
      onProgress!(0.42)
      return first.promise
    }).mockImplementationOnce((_url, _file, _headers, onProgress) => {
      onProgress!(1)
      return second.promise
    })
    const wrapper = await mount()
    await choose(wrapper, audio(), audio('risa.mp3'))
    for (const row of rows(wrapper)) await row.get(categoryInput).setValue('Juegos')

    await submit(wrapper)
    expect(rows(wrapper).map(row => row.get('[role="status"]').text())).toEqual(['Subiendo… 42 %', ''])
    expect(posts('/api/uploads')).toHaveLength(1)
    expect(wrapper.get(picker).attributes('disabled')).toBeDefined()
    await wrapper.get('dialog').trigger('cancel')
    await submit(wrapper)
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(posts('/api/uploads')).toHaveLength(1)

    first.resolve()
    await flush(20)
    expect(rows(wrapper).map(row => row.get('[role="status"]').text())).toEqual(['Agregado al panel', 'Subiendo… 99 %'])
    expect(wrapper.emitted('uploaded')?.[0]?.[0]).toMatchObject({ fileId: 'file-1' })
    second.resolve()
    await flush(20)
    expect(wrapper.emitted('uploaded')?.[1]?.[0]).toMatchObject({ fileId: 'file-2' })
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined()
    await choose(wrapper, audio('campana.mp3'))
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeUndefined()
    await rows(wrapper)[2]!.get(categoryInput).setValue('Comedia')
    await submit(wrapper)
    expect(wrapper.emitted('uploaded')?.[2]?.[0]).toMatchObject({ fileId: 'file-3' })
    await wrapper.get('dialog').trigger('cancel')
    await flush()
    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(deletions()).toEqual([])
  })

  it('libera la reserva si falla la subida y reintenta solo la fila fallida', async () => {
    put.mockRejectedValueOnce(new Error('network'))
    const wrapper = await mount()
    await choose(wrapper, audio(), audio('risa.mp3'))
    for (const row of rows(wrapper)) await row.get(categoryInput).setValue('Juegos')
    await submit(wrapper)
    const [failed, done] = rows(wrapper)
    expect(failed!.get('[role="alert"]').text()).toBe('No pudimos subir el audio. Inténtalo de nuevo.')
    expect(done!.get('[role="status"]').text()).toBe('Agregado al panel')
    expect(deletions()).toEqual(['/api/uploads/file-1'])

    await failed!.get('button[aria-label="Reintentar aplausos_fuertes.mp3"]').trigger('click')
    await flush(20)
    expect(put).toHaveBeenCalledTimes(3)
    expect(posts(registration).map(call => call.body)).toMatchObject([{ fileId: 'file-2' }, { fileId: 'file-3' }])
    expect(wrapper.emitted('uploaded')).toHaveLength(2)
  })

  it.each(['quitar', 'cerrar'])('reintenta solo el registro y limpia el archivo si se decide %s', async (action) => {
    mockApi('POST', registration, failWith(500))
    const wrapper = await mount()
    await choose(wrapper, audio())
    const [row] = rows(wrapper)
    await row!.get(categoryInput).setValue('Juegos')
    await submit(wrapper)
    expect(row!.get('[role="alert"]').text()).toContain('El audio se subió, pero no pudimos guardarlo en el panel.')
    await row!.get('button[aria-label="Reintentar aplausos_fuertes.mp3"]').trigger('click')
    await flush(20)
    expect(put).toHaveBeenCalledTimes(1)
    expect(posts(registration).map(call => call.body)).toMatchObject([{ fileId: 'file-1' }, { fileId: 'file-1' }])
    expect(document.activeElement).toBe(row!.get('[role="alert"]').element)

    if (action === 'quitar') await row!.get('button[aria-label="Quitar aplausos_fuertes.mp3"]').trigger('click')
    else await wrapper.get('button[aria-label="Cerrar"]').trigger('click')
    await flush()
    expect(rows(wrapper)).toHaveLength(0)
    expect(deletions()).toEqual(['/api/files/file-1'])
  })

  it('usa el mensaje de capacidad del servidor y descarta el audio rechazado', async () => {
    const message = 'El panel ya tiene 300 sonidos. Elimina alguno antes de subir otro.'
    mockApi('POST', registration, failFromServer(409, 'Conflict', message, { code: 'soundboard_full' }))
    const wrapper = await mount()
    await choose(wrapper, audio())
    await rows(wrapper)[0]!.get(categoryInput).setValue('Juegos')
    await submit(wrapper)
    expect(wrapper.get('[role="alert"]').text()).toBe(message)
    expect(deletions()).toEqual(['/api/files/file-1'])
  })

  it('termina un reintento de registro sin subir de nuevo ni tocar las filas guardadas', async () => {
    const firstRegistration = Promise.withResolvers<void>()
    let attempts = 0
    mockApi('POST', registration, async (event) => {
      if (++attempts === 1) {
        await firstRegistration.promise
        return failWith(500)(event)
      }
      const body = await readBody(event)
      return sound({ ...body, id: `sound-${body.fileId}` })
    })
    const wrapper = await mount()
    await choose(wrapper, audio(), audio('risa.mp3'))
    for (const row of rows(wrapper)) await row.get(categoryInput).setValue('Juegos')
    await submit(wrapper)
    expect(rows(wrapper)[0]!.get('[role="status"]').text()).toBe('Guardando el sonido…')
    firstRegistration.resolve()
    await flush(20)
    expect(wrapper.emitted('uploaded')?.[0]?.[0]).toMatchObject({ fileId: 'file-2' })
    await rows(wrapper)[0]!.get('button[aria-label="Reintentar aplausos_fuertes.mp3"]').trigger('click')
    await flush(20)
    expect(wrapper.emitted('uploaded')?.[1]?.[0]).toMatchObject({ fileId: 'file-1' })
    expect(deletions()).toEqual([])
    expect(posts('/api/uploads')).toHaveLength(2)
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined()
  })

  it('limpia un audio cuya subida termina después de salir de la página', async () => {
    const transfer = Promise.withResolvers<void>()
    put.mockReturnValueOnce(transfer.promise)
    const wrapper = await mount()
    await choose(wrapper, audio())
    await rows(wrapper)[0]!.get(categoryInput).setValue('Juegos')
    await submit(wrapper)
    expect(put).toHaveBeenCalledOnce()

    wrapper.unmount()
    mounted = null
    transfer.resolve()
    await flush(20)
    expect(posts(registration)).toHaveLength(0)
    expect(deletions()).toEqual(['/api/files/file-1'])
  })
})
