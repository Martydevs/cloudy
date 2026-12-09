// T043 — Acciones de la ficha (feature 006): Generar presentación (primario, con la nota de la letra en blanco), deshabilitado
// mientras se genera o con letra de más de 300 líneas mostrando el motivo; sin selector de color; Volver a obtener la letra.
// Copiar letra (change `canciones-copiar-letra`): texto exacto, prop actual, éxito solo tras escribir y error sin portapapeles.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import type { SongDetail } from '#shared/types/api'
import SongActions from '~/components/songs/SongActions.vue'
import { buttonsWithText } from './helpers/api'

const song = (changes: Partial<SongDetail> = {}): SongDetail => ({
  id: 's1', title: 'Canción', artist: null, sourceUrl: 'https://letras.com/a/b', lyrics: [['a']], lineCount: 1,
  createdAt: '2026-11-05T10:00:00.000Z', updatedAt: '2026-11-05T10:00:00.000Z', ...changes,
})

describe('SongActions', () => {
  it('Generar presentación emite generate y muestra la nota de la letra en blanco', async () => {
    const wrapper = await mountSuspended(SongActions, { props: { song: song() } })
    const generate = buttonsWithText(wrapper, 'Generar presentación')[0]!
    expect(generate.classes()).toContain('btn-primary')
    expect(generate.attributes('disabled')).toBeUndefined()
    await generate.trigger('click')
    expect(wrapper.emitted('generate')).toHaveLength(1)
    const hint = wrapper.get(`#${generate.attributes('aria-describedby')}`)
    expect(hint.text()).toBe('La letra va en blanco: proyecta la presentación sobre un fondo oscuro.')
  })

  it('no hay ningún selector de color', async () => {
    const wrapper = await mountSuspended(SongActions, { props: { song: song() } })
    expect(wrapper.find('input[type="color"]').exists()).toBe(false)
    expect(wrapper.find('select').exists()).toBe(false)
    expect(wrapper.text()).not.toMatch(/color/i)
  })

  it('mientras se genera queda deshabilitado', async () => {
    const wrapper = await mountSuspended(SongActions, { props: { song: song(), generating: true } })
    expect(buttonsWithText(wrapper, 'Generar presentación')[0]!.attributes('disabled')).toBeDefined()
  })

  it('con más de 300 líneas queda deshabilitado y dice por qué', async () => {
    const wrapper = await mountSuspended(SongActions, { props: { song: song({ lineCount: 301 }) } })
    const generate = buttonsWithText(wrapper, 'Generar presentación')[0]!
    expect(generate.attributes('disabled')).toBeDefined()
    const [reasonId] = generate.attributes('aria-describedby')!.split(' ')
    expect(wrapper.get(`#${reasonId}`).text()).toBe('No se puede generar: la letra pasa de 300 líneas.')
  })

  it('Volver a obtener la letra emite refresh y se deshabilita mientras corre', async () => {
    const wrapper = await mountSuspended(SongActions, { props: { song: song() } })
    await buttonsWithText(wrapper, 'Volver a obtener la letra')[0]!.trigger('click')
    expect(wrapper.emitted('refresh')).toHaveLength(1)
    await wrapper.setProps({ refreshing: true })
    expect(buttonsWithText(wrapper, 'Volver a obtener la letra')[0]!.attributes('disabled')).toBeDefined()
  })

  describe('Copiar letra', () => {
    const manualCopy = 'No pudimos copiar la letra. Selecciona la letra en la página y cópiala manualmente.'

    beforeEach(() => { useToast().toasts.value = [] })
    afterEach(() => { vi.restoreAllMocks() })

    it('copia solo la letra exacta y confirma después de que se escribe', async () => {
      const { promise, resolve } = Promise.withResolvers<void>()
      const write = vi.spyOn(navigator.clipboard, 'writeText').mockReturnValueOnce(promise)
      const wrapper = await mountSuspended(SongActions, {
        props: { song: song({ artist: 'Un artista', lyrics: [['Verso uno', 'Verso dos'], ['Coro']], lineCount: 3 }) },
      })
      await buttonsWithText(wrapper, 'Copiar letra')[0]!.trigger('click')
      expect(write).toHaveBeenCalledExactlyOnceWith('Verso uno\nVerso dos\n\nCoro')
      expect(useToast().toasts.value).toEqual([])

      resolve()
      await flushPromises()
      expect(useToast().toasts.value).toEqual([expect.objectContaining({ type: 'success', message: 'Letra copiada' })])
      wrapper.unmount()
    })

    it('lee la letra del prop actualizado', async () => {
      const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
      const wrapper = await mountSuspended(SongActions, { props: { song: song() } })
      await wrapper.setProps({ song: song({ lyrics: [['Primera línea'], ['Coro nuevo']], lineCount: 2 }) })
      await buttonsWithText(wrapper, 'Copiar letra')[0]!.trigger('click')
      expect(write).toHaveBeenCalledExactlyOnceWith('Primera línea\n\nCoro nuevo')
      wrapper.unmount()
    })

    it.each(['sin acceso', 'con permiso denegado'] as const)('%s indica cómo copiar a mano sin confirmar', async (scenario) => {
      if (scenario === 'sin acceso')
        vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue(undefined!)
      else
        vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new DOMException('Permiso denegado', 'NotAllowedError'))

      const wrapper = await mountSuspended(SongActions, { props: { song: song() } })
      await buttonsWithText(wrapper, 'Copiar letra')[0]!.trigger('click')
      await flushPromises()
      expect(useToast().toasts.value).toEqual([expect.objectContaining({ type: 'error', message: manualCopy })])
      wrapper.unmount()
    })

    it.each([
      { lineCount: 301, generating: false },
      { lineCount: 2, generating: true },
    ])('copia todas las líneas con $lineCount líneas y generando=$generating', async ({ lineCount, generating }) => {
      const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
      const lines = Array.from({ length: lineCount - 1 }, (_, i) => `Verso ${i + 1}`)
      const wrapper = await mountSuspended(SongActions, {
        props: { song: song({ lyrics: [lines, ['Coro']], lineCount }), generating },
      })
      expect(buttonsWithText(wrapper, 'Generar presentación')[0]!.attributes('disabled')).toBeDefined()
      await buttonsWithText(wrapper, 'Copiar letra')[0]!.trigger('click')
      expect(write).toHaveBeenCalledExactlyOnceWith(`${lines.join('\n')}\n\nCoro`)
      wrapper.unmount()
    })
  })
})
