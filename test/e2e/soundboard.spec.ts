// Panel de sonidos (`/soundboard`): un editor sube un audio corto (queda en la carpeta «Soundboard» del drive), lo reproduce,
// lo marca como favorito (sigue tras recargar) y el volumen se recuerda; la búsqueda de la página y los chips filtran; el
// borrado múltiple manda el audio a la papelera, salta el sonido ajeno y el sonido vuelve al restaurarlo; un pack creado
// desde la selección se adjunta a un día del calendario y se abre desde su detalle; un editor ajeno no cambia el pack
// (403) ni borra el sonido de otro (saltado). Sin sesión, la página lleva a login y la API responde 401. Todo lleva el
// `runId` y vive en la rama de pruebas.
import { createPage, setup } from '@nuxt/test-utils/e2e'
import type { Page } from 'playwright-core'
import { describe, expect, it } from 'vitest'
import { E2E_URL, email, fixture, profileUserId, runId, signedInAs, testSql, viewports, waitForHydration } from './setup/fixtures'

await setup({ host: E2E_URL, browser: true })

const sql = testSql()
const EDITOR = 'sound-editor'
const OTHER = 'sound-other'
const ADMIN = 'sound-admin'

async function pageAs(role: 'editor' | 'admin', label: string, viewport: { width: number, height: number } = viewports.desktop): Promise<Page> {
  const page = await createPage(undefined, { viewport })
  await signedInAs(page, role, label)
  return page
}

async function open(page: Page, path = '/soundboard') {
  await page.goto(`${E2E_URL}${path}`)
  await waitForHydration(page)
  await expect.poll(() => page.locator('main [aria-busy="true"]').count()).toBe(0)
}

/** Un sonido sembrado en la base: su archivo de audio (sin bytes) y la fila del panel. */
async function seedSound(owner: string, name: string, category: string): Promise<{ id: string, fileId: string }> {
  const [file] = await sql`
    INSERT INTO files (name, extension, mime_type, category, size_bytes, storage_key, upload_status, origin, uploaded_by)
    VALUES (${`${name}.mp3`}, 'mp3', 'audio/mpeg', 'audio', 1000, ${`e2e/${runId()}/files/${crypto.randomUUID()}`}, 'ready', 'team', ${owner})
    RETURNING id`
  const [sound] = await sql`
    INSERT INTO sounds (name, category, file_id, duration_ms, created_by)
    VALUES (${name}, ${category}, ${file!.id}, 2000, ${owner})
    RETURNING id`
  return { id: sound!.id as string, fileId: file!.id as string }
}

const card = (page: Page, name: string) => page.locator('article').filter({ has: page.getByRole('heading', { name, exact: true }) })
const toast = (page: Page, text: string) => page.locator('[data-toast-region] .alert').filter({ hasText: text })
const names = (page: Page) => page.locator('main article h3').allInnerTexts()

/** Cookie de la página para llamar a la API como esa persona. */
async function apiAs(page: Page, path: string, init: RequestInit = {}) {
  const cookie = (await page.context().cookies()).map(c => `${c.name}=${c.value}`).join('; ')
  return fetch(`${E2E_URL}${path}`, { ...init, headers: { cookie, origin: E2E_URL, 'content-type': 'application/json', ...init.headers } })
}

