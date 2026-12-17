// Componentes de UI generativa: renderizado, estado editable, acciones y mensajes con parches.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { compileSpecStream } from '@json-render/core'
import type { Spec } from '@json-render/core'
import ChatGenerativeMessage from '~/components/ui/chatbot/ChatGenerativeMessage.vue'
import ChatGenerativeUi from '~/components/ui/chatbot/ChatGenerativeUi.vue'
import { flush } from './helpers/api'

const { navigateToMock } = vi.hoisted(() => ({ navigateToMock: vi.fn() }))
mockNuxtImport('navigateTo', () => navigateToMock)

enableAutoUnmount(afterEach)
afterEach(() => navigateToMock.mockReset())

const patch = (path: string, value: unknown) => ({ op: 'add', path, value })
const el = (type: string, props: Record<string, unknown>, children: string[] = [], extra: Record<string, unknown> = {}) =>
  ({ type, props, children, ...extra })

const summaryPatches = [
  patch('/root', 'resumen'),
  patch('/elements/resumen', el('Card', { title: 'Semana del 14 al 20 de diciembre', description: 'Actividad del equipo de producción' }, ['metricas', 'avance', 'pendientes', 'ir'])),
  patch('/elements/metricas', el('Stack', { direction: 'row', gap: 'md' }, ['m1', 'm2', 'm3'])),
  patch('/elements/m1', el('Metric', { label: 'Peticiones aprobadas', value: 18, hint: '+5 que la semana pasada', trend: 'up' })),
  patch('/elements/m2', el('Metric', { label: 'Presentaciones', value: 7, hint: 'Canciones con .pptx', trend: 'flat' })),
  patch('/elements/m3', el('Metric', { label: 'Archivos subidos', value: 42, hint: '3 en la papelera', trend: 'down' })),
  patch('/elements/avance', el('Progress', { label: 'Turnos finalizados del domingo', value: 60 })),
  patch('/elements/pendientes', el('Stack', { direction: 'column', gap: 'sm' }, ['pendiente'], { repeat: { statePath: '/pendientes', key: 'id' } })),
  patch('/elements/pendiente', el('ListItem', { title: { $item: 'titulo' }, description: { $item: 'detalle' } })),
  patch('/state/pendientes', []),
  patch('/state/pendientes/0', { id: '1', titulo: 'Confirmar quién opera las luces', detalle: 'Domingo, 08:00' }),
  patch('/state/pendientes/1', { id: '2', titulo: 'Revisar el pack de sonidos «Niños»', detalle: 'Actividad del sábado' }),
  patch('/elements/ir', el('Button', { label: 'Abrir el calendario', variant: 'outline' }, [], { on: { press: { action: 'openPage', params: { path: '/calendario' } } } })),
]

const formPatches = [
  patch('/root', 'form'),
  patch('/elements/form', el('Card', { title: 'Nueva petición de oración', description: null }, ['nombre', 'texto', 'anonima', 'enviar', 'ok'])),
  patch('/elements/nombre', el('Input', { label: 'Nombre', value: { $bindState: '/form/nombre' }, placeholder: 'Quién la envía', multiline: null })),
  patch('/elements/texto', el('Input', { label: 'Petición', value: { $bindState: '/form/texto' }, placeholder: 'Escribe la petición', multiline: true })),
  patch('/elements/anonima', el('Checkbox', { label: 'Mostrarla sin nombre', checked: { $bindState: '/form/anonima' } })),
  patch('/elements/enviar', el('Button', { label: 'Guardar', variant: 'primary' }, [], { on: { press: { action: 'setState', params: { statePath: '/enviada', value: true } } } })),
  patch('/elements/ok', el('Alert', { message: { $template: 'Listo: guardé la petición de ${/form/nombre}.' }, tone: 'success' }, [], { visible: { $state: '/enviada' } })),
  patch('/state/form', { nombre: '', texto: '', anonima: false }),
]

const specOf = (scenario: 'resumen' | 'formulario'): Spec => {
  const patches = scenario === 'resumen' ? summaryPatches : formPatches
  return compileSpecStream(patches.map(patch => JSON.stringify(patch)).join('\n')) as unknown as Spec
}

