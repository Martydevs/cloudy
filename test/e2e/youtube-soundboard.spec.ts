// «Mover a soundboard» desde `/youtube/<id>` (change `youtube-soundboard-import`): un editor confirma nombre y categoría,
// el navegador pide el MP3 al stub de `cloudy-api`, lo mide, lo sube a la carpeta «Soundboard» y lo registra; el sonido
// suena en el panel (corto) o en su página (largo). También: categoría existente reutilizada, video no descargable, causa
// del servicio, audio enorme o ilegible (nada se sube), cancelar, navegar a mitad del traslado, panel lleno, la respuesta
// del registro perdida (reintentar o descartar sin duplicar ni perder el sonido) y las rutas protegidas.
// Todo lleva el `runId` y vive en la rama de pruebas; nunca se llama a YouTube ni al servicio real.
import { mkdirSync } from 'node:fs'
import { createPage, setup } from '@nuxt/test-utils/e2e'
import type { Cookie, Locator, Page } from 'playwright-core'
import { describe, expect, it } from 'vitest'
import { SOUNDBOARD_MESSAGES } from '../../shared/constants/soundboard'
import { SOUNDBOARD_IMPORT_VIDEOS as VIDEOS } from './setup/constants'
import {
  cloudyStubCalls,
  E2E_URL,
  email,
  ensureAccount,
  login,
  resetCloudyStub,
  routeYoutubeEmbed,
  routeYoutubeThumbnails,
  runId,
  setProfile,
  signedInAs,
  testSql,
  viewports,
  waitForHydration,
} from './setup/fixtures'

await setup({ host: E2E_URL, browser: true })

const sql = testSql()
const EDITOR = 'yt-sound-editor'
const CATEGORY = `Efectos ${runId()}`
let session: Cookie[] | null = null

/** Capturas para revisar el aspecto a mano (`YT_SOUND_SHOTS=1`), en los dos temas; no se afirma sobre ellas. */
const SHOTS = process.env.YT_SOUND_SHOTS === '1' ? `/tmp/cloudy-yt-sound-shots/${runId()}` : null
if (SHOTS) mkdirSync(SHOTS, { recursive: true })

async function shot(page: Page, name: string) {
  if (!SHOTS) return
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' })
  for (const theme of ['cloudy', 'cloudy-light']) {
    await page.evaluate(value => document.documentElement.setAttribute('data-theme', value), theme)
    await page.screenshot({ path: `${SHOTS}/${name}-${theme}.png` })
  }
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'cloudy'))
}

/** Una sola sesión de editor en todo el archivo (Neon Auth limita los inicios de sesión). */
async function editorPage(viewport: { width: number, height: number } = viewports.desktop): Promise<Page> {
  const page = await createPage(undefined, { viewport })
  if (session) await page.context().addCookies(session)
  else {
    await signedInAs(page, 'editor', EDITOR)
    session = await page.context().cookies()
  }
  await routeYoutubeThumbnails(page)
  await routeYoutubeEmbed(page)
  return page
}

async function openVideo(page: Page, videoId: string) {
  await page.goto(`${E2E_URL}/youtube/${videoId}`)
  await waitForHydration(page)
  await expect.poll(() => action(page).isVisible(), { timeout: 30_000 }).toBe(true)
}

const action = (page: Page) => page.getByRole('button', { name: 'Mover a soundboard', exact: true })
const dialogOf = (page: Page) => page.getByRole('dialog', { name: 'Mover a soundboard' })
const tray = (page: Page) => page.getByRole('region', { name: /Descargas/ })
const toast = (page: Page, text: string) => page.locator('[data-toast-region] .alert').filter({ hasText: text })
const card = (page: Page, name: string) => page.locator('article').filter({ has: page.getByRole('heading', { name, exact: true }) })
const doneText = (name: string) => `“${name}” ya está en el soundboard`
/** El resultado dentro del diálogo (el aviso emergente repite el texto y también se pinta dentro del diálogo abierto). */
const doneIn = (dialog: Locator, name: string) => dialog.locator('[data-view="progress"]').getByText(doneText(name))
const openLink = (dialog: Locator) => dialog.locator('[data-view="progress"]').getByRole('link', { name: 'Abrir en el soundboard' })

