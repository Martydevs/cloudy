// Barra global compacta: sin rótulos visibles, un solo botón Pausa / Reanudar (deshabilitado sin nada sonando ni en pausa,
// con la razón solo para lectores de pantalla), Detener sin nada activo, el volumen (nombre accesible «Volumen global») con
// el porcentaje en una burbuja que solo se ve al arrastrar o con el foco del teclado, y «Subir sonido» tras un separador.
// Colocación: anclada abajo sobre la barra flotante bajo `lg` (publica `--mobile-dock-h`), en el encabezado desde `lg` y
// fija arriba al centro cuando su hueco pasa bajo la barra superior.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import SoundGlobalBar from '~/components/soundboard/SoundGlobalBar.vue'
import { flush } from './helpers/api'

const mount = (props: Record<string, unknown> = {}) => mountSuspended(SoundGlobalBar, {
  props: { anyPlaying: false, anyActive: false, canResume: false, volume: 0.7, ...props },
})

describe('SoundGlobalBar', () => {
  it('es compacta: sin título ni subtítulo visibles, solo controles y «Subir sonido»', async () => {
    const wrapper = await mount()
    expect(wrapper.get('section').attributes('aria-label')).toBe('Reproducción global')
    const visibleText = wrapper.findAll('section > :not(.sr-only)').map(el => el.text()).join(' ')
    expect(visibleText).not.toContain('Reproducción global')
    expect(wrapper.findAll('button').map(b => b.attributes('aria-label') ?? b.text().trim()))
      .toEqual(['Reanudar los sonidos en pausa', 'Detener todos los sonidos', 'Subir sonido'])
  })

  it('sin nada sonando ni en pausa: el botón único y Detener deshabilitados, con la razón para lectores de pantalla', async () => {
    const wrapper = await mount()
    const toggle = wrapper.get('button[aria-label="Reanudar los sonidos en pausa"]')
    expect(toggle.attributes('disabled')).toBeDefined()
    const hint = wrapper.get(`#${toggle.attributes('aria-describedby')}`)
    expect(hint.text()).toBe('No hay sonidos sonando ni en pausa')
    expect(hint.classes()).toContain('sr-only')
    expect(wrapper.find('button[aria-label="Pausar todos los sonidos"]').exists()).toBe(false)
    expect(wrapper.get('button[aria-label="Detener todos los sonidos"]').attributes('disabled')).toBeDefined()
  })

  it('con algo sonando, el botón único pausa', async () => {
    const wrapper = await mount({ anyPlaying: true, anyActive: true })
    const toggle = wrapper.get('button[aria-label="Pausar todos los sonidos"]')
    expect(toggle.attributes('disabled')).toBeUndefined()
    expect(toggle.attributes('aria-describedby')).toBeUndefined()
    await toggle.trigger('click')
    await wrapper.get('button[aria-label="Detener todos los sonidos"]').trigger('click')
    expect(wrapper.emitted('pause')).toHaveLength(1)
    expect(wrapper.emitted('resume')).toBeUndefined()
    expect(wrapper.emitted('stop')).toHaveLength(1)
  })

  it('con todo en pausa (y nada sonando), el mismo botón reanuda', async () => {
    const wrapper = await mount({ anyActive: true, canResume: true })
    await wrapper.get('button[aria-label="Reanudar los sonidos en pausa"]').trigger('click')
    expect(wrapper.emitted('resume')).toHaveLength(1)
    expect(wrapper.emitted('pause')).toBeUndefined()
  })

  it('«Subir sonido» avisa a la página', async () => {
    const wrapper = await mount()
    const upload = wrapper.findAll('button').find(b => b.text().trim() === 'Subir sonido')!
    await upload.trigger('click')
    expect(wrapper.emitted('upload')).toHaveLength(1)
  })

  it('el volumen no tiene rótulo visible, se nombra «Volumen global» y escribe 0–1', async () => {
    const wrapper = await mount()
    const range = wrapper.get('input[type="range"]')
    expect(range.attributes('aria-label')).toBe('Volumen global')
    expect(range.attributes('aria-valuetext')).toBe('70 %')
    expect(wrapper.find('label').exists()).toBe(false)
    // Regresión: el alto de 44 px va en el propio control; heredado del contenedor lo tapa el valor por defecto de `.range`.
    expect(range.classes()).toContain('[--range-thumb-size:2.75rem]')
    await range.setValue('40')
    expect(wrapper.emitted('update:volume')?.at(-1)).toEqual([0.4])
  })

  it('la burbuja del porcentaje solo se ve al arrastrar o con el teclado', async () => {
    const wrapper = await mount()
    const range = wrapper.get('input[type="range"]')
    const bubble = () => wrapper.get('[data-volume-bubble]')
    expect(bubble().text()).toBe('70%')
    expect(bubble().attributes('aria-hidden')).toBe('true')
    expect(bubble().classes()).toContain('opacity-0')

    await range.trigger('pointerdown')
    expect(bubble().classes()).toContain('opacity-100')
    window.dispatchEvent(new Event('pointerup'))
    await nextTick()
    expect(bubble().classes()).toContain('opacity-0')

    await range.trigger('keydown', { key: 'ArrowRight' })
    expect(bubble().classes()).toContain('opacity-100')
    await range.trigger('blur')
    expect(bubble().classes()).toContain('opacity-0')
  })

  it('la burbuja sigue a la perilla', async () => {
    const wrapper = await mount({ volume: 0 })
    expect(wrapper.get('[data-volume-bubble]').attributes('style')).toContain('calc(0% + (0.5) * var(--range-thumb-size))')
    await wrapper.setProps({ volume: 1 })
    expect(wrapper.get('[data-volume-bubble]').attributes('style')).toContain('calc(100% + (-0.5) * var(--range-thumb-size))')
  })

  describe('colocación', () => {
    const { happyDOM } = window as unknown as { happyDOM: { setViewport: (viewport: { width: number, height: number }) => void } }
    const dock = () => document.documentElement.style.getPropertyValue('--mobile-dock-h')
    let observe: (entry: Partial<IntersectionObserverEntry>) => void = () => {}

    function stubObserver() {
      vi.stubGlobal('IntersectionObserver', class {
        constructor(callback: (entries: Partial<IntersectionObserverEntry>[]) => void) {
          observe = entry => callback([entry])
        }

        observe() {}
        unobserve() {}
        disconnect() {}
      })
    }

    afterEach(() => {
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
      happyDOM.setViewport({ width: 1024, height: 768 })
    })

    it('bajo lg va anclada abajo sobre la barra flotante, publica su alto en --mobile-dock-h y lo retira al desmontarse', async () => {
      happyDOM.setViewport({ width: 360, height: 800 })
      // happy-dom no hace layout: la barra mide 63 px (botón de 45 + relleno + borde).
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(63)
      const wrapper = await mountSuspended(SoundGlobalBar, {
        attachTo: document.body,
        props: { anyPlaying: false, anyActive: false, canResume: false, volume: 0.7 },
      })
      await flush()
      const classes = wrapper.get('section').classes()
      expect(classes).toEqual(expect.arrayContaining(['fixed', 'inset-x-3', 'bottom-[calc(var(--mobile-bar-h,0px)+0.5rem)]', 'z-30']))
      expect(dock()).toBe('71px')
      wrapper.unmount()
      expect(dock()).toBe('')
    })

    it('desde lg va en el encabezado y, al pasar su hueco bajo la barra superior, se fija arriba al centro', async () => {
      happyDOM.setViewport({ width: 1280, height: 800 })
      stubObserver()
      const wrapper = await mountSuspended(SoundGlobalBar, {
        attachTo: document.body,
        props: { anyPlaying: false, anyActive: false, canResume: false, volume: 0.7 },
      })
      await flush()
      const section = () => wrapper.get('section')
      expect(dock()).toBe('')
      expect(section().attributes('data-stuck')).toBeUndefined()
      expect(section().classes()).toContain('lg:static')

      observe({ isIntersecting: false, boundingClientRect: { top: -20 } as DOMRectReadOnly })
      await nextTick()
      expect(section().attributes('data-stuck')).toBe('')
      expect(section().classes()).toEqual(expect.arrayContaining([
        'lg:top-[calc(var(--app-header-h,4rem)_+_0.5rem)]',
        'lg:left-[calc(50vw_+_var(--app-sidebar-w,16rem)_/_2)]',
        'lg:-translate-x-1/2',
      ]))
      // El hueco conserva el sitio en el encabezado: la página no salta.
      expect(wrapper.get('div').classes()).toEqual(expect.arrayContaining(['lg:block', 'lg:min-h-16']))

      observe({ isIntersecting: true, boundingClientRect: { top: 100 } as DOMRectReadOnly })
      await nextTick()
      expect(section().attributes('data-stuck')).toBeUndefined()
      wrapper.unmount()
    })
  })
})