describe('ChatGenerativeUi', () => {
  it('pinta el resumen con los componentes del catálogo, la lista desde el estado y abre páginas de Cloudy', async () => {
    const wrapper = await mountSuspended(ChatGenerativeUi, { props: { spec: specOf('resumen'), loading: true } })
    expect(wrapper.attributes('aria-busy')).toBe('true')
    expect(wrapper.get('h3').text()).toBe('Semana del 14 al 20 de diciembre')
    expect(wrapper.text()).toContain('Peticiones aprobadas')
    expect(wrapper.text()).toContain('18')
    expect(wrapper.findAll('[role="img"]').map(i => i.attributes('aria-label'))).toEqual(['Sube', 'Sin cambio', 'Baja'])
    expect(wrapper.get('progress').attributes('aria-label')).toBe('Turnos finalizados del domingo')
    expect(wrapper.text()).toContain('Confirmar quién opera las luces')
    expect(wrapper.text()).toContain('Revisar el pack de sonidos «Niños»')

    await wrapper.get('button').trigger('click')
    await flush()
    expect(navigateToMock).toHaveBeenCalledWith('/calendario')
  })

  it('openPage nunca sale de Cloudy', async () => {
    const spec = compileSpecStream([
      JSON.stringify({ op: 'add', path: '/root', value: 'b' }),
      JSON.stringify({ op: 'add', path: '/elements/b', value: { type: 'Button', props: { label: 'Ir', variant: null }, children: [], on: { press: { action: 'openPage', params: { path: '//evil.example' } } } } }),
    ].join('\n')) as unknown as Spec
    const wrapper = await mountSuspended(ChatGenerativeUi, { props: { spec } })
    expect(wrapper.get('button').classes()).toContain('btn-primary')
    await wrapper.get('button').trigger('click')
    await flush()
    expect(navigateToMock).not.toHaveBeenCalled()
  })

  it('el formulario escribe en el estado, muestra el aviso tras guardar y no pierde lo escrito cuando llega más spec', async () => {
    const wrapper = await mountSuspended(ChatGenerativeUi, { props: { spec: specOf('formulario') } })
    const name = wrapper.get('input[type="text"]')
    expect(wrapper.get(`label[for="${name.attributes('id')}"]`).text()).toBe('Nombre')
    expect(wrapper.find('textarea').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('Listo:')

    await name.setValue('Ana')
    await wrapper.get('input[type="checkbox"]').setValue(true)
    const spec = specOf('formulario')
    await wrapper.setProps({ spec: { ...spec, state: { ...spec.state, extra: 1 } } })
    expect((wrapper.get('input[type="text"]').element as HTMLInputElement).value).toBe('Ana')
    expect((wrapper.get('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(true)

    await wrapper.findAll('button').find(b => b.text() === 'Guardar')!.trigger('click')
    await flush()
    expect(wrapper.text()).toContain('Listo: guardé la petición de Ana.')
  })

  it('regresión: un arreglo que llega vacío y luego con elementos se completa, y lo que la persona editó no se pisa', async () => {
    const full = specOf('resumen')
    const streaming = { ...full, state: { pendientes: [] } }
    const wrapper = await mountSuspended(ChatGenerativeUi, { props: { spec: streaming, loading: true } })
    expect(wrapper.text()).not.toContain('Confirmar quién opera las luces')
    await wrapper.setProps({ spec: full, loading: false })
    expect(wrapper.text()).toContain('Confirmar quién opera las luces')

    // Formulario: lo escrito sobrevive aunque el spec cambie el valor inicial de ese campo.
    const form = await mountSuspended(ChatGenerativeUi, { props: { spec: specOf('formulario') } })
    await form.get('input[type="text"]').setValue('Ana')
    const spec = specOf('formulario')
    await form.setProps({ spec: { ...spec, state: { form: { nombre: 'Otro', texto: 'nuevo', anonima: false } } } })
    expect((form.get('input[type="text"]').element as HTMLInputElement).value).toBe('Ana')
    expect((form.get('textarea').element as HTMLTextAreaElement).value).toBe('nuevo')
  })

  it('sin spec no pinta nada', async () => {
    const wrapper = await mountSuspended(ChatGenerativeUi, { props: { spec: null } })
    expect(wrapper.text()).toBe('')
  })
})

describe('ChatGenerativeMessage', () => {
  it('muestra el texto de la respuesta y, si hay parches, la UI', async () => {
    const wrapper = await mountSuspended(ChatGenerativeMessage, { props: { parts: [
      { type: 'text', text: 'Este es el resumen de la semana del equipo:' },
      ...summaryPatches.map(patch => ({ type: 'data-spec', data: { type: 'patch', patch } })),
    ] } })
    await vi.waitFor(() => expect(wrapper.text()).toContain('Este es el resumen de la semana del equipo:'))
    expect(wrapper.find('h3').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('"op"')

    const plain = await mountSuspended(ChatGenerativeMessage, { props: { parts: [{ type: 'text', text: 'Puedo dibujar un resumen.' }] } })
    await vi.waitFor(() => expect(plain.text()).toContain('Puedo dibujar'))
    expect(plain.find('h3').exists()).toBe(false)
  })
})
