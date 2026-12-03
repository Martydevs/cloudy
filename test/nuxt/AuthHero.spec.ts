// Paisaje de las páginas de acceso: decorativo, solo desde `lg` (por debajo no se descarga nada) y precargado como LCP.
import { describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import AuthHero from '~/components/auth/AuthHero.vue'

const MEDIA = '(min-width: 64rem)'
const preload = () => document.head.querySelector<HTMLLinkElement>('link[rel="preload"][as="image"]')

describe('AuthHero', () => {
  it('es decorativo y solo ofrece fuentes desde lg; el respaldo no descarga nada', async () => {
    const wrapper = await mountSuspended(AuthHero)
    expect(wrapper.get('[data-auth-hero]').attributes('aria-hidden')).toBe('true')

    const sources = wrapper.findAll('picture source')
    expect(sources.map(s => s.attributes('type'))).toEqual(['image/avif', 'image/webp'])
    for (const source of sources) {
      expect(source.attributes('media')).toBe(MEDIA)
      expect(source.attributes('srcset')).toMatch(/960w, .+ 1440w$/)
    }

    const img = wrapper.get('img')
    expect(img.attributes('alt')).toBe('')
    expect(img.attributes('src')).toMatch(/^data:image\/gif;base64,/)
    wrapper.unmount()
  })

  it('precarga el AVIF solo con el mismo media que el <picture>', async () => {
    const wrapper = await mountSuspended(AuthHero)
    await vi.waitFor(() => expect(preload()).not.toBeNull())
    const link = preload()!
    expect(link.getAttribute('media')).toBe(MEDIA)
    expect(link.getAttribute('type')).toBe('image/avif')
    expect(link.getAttribute('imagesrcset')).toBe(wrapper.findAll('picture source')[0]!.attributes('srcset'))
    expect(link.getAttribute('imagesizes')).toBe(wrapper.findAll('picture source')[0]!.attributes('sizes'))
    wrapper.unmount()
    await vi.waitFor(() => expect(preload()).toBeNull())
  })
})
