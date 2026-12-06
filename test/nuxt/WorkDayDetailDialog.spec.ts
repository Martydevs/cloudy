// Detalle de un día: solo lectura para el equipo (cuatro estados, material con enlaces a su página). Cada turno tiene su
// estado: lo inicia y lo finaliza (con foto) solo quien está asignado al día, también si administra; editar y eliminar
// (con confirmación), solo quien administra.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import WorkDayDetailDialog from '~/components/calendar/WorkDayDetailDialog.vue'
import { buttonsWithText, calls, failFromServer, failWith, flush, mockApi, resetCalls } from './helpers/api'
import { setMe, toasts, workDayDetail, workSlot } from './calendar-fixtures'

beforeEach(() => {
  clearNuxtData()
  resetCalls()
  useToast().toasts.value = []
  useState('work-calendar-months').value = {}
  setMe('editor')
  mockApi('GET', '/api/me', () => useMe().me.value)
  mockApi('GET', '/api/calendario', { items: [] })
  mockApi('GET', '/api/calendario/d1', workDayDetail())
})

const HINT = 'Solo quienes están asignados a este día pueden cambiar su estado.'

/** `canManage` monta como administrador (u9); sin él, como el editor de `beforeEach` (u1, asignado al día de muestra). */
function mount(canManage = false) {
  if (canManage) setMe('admin', 'u9')
  return mountSuspended(WorkDayDetailDialog, { props: { dayId: 'd1', canManage }, attachTo: document.body })
}

