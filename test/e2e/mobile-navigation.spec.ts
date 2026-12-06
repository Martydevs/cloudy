// Navegación móvil (cambio `mobile-bottom-navigation`): bajo `lg` «Abrir menú» y la búsqueda flotan abajo en una barra
// redondeada; las bandejas (YouTube, Canciones) y las barras de selección se apilan encima, sin taparse; desde `lg` todo
// sigue como estaba (barra superior, menú lateral, bandejas en la esquina).
import { createPage, setup } from '@nuxt/test-utils/e2e'
import type { Locator, Page } from 'playwright-core'
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { E2E_URL, email, profileUserId, routeYoutubeEmbed, routeYoutubeThumbnails, runId, seedFolder, signedInAs, testSql, viewports, waitForHydration } from './setup/fixtures'

await setup({ host: E2E_URL, browser: true })

const sql = testSql()
const EDITOR = 'nav-editor'
const ADMIN = 'nav-admin'
const FOLDER = `Navegación ${runId()}`

type Box = { x: number, y: number, width: number, height: number }
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
const bottomOf = (box: Box) => box.y + box.height

/** Una sola sesión por rol en todo el archivo (`signedInAs` reutiliza sus cookies). */
async function pageAs(role: 'admin' | 'editor', label: string, viewport: { width: number, height: number } = viewports.phone): Promise<Page> {
  const page = await createPage(undefined, { viewport })
  await signedInAs(page, role, label)
  await routeYoutubeThumbnails(page)
  await routeYoutubeEmbed(page)
  return page
}

/** Navegación en el cliente, sin recargar: las bandejas viven en el estado de la app. */
async function push(page: Page, path: string) {
  await page.evaluate((to) => {
    const app = (document.querySelector('#__nuxt') as unknown as { __vue_app__: { config: { globalProperties: { $router: { push: (to: string) => Promise<unknown> } } } } }).__vue_app__
    return app.config.globalProperties.$router.push(to)
  }, path)
  await page.waitForURL(url => url.pathname === path)
}

const bar = (page: Page) => page.locator('header').filter({ has: page.getByRole('search') })
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const box = async (locator: Locator): Promise<Box> => {
  const found = await locator.boundingBox()
  if (!found) throw new Error('El elemento no está en pantalla')
  return found
}