/** Abre el diálogo, escribe nombre y categoría y confirma. */
async function startImport(page: Page, name: string, category = CATEGORY): Promise<Locator> {
  await action(page).click()
  const dialog = dialogOf(page)
  await expect.poll(() => dialog.isVisible()).toBe(true)
  await dialog.getByLabel('Nombre del sonido', { exact: true }).fill(name)
  await dialog.getByLabel('Categoría', { exact: true }).fill(category)
  await dialog.getByRole('button', { name: 'Mover al soundboard', exact: true }).click()
  return dialog
}

const soundsNamed = async (name: string) => (await sql`SELECT count(*)::int AS n FROM sounds WHERE name = ${name}`)[0]!.n as number
/** Archivos del audio de ese sonido: cuántos hay y cuántos siguen fuera de la papelera. */
async function audioFiles(name: string) {
  const [row] = await sql`
    SELECT count(*)::int AS total, count(*) FILTER (WHERE deleted_at IS NULL AND upload_status = 'ready')::int AS live
    FROM files WHERE name = ${`${name}.mp3`}`
  return { total: row!.total as number, live: row!.live as number }
}

/** Intercepta solo el registro del sonido (`POST /api/soundboard/sonidos`), no el descarte ni la lista. */
async function routeRegister(page: Page, handler: (route: Parameters<Parameters<Page['route']>[1]>[0], attempt: number) => Promise<unknown>) {
  let attempt = 0
  await page.route(url => url.pathname === '/api/soundboard/sonidos', (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    return handler(route, ++attempt)
  })
}

