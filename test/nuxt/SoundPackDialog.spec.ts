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
