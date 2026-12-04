// Controles globales: nombres accesibles, Reproducir deshabilitado (y explicado) sin nada en pausa, Pausa sin nada sonando,
// Detener sin nada activo, y el volumen en porcentaje que escribe el modelo (0–1).
import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import SoundGlobalBar from '~/components/soundboard/SoundGlobalBar.vue'

const mount = (props: Record<string, unknown> = {}) => mountSuspended(SoundGlobalBar, {
  props: { anyPlaying: false, anyActive: false, canResume: false, volume: 0.7, ...props },
})

describe('SoundGlobalBar', () => {
  it('sin nada sonando: los tres botones deshabilitados y la razón de «Reproducir» a la vista', async () => {
    const wrapper = await mount()
    const resume = wrapper.get('button[aria-label="Reanudar los sonidos en pausa"]')
    expect(resume.attributes('disabled')).toBeDefined()
    const hint = wrapper.get(`#${resume.attributes('aria-describedby')}`)
    expect(hint.text()).toBe('No hay sonidos en pausa')
    expect(wrapper.get('button[aria-label="Pausar todos los sonidos"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('button[aria-label="Detener todos los sonidos"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('section').attributes('aria-label')).toBe('Reproducción global')
  })

  it('con sonidos activos y en pausa: cada botón avisa', async () => {
    const wrapper = await mount({ anyPlaying: true, anyActive: true, canResume: true })
    expect(wrapper.text()).toContain('Reproduce, pausa o detén todos los sonidos')
    await wrapper.get('button[aria-label="Reanudar los sonidos en pausa"]').trigger('click')
    await wrapper.get('button[aria-label="Pausar todos los sonidos"]').trigger('click')
    await wrapper.get('button[aria-label="Detener todos los sonidos"]').trigger('click')
    expect(Object.keys(wrapper.emitted())).toEqual(expect.arrayContaining(['resume', 'pause', 'stop']))
  })

  it('el volumen se muestra en porcentaje, tiene etiqueta y escribe 0–1', async () => {
    const wrapper = await mount()
    const range = wrapper.get('input[type="range"]')
    expect(wrapper.get(`label[for="${range.attributes('id')}"]`).text()).toBe('Volumen global')
    expect(range.attributes('aria-valuetext')).toBe('70 %')
    expect(wrapper.text()).toContain('70%')
    await range.setValue('40')
    expect(wrapper.emitted('update:volume')?.at(-1)).toEqual([0.4])
  })
})
