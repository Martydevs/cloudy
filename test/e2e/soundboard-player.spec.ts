// Reproductor de sonidos largos (`/soundboard/<id>`): un editor sube un audio de 40 s (es «largo»: su tarjeta no lo
// reproduce, abre su página), lo escucha transmitido desde el bucket (el avance corre, se mueve la posición y salta 15 s),
// lo agrega a un pack nuevo y lo descarga. Al salir de su página sigue sonando sin ninguna acción extra: la bandeja lo
// muestra en el panel y en Archivos sin cortar el audio, «Abrir» vuelve a su página y «Cerrar» lo detiene. A 360 px la bandeja queda entre la barra global del
// panel y la barra de selección, sin taparse. Todo lleva el `runId` y vive en la rama de pruebas.
import { mkdirSync } from 'node:fs'
import { createPage, setup } from '@nuxt/test-utils/e2e'
import type { Locator, Page } from 'playwright-core'
import { describe, expect, it } from 'vitest'
import { E2E_URL, fixture, runId, signedInAs, testSql, viewports, waitForHydration } from './setup/fixtures'

await setup({ host: E2E_URL, browser: true })

const sql = testSql()
const EDITOR = 'player-editor'
const name = `Prédica ${runId()}`
const category = `Cultos ${runId()}`
let soundId = ''

/** Capturas para revisar el aspecto a mano (`PLAYER_SHOTS=1`), en los dos temas; no se afirma sobre ellas. */
const SHOTS = process.env.PLAYER_SHOTS === '1' ? `/tmp/cloudy-player-shots/${runId()}` : null
if (SHOTS) mkdirSync(SHOTS, { recursive: true })

async function shot(page: Page, name: string) {
  if (!SHOTS) return
  // Sin transiciones: cambiar el tema en vivo dejaría colores a medio camino en la captura.
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' })
  for (const theme of ['cloudy', 'cloudy-light']) {
    await page.evaluate(value => document.documentElement.setAttribute('data-theme', value), theme)
    await page.screenshot({ path: `${SHOTS}/${name}-${theme}.png`, fullPage: true })
  }
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'cloudy'))
}

async function pageAs(viewport: { width: number, height: number } = viewports.desktop): Promise<Page> {
  const page = await createPage(undefined, { viewport })
  await signedInAs(page, 'editor', EDITOR)
  return page
}

async function open(page: Page, path = '/soundboard') {
  await page.goto(`${E2E_URL}${path}`)
  await waitForHydration(page)
  await expect.poll(() => page.locator('main [aria-busy="true"]').count()).toBe(0)
}

