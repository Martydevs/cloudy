import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import type { VueWrapper } from '@vue/test-utils'
import { readBody } from 'h3'
import { SOUND_INSTANT_MAX_BYTES, SOUND_MAX_BYTES, SOUND_MEASURE_CONCURRENCY, SOUND_UPLOAD_BATCH_MAX, SOUND_UPLOAD_CONCURRENCY } from '#shared/constants/soundboard'
import SoundUploadDialog from '~/components/soundboard/SoundUploadDialog.vue'
import { UploadAbort } from '~/utils/upload-put'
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
/** Un audio de `size` bytes sin reservarlos: el tope es de 250 MB y la prueba no debe ocupar esa memoria. */
function audio(name = 'aplausos_fuertes.mp3', size = 1000) {
  const file = new File([new Uint8Array(Math.min(size, 1000))], name, { type: 'audio/mpeg' })
  if (size > 1000) Object.defineProperty(file, 'size', { value: size })
  return file
}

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

  it('acepta hasta el tope del lote, avisa del recorte y lee pocas duraciones a la vez', async () => {
    const pending: ((ms: number) => void)[] = []
    measure.mockImplementation(() => new Promise(resolve => pending.push(resolve)))
    const wrapper = await mount()
    await choose(wrapper, ...Array.from({ length: SOUND_UPLOAD_BATCH_MAX + 2 }, (_, i) => audio(`efecto-${i}.mp3`)))
    expect(rows(wrapper)).toHaveLength(SOUND_UPLOAD_BATCH_MAX)
    expect(wrapper.get('[role="alert"]').text()).toBe(`Solo caben ${SOUND_UPLOAD_BATCH_MAX} audios a la vez: agregamos los primeros. Sube el resto en otro lote.`)
    expect(wrapper.get(picker).attributes('disabled')).toBeDefined()

    expect(measure).toHaveBeenCalledTimes(SOUND_MEASURE_CONCURRENCY)
    pending.shift()!(4200)
    await flush()
    expect(measure).toHaveBeenCalledTimes(SOUND_MEASURE_CONCURRENCY + 1)
    while (pending.length) {
      pending.shift()!(4200)
      await flush()
    }
    expect(measure).toHaveBeenCalledTimes(SOUND_UPLOAD_BATCH_MAX)

    await rows(wrapper)[0]!.get('button[aria-label="Quitar efecto-0.mp3"]').trigger('click')
    await flush()
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.get(picker).attributes('disabled')).toBeUndefined()
    expect(document.activeElement).toBe(wrapper.get(picker).element)
  })

  it('muestra errores de tipo, tamaño, duración y lectura en sus filas', async () => {
    const wrapper = await mount()
    measure.mockResolvedValueOnce(7_200_001).mockResolvedValueOnce(null)
    await choose(wrapper, audio('clip.mp4'), audio('pesado.mp3', SOUND_MAX_BYTES + 1), audio('largo.mp3'), audio('roto.mp3'))
    expect(rows(wrapper).map(row => row.get('[role="alert"]').text())).toEqual([
      'Elige un audio MP3, WAV, M4A, AAC u OGG.',
      'El audio pesa más de 250 MB. Recórtalo o elige otro.',
      'El audio dura más de 2 horas. Recórtalo o elige otro.',
      'No pudimos leer ese audio. Prueba con otro archivo.',
    ])
    expect(measure).toHaveBeenCalledTimes(2)
    await submit(wrapper)
    expect(calls).toHaveLength(0)
  })

  it('un audio de hasta 30 segundos que pesa más de 10 MB no se envía; uno largo del mismo peso sí', async () => {
    const wrapper = await mount()
    measure.mockResolvedValueOnce(30_000).mockResolvedValueOnce(30_001)
    await choose(wrapper, audio('efecto.wav', SOUND_INSTANT_MAX_BYTES + 1), audio('ensayo.wav', SOUND_INSTANT_MAX_BYTES + 1))
    const [effect, long] = rows(wrapper)
    expect(effect!.get('[role="alert"]').text()).toBe('Un sonido de hasta 30 segundos no puede pesar más de 10 MB. Guárdalo como MP3 o elige otro.')
    expect(long!.find('[role="alert"]').exists()).toBe(false)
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
    // Quedan filas sin guardar: el diálogo sigue abierto, pero el sonido nuevo ya llegó a la página.
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(wrapper.emitted('uploaded')).toHaveLength(1)
    expect(wrapper.emitted('uploaded')![0]![0]).toMatchObject([{ fileId: 'file-1' }])

    await invalid!.get(nameInput).setValue('Edición')
    await invalid!.get(categoryInput).setValue('Comedia')
    await submit(wrapper)
    expect(posts(registration)).toHaveLength(2)
    expect(wrapper.emitted('uploaded')).toHaveLength(2)
    // La fila del archivo que no sirve sigue en la lista: no se cierra solo.
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('las demás tarjetas copian la categoría de la primera hasta que la persona escribe la suya', async () => {
    const wrapper = await mount()
    await choose(wrapper, audio(), audio('risa.mp3'), audio('campana.mp3'))
    const category = (index: number) => rows(wrapper)[index]!.get<HTMLInputElement>(categoryInput)
    const values = () => rows(wrapper).map(row => row.get<HTMLInputElement>(categoryInput).element.value)

    await category(0).setValue('Juegos')
    expect(values()).toEqual(['Juegos', 'Juegos', 'Juegos'])
    await category(1).setValue('Comedia')
    await category(0).setValue('Coros')
    expect(values()).toEqual(['Coros', 'Comedia', 'Coros'])
    // Un audio agregado después arranca con la de la primera.
    await choose(wrapper, audio('redoble.mp3'))
    expect(values()).toEqual(['Coros', 'Comedia', 'Coros', 'Coros'])

    mockApi('POST', '/api/uploads/file-4/complete', { id: 'file-4' })
    await submit(wrapper)
    expect(posts(registration).map(call => (call.body as { category: string }).category)).toEqual(['Coros', 'Comedia', 'Coros', 'Coros'])
  })

  it('la cabecera de cada tarjeta tiene siempre dos líneas y el lugar del botón Quitar, para alinear los campos', async () => {
    const wrapper = await mount()
    await choose(wrapper, audio('tambor_final_del_juego_de_preguntas_con_nombre_largo.mp3'), audio('clip.mp4'))
    for (const row of rows(wrapper)) {
      const header = row.get('[data-card-header]')
      const [name, details] = header.findAll('p')
      expect(name!.classes()).toContain('truncate')
      expect(details!.text()).not.toBe('')
    }
    const [long, invalid] = rows(wrapper)
    expect(long!.get('[data-card-header] p').attributes('title')).toBe('tambor_final_del_juego_de_preguntas_con_nombre_largo.mp3')
    // El archivo que no sirve no tiene duración, pero sí su tamaño: la línea existe igual.
    expect(invalid!.findAll('[data-card-header] p')[1]!.text()).toBe('1000 B')
  })
})

