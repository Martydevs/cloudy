import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it, vi } from 'vitest'
import { h } from 'vue'
import DashboardPage from '~/components/ui/DashboardPage.vue'

describe('DashboardPage', () => {
  it('muestra un encabezado de página, su descripción y el contenido', async () => {
    const wrapper = await mountSuspended(DashboardPage, {
      props: { title: 'Actividad', description: 'Quién hizo qué en el disco del equipo.' },
      slots: { default: () => h('section', 'Registro del equipo') },
    })

    expect(wrapper.findAll('h1').map(heading => heading.text())).toEqual(['Actividad'])
    expect(wrapper.get('header > p').text()).toBe('Quién hizo qué en el disco del equipo.')
    expect(wrapper.get('section').text()).toBe('Registro del equipo')
    expect(wrapper.classes()).toContain('gap-4')
    wrapper.unmount()
  })

  it('omite el párrafo cuando no hay descripción ni slot', async () => {
    const wrapper = await mountSuspended(DashboardPage, { props: { title: 'Papelera' } })

    expect(wrapper.find('header p').exists()).toBe(false)
    wrapper.unmount()
  })

  it('prefiere los slots de texto y conserva el clic de la acción en el encabezado', async () => {
    const onClick = vi.fn()
    const wrapper = await mountSuspended(DashboardPage, {
      props: { title: 'Título alternativo', description: 'Descripción alternativa' },
      slots: {
        title: () => h('span', 'Solicitudes'),
        description: () => 'Material de invitados',
        actions: () => h('button', { type: 'button', class: 'btn', onClick }, 'Copiar enlace'),
      },
    })

    const header = wrapper.get('header')
    expect(header.get('h1').text()).toBe('Solicitudes')
    expect(header.get('p').text()).toBe('Material de invitados')
    const action = header.get('button')
    expect(action.text()).toBe('Copiar enlace')
    await action.trigger('click')
    expect(onClick).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('admite una descripción solo por slot y aplica el espacio amplio y la clase al elemento raíz', async () => {
    const wrapper = await mountSuspended(DashboardPage, {
      props: { title: 'Hola', wideSpacing: true },
      attrs: { class: 'pb-56' },
      slots: { description: () => 'Resumen del equipo' },
    })

    expect(wrapper.get('header > p').text()).toBe('Resumen del equipo')
    expect(wrapper.classes()).toEqual(expect.arrayContaining(['gap-6', 'pb-56']))
    expect(wrapper.classes()).not.toContain('gap-4')
    wrapper.unmount()
  })
})