describe('Mover a soundboard · traslado completo', () => {
  const short = `Aplauso corto ${runId()}`
  const long = `Fondo largo ${runId()}`

  it('un audio corto con una categoría nueva queda en la carpeta «Soundboard», enlaza a su página y suena desde su tarjeta', async () => {
    await resetCloudyStub()
    const page = await editorPage()
    try {
      await openVideo(page, VIDEOS.short)
      await action(page).click()
      const dialog = dialogOf(page)
      await expect.poll(() => dialog.isVisible()).toBe(true)
      // El nombre llega propuesto del título y nada se pidió todavía al servicio.
      expect(await dialog.getByLabel('Nombre del sonido', { exact: true }).inputValue()).toBe('Alabanza de prueba')
      expect(await dialog.getByText('El video sigue en YouTube: se guarda una copia de su audio en el soundboard.').isVisible()).toBe(true)
      expect((await cloudyStubCalls()).jobsCreated).toBe(0)
      await shot(page, 'dialog-form-desktop')

      await dialog.getByLabel('Nombre del sonido', { exact: true }).fill(short)
      await dialog.getByLabel('Categoría', { exact: true }).fill(CATEGORY)
      await dialog.getByRole('button', { name: 'Mover al soundboard', exact: true }).click()
      await expect.poll(() => doneIn(dialog, short).isVisible(), { timeout: 60_000 }).toBe(true)
      await shot(page, 'dialog-done-desktop')
      expect(await cloudyStubCalls()).toMatchObject({ jobsCreated: 1, formats: ['mp3'] })
      await expect.poll(() => toast(page, doneText(short)).count()).toBe(1)
      // Nada navega solo: la ficha sigue ahí, con el resultado también junto a las acciones.
      expect(new URL(page.url()).pathname).toBe(`/youtube/${VIDEOS.short}`)

      const [row] = await sql`
        SELECT s.id, s.category, s.duration_ms, f.id AS file_id, f.name AS file_name, f.extension, f.category AS file_category, d.system_key, d.parent_id
        FROM sounds s JOIN files f ON f.id = s.file_id JOIN folders d ON d.id = f.folder_id
        WHERE s.name = ${short}`
      expect(row).toMatchObject({ category: CATEGORY, file_name: `${short}.mp3`, extension: 'mp3', file_category: 'audio', system_key: 'soundboard', parent_id: null })
      expect(Number(row!.duration_ms)).toBeGreaterThan(2000)
      expect(Number(row!.duration_ms)).toBeLessThan(4000)
      expect(await soundsNamed(short)).toBe(1)
      // La actividad dice que el audio vino de YouTube y de qué video.
      const [activity] = await sql`SELECT meta FROM activity_log WHERE action = 'file.upload' AND target_label = ${`${short}.mp3`} ORDER BY id DESC LIMIT 1`
      expect(activity!.meta).toMatchObject({ source: 'youtube', videoId: VIDEOS.short, format: 'mp3' })

      const link = openLink(dialog)
      expect(await link.getAttribute('href')).toBe(`/soundboard/${row!.id}`)
      await link.click()
      await page.waitForURL(url => url.pathname === `/soundboard/${row!.id}`)
      await expect.poll(() => page.getByRole('heading', { level: 1 }).textContent()).toBe(short)

      // En el panel aparece bajo su categoría y suena como cualquier otro efecto.
      await page.getByRole('link', { name: 'Volver', exact: true }).click()
      await page.waitForURL(url => url.pathname === '/soundboard')
      await page.getByRole('group', { name: 'Filtrar sonidos' }).getByRole('button', { name: CATEGORY, exact: true }).click()
      await expect.poll(() => card(page, short).isVisible()).toBe(true)
      await card(page, short).getByRole('button', { name: `Reproducir ${short}` }).click()
      await expect.poll(() => page.getByRole('status').filter({ hasText: `Reproduciendo ${short}` }).count(), { timeout: 15_000 }).toBe(1)
    }
    finally {
      await page.close()
    }
  })

  it('una categoría existente escrita con otras mayúsculas se guarda con su ortografía', async () => {
    const page = await editorPage()
    const name = `Otra caja ${runId()}`
    try {
      await openVideo(page, 'sbCaseVid01')
      await action(page).click()
      const dialog = dialogOf(page)
      // La categoría del sonido anterior se ofrece como sugerencia.
      await expect.poll(() => dialog.locator('datalist option').evaluateAll((options, wanted) => options.some(o => (o as HTMLOptionElement).value === wanted), CATEGORY), { timeout: 15_000 }).toBe(true)
      await dialog.getByLabel('Nombre del sonido', { exact: true }).fill(name)
      await dialog.getByLabel('Categoría', { exact: true }).fill(CATEGORY.toUpperCase())
      await dialog.getByRole('button', { name: 'Mover al soundboard', exact: true }).click()
      await expect.poll(() => doneIn(dialog, name).isVisible(), { timeout: 60_000 }).toBe(true)
      const [row] = await sql`SELECT category FROM sounds WHERE name = ${name}`
      expect(row!.category).toBe(CATEGORY)
    }
    finally {
      await page.close()
    }
  })

  it('un audio de 40 s queda como «Largo» y se escucha en su página', async () => {
    const page = await editorPage()
    try {
      await openVideo(page, VIDEOS.long)
      const dialog = await startImport(page, long)
      await expect.poll(() => doneIn(dialog, long).isVisible(), { timeout: 60_000 }).toBe(true)
      const [row] = await sql`SELECT id, duration_ms FROM sounds WHERE name = ${long}`
      expect(Number(row!.duration_ms)).toBeGreaterThan(39_000)

      // Navegación del lado del cliente hasta su página, donde suena transmitido desde el bucket.
      await openLink(dialog).click()
      await page.waitForURL(url => url.pathname === `/soundboard/${row!.id}`)
      await page.getByRole('button', { name: `Reproducir ${long}` }).click()
      await expect.poll(() => page.getByRole('status').filter({ hasText: `Reproduciendo ${long}` }).count(), { timeout: 15_000 }).toBe(1)
      const position = page.getByLabel('Posición', { exact: true })
      await expect.poll(async () => (await position.getAttribute('aria-valuetext'))!.startsWith('0:00'), { timeout: 15_000 }).toBe(false)
      await page.getByRole('button', { name: `Pausar ${long}` }).click()

      await page.getByRole('link', { name: 'Volver', exact: true }).click()
      await page.waitForURL(url => url.pathname === '/soundboard')
      await expect.poll(() => card(page, long).isVisible()).toBe(true)
      expect(await card(page, long).getByText('Largo', { exact: true }).isVisible()).toBe(true)
      expect(await card(page, long).getByRole('button', { name: `Reproducir ${long}` }).count()).toBe(0)
    }
    finally {
      await page.close()
    }
  })

  it('a 360 px y en tema claro: el diálogo cabe, sus controles miden 44 px y el traslado termina', async () => {
    const page = await editorPage(viewports.phone)
    const name = `Desde el teléfono ${runId()}`
    try {
      await page.context().addCookies([{ name: 'cloudy-theme', value: 'cloudy-light', url: E2E_URL }])
      await openVideo(page, 'sbPhoneVid1')
      // Solo con teclado: Enter abre el diálogo.
      await action(page).press('Enter')
      const dialog = dialogOf(page)
      await expect.poll(() => dialog.isVisible()).toBe(true)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      for (const control of [dialog.getByLabel('Nombre del sonido', { exact: true }), dialog.getByLabel('Categoría', { exact: true }), dialog.getByRole('button', { name: 'Mover al soundboard', exact: true })]) {
        expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      }
      await shot(page, 'dialog-form-phone')

      // Con la categoría vacía dice qué cambiar, lleva el foco al campo y no pide nada.
      const before = (await cloudyStubCalls()).jobsCreated
      await dialog.getByLabel('Nombre del sonido', { exact: true }).fill(name)
      await dialog.getByLabel('Categoría', { exact: true }).press('Enter')
      await expect.poll(() => dialog.getByLabel('Categoría', { exact: true }).getAttribute('aria-invalid')).toBe('true')
      expect(await dialog.getByLabel('Categoría', { exact: true }).evaluate(input => input === document.activeElement)).toBe(true)
      expect((await cloudyStubCalls()).jobsCreated).toBe(before)

      await dialog.getByLabel('Categoría', { exact: true }).fill(CATEGORY)
      await dialog.getByLabel('Categoría', { exact: true }).press('Enter')
      await expect.poll(() => doneIn(dialog, name).isVisible(), { timeout: 60_000 }).toBe(true)
      await shot(page, 'dialog-done-phone')
      // Escape cierra el diálogo y el foco vuelve a la acción.
      await page.keyboard.press('Escape')
      await expect.poll(() => dialog.count()).toBe(0)
      await expect.poll(() => action(page).evaluate(button => button === document.activeElement)).toBe(true)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      await shot(page, 'video-done-phone')
      expect(await soundsNamed(name)).toBe(1)
    }
    finally {
      await page.close()
    }
  })
})

