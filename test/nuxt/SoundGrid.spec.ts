// Rejilla de sonidos: el avance de lo que suena (cambia en cada cuadro) lo lee solo la tarjeta que suena. La rejilla no
// depende de él: con el panel lleno (300 tarjetas), un solo efecto sonando no debe redibujarla entera 60 veces por segundo
// (medido en el navegador: la mitad del hilo principal a velocidad normal y ~14 cuadros por segundo con CPU 4× más lenta).
import { describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import SoundGrid from '~/components/soundboard/SoundGrid.vue'
import type { SoundPlayStatus } from '~/composables/useSoundPlayer'
import { library } from './soundboard-fixtures'

describe('SoundGrid', () => {
  it('el avance de un sonido actualiza su tarjeta sin volver a dibujar la rejilla ni las demás tarjetas', async () => {
    const position = ref<Record<string, number>>({})
    const status = ref<Record<string, SoundPlayStatus>>({})
    // La rejilla consulta `selected.includes` una vez por tarjeta cada vez que se dibuja: sirve de contador de sus renders.
    const selected: string[] = []
    const includes = vi.spyOn(selected, 'includes')
    const wrapper = await mountSuspended(SoundGrid, {
      props: {
        sounds: library(),
        grouped: true,
        selected,
        statusOf: (id: string) => status.value[id] ?? 'idle',
        positionOf: (id: string) => position.value[id] ?? 0,
      },
    })
    const card = (name: string) => wrapper.findAll('article').find(article => article.get('h3').text() === name)!

    status.value = { s1: 'playing' }
    await nextTick()
    expect(card('Aplausos').text()).toContain('0:00 / 0:05')
    const rendersBefore = includes.mock.calls.length
    const others = wrapper.findAll('article').filter(article => article.get('h3').text() !== 'Aplausos').map(article => article.html())

    // Varios cuadros de avance, como los escribe el reproductor (un objeto nuevo cada vez).
    for (const ms of [16, 33, 50, 1500, 3100]) {
      position.value = { ...position.value, s1: ms }
      await nextTick()
    }
    expect(card('Aplausos').text()).toContain('0:03 / 0:05')
    expect(card('Aplausos').get('progress').attributes('value')).toBe('74')
    expect(includes.mock.calls.length).toBe(rendersBefore)
    expect(wrapper.findAll('article').filter(article => article.get('h3').text() !== 'Aplausos').map(article => article.html())).toEqual(others)
  })

  it('en pausa conserva su avance; en reposo no muestra ninguno', async () => {
    const wrapper = await mountSuspended(SoundGrid, {
      props: {
        sounds: library().slice(0, 2),
        grouped: false,
        selected: [],
        statusOf: (id: string) => (id === 's1' ? 'paused' : 'idle') as SoundPlayStatus,
        positionOf: () => 2100,
      },
    })
    const [paused, idle] = wrapper.findAll('article')
    expect(paused!.text()).toContain('0:02 / 0:05')
    expect(idle!.find('progress').exists()).toBe(false)
  })
})