describe('WorkDayDetailDialog', () => {
  it('muestra fecha, auditorio, horario, tipo, estado, miembros y quién lo agendó', async () => {
    const wrapper = await mount()
    await flush(10)
    expect(wrapper.get('h2').text()).toBe('Servicio dominical')
    expect(wrapper.text()).toContain('domingo, 22 de noviembre de 2026')
    expect(wrapper.text()).toContain('Skykids Auditorium')
    const slots = wrapper.get('[aria-label="Turnos del día"]').findAll('li')
    expect(slots.map(li => li.text())).toEqual(['09:00–11:00 Sin iniciar Iniciar', '18:00–20:00 Sin iniciar Iniciar'])
    expect(wrapper.text()).toContain('Normal')
    expect(wrapper.text()).toContain('Sin iniciar')
    expect(wrapper.get('[aria-label="Miembros asignados"]').findAll('li').map(li => li.text())).toEqual(['Ana', 'Persona inactiva'])
    expect(wrapper.text()).toContain('Agendado por Pastor')
    wrapper.unmount()
  })

  it('el material enlaza a su página: canciones, videos y la carpeta', async () => {
    const wrapper = await mount()
    await flush(10)
    const materials = wrapper.get('[aria-label="Material adjunto"]')
    expect(materials.text()).toContain('Colección de canciones · 60 canciones')
    expect(materials.text()).toContain('Se muestran los primeros 1.')
    expect(materials.text()).toContain('Lista de YouTube · 1 video')
    expect(materials.text()).toContain('Carpeta · 4 elementos')
    const links = materials.findAll('a').map(a => [a.text().trim(), a.attributes('href')])
    expect(links).toEqual([
      ['De Buenas', '/canciones/song-1'],
      ['Cuenta regresiva', '/youtube/okShortVid1'],
      ['Abrir', '/archivos/f1'],
    ])
    wrapper.unmount()
  })

  it('un pack de sonidos lista sus sonidos (sin enlace propio) y se abre en el soundboard', async () => {
    mockApi('GET', '/api/calendario/d1', workDayDetail({
      materials: [{ type: 'sound_collection', refId: 'k1', name: 'Juegos de hoy', itemCount: 2, items: [{ id: 's-1', title: 'Aplausos' }, { id: 's-2', title: 'Fanfarria' }] }],
    }))
    const wrapper = await mount()
    await flush(10)
    const materials = wrapper.get('[aria-label="Material adjunto"]')
    expect(materials.text()).toContain('Pack de sonidos · 2 sonidos')
    expect(wrapper.get('[aria-label="Contenido de Juegos de hoy"]').findAll('li').map(li => li.text())).toEqual(['Aplausos', 'Fanfarria'])
    const links = materials.findAll('a')
    expect(links.map(a => [a.attributes('aria-label'), a.attributes('href')])).toEqual([['Abrir Juegos de hoy en el soundboard', '/soundboard?pack=k1']])
    expect(links[0]!.text()).toContain('Abrir en el soundboard')
    wrapper.unmount()
  })

  it('sin miembros ni material lo dice; un autor inactivo no muestra su nombre', async () => {
    mockApi('GET', '/api/calendario/d1', workDayDetail({ members: [], materials: [], createdBy: { userId: 'u9', name: 'Usuario', active: false } }))
    const wrapper = await mount()
    await flush(10)
    expect(wrapper.text()).toContain('Sin miembros asignados')
    expect(wrapper.text()).toContain('Sin material adjunto')
    expect(wrapper.text()).toContain('Agendado por Persona inactiva')
    wrapper.unmount()
  })

  it('quien está asignado inicia un turno, pero no edita ni elimina', async () => {
    mockApi('PATCH', '/api/calendario/d1/rangos/s1/estado', { id: 'd1', slotId: 's1', status: 'in_progress' })
    const wrapper = await mount()
    await flush(10)
    expect(wrapper.text()).not.toContain(HINT)
    expect(buttonsWithText(wrapper, 'Editar')).toHaveLength(0)
    expect(buttonsWithText(wrapper, 'Eliminar')).toHaveLength(0)
    mockApi('GET', '/api/calendario/d1', workDayDetail({ status: 'in_progress', slots: [workSlot({ status: 'in_progress' }), workSlot({ id: 's2', start: '18:00', end: '20:00' })] }))
    await wrapper.get('button[aria-label="Iniciar el turno 09:00–11:00"]').trigger('click')
    await flush(10)
    expect(calls.find(call => call.method === 'PATCH')).toEqual({ method: 'PATCH', url: '/api/calendario/d1/rangos/s1/estado', body: { status: 'in_progress' } })
    expect(toasts()).toContain('El turno 09:00–11:00 ahora está: En proceso')
    // El turno iniciado ofrece finalizarlo; el otro sigue por iniciar.
    expect(wrapper.find('button[aria-label="Finalizar el turno 09:00–11:00"]').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Iniciar el turno 18:00–20:00"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('«Finalizar turno» no cambia nada por sí solo: abre el panel de la foto de ese turno', async () => {
    mockApi('GET', '/api/calendario/d1', workDayDetail({ status: 'in_progress', slots: [workSlot({ status: 'in_progress' }), workSlot({ id: 's2', start: '18:00', end: '20:00', status: 'in_progress' })] }))
    const wrapper = await mount()
    await flush(10)
    await wrapper.get('button[aria-label="Finalizar el turno 09:00–11:00"]').trigger('click')
    await flush(20)
    expect(calls.some(call => call.method === 'PATCH')).toBe(false)
    // El panel se carga diferido.
    await vi.waitFor(() => expect(wrapper.text()).toContain('Finalizar el turno 09:00–11:00'))
    expect(buttonsWithText(wrapper, 'Finalizar con evidencia')[0]!.attributes('disabled')).toBeDefined()
    // Mientras el panel está abierto no se abre el de otro turno.
    expect(wrapper.get('button[aria-label="Finalizar el turno 18:00–20:00"]').attributes('disabled')).toBeDefined()
    await buttonsWithText(wrapper, 'Cancelar')[0]!.trigger('click')
    await flush()
    expect(wrapper.find('button[aria-label="Finalizar el turno 09:00–11:00"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('un turno finalizado enlaza a su foto; sin foto dice si es anterior al requisito o si ya no está disponible', async () => {
    mockApi('GET', '/api/calendario/d1', workDayDetail({
      status: 'finished',
      slots: [
        workSlot({ status: 'finished', endedAt: '2026-11-22T17:00:00.000Z', evidence: { fileId: 'file-1', fileName: 'turno-0900-1100.jpg' } }),
        workSlot({ id: 's2', start: '12:00', end: '13:00', status: 'finished' }),
        workSlot({ id: 's3', start: '18:00', end: '20:00', status: 'finished', endedAt: '2026-11-22T02:00:00.000Z' }),
      ],
    }))
    const wrapper = await mount()
    await flush(10)
    const slots = wrapper.get('[aria-label="Turnos del día"]').findAll('li')
    const link = slots[0]!.get('a')
    expect(link.attributes('href')).toBe('/api/files/file-1/content')
    expect(link.attributes('aria-label')).toBe('Ver la evidencia del turno 09:00–11:00')
    expect(link.get('img').attributes('src')).toBe('/api/files/file-1/thumbnail')
    // Sin miniatura (o si falla) queda el icono, en la misma caja.
    await link.get('img').trigger('error')
    expect(link.find('img').exists()).toBe(false)
    expect(slots[1]!.text()).toContain('Sin evidencia (anterior al requisito)')
    expect(slots[2]!.text()).toContain('Evidencia no disponible')
    expect(wrapper.findAll('button').some(button => /Iniciar|Finalizar/.test(button.text()))).toBe(false)
    wrapper.unmount()
  })

  it('si al iniciar ya no está asignado (403), avisa con el texto del servidor y, al refrescar, los botones desaparecen', async () => {
    mockApi('PATCH', '/api/calendario/d1/rangos/s1/estado', failFromServer(403, 'Forbidden', 'Solo quienes están asignados al día pueden cambiar su estado.'))
    const wrapper = await mount()
    await flush(10)
    mockApi('GET', '/api/calendario/d1', workDayDetail({ members: [] }))
    await wrapper.get('button[aria-label="Iniciar el turno 09:00–11:00"]').trigger('click')
    await flush(10)
    expect(toasts()).toContain('Solo quienes están asignados al día pueden cambiar su estado.')
    await vi.waitFor(() => expect(buttonsWithText(wrapper, 'Iniciar')).toHaveLength(0))
    expect(wrapper.text()).toContain(HINT)
    wrapper.unmount()
  })

  it('el editor que no está asignado solo ve: el estado de cada turno sin botones, sin editar ni eliminar, y se le explica por qué', async () => {
    setMe('editor', 'u5')
    const wrapper = await mount()
    await flush(10)
    expect(buttonsWithText(wrapper, 'Iniciar')).toHaveLength(0)
    expect(wrapper.get('[aria-label="Turnos del día"]').text()).toContain('Sin iniciar')
    expect(wrapper.text()).toContain(HINT)
    expect(buttonsWithText(wrapper, 'Editar')).toHaveLength(0)
    expect(buttonsWithText(wrapper, 'Eliminar')).toHaveLength(0)
    await wrapper.get('button[aria-label="Cerrar"]').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
    wrapper.unmount()
  })

  it('un día que ya no existe lo explica sin reintento; otro fallo ofrece reintentar', async () => {
    mockApi('GET', '/api/calendario/d1', failFromServer(404, 'No encontrado', 'Ese día ya no está en el calendario.'))
    const gone = await mount()
    await flush(10)
    expect(gone.text()).toContain('Ese día ya no está en el calendario.')
    expect(buttonsWithText(gone, 'Reintentar')).toHaveLength(0)
    gone.unmount()

    clearNuxtData()
    mockApi('GET', '/api/calendario/d1', failWith(500))
    const failed = await mount()
    await flush(10)
    expect(failed.get('[role="alert"]').text()).toContain('No pudimos cargar el día')
    mockApi('GET', '/api/calendario/d1', workDayDetail())
    await buttonsWithText(failed, 'Reintentar')[0]!.trigger('click')
    await flush(10)
    expect(failed.get('h2').text()).toBe('Servicio dominical')
    failed.unmount()
  })

  it('quien administra sin estar asignado edita y elimina, pero no cambia el estado; asignado, sí', async () => {
    const wrapper = await mount(true)
    await flush(10)
    expect(wrapper.text()).toContain(HINT)
    expect(buttonsWithText(wrapper, 'Iniciar')).toHaveLength(0)
    expect(buttonsWithText(wrapper, 'Editar')).toHaveLength(1)
    expect(buttonsWithText(wrapper, 'Eliminar')).toHaveLength(1)
    wrapper.unmount()

    clearNuxtData()
    mockApi('GET', '/api/calendario/d1', workDayDetail({ members: [{ userId: 'u9', name: 'Pastor', active: true }] }))
    const assigned = await mount(true)
    await flush(10)
    expect(assigned.text()).not.toContain(HINT)
    expect(buttonsWithText(assigned, 'Iniciar')).toHaveLength(2)
    assigned.unmount()
  })

  it('Editar entrega el día cargado al formulario', async () => {
    const wrapper = await mount(true)
    await flush(10)
    await buttonsWithText(wrapper, 'Editar')[0]!.trigger('click')
    expect(wrapper.emitted('edit')![0]).toEqual([workDayDetail()])
    wrapper.unmount()
  })

  it('Eliminar pide confirmación: cancelar no borra; aceptar borra, avisa y cierra', async () => {
    mockApi('DELETE', '/api/calendario/d1', null)
    const wrapper = await mount(true)
    await flush(10)
    await buttonsWithText(wrapper, 'Eliminar')[0]!.trigger('click')
    await flush()
    expect(useConfirm().options.value).toMatchObject({ title: '¿Eliminar «Servicio dominical» del calendario?', confirmLabel: 'Eliminar día', danger: true })
    useConfirm().cancel()
    await flush(10)
    expect(calls.some(call => call.method === 'DELETE')).toBe(false)
    expect(wrapper.emitted('close')).toBeUndefined()

    await buttonsWithText(wrapper, 'Eliminar')[0]!.trigger('click')
    await flush()
    useConfirm().accept()
    await flush(10)
    expect(calls.some(call => call.method === 'DELETE' && call.url === '/api/calendario/d1')).toBe(true)
    expect(toasts()).toContain('Se eliminó «Servicio dominical» del calendario')
    expect(wrapper.emitted('close')).toHaveLength(1)
    wrapper.unmount()
  })

  it('si no se pudo eliminar, avisa y el detalle sigue abierto', async () => {
    mockApi('DELETE', '/api/calendario/d1', failWith(500))
    const wrapper = await mount(true)
    await flush(10)
    await buttonsWithText(wrapper, 'Eliminar')[0]!.trigger('click')
    await flush()
    useConfirm().accept()
    await flush(10)
    expect(toasts()).toContain('No pudimos eliminar el día. Inténtalo de nuevo.')
    expect(wrapper.emitted('close')).toBeUndefined()
    wrapper.unmount()
  })
})