describe('Mover a soundboard · lo que no se puede mover', () => {
  it('un video en vivo deja la acción deshabilitada, con el motivo asociado', async () => {
    const page = await editorPage()
    try {
      await openVideo(page, VIDEOS.live)
      expect(await action(page).isDisabled()).toBe(true)
      const reasonId = await action(page).getAttribute('aria-describedby')
      expect(await page.locator(`[id="${reasonId}"]`).textContent()).toContain('Es una transmisión en vivo o un estreno')
    }
    finally {
      await page.close()
    }
  })

  it('si YouTube bloquea el video, el fallo dice la causa del servicio y no se sube nada', async () => {
    const page = await editorPage()
    const name = `Bloqueado ${runId()}`
    try {
      await openVideo(page, VIDEOS.botCheck)
      const dialog = await startImport(page, name)
      await expect.poll(() => dialog.getByRole('alert').filter({ hasText: 'YouTube bloqueó la descarga con su verificación anti-robots.' }).isVisible(), { timeout: 30_000 }).toBe(true)
      expect(await dialog.getByRole('button', { name: 'Reintentar', exact: true }).isVisible()).toBe(true)
      expect(await dialog.getByRole('button', { name: 'Descartar', exact: true }).isVisible()).toBe(true)
      await shot(page, 'dialog-error-desktop')
      expect(await audioFiles(name)).toEqual({ total: 0, live: 0 })
      expect(await soundsNamed(name)).toBe(0)
    }
    finally {
      await page.close()
    }
  })

  it.each([
    ['anuncia 150 MB', VIDEOS.oversize, 'El audio pesa 150 MB y se pueden importar hasta 100 MB.'],
    ['no se puede leer', VIDEOS.unreadable, 'No pudimos leer el audio de este video. Inténtalo de nuevo.'],
  ])('un audio que %s no se sube', async (kind, videoId, message) => {
    const page = await editorPage()
    const name = `Rechazado ${kind} ${runId()}`
    try {
      await openVideo(page, videoId)
      const dialog = await startImport(page, name)
      await expect.poll(() => dialog.getByRole('alert').filter({ hasText: message }).isVisible(), { timeout: 60_000 }).toBe(true)
      expect(await audioFiles(name)).toEqual({ total: 0, live: 0 })
      expect(await soundsNamed(name)).toBe(0)
    }
    finally {
      await page.close()
    }
  })
})

