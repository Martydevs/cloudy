// US5 / US9 — Dashboard responsivo y tema oscuro/claro sin parpadeo. T151: recorrido de todas las
// rutas a 360 px y 1280 px en `cloudy` y `cloudy-light`, sin scroll horizontal, con objetivos
// táctiles ≥ 44 px en teléfono, foco visible al tabular y sin errores de consola.
import { randomUUID } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createPage, setup } from '@nuxt/test-utils/e2e'
import type { BrowserContext, Locator, Page } from 'playwright-core'
import { afterAll, describe, expect, it } from 'vitest'
import { ALLOWED_TYPES, getExtension } from '../../shared/constants/files'
import { E2E_URL, email, ensureAccount, fixture, login, profileUserId, routeYoutubeEmbed, routeYoutubeThumbnails, runId, seedFolder, setProfile, signedInAs, testSql, viewports, waitForHydration } from './setup/fixtures'

await setup({ host: E2E_URL, browser: true })

describe('US5 · dashboard responsivo', () => {
  it('a 360 px no hay scroll horizontal y el menú se abre y se cierra', async () => {
    const page = await createPage(undefined, { viewport: viewports.phone })
    await signedInAs(page, 'editor', 'shell-phone')

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)

    // Bajo `lg` el menú es una hoja inferior (un `<dialog>` modal) con las secciones del rol.
    const sidebar = page.getByRole('dialog', { name: 'Menú' }).getByRole('navigation', { name: 'Secciones' })
    await page.getByRole('button', { name: 'Abrir menú' }).click()
    await expect.poll(() => sidebar.isVisible()).toBe(true)
    expect(await page.getByRole('link', { name: 'Usuarios' }).count()).toBe(0)

    // Teclado (T162, defecto 5): al abrirse, el foco va al primer enlace del menú. Esc lo devuelve a quien lo abrió.
    const focused = () => page.evaluate(() => {
      const el = document.activeElement
      return el instanceof HTMLElement ? `${el.tagName.toLowerCase()} ${el.getAttribute('aria-label') ?? el.textContent?.trim()}` : 'none'
    })
    await expect.poll(focused).toBe('a Inicio')
    // La página de detrás queda fuera de alcance: lo que hay bajo el puntero, arriba de la pantalla, es el diálogo.
    const behind = () => page.evaluate(() => !!document.elementFromPoint(180, 40)?.closest('dialog[open]'))
    expect(await behind()).toBe(true)
    await page.keyboard.press('Escape')
    await expect.poll(() => sidebar.isVisible()).toBe(false)
    await expect.poll(focused).toBe('button Abrir menú')
    expect(await behind()).toBe(false)
    await page.getByRole('button', { name: 'Abrir menú' }).click()
    await expect.poll(() => sidebar.isVisible()).toBe(true)

    // Elegir una sección cierra el panel.
    await sidebar.getByRole('link', { name: 'Archivos' }).click()
    await page.waitForURL(url => url.pathname === '/archivos')
    await expect.poll(() => sidebar.isVisible()).toBe(false)

    // Esc lo cierra.
    await page.getByRole('button', { name: 'Abrir menú' }).click()
    await expect.poll(() => sidebar.isVisible()).toBe(true)
    await page.keyboard.press('Escape')
    await expect.poll(() => sidebar.isVisible()).toBe(false)

    // Tocar fuera (el fondo oscurecido, por encima de la hoja) también.
    await page.getByRole('button', { name: 'Abrir menú' }).click()
    await expect.poll(() => sidebar.isVisible()).toBe(true)
    await page.mouse.click(180, 20)
    await expect.poll(() => sidebar.isVisible()).toBe(false)

    // Con `prefers-reduced-motion: reduce` no hay transición: el foco debe quedar igualmente en el primer enlace.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.getByRole('button', { name: 'Abrir menú' }).click()
    await expect.poll(() => sidebar.isVisible()).toBe(true)
    await expect.poll(focused).toBe('a Inicio')
    await page.keyboard.press('Escape')
    await expect.poll(focused).toBe('button Abrir menú')
    await page.emulateMedia({ reducedMotion: null })
    await page.close()
  })

  it('en escritorio la barra contraída se mantiene tras recargar', async () => {
    const page = await createPage(undefined, { viewport: viewports.desktop })
    await signedInAs(page, 'editor', 'shell-desktop')
    await page.getByRole('button', { name: 'Contraer barra lateral' }).click()
    await expect.poll(() => page.getByRole('button', { name: 'Expandir barra lateral' }).isVisible()).toBe(true)
    await page.reload()
    await expect.poll(() => page.getByRole('button', { name: 'Expandir barra lateral' }).isVisible()).toBe(true)
    await page.close()
  })
})

