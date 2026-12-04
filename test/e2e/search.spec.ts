// Panel de búsqueda de la barra (change `search-redesign`): Global y «Esta página», etiquetas que se combinan, un registro
// que la página aún no cargó, mostrar un registro sin página propia, Peticiones y la barra de filtros, buscar en la página,
// permisos y el panel en teléfono (arriba de la barra) y en escritorio (debajo del encabezado).
import { mkdirSync } from 'node:fs'
import { createPage, setup } from '@nuxt/test-utils/e2e'
import type { Page } from 'playwright-core'
import { describe, expect, it } from 'vitest'
import {
  E2E_URL,
  email,
  profileUserId,
  routeYoutubeEmbed,
  routeYoutubeThumbnails,
  runId,
  seedFiles,
  seedFolder,
  seedPrayerRequest,
  seedYoutubeHistory,
  signedInAs,
  testSql,
  viewports,
  waitForHydration,
} from './setup/fixtures'

await setup({ host: E2E_URL, browser: true })

const sql = testSql()
const EDITOR = 'search-editor'
const RUN = runId()
/** Capturas para revisar el aspecto a mano (`SEARCH_SHOTS=1`); no se afirma sobre ellas. */
const SHOTS = process.env.SEARCH_SHOTS === '1' ? `/tmp/cloudy-search-shots/${RUN}` : null
if (SHOTS) mkdirSync(SHOTS, { recursive: true })

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` })
}

/** Una sola sesión por rol en todo el archivo (`signedInAs` reutiliza sus cookies). */
async function pageAs(role: 'admin' | 'editor', label: string, { viewport = viewports.desktop, theme = 'cloudy' }: { viewport?: { width: number, height: number }, theme?: 'cloudy' | 'cloudy-light' } = {}): Promise<Page> {
  const page = await createPage(undefined, { viewport })
  await signedInAs(page, role, label)
  await page.context().addCookies([{ name: 'cloudy-theme', value: theme, url: E2E_URL }])
  await routeYoutubeThumbnails(page)
  await routeYoutubeEmbed(page)
  return page
}

async function go(page: Page, path: string) {
  await page.goto(`${E2E_URL}${path}`)
  await waitForHydration(page)
}

const field = (page: Page) => page.getByRole('combobox', { name: 'Buscar' })
const panel = (page: Page) => page.locator('#search-panel')
// Solo las del panel: los `<select>` de la página también exponen opciones.
const options = (page: Page) => panel(page).getByRole('option')

async function openAndType(page: Page, text: string) {
  await field(page).click()
  await expect.poll(() => panel(page).isVisible()).toBe(true)
  await field(page).fill(text)
}

describe('panel de búsqueda', () => {
  it('Global: busca en todo el drive, combina etiquetas y abre el resultado con el teclado', async () => {
    const page = await pageAs('editor', EDITOR)
    const userId = await profileUserId(email(EDITOR))
    const folder = await seedFolder(`Global ${RUN}`, userId)
    // jpg, png, mp3: una imagen, otra imagen y un audio.
    await seedFiles(userId, folder, 3, `Himno ${RUN}`)
    await go(page, '/')

    // El atajo se registra al hidratar: si la primera pulsación llega antes, se repite (luego `fill` reemplaza el texto).
    await expect.poll(async () => {
      if (await field(page).evaluate(el => el === document.activeElement)) return true
      await page.keyboard.press('/')
      return field(page).evaluate(el => el === document.activeElement)
    }).toBe(true)
    await field(page).fill('')
    await expect.poll(() => page.getByRole('radio', { name: 'Global' }).isChecked()).toBe(true)
    await expect.poll(() => panel(page).textContent()).toContain('Escribe para buscar en todo el drive')
    await shot(page, 'desktop-dark-prompt')

    await field(page).fill(`Himno ${RUN}`)
    await expect.poll(() => options(page).count()).toBe(3)
    await expect.poll(() => page.getByRole('status').filter({ hasText: 'resultados' }).textContent()).toBe('3 resultados')
    await shot(page, 'desktop-dark-results')

    // Audio + Carpeta: el MP3 (y ninguna carpeta coincide con el texto).
    await page.getByRole('button', { name: 'Audio', exact: true }).click()
    await page.getByRole('button', { name: 'Carpeta', exact: true }).click()
    await expect.poll(() => options(page).count()).toBe(1)
    await expect.poll(() => page.getByRole('button', { name: 'Audio', exact: true }).getAttribute('aria-pressed')).toBe('true')
    await expect.poll(() => options(page).first().textContent()).toContain('.mp3')
    // Soltar las etiquetas vuelve a todas las categorías.
    await page.getByRole('button', { name: 'Audio', exact: true }).click()
    await page.getByRole('button', { name: 'Carpeta', exact: true }).click()
    await expect.poll(() => options(page).count()).toBe(3)

    await field(page).focus()
    await field(page).press('ArrowDown')
    const activeId = await field(page).getAttribute('aria-activedescendant')
    expect(activeId).toBeTruthy()
    expect(await page.locator(`[id="${activeId}"]`).getAttribute('aria-selected')).toBe('true')
    await field(page).press('Enter')
    await page.waitForURL(/\/archivos\/ver\//)
    await expect.poll(() => field(page).getAttribute('aria-expanded')).toBe('false')

    // Enter sin elegir: los resultados de todo el drive.
    await openAndType(page, `Himno ${RUN}`)
    await expect.poll(() => options(page).count()).toBe(3)
    await field(page).press('Enter')
    await page.waitForURL(url => url.pathname === '/archivos' && url.searchParams.get('q') === `Himno ${RUN}`)
    await page.close()
  })

  it('en una carpeta busca solo sus hijos directos, filtra la página y las etiquetas son su `?type=`', async () => {
    const page = await pageAs('editor', EDITOR, { theme: 'cloudy-light' })
    const userId = await profileUserId(email(EDITOR))
    const folder = await seedFolder(`Carpeta ${RUN}`, userId)
    const sub = await seedFolder(`Sub ${RUN}`, userId, folder)
    await seedFiles(userId, folder, 3, `Letra ${RUN}`)
    await seedFiles(userId, sub, 2, `Letra ${RUN} vieja`)
    await go(page, `/archivos/${folder}`)

    await openAndType(page, `Letra ${RUN}`)
    await expect.poll(() => page.getByRole('radio', { name: 'Esta página' }).isChecked()).toBe(true)
    await expect.poll(() => options(page).count()).toBe(3)
    await expect.poll(() => new URL(page.url()).searchParams.get('buscar')).toBe(`Letra ${RUN}`)
    await shot(page, 'desktop-light-folder')

    await page.getByRole('button', { name: 'Imagen', exact: true }).click()
    await expect.poll(() => new URL(page.url()).searchParams.get('type')).toBe('image')
    await expect.poll(() => options(page).count()).toBe(2)
    await field(page).press('Escape')
    // La página muestra lo mismo: el aviso del filtro y el botón de tipo pulsado.
    await expect.poll(() => page.getByText(`Filtrando por «Letra ${RUN}»`).isVisible()).toBe(true)
    await expect.poll(() => page.getByRole('group', { name: 'Filtrar por tipo' }).getByRole('button', { name: 'Imágenes' }).getAttribute('aria-pressed')).toBe('true')
    await expect.poll(() => page.locator('main').getByRole('link', { name: /^Abrir Letra/ }).count()).toBe(2)
    await shot(page, 'desktop-light-folder-page')
    await page.getByRole('button', { name: 'Quitar filtro' }).click()
    await expect.poll(() => new URL(page.url()).searchParams.get('buscar')).toBeNull()
    await page.close()
  })

  it('encuentra un registro que la página aún no cargó (YouTube, más allá de la primera página) y lo abre', async () => {
    const page = await pageAs('editor', EDITOR)
    const userId = await profileUserId(email(EDITOR))
    const prefix = `q${RUN.slice(0, 3)}`
    const ids = await seedYoutubeHistory(userId, 30, prefix)
    const oldest = ids.at(-1)!
    await go(page, '/youtube')
    await expect.poll(() => page.getByText(`Video ${oldest}`).count()).toBe(0)

    await openAndType(page, oldest)
    await expect.poll(() => options(page).count()).toBe(1)
    await options(page).first().click()
    await page.waitForURL(url => url.pathname === `/youtube/${oldest}`)
    await page.close()
  })

  it('un registro sin página propia se muestra en la página filtrada (Papelera)', async () => {
    const page = await pageAs('editor', EDITOR)
    const userId = await profileUserId(email(EDITOR))
    const [id] = await seedFiles(userId, null, 1, `Acta ${RUN}`)
    await sql`UPDATE files SET deleted_at = now(), deleted_by = ${userId}, trash_root_id = id WHERE id = ${id!}`
    await go(page, '/papelera')

    await openAndType(page, `Acta ${RUN}`)
    await expect.poll(() => options(page).count()).toBe(1)
    await options(page).first().click()
    await expect.poll(() => page.locator('[data-search-revealed]').count()).toBe(1)
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-search-hit]'))).toBe(true)
    await expect.poll(() => new URL(page.url()).searchParams.get('buscar')).toBe(`Acta ${RUN}`)
    await page.close()
  })

  it('Peticiones: el buscador de la página y el panel son el mismo filtro', async () => {
    const page = await pageAs('editor', EDITOR)
    const userId = await profileUserId(email(EDITOR))
    await seedPrayerRequest(userId, { senderName: `Salud ${RUN}` })
    await seedPrayerRequest(userId, { senderName: `Familia ${RUN}` })
    await go(page, '/peticiones')

    await page.getByRole('searchbox', { name: 'Buscar por nombre o nota' }).fill(`Salud ${RUN}`)
    await expect.poll(() => new URL(page.url()).searchParams.get('buscar')).toBe(`Salud ${RUN}`)
    await field(page).click()
    await expect.poll(() => field(page).inputValue()).toBe(`Salud ${RUN}`)
    await expect.poll(() => page.getByRole('radio', { name: 'Esta página' }).isChecked()).toBe(true)
    await expect.poll(() => options(page).filter({ hasText: `Salud ${RUN}` }).count()).toBe(1)
    await expect.poll(() => options(page).filter({ hasText: `Familia ${RUN}` }).count()).toBe(0)
    await page.close()
  })

  it('buscar en la página: cuenta, resalta y se mueve entre coincidencias en Mi perfil', async () => {
    const page = await pageAs('editor', EDITOR)
    await go(page, '/perfil')
    await field(page).click()
    await page.getByRole('radio', { name: 'Esta página' }).check()
    await field(page).fill('contraseña')
    const count = page.locator('[data-find-count]')
    await expect.poll(() => count.textContent()).toMatch(/^1 de \d+ coincidencias?$/)
    expect(await page.evaluate(() => (CSS as unknown as { highlights: Map<string, unknown> }).highlights.has('cloudy-find-current'))).toBe(true)
    const total = Number((await count.textContent())!.match(/de (\d+)/)![1])
    if (total > 1) {
      await page.getByRole('button', { name: 'Siguiente' }).click()
      await expect.poll(() => count.textContent()).toMatch(/^2 de /)
    }
    // Al terminar el desplazamiento hasta la coincidencia, la barra superior sigue arriba (sticky) y el panel abierto.
    await page.waitForTimeout(1000)
    expect((await page.locator('header').filter({ has: page.getByRole('search') }).boundingBox())!.y).toBe(0)
    await shot(page, 'desktop-dark-find')
    await field(page).press('Escape')
    expect(await page.evaluate(() => (CSS as unknown as { highlights: Map<string, unknown> }).highlights.size)).toBe(0)
    await page.close()
  })

  it('Calendario: un día de cualquier fecha se abre en el calendario', async () => {
    const page = await pageAs('editor', EDITOR)
    const userId = await profileUserId(email(EDITOR))
    const [day] = await sql`INSERT INTO work_days (title, work_date, kind, created_by) VALUES (${`Retiro ${RUN}`}, '2025-03-08', 'special', ${userId}) RETURNING id` as { id: string }[]
    await sql`INSERT INTO work_day_slots (work_day_id, start_time, end_time) VALUES (${day!.id}, '09:00', '12:00')`
    await go(page, '/calendario')
    await openAndType(page, `Retiro ${RUN}`)
    await expect.poll(() => options(page).count()).toBe(1)
    await options(page).first().click()
    await page.waitForURL(url => url.searchParams.get('fecha') === '2025-03-08')
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-search-hit') ?? ''), { timeout: 10_000 }).toMatch(/^workday:/)
    await page.close()
  })

  it('permisos: Usuarios es solo de administradores y la búsqueda del calendario exige sesión', async () => {
    const page = await pageAs('editor', EDITOR)
    expect((await page.request.get(`${E2E_URL}/api/users?q=ana`)).status()).toBe(403)
    expect((await page.request.get(`${E2E_URL}/api/activity?q=ana`)).status()).toBe(403)
    expect((await page.request.get(`${E2E_URL}/api/calendario/buscar?q=retiro`)).status()).toBe(200)
    expect((await fetch(`${E2E_URL}/api/calendario/buscar?q=retiro`)).status).toBe(401)
    expect((await fetch(`${E2E_URL}/api/files/search?q=a&type=folder,image`)).status).toBe(401)
    await page.close()
  })

  it('a 360 px el panel abre arriba de la barra, dentro de la pantalla y sin desplazamiento horizontal', async () => {
    for (const theme of ['cloudy', 'cloudy-light'] as const) {
      const page = await pageAs('editor', EDITOR, { viewport: viewports.phone, theme })
      await go(page, '/papelera')
      await openAndType(page, 'zzz-nada')
      await expect.poll(() => panel(page).textContent()).toContain('Nada coincide con «zzz-nada»')
      const bar = (await page.locator('header').filter({ has: page.getByRole('search') }).boundingBox())!
      const box = (await panel(page).boundingBox())!
      expect(box.y).toBeGreaterThanOrEqual(0)
      expect(box.y + box.height).toBeLessThanOrEqual(bar.y + 1)
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(viewports.phone.width)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
      // Todo lo que se toca mide al menos 44 px.
      for (const control of await panel(page).locator('button, input[type="radio"]').all()) {
        if (await control.isVisible()) expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      }
      await shot(page, `phone-${theme}`)
      await page.close()
    }
  })
})