describe('Mover a soundboard · cancelar y navegar', () => {
  it('«Cancelar» mientras se prepara detiene el traslado: ni sonido ni archivo', async () => {
    const page = await editorPage()
    const name = `Cancelado ${runId()}`
    try {
      await openVideo(page, VIDEOS.slow)
      const dialog = await startImport(page, name)
      await expect.poll(() => dialog.getByText('Preparando el audio…').first().isVisible()).toBe(true)
      await shot(page, 'dialog-progress-desktop')
      // También se ve junto a las acciones de la ficha y en la bandeja.
      await expect.poll(() => tray(page).getByRole('list', { name: 'Mover a soundboard' }).getByText(name).isVisible()).toBe(true)
      await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click()
      await expect.poll(() => toast(page, 'Se canceló el traslado al soundboard').count()).toBe(1)
      // Vuelve el formulario y la bandeja se va.
      await expect.poll(() => dialog.getByLabel('Nombre del sonido', { exact: true }).isVisible()).toBe(true)
      await expect.poll(() => tray(page).count()).toBe(0)
      await page.waitForTimeout(1000)
      expect(await audioFiles(name)).toEqual({ total: 0, live: 0 })
      expect(await soundsNamed(name)).toBe(0)
    }
    finally {
      await page.close()
    }
  })

  it('navegar a Archivos a mitad del traslado no lo corta: la bandeja lo muestra y el aviso sale allí', async () => {
    const page = await editorPage()
    const name = `Viajero ${runId()}`
    try {
      await openVideo(page, VIDEOS.slow)
      const dialog = await startImport(page, name)
      await expect.poll(() => dialog.getByText('Preparando el audio…').first().isVisible()).toBe(true)
      // Cerrar el diálogo no cancela.
      await dialog.getByRole('button', { name: 'Cerrar', exact: true }).last().click()
      await expect.poll(() => dialog.count()).toBe(0)
      expect(await page.locator('[data-soundboard-import]').getByText('Preparando el audio…').isVisible()).toBe(true)

      await page.getByRole('navigation').getByRole('link', { name: 'Archivos', exact: true }).first().click()
      await page.waitForURL(url => url.pathname === '/archivos')
      const section = tray(page).getByRole('list', { name: 'Mover a soundboard' })
      await expect.poll(() => section.getByText(name).isVisible()).toBe(true)
      await shot(page, 'tray-archivos-desktop')
      await expect.poll(() => toast(page, doneText(name)).count(), { timeout: 60_000 }).toBe(1)
      expect(new URL(page.url()).pathname).toBe('/archivos')
      const [row] = await sql`SELECT id FROM sounds WHERE name = ${name}`
      expect(await section.getByRole('link', { name: 'Abrir en el soundboard' }).getAttribute('href')).toBe(`/soundboard/${row!.id}`)
    }
    finally {
      await page.close()
    }
  })
})

