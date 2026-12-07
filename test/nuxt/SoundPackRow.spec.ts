// Fila de packs del panel de sonidos mientras carga.
import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import SoundPackRow from '~/components/soundboard/SoundPackRow.vue'

describe('SoundPackRow', () => {
  it('cargando: tres esqueletos que no desbordan la pantalla', async () => {
    const wrapper = await mountSuspended(SoundPackRow, { props: { packs: null, pending: true, error: null, activeId: null, filterText: '' } })
    const loading = wrapper.get('[aria-busy="true"]')
    expect(loading.findAll('.skeleton')).toHaveLength(3)
    // Regresión: a 360 px los tres esqueletos de 10 rem (fijos, sin encogerse) hacían scroll horizontal en toda la página
    // al llegar al panel desde otra página (la fila se carga en el navegador).
    expect(loading.classes()).toContain('overflow-hidden')
  })
})
