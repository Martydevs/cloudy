// Diálogo de packs: agregar la selección a un pack existente o crear uno nuevo (con sus cuatro estados de la lista) y
// renombrar un pack (validación del nombre igual que el servidor).
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import type { VueWrapper } from '@vue/test-utils'
import SoundPackDialog from '~/components/soundboard/SoundPackDialog.vue'
import { calls, failWith, flush, mockApi, resetCalls } from './helpers/api'
import { pack, setMe, toasts } from './soundboard-fixtures'

type Wrapper = VueWrapper
let mounted: Wrapper | null = null

beforeEach(() => {
  clearNuxtData()
  resetCalls()
  useToast().toasts.value = []
  setMe('editor')
  mockApi('GET', '/api/me', () => useMe().me.value)
  mockApi('GET', '/api/soundboard/packs', { items: [pack()] })
})

afterEach(() => {
  mounted?.unmount()
  mounted = null
})

async function mount(props: Record<string, unknown>) {
  mounted = await mountSuspended(SoundPackDialog, { props, attachTo: document.body })
  await flush(10)
  return mounted
}

describe('SoundPackDialog', () => {
  it('con más de 100 sonidos elegidos explica el tope antes de enviar y no manda ninguna petición', async () => {
    const soundIds = Array.from({ length: 101 }, (_, i) => `s${i}`)
    const wrapper = await mount({ soundIds })
    const alert = wrapper.get('[role="alert"]')
    expect(alert.text()).toBe('Elegiste 101 sonidos y a un pack se le pueden agregar hasta 100 a la vez. Cierra este diálogo y quita 1 sonido de la selección.')
    const existing = wrapper.findAll('button').find(b => b.text().includes('Juegos de hoy'))!
    const create = wrapper.get('button[type="submit"]')
    for (const button of [existing, create]) {
      expect(button.attributes('disabled')).toBeDefined()
      expect(button.attributes('aria-describedby')).toBe(alert.attributes('id'))
    }
    await existing.trigger('click')
    await wrapper.get('input[type="text"]').setValue('Todo')
    await wrapper.get('form').trigger('submit')
    await flush(10)
    expect(calls.filter(c => c.method !== 'GET')).toEqual([])
    expect(wrapper.emitted('done')).toBeUndefined()

    // Con 100 justos no hay aviso y se envía.
    mounted!.unmount()
    mockApi('POST', '/api/soundboard/packs/k1/sonidos', pack())
    const ok = await mount({ soundIds: soundIds.slice(0, 100) })
    expect(ok.find('[role="alert"]').exists()).toBe(false)
    await ok.findAll('button').find(b => b.text().includes('Juegos de hoy'))!.trigger('click')
    await flush(10)
    expect((calls.find(c => c.url === '/api/soundboard/packs/k1/sonidos')?.body as { soundIds: string[] }).soundIds).toHaveLength(100)
  })

  it('agrega la selección a un pack existente y termina', async () => {
    mockApi('POST', '/api/soundboard/packs/k1/sonidos', pack({ soundIds: ['s1', 's4', 's2'], itemCount: 3 }))
    const wrapper = await mount({ soundIds: ['s2'] })
    expect(wrapper.get('h2').text()).toBe('Agregar 1 sonido a un pack')
    await wrapper.findAll('button').find(b => b.text().includes('Juegos de hoy'))!.trigger('click')
    await flush(10)
    expect(calls.find(c => c.url === '/api/soundboard/packs/k1/sonidos')?.body).toEqual({ soundIds: ['s2'] })
    expect(toasts()).toContain('Se agregaron los sonidos a «Juegos de hoy»')
    expect(wrapper.emitted('done')).toHaveLength(1)
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('sin packs lo explica; si la lista falla ofrece reintentar', async () => {
    mockApi('GET', '/api/soundboard/packs', { items: [] })
    let wrapper = await mount({ soundIds: ['s2'] })
    expect(wrapper.text()).toContain('Aún no hay packs.')
    wrapper.unmount()
    clearNuxtData()
    mockApi('GET', '/api/soundboard/packs', failWith(500))
    wrapper = await mount({ soundIds: ['s2'] })
    expect(wrapper.text()).toContain('No pudimos cargar los packs.')
  })

  it('renombrar valida el nombre y guarda', async () => {
    mockApi('PATCH', '/api/soundboard/packs/k1', pack({ name: 'Concurso' }))
    const wrapper = await mount({ pack: pack() })
    expect(wrapper.get('h2').text()).toBe('Renombrar pack')
    const input = wrapper.get('input[type="text"]')
    expect((input.element as HTMLInputElement).value).toBe('Juegos de hoy')
    await input.setValue('   ')
    await wrapper.get('form').trigger('submit')
    await flush(5)
    expect(input.attributes('aria-invalid')).toBe('true')
    expect(calls.some(c => c.method === 'PATCH')).toBe(false)
    await input.setValue('Concurso')
    await wrapper.get('form').trigger('submit')
    await flush(10)
    expect(calls.find(c => c.method === 'PATCH')?.body).toEqual({ name: 'Concurso' })
    expect(toasts()).toContain('El pack ahora se llama «Concurso»')
  })
})