describe('barra flotante bajo lg', () => {
  it('a 360 px «Abrir menú» y la búsqueda van juntos en una barra redondeada abajo, que sigue ahí al desplazarse y no tapa el final del contenido', async () => {
    const page = await pageAs('editor', EDITOR)
    await page.goto(`${E2E_URL}/archivos`)
    await waitForHydration(page)

    const header = bar(page)
    const menu = page.getByRole('button', { name: 'Abrir menú' })
    const search = page.getByRole('combobox', { name: 'Buscar' })
    expect(await menu.count()).toBe(1)
    expect(await search.count()).toBe(1)

    const before = await box(header)
    // Flota: separada de los bordes, pegada abajo y con esquinas redondeadas; arriba no queda ninguna barra.
    expect(before.x).toBeGreaterThan(0)
    expect(before.x + before.width).toBeLessThan(viewports.phone.width)
    expect(bottomOf(before)).toBeLessThan(viewports.phone.height)
    expect(bottomOf(before)).toBeGreaterThan(viewports.phone.height - 40)
    expect(before.y).toBeGreaterThan(viewports.phone.height / 2)
    expect(await header.evaluate(el => Number.parseFloat(getComputedStyle(el).borderTopLeftRadius))).toBeGreaterThan(0)
    for (const control of [menu, page.locator('label.input').filter({ has: search })]) expect((await box(control)).height).toBeGreaterThanOrEqual(44)
    expect(await overflow(page)).toBeLessThanOrEqual(0)

    // Al llegar al final del contenido la barra no se movió y lo último de la página queda libre por encima de ella.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const after = await box(header)
    expect(Math.round(after.y)).toBe(Math.round(before.y))
    const contentEnd = await page.evaluate(() => {
      const main = document.querySelector('main')!
      return main.getBoundingClientRect().bottom - Number.parseFloat(getComputedStyle(main).paddingBottom)
    })
    expect(contentEnd).toBeLessThanOrEqual(after.y)

    // El alto publicado es el que la barra ocupa desde el borde inferior (`--mobile-nav-h` le suma la barra anclada de una
    // página, como la del Soundboard; aquí no hay).
    const published = await page.evaluate(() => Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--mobile-bar-h')))
    expect(Math.abs(published - (viewports.phone.height - after.y))).toBeLessThanOrEqual(1)
    await page.close()
  })

  it('la búsqueda de la barra lleva a Archivos filtrado y «/» la enfoca', async () => {
    const page = await pageAs('editor', EDITOR)
    const search = page.getByRole('combobox', { name: 'Buscar' })
    await page.keyboard.press('/')
    await expect.poll(() => search.evaluate(el => el === document.activeElement)).toBe(true)
    // Con el campo enfocado sigue a la vista.
    const focused = await box(search)
    expect(focused.y).toBeGreaterThanOrEqual(0)
    expect(bottomOf(focused)).toBeLessThanOrEqual(viewports.phone.height)

    await search.fill('  domingo ')
    await search.press('Enter')
    await page.waitForURL(url => url.pathname === '/archivos' && url.searchParams.get('q') === 'domingo')
    await expect.poll(() => search.inputValue()).toBe('domingo')
    expect(await overflow(page)).toBeLessThanOrEqual(0)
    await page.close()
  })

  it('/calendario: la misma barra abajo, sin barra arriba, y la caja del calendario cabe por encima de ella', async () => {
    const page = await pageAs('editor', EDITOR)
    await page.goto(`${E2E_URL}/calendario`)
    await waitForHydration(page)
    const header = await box(bar(page))
    expect(header.y).toBeGreaterThan(viewports.phone.height / 2)

    const calendar = page.locator('main section').last()
    await expect.poll(() => calendar.isVisible()).toBe(true)
    // La caja mide, como mucho, el alto que deja la barra; al final de la página queda entera por encima de ella.
    expect((await box(calendar)).height).toBeLessThanOrEqual(header.y)
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await expect.poll(async () => bottomOf(await box(calendar))).toBeLessThanOrEqual(header.y)
    expect(await overflow(page)).toBeLessThanOrEqual(0)
    await page.close()
  })

  it('a 1280 px la barra es la superior de siempre: sin barra flotante ni «Abrir menú»', async () => {
    const page = await pageAs('editor', EDITOR, viewports.desktop)
    const header = await box(bar(page))
    expect(header.y).toBe(0)
    expect(header.height).toBe(64)
    expect(await page.getByRole('button', { name: 'Abrir menú' }).isVisible()).toBe(false)
    expect(await page.getByRole('navigation', { name: 'Secciones' }).isVisible()).toBe(true)
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--mobile-nav-h').trim())).toBe('0px')
    await page.close()
  })
})

describe('apilado inferior con bandejas y barra de selección', () => {
  it('con las dos bandejas abiertas y una selección en Archivos: barra, bandeja de YouTube, bandeja de Canciones y barra de selección, en ese orden y sin taparse (360, 800 y 360 × 560 px); a 1280 px como antes', async () => {
    const page = await pageAs('editor', EDITOR)
    const owner = await profileUserId(email(EDITOR))
    await seedFolder(FOLDER, owner)
    const [song] = await sql`INSERT INTO songs (source_url, title, artist, lyrics)
      VALUES (${`https://letras.com/e2e/navegacion-${runId()}`}, ${`Navegación ${runId()}`}, 'Cloudy', ${JSON.stringify([['Primera línea', 'Segunda línea']])}::jsonb)
      RETURNING id` as { id: string }[]

    // Bandeja de YouTube: una descarga.
    await page.goto(`${E2E_URL}/youtube/okShortVid1`)
    await waitForHydration(page)
    await expect.poll(() => page.getByRole('heading', { name: 'Alabanza de prueba' }).isVisible()).toBe(true)
    const audio = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Descargar' }).click()
    await page.getByRole('menuitemradio', { name: 'Audio MP3' }).click()
    await audio
    // Por su lista aunque esté oculta (`v-show`): al ocultar la bandeja, `getByRole` dejaría de encontrarla.
    const youtubeTray = page.locator('section', { has: page.locator('ul[aria-label="Trabajos de descarga"]') })
    await expect.poll(() => youtubeTray.isVisible()).toBe(true)

    // Bandeja de Canciones: una presentación. Se navega en el cliente para no perder la primera bandeja.
    await push(page, `/canciones/${song!.id}`)
    const generate = page.getByRole('button', { name: 'Generar presentación' })
    await expect.poll(() => generate.isEnabled()).toBe(true)
    const pptx = page.waitForEvent('download')
    await generate.click()
    await pptx
    const songTray = page.locator('section', { has: page.locator('ul[aria-label="Presentaciones de canciones"]') })
    await expect.poll(() => songTray.isVisible()).toBe(true)

    await push(page, '/archivos')
    await page.getByLabel(`Seleccionar la carpeta ${FOLDER}`).check()
    const selection = page.getByRole('region', { name: 'Selección' })
    await expect.poll(() => selection.isVisible()).toBe(true)
    const header = bar(page)
    const layers = [header, youtubeTray, songTray, selection]
    const names = ['la barra', 'la bandeja de YouTube', 'la bandeja de Canciones', 'la barra de selección']

    /** De abajo arriba, cada capa termina donde empieza la anterior (o antes) y ninguna se sale por los lados. */
    const stacked = async () => {
      const boxes = await Promise.all(layers.map(layer => layer.boundingBox()))
      if (boxes.some(found => !found)) return 'falta una capa'
      for (let i = 1; i < boxes.length; i++) {
        if (bottomOf(boxes[i]!) > boxes[i - 1]!.y) return `${names[i]} no queda encima de ${names[i - 1]}`
        if (overlaps(boxes[i]!, boxes[i - 1]!)) return `${names[i]} tapa ${names[i - 1]}`
      }
      return 'ok'
    }
    /** Lo que se pulsa en el centro de un control es ese control: no hay otra capa encima. */
    const onTop = (control: Locator) => control.evaluate((el) => {
      const rect = el.getBoundingClientRect()
      return rect.top >= 0 && el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
    })
    const clear = selection.getByRole('button', { name: 'Limpiar' })
    const trash = selection.getByRole('button', { name: 'Enviar a la papelera' })

    try {
      for (const width of [360, 800]) {
        await page.setViewportSize({ width, height: viewports.phone.height })
        await expect.poll(stacked, { message: `${width} px` }).toBe('ok')
        const [headerBox, selectionBox] = await Promise.all([box(header), box(selection)])
        expect(bottomOf(headerBox), `${width} px: la barra se sale por abajo`).toBeLessThanOrEqual(viewports.phone.height)
        expect(selectionBox.y, `${width} px: la barra de selección se sale por arriba`).toBeGreaterThanOrEqual(0)
        for (const control of [clear, trash, page.getByRole('button', { name: 'Abrir menú' }), youtubeTray.getByRole('button', { name: 'Ocultar descargas' }), songTray.getByRole('button', { name: 'Ocultar presentaciones' })]) {
          expect(await onTop(control), `${width} px: un control queda debajo de otra capa`).toBe(true)
        }
        expect(await overflow(page), `${width} px: scroll horizontal`).toBeLessThanOrEqual(0)
      }

      // Pantalla corta: la barra sigue entera y, al ocultar las bandejas, todo lo de la selección queda al alcance.
      await page.setViewportSize({ width: 360, height: 560 })
      await expect.poll(stacked, { message: '360 × 560' }).toBe('ok')
      const shortHeader = await box(header)
      expect(shortHeader.y).toBeGreaterThanOrEqual(0)
      expect(bottomOf(shortHeader)).toBeLessThanOrEqual(560)
      await youtubeTray.getByRole('button', { name: 'Ocultar descargas' }).click()
      await songTray.getByRole('button', { name: 'Ocultar presentaciones' }).click()
      await expect.poll(stacked, { message: '360 × 560 con las bandejas ocultas' }).toBe('ok')
      await expect.poll(async () => (await box(selection)).y, { message: '360 × 560: la barra de selección se sale por arriba' }).toBeGreaterThanOrEqual(0)
      for (const control of [clear, trash, youtubeTray.getByRole('button', { name: 'Mostrar descargas' }), songTray.getByRole('button', { name: 'Mostrar presentaciones' })]) {
        expect(await onTop(control), '360 × 560: un control queda debajo de otra capa').toBe(true)
      }
      await youtubeTray.getByRole('button', { name: 'Mostrar descargas' }).click()
      await songTray.getByRole('button', { name: 'Mostrar presentaciones' }).click()

      // Escritorio: las bandejas en la esquina inferior derecha (16 px de margen), apiladas, y la barra de selección
      // como tarjeta a su izquierda, a la misma altura que la primera.
      await page.setViewportSize(viewports.desktop)
      await expect.poll(async () => Math.round(bottomOf(await box(youtubeTray)))).toBe(viewports.desktop.height - 16)
      const [youtubeBox, songBox, selectionBox, headerBox] = await Promise.all([box(youtubeTray), box(songTray), box(selection), box(header)])
      expect(headerBox.y).toBe(0)
      expect(Math.round(youtubeBox.x + youtubeBox.width)).toBe(viewports.desktop.width - 16)
      expect(Math.round(youtubeBox.width)).toBe(384)
      expect(Math.round(songBox.x + songBox.width)).toBe(viewports.desktop.width - 16)
      expect(Math.round(youtubeBox.y - bottomOf(songBox))).toBe(16)
      expect(Math.round(bottomOf(selectionBox))).toBe(viewports.desktop.height - 16)
      expect(selectionBox.x + selectionBox.width).toBeLessThanOrEqual(youtubeBox.x)
      expect(overlaps(selectionBox, youtubeBox) || overlaps(selectionBox, songBox)).toBe(false)
    }
    finally {
      await page.setViewportSize(viewports.phone)
    }
    await page.close()
  })
})

describe('menú móvil en la hoja inferior', () => {
  const sheet = (page: Page) => page.getByRole('dialog', { name: 'Menú' })
  const trigger = (page: Page) => page.getByRole('button', { name: 'Abrir menú' })
  const sections = (page: Page) => sheet(page).getByRole('navigation', { name: 'Secciones' })
  const focused = (page: Page) => page.evaluate(() => {
    const el = document.activeElement
    return el instanceof HTMLElement ? `${el.tagName.toLowerCase()} ${el.getAttribute('aria-label') ?? el.textContent?.trim()}` : 'none'
  })
  /** La página de detrás no se desplaza con un diálogo modal abierto (regla de daisyUI sobre `:root`). */
  const pageLocked = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).overflowY === 'hidden')

  async function openMenu(page: Page) {
    await trigger(page).click()
    await expect.poll(() => sections(page).isVisible()).toBe(true)
  }
  const closedMenu = (page: Page) => expect.poll(() => sheet(page).isVisible()).toBe(false)

  it('editor a 360 px: cerrado al cargar; se abre desde abajo con las secciones de su rol y la activa marcada, y se cierra por todas las vías devolviendo el foco', async () => {
    const page = await pageAs('editor', EDITOR)
    await page.goto(`${E2E_URL}/archivos`)
    await waitForHydration(page)

    expect(await sheet(page).isVisible()).toBe(false)
    expect(await trigger(page).getAttribute('aria-expanded')).toBe('false')
    expect(await pageLocked(page)).toBe(false)

    await openMenu(page)
    expect(await trigger(page).getAttribute('aria-expanded')).toBe('true')
    expect(await pageLocked(page)).toBe(true)
    // Sube desde abajo: termina pegada al borde inferior, a todo el ancho, y deja ver el fondo oscurecido arriba.
    await expect.poll(async () => {
      const found = await sheet(page).locator('.modal-box').boundingBox()
      return found ? Math.round(found.y + found.height) : 0
    }).toBe(viewports.phone.height)
    const panel = await box(sheet(page).locator('.modal-box'))
    expect(panel.y).toBeGreaterThan(0)
    // Todo el ancho disponible: la hoja ocupa su diálogo de lado a lado. Con la página desplazable daisyUI reserva el canal
    // de la barra de desplazamiento mientras el modal está abierto (`scrollbar-gutter: stable`: 15 px en Chromium de
    // escritorio, 0 en teléfonos, con barras superpuestas), y `clientWidth` no lo refleja: se compara con el diálogo.
    const dialog = await sheet(page).evaluate(el => el.getBoundingClientRect().width)
    expect(Math.round(panel.width)).toBe(Math.round(dialog))
    expect(dialog).toBeGreaterThanOrEqual(viewports.phone.width - 16)
    expect(await overflow(page)).toBeLessThanOrEqual(0)

    // Secciones del rol, con su alto táctil, y solo la actual marcada.
    const links = sections(page).getByRole('link')
    const names = (await links.allInnerTexts()).map(name => name.trim())
    expect(names).toEqual(expect.arrayContaining(['Inicio', 'Archivos', 'Solicitudes', 'Peticiones', 'Calendario', 'Papelera', 'YouTube', 'Canciones']))
    expect(names.join(' ')).not.toMatch(/Usuarios|Actividad/)
    for (const link of await links.all()) expect((await box(link)).height).toBeGreaterThanOrEqual(44)
    expect(await sections(page).locator('[aria-current="page"]').allInnerTexts()).toEqual(['Archivos'])

    // Foco: empieza en el primer enlace y Tab no sale de la hoja.
    await expect.poll(() => focused(page)).toBe('a Inicio')
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press('Tab')
      // El diálogo modal deja inerte la página: el foco recorre la hoja y, como mucho, sale a la interfaz del navegador
      // (`body`) antes de volver a entrar; nunca cae en un control de la página de detrás.
      expect(await page.evaluate(() => {
        const active = document.activeElement
        return !active || active === document.body || !!active.closest('dialog[open]')
      }), `Tab ${i + 1} llegó a la página de detrás`).toBe(true)
    }

    // Esc.
    await page.keyboard.press('Escape')
    await closedMenu(page)
    await expect.poll(() => focused(page)).toBe('button Abrir menú')
    expect(await trigger(page).getAttribute('aria-expanded')).toBe('false')
    expect(await pageLocked(page)).toBe(false)

    // «Cerrar menú».
    await openMenu(page)
    await sheet(page).getByRole('button', { name: 'Cerrar menú' }).click()
    await closedMenu(page)
    await expect.poll(() => focused(page)).toBe('button Abrir menú')

    // El fondo oscurecido.
    await openMenu(page)
    await page.mouse.click(180, 20)
    await closedMenu(page)

    // Abrir y cerrar seguido, sin esperar a que termine de bajar: acaba cerrado, con la página libre, y vuelve a abrir.
    for (let i = 0; i < 5; i++) {
      await trigger(page).click()
      await page.keyboard.press('Escape')
    }
    await closedMenu(page)
    expect(await pageLocked(page)).toBe(false)
    expect(await trigger(page).getAttribute('aria-expanded')).toBe('false')

    // Elegir una sección navega y cierra la hoja.
    await openMenu(page)
    await sections(page).getByRole('link', { name: 'Calendario' }).click()
    await page.waitForURL(url => url.pathname === '/calendario')
    await closedMenu(page)
    await openMenu(page)
    expect(await sections(page).locator('[aria-current="page"]').allInnerTexts()).toEqual(['Calendario'])
    await page.keyboard.press('Escape')
    await closedMenu(page)
    await page.close()
  })

  it('con movimiento reducido aparece y desaparece en el acto, con el mismo foco', async () => {
    const page = await pageAs('editor', EDITOR)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openMenu(page)
    await expect.poll(() => focused(page)).toBe('a Inicio')
    // La caja no lleva transición de subida ni de bajada.
    expect(await sheet(page).locator('.modal-box').evaluate(el => getComputedStyle(el).transitionProperty)).toBe('none')
    await page.keyboard.press('Escape')
    // Sin transición no hay nada que esperar: el diálogo se cierra en el acto, sin pasar por la fase de bajada.
    expect(await page.evaluate(() => {
      const dialog = document.querySelector<HTMLDialogElement>('dialog#app-mobile-menu')!
      return { open: dialog.open, phase: dialog.dataset.phase }
    })).toEqual({ open: false, phase: 'closed' })
    await closedMenu(page)
    await expect.poll(() => focused(page)).toBe('button Abrir menú')
    await page.close()
  })

  it('pantalla corta (360 × 480): la hoja cabe, su contenido se desplaza por dentro y «Cerrar menú» sigue a mano', async () => {
    const page = await pageAs('editor', EDITOR, { width: 360, height: 480 })
    await openMenu(page)
    const panel = sheet(page).locator('.modal-box')
    await expect.poll(async () => Math.round(bottomOf(await box(panel)))).toBe(480)
    expect((await box(panel)).y).toBeGreaterThanOrEqual(0)
    const close = await box(sheet(page).getByRole('button', { name: 'Cerrar menú' }))
    expect(close.y).toBeGreaterThanOrEqual(0)
    expect(bottomOf(close)).toBeLessThanOrEqual(480)

    const logout = sheet(page).getByRole('button', { name: 'Cerrar sesión' })
    await logout.scrollIntoViewIfNeeded()
    const logoutBox = await box(logout)
    expect(logoutBox.y).toBeGreaterThanOrEqual(0)
    expect(bottomOf(logoutBox)).toBeLessThanOrEqual(480)
    // «Cerrar menú» no se fue con el desplazamiento.
    expect(Math.round((await box(sheet(page).getByRole('button', { name: 'Cerrar menú' }))).y)).toBe(Math.round(close.y))
    expect(await overflow(page)).toBeLessThanOrEqual(0)
    await page.close()
  })

  it('al pasar a escritorio con la hoja abierta se cierra y el foco queda en algo visible; volver a 360 px no la reabre', async () => {
    const page = await pageAs('editor', EDITOR)
    await openMenu(page)
    await page.setViewportSize(viewports.desktop)
    await closedMenu(page)
    expect(await pageLocked(page)).toBe(false)
    expect(await trigger(page).isVisible()).toBe(false)
    expect(await page.getByRole('navigation', { name: 'Secciones' }).isVisible()).toBe(true)
    expect((await box(bar(page))).y).toBe(0)
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('contenido')

    await page.setViewportSize(viewports.phone)
    await expect.poll(() => trigger(page).isVisible()).toBe(true)
    expect(await sheet(page).isVisible()).toBe(false)
    expect(await trigger(page).getAttribute('aria-expanded')).toBe('false')
    await page.close()
  })

  it('admin: ve Usuarios y Actividad con los contadores del pulso; un aviso que llega con la hoja abierta queda encima y sigue ahí al cerrarla', async () => {
    const page = await pageAs('admin', ADMIN)
    const pulse = () => page.request.get(`${E2E_URL}/api/realtime/pulse`).then(res => res.json() as Promise<{ pendingCount: number, pendingUsers: number }>)

    // Una cuenta por aprobar y, ya con la hoja abierta, un envío de invitado listo para revisar (el pulso lo anuncia).
    const pendingUser = `nav-pendiente-${runId()}`
    await sql`INSERT INTO profiles (user_id, email, name, status) VALUES (${pendingUser}, ${`${pendingUser}@e2e.test`}, 'Pendiente de navegación', 'pending')
      ON CONFLICT DO NOTHING`
    await page.reload()
    await waitForHydration(page)
    await openMenu(page)
    const names = (await sections(page).getByRole('link').allInnerTexts()).join(' ')
    expect(names).toContain('Usuarios')
    expect(names).toContain('Actividad')

    const sender = `Invitada ${randomUUID().slice(0, 8)}`
    const now = new Date().toISOString()
    const [submission] = await sql`INSERT INTO guest_submissions (sender_name, status, sender_key, created_at, completed_at)
      VALUES (${sender}, 'pending', ${`e2e-${runId()}`}, ${now}, ${now}) RETURNING id` as { id: string }[]
    await sql`INSERT INTO guest_submission_files (submission_id, original_name, extension, mime_type, category, size_bytes, storage_key, upload_status)
      VALUES (${submission!.id}, 'nota.jpg', 'jpg', 'image/jpeg', 'image', 1024, ${`e2e/${runId()}/nav-${randomUUID()}.jpg`}, 'ready')`
    try {
      // El aviso se pinta dentro del diálogo (capa superior): lo que hay en su centro es el propio aviso.
      const toast = () => page.evaluate((text) => {
        const alert = [...document.querySelectorAll('[data-toast-region] .alert')].find(el => el.textContent?.includes(text))
        if (!alert) return null
        const rect = alert.getBoundingClientRect()
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
        return { onTop: !!hit && alert.contains(hit), inDialog: !!alert.closest('dialog[open]'), regions: document.querySelectorAll('[data-toast-region]').length }
      }, sender)
      await expect.poll(toast, { timeout: 20000 }).toEqual({ onTop: true, inDialog: true, regions: 1 })

      // Los contadores del menú son los del pulso (los mismos que muestra el menú lateral en escritorio).
      const counts = await pulse()
      expect(counts.pendingCount).toBeGreaterThan(0)
      expect(counts.pendingUsers).toBeGreaterThan(0)
      const badge = (name: string) => sections(page).getByRole('link', { name }).locator('.badge').innerText()
      await expect.poll(() => badge('Solicitudes')).toBe(String(counts.pendingCount))
      await expect.poll(() => badge('Usuarios')).toBe(String(counts.pendingUsers))
      expect(await sections(page).getByRole('link', { name: `Solicitudes, ${counts.pendingCount} pendiente` }).count()).toBe(1)

      // Al cerrar la hoja el aviso sigue a la vista, ya fuera del diálogo.
      await page.keyboard.press('Escape')
      await closedMenu(page)
      await expect.poll(toast).toEqual({ onTop: true, inDialog: false, regions: 1 })
    }
    finally {
      // El envío de prueba no tiene foto en el bucket: se saca de la cola para no dejarlo a las demás pruebas.
      await sql`UPDATE guest_submissions SET status = 'rejected', reviewed_at = now() WHERE id = ${submission!.id}`
      await sql`UPDATE profiles SET status = 'removed' WHERE user_id = ${pendingUser}`
    }
    await page.close()
  })

  it('con las bandejas abiertas la hoja se abre por encima de todo y, al cerrarla, la pila inferior sigue en su sitio', async () => {
    const page = await pageAs('editor', EDITOR)
    await page.goto(`${E2E_URL}/youtube/okShortVid1`)
    await waitForHydration(page)
    await expect.poll(() => page.getByRole('heading', { name: 'Alabanza de prueba' }).isVisible()).toBe(true)
    const audio = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Descargar' }).click()
    await page.getByRole('menuitemradio', { name: 'Audio MP3' }).click()
    await audio
    const tray = page.locator('section').filter({ has: page.getByRole('list', { name: 'Trabajos de descarga' }) })
    await expect.poll(() => tray.isVisible()).toBe(true)
    const before = await box(tray)

    await openMenu(page)
    // La bandeja queda debajo del diálogo: en su centro manda la hoja o su fondo.
    expect(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('dialog[open]'), { x: before.x + before.width / 2, y: before.y + 10 })).toBe(true)
    // Navegar desde la hoja conserva la bandeja (vive en el estado de la app).
    await sections(page).getByRole('link', { name: 'Archivos' }).click()
    await page.waitForURL(url => url.pathname === '/archivos')
    await closedMenu(page)
    await expect.poll(() => tray.isVisible()).toBe(true)
    const headerBox = await box(bar(page))
    expect(bottomOf(await box(tray))).toBeLessThanOrEqual(headerBox.y)
    await page.close()
  })

  it('cuenta en la hoja: el tema cambia sin cerrarla, «Mi perfil» navega y «Cerrar sesión» termina la sesión', async () => {
    // Cuenta propia: cerrar la sesión no deja sin cookies a las demás pruebas del archivo.
    const page = await pageAs('editor', 'nav-salida')
    await openMenu(page)
    const account = sheet(page).getByRole('region', { name: 'Cuenta' })
    expect(await account.innerText()).toContain(email('nav-salida'))
    for (const control of [account.getByRole('link', { name: 'Mi perfil' }), account.getByRole('button', { name: /^Cambiar a tema/ }), account.getByRole('button', { name: 'Cerrar sesión' })]) {
      expect((await box(control)).height).toBeGreaterThanOrEqual(44)
    }

    const theme = await page.locator('html').getAttribute('data-theme')
    await account.getByRole('button', { name: /^Cambiar a tema/ }).click()
    await expect.poll(() => page.locator('html').getAttribute('data-theme')).not.toBe(theme)
    expect(await sheet(page).isVisible()).toBe(true)
    await account.getByRole('button', { name: /^Cambiar a tema/ }).click()
    await expect.poll(() => page.locator('html').getAttribute('data-theme')).toBe(theme)

    await account.getByRole('link', { name: 'Mi perfil' }).click()
    await page.waitForURL(url => url.pathname === '/perfil')
    await closedMenu(page)

    await openMenu(page)
    await sheet(page).getByRole('button', { name: 'Cerrar sesión' }).click()
    await page.waitForURL(url => url.pathname === '/login')
    expect((await page.request.get(`${E2E_URL}/api/me`)).status()).toBe(401)
    await page.close()
  })
})
