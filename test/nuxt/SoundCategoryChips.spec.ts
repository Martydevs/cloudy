// Chips de filtro: «Todos», «Favoritos» y una por categoría, en un grupo con nombre; el elegido con `aria-pressed`.
import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import SoundCategoryChips from '~/components/soundboard/SoundCategoryChips.vue'

describe('SoundCategoryChips', () => {
  it('lista los chips en orden y marca el elegido', async () => {
    const wrapper = await mountSuspended(SoundCategoryChips, { props: { categories: ['Celebración', 'Juegos'], modelValue: 'cat:Juegos' } })
    expect(wrapper.get('[role="group"]').attributes('aria-label')).toBe('Filtrar sonidos')
    const chips = wrapper.findAll('button')
    expect(chips.map(chip => chip.text())).toEqual(['Todos', 'Favoritos', 'Celebración', 'Juegos'])
    expect(chips.map(chip => chip.attributes('aria-pressed'))).toEqual(['false', 'false', 'false', 'true'])
  })

  it('elegir un chip escribe el modelo', async () => {
    const wrapper = await mountSuspended(SoundCategoryChips, { props: { categories: ['Juegos'], modelValue: 'all' } })
    const [, favorites, games] = wrapper.findAll('button')
    await favorites!.trigger('click')
    await games!.trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([['favorites'], ['cat:Juegos']])
  })

  it('la estrella de «Favoritos» se rellena solo cuando ese chip está elegido (SVG en línea, clase sobre el `path`)', async () => {
    const off = await mountSuspended(SoundCategoryChips, { props: { categories: [], modelValue: 'all' } })
    expect(off.findAll('button')[1]!.get('svg').classes()).not.toContain('[&_path]:fill-current')
    const on = await mountSuspended(SoundCategoryChips, { props: { categories: [], modelValue: 'favorites' } })
    expect(on.findAll('button')[1]!.get('svg').classes()).toContain('[&_path]:fill-current')
  })
})
