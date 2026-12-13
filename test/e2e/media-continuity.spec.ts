// Reproducción continua y bandeja (`MediaTray`): un video de YouTube, el video y el audio de una vista previa del drive y
// varios efectos del panel siguen sonando al navegar del lado del cliente (también al cambiar al layout del calendario), y la
// bandeja aparece sola fuera de sus controles completos, con pausa, reanudar, detener o cerrar y «Abrir» de vuelta. Volver a
// la página no recarga ni reinicia nada (el embed falso cuenta sus cargas). Una navegación cancelada, un cambio solo de la
// consulta o mover el foco no muestran la bandeja. Cerrar sesión lo detiene todo. A 360 px la bandeja convive con la de
// descargas de YouTube sin scroll horizontal ni tapar la barra flotante. YouTube va contra el embed falso que habla su
// protocolo de mensajes (`routeYoutubeEmbed`); el drive y el panel, contra archivos reales en la rama de pruebas.
import { createPage, setup } from '@nuxt/test-utils/e2e'
import type { Page } from 'playwright-core'
import { describe, expect, it } from 'vitest'
import {
  E2E_URL,
  profileUserId,
  resetCloudyStub,
  routeYoutubeEmbed,
  routeYoutubeThumbnails,
  runId,
  seedImage,
  signedInAs,
  testSql,
  viewports,
  waitForHydration,
} from './setup/fixtures'

await setup({ host: E2E_URL, browser: true })

const sql = testSql()
const EDITOR = 'media-editor'

async function pageAs(viewport: { width: number, height: number } = viewports.desktop) {
  const page = await createPage(undefined, { viewport })
  const account = await signedInAs(page, 'editor', EDITOR)
  await routeYoutubeThumbnails(page)
  const embed = await routeYoutubeEmbed(page)
  return { page, embed, userId: await profileUserId(account.email) }
}

async function open(page: Page, path: string) {
  await page.goto(`${E2E_URL}${path}`)
  await waitForHydration(page)
}

/** Navegación del lado del cliente (un `goto` recargaría la página y cortaría todo). Resuelve `false` si se canceló. */
function go(page: Page, to: string | { query: Record<string, string> }) {
  return page.evaluate((target) => {
    const app = (document.querySelector('#__nuxt') as unknown as { __vue_app__: { config: { globalProperties: { $router: { push: (to: unknown) => Promise<unknown>, replace: (to: unknown) => Promise<unknown> } } } } }).__vue_app__
    const router = app.config.globalProperties.$router
    return (typeof target === 'string' ? router.push(target) : router.replace(target)).then(failure => !failure)
  }, to)
}

/** Una guarda que cancela toda navegación (como un formulario con cambios sin guardar), hasta llamar a lo que devuelve. */
async function blockNavigation(page: Page) {
  await page.evaluate(() => {
    const app = (document.querySelector('#__nuxt') as unknown as { __vue_app__: { config: { globalProperties: { $router: { beforeEach: (guard: () => boolean) => () => void } } } } }).__vue_app__
    ;(window as unknown as { __unblock: () => void }).__unblock = app.config.globalProperties.$router.beforeEach(() => false)
  })
  return () => page.evaluate(() => (window as unknown as { __unblock: () => void }).__unblock())
}