describe('Mover a soundboard · el registro falla', () => {
  it('con el panel lleno el audio subido se descarta y no se crea ningún sonido', async () => {
    const page = await editorPage()
    const name = `Sin lugar ${runId()}`
    try {
      await routeRegister(page, route => route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({ statusCode: 409, statusMessage: 'Conflict', message: SOUNDBOARD_MESSAGES.soundboardFull, data: { code: 'soundboard_full' } }),
      }))
      await openVideo(page, 'sbFullVid01')
      const dialog = await startImport(page, name)
      await expect.poll(() => dialog.getByRole('alert').filter({ hasText: SOUNDBOARD_MESSAGES.soundboardFull }).isVisible(), { timeout: 60_000 }).toBe(true)
      // El audio llegó a subirse, pero va a la papelera por la regla de descarte del panel.
      await expect.poll(() => audioFiles(name), { timeout: 15_000 }).toEqual({ total: 1, live: 0 })
      expect(await soundsNamed(name)).toBe(0)
    }
    finally {
      await page.close()
    }
  })

  it('respuesta perdida y «Reintentar»: un solo sonido, sin otro trabajo ni otra subida', async () => {
    await resetCloudyStub()
    const page = await editorPage()
    const name = `Perdido y hallado ${runId()}`
    try {
      // El servidor guarda el sonido, pero el navegador recibe un 504.
      await routeRegister(page, async (route, attempt) => {
        if (attempt > 1) return route.fallback()
        await route.fetch()
        return route.fulfill({ status: 504, contentType: 'application/json', body: JSON.stringify({ statusCode: 504, message: 'Gateway Timeout' }) })
      })
      await openVideo(page, 'sbLostVid01')
      const dialog = await startImport(page, name)
      await expect.poll(() => dialog.getByRole('alert').filter({ hasText: 'Se subió el audio, pero no pudimos guardarlo en el panel.' }).isVisible(), { timeout: 60_000 }).toBe(true)
      expect(await soundsNamed(name)).toBe(1)

      await dialog.getByRole('button', { name: 'Reintentar', exact: true }).click()
      await expect.poll(() => doneIn(dialog, name).isVisible(), { timeout: 30_000 }).toBe(true)
      expect(await soundsNamed(name)).toBe(1)
      expect(await audioFiles(name)).toEqual({ total: 1, live: 1 })
      expect((await cloudyStubCalls()).jobsCreated).toBe(1)
      const [row] = await sql`SELECT id FROM sounds WHERE name = ${name}`
      expect(await openLink(dialog).getAttribute('href')).toBe(`/soundboard/${row!.id}`)
    }
    finally {
      await page.close()
    }
  })

  it('respuesta perdida y «Descartar»: el sonido se conserva y se avisa que sí se había guardado', async () => {
    const page = await editorPage()
    const name = `Perdido y soltado ${runId()}`
    try {
      await routeRegister(page, async (route) => {
        await route.fetch()
        return route.fulfill({ status: 504, contentType: 'application/json', body: JSON.stringify({ statusCode: 504, message: 'Gateway Timeout' }) })
      })
      await openVideo(page, 'sbDropVid01')
      const dialog = await startImport(page, name)
      await expect.poll(() => dialog.getByRole('alert').filter({ hasText: 'Se subió el audio, pero no pudimos guardarlo en el panel.' }).isVisible(), { timeout: 60_000 }).toBe(true)

      await dialog.getByRole('button', { name: 'Descartar', exact: true }).click()
      await expect.poll(() => toast(page, `«${name}» sí se había guardado: ya está en el panel.`).count(), { timeout: 15_000 }).toBe(1)
      expect(await soundsNamed(name)).toBe(1)
      expect(await audioFiles(name)).toEqual({ total: 1, live: 1 })
    }
    finally {
      await page.close()
    }
  })
})

describe('Mover a soundboard · rutas protegidas', () => {
  const guarded: [string, string][] = [['POST', '/api/soundboard/carpeta'], ['POST', '/api/soundboard/sonidos'], ['POST', '/api/soundboard/sonidos/descartar']]

  it('sin sesión, la ficha lleva a login y nada del traslado responde', async () => {
    const page = await createPage()
    try {
      await page.goto(`${E2E_URL}/youtube/${VIDEOS.short}`)
      await page.waitForURL(url => url.pathname === '/login')
      expect(new URL(page.url()).searchParams.get('redirect')).toBe(`/youtube/${VIDEOS.short}`)
    }
    finally {
      await page.close()
    }
    for (const [method, path] of guarded) {
      expect((await fetch(`${E2E_URL}${path}`, { method, headers: { 'origin': E2E_URL, 'content-type': 'application/json' }, body: '{}' })).status, path).toBe(401)
    }
  })

  it('una cuenta pendiente va a /pendiente y no puede empezar un traslado', async () => {
    const creds = { name: 'E2E yt sound pending', email: email('yt-sound-pending') }
    const cookie = await ensureAccount(creds)
    await setProfile(creds.email, { status: 'pending', role: null })
    const page = await createPage()
    try {
      await login(page, creds)
      await page.goto(`${E2E_URL}/youtube/${VIDEOS.short}`)
      await page.waitForURL(url => url.pathname === '/pendiente')
    }
    finally {
      await page.close()
    }
    for (const [method, path] of guarded) {
      expect((await fetch(`${E2E_URL}${path}`, { method, headers: { cookie, 'origin': E2E_URL, 'content-type': 'application/json' }, body: '{}' })).status, path).toBe(403)
    }
  })
})
