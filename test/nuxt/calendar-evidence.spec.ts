// Aviso «Día activo» (lo llena el pulso) y el panel de la foto de evidencia con el que se finaliza un turno: el botón
// principal solo se activa con una foto válida, una HEIC se convierte antes de subir, la foto va a la carpeta del día con
// el flujo de subidas de siempre y, si algo falla, el turno no se finaliza y se puede reintentar sin registros a medias.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import ActiveWorkDayBanner from '~/components/calendar/ActiveWorkDayBanner.vue'
import WorkSlotEvidence from '~/components/calendar/WorkSlotEvidence.vue'
import { buttonsWithText, calls, failFromServer, failWith, flush, mockApi, resetCalls } from './helpers/api'
import { setMe, toasts, workSlot } from './calendar-fixtures'

const { put, thumb, shouldConvert, convert } = vi.hoisted(() => ({ put: vi.fn(), thumb: vi.fn(), shouldConvert: vi.fn(), convert: vi.fn() }))
mockNuxtImport('putWithProgress', () => put)
mockNuxtImport('makeThumbnail', () => thumb)
mockNuxtImport('shouldConvertHeic', () => shouldConvert)
mockNuxtImport('convertHeicToJpeg', () => convert)

const m = messages.calendar.evidence
const TICKET = { fileId: 'file-1', uploadUrl: 'https://s3.test/put', thumbUploadUrl: 'https://s3.test/thumb', headers: { 'content-type': 'image/jpeg' } }
const STATUS_URL = '/api/calendario/d1/rangos/s1/estado'
const photo = (name = 'IMG_0001.jpg', type = 'image/jpeg') => new File([new Uint8Array(8)], name, { type })

beforeEach(() => {
  clearNuxtData()
  resetCalls()
  useToast().toasts.value = []
  useState('work-calendar-months').value = {}
  usePulse().activeWorkDays.value = []
  setMe('editor')
  // happy-dom y Node no comparten `File`: la vista previa usa una URL de mentira.
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:foto')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  put.mockReset().mockImplementation(async (_url: string, _body: Blob, _headers: unknown, onProgress: (ratio: number) => void) => onProgress(0.5))
  thumb.mockReset().mockResolvedValue(new Blob(['t'], { type: 'image/webp' }))
  shouldConvert.mockReset().mockResolvedValue(false)
  convert.mockReset().mockResolvedValue(null)
  mockApi('GET', '/api/calendario', { items: [] })
  mockApi('POST', '/api/calendario/d1/rangos/s1/evidencia', { folderId: 'folder-1', fileName: 'turno-0900-1100.jpg' })
  mockApi('POST', '/api/uploads', TICKET)
  mockApi('POST', '/api/uploads/file-1/complete', { id: 'file-1', name: 'turno-0900-1100.jpg' })
  mockApi('DELETE', '/api/uploads/file-1', null)
  mockApi('PATCH', STATUS_URL, { id: 'd1', slotId: 's1', status: 'finished' })
})

describe('ActiveWorkDayBanner', () => {
  it('sin días activos no dibuja nada, pero la región viva ya existe para anunciar el primero', async () => {
    const wrapper = await mountSuspended(ActiveWorkDayBanner)
    const region = wrapper.get('[role="status"]')
    expect(region.attributes('aria-live')).toBe('polite')
    expect(region.find('a').exists()).toBe(false)
  })

  it('cada día en proceso es un enlace al calendario en su fecha, con título, auditorio y turnos finalizados', async () => {
    usePulse().activeWorkDays.value = [
      { id: 'd1', title: 'Servicio dominical', auditorium: 'Skykids Auditorium', date: '2026-11-22', finishedSlots: 2, totalSlots: 3 },
      { id: 'd2', title: 'Ensayo', auditorium: 'Sala B', date: '2026-11-22', finishedSlots: 0, totalSlots: 1 },
    ]
    const wrapper = await mountSuspended(ActiveWorkDayBanner)
    const links = wrapper.findAll('a')
    expect(links.map(link => link.attributes('href'))).toEqual(['/calendario?fecha=2026-11-22', '/calendario?fecha=2026-11-22'])
    expect(links[0]!.text()).toContain('Día activo: Servicio dominical')
    expect(links[0]!.text()).toContain('Skykids Auditorium')
    expect(links[0]!.text()).toContain('2 de 3 turnos finalizados')
    expect(links[1]!.text()).toContain('0 de 1 turno finalizado')
    expect(links[0]!.attributes('aria-label')).toBe('Ver Servicio dominical en el calendario')
    // El punto que late respeta «reducir movimiento» y no se anuncia.
    expect(links[0]!.get('.animate-ping').classes()).toContain('motion-reduce:animate-none')

    usePulse().activeWorkDays.value = []
    await flush()
    expect(wrapper.find('a').exists()).toBe(false)
  })
})

