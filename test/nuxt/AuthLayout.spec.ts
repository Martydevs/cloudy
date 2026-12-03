// Layout `auth` (login, registro, recuperar, restablecer, pendiente): un solo `main` con el formulario primero en el DOM
// y el paisaje decorativo después (se coloca delante solo con CSS desde `lg`).
import { describe, expect, it } from 'vitest'
import { h } from 'vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import AuthLayout from '~/layouts/auth.vue'

const mount = () => mountSuspended(AuthLayout, { slots: { default: () => h('h1', 'Página de acceso') } })

describe('layout auth', () => {
  it('tiene un solo main con el logo, el cambio de tema y la página', async () => {
    const wrapper = await mount()
    const mains = wrapper.findAll('main')
    expect(mains).toHaveLength(1)
    const main = mains[0]!
    expect(main.attributes('id')).toBe('contenido')
    expect(main.get('a[aria-label="Cloudy, ir al inicio"]').attributes('href')).toBe('/')
    expect(main.find('button[aria-label^="Cambiar a tema"]').exists()).toBe(true)
    expect(main.get('h1').text()).toBe('Página de acceso')
    expect(main.find('[data-toast-region]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('el paisaje va después del formulario, oculto a la tecnología de apoyo y solo desde lg', async () => {
    const wrapper = await mount()
    const hero = wrapper.get('[data-auth-hero]')
    expect(hero.attributes('aria-hidden')).toBe('true')
    expect(hero.classes()).toEqual(expect.arrayContaining(['hidden', 'lg:block', 'lg:order-first']))
    expect(hero.find('a, button, input, [tabindex]').exists()).toBe(false)
    const main = wrapper.get('main').element
    expect(main.compareDocumentPosition(hero.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(main.contains(hero.element)).toBe(false)
    wrapper.unmount()
  })
})
