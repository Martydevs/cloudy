// Hoja inferior reutilizable (cambio `mobile-bottom-navigation`, design D6): diálogo nativo que sube al abrirse y baja al
// cerrarse. Se comprueba su ciclo (`closed` → `open` → `closing`), que solo pide cerrarse (nunca se cierra sola), el foco
// y la convivencia con los avisos. happy-dom no anima: `transitionend` se despacha a mano y el plazo va con reloj falso.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import type { VueWrapper } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import AppToast from '~/components/app/AppToast.vue'
import BottomDrawer from '~/components/ui/BottomDrawer.vue'

const { motion } = await vi.hoisted(async () => ({ motion: (await import('vue')).ref<'reduce' | 'no-preference'>('no-preference') }))
mockNuxtImport('usePreferredReducedMotion', () => () => motion)

type Wrapper = VueWrapper
const dialogOf = (wrapper: Wrapper) => wrapper.get('dialog').element as HTMLDialogElement
const phaseOf = (wrapper: Wrapper) => dialogOf(wrapper).dataset.phase

/** La caja terminó de bajar. `TransitionEvent` no existe en happy-dom: basta un evento con `propertyName`. */
function endTransition(wrapper: Wrapper, propertyName = 'translate') {
  const event = new Event('transitionend', { bubbles: true })
  Object.defineProperty(event, 'propertyName', { value: propertyName })
  wrapper.get('.modal-box').element.dispatchEvent(event)
}

const settle = async () => {
  await nextTick()
  await nextTick()
}

function mount(props: Record<string, unknown> = {}, slot: () => unknown = () => h('a', { href: '#uno' }, 'Uno')) {
  return mountSuspended(BottomDrawer, { props: { open: false, title: 'Menú', closeLabel: 'Cerrar menú', ...props }, slots: { default: slot }, attachTo: document.body })
}

beforeEach(() => {
  motion.value = 'no-preference'
  useToast().toasts.value = []
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.querySelectorAll('[data-test-opener]').forEach(el => el.remove())
})

