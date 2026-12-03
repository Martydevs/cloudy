// Cambio rediseno-pantallas-acceso — marco de las páginas de acceso: paisaje + formulario en escritorio (70/30 desde
// 1280 px, formulario ≥ 24 rem desde 1024 px) y solo formulario por debajo de `lg`, sin descargar el paisaje.
// Sin inicios de sesión: todo se comprueba en páginas públicas.
import { createPage, setup } from '@nuxt/test-utils/e2e'
import type { Page } from 'playwright-core'
import { describe, expect, it } from 'vitest'
import { E2E_URL, waitForHydration } from './setup/fixtures'

await setup({ host: E2E_URL, browser: true })

// Vite les añade una huella al nombre (`sunset-1440.<hash>.avif` o similar).
const HERO_FILE = /\/sunset-\d+[^/]*\.(?:avif|webp)$/

/** Abre la página registrando cada petición del paisaje. */
async function open(path: string, viewport: { width: number, height: number }) {
  const page = await createPage(undefined, { viewport })
  const heroRequests: string[] = []
  page.on('request', (request) => {
    if (HERO_FILE.test(new URL(request.url()).pathname)) heroRequests.push(request.url())
  })
  await page.goto(`${E2E_URL}${path}`)
  await waitForHydration(page)
  return { page, heroRequests }
}

const widths = (page: Page) => page.evaluate(() => ({
  hero: document.querySelector('[data-auth-hero]')!.getBoundingClientRect().width,
  form: document.querySelector('main')!.getBoundingClientRect().width,
  viewport: document.documentElement.clientWidth,
}))

const overflowX = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

describe('marco de acceso en escritorio', () => {
  it.each([
    { width: 1440, height: 900 },
    { width: 1280, height: 800 },
  ])('a $width × $height el paisaje ocupa el 70 % y el formulario el 30 %', async (viewport) => {
    const { page } = await open('/login', viewport)
    const { hero, form, viewport: total } = await widths(page)
    expect(Math.abs(hero / total - 0.7)).toBeLessThanOrEqual(0.01)
    expect(Math.abs(form / total - 0.3)).toBeLessThanOrEqual(0.01)
    expect(await overflowX(page)).toBeLessThanOrEqual(0)
    await page.close()
  })

  it('a 1024 px el formulario conserva al menos 24 rem y el paisaje sigue visible', async () => {
    const { page } = await open('/login', { width: 1024, height: 768 })
    const { hero, form } = await widths(page)
    expect(form).toBeGreaterThanOrEqual(384)
    expect(hero).toBeGreaterThan(0)
    expect(await page.locator('[data-auth-hero]').isVisible()).toBe(true)
    await page.close()
  })

  it('a 1440 px descarga un solo AVIF del paisaje, dentro del presupuesto, y no lo anuncia', async () => {
    const page = await createPage(undefined, { viewport: { width: 1440, height: 900 } })
    const responses: { url: string, type: string, bytes: number }[] = []
    page.on('response', async (response) => {
      if (!HERO_FILE.test(new URL(response.url()).pathname)) return
      const body = await response.body().catch(() => Buffer.alloc(0))
      responses.push({ url: response.url(), type: response.headers()['content-type'] ?? '', bytes: body.length })
    })
    await page.goto(`${E2E_URL}/login`)
    await waitForHydration(page)
    await expect.poll(() => page.evaluate(() => {
      const img = document.querySelector<HTMLImageElement>('[data-auth-hero] img')
      return !!img && img.complete && img.naturalWidth > 1
    })).toBe(true)
    await expect.poll(() => responses.length).toBeGreaterThan(0)

    expect(new Set(responses.map(r => r.url)).size).toBe(1)
    expect(responses[0]!.type).toContain('image/avif')
    expect(responses[0]!.bytes).toBeGreaterThan(0)
    expect(responses[0]!.bytes).toBeLessThanOrEqual(180 * 1024)
    // Decorativo: fuera del árbol de accesibilidad.
    expect(await page.locator('[data-auth-hero]').getAttribute('aria-hidden')).toBe('true')
    expect(await page.getByRole('img').count()).toBe(0)
    await page.close()
  })

  it('con una ventana baja la página se desplaza en vertical y el paisaje sigue cubriendo el alto', async () => {
    const { page } = await open('/registro', { width: 1280, height: 600 })
    const scroll = await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight)
    expect(scroll).toBeGreaterThan(0)
    expect(await overflowX(page)).toBeLessThanOrEqual(0)
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const box = await page.evaluate(() => {
      const rect = document.querySelector('[data-auth-hero]')!.getBoundingClientRect()
      return { top: rect.top, height: rect.height }
    })
    expect(box.top).toBe(0)
    expect(box.height).toBe(600)
    await page.close()
  })
})

