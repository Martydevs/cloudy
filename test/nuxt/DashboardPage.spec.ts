import { mountSuspended } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { h } from 'vue'
import DashboardPage from '~/components/ui/DashboardPage.vue'
import { navItems } from '~/utils/navigation'

const section = (to: string) => navItems.find(item => item.to === to)!

describe('DashboardPage', () => {
  // Sesión de administrador: sin ella el middleware global manda `/solicitudes`, `/canciones`… al login.
  beforeEach(() => {
    useMe().me.value = {
      user: { id: 'u1', email: 'ana@iglesia.org', name: 'Ana Pérez' },
      profile: { userId: 'u1', email: 'ana@iglesia.org', name: 'Ana Pérez', role: 'admin', status: 'active', createdAt: '' },
    }
    useMe().loaded.value = true
  })

  it('muestra un encabezado de página, su descripción y el contenido', async () => {
    const wrapper = await mountSuspended(DashboardPage, {
      props: { title: 'Actividad', description: 'Quién hizo qué en el disco del equipo.' },
      slots: { default: () => h('section', 'Registro del equipo') },
    })

    expect(wrapper.findAll('h1').map(heading => heading.text())).toEqual(['Actividad'])
    expect(wrapper.get('header p').text()).toBe('Quién hizo qué en el disco del equipo.')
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
    expect(header.findAll('header').length).toBe(0)
    expect(wrapper.findAll('header').length).toBe(1)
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
      props: { title: 'Hola', gap: 'lg' },
      attrs: { class: 'pb-56' },
      slots: { description: () => 'Resumen del equipo' },
    })

    expect(wrapper.get('header p').text()).toBe('Resumen del equipo')
    expect(wrapper.classes()).toEqual(expect.arrayContaining(['gap-6', 'pb-56']))
    expect(wrapper.classes()).not.toContain('gap-4')
    wrapper.unmount()
  })

  it('toma título y descripción de la sección activa cuando no recibe title', async () => {
    const wrapper = await mountSuspended(DashboardPage, { route: '/solicitudes' })

    expect(wrapper.findAll('h1').map(heading => heading.text())).toEqual(['Solicitudes'])
    expect(wrapper.get('header p').text()).toBe(section('/solicitudes').description)
    wrapper.unmount()
  })

  it('con title propio no hereda la descripción de la sección', async () => {
    const wrapper = await mountSuspended(DashboardPage, { props: { title: 'Mi canción' }, route: '/canciones' })

    expect(wrapper.get('h1').text()).toBe('Mi canción')
    expect(wrapper.find('header p').exists()).toBe(false)
    wrapper.unmount()
  })

  it('title vacío deja un único h1 sr-only con la etiqueta de la sección y sin encabezado', async () => {
    const wrapper = await mountSuspended(DashboardPage, { props: { title: '' }, route: '/canciones' })

    const headings = wrapper.findAll('h1')
    expect(headings.length).toBe(1)
    expect(headings[0]!.text()).toBe('Canciones')
    expect(headings[0]!.classes()).toContain('sr-only')
    expect(wrapper.find('header').exists()).toBe(false)
    wrapper.unmount()
  })

  it('hideTitle conserva las acciones y el enlace de volver visibles', async () => {
    const wrapper = await mountSuspended(DashboardPage, {
      props: { title: 'archivo.pdf', hideTitle: true },
      route: '/archivos',
      slots: {
        back: () => h('a', { href: '/archivos' }, 'Volver'),
        actions: () => h('button', { type: 'button' }, 'Descargar'),
      },
    })

    const headings = wrapper.findAll('h1')
    expect(headings.length).toBe(1)
    expect(headings[0]!.text()).toBe('archivo.pdf')
    expect(headings[0]!.classes()).toContain('sr-only')
    expect(wrapper.get('header a').text()).toBe('Volver')
    expect(wrapper.get('header button').text()).toBe('Descargar')
    wrapper.unmount()
  })

  it('solo con back no deja una fila vacía de título y acciones', async () => {
    const wrapper = await mountSuspended(DashboardPage, {
      props: { title: '' },
      route: '/canciones',
      slots: { back: () => h('a', { href: '/canciones' }, 'Volver') },
    })

    expect(wrapper.get('header').element.children.length).toBe(1)
    wrapper.unmount()
  })

  it('expone titleId en el slot title y lo usa el h1', async () => {
    const wrapper = await mountSuspended(DashboardPage, {
      props: { title: 'Generación' },
      slots: { title: ({ titleId }: { titleId: string }) => h('span', { 'data-for': titleId }, 'Generación del lunes') },
    })

    const heading = wrapper.get('h1')
    expect(heading.attributes('id')).toBeTruthy()
    expect(wrapper.get('span[data-for]').attributes('data-for')).toBe(heading.attributes('id'))
    wrapper.unmount()
  })

  it('aplica gap y width (narrow → max-w-2xl, form → max-w-5xl)', async () => {
    const wrapper = await mountSuspended(DashboardPage, { props: { title: 'Mi perfil', gap: 'sm', width: 'narrow' } })

    expect(wrapper.classes()).toEqual(expect.arrayContaining(['gap-3', 'lg:gap-4', 'max-w-2xl', 'mx-auto']))
    wrapper.unmount()

    const form = await mountSuspended(DashboardPage, { props: { title: 'Agendar día', width: 'form' } })
    expect(form.classes()).toEqual(expect.arrayContaining(['gap-4', 'max-w-5xl', 'mx-auto']))
    form.unmount()

    const xl = await mountSuspended(DashboardPage, { props: { title: 'Canciones', gap: 'xl', width: 'fluid' } })
    expect(xl.classes()).toContain('gap-8')
    expect(xl.classes()).not.toContain('max-w-2xl')
    xl.unmount()
  })

  it('pone el título de la pestaña: el visible, headTitle o la sección', async () => {
    const tab = async () => {
      await new Promise(resolve => setTimeout(resolve, 20))
      return document.title
    }

    let wrapper = await mountSuspended(DashboardPage, { props: { title: 'Hola, Ana', headTitle: 'Inicio' } })
    expect(await tab()).toBe('Inicio · Cloudy')
    wrapper.unmount()

    wrapper = await mountSuspended(DashboardPage, { props: { title: '' }, route: '/youtube' })
    expect(await tab()).toBe('YouTube · Cloudy')
    wrapper.unmount()

    wrapper = await mountSuspended(DashboardPage, { props: { title: 'Mi perfil' } })
    expect(await tab()).toBe('Mi perfil · Cloudy')
    wrapper.unmount()
  })
})