describe('soundboard · subir y reproducir', () => {
  const name = `Aplausos ${runId()}`
  const category = `Juegos ${runId()}`

  it('sube un audio corto a la carpeta «Soundboard», lo reproduce y lo marca como favorito', async () => {
    const page = await pageAs('editor', EDITOR)
    await open(page)
    await page.getByRole('button', { name: 'Subir sonido' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Subir sonidos' })
    await dialog.getByLabel('Elegir audios').setInputFiles(fixture('audio.wav'))
    await expect.poll(() => dialog.getByText('audio.wav', { exact: true }).isVisible()).toBe(true)
    await dialog.getByLabel('Nombre', { exact: true }).fill(name)
    await dialog.getByLabel('Categoría', { exact: true }).fill(category)
    await dialog.getByRole('button', { name: 'Subir sonidos', exact: true }).click()
    await expect.poll(() => toast(page, `Se agregó «${name}» al panel`).count()).toBe(1)
    // Todas las filas quedaron guardadas: el diálogo se cierra solo.
    await expect.poll(() => dialog.count()).toBe(0)

    const [row] = await sql`
      SELECT s.category, f.category AS file_category, d.system_key, d.parent_id
      FROM sounds s JOIN files f ON f.id = s.file_id JOIN folders d ON d.id = f.folder_id
      WHERE s.name = ${name}`
    expect(row).toEqual({ category, file_category: 'audio', system_key: 'soundboard', parent_id: null })
    const [activity] = await sql`SELECT meta FROM activity_log WHERE action = 'file.upload' AND target_label = ${`${name}.wav`} ORDER BY id DESC LIMIT 1`
    expect((activity!.meta as { source?: string }).source).toBe('soundboard')

    await expect.poll(() => card(page, name).isVisible()).toBe(true)
    await card(page, name).getByRole('button', { name: `Reproducir ${name}` }).click()
    await expect.poll(() => page.getByRole('status').filter({ hasText: `Reproduciendo ${name}` }).count()).toBe(1)

    const star = card(page, name).getByRole('button', { name: `Marcar ${name} como favorito` })
    // La estrella cambia al instante (optimista): se espera a que el servidor guarde antes de recargar, o `goto` puede
    // cortar la petición en vuelo.
    const saved = page.waitForResponse(res => res.url().endsWith('/favorito') && res.request().method() === 'PUT')
    await star.click()
    expect((await saved).status()).toBe(204)
    await expect.poll(() => star.getAttribute('aria-pressed')).toBe('true')
    // La estrella se rellena: el favorito no se distingue solo por el color.
    expect(await star.locator('svg path').evaluate(path => getComputedStyle(path).fill)).not.toBe('none')
    await page.getByLabel('Volumen global').fill('40')

    await open(page)
    await expect.poll(() => card(page, name).getByRole('button', { name: `Marcar ${name} como favorito` }).getAttribute('aria-pressed')).toBe('true')
    await expect.poll(() => page.getByLabel('Volumen global').inputValue()).toBe('40')
    await page.getByRole('group', { name: 'Filtrar sonidos' }).getByRole('button', { name: 'Favoritos' }).click()
    expect(await names(page)).toContain(name)
    await page.close()
  })

  it('a 360 px: sin scroll horizontal y controles de 44 px', async () => {
    const page = await pageAs('editor', EDITOR, viewports.phone)
    await open(page)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    const play = card(page, name).getByRole('button', { name: `Reproducir ${name}` })
    const box = await play.boundingBox()
    expect(box!.height).toBeGreaterThanOrEqual(44)
    expect(box!.width).toBeGreaterThanOrEqual(44)
    await page.close()
  })
})

describe('soundboard · subir varios audios', () => {
  it.each([
    { viewport: viewports.phone, theme: 'cloudy-light' },
    { viewport: viewports.desktop, theme: 'cloudy' },
  ])('guarda los válidos de una selección mixta a $viewport.width px', async ({ viewport, theme }) => {
    const page = await pageAs('editor', EDITOR, viewport)
    try {
      await page.context().addCookies([{ name: 'cloudy-theme', value: theme, url: E2E_URL }])
      await open(page)
      const openUpload = page.getByRole('button', { name: 'Subir sonido', exact: true }).first()
      await openUpload.press('Enter')
      const dialog = page.getByRole('dialog', { name: 'Subir sonidos' })
      await dialog.getByLabel('Elegir audios').setInputFiles([fixture('audio.wav'), fixture('notas.txt')])
      await dialog.getByLabel('Agregar más audios').setInputFiles(fixture('audio.mp3'))
      const queue = dialog.getByRole('list', { name: 'Audios seleccionados' })
      const wav = queue.getByRole('listitem').filter({ hasText: 'audio.wav' })
      const mp3 = queue.getByRole('listitem').filter({ hasText: 'audio.mp3' })
      const invalid = queue.getByRole('listitem').filter({ hasText: 'notas.txt' })
      expect(await queue.getByRole('listitem').count()).toBe(3)
      expect(await invalid.getByRole('alert').textContent()).toContain('Elige un audio')
      expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth
        && document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

      const name = wav.getByLabel('Nombre', { exact: true })
      const category = wav.getByLabel('Categoría', { exact: true })
      expect(await name.inputValue()).toBe('audio')
      await wav.getByRole('button', { name: 'Quitar audio.wav' }).focus()
      await page.keyboard.press('Tab')
      expect(await name.evaluate(element => document.activeElement === element)).toBe(true)
      const tag = `${runId()}-${viewport.width}`
      const wavName = `Campana ${tag}`
      const mp3Name = `Redoble ${tag}`
      const batchCategory = `Lote ${tag}`
      await name.fill(wavName)
      await page.keyboard.press('Tab')
      expect(await category.evaluate(element => document.activeElement === element)).toBe(true)
      await category.fill(batchCategory)
      await mp3.getByLabel('Nombre', { exact: true }).fill(mp3Name)
      await mp3.getByLabel('Categoría', { exact: true }).fill(batchCategory)

      const submit = dialog.getByRole('button', { name: 'Subir sonidos', exact: true })
      expect((await submit.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      await submit.press('Enter')
      await expect.poll(() => queue.getByText('Agregado al panel', { exact: true }).count()).toBe(2)
      expect(await invalid.getByRole('alert').isVisible()).toBe(true)
      expect(await submit.isDisabled()).toBe(true)
      await page.keyboard.press('Escape')
      await expect.poll(() => dialog.count()).toBe(0)
      await expect.poll(() => names(page)).toEqual(expect.arrayContaining([wavName, mp3Name]))
      const saved = await sql`SELECT name FROM sounds WHERE category = ${batchCategory} ORDER BY name`
      expect(saved).toEqual([{ name: wavName }, { name: mp3Name }])
    }
    finally {
      await page.close()
    }
  })

  it('«Cancelar subida» aborta la subida a medias, libera su reserva y la misma fila se puede enviar después', async () => {
    const page = await pageAs('editor', EDITOR)
    try {
      const name = `Cancelado ${runId()}`
      // El PUT al bucket se queda sin respuesta: la subida está «a medias» hasta que se cancela.
      let held = 0
      const hold = (route: import('playwright-core').Route) => {
        if (route.request().method() !== 'PUT' || route.request().url().startsWith(E2E_URL)) return route.fallback()
        held++
      }
      await page.route('**/*', hold)
      await open(page)
      await page.getByRole('button', { name: 'Subir sonido', exact: true }).first().click()
      const dialog = page.getByRole('dialog', { name: 'Subir sonidos' })
      await dialog.getByLabel('Elegir audios').setInputFiles(fixture('audio.wav'))
      await dialog.getByLabel('Nombre', { exact: true }).fill(name)
      await dialog.getByLabel('Categoría', { exact: true }).fill(`Cancelar ${runId()}`)
      await dialog.getByRole('button', { name: 'Subir sonidos', exact: true }).click()
      await expect.poll(() => held).toBe(1)

      // Mientras se envía, Escape no cierra; el botón del pie cancela.
      await page.keyboard.press('Escape')
      expect(await dialog.count()).toBe(1)
      const cancel = dialog.getByRole('button', { name: 'Cancelar subida', exact: true })
      expect((await cancel.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      await cancel.click()
      await expect.poll(() => dialog.getByRole('alert').filter({ hasText: 'Cancelaste la subida' }).count()).toBe(1)
      expect(await dialog.getByRole('listitem').count()).toBe(1)
      // La reserva se libera y no queda ningún sonido.
      await expect.poll(async () => (await sql`SELECT id FROM files WHERE name = ${`${name}.wav`}`).length).toBe(0)
      expect(await sql`SELECT id FROM sounds WHERE name = ${name}`).toHaveLength(0)

      // La misma fila se envía de nuevo, ya con el bucket respondiendo.
      await page.unroute('**/*', hold)
      await dialog.getByRole('button', { name: 'Subir sonidos', exact: true }).click()
      await expect.poll(() => dialog.count(), { timeout: 30000 }).toBe(0)
      expect(await sql`SELECT id FROM sounds WHERE name = ${name}`).toHaveLength(1)
    }
    finally {
      await page.close()
    }
  })
})

describe('soundboard · filtros, borrado y papelera', () => {
  const tag = runId()

  it('la búsqueda ignora acentos y los chips filtran por categoría', async () => {
    const owner = await profileUserId(email(EDITOR))
    await seedSound(owner, `León ${tag}`, `Animales ${tag}`)
    await seedSound(owner, `Gallo ${tag}`, `Animales ${tag}`)
    await seedSound(owner, `Fanfarria ${tag}`, `Celebración ${tag}`)
    const page = await pageAs('editor', EDITOR)
    await open(page, `/soundboard?buscar=${encodeURIComponent(`leon ${tag}`)}`)
    await expect.poll(() => names(page)).toEqual([`León ${tag}`])
    await open(page, `/soundboard?buscar=${encodeURIComponent(`celebracion ${tag}`)}`)
    await expect.poll(() => names(page)).toEqual([`Fanfarria ${tag}`])
    await open(page)
    await page.getByRole('group', { name: 'Filtrar sonidos' }).getByRole('button', { name: `Animales ${tag}` }).click()
    await expect.poll(() => names(page)).toEqual([`Gallo ${tag}`, `León ${tag}`])
    await page.close()
  })

  it('borra los propios, salta el ajeno y el sonido vuelve al restaurar su audio desde Papelera', async () => {
    const mine = await profileUserId(email(EDITOR))
    await pageAs('editor', OTHER).then(p => p.close())
    const theirs = await profileUserId(email(OTHER))
    const a = await seedSound(mine, `Boing ${tag}`, `Comedia ${tag}`)
    await seedSound(mine, `Risa ${tag}`, `Comedia ${tag}`)
    await seedSound(theirs, `Whoosh ${tag}`, `Comedia ${tag}`)

    const page = await pageAs('editor', EDITOR)
    await open(page, `/soundboard?buscar=${encodeURIComponent(`comedia ${tag}`)}`)
    for (const sound of [`Boing ${tag}`, `Risa ${tag}`, `Whoosh ${tag}`]) await card(page, sound).getByRole('checkbox').check()
    await page.getByRole('region', { name: 'Selección' }).getByRole('button', { name: 'Eliminar' }).click()
    await page.getByRole('dialog', { name: '¿Eliminar 3 sonidos?' }).getByRole('button', { name: 'Eliminar' }).click()
    await expect.poll(() => toast(page, 'Se eliminaron 2 sonidos').count()).toBe(1)
    await expect.poll(() => toast(page, '1 sonido no se pudo eliminar').count()).toBe(1)
    await expect.poll(() => names(page)).toEqual([`Whoosh ${tag}`])
    const trashed = await sql`SELECT f.deleted_at IS NOT NULL AS trashed FROM sounds s JOIN files f ON f.id = s.file_id WHERE s.id = ${a.id}`
    expect(trashed[0]!.trashed).toBe(true)

    await page.goto(`${E2E_URL}/papelera`)
    await waitForHydration(page)
    await page.getByRole('button', { name: `Restaurar Boing ${tag}.mp3` }).click()
    await expect.poll(() => toast(page, 'se restauró').count()).toBe(1)
    await open(page, `/soundboard?buscar=${encodeURIComponent(`comedia ${tag}`)}`)
    await expect.poll(() => names(page)).toEqual([`Boing ${tag}`, `Whoosh ${tag}`])
    await page.close()
  })
})

describe('soundboard · packs y calendario', () => {
  const tag = runId()
  const packName = `Concurso ${tag}`
  const dayTitle = `Dinámicas ${tag}`

  it('crea un pack desde la selección, un admin lo adjunta a un día y el detalle lo abre en el soundboard', async () => {
    const owner = await profileUserId(email(EDITOR))
    await seedSound(owner, `Correcto ${tag}`, `Juegos ${tag}`)
    await seedSound(owner, `Incorrecto ${tag}`, `Juegos ${tag}`)
    const editor = await pageAs('editor', EDITOR)
    await open(editor, `/soundboard?buscar=${encodeURIComponent(`juegos ${tag}`)}`)
    for (const sound of [`Correcto ${tag}`, `Incorrecto ${tag}`]) await card(editor, sound).getByRole('checkbox').check()
    await editor.getByRole('region', { name: 'Selección' }).getByRole('button', { name: 'Agregar a pack' }).click()
    const dialog = editor.getByRole('dialog', { name: 'Agregar 2 sonidos a un pack' })
    await dialog.getByLabel('Nombre del pack').fill(packName)
    await dialog.getByRole('button', { name: 'Crear y agregar' }).click()
    await expect.poll(() => toast(editor, `Se creó el pack «${packName}»`).count()).toBe(1)
    await editor.close()

    const admin = await pageAs('admin', ADMIN)
    const [{ date }] = await sql`SELECT to_char((now() AT TIME ZONE 'America/Monterrey')::date + 5, 'YYYY-MM-DD') AS date` as { date: string }[]
    await admin.goto(`${E2E_URL}/calendario/nuevo?fecha=${date}`)
    await waitForHydration(admin)
    const form = admin.getByRole('main')
    await form.getByLabel('Título del evento').fill(dayTitle)
    await form.getByRole('radio', { name: 'Especial' }).check()
    await form.getByLabel('Inicio del rango 1').fill('09:00')
    await form.getByLabel('Fin del rango 1').fill('11:00')
    await form.getByRole('tab', { name: 'Sonidos' }).click()
    await form.getByRole('checkbox', { name: packName }).check()
    await form.getByRole('button', { name: 'Agendar día' }).click()
    await expect.poll(() => toast(admin, `Se agendó «${dayTitle}»`).count()).toBe(1)
    await admin.close()

    const viewer = await pageAs('editor', OTHER)
    await viewer.goto(`${E2E_URL}/calendario?vista=lista`)
    await waitForHydration(viewer)
    await viewer.getByRole('list', { name: 'Próximos días' }).getByRole('button', { name: new RegExp(`^Ver ${dayTitle}`) }).click()
    const detail = viewer.getByRole('dialog')
    await expect.poll(() => detail.getByText('Pack de sonidos · 2 sonidos').isVisible()).toBe(true)
    expect(await detail.getByRole('list', { name: `Contenido de ${packName}` }).innerText()).toContain(`Correcto ${tag}`)
    await detail.getByRole('link', { name: `Abrir ${packName} en el soundboard` }).click()
    await viewer.waitForURL(url => url.pathname === '/soundboard' && !!url.searchParams.get('pack'))
    await waitForHydration(viewer)
    await expect.poll(() => names(viewer)).toEqual([`Correcto ${tag}`, `Incorrecto ${tag}`])
    // Pack ajeno: no ofrece renombrar ni eliminar, y la API responde 403.
    expect(await viewer.getByRole('button', { name: `Acciones del pack ${packName}` }).count()).toBe(0)
    const packId = new URL(viewer.url()).searchParams.get('pack')!
    expect((await apiAs(viewer, `/api/soundboard/packs/${packId}`, { method: 'PATCH', body: JSON.stringify({ name: 'Otro' }) })).status).toBe(403)
    expect((await apiAs(viewer, `/api/soundboard/packs/${packId}`, { method: 'DELETE' })).status).toBe(403)
    // Borrar el sonido de otra persona: se salta.
    const [sound] = await sql`SELECT id FROM sounds WHERE name = ${`Correcto ${tag}`}`
    const res = await apiAs(viewer, '/api/soundboard/sonidos/papelera', { method: 'POST', body: JSON.stringify({ ids: [sound!.id] }) })
    expect(await res.json()).toEqual({ trashed: 0, skipped: [sound!.id] })
    await viewer.close()

    // Su autor borra el pack: la cascada quita el adjunto y el día se queda.
    const author = await pageAs('editor', EDITOR)
    expect((await apiAs(author, `/api/soundboard/packs/${packId}`, { method: 'DELETE' })).status).toBe(204)
    await author.close()
    const [day] = await sql`SELECT (SELECT count(*)::int FROM work_day_materials m WHERE m.work_day_id = d.id) AS materials FROM work_days d WHERE d.title = ${dayTitle}`
    expect(day!.materials).toBe(0)
  })
})

describe('soundboard · sin sesión', () => {
  it('la página lleva a login y la API responde 401', async () => {
    const page = await createPage()
    await page.goto(`${E2E_URL}/soundboard`)
    await page.waitForURL(url => url.pathname === '/login')
    await page.close()
    for (const path of ['/api/soundboard/sonidos', '/api/soundboard/packs']) expect((await fetch(`${E2E_URL}${path}`)).status).toBe(401)
    const post = await fetch(`${E2E_URL}/api/soundboard/carpeta`, { method: 'POST', headers: { origin: E2E_URL } })
    expect(post.status).toBe(401)
  })
})