describe('marco de acceso en teléfono y tableta', () => {
  it.each(['/login', '/registro', '/recuperar', '/restablecer'])('%s a 360 px: solo el formulario, sin pedir el paisaje', async (path) => {
    const { page, heroRequests } = await open(path, { width: 360, height: 800 })
    await page.waitForLoadState('networkidle')
    expect(await page.locator('[data-auth-hero]').isVisible()).toBe(false)
    expect(heroRequests).toEqual([])
    expect(await overflowX(page)).toBeLessThanOrEqual(0)
    expect(await page.locator('main').count()).toBe(1)
    expect(await page.locator('h1').count()).toBe(1)
    await page.close()
  })

  it('a 768 px el registro es solo formulario y queda centrado', async () => {
    const { page, heroRequests } = await open('/registro', { width: 768, height: 1024 })
    await page.waitForLoadState('networkidle')
    expect(await page.locator('[data-auth-hero]').isVisible()).toBe(false)
    expect(heroRequests).toEqual([])
    const form = await page.locator('form').boundingBox()
    expect(form).not.toBeNull()
    expect(Math.abs((form!.x + form!.width / 2) - 384)).toBeLessThanOrEqual(2)
    await page.close()
  })
})

describe('orden del teclado', () => {
  it('desde arriba, Tab recorre logo, tema y formulario, nunca el paisaje', async () => {
    const { page } = await open('/login', { width: 1440, height: 900 })
    const focused = () => page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null
      if (!el || el === document.body) return null
      return {
        name: el.getAttribute('aria-label') ?? el.getAttribute('name') ?? el.textContent?.trim() ?? '',
        inHero: !!el.closest('[data-auth-hero]'),
        inMain: !!el.closest('main'),
      }
    })
    // Se recorre cada parada hasta que el foco sale de la página.
    const stops: NonNullable<Awaited<ReturnType<typeof focused>>>[] = []
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press('Tab')
      const state = await focused()
      if (!state || stops.some(s => s.name === state.name)) break
      stops.push(state)
    }
    expect(stops[0]?.name).toBe('Cloudy, ir al inicio')
    expect(stops[1]?.name).toMatch(/^Cambiar a tema/)
    expect(stops[2]?.name).toBe('email')
    expect(stops.length).toBeGreaterThan(5)
    expect(stops.every(s => s.inMain && !s.inHero)).toBe(true)
    await page.close()
  })
})

describe('mostrar u ocultar la contraseña', () => {
  it('en el registro cada campo tiene su botón, funciona con teclado y no envía ni pierde el valor', async () => {
    const { page } = await open('/registro', { width: 360, height: 800 })
    const password = page.getByLabel('Contraseña', { exact: true })
    const confirm = page.getByLabel('Confirmar contraseña', { exact: true })
    await password.fill('secreta-123')
    await confirm.fill('secreta-123')

    // Teclado: desde el campo, Tab llega a su botón y Enter lo activa.
    await password.focus()
    await page.keyboard.press('Tab')
    const show = page.getByRole('button', { name: 'Mostrar contraseña', exact: true })
    expect(await show.evaluate(el => el === document.activeElement)).toBe(true)
    const box = await show.boundingBox()
    expect(box!.width).toBeGreaterThanOrEqual(44)
    expect(box!.height).toBeGreaterThanOrEqual(44)
    await page.keyboard.press('Enter')

    const hide = page.getByRole('button', { name: 'Ocultar contraseña', exact: true })
    await expect.poll(() => password.getAttribute('type')).toBe('text')
    expect(await hide.getAttribute('aria-pressed')).toBe('true')
    expect(await password.inputValue()).toBe('secreta-123')
    expect(await confirm.getAttribute('type')).toBe('password')
    expect(new URL(page.url()).pathname).toBe('/registro')
    expect(await page.getByRole('alert').count()).toBe(0)

    // Con el puntero el foco se queda en el campo (no hay validación por blur ni se pierde el cursor).
    await confirm.focus()
    await page.getByRole('button', { name: 'Mostrar confirmar contraseña', exact: true }).click()
    await expect.poll(() => confirm.getAttribute('type')).toBe('text')
    expect(await confirm.evaluate(el => el === document.activeElement)).toBe(true)

    await hide.click()
    await expect.poll(() => password.getAttribute('type')).toBe('password')
    await page.close()
  })
})

describe('contenido del inicio de sesión', () => {
  it('«Enviar archivos» lleva a los invitados a /upload', async () => {
    const { page } = await open('/login', { width: 1440, height: 900 })
    await page.getByRole('link', { name: 'Enviar archivos' }).click()
    await page.waitForURL(url => url.pathname === '/upload')
    await page.close()
  })

  it('enviar vacío no llama al servidor, marca los campos y enfoca el correo', async () => {
    const { page } = await open('/login', { width: 360, height: 800 })
    const authCalls: string[] = []
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api/auth/')) authCalls.push(request.url())
    })
    await page.getByRole('button', { name: 'Iniciar sesión' }).click()
    await expect.poll(() => page.getByLabel('Correo electrónico').evaluate(el => el === document.activeElement)).toBe(true)
    expect(await page.getByLabel('Correo electrónico').getAttribute('aria-invalid')).toBe('true')
    expect(await page.getByLabel('Contraseña', { exact: true }).getAttribute('aria-invalid')).toBe('true')
    expect(authCalls).toEqual([])
    expect(new URL(page.url()).pathname).toBe('/login')
    await page.close()
  })
})