const tray = (page: Page) => page.getByRole('region', { name: 'Reproducción en curso' })
const row = (page: Page, kind: string) => tray(page).locator(`li[data-kind="${kind}"]`)
const embedState = (page: Page) => page.frameLocator('[data-media-overlay="youtube"] iframe').locator('#embed-state').textContent()
const seconds = (text: string) => text.split(':').map(Number).reduce((total, part) => total * 60 + part, 0)
const elapsed = async (page: Page, kind: string) => seconds(/(\d+(?::\d+)+) \//.exec((await row(page, kind).textContent())!)![1]!)
const overlayBox = (page: Page, name: string) => page.evaluate(n => document.querySelector(`[data-media-overlay="${n}"]`)?.getBoundingClientRect().toJSON() as DOMRect | undefined, name)
const mediaTime = (page: Page) => page.evaluate(() => document.querySelector<HTMLVideoElement>('[data-media-overlay="video"] video')?.currentTime ?? -1)

describe('YouTube sigue al navegar', () => {
  it('sin reproducir no hay bandeja; al salir sigue con sus controles; cancelar, la consulta o el foco no la muestran; volver no recarga', async () => {
    await resetCloudyStub()
    const { page, embed } = await pageAs()
    try {
      await open(page, '/youtube/okShortVid1')
      await go(page, '/archivos')
      await page.waitForURL(url => url.pathname === '/archivos')
      expect(await tray(page).count()).toBe(0)

      await go(page, '/youtube/okShortVid1')
      await page.getByRole('button', { name: /^Reproducir/ }).click()
      await expect.poll(() => embedState(page)).toBe('1')
      expect(await tray(page).count()).toBe(0)
      // El iframe (en su capa de <body>) cubre el hueco del reproductor de la ficha.
      const slot = (await page.locator('[data-youtube-slot]').boundingBox())!
      await expect.poll(async () => Math.round((await overlayBox(page, 'youtube'))!.x)).toBe(Math.round(slot.x))

      // Navegación cancelada, cambio solo de la consulta y foco: nada cambia.
      const unblock = await blockNavigation(page)
      expect(await go(page, '/archivos')).toBe(false)
      await unblock()
      expect(new URL(page.url()).pathname).toBe('/youtube/okShortVid1')
      await go(page, { query: { vista: 'x' } })
      for (let i = 0; i < 4; i++) await page.keyboard.press('Tab')
      await page.evaluate(() => window.dispatchEvent(new Event('blur')))
      await page.waitForTimeout(300)
      expect(await tray(page).count()).toBe(0)
      expect(await embedState(page)).toBe('1')

      await page.getByRole('navigation').getByRole('link', { name: 'Archivos', exact: true }).first().click()
      await page.waitForURL(url => url.pathname === '/archivos')
      await expect.poll(() => row(page, 'youtube').isVisible()).toBe(true)
      expect(await row(page, 'youtube').textContent()).toContain('Sonando')
      expect(await row(page, 'youtube').locator('iframe').count()).toBe(0)
      expect((await overlayBox(page, 'youtube'))!.x).toBeLessThan(-5000)
      const first = await elapsed(page, 'youtube')
      await expect.poll(() => elapsed(page, 'youtube'), { timeout: 10_000 }).toBeGreaterThan(first)

      await row(page, 'youtube').getByRole('button', { name: /^Pausar/ }).click()
      await expect.poll(() => embedState(page)).toBe('2')
      await expect.poll(() => row(page, 'youtube').textContent()).toContain('En pausa')
      await row(page, 'youtube').getByRole('button', { name: /^Reproducir/ }).click()
      await expect.poll(() => embedState(page)).toBe('1')

      // Otro layout (calendario): sigue.
      await go(page, '/calendario')
      await expect.poll(() => row(page, 'youtube').isVisible()).toBe(true)

      await row(page, 'youtube').getByRole('link', { name: /^Abrir/ }).click()
      await page.waitForURL(url => url.pathname === '/youtube/okShortVid1')
      await expect.poll(() => tray(page).count()).toBe(0)
      expect(embed.loads()).toBe(1)
      expect(await page.locator('[data-media-overlay="youtube"] iframe').count()).toBe(1)
      expect(await embedState(page)).toBe('1')

      await go(page, '/archivos')
      await row(page, 'youtube').getByRole('button', { name: /^Cerrar el reproductor/ }).click()
      await expect.poll(() => tray(page).count()).toBe(0)
      expect(await page.locator('[data-media-overlay="youtube"]').count()).toBe(0)
    }
    finally {
      await page.close()
    }
  })

  it('reproducir otro video reemplaza al anterior: un solo reproductor', async () => {
    await resetCloudyStub()
    const { page } = await pageAs()
    try {
      await open(page, '/youtube/okShortVid1')
      await page.getByRole('button', { name: /^Reproducir/ }).click()
      await expect.poll(() => embedState(page)).toBe('1')
      await go(page, '/youtube/lowResVid01')
      await expect.poll(() => row(page, 'youtube').isVisible()).toBe(true)
      await page.getByRole('button', { name: /^Reproducir/ }).click()
      await expect.poll(() => page.locator('[data-media-overlay="youtube"] iframe').getAttribute('src')).toContain('/embed/lowResVid01')
      // El título del iframe llega con los datos del video, que pueden tardar más que el clic en Reproducir.
      await expect.poll(() => page.locator('iframe[title^="YouTube"]').count()).toBe(1)
      await expect.poll(() => tray(page).count()).toBe(0)
    }
    finally {
      await page.close()
    }
  })
})

describe('el drive sigue al navegar', () => {
  it('un video sigue sonando de verdad fuera de su vista previa; pausa en la bandeja; al volver es el mismo, sin empezar de nuevo', async () => {
    const { page, userId } = await pageAs()
    try {
      const videoId = await seedImage(userId, 'video-largo.mp4')
      const name = `${videoId.slice(0, 8)}-video-largo.mp4`
      await open(page, `/archivos/ver/${videoId}`)
      await page.getByRole('button', { name: `Reproducir ${name}` }).click()
      await expect.poll(() => mediaTime(page), { timeout: 15_000 }).toBeGreaterThan(0.5)
      await page.evaluate(() => {
        (document.querySelector('[data-media-overlay="video"] video') as HTMLVideoElement & { __marker?: number }).__marker = 1
      })
      expect(await tray(page).count()).toBe(0)

      await go(page, '/archivos')
      await expect.poll(() => row(page, 'video').isVisible()).toBe(true)
      const before = await mediaTime(page)
      await expect.poll(() => mediaTime(page), { timeout: 10_000 }).toBeGreaterThan(before + 1)
      expect(await row(page, 'video').getByRole('link', { name: `Abrir ${name}` }).getAttribute('href')).toBe(`/archivos/ver/${videoId}`)
      await row(page, 'video').getByRole('button', { name: `Pausar ${name}` }).click()
      await expect.poll(() => page.evaluate(() => document.querySelector<HTMLVideoElement>('[data-media-overlay="video"] video')!.paused)).toBe(true)
      const paused = await mediaTime(page)

      await row(page, 'video').getByRole('link', { name: `Abrir ${name}` }).click()
      await page.waitForURL(url => url.pathname === `/archivos/ver/${videoId}`)
      await expect.poll(() => tray(page).count()).toBe(0)
      expect(await page.evaluate(() => (document.querySelector('[data-media-overlay="video"] video') as HTMLVideoElement & { __marker?: number }).__marker)).toBe(1)
      expect(await mediaTime(page)).toBeGreaterThanOrEqual(paused)

      await go(page, '/archivos')
      await row(page, 'video').getByRole('button', { name: `Cerrar el reproductor de ${name}` }).click()
      await expect.poll(() => page.locator('[data-media-overlay="video"]').count()).toBe(0)
    }
    finally {
      await page.close()
    }
  })

  it('un audio del drive también sigue y su fila vuelve a la vista previa', async () => {
    const { page, userId } = await pageAs()
    try {
      const audioId = await seedImage(userId, 'audio-largo.mp3')
      const name = `${audioId.slice(0, 8)}-audio-largo.mp3`
      await open(page, `/archivos/ver/${audioId}`)
      await page.getByRole('button', { name: `Reproducir ${name}` }).click()
      await expect.poll(() => page.getByRole('button', { name: `Pausar ${name}` }).isVisible()).toBe(true)
      await go(page, '/soundboard')
      await expect.poll(() => row(page, 'audio').isVisible()).toBe(true)
      await expect.poll(() => row(page, 'audio').textContent(), { timeout: 10_000 }).toContain('Sonando')
      expect(await row(page, 'audio').getByRole('link', { name: `Abrir ${name}` }).getAttribute('href')).toBe(`/archivos/ver/${audioId}`)
      await row(page, 'audio').getByRole('button', { name: `Cerrar el reproductor de ${name}` }).click()
      await expect.poll(() => tray(page).count()).toBe(0)
    }
    finally {
      await page.close()
    }
  })
})

describe('los efectos del panel siguen al navegar', () => {
  it('varios efectos siguen fuera del panel, cada uno en la bandeja; detener uno no corta al otro; el panel los muestra al volver', async () => {
    const { page, userId } = await pageAs()
    // Nombres propios de este archivo: `soundboard.spec.ts` siembra «Fanfarria <runId>» en la misma corrida.
    const names = [`Fanfarria continua ${runId()}`, `Tambores continuos ${runId()}`]
    try {
      for (const name of names) {
        // Un audio real de 40 s registrado como efecto corto: dura lo bastante para verlo seguir al cambiar de página.
        const fileId = await seedImage(userId, 'audio-largo.mp3')
        await sql`INSERT INTO sounds (name, category, file_id, duration_ms, created_by) VALUES (${name}, ${`Continua ${runId()}`}, ${fileId}, 20000, ${userId})`
      }
      await open(page, '/soundboard')
      for (const name of names) await page.getByRole('button', { name: `Reproducir ${name}`, exact: true }).click()
      for (const name of names) {
        await expect.poll(() => page.locator('article[data-status="playing"]').filter({ hasText: name }).count(), { timeout: 15_000 }).toBe(1)
      }
      expect(await tray(page).count()).toBe(0)

      await go(page, '/archivos')
      await expect.poll(() => row(page, 'effect').count()).toBe(2)
      expect(await tray(page).textContent()).toContain('Reproduciendo · 2')
      await row(page, 'effect').filter({ hasText: names[1]! }).getByRole('button', { name: `Detener ${names[1]}` }).click()
      await expect.poll(() => row(page, 'effect').count()).toBe(1)
      expect(await row(page, 'effect').textContent()).toContain('Sonando')
      const first = await elapsed(page, 'effect')
      await expect.poll(() => elapsed(page, 'effect'), { timeout: 10_000 }).toBeGreaterThan(first)

      await go(page, '/calendario')
      await expect.poll(() => row(page, 'effect').count()).toBe(1)

      await go(page, '/soundboard')
      await expect.poll(() => tray(page).count()).toBe(0)
      await expect.poll(() => page.locator('article[data-status="playing"]').filter({ hasText: names[0]! }).count()).toBe(1)
      await page.getByRole('button', { name: 'Detener todos los sonidos' }).click()
    }
    finally {
      await page.close()
    }
  })
})

describe('cerrar sesión', () => {
  it('detiene YouTube, el video y los efectos: nada queda sonando ni en la página', async () => {
    const { page, userId } = await pageAs()
    try {
      const videoId = await seedImage(userId, 'video-largo.mp4')
      await open(page, `/archivos/ver/${videoId}`)
      await page.getByRole('button', { name: /^Reproducir/ }).click()
      await expect.poll(() => mediaTime(page), { timeout: 15_000 }).toBeGreaterThan(0.2)
      await go(page, '/youtube/okShortVid1')
      await page.getByRole('button', { name: /^Reproducir/ }).click()
      await expect.poll(() => embedState(page)).toBe('1')
      await go(page, '/archivos')
      await expect.poll(() => tray(page).locator('li').count()).toBe(2)

      await page.getByRole('button', { name: 'Menú de usuario' }).click()
      await page.getByRole('menuitem', { name: 'Cerrar sesión' }).click()
      await page.waitForURL(url => url.pathname === '/login')
      expect(await page.locator('[data-media-overlay]').count()).toBe(0)
      expect(await page.locator('iframe, video, audio').count()).toBe(0)
    }
    finally {
      await page.close()
    }
  })
})

describe('a 360 px', () => {
  it('la bandeja convive con la de descargas: sin scroll horizontal, sobre la barra flotante y plegable', async () => {
    await resetCloudyStub()
    const { page, userId } = await pageAs(viewports.phone)
    try {
      const audioId = await seedImage(userId, 'audio-largo.mp3')
      await open(page, `/archivos/ver/${audioId}`)
      await page.getByRole('button', { name: /^Reproducir/ }).first().click()
      await go(page, '/youtube/okShortVid1')
      await page.getByRole('button', { name: /^Reproducir/ }).click()
      await expect.poll(() => embedState(page)).toBe('1')
      await page.getByRole('button', { name: 'Descargar' }).click()
      await page.getByRole('menuitemradio', { name: 'Audio MP3' }).click()
      await expect.poll(() => page.getByRole('heading', { name: /Descargas/ }).isVisible()).toBe(true)
      await go(page, '/archivos')
      await expect.poll(() => tray(page).locator('li').count()).toBe(2)
      // La bandeja publica su alto y las demás se acomodan: se espera a que la pila quede en su sitio.
      const downloadsTray = page.locator('section').filter({ has: page.getByRole('heading', { name: /Descargas/ }) }).first()
      await expect.poll(async () => {
        const [upper, lower] = [await tray(page).boundingBox(), await downloadsTray.boundingBox()]
        return !!upper && !!lower && upper.y + upper.height <= lower.y + 1
      }).toBe(true)

      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      const media = (await tray(page).boundingBox())!
      const bar = (await page.locator('header').first().boundingBox())!
      const downloads = (await downloadsTray.boundingBox())!
      expect(media.y + media.height).toBeLessThanOrEqual(downloads.y + 1)
      expect(downloads.y + downloads.height).toBeLessThanOrEqual(bar.y + 1)
      expect(media.x).toBeGreaterThanOrEqual(0)
      expect(media.x + media.width).toBeLessThanOrEqual(360)
      for (const button of await tray(page).getByRole('button').all()) {
        expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      }

      await tray(page).getByRole('button', { name: 'Ocultar la lista de reproducción' }).click()
      await expect.poll(() => tray(page).locator('ul').isVisible()).toBe(false)
      await tray(page).getByRole('button', { name: 'Mostrar la lista de reproducción' }).click()
      await expect.poll(() => tray(page).locator('ul').isVisible()).toBe(true)
    }
    finally {
      await page.close()
    }
  })
})