const card = (page: Page, text: string) => page.locator('article').filter({ has: page.getByRole('heading', { name: text, exact: true }) })
const toast = (page: Page, text: string) => page.locator('[data-toast-region] .alert').filter({ hasText: text })
const tray = (page: Page) => page.getByRole('region', { name: 'Reproducción en curso' })
/** «m:ss» transcurrido de la fila de la bandeja («Audio · 0:05 / 0:40 · Sonando»). */
const trayElapsed = async (page: Page) => seconds(/(\d+(?::\d+)+) \//.exec((await tray(page).locator('li').first().textContent())!)![1]!)
const position = (page: Page) => page.getByLabel('Posición', { exact: true })
/** Segundos de un «m:ss» o «h:mm:ss». */
const seconds = (text: string) => text.split(':').map(Number).reduce((total, part) => total * 60 + part, 0)
const elapsedOf = async (slider: Locator) => seconds((await slider.getAttribute('aria-valuetext'))!.split(' de ')[0]!)

describe('soundboard · reproductor de sonidos largos', () => {
  it('sube un audio de 40 s: su tarjeta dice «Largo», no suena al instante y abre su página', async () => {
    const page = await pageAs()
    try {
      await open(page)
      await page.getByRole('button', { name: 'Subir sonido' }).first().click()
      const dialog = page.getByRole('dialog', { name: 'Subir sonidos' })
      await dialog.getByLabel('Elegir audios').setInputFiles(fixture('audio-largo.mp3'))
      await dialog.getByLabel('Nombre', { exact: true }).fill(name)
      await dialog.getByLabel('Categoría', { exact: true }).fill(category)
      await dialog.getByRole('button', { name: 'Subir sonidos', exact: true }).click()
      await expect.poll(() => toast(page, `Se agregó «${name}» al panel`).count(), { timeout: 30_000 }).toBe(1)
      await expect.poll(() => dialog.count()).toBe(0)

      const [row] = await sql`SELECT id, duration_ms FROM sounds WHERE name = ${name}`
      soundId = row!.id as string
      expect(Number(row!.duration_ms)).toBeGreaterThan(39_000)

      const long = card(page, name)
      await expect.poll(() => long.isVisible()).toBe(true)
      expect(await long.getByText('Largo', { exact: true }).isVisible()).toBe(true)
      expect(await long.getByRole('button', { name: `Reproducir ${name}` }).count()).toBe(0)
      await shot(page, 'board-desktop')
      await long.getByRole('link', { name: `Abrir reproductor de ${name}` }).click()
      await page.waitForURL(url => url.pathname === `/soundboard/${soundId}`)
      await expect.poll(() => page.getByRole('heading', { level: 1 }).textContent()).toBe(name)
    }
    finally {
      await page.close()
    }
  })

  it('transmite el audio: avanza, se mueve la posición, salta 15 s, descarga y se agrega a un pack', async () => {
    const page = await pageAs()
    try {
      await open(page, `/soundboard/${soundId}`)
      const details = page.getByRole('region', { name: 'Detalles' })
      for (const piece of [category, '0:40', 'MP3', 'audio/mpeg', 'E2E player-editor']) expect(await details.textContent()).toContain(piece)
      const download = page.getByRole('link', { name: 'Descargar', exact: true })
      const [fileRow] = await sql`SELECT file_id FROM sounds WHERE id = ${soundId}`
      expect(await download.getAttribute('href')).toBe(`/api/files/${fileRow!.file_id}/content?download=1`)

      // El audio llega por el 302 de `?stream=1` y suena de verdad: el avance corre.
      const streamed = page.waitForResponse(res => res.url().includes(`/api/files/${fileRow!.file_id}/content?stream=1`))
      await page.getByRole('button', { name: `Reproducir ${name}` }).click()
      const redirect = await streamed
      expect(redirect.status()).toBe(302)
      expect(redirect.headers()['cache-control']).toBe('no-store')
      await expect.poll(() => page.getByRole('status').filter({ hasText: `Reproduciendo ${name}` }).count()).toBe(1)
      await expect.poll(() => elapsedOf(position(page)), { timeout: 15_000 }).toBeGreaterThanOrEqual(1)

      // Mover la posición pide otro trozo del bucket (`Range`) y sigue desde ahí.
      await position(page).fill('20000')
      await expect.poll(() => elapsedOf(position(page)), { timeout: 15_000 }).toBeGreaterThanOrEqual(20)
      await page.getByRole('button', { name: 'Adelantar 15 segundos' }).click()
      await expect.poll(() => elapsedOf(position(page)), { timeout: 15_000 }).toBeGreaterThanOrEqual(35)
      await page.getByRole('button', { name: 'Retroceder 15 segundos' }).click()
      await expect.poll(async () => {
        const at = await elapsedOf(position(page))
        return at >= 20 && at < 35
      }, { timeout: 15_000 }).toBe(true)

      await page.getByRole('button', { name: `Pausar ${name}` }).click()
      await expect.poll(() => page.getByText('En pausa', { exact: true }).isVisible()).toBe(true)
      await shot(page, 'page-desktop')

      const packName = `Escuchar ${runId()}`
      await page.getByRole('button', { name: 'Agregar a un pack' }).click()
      const dialog = page.getByRole('dialog')
      await dialog.getByRole('textbox').fill(packName)
      await dialog.locator('form').evaluate(form => (form as HTMLFormElement).requestSubmit())
      await expect.poll(async () => (await sql`
        SELECT count(*)::int AS n FROM sound_collection_items i JOIN sound_collections c ON c.id = i.collection_id
        WHERE c.name = ${packName} AND i.sound_id = ${soundId}`)[0]!.n).toBe(1)
    }
    finally {
      await page.close()
    }
  })

  it('al salir de su página sigue sonando sin otra acción; «Abrir» vuelve a su página y «Cerrar» lo detiene', async () => {
    const page = await pageAs()
    try {
      await open(page, `/soundboard/${soundId}`)
      // Ya no hay «Reproducir en segundo plano»: basta reproducir y salir.
      expect(await page.getByRole('button', { name: 'Reproducir en segundo plano' }).count()).toBe(0)
      await page.getByRole('button', { name: `Reproducir ${name}` }).click()
      await expect.poll(() => page.getByRole('button', { name: `Pausar ${name}` }).isVisible()).toBe(true)
      expect(await tray(page).count()).toBe(0)
      await page.getByRole('link', { name: 'Volver', exact: true }).click()
      await page.waitForURL(url => url.pathname === '/soundboard')
      await expect.poll(() => tray(page).isVisible()).toBe(true)
      expect(await toast(page, 'segundo plano').count()).toBe(0)
      expect(await tray(page).getByRole('link', { name: name, exact: true }).getAttribute('href')).toBe(`/soundboard/${soundId}`)

      // Navegación del lado del cliente (un `goto` recargaría la página y cortaría el audio).
      await page.getByRole('navigation').getByRole('link', { name: 'Archivos', exact: true }).first().click()
      await page.waitForURL(url => url.pathname === '/archivos')
      await expect.poll(() => tray(page).isVisible()).toBe(true)
      await shot(page, 'tray-archivos-desktop')
      const first = await trayElapsed(page)
      await expect.poll(() => trayElapsed(page), { timeout: 15_000 }).toBeGreaterThan(first)
      expect(await tray(page).textContent()).toContain('Sonando')

      await tray(page).getByRole('link', { name: `Abrir ${name}` }).click()
      await page.waitForURL(url => url.pathname === `/soundboard/${soundId}`)
      await expect.poll(() => tray(page).count()).toBe(0)
      await expect.poll(() => page.getByRole('button', { name: `Pausar ${name}` }).isVisible()).toBe(true)

      await page.getByRole('link', { name: 'Volver', exact: true }).click()
      await page.waitForURL(url => url.pathname === '/soundboard')
      await expect.poll(() => tray(page).isVisible()).toBe(true)
      await tray(page).getByRole('button', { name: `Cerrar el reproductor de ${name}` }).click()
      await expect.poll(() => tray(page).count()).toBe(0)
    }
    finally {
      await page.close()
    }
  })

  it('a 360 px: sin scroll horizontal y la bandeja entre la barra global y la de selección, sin taparse', async () => {
    const page = await pageAs(viewports.phone)
    try {
      await open(page, `/soundboard/${soundId}`)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      for (const label of [`Reproducir ${name}`, 'Adelantar 15 segundos', 'Retroceder 15 segundos']) {
        const box = await page.getByRole('button', { name: label }).boundingBox()
        expect(box!.height, label).toBeGreaterThanOrEqual(44)
      }
      await shot(page, 'page-phone')
      await page.getByRole('button', { name: `Reproducir ${name}` }).click()
      await expect.poll(() => page.getByRole('button', { name: `Pausar ${name}` }).isVisible()).toBe(true)
      await page.getByRole('link', { name: 'Volver', exact: true }).click()
      await page.waitForURL(url => url.pathname === '/soundboard')
      await expect.poll(() => tray(page).isVisible()).toBe(true)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

      await card(page, name).getByRole('checkbox').check()
      const selection = page.getByRole('region', { name: 'Selección', exact: true })
      await expect.poll(() => selection.isVisible()).toBe(true)
      // Esperar a que los altos publicados se asienten.
      await page.waitForTimeout(300)
      const bar = (await selection.boundingBox())!
      const player = (await tray(page).boundingBox())!
      const global = (await page.getByRole('region', { name: 'Reproducción global' }).boundingBox())!
      expect(bar.y + bar.height).toBeLessThanOrEqual(player.y + 1)
      expect(player.y + player.height).toBeLessThanOrEqual(global.y + 1)
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/stack-phone.png` })
      await tray(page).getByRole('button', { name: `Cerrar el reproductor de ${name}` }).click()
      await expect.poll(() => tray(page).count()).toBe(0)
    }
    finally {
      await page.close()
    }
  })
})