// Regresiones de la prueba humana del MVP (T110a–T110d).
describe('US5 · bugs visuales del shell', () => {
  const metrics = (page: Awaited<ReturnType<typeof createPage>>) => page.evaluate(() => {
    const aside = document.querySelector('aside')!
    const side = aside.parentElement!
    const button = document.querySelector<HTMLElement>('button[aria-label="Menú de usuario"]')!
    const avatar = button.querySelector('span')!
    return {
      sideOverflow: side.scrollHeight - side.clientHeight,
      asideHeight: Math.round(aside.getBoundingClientRect().height),
      viewport: window.innerHeight,
      button: button.getBoundingClientRect(),
      avatar: avatar.getBoundingClientRect(),
    }
  })

  const filtersOverflow = (page: Awaited<ReturnType<typeof createPage>>) => page.evaluate(() => {
    const box = document.querySelector('[aria-label="Filtrar por tipo"]')!.parentElement!
    return box.scrollHeight - box.clientHeight
  })

  it('en escritorio la barra lateral no se desplaza, la fila de cuenta mide ≥ 44 px y los filtros no muestran barras', async () => {
    const page = await createPage(undefined, { viewport: viewports.desktop })
    await signedInAs(page, 'editor', 'shell-bugs-desktop')

    // Expandida: la cuenta es una fila (avatar + nombre/correo) al pie, con alto táctil.
    const m = await metrics(page)
    expect(m.sideOverflow).toBeLessThanOrEqual(0)
    expect(m.asideHeight).toBe(m.viewport)
    expect(m.button.height).toBeGreaterThanOrEqual(44)

    // Contraída tampoco se desplaza y el avatar llena su botón (el hover no deja un aro).
    await page.getByRole('button', { name: 'Contraer barra lateral' }).click()
    const c = await metrics(page)
    expect(c.sideOverflow).toBeLessThanOrEqual(0)
    expect(c.asideHeight).toBe(c.viewport)
    expect(Math.round(c.avatar.width)).toBe(Math.round(c.button.width))
    expect(Math.round(c.avatar.height)).toBe(Math.round(c.button.height))

    await page.goto(`${E2E_URL}/archivos`)
    await waitForHydration(page)
    await page.getByRole('button', { name: 'Imágenes' }).click()
    await expect.poll(() => filtersOverflow(page)).toBeLessThanOrEqual(0)
    await page.close()
  })

  it('a 360 px el menú abierto cabe en la pantalla, con la cuenta a la vista, y los filtros no muestran barras', async () => {
    const page = await createPage(undefined, { viewport: viewports.phone })
    await signedInAs(page, 'editor', 'shell-bugs-phone')
    await page.getByRole('button', { name: 'Abrir menú' }).click()
    const menu = page.getByRole('dialog', { name: 'Menú' })
    await expect.poll(() => menu.getByRole('navigation', { name: 'Secciones' }).isVisible()).toBe(true)

    // La hoja no se sale de la pantalla y la cuenta va a la vista al pie, sin submenú, con alto táctil.
    const logout = menu.getByRole('button', { name: 'Cerrar sesión' })
    await expect.poll(async () => {
      const box = await logout.boundingBox()
      return !!box && box.height >= 44 && box.y >= 0 && box.y + box.height <= viewports.phone.height
    }).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    await page.keyboard.press('Escape')
    await expect.poll(() => menu.isVisible()).toBe(false)

    await page.goto(`${E2E_URL}/archivos`)
    await waitForHydration(page)
    await page.getByRole('button', { name: 'Imágenes' }).click()
    await expect.poll(() => filtersOverflow(page)).toBeLessThanOrEqual(0)
    await page.close()
  })
})

