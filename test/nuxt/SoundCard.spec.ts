// Tarjeta de un sonido: nombres accesibles con el nombre del sonido, estrella con `aria-pressed`, casilla siempre visible,
// estado de reproducción dicho con texto e ícono (no solo color), avance «0:03 / 0:05» y error con reintento.
import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import SoundCard from '~/components/soundboard/SoundCard.vue'
import { sound } from './soundboard-fixtures'

const mount = (props: Record<string, unknown> = {}) => mountSuspended(SoundCard, { props: { sound: sound(), ...props } })

describe('SoundCard', () => {
  it('en reposo: nombre, duración redondeada hacia arriba, forma de onda decorativa y controles con nombre', async () => {
    const wrapper = await mount()
    expect(wrapper.get('h3').text()).toBe('Aplausos')
    expect(wrapper.text()).toContain('0:05')
    expect(wrapper.find('progress').exists()).toBe(false)
    expect(wrapper.findAll('[aria-hidden="true"] > span').length).toBeGreaterThanOrEqual(24)
    expect(wrapper.find('button[aria-label="Reproducir Aplausos"]').exists()).toBe(true)
    expect(wrapper.get('[aria-label="Marcar Aplausos como favorito"]').attributes('aria-pressed')).toBe('false')
    expect(wrapper.get('[aria-label="Marcar Aplausos como favorito"] svg').classes()).not.toContain('[&_path]:fill-current')
    expect(wrapper.get('input[type="checkbox"]').attributes('aria-label')).toBe('Seleccionar Aplausos')
    expect(wrapper.attributes('data-search-hit')).toBe('sound:s1')
  })

  it('sonando: botón «Pausar», texto «Sonando», barra de avance y tiempo transcurrido / total', async () => {
    const wrapper = await mount({ status: 'playing', positionMs: 3100 })
    expect(wrapper.find('button[aria-label="Pausar Aplausos"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('Sonando')
    expect(wrapper.text()).toContain('0:03 / 0:05')
    expect(wrapper.get('progress').attributes('value')).toBe('74')
    expect(wrapper.attributes('data-status')).toBe('playing')
  })

  it('en pausa dice «En pausa» y ofrece reanudar; cargando ofrece cancelar', async () => {
    let wrapper = await mount({ status: 'paused', positionMs: 1000 })
    expect(wrapper.text()).toContain('En pausa')
    expect(wrapper.find('button[aria-label="Reanudar Aplausos"]').exists()).toBe(true)
    wrapper = await mount({ status: 'loading' })
    expect(wrapper.text()).toContain('Cargando')
    expect(wrapper.find('button[aria-label="Cancelar la carga de Aplausos"]').exists()).toBe(true)
  })

  it('con error lo dice y el botón vuelve a cargar', async () => {
    const wrapper = await mount({ status: 'error' })
    expect(wrapper.text()).toContain('No se pudo cargar')
    await wrapper.get('button[aria-label="Volver a cargar Aplausos"]').trigger('click')
    expect(wrapper.emitted('toggle')?.[0]).toEqual([sound()])
  })

  it('favorito marcado; avisa al tocar la estrella, el botón y la casilla', async () => {
    const wrapper = await mount({ sound: sound({ isFavorite: true }), selected: true })
    const star = wrapper.get('[aria-label="Marcar Aplausos como favorito"]')
    expect(star.attributes('aria-pressed')).toBe('true')
    // Regresión: la estrella del favorito se rellena (no solo cambia de color). En modo CSS de @nuxt/icon era una máscara
    // y `fill-current` no hacía nada; el `path` de lucide trae `fill="none"`, así que la clase va sobre el `path`.
    expect(star.get('svg').classes()).toContain('[&_path]:fill-current')
    await star.trigger('click')
    await wrapper.get('button[aria-label="Reproducir Aplausos"]').trigger('click')
    await wrapper.get('input[type="checkbox"]').trigger('change')
    expect(wrapper.emitted('favorite')).toHaveLength(1)
    expect(wrapper.emitted('toggle')).toHaveLength(1)
    expect(wrapper.emitted('select')?.[0]).toEqual(['s1'])
    // Seleccionada: borde y anillo, no solo un color de borde.
    expect(wrapper.classes()).toEqual(expect.arrayContaining(['border-primary', 'ring-2']))
    expect((wrapper.get('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(true)
  })

  it('«Abrir reproductor» lleva a la página del sonido, antes de la casilla', async () => {
    const wrapper = await mount()
    const open = wrapper.get('a[aria-label="Abrir reproductor de Aplausos"]')
    expect(open.attributes('href')).toBe('/soundboard/s1')
    expect(open.classes()).toEqual(expect.arrayContaining(['btn', 'btn-square']))
    expect(open.classes()).not.toEqual(expect.arrayContaining(['btn-sm']))
    const row = open.element.parentElement!
    const children = [...row.children]
    expect(children.indexOf(open.element)).toBe(children.length - 2)
    expect(wrapper.text()).not.toContain('Largo')
  })

  it('un sonido largo dice «Largo» y `h:mm:ss`, no tiene reproducción instantánea y su botón principal abre el reproductor', async () => {
    const wrapper = await mount({ sound: sound({ name: 'Prédica', durationMs: 5_400_000 }) })
    expect(wrapper.text()).toContain('1:30:00')
    expect(wrapper.get('.badge').text()).toBe('Largo')
    expect(wrapper.text()).toContain('Se escucha en su reproductor')
    expect(wrapper.find('button[aria-label="Reproducir Prédica"]').exists()).toBe(false)
    const links = wrapper.findAll('a[aria-label="Abrir reproductor de Prédica"]')
    expect(links).toHaveLength(1)
    expect(links[0]!.attributes('href')).toBe('/soundboard/s1')
    expect(links[0]!.classes()).toContain('btn-circle')
    // Sin onda decorativa.
    expect(wrapper.findAll('[aria-hidden="true"] > span.rounded-full')).toHaveLength(0)
    expect(wrapper.emitted('toggle')).toBeUndefined()
  })

  it('12 minutos se leen «12:00» y es largo', async () => {
    const wrapper = await mount({ sound: sound({ durationMs: 720_000 }) })
    expect(wrapper.text()).toContain('12:00')
    expect(wrapper.text()).toContain('Largo')
  })
})
