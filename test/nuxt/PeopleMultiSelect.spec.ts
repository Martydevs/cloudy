// Selector múltiple de personas: abre y cierra la lista, filtra por nombre, elige varias sin cerrarse, quita desde los
// avatares, respeta el máximo, se maneja solo con el teclado (patrón combobox de WAI-ARIA) y avisa cada cambio.
import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import PeopleMultiSelect from '~/components/ui/PeopleMultiSelect.vue'

type Wrapper = Awaited<ReturnType<typeof mount>>

const options = [
  { id: 'u1', name: 'Ana' },
  { id: 'u2', name: 'Luis' },
  { id: 'u3', name: 'Lucía' },
  { id: 'u9', name: 'Pastor' },
]
const copy = messages.calendar.members

async function mount(modelValue: string[] = [], props: Record<string, unknown> = {}) {
  const wrapper = await mountSuspended(PeopleMultiSelect, {
    attachTo: document.body,
    props: {
      modelValue,
      options,
      label: 'Miembros',
      copy,
      'onUpdate:modelValue': (value: string[]) => wrapper.setProps({ modelValue: value }),
      ...props,
    },
  })
  return wrapper
}

const input = (wrapper: Wrapper) => wrapper.get('input[role="combobox"]')
const rows = (wrapper: Wrapper) => wrapper.findAll('[role="option"]')
const names = (wrapper: Wrapper) => rows(wrapper).map(row => row.text().trim())
const row = (wrapper: Wrapper, name: string) => rows(wrapper).find(item => item.text().trim().endsWith(name))!
const avatars = (wrapper: Wrapper) => wrapper.findAll('[data-avatar]').map(button => button.attributes('aria-label'))
const model = (wrapper: Wrapper) => wrapper.props('modelValue') as string[]
const status = (wrapper: Wrapper) => wrapper.get('[role="status"]').text()
const key = (wrapper: Wrapper, name: string) => input(wrapper).trigger('keydown', { key: name })
/** La fila que el campo anuncia como activa. */
const activeRow = (wrapper: Wrapper) => {
  const id = input(wrapper).attributes('aria-activedescendant')
  return id ? wrapper.get(`[id="${id}"]`).text().trim() : null
}