// daisyUI alinea los ítems de `.menu` arriba; con `min-h-11` el contenido quedaba alto y el hover lo delataba.
// happy-dom no calcula el CSS de daisyUI, así que esto solo se puede medir con estilos reales.
describe('menús · contenido centrado en su fila', () => {
  /** Distancia vertical entre el centro del contenido (iconos y texto) y el de la fila, con el cursor encima. */
  async function contentOffset(item: Locator): Promise<number> {
    await item.hover()
    return item.evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      const rects = [...range.getClientRects(), ...[...el.querySelectorAll('svg, .iconify')].map(k => k.getBoundingClientRect())]
        .filter(r => r.height > 0)
      const box = el.getBoundingClientRect()
      const content = (Math.min(...rects.map(r => r.top)) + Math.max(...rects.map(r => r.bottom))) / 2
      return Math.abs(content - (box.top + box.bottom) / 2)
    })
  }

  it('el menú de cuenta y el ⋯ de una carpeta centran icono y texto en su fila', async () => {
    const page = await createPage(undefined, { viewport: viewports.desktop })
    const { email: account } = await signedInAs(page, 'editor', 'menu-align')
    await seedFolder(`Menús ${runId()}`, await profileUserId(account))

    await page.getByRole('button', { name: 'Menú de usuario' }).click()
    const profile = page.getByRole('menuitem', { name: 'Mi perfil' })
    expect((await profile.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    expect(await contentOffset(profile)).toBeLessThanOrEqual(2)
    await page.keyboard.press('Escape')

    await page.goto(`${E2E_URL}/archivos`)
    await waitForHydration(page)
    await page.getByRole('button', { name: /^Acciones de la carpeta Menús / }).click()
    const first = page.getByRole('menuitem').first()
    expect((await first.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    expect(await contentOffset(first)).toBeLessThanOrEqual(2)
    await page.close()
  })
})

describe('US9 · tema', () => {
  it('la primera visita es oscura aunque el sistema prefiera claro', async () => {
    const page = await createPage(undefined, { colorScheme: 'light' })
    const res = await page.goto(`${E2E_URL}/login`)
    expect(await res?.text()).toMatch(/<html[^>]*data-theme="cloudy"/)
    expect(await page.locator('html').getAttribute('data-theme')).toBe('cloudy')
    await page.close()
  })

  it('el cambio a claro persiste y llega en el HTML del servidor', async () => {
    const page = await createPage('/login')
    await waitForHydration(page)
    await page.getByRole('button', { name: 'Cambiar a tema claro' }).click()
    await expect.poll(() => page.locator('html').getAttribute('data-theme')).toBe('cloudy-light')

    const res = await page.reload()
    expect(await res?.text()).toMatch(/<html[^>]*data-theme="cloudy-light"/)
    await expect.poll(() => page.getByRole('button', { name: 'Cambiar a tema oscuro' }).isVisible()).toBe(true)
    await page.close()
  })
})

// ---------------------------------------------------------------- T151 · recorrido de rutas
// Matriz de contracts/ui-routes.md; cada página declara su `access` en `definePageMeta`.
// Los parámetros se sustituyen por una carpeta y un archivo sembrados en esta corrida.
const PRIVATE_ROUTES = [
  '/', '/archivos', '/archivos/:folderId', '/archivos/ver/:fileId', '/solicitudes', '/papelera', '/usuarios', '/actividad', '/perfil',
  // Página YouTube (feature 005): `:id` es un video del stub del servicio.
  '/youtube', '/youtube/:id', '/youtube/:id/ventana',
  // Página Canciones (feature 006): `:id` es una canción sembrada en esta corrida.
  '/canciones', '/canciones/:id',
  // Página Peticiones (feature 007) y la de una generación (`:id` es una generación sembrada en esta corrida).
  '/peticiones', '/peticiones/generaciones/:id',
  // Calendario (cambio calendario-dias-de-trabajo): `:id` es un día de trabajo sembrado en esta corrida.
  '/calendario', '/calendario/nuevo', '/calendario/:id/editar',
  // Panel de sonidos (cambio soundboard) y la página de un sonido (`:id` es un sonido largo sembrado en esta corrida).
  '/soundboard', '/soundboard/:id',
  // Asistente: el estado limpio y un chat guardado (`:id` es un chat de la administradora sembrado en esta corrida).
  '/asistente', '/asistente/:id',
]
const PUBLIC_ROUTES = ['/login', '/registro', '/recuperar', '/restablecer', '/upload', '/acceso-denegado']
const PENDING_ROUTES = ['/pendiente']

type Theme = 'cloudy' | 'cloudy-light'
const THEMES: Theme[] = ['cloudy', 'cloudy-light']
type Viewport = keyof typeof viewports
const VIEWPORTS: Viewport[] = ['phone', 'desktop']

// Lo que se toca con el dedo. El `<input type="file">` de DropZone es `sr-only` y se opera con su
// botón, por eso no cuenta; un `input` dentro de un `<label>` (campo daisyUI, checkbox, radio) se
// mide por la etiqueta, que es lo que recibe el toque (un checkbox de daisyUI mide 24 px adrede).
const TARGET_SELECTOR = 'button, a.btn, input:not([type=hidden]):not([type=file])'

const sql = testSql()
const ADMIN = 'sweep-admin'
const PENDING = 'sweep-pending'

type CookieInit = Parameters<BrowserContext['addCookies']>[0][number]
const sessions = new Map<string, readonly CookieInit[]>()

/** Una sesión por persona en todo el archivo: Neon Auth limita los inicios de sesión (429). */
async function pageAs(role: 'admin' | 'editor', label: string, viewport: Viewport): Promise<Page> {
  const page = await createPage(undefined, { viewport: viewports[viewport] })
  const cookies = sessions.get(label)
  if (cookies) await page.context().addCookies(cookies)
  else {
    await signedInAs(page, role, label)
    sessions.set(label, await page.context().cookies())
  }
  // Las miniaturas de YouTube se sirven desde un fixture local (los e2e nunca contactan a YouTube).
  await routeYoutubeThumbnails(page)
  await routeYoutubeEmbed(page)
  return page
}

/** Cuenta pendiente de aprobación: un solo inicio de sesión por la UI (termina en /pendiente) y se reutiliza. */
async function pendingPage(viewport: Viewport): Promise<Page> {
  const page = await createPage(undefined, { viewport: viewports[viewport] })
  const cookies = sessions.get(PENDING)
  if (cookies) await page.context().addCookies(cookies)
  else {
    const creds = { name: `E2E ${PENDING}`, email: email(PENDING) }
    await ensureAccount(creds)
    await setProfile(creds.email, { status: 'pending', role: null })
    await login(page, creds)
    sessions.set(PENDING, await page.context().cookies())
  }
  return page
}

async function userId(label: string): Promise<string> {
  const [row] = await sql`SELECT user_id FROM profiles WHERE email = ${email(label)}`
  return row!.user_id as string
}

async function seedFolder(name: string, owner: string): Promise<string> {
  const [row] = await sql`INSERT INTO folders (name, created_by) VALUES (${name}, ${owner}) RETURNING id`
  return row!.id as string
}

/** Fila `ready` sin bytes en el bucket: la ruta del visor se recorre sin pedir contenido. */
async function seedFile(name: string, owner: string, folderId: string): Promise<string> {
  const id = randomUUID()
  const ext = getExtension(name)
  const type = ALLOWED_TYPES[ext]!
  await sql`
    INSERT INTO files (id, folder_id, name, extension, mime_type, category, size_bytes, storage_key, upload_status, origin, uploaded_by)
    VALUES (${id}, ${folderId}, ${name}, ${ext}, ${type.mimes[0]}, ${type.category}, 1000, ${`e2e/${runId()}/files/${id}`}, 'ready', 'team', ${owner})
  `
  return id
}

/** Errores de consola y excepciones no capturadas; se vacía antes de cada ruta. */
function trackErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', error => errors.push(error.message))
  return errors
}

interface OpenPage { page: Page, errors: string[] }

/**
 * Una página por tamaño de pantalla, abierta la primera vez que una prueba la pide: `createPage`
 * necesita el contexto de @nuxt/test-utils, que solo existe dentro de cada prueba (lo fija su
 * `beforeEach` y lo quita su `afterEach`), no en un `beforeAll` anidado.
 */
function pagePool(create: (viewport: Viewport) => Promise<Page>) {
  const open = new Map<Viewport, OpenPage>()
  return {
    async get(viewport: Viewport): Promise<OpenPage> {
      let entry = open.get(viewport)
      if (!entry) {
        const page = await create(viewport)
        // El panel de sonidos precarga el audio con XHR (howler) y otras pruebas siembran sonidos sin bytes en el bucket
        // (soundboard, performance): ese audio se sirve desde el fixture para que un 404 ajeno a este recorrido (diseño,
        // tema, foco, consola) no lo haga fallar. Las imágenes (`<img>`) siguen yendo al servidor.
        await page.route('**/api/files/*/content', route => ['xhr', 'fetch'].includes(route.request().resourceType())
          ? route.fulfill({ path: fixture('audio.wav'), contentType: 'audio/wav' })
          : route.continue())
        entry = { page, errors: trackErrors(page) }
        open.set(viewport, entry)
      }
      return entry
    },
    async closeAll() {
      for (const { page } of open.values()) await page.close()
      open.clear()
    },
  }
}

async function audit(page: Page, errors: string[], path: string, theme: Theme, viewport: Viewport) {
  const label = `${path} · ${theme} · ${viewport}`
  errors.length = 0
  await page.context().addCookies([{ name: 'cloudy-theme', value: theme, url: E2E_URL }])
  await page.goto(`${E2E_URL}${path}`)
  await waitForHydration(page)
  expect(new URL(page.url()).pathname, `${label}: redirigió`).toBe(path)
  expect(await page.locator('html').getAttribute('data-theme'), label).toBe(theme)
  // Se mide el estado con contenido, no el skeleton.
  await expect.poll(() => page.locator('[aria-busy="true"]').count(), { message: label }).toBe(0)

  const layout = await page.evaluate((selector) => {
    const visible = (el: Element) => {
      const rect = el.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility !== 'hidden'
    }
    const name = (el: Element) => el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? ''
    const short: string[] = []
    for (const el of document.querySelectorAll(selector)) {
      if (!visible(el)) continue
      const target = el instanceof HTMLInputElement ? el.closest('label') ?? el : el
      const height = target.getBoundingClientRect().height
      if (height < 44) short.push(`<${el.tagName.toLowerCase()}> «${name(el)}» ${Math.round(height)} px`)
    }
    const root = document.documentElement
    const main = document.querySelector('main')
    return {
      overflow: Math.max(root.scrollWidth - root.clientWidth, main ? main.scrollWidth - main.clientWidth : 0),
      short,
    }
  }, TARGET_SELECTOR)
  expect(layout.overflow, `${label}: scroll horizontal`).toBeLessThanOrEqual(0)
  if (viewport === 'phone') expect(layout.short, `${label}: objetivos de menos de 44 px`).toEqual([])

  await page.keyboard.press('Tab')
  const focus = await page.evaluate(() => {
    const el = document.activeElement
    if (!(el instanceof HTMLElement) || el === document.body) return null
    return { tag: el.tagName.toLowerCase(), outline: getComputedStyle(el).outlineStyle, width: el.getBoundingClientRect().width }
  })
  expect(focus, `${label}: nada recibe el foco al tabular`).not.toBeNull()
  expect(focus!.outline, `${label}: el foco en <${focus!.tag}> no se ve`).not.toBe('none')
  expect(focus!.width, `${label}: el elemento enfocado no mide nada`).toBeGreaterThan(0)

  expect(errors, `${label}: errores de consola`).toEqual([])
}

interface Box { x: number, y: number, width: number, height: number }
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/**
 * Espera a que termine la animación de entrada del aviso (daisyUI lo escala desde 0,9): medir en plena
 * animación daría una caja más pequeña que la final y un «no se solapan» engañoso.
 */
const settled = (toast: Locator) => toast.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished)).then(() => undefined))