describe('SoundUploadDialog — envío, reintentos y limpieza', () => {
  it('una tarjeta guardada lleva el borde primario y conserva el lugar del botón Quitar', async () => {
    put.mockRejectedValueOnce(new Error('network'))
    const wrapper = await mount()
    await choose(wrapper, audio(), audio('risa.mp3'))
    await rows(wrapper)[0]!.get(categoryInput).setValue('Juegos')
    await submit(wrapper)

    const [failed, done] = rows(wrapper)
    expect(done!.classes()).toContain('border-primary')
    expect(done!.attributes('data-done')).toBeDefined()
    expect(failed!.classes()).toContain('border-base-300')
    expect(failed!.classes()).not.toContain('border-primary')
    const remove = done!.get('button[aria-label="Quitar risa.mp3"]')
    expect(remove.classes()).toContain('invisible')
    expect(remove.attributes('disabled')).toBeDefined()
  })

  it('muestra un indicador circular mientras lee, sube y guarda, abajo a la derecha de la tarjeta', async () => {
    const reading = Promise.withResolvers<number | null>()
    measure.mockReturnValueOnce(reading.promise)
    const transfer = Promise.withResolvers<void>()
    put.mockImplementationOnce((_url, _file, _headers, onProgress) => {
      onProgress!(0.42)
      return transfer.promise
    })
    const saving = Promise.withResolvers<void>()
    mockApi('POST', registration, async (event) => {
      await saving.promise
      const body = await readBody(event)
      return sound({ ...body, id: `sound-${body.fileId}` })
    })
    const wrapper = await mount()
    await choose(wrapper, audio())
    const row = () => rows(wrapper)[0]!
    const indicator = () => row().find('[data-indicator]')
    // El indicador es el último elemento de la última línea de la tarjeta, junto al estado.
    const lastLine = () => row().element.lastElementChild!

    expect(indicator().attributes('data-indicator')).toBe('spinner')
    expect(indicator().classes()).toContain('loading-spinner')
    expect(lastLine().lastElementChild).toBe(indicator().element)
    reading.resolve(4200)
    await flush()
    expect(indicator().exists()).toBe(false)

    await row().get(categoryInput).setValue('Juegos')
    await submit(wrapper)
    expect(indicator().attributes('data-indicator')).toBe('progress')
    expect(indicator().classes()).toContain('radial-progress')
    expect(indicator().attributes('aria-valuenow')).toBe('42')
    expect(indicator().attributes('aria-label')).toBe('Progreso de aplausos_fuertes.mp3')
    expect((indicator().element as HTMLElement).style.getPropertyValue('--value')).toBe('42')
    expect(indicator().text()).toBe('42%')
    expect(lastLine().lastElementChild).toBe(indicator().element)

    transfer.resolve()
    await flush(20)
    expect(row().get('[role="status"]').text()).toBe('Guardando el sonido…')
    expect(indicator().attributes('data-indicator')).toBe('spinner')
    saving.resolve()
    await flush(20)
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('sube en paralelo y, cuando todas quedan guardadas, publica los sonidos juntos (en el orden de la lista) y se cierra', async () => {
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
    expect(rows(wrapper).map(row => row.get('[role="status"]').text())).toEqual(['Subiendo… 42 %', 'Subiendo… 99 %'])
    expect(rows(wrapper).map(row => row.get('[data-indicator]').attributes('data-indicator'))).toEqual(['progress', 'progress'])
    expect(posts('/api/uploads')).toHaveLength(2)
    // Una sola petición de la carpeta para todo el envío.
    expect(posts('/api/soundboard/carpeta')).toHaveLength(1)
    expect(wrapper.get(picker).attributes('disabled')).toBeDefined()
    await wrapper.get('dialog').trigger('cancel')
    await submit(wrapper)
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(posts('/api/uploads')).toHaveLength(2)

    // La segunda termina primero: se guarda, pero la página no se toca a medio lote.
    second.resolve()
    await flush(20)
    expect(rows(wrapper).map(row => row.get('[role="status"]').text())).toEqual(['Subiendo… 42 %', 'Agregado al panel'])
    expect(wrapper.emitted('uploaded')).toBeUndefined()
    expect(toasts()).toContain('Se agregó «risa» al panel')
    first.resolve()
    await flush(20)
    expect(posts(registration).map(call => call.body)).toMatchObject([{ fileId: 'file-2' }, { fileId: 'file-1' }])
    expect(wrapper.emitted('uploaded')).toHaveLength(1)
    expect(wrapper.emitted('uploaded')![0]![0]).toMatchObject([{ fileId: 'file-1' }, { fileId: 'file-2' }])
    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(rows(wrapper)).toHaveLength(0)
    expect(deletions()).toEqual([])
  })

  it(`sube hasta ${SOUND_UPLOAD_CONCURRENCY} a la vez y registra de uno en uno`, async () => {
    const transfers: (() => void)[] = []
    put.mockImplementation(() => new Promise<void>(resolve => transfers.push(resolve)))
    const held: (() => void)[] = []
    let registering = 0
    let mostAtOnce = 0
    mockApi('POST', registration, async (event) => {
      mostAtOnce = Math.max(mostAtOnce, ++registering)
      await new Promise<void>(resolve => held.push(resolve))
      registering--
      const body = await readBody(event)
      return sound({ ...body, id: `sound-${body.fileId}` })
    })
    for (const id of ['file-4', 'file-5']) {
      mockApi('POST', `/api/uploads/${id}/complete`, { id })
    }
    const wrapper = await mount()
    await choose(wrapper, ...['a', 'b', 'c', 'd', 'e'].map(name => audio(`${name}.mp3`)))
    for (const row of rows(wrapper)) await row.get(categoryInput).setValue('Juegos')
    await submit(wrapper)
    expect(put).toHaveBeenCalledTimes(SOUND_UPLOAD_CONCURRENCY)

    // Terminan dos subidas: la primera se registra y la segunda espera su turno (ya «Guardando», sin 99 %). Ninguna fila
    // nueva empieza hasta que se registran: así se sabe antes si el panel se llenó.
    transfers.shift()!()
    transfers.shift()!()
    await flush(20)
    expect(posts(registration)).toHaveLength(1)
    expect(rows(wrapper).slice(0, 2).map(row => row.get('[role="status"]').text())).toEqual(['Guardando el sonido…', 'Guardando el sonido…'])
    expect(put).toHaveBeenCalledTimes(SOUND_UPLOAD_CONCURRENCY)
    held.shift()!()
    await flush(20)
    expect(posts(registration)).toHaveLength(2)
    expect(put).toHaveBeenCalledTimes(SOUND_UPLOAD_CONCURRENCY + 1)

    while (transfers.length || held.length) {
      transfers.shift()?.()
      held.shift()?.()
      await flush(20)
    }
    expect(posts(registration)).toHaveLength(5)
    expect(mostAtOnce).toBe(1)
    expect(wrapper.emitted('uploaded')![0]![0]).toMatchObject(['file-1', 'file-2', 'file-3', 'file-4', 'file-5'].map(fileId => ({ fileId })))
    expect(wrapper.emitted('close')).toHaveLength(1)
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
    // Un sonido por envío: el primero al terminar el lote (con un fallo, sigue abierto), el segundo al reintentar.
    expect(wrapper.emitted('uploaded')!.map(([sounds]) => sounds)).toMatchObject([[{ fileId: 'file-2' }], [{ fileId: 'file-3' }]])
    expect(wrapper.emitted('close')).toHaveLength(1)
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

  it('con el panel lleno detiene el lote: no empieza las filas que faltan', async () => {
    const message = 'El panel ya tiene 300 sonidos. Elimina alguno antes de subir otro.'
    mockApi('POST', registration, failFromServer(409, 'Conflict', message, { code: 'soundboard_full' }))
    const wrapper = await mount()
    await choose(wrapper, ...['a', 'b', 'c', 'd', 'e'].map(name => audio(`${name}.mp3`)))
    for (const row of rows(wrapper)) await row.get(categoryInput).setValue('Juegos')
    await submit(wrapper)

    // Las que ya subían terminan y el servidor las rechaza (van a la papelera); las dos últimas no se suben.
    expect(posts('/api/uploads')).toHaveLength(SOUND_UPLOAD_CONCURRENCY)
    expect(put).toHaveBeenCalledTimes(SOUND_UPLOAD_CONCURRENCY)
    expect(deletions()).toEqual(['/api/files/file-1', '/api/files/file-2', '/api/files/file-3'])
    expect(wrapper.findAll('[role="alert"]').map(alert => alert.text())).toEqual([
      'El panel se llenó, así que no subimos los audios que faltaban. Elimina algún sonido y vuelve a intentarlo.',
      message,
      message,
      message,
    ])
    expect(rows(wrapper).slice(3).map(row => row.get('[role="status"]').text())).toEqual(['', ''])
    expect(document.activeElement).toBe(rows(wrapper)[0]!.get('[data-submit-error]').element)
    expect(wrapper.emitted('close')).toBeUndefined()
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
    expect(wrapper.emitted('uploaded')?.[0]?.[0]).toMatchObject([{ fileId: 'file-2' }])
    expect(wrapper.emitted('close')).toBeUndefined()
    await rows(wrapper)[0]!.get('button[aria-label="Reintentar aplausos_fuertes.mp3"]').trigger('click')
    await flush(20)
    expect(wrapper.emitted('uploaded')?.[1]?.[0]).toMatchObject([{ fileId: 'file-1' }])
    expect(deletions()).toEqual([])
    expect(posts('/api/uploads')).toHaveLength(2)
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('«Cancelar subida» aborta las subidas a medias, libera sus reservas, no empieza más filas y deja la lista para enviarla otra vez', async () => {
    const xhrs: { abort: ReturnType<typeof vi.fn> }[] = []
    put.mockImplementation((_url, _body, _headers, _progress, register) => new Promise<void>((_resolve, reject) => {
      const xhr = { abort: vi.fn(() => reject(new UploadAbort())) }
      xhrs.push(xhr)
      register?.(xhr as unknown as XMLHttpRequest)
    }))
    for (const id of ['file-4', 'file-5', 'file-6', 'file-7']) mockApi('POST', `/api/uploads/${id}/complete`, { id })
    const wrapper = await mount()
    await choose(wrapper, audio('uno.mp3'), audio('dos.mp3'), audio('tres.mp3'), audio('cuatro.mp3'))
    await rows(wrapper)[0]!.get(categoryInput).setValue('Juegos')
    const footer = () => wrapper.findAll('button[type="button"]').find(button => ['Cerrar', 'Cancelar subida', 'Cancelando…'].includes(button.text()))!
    expect(footer().text()).toBe('Cerrar')

    await submit(wrapper)
    expect(xhrs).toHaveLength(SOUND_UPLOAD_CONCURRENCY)
    expect(footer().text()).toBe('Cancelar subida')
    // Escape no cierra ni cancela a medias: solo el botón.
    await wrapper.get('dialog').trigger('cancel')
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(xhrs.every(xhr => xhr.abort.mock.calls.length === 0)).toBe(true)

    await footer().trigger('click')
    await flush(20)
    expect(xhrs.every(xhr => xhr.abort.mock.calls.length === 1)).toBe(true)
    expect(deletions().sort()).toEqual(['/api/uploads/file-1', '/api/uploads/file-2', '/api/uploads/file-3'])
    // La cuarta fila nunca empezó y nada se registró.
    expect(posts('/api/uploads')).toHaveLength(SOUND_UPLOAD_CONCURRENCY)
    expect(posts(registration)).toHaveLength(0)
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(footer().text()).toBe('Cerrar')
    expect(wrapper.findAll('[role="alert"]').map(alert => alert.text())).toEqual([
      'Cancelaste la subida. Los audios que ya habían llegado se guardaron; los demás siguen en la lista para subirlos cuando quieras.',
    ])
    expect(rows(wrapper)).toHaveLength(4)
    expect(wrapper.findAll('[data-indicator]')).toHaveLength(0)

    // Las mismas filas se pueden enviar de nuevo.
    put.mockReset()
    put.mockResolvedValue(undefined)
    await submit(wrapper)
    expect(posts(registration).map(call => call.body)).toMatchObject([{ fileId: 'file-4' }, { fileId: 'file-5' }, { fileId: 'file-6' }, { fileId: 'file-7' }])
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('al salir de la página aborta la subida a medias y libera su reserva', async () => {
    const abort = vi.fn()
    put.mockImplementationOnce((_url, _body, _headers, _progress, register) => new Promise<void>((_resolve, reject) => {
      abort.mockImplementation(() => reject(new UploadAbort()))
      register?.({ abort } as unknown as XMLHttpRequest)
    }))
    const wrapper = await mount()
    await choose(wrapper, audio())
    await rows(wrapper)[0]!.get(categoryInput).setValue('Juegos')
    await submit(wrapper)

    wrapper.unmount()
    mounted = null
    await flush(20)
    expect(abort).toHaveBeenCalledOnce()
    expect(posts(registration)).toHaveLength(0)
    expect(deletions()).toEqual(['/api/uploads/file-1'])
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