describe('PeopleMultiSelect', () => {
  it('cerrado es un combobox con nombre; al enfocarlo abre la lista con avatar y nombre por fila', async () => {
    const wrapper = await mount()
    expect(input(wrapper).attributes()).toMatchObject({ 'aria-label': 'Miembros', 'aria-expanded': 'false', 'aria-autocomplete': 'list', 'placeholder': 'Buscar por nombre' })
    expect(input(wrapper).attributes('aria-controls')).toBeUndefined()
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
    expect(wrapper.find('[data-avatar]').exists()).toBe(false)
    // Sin nadie elegido, los dos recuadros (avatares y nombres) ya ocupan su lugar, cada uno con su texto: elegir a la
    // primera persona no mueve nada. El texto vacío de los nombres no describe al campo.
    expect(wrapper.find('ul[aria-label="Miembros elegidos"]').exists()).toBe(false)
    // Un solo borde redondeado envuelve los avatares, el campo y los nombres.
    const box = wrapper.get('[data-box]')
    expect(box.classes()).toEqual(expect.arrayContaining(['border', 'rounded-field']))
    expect(Array.from(box.element.children).map(child => child.tagName)).toEqual(['DIV', 'DIV', 'P'])
    expect(box.find('input[role="combobox"]').exists()).toBe(true)
    expect(wrapper.get('[data-chosen]').classes()).toContain('min-h-13')
    expect(wrapper.get('[data-chosen]').text()).toBe('Aún no has elegido a nadie.')
    expect(wrapper.get('[data-names]').classes()).toContain('min-h-5')
    expect(wrapper.get('[data-names]').text()).toBe('Aquí verás los nombres de quienes elijas.')
    expect(input(wrapper).attributes('aria-describedby')).toBeUndefined()

    await input(wrapper).trigger('focus')
    const list = wrapper.get('[role="listbox"]')
    expect(input(wrapper).attributes('aria-expanded')).toBe('true')
    expect(input(wrapper).attributes('aria-controls')).toBe(list.attributes('id'))
    expect(list.attributes()).toMatchObject({ 'aria-multiselectable': 'true', 'aria-label': 'Miembros' })
    // La inicial del avatar y el nombre.
    expect(names(wrapper)).toEqual(['AAna', 'LLuis', 'LLucía', 'PPastor'])
    expect(rows(wrapper).map(item => item.attributes('aria-selected'))).toEqual(['false', 'false', 'false', 'false'])
    wrapper.unmount()
  })

  it('elige varias personas sin cerrarse: avatares arriba, nombres en texto y aviso para lectores de pantalla', async () => {
    const wrapper = await mount()
    await input(wrapper).trigger('click')
    await row(wrapper, 'Luis').trigger('click')
    await row(wrapper, 'Ana').trigger('click')
    expect(model(wrapper)).toEqual(['u2', 'u1'])
    expect(wrapper.find('[role="listbox"]').exists()).toBe(true)
    expect(row(wrapper, 'Ana').attributes('aria-selected')).toBe('true')
    expect(row(wrapper, 'Pastor').attributes('aria-selected')).toBe('false')
    expect(wrapper.get('[data-chosen] > ul[aria-label="Miembros elegidos"]').findAll('li')).toHaveLength(2)
    expect(avatars(wrapper)).toEqual(['Quitar a Luis', 'Quitar a Ana'])
    // Los nombres no dependen de pasar el cursor: están bajo el campo y lo describen.
    const help = wrapper.get(`[id="${input(wrapper).attributes('aria-describedby')}"]`)
    expect(help.text()).toBe('Luis, Ana')
    expect(help.attributes('data-names')).toBeDefined()
    expect(wrapper.get('[data-chosen]').text()).not.toContain('Aún no has elegido a nadie.')
    expect(status(wrapper)).toBe('Se agregó a Ana. 2 de 30.')

    // Volver a tocar una fila elegida la quita.
    await row(wrapper, 'Luis').trigger('click')
    expect(model(wrapper)).toEqual(['u1'])
    expect(status(wrapper)).toBe('Se quitó a Luis. 1 de 30.')
    wrapper.unmount()
  })

  it('tocar una fila no le quita el foco al campo', async () => {
    const wrapper = await mount()
    await input(wrapper).trigger('focus')
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    row(wrapper, 'Ana').element.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    wrapper.unmount()
  })

  it('quitar desde un avatar pasa el foco al siguiente y, sin avatares, al campo (sin abrir la lista)', async () => {
    const wrapper = await mount(['u1', 'u2', 'u9'])
    expect(avatars(wrapper)).toEqual(['Quitar a Ana', 'Quitar a Luis', 'Quitar a Pastor'])
    await wrapper.get('[aria-label="Quitar a Luis"]').trigger('click')
    await nextTick()
    expect(model(wrapper)).toEqual(['u1', 'u9'])
    expect(status(wrapper)).toBe('Se quitó a Luis. 2 de 30.')
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Quitar a Pastor')
    await wrapper.get('[aria-label="Quitar a Pastor"]').trigger('click')
    await nextTick()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Quitar a Ana')
    await wrapper.get('[aria-label="Quitar a Ana"]').trigger('click')
    await nextTick()
    expect(model(wrapper)).toEqual([])
    expect(document.activeElement).toBe(input(wrapper).element)
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('filtra por nombre sin distinguir mayúsculas y dice cuando nadie coincide', async () => {
    const wrapper = await mount()
    await input(wrapper).setValue('  LU ')
    expect(names(wrapper)).toEqual(['LLuis', 'LLucía'])
    // Queda activa la primera coincidencia.
    expect(activeRow(wrapper)).toBe('LLuis')
    await input(wrapper).setValue('zzz')
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
    expect(input(wrapper).attributes('aria-controls')).toBeUndefined()
    expect(input(wrapper).attributes('aria-activedescendant')).toBeUndefined()
    expect(wrapper.text()).toContain('Nadie coincide con la búsqueda.')
    expect(status(wrapper)).toBe('Nadie coincide con la búsqueda.')
    // Sin filas, las flechas y Enter no hacen nada.
    await key(wrapper, 'ArrowDown')
    await key(wrapper, 'ArrowUp')
    await key(wrapper, 'Enter')
    expect(model(wrapper)).toEqual([])
    await input(wrapper).setValue('')
    expect(names(wrapper)).toHaveLength(4)
    expect(activeRow(wrapper)).toBeNull()
    wrapper.unmount()
  })

  it('con el máximo elegido, el resto no se puede elegir y lo elegido se puede quitar', async () => {
    const wrapper = await mount(['u1'], { max: 2 })
    await input(wrapper).trigger('focus')
    expect(wrapper.text()).not.toContain(copy.full)
    await row(wrapper, 'Luis').trigger('click')
    expect(status(wrapper)).toBe(`Se agregó a Luis. 2 de 30. ${copy.full}`)
    expect(wrapper.text()).toContain(copy.full)
    expect(rows(wrapper).map(item => item.attributes('aria-disabled'))).toEqual([undefined, undefined, 'true', 'true'])
    await row(wrapper, 'Pastor').trigger('click')
    expect(model(wrapper)).toEqual(['u1', 'u2'])
    await row(wrapper, 'Ana').trigger('click')
    expect(model(wrapper)).toEqual(['u2'])
    expect(rows(wrapper).every(item => item.attributes('aria-disabled') === undefined)).toBe(true)
    wrapper.unmount()
  })

  it('solo con el teclado: flechas, Inicio y Fin mueven la fila activa y Enter la elige o la quita', async () => {
    const wrapper = await mount()
    // ↓ abre la lista en la primera fila; ↑ no pasa de ella y ↓ no pasa de la última.
    await key(wrapper, 'ArrowDown')
    expect(input(wrapper).attributes('aria-expanded')).toBe('true')
    expect(activeRow(wrapper)).toBe('AAna')
    await key(wrapper, 'ArrowUp')
    expect(activeRow(wrapper)).toBe('AAna')
    await key(wrapper, 'ArrowDown')
    expect(activeRow(wrapper)).toBe('LLuis')
    await key(wrapper, 'End')
    expect(activeRow(wrapper)).toBe('PPastor')
    await key(wrapper, 'ArrowDown')
    expect(activeRow(wrapper)).toBe('PPastor')
    await key(wrapper, 'Home')
    expect(activeRow(wrapper)).toBe('AAna')

    await key(wrapper, 'Enter')
    expect(model(wrapper)).toEqual(['u1'])
    expect(wrapper.find('[role="listbox"]').exists()).toBe(true)
    await key(wrapper, 'Enter')
    expect(model(wrapper)).toEqual([])
    wrapper.unmount()
  })

  it('escribir y Enter elige la primera coincidencia y limpia el texto, con la misma fila activa', async () => {
    const wrapper = await mount()
    await input(wrapper).setValue('luc')
    await key(wrapper, 'Enter')
    expect(model(wrapper)).toEqual(['u3'])
    expect((input(wrapper).element as HTMLInputElement).value).toBe('')
    expect(names(wrapper)).toHaveLength(4)
    expect(activeRow(wrapper)).toContain('Lucía')
    wrapper.unmount()
  })

  it('↑ con la lista cerrada la abre en la última fila; sin fila activa, Inicio y Fin son del texto', async () => {
    const wrapper = await mount()
    await input(wrapper).trigger('focus')
    const home = new KeyboardEvent('keydown', { key: 'Home', cancelable: true })
    input(wrapper).element.dispatchEvent(home)
    expect(home.defaultPrevented).toBe(false)
    expect(activeRow(wrapper)).toBeNull()
    await key(wrapper, 'Escape')
    await key(wrapper, 'ArrowUp')
    expect(activeRow(wrapper)).toBe('PPastor')
    wrapper.unmount()
  })

  it('Escape cierra la lista y, ya cerrada, limpia el texto; Tab y un clic fuera también la cierran', async () => {
    const wrapper = await mount()
    const escape = () => {
      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      input(wrapper).element.dispatchEvent(event)
      return event.defaultPrevented
    }
    await input(wrapper).setValue('an')
    expect(escape()).toBe(true)
    await nextTick()
    expect(input(wrapper).attributes('aria-expanded')).toBe('false')
    expect((input(wrapper).element as HTMLInputElement).value).toBe('an')
    expect(escape()).toBe(true)
    await nextTick()
    expect((input(wrapper).element as HTMLInputElement).value).toBe('')
    // Sin nada que cerrar ni limpiar, Escape sigue su camino (p. ej. hacia un diálogo).
    expect(escape()).toBe(false)
    // Cerrada, Enter tampoco se intercepta.
    const enter = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true })
    input(wrapper).element.dispatchEvent(enter)
    expect(enter.defaultPrevented).toBe(false)

    await input(wrapper).trigger('focus')
    await key(wrapper, 'Tab')
    expect(input(wrapper).attributes('aria-expanded')).toBe('false')

    await input(wrapper).trigger('click')
    expect(input(wrapper).attributes('aria-expanded')).toBe('true')
    // `onClickOutside` ignora un segundo clic en el mismo tick que el que abrió la lista.
    await new Promise(resolve => setTimeout(resolve, 0))
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    expect(input(wrapper).attributes('aria-expanded')).toBe('false')
    wrapper.unmount()
  })

  it('una persona elegida que no está en las opciones no se dibuja, pero sigue en el valor', async () => {
    const wrapper = await mount(['fantasma', 'u1'])
    expect(avatars(wrapper)).toEqual(['Quitar a Ana'])
    await wrapper.get('[aria-label="Quitar a Ana"]').trigger('click')
    expect(model(wrapper)).toEqual(['fantasma'])
    wrapper.unmount()
  })
})