describe('US9 · recorrido de rutas (T151)', () => {
  it('las listas cubren todas las páginas de app/pages', async () => {
    const dir = fileURLToPath(new URL('../../app/pages', import.meta.url))
    const files = (await readdir(dir, { recursive: true })).filter(file => file.endsWith('.vue'))
    // `readdir` devuelve `\` como separador en Windows: se normaliza para comparar con las rutas de la app.
    const routes = files.map(file => `/${file.replaceAll('\\', '/').replace(/\.vue$/, '').replace(/(^|\/)index$/, '').replace(/\[(\w+)\]/g, ':$1')}`)
    expect(routes.sort()).toEqual([...PRIVATE_ROUTES, ...PUBLIC_ROUTES, ...PENDING_ROUTES].sort())
  })

  describe('privadas, como administradora', () => {
    const pool = pagePool(viewport => pageAs('admin', ADMIN, viewport))
    let seed: { folderId: string, fileId: string, songId: string, generationId: string, workDayId: string, soundId: string, threadId: string } | null = null

    afterAll(() => pool.closeAll())

    /** Carpeta y archivo de la administradora; se siembran cuando ya existe su perfil (tras abrir su página). */
    async function seeded() {
      if (!seed) {
        // Un .pptx no tiene vista previa en línea: el visor no pide bytes al bucket.
        const owner = await userId(ADMIN)
        const folderId = await seedFolder(`Recorrido ${runId()}`, owner)
        const [song] = await sql`INSERT INTO songs (source_url, title, artist, lyrics)
          VALUES (${`https://letras.com/e2e/recorrido-${runId()}`}, ${`Recorrido ${runId()}`}, 'Cloudy', ${JSON.stringify([['Primera línea', 'Segunda línea']])}::jsonb)
          RETURNING id` as { id: string }[]
        const fileId = await seedFile(`Recorrido ${runId()}.pptx`, owner, folderId)
        // Una generación sin imágenes (un grupo con un id cualquiera): la página muestra su diapositiva «Sin terminar».
        const [generation] = await sql`INSERT INTO prayer_generations (created_by, groups)
          VALUES (${owner}, ${JSON.stringify([[fileId]])}::jsonb)
          RETURNING id` as { id: string }[]
        // Un día de trabajo de hoy (en la base de pruebas), con un rango: la página de edición lo abre.
        const [workDay] = await sql`INSERT INTO work_days (title, work_date, kind, created_by)
          VALUES (${`Recorrido ${runId()}`}, current_date, 'normal'::work_day_kind, ${owner})
          RETURNING id` as { id: string }[]
        await sql`INSERT INTO work_day_slots (work_day_id, start_time, end_time) VALUES (${workDay!.id}, '09:00', '11:00')`
        // Un sonido largo (12 min): su página no pide el audio hasta que se reproduce.
        const audioId = await seedFile(`Recorrido ${runId()}.mp3`, owner, folderId)
        const [sound] = await sql`INSERT INTO sounds (name, category, file_id, duration_ms, created_by)
          VALUES (${`Recorrido ${runId()}`}, 'Recorrido', ${audioId}, 720000, ${owner})
          RETURNING id` as { id: string }[]
        // Un chat del asistente ya respondido (con una consulta hecha): su página lo pinta guardado, sin llamar al modelo.
        const threadId = randomUUID()
        await sql`INSERT INTO assistant_threads (id, user_id, title) VALUES (${threadId}, ${owner}, ${`Recorrido ${runId()}`.slice(0, 60)})`
        await sql`INSERT INTO assistant_messages (id, thread_id, role, parts, seq) VALUES
          (${randomUUID()}, ${threadId}, 'user', ${JSON.stringify([{ type: 'text', text: '¿Quién está asignado el domingo?' }])}::jsonb, 1),
          (${randomUUID()}, ${threadId}, 'assistant', ${JSON.stringify([
            { type: 'tool-consultarCalendario', toolCallId: 'recorrido', state: 'output-available', input: {}, output: { dias: [], pagina: '/calendario' } },
            { type: 'text', text: 'No hay **días de trabajo** agendados.\n\n- Revisa el calendario.' },
          ])}::jsonb, 2)`
        seed = { folderId, fileId, songId: song!.id, generationId: generation!.id, workDayId: workDay!.id, soundId: sound!.id, threadId }
      }
      return seed
    }

    it.each(PRIVATE_ROUTES)('%s', async (pattern) => {
      for (const viewport of VIEWPORTS) {
        const { page, errors } = await pool.get(viewport)
        const { folderId, fileId, songId, generationId, workDayId, soundId, threadId } = await seeded()
        const routeId = pattern.startsWith('/asistente/')
          ? threadId
          : pattern.startsWith('/canciones/')
          ? songId
          : pattern.startsWith('/peticiones/generaciones/')
            ? generationId
            : pattern.startsWith('/calendario/') ? workDayId : pattern.startsWith('/soundboard/') ? soundId : 'okShortVid1'
        const path = pattern.replace(':folderId', folderId).replace(':fileId', fileId).replace(':id', routeId)
        for (const theme of THEMES) await audit(page, errors, path, theme, viewport)
      }
    })

    // La barra de herramientas del explorador depende del ancho del contenido, que cambia al contraer la barra lateral.
    it('/archivos con la barra lateral contraída (escritorio)', async () => {
      const { page, errors } = await pool.get('desktop')
      await page.goto(`${E2E_URL}/archivos`)
      await waitForHydration(page)
      await page.getByRole('button', { name: 'Contraer barra lateral' }).click()
      await expect.poll(() => page.getByRole('button', { name: 'Expandir barra lateral' }).isVisible()).toBe(true)
      try {
        for (const theme of THEMES) await audit(page, errors, '/archivos', theme, 'desktop')
      }
      finally {
        // El estado vive en localStorage del contexto: se deja expandida para las demás pruebas.
        await page.getByRole('button', { name: 'Expandir barra lateral' }).click()
      }
    })

    it('los enlaces de la barra lateral muestran el anillo de foco al tabular: ambos temas, activo e inactivo, expandida y contraída', async () => {
      const { page } = await pool.get('desktop')
      const nav = page.getByRole('navigation', { name: 'Secciones', exact: true })
      const soundboard = nav.getByRole('link', { name: 'Soundboard', exact: true })
      const auditFocus = async (path: string, current: string | null, theme: Theme, sidebar: string) => {
        await page.goto(`${E2E_URL}${path}`)
        await waitForHydration(page)
        const label = `${path} · ${theme} · ${sidebar}`
        // Desde el inicio del documento se retrocede por la cuenta y los enlaces del menú.
        // El enlace que se prueba no depende de cuál sea el último.
        const steps = await nav.getByRole('link').count() + 3
        for (let i = 0; i < steps; i++) {
          await page.keyboard.press('Shift+Tab')
          if (await soundboard.evaluate(el => el === document.activeElement)) break
        }
        const ring = await soundboard.evaluate((el) => {
          const style = getComputedStyle(el)
          return {
            focused: el.matches(':focus-visible'),
            current: el.getAttribute('aria-current'),
            outline: style.outlineStyle,
            width: Number.parseFloat(style.outlineWidth),
            sameAsText: style.outlineColor === style.color,
          }
        })
        expect(ring.focused, `${label}: el foco no llegó a Soundboard`).toBe(true)
        expect(ring.current, label).toBe(current)
        expect(ring.outline, `${label}: sin anillo`).not.toBe('none')
        expect(ring.width, `${label}: anillo sin ancho`).toBeGreaterThan(0)
        expect(ring.sameAsText, `${label}: el anillo no toma el color del texto`).toBe(true)
      }

      const auditThemes = async (sidebar: string) => {
        for (const theme of THEMES) {
          await page.context().addCookies([{ name: 'cloudy-theme', value: theme, url: E2E_URL }])
          await auditFocus('/', null, theme, sidebar)
          await auditFocus('/soundboard', 'page', theme, sidebar)
        }
      }

      await auditThemes('expandida')
      await page.getByRole('button', { name: 'Contraer barra lateral' }).click()
      try {
        await auditThemes('contraída')
      }
      finally {
        await page.getByRole('button', { name: 'Expandir barra lateral' }).click()
      }
    })

    it('al crear una carpeta, el aviso no tapa «Nueva carpeta» ni «Subir» (escritorio)', async () => {
      const { page } = await pool.get('desktop')
      await page.goto(`${E2E_URL}/archivos`)
      await waitForHydration(page)
      const newFolder = page.getByRole('button', { name: 'Nueva carpeta' }).first()
      const upload = page.getByRole('button', { name: 'Subir', exact: true })
      await newFolder.click()
      await page.getByLabel('Nombre de la carpeta').fill(`Aviso ${runId()}`)
      await page.getByRole('button', { name: 'Crear carpeta' }).click()
      const toast = page.getByRole('status').locator('.alert', { hasText: 'creada' })
      await expect.poll(() => toast.isVisible()).toBe(true)
      await settled(toast)
      const [toastBox, newFolderBox, uploadBox] = await Promise.all([toast.boundingBox(), newFolder.boundingBox(), upload.boundingBox()])
      expect(toastBox && newFolderBox && overlaps(toastBox, newFolderBox), 'el aviso tapa «Nueva carpeta»').toBe(false)
      expect(toastBox && uploadBox && overlaps(toastBox, uploadBox), 'el aviso tapa «Subir»').toBe(false)
    })

    it('YouTube a 360 px: la barra de selección y la bandeja de descargas no generan scroll horizontal ni objetivos pequeños', async () => {
      const { page } = await pool.get('phone')
      // La ficha registra el video en el historial: así hay al menos una tarjeta que marcar.
      await page.goto(`${E2E_URL}/youtube/okShortVid1`)
      await waitForHydration(page)
      await expect.poll(() => page.getByRole('heading', { name: 'Alabanza de prueba' }).isVisible()).toBe(true)
      for (const theme of THEMES) {
        await page.context().addCookies([{ name: 'cloudy-theme', value: theme, url: E2E_URL }])
        await page.goto(`${E2E_URL}/youtube`)
        await waitForHydration(page)
        await page.getByLabel('Seleccionar Alabanza de prueba').check()
        const bar = page.getByRole('region', { name: 'Selección' })
        await expect.poll(() => bar.isVisible()).toBe(true)
        const download = page.waitForEvent('download')
        await bar.getByRole('button', { name: 'Descargar selección' }).click()
        await page.getByRole('menuitemradio', { name: 'Audio MP3' }).click()
        await download
        await expect.poll(() => page.getByRole('heading', { name: /Descargas/ }).isVisible()).toBe(true)
        const layout = await page.evaluate(() => {
          const short: string[] = []
          for (const el of document.querySelectorAll('[aria-label="Selección"] button, section[aria-labelledby] button')) {
            const rect = el.getBoundingClientRect()
            if (rect.width > 0 && rect.height > 0 && rect.height < 44) short.push(el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '')
          }
          return { overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, short }
        })
        expect(layout.overflow, `${theme}: scroll horizontal`).toBeLessThanOrEqual(0)
        expect(layout.short, `${theme}: objetivos de menos de 44 px`).toEqual([])
        await bar.getByRole('button', { name: 'Limpiar' }).click()
      }
    })

    it('Usuarios a 360 px: la barra de selección y su menú de roles no generan scroll horizontal ni objetivos pequeños', async () => {
      const { page } = await pool.get('phone')
      for (const theme of THEMES) {
        await page.context().addCookies([{ name: 'cloudy-theme', value: theme, url: E2E_URL }])
        await page.goto(`${E2E_URL}/usuarios`)
        await waitForHydration(page)
        await expect.poll(() => page.locator('[aria-busy="true"]').count(), { message: theme }).toBe(0)
        // En teléfono la lista son tarjetas: se marca la casilla de la primera. Nada se cambia: al final, «Limpiar».
        await page.getByRole('list', { name: 'Usuarios' }).getByRole('checkbox').first().check()
        const bar = page.getByRole('region', { name: 'Selección' })
        await expect.poll(() => bar.getByText('1 seleccionado').isVisible(), { message: theme }).toBe(true)
        // Regresión: con `pb-40` la barra (tres acciones apiladas) tapaba el final de la última cuenta aun con todo desplazado.
        const hidden = await page.evaluate(() => {
          window.scrollTo(0, document.documentElement.scrollHeight)
          const cards = [...document.querySelectorAll('ul[aria-label="Usuarios"] > li')]
          const last = cards.at(-1)!.getBoundingClientRect().bottom
          return Math.max(0, Math.round(last - document.querySelector('[aria-label="Selección"]')!.getBoundingClientRect().top))
        })
        expect(hidden, `${theme}: la barra tapa el final de la última cuenta`).toBe(0)
        await bar.getByRole('button', { name: 'Cambiar rol' }).click()
        const menu = bar.getByRole('menu', { name: 'Rol para las cuentas seleccionadas' })
        await expect.poll(() => menu.isVisible(), { message: theme }).toBe(true)

        const layout = await page.evaluate(() => {
          const short: string[] = []
          for (const el of document.querySelectorAll('[aria-label="Selección"] button')) {
            const rect = el.getBoundingClientRect()
            if (rect.width > 0 && rect.height > 0 && rect.height < 44) short.push(el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '')
          }
          const rect = document.querySelector('[aria-label="Selección"] [role="menu"]')!.getBoundingClientRect()
          return {
            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            short,
            menuInside: rect.left >= 0 && rect.right <= window.innerWidth && rect.top >= 0 && rect.bottom <= window.innerHeight,
          }
        })
        expect(layout.overflow, `${theme}: scroll horizontal`).toBeLessThanOrEqual(0)
        expect(layout.short, `${theme}: objetivos de menos de 44 px`).toEqual([])
        expect(layout.menuInside, `${theme}: el menú de roles se sale de la pantalla`).toBe(true)

        // Esc cierra el menú sin elegir un rol; «Limpiar» quita la barra.
        await page.keyboard.press('Escape')
        await expect.poll(() => menu.count(), { message: theme }).toBe(0)
        await bar.getByRole('button', { name: 'Limpiar' }).click()
        await expect.poll(() => bar.count(), { message: theme }).toBe(0)
      }
    })

    // Regresión: la barra solo se apoyaba sobre la bandeja de YouTube y la de presentaciones (z-40) la tapaba hasta `md`.
    it('Archivos con una presentación de Canciones abierta: la bandeja no tapa la barra de selección (360, 700 y 1280 px)', async () => {
      const { page } = await pool.get('phone')
      const { songId } = await seeded()
      // La bandeja vive en el estado de la app (no sobrevive a una recarga): se abre generando una presentación y se
      // llega a Archivos por el menú, sin recargar.
      await page.goto(`${E2E_URL}/canciones/${songId}`)
      await waitForHydration(page)
      const generate = page.getByRole('button', { name: 'Generar presentación' })
      await expect.poll(() => generate.isEnabled()).toBe(true)
      const download = page.waitForEvent('download')
      await generate.click()
      await download
      const tray = page.locator('section').filter({ has: page.getByRole('list', { name: 'Presentaciones de canciones' }) })
      await expect.poll(() => tray.isVisible()).toBe(true)

      await page.getByRole('button', { name: 'Abrir menú' }).click()
      await page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Archivos' }).click()
      await page.waitForURL(url => url.pathname === '/archivos')
      await page.getByLabel(`Seleccionar la carpeta Recorrido ${runId()}`).check()
      const bar = page.getByRole('region', { name: 'Selección' })
      await expect.poll(() => bar.isVisible()).toBe(true)
      expect(await tray.isVisible(), 'la bandeja de presentaciones se cerró al navegar').toBe(true)

      const trash = bar.getByRole('button', { name: 'Enviar a la papelera' })
      try {
        for (const width of [360, 700, 1280]) {
          await page.setViewportSize({ width, height: viewports.phone.height })
          // Las bandejas vuelven a medir su alto al cambiar el ancho: se espera a que la barra quede libre.
          await expect.poll(async () => {
            const [barBox, trayBox] = await Promise.all([bar.boundingBox(), tray.boundingBox()])
            return Boolean(barBox && trayBox && !overlaps(barBox, trayBox))
          }, { message: `${width} px: la bandeja de presentaciones tapa la barra de selección` }).toBe(true)
          const layout = await trash.evaluate((el) => {
            const rect = el.getBoundingClientRect()
            const short: string[] = []
            for (const control of document.querySelectorAll('[aria-label="Selección"] button')) {
              const box = control.getBoundingClientRect()
              if (box.width > 0 && box.height > 0 && box.height < 44) short.push(control.textContent?.trim() ?? '')
            }
            return {
              // Lo que se pulsa en el centro del botón es el botón: no hay otra capa encima.
              onTop: el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)),
              overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
              short,
            }
          })
          expect(layout.onTop, `${width} px: «Enviar a la papelera» queda debajo de otra capa`).toBe(true)
          expect(layout.overflow, `${width} px: scroll horizontal`).toBeLessThanOrEqual(0)
          expect(layout.short, `${width} px: objetivos de menos de 44 px`).toEqual([])
        }
      }
      finally {
        await page.setViewportSize(viewports.phone)
      }

      await bar.getByRole('button', { name: 'Limpiar' }).click()
      await tray.getByRole('button', { name: /^Descartar / }).click()
      await expect.poll(() => tray.count()).toBe(0)
    })

    it('/perfil: el avatar va arriba y centrado en teléfono, y a la derecha de los datos en escritorio', async () => {
      for (const viewport of VIEWPORTS) {
        const { page } = await pool.get(viewport)
        await page.goto(`${E2E_URL}/perfil`)
        await waitForHydration(page)
        const card = page.locator('section[aria-labelledby="cuenta-title"]')
        await expect.poll(() => card.isVisible(), { message: viewport }).toBe(true)
        const avatar = card.locator('span[aria-hidden="true"].rounded-full')
        const [cardBox, avatarBox, titleBox] = await Promise.all([
          card.boundingBox(),
          avatar.boundingBox(),
          card.getByRole('heading', { name: 'Cuenta', exact: true }).boundingBox(),
        ])
        if (!cardBox || !avatarBox || !titleBox) throw new Error(`${viewport}: la tarjeta «Cuenta» no se pudo medir`)

        // Un círculo de 80 px con la inicial, dentro de la tarjeta.
        expect([Math.round(avatarBox.width), Math.round(avatarBox.height)], viewport).toEqual([80, 80])
        expect((await avatar.innerText()).trim(), viewport).toMatch(/^\S$/)
        expect(avatarBox.x, viewport).toBeGreaterThanOrEqual(cardBox.x)
        expect(avatarBox.x + avatarBox.width, viewport).toBeLessThanOrEqual(cardBox.x + cardBox.width)

        const cardCenter = cardBox.x + cardBox.width / 2
        const avatarCenter = avatarBox.x + avatarBox.width / 2
        if (viewport === 'phone') {
          // Arriba del título y centrado en el ancho de la tarjeta.
          expect(avatarBox.y + avatarBox.height, viewport).toBeLessThanOrEqual(titleBox.y)
          expect(Math.abs(avatarCenter - cardCenter), viewport).toBeLessThanOrEqual(2)
        }
        else {
          // A la derecha de los datos y al lado de ellos, no encima como en teléfono.
          expect(avatarBox.x, viewport).toBeGreaterThan(titleBox.x)
          expect(avatarCenter, viewport).toBeGreaterThan(cardCenter)
          expect(avatarBox.y + avatarBox.height, viewport).toBeGreaterThan(titleBox.y)
        }
      }
    })

    it('el aviso «Comentario publicado» no tapa el botón «Comentar»', async () => {
      for (const viewport of VIEWPORTS) {
        const { page } = await pool.get(viewport)
        const { fileId } = await seeded()
        await page.goto(`${E2E_URL}/archivos/ver/${fileId}`)
        await waitForHydration(page)
        const field = page.getByLabel('Escribe un comentario')
        await expect.poll(() => field.isVisible()).toBe(true)
        await field.fill(`Aviso en ${viewport} · ${randomUUID().slice(0, 8)}`)
        // `exact`: con un comentario publicado, «Editar comentario de…» también contiene "comentar".
        const button = page.getByRole('button', { name: 'Comentar', exact: true })
        await button.click()
        const toast = page.getByRole('status').locator('.alert', { hasText: 'Comentario publicado' })
        await expect.poll(() => toast.isVisible()).toBe(true)
        await settled(toast)
        // Con el botón pegado al borde inferior, donde salían los avisos, no deben solaparse.
        await button.evaluate(el => el.scrollIntoView({ block: 'end' }))
        const [toastBox, buttonBox] = await Promise.all([toast.boundingBox(), button.boundingBox()])
        expect(toastBox && buttonBox && overlaps(toastBox, buttonBox), `${viewport}: el aviso tapa «Comentar»`).toBe(false)
      }
    })
  })

  describe('públicas y de acceso, sin sesión', () => {
    const pool = pagePool(viewport => createPage(undefined, { viewport: viewports[viewport] }))

    afterAll(() => pool.closeAll())

    it.each(PUBLIC_ROUTES)('%s', async (path) => {
      for (const viewport of VIEWPORTS) {
        const { page, errors } = await pool.get(viewport)
        for (const theme of THEMES) await audit(page, errors, path, theme, viewport)
      }
    })
  })

  describe('/pendiente, con la cuenta pendiente de aprobación', () => {
    const pool = pagePool(pendingPage)

    afterAll(() => pool.closeAll())

    it.each(PENDING_ROUTES)('%s', async (path) => {
      for (const viewport of VIEWPORTS) {
        const { page, errors } = await pool.get(viewport)
        for (const theme of THEMES) await audit(page, errors, path, theme, viewport)
      }
    })
  })
})