describe('BottomDrawer', () => {
  it('cerrada no abre el diálogo; al abrirse usa showModal y se nombra con su título', async () => {
    const wrapper = await mount()
    const dialog = dialogOf(wrapper)
    const showModal = vi.spyOn(dialog, 'showModal')
    expect(dialog.open).toBe(false)
    expect(phaseOf(wrapper)).toBe('closed')

    await wrapper.setProps({ open: true })
    await settle()
    expect(showModal).toHaveBeenCalledTimes(1)
    expect(dialog.open).toBe(true)
    expect(phaseOf(wrapper)).toBe('open')
    expect([...dialog.classList]).toEqual(expect.arrayContaining(['modal', 'modal-bottom']))
    const title = wrapper.get('h2')
    expect(title.text()).toBe('Menú')
    expect(dialog.getAttribute('aria-labelledby')).toBe(title.attributes('id'))
    wrapper.unmount()
  })

  it('montada ya abierta se muestra', async () => {
    const wrapper = await mount({ open: true })
    await settle()
    expect(dialogOf(wrapper).open).toBe(true)
    expect(phaseOf(wrapper)).toBe('open')
    wrapper.unmount()
  })

  it('el botón de cerrar, el fondo y Esc piden cerrar, pero el diálogo no se cierra por su cuenta', async () => {
    const wrapper = await mount({ open: true })
    await settle()
    await wrapper.get('button[aria-label="Cerrar menú"]').trigger('click')
    await wrapper.get('.modal-backdrop button').trigger('click')
    const cancel = new Event('cancel', { cancelable: true })
    dialogOf(wrapper).dispatchEvent(cancel)
    await wrapper.get('dialog').trigger('keydown', { key: 'Escape' })
    expect(wrapper.emitted('close')).toHaveLength(4)
    // El cierre nativo por Esc queda anulado: la hoja baja con su animación cuando quien la usa cambia `open`.
    expect(cancel.defaultPrevented).toBe(true)
    expect(dialogOf(wrapper).open).toBe(true)
    expect(phaseOf(wrapper)).toBe('open')
    // El fondo no entra en el orden de tabulación ni en el árbol de accesibilidad.
    expect(wrapper.get('.modal-backdrop button').attributes()).toMatchObject({ 'tabindex': '-1', 'aria-hidden': 'true' })
    wrapper.unmount()
  })

  it('al cerrar sigue abierta mientras baja y se cierra cuando termina la transición de la caja', async () => {
    const wrapper = await mount({ open: true })
    await settle()
    const close = vi.spyOn(dialogOf(wrapper), 'close')
    await wrapper.setProps({ open: false })
    await settle()
    expect(phaseOf(wrapper)).toBe('closing')
    expect(dialogOf(wrapper).open).toBe(true)

    // Otras transiciones de la caja (opacidad, sombra) o de su contenido no cuentan.
    endTransition(wrapper, 'opacity')
    wrapper.get('h2').element.dispatchEvent(Object.assign(new Event('transitionend', { bubbles: true }), { propertyName: 'translate' }))
    expect(dialogOf(wrapper).open).toBe(true)

    endTransition(wrapper)
    expect(close).toHaveBeenCalledTimes(1)
    expect(dialogOf(wrapper).open).toBe(false)
    await nextTick()
    expect(phaseOf(wrapper)).toBe('closed')
    // No se emite nada al terminar: quien la usa ya la había cerrado.
    expect(wrapper.emitted('close')).toBeUndefined()
    wrapper.unmount()
  })

  it('si la transición nunca avisa, se cierra al vencer el plazo', async () => {
    const wrapper = await mount({ open: true })
    await settle()
    vi.useFakeTimers()
    await wrapper.setProps({ open: false })
    await nextTick()
    expect(dialogOf(wrapper).open).toBe(true)
    vi.advanceTimersByTime(349)
    expect(dialogOf(wrapper).open).toBe(true)
    vi.advanceTimersByTime(1)
    expect(dialogOf(wrapper).open).toBe(false)
    await nextTick()
    expect(phaseOf(wrapper)).toBe('closed')
    wrapper.unmount()
  })

  it('reabrir mientras baja la deja abierta sin un segundo showModal, y ni el plazo ni un transitionend viejo la cierran', async () => {
    const wrapper = await mount({ open: true })
    await settle()
    const dialog = dialogOf(wrapper)
    const showModal = vi.spyOn(dialog, 'showModal')
    const close = vi.spyOn(dialog, 'close')
    vi.useFakeTimers()

    for (let i = 0; i < 3; i++) {
      await wrapper.setProps({ open: false })
      await nextTick()
      expect(phaseOf(wrapper)).toBe('closing')
      await wrapper.setProps({ open: true })
      await nextTick()
      expect(phaseOf(wrapper)).toBe('open')
    }
    endTransition(wrapper)
    vi.advanceTimersByTime(1000)
    expect(showModal).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
    expect(dialog.open).toBe(true)

    // Y la última orden manda: cerrar y dejar terminar.
    await wrapper.setProps({ open: false })
    await nextTick()
    vi.advanceTimersByTime(350)
    expect(dialog.open).toBe(false)
    expect(close).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('con movimiento reducido se cierra en el acto, sin esperar ninguna transición', async () => {
    motion.value = 'reduce'
    const wrapper = await mount({ open: true })
    await settle()
    expect([...wrapper.get('.modal-box').element.classList]).toContain('motion-reduce:transition-none')
    await wrapper.setProps({ open: false })
    await nextTick()
    expect(dialogOf(wrapper).open).toBe(false)
    expect(phaseOf(wrapper)).toBe('closed')
    wrapper.unmount()
  })

  it('cerrar una hoja que no está abierta no hace nada', async () => {
    const wrapper = await mount({ open: true })
    await settle()
    dialogOf(wrapper).close()
    await settle()
    // El navegador la cerró por su cuenta (p. ej. dos Esc seguidos): avisa para que `open` se ponga al día.
    expect(phaseOf(wrapper)).toBe('closed')
    expect(wrapper.emitted('close')).toHaveLength(1)
    await wrapper.setProps({ open: false })
    await nextTick()
    expect(phaseOf(wrapper)).toBe('closed')
    expect(dialogOf(wrapper).open).toBe(false)
    wrapper.unmount()
  })

  it('foco inicial: lo marcado con data-autofocus; si no, el primer control del contenido; si no hay, el botón de cerrar', async () => {
    const marked = await mount({ open: true }, () => [h('a', { href: '#uno' }, 'Uno'), h('a', { 'href': '#dos', 'data-autofocus': '' }, 'Dos')])
    await settle()
    expect(document.activeElement?.textContent).toBe('Dos')
    marked.unmount()

    const first = await mount({ open: true }, () => [h('p', 'Texto'), h('button', { type: 'button' }, 'Primero'), h('a', { href: '#dos' }, 'Dos')])
    await settle()
    expect(document.activeElement?.textContent).toBe('Primero')
    first.unmount()

    const empty = await mount({ open: true }, () => h('p', 'Solo texto'))
    await settle()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Cerrar menú')
    empty.unmount()
  })

  it('focusContent() vuelve a enfocar el contenido cuando llega después de abrir, y no roba el foco con la hoja cerrada', async () => {
    const loaded = ref(false)
    const wrapper = await mount({ open: true }, () => (loaded.value ? h('a', { 'href': '#uno', 'data-autofocus': '' }, 'Inicio') : null))
    await settle()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Cerrar menú')
    loaded.value = true
    await nextTick()
    ;(wrapper.vm as unknown as { focusContent: () => void }).focusContent()
    expect(document.activeElement?.textContent).toBe('Inicio')

    motion.value = 'reduce'
    await wrapper.setProps({ open: false })
    await nextTick()
    ;(document.activeElement as HTMLElement | null)?.blur()
    ;(wrapper.vm as unknown as { focusContent: () => void }).focusContent()
    expect(document.activeElement?.textContent).not.toBe('Inicio')
    wrapper.unmount()
  })

  it('si el contenido aún no acepta el foco (la hoja sigue oculta unos cuadros), reintenta hasta que queda puesto', async () => {
    const wrapper = await mount({ open: false })
    const link = wrapper.get('a').element as HTMLAnchorElement
    const real = link.focus.bind(link)
    // Los dos primeros intentos no hacen nada, como con un elemento `visibility: hidden`.
    const focus = vi.spyOn(link, 'focus').mockImplementationOnce(() => {}).mockImplementationOnce(() => {}).mockImplementation(() => real())
    await wrapper.setProps({ open: true })
    await vi.waitFor(() => expect(document.activeElement).toBe(link))
    expect(focus).toHaveBeenCalledTimes(3)
    wrapper.unmount()
  })

  it('no le quita el foco a otro control del contenido que la persona ya alcanzó, y deja de insistir al vencer el plazo', async () => {
    const wrapper = await mount({ open: false }, () => [h('a', { 'href': '#uno', 'data-autofocus': '' }, 'Uno'), h('a', { href: '#dos' }, 'Dos')])
    const [first, second] = wrapper.findAll('a').map(a => a.element as HTMLAnchorElement)
    const focus = vi.spyOn(first!, 'focus').mockImplementation(() => second!.focus())
    await wrapper.setProps({ open: true })
    await settle()
    await new Promise(resolve => requestAnimationFrame(resolve))
    expect(document.activeElement).toBe(second)
    expect(focus).toHaveBeenCalledTimes(1)

    // Un elemento que nunca acepta el foco: se abandona al pasar el plazo.
    focus.mockImplementation(() => {})
    second!.blur()
    const now = vi.spyOn(performance, 'now').mockReturnValue(1_000_000)
    ;(wrapper.vm as unknown as { focusContent: () => void }).focusContent()
    const calls = focus.mock.calls.length
    now.mockReturnValue(1_000_601)
    await new Promise(resolve => requestAnimationFrame(resolve))
    await new Promise(resolve => requestAnimationFrame(resolve))
    await new Promise(resolve => requestAnimationFrame(resolve))
    expect(focus.mock.calls.length).toBeLessThanOrEqual(calls + 1)
    wrapper.unmount()
  })

  describe('foco al cerrar', () => {
    function opener() {
      const button = document.createElement('button')
      button.dataset.testOpener = ''
      button.textContent = 'Abrir menú'
      document.body.append(button)
      button.focus()
      return button
    }

    it('vuelve a quien la abrió', async () => {
      motion.value = 'reduce'
      const button = opener()
      const wrapper = await mount()
      await wrapper.setProps({ open: true })
      await settle()
      expect(document.activeElement?.textContent).toBe('Uno')
      await wrapper.setProps({ open: false })
      await nextTick()
      expect(document.activeElement).toBe(button)
      wrapper.unmount()
    })

    it('si quien la abrió ya no se ve, pasa a fallbackFocus', async () => {
      motion.value = 'reduce'
      const button = opener()
      button.checkVisibility = () => false
      const main = document.createElement('main')
      main.id = 'contenido-prueba'
      main.tabIndex = -1
      main.dataset.testOpener = ''
      document.body.append(main)
      const wrapper = await mount({ fallbackFocus: '#contenido-prueba' })
      await wrapper.setProps({ open: true })
      await settle()
      await wrapper.setProps({ open: false })
      await nextTick()
      expect(document.activeElement).toBe(main)
      wrapper.unmount()
    })

    it('sin fallbackFocus y sin quien la abrió a la vista, no enfoca nada oculto', async () => {
      motion.value = 'reduce'
      const button = opener()
      button.checkVisibility = () => false
      const focus = vi.spyOn(button, 'focus')
      const wrapper = await mount()
      await wrapper.setProps({ open: true })
      await settle()
      focus.mockClear()
      await wrapper.setProps({ open: false })
      await nextTick()
      expect(focus).not.toHaveBeenCalled()
      wrapper.unmount()
    })
  })

  it('desmontarla abierta o a media bajada cierra el diálogo: la página no queda bloqueada', async () => {
    const open = await mount({ open: true })
    await settle()
    const first = dialogOf(open)
    const closeOpen = vi.spyOn(first, 'close')
    open.unmount()
    expect(closeOpen).toHaveBeenCalledTimes(1)

    const closing = await mount({ open: true })
    await settle()
    const second = dialogOf(closing)
    const closeClosing = vi.spyOn(second, 'close')
    await closing.setProps({ open: false })
    await nextTick()
    expect(second.open).toBe(true)
    closing.unmount()
    expect(closeClosing).toHaveBeenCalledTimes(1)
  })

  it('un aviso con la hoja abierta se pinta dentro del diálogo (también mientras baja) y vuelve al layout al cerrarse', async () => {
    const open = ref(true)
    const Host = defineComponent({
      setup: () => () => [h(AppToast), h(BottomDrawer, { open: open.value, title: 'Menú' }, { default: () => h('a', { href: '#uno' }, 'Uno') })],
    })
    const wrapper = await mountSuspended(Host, { attachTo: document.body })
    await settle()
    useToast().success('Guardado')
    const dialog = wrapper.get('dialog').element as HTMLDialogElement
    const region = () => document.querySelector('[data-toast-region]')
    await vi.waitFor(() => expect(dialog.contains(region())).toBe(true))
    expect(region()?.textContent).toContain('Guardado')

    open.value = false
    await settle()
    expect(dialog.dataset.phase).toBe('closing')
    expect(dialog.contains(region())).toBe(true)

    endTransition(wrapper)
    await vi.waitFor(() => expect(dialog.contains(region())).toBe(false))
    expect(region()?.textContent).toContain('Guardado')
    expect(document.querySelectorAll('[data-toast-region]')).toHaveLength(1)
    wrapper.unmount()
  })
})