describe('WorkSlotEvidence', () => {
  const mount = () => mountSuspended(WorkSlotEvidence, { props: { dayId: 'd1', slot: workSlot({ status: 'in_progress' }) } })
  type Wrapper = Awaited<ReturnType<typeof mount>>
  const submit = (wrapper: Wrapper, label: string = m.submit) => buttonsWithText(wrapper, label)[0]!
  const inputs = (wrapper: Wrapper) => wrapper.findAll('input[type="file"]')

  async function choose(wrapper: Wrapper, file: File, index = 1) {
    const input = inputs(wrapper)[index]!
    Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
    await input.trigger('change')
    await flush()
  }
  const posts = (url: string) => calls.filter(call => call.method === 'POST' && call.url === url)

  it('ofrece la cámara del teléfono y la galería; sin foto no se puede finalizar', async () => {
    const wrapper = await mount()
    expect(wrapper.text()).toContain('Finalizar el turno 09:00–11:00')
    const [camera, gallery] = inputs(wrapper)
    expect(camera!.attributes()).toMatchObject({ accept: 'image/*', capture: 'environment' })
    expect(gallery!.attributes('accept')).toBe('image/*')
    expect(gallery!.attributes('capture')).toBeUndefined()
    expect(wrapper.text()).toContain(m.camera)
    expect(wrapper.text()).toContain(m.gallery)
    expect(submit(wrapper).attributes('disabled')).toBeDefined()
    await buttonsWithText(wrapper, m.cancel)[0]!.trigger('click')
    expect(wrapper.emitted('cancel')).toHaveLength(1)
    expect(calls).toHaveLength(0)
  })

  it('lo que no es una foto se rechaza con un mensaje y el botón sigue apagado', async () => {
    const wrapper = await mount()
    await choose(wrapper, new File(['x'], 'notas.pdf', { type: 'application/pdf' }))
    expect(wrapper.get('[role="alert"]').text()).toBe(m.notImage)
    expect(submit(wrapper).attributes('disabled')).toBeDefined()
    // Una foto válida limpia el mensaje, se ve en la vista previa y activa el botón.
    await choose(wrapper, photo())
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(submit(wrapper).attributes('disabled')).toBeUndefined()
    expect(wrapper.text()).toContain(m.change)
  })

  it('con foto: asegura la carpeta, sube con el flujo de siempre (con miniatura), finaliza el turno y avisa', async () => {
    const wrapper = await mount()
    await choose(wrapper, photo('IMG_0001.png', 'image/png'), 0)
    await submit(wrapper).trigger('click')
    await vi.waitFor(() => expect(wrapper.emitted('done')).toHaveLength(1))
    expect(posts('/api/calendario/d1/rangos/s1/evidencia')).toHaveLength(1)
    // El nombre es el del turno, con la extensión real de la foto, en la carpeta del día.
    expect(posts('/api/uploads')[0]!.body).toEqual({ folderId: 'folder-1', name: 'turno-0900-1100.png', size: 8, mimeType: 'image/png', withThumbnail: true })
    expect(put.mock.calls.map(call => call[0])).toEqual(['https://s3.test/put', 'https://s3.test/thumb'])
    expect(posts('/api/uploads/file-1/complete')).toHaveLength(1)
    expect(calls.find(call => call.method === 'PATCH')).toEqual({ method: 'PATCH', url: STATUS_URL, body: { status: 'finished', fileId: 'file-1' } })
    expect(toasts()).toContain('El turno 09:00–11:00 ahora está: Finalizado')
    // Mientras trabajó avisó a quien lo contiene (para no cerrar a medias) y al final lo soltó.
    expect(wrapper.emitted('busy')!.at(-1)).toEqual([false])
    expect(wrapper.emitted('busy')!.some(([busy]) => busy === true)).toBe(true)
  })

  it('una HEIC se convierte a JPEG antes de subir; si no se pudo convertir, se sube la original', async () => {
    const jpeg = photo('IMG_0002.jpg')
    shouldConvert.mockResolvedValue(true)
    convert.mockResolvedValueOnce(jpeg)
    const wrapper = await mount()
    await choose(wrapper, photo('IMG_0002.heic', 'image/heic'))
    expect(convert).toHaveBeenCalledTimes(1)
    await submit(wrapper).trigger('click')
    await vi.waitFor(() => expect(wrapper.emitted('done')).toHaveLength(1))
    expect(posts('/api/uploads')[0]!.body).toMatchObject({ name: 'turno-0900-1100.jpg', mimeType: 'image/jpeg' })

    resetCalls()
    const fallback = await mount()
    await choose(fallback, photo('IMG_0003.heic', 'image/heic'))
    await submit(fallback).trigger('click')
    await vi.waitFor(() => expect(fallback.emitted('done')).toHaveLength(1))
    expect(posts('/api/uploads')[0]!.body).toMatchObject({ name: 'turno-0900-1100.heic', mimeType: 'image/heic' })
  })

  it('si la subida falla, libera la reserva, lo explica y «Reintentar» vuelve a subir; el turno no se finaliza', async () => {
    put.mockRejectedValueOnce(new Error('network'))
    const wrapper = await mount()
    await choose(wrapper, photo())
    await submit(wrapper).trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[role="alert"]').exists()).toBe(true))
    expect(wrapper.get('[role="alert"]').text()).toBe(m.uploadFailed)
    expect(calls.some(call => call.method === 'DELETE' && call.url === '/api/uploads/file-1')).toBe(true)
    expect(calls.some(call => call.method === 'PATCH')).toBe(false)
    expect(wrapper.emitted('done')).toBeUndefined()

    await submit(wrapper, m.retry).trigger('click')
    await vi.waitFor(() => expect(wrapper.emitted('done')).toHaveLength(1))
    expect(posts('/api/uploads')).toHaveLength(2)
  })

  it('si no está asignado (403 al preparar la carpeta) muestra el texto del servidor y no sube nada', async () => {
    mockApi('POST', '/api/calendario/d1/rangos/s1/evidencia', failFromServer(403, 'Forbidden', 'Solo quienes están asignados al día pueden cambiar su estado.'))
    const wrapper = await mount()
    await choose(wrapper, photo())
    await submit(wrapper).trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[role="alert"]').exists()).toBe(true))
    expect(wrapper.get('[role="alert"]').text()).toBe('Solo quienes están asignados al día pueden cambiar su estado.')
    expect(posts('/api/uploads')).toHaveLength(0)
  })

  it('si la foto ya subió y falla el cambio de estado, el reintento no la sube otra vez', async () => {
    mockApi('PATCH', STATUS_URL, failWith(500))
    const wrapper = await mount()
    await choose(wrapper, photo())
    await submit(wrapper).trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[role="alert"]').exists()).toBe(true))
    expect(wrapper.get('[role="alert"]').text()).toBe(m.failed)
    // El aviso va en el panel, no además como toast.
    expect(toasts()).toEqual([])

    mockApi('PATCH', STATUS_URL, { id: 'd1', slotId: 's1', status: 'finished' })
    await submit(wrapper, m.retry).trigger('click')
    await vi.waitFor(() => expect(wrapper.emitted('done')).toHaveLength(1))
    expect(posts('/api/uploads')).toHaveLength(1)
    expect(calls.filter(call => call.method === 'PATCH')).toHaveLength(2)
  })

  it('si el servidor dice que la foto no sirve (409 evidence_invalid), el reintento la sube de nuevo', async () => {
    mockApi('PATCH', STATUS_URL, failFromServer(409, 'Conflict', 'Esa foto no sirve como evidencia de este turno. Súbela de nuevo desde aquí.', { code: 'evidence_invalid' }))
    const wrapper = await mount()
    await choose(wrapper, photo())
    await submit(wrapper).trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[role="alert"]').exists()).toBe(true))
    expect(wrapper.get('[role="alert"]').text()).toContain('Esa foto no sirve')
    mockApi('PATCH', STATUS_URL, { id: 'd1', slotId: 's1', status: 'finished' })
    await submit(wrapper, m.retry).trigger('click')
    await vi.waitFor(() => expect(wrapper.emitted('done')).toHaveLength(1))
    expect(posts('/api/uploads')).toHaveLength(2)
  })
})
