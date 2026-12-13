// US1 — Subir, organizar y encontrar archivos del equipo.
import { createPage, setup } from '@nuxt/test-utils/e2e'
import type { Page } from 'playwright-core'
import { describe, expect, it } from 'vitest'
import { E2E_URL, fixture, signedInAs, viewports, waitForHydration } from './setup/fixtures'

await setup({ host: E2E_URL, browser: true })

async function uploadFiles(page: Page, names: string[]) {
  await page.getByRole('button', { name: 'Subir', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Subir archivos' })
  await dialog.getByLabel('Elegir archivos', { exact: true }).setInputFiles(names.map(fixture))
  return dialog
}

async function waitForQueue(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Subir archivos' })
  await expect.poll(() => dialog.getByText(/Subiendo|Verificando|En espera/).count(), { timeout: 60_000 }).toBe(0)
  return dialog
}

async function itemAction(page: Page, itemName: string, action: string) {
  await page.getByRole('button', { name: `Acciones de ${itemName}`, exact: true }).click()
  await page.getByRole('menuitem', { name: action }).click()
}

describe('US1 · archivos del equipo', () => {
  it('flujo completo: carpeta, subida, vista previa, búsqueda, filtros, organización y papelera', async () => {
    const page = await createPage(undefined, { viewport: viewports.desktop, acceptDownloads: true })
    await signedInAs(page, 'editor', 'files-editor')
    await page.goto(`${E2E_URL}/archivos`)
    await waitForHydration(page)

    // Crear la carpeta "Domingo" y entrar.
    await page.getByRole('button', { name: 'Nueva carpeta' }).first().click()
    await page.getByLabel('Nombre de la carpeta').fill('Domingo')
    await page.getByRole('button', { name: 'Crear carpeta' }).click()
    await page.getByRole('link', { name: 'Abrir carpeta Domingo' }).click()
    await page.waitForURL(/\/archivos\/[0-9a-f-]{36}$/)
    // Mientras carga la carpeta sigue visible la página anterior: se espera su título.
    await expect.poll(() => page.getByRole('heading', { name: 'Domingo', level: 1 }).isVisible()).toBe(true)
    const folderUrl = page.url()

    // Subir tres archivos a la vez con progreso.
    await uploadFiles(page, ['foto.jpg', 'audio.mp3', 'deck.pptx'])
    const dialog = await waitForQueue(page)
    expect(await dialog.getByText(/· Listo$/).count()).toBe(3)
    await dialog.getByRole('button', { name: 'Listo' }).click()

    for (const name of ['foto.jpg', 'audio.mp3', 'deck.pptx']) {
      await expect.poll(() => page.getByRole('link', { name: `Abrir ${name}` }).isVisible()).toBe(true)
    }
    // Miniatura generada en el navegador.
    await expect.poll(() => page.getByRole('img', { name: 'foto.jpg' }).isVisible()).toBe(true)

    // La tarjeta de la carpeta cuenta sus elementos (T162, defecto 1: decía «0 elementos» siempre).
    await page.goto(`${E2E_URL}/archivos`)
    await waitForHydration(page)
    await expect.poll(() => page.getByRole('link', { name: 'Abrir carpeta Domingo' }).textContent()).toContain('3 elementos')
    await page.goto(folderUrl)
    await waitForHydration(page)

    // La vista de lista muestra quién subió, fecha y tamaño.
    await page.getByRole('button', { name: 'Ver en lista' }).click()
    const row = page.getByRole('listitem').filter({ hasText: 'audio.mp3' })
    await expect.poll(() => row.textContent()).toMatch(/E2E files-editor · .+ · 16,\d KB/)
    await page.getByRole('button', { name: 'Ver en cuadrícula' }).click()

    // Reproducir el MP3.
    await page.getByRole('link', { name: 'Abrir audio.mp3' }).click()
    await page.waitForURL(/\/archivos\/ver\//)
    // El audio suena en el reproductor de toda la app (sigue al salir de la página): su botón y su posición.
    await expect.poll(() => page.getByRole('button', { name: 'Reproducir audio.mp3' }).count()).toBe(1)
    await expect.poll(() => page.getByLabel('Posición', { exact: true }).count()).toBe(1)
    await page.goto(folderUrl)
    await waitForHydration(page)

    // Buscar "dom" en todo el drive desde la barra superior encuentra la carpeta (en una carpeta el panel abre en
    // «Esta página»: se elige «Global»).
    const search = page.getByRole('combobox', { name: 'Buscar' })
    await search.click()
    await page.getByRole('radio', { name: 'Global' }).check()
    await search.fill('dom')
    await search.press('Enter')
    await page.waitForURL(url => url.pathname === '/archivos' && url.searchParams.get('q') === 'dom')
    await expect.poll(() => page.getByRole('link', { name: 'Abrir carpeta Domingo' }).isVisible()).toBe(true)
    await page.goto(folderUrl)
    await waitForHydration(page)

    // Filtrar por Audio deja solo el MP3.
    await page.getByRole('button', { name: 'Audio', exact: true }).click()
    await expect.poll(() => page.getByRole('link', { name: /^Abrir .+\.(jpg|mp3|pptx)$/ }).count()).toBe(1)
    expect(await page.getByRole('link', { name: 'Abrir audio.mp3' }).isVisible()).toBe(true)
    await page.getByRole('button', { name: 'Todos', exact: true }).click()

    // Ordenar por tamaño (mayor primero): el MP3 es el más pesado.
    await page.getByLabel('Ordenar por').selectOption('size-desc')
    // Se compara el orden completo: por nombre el MP3 también va primero, así que mirar solo el
    // primero podría pasar con los datos anteriores.
    const fileOrder = () => page.getByRole('link', { name: /^Abrir .+\.(jpg|mp3|pptx)$/ })
      .evaluateAll(links => links.map(link => link.getAttribute('aria-label')))
    await expect.poll(fileOrder).toEqual(['Abrir audio.mp3', 'Abrir foto.jpg', 'Abrir deck.pptx'])

    // Renombrar conserva la extensión.
    await itemAction(page, 'deck.pptx', 'Renombrar')
    await page.getByLabel('Nombre nuevo').fill('presentacion')
    await page.getByRole('button', { name: 'Renombrar' }).click()
    await expect.poll(() => page.getByRole('link', { name: 'Abrir presentacion.pptx' }).isVisible()).toBe(true)

    // Mover a una subcarpeta.
    await page.getByRole('button', { name: 'Nueva carpeta' }).first().click()
    await page.getByLabel('Nombre de la carpeta').fill('Fotos')
    await page.getByRole('button', { name: 'Crear carpeta' }).click()
    await expect.poll(() => page.getByRole('link', { name: 'Abrir carpeta Fotos' }).isVisible()).toBe(true)
    await itemAction(page, 'foto.jpg', 'Mover')
    await page.getByRole('radio', { name: 'Fotos' }).click()
    await page.getByRole('button', { name: 'Mover aquí' }).click()
    await expect.poll(() => page.getByRole('link', { name: 'Abrir foto.jpg' }).count()).toBe(0)

    // Descargar.
    const download = page.waitForEvent('download')
    await itemAction(page, 'audio.mp3', 'Descargar')
    expect((await download).suggestedFilename()).toBe('audio.mp3')

    // El mismo nombre otra vez recibe sufijo.
    await uploadFiles(page, ['audio.mp3'])
    await (await waitForQueue(page)).getByRole('button', { name: 'Listo' }).click()
    await expect.poll(() => page.getByRole('link', { name: 'Abrir audio (2).mp3' }).isVisible()).toBe(true)

    // Eliminar pide confirmación y lo quita de la lista.
    await itemAction(page, 'audio (2).mp3', 'Eliminar')
    await page.getByRole('dialog', { name: '¿Eliminar «audio (2).mp3»?' }).getByRole('button', { name: 'Enviar a la papelera' }).click()
    await expect.poll(() => page.getByRole('link', { name: 'Abrir audio (2).mp3' }).count()).toBe(0)

    // Un ejecutable renombrado a .jpg se rechaza tras subir y no aparece.
    const fake = await uploadFiles(page, ['falso.jpg'])
    await waitForQueue(page)
    await expect.poll(() => fake.getByText('El contenido no corresponde al tipo de archivo').isVisible()).toBe(true)
    await fake.getByRole('button', { name: 'Listo' }).click()
    expect(await page.getByRole('link', { name: 'Abrir falso.jpg' }).count()).toBe(0)

    await page.close()
  })

  it('subir desde un teléfono (360 px)', async () => {
    const page = await createPage(undefined, { viewport: viewports.phone })
    await signedInAs(page, 'editor', 'files-phone')
    await page.goto(`${E2E_URL}/archivos`)
    await waitForHydration(page)
    await uploadFiles(page, ['notas.txt'])
    await (await waitForQueue(page)).getByRole('button', { name: 'Listo' }).click()
    await expect.poll(() => page.getByRole('link', { name: /^Abrir notas( \(\d+\))?\.txt$/ }).first().isVisible()).toBe(true)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)
    await page.close()
  })

  // HEIC → JPEG al subir: la foto se guarda como JPEG y la HEIC no se sube. Chromium no es un dispositivo Apple: la HEIC
  // se convierte igual porque su firma es de HEIC (`heic-to` es wasm y corre en cualquier navegador).
  it('una HEIC se convierte y se guarda como JPEG, con miniatura y vista previa normales', async () => {
    const page = await createPage(undefined, { viewport: viewports.desktop })
    await signedInAs(page, 'editor', 'files-heic')
    await page.goto(`${E2E_URL}/archivos`)
    await waitForHydration(page)

    const tickets: Record<string, unknown>[] = []
    const puts: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/uploads') tickets.push(request.postDataJSON())
      if (request.method() === 'PUT') puts.push(new URL(request.url()).pathname)
    })

    await uploadFiles(page, ['nota.heic'])
    const dialog = await waitForQueue(page)
    // La cola ya muestra el nombre del JPEG (el aviso «subido» también lo nombra y, con el modal abierto, vive dentro de él).
    expect(await dialog.getByRole('list', { name: 'Archivos en la cola de subida' }).getByText('nota.jpg').count()).toBe(1)
    await dialog.getByRole('button', { name: 'Listo' }).click()

    expect(tickets).toEqual([expect.objectContaining({ name: 'nota.jpg', mimeType: 'image/jpeg', withThumbnail: true })])
    // El original JPEG y su miniatura; ninguna HEIC ni copia aparte.
    expect(puts).toHaveLength(2)
    expect(puts.some(p => p.includes('/textsrc/'))).toBe(false)

    const card = page.getByRole('link', { name: /^Abrir nota( \(\d+\))?\.jpg$/ }).first()
    await expect.poll(() => card.getByRole('img').isVisible(), { timeout: 15_000 }).toBe(true)
    expect(await page.getByRole('link', { name: /^Abrir nota.*\.heic$/ }).count()).toBe(0)

    // El detalle lo trata como cualquier JPEG: la vista previa es el propio archivo.
    await card.click()
    await page.waitForURL(/\/archivos\/ver\//)
    const preview = page.locator('img[src$="/content"]')
    await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0), { timeout: 15_000 }).toBe(true)
    await page.close()
  })

  it('las APIs de archivos validan el tamaño y el tipo antes de firmar', async () => {
    const page = await createPage()
    await signedInAs(page, 'editor', 'files-api')
    const cookies = (await page.context().cookies()).map(c => `${c.name}=${c.value}`).join('; ')
    const post = (body: Record<string, unknown>) => fetch(`${E2E_URL}/api/uploads`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: cookies },
      body: JSON.stringify({ folderId: null, withThumbnail: false, ...body }),
    })
    expect((await post({ name: 'culto.mp4', size: 120 * 1024 * 1024, mimeType: 'video/mp4' })).status).toBe(413)
    expect((await post({ name: 'setup.exe', size: 10, mimeType: 'application/x-msdownload' })).status).toBe(415)
    expect((await post({ name: 'foto.jpg', size: 0, mimeType: 'image/jpeg' })).status).toBe(422)
    await page.close()
  })

  it('acepta tickets de audio hasta 250 MiB y rechaza archivos que exceden sus límites', async () => {
    const page = await createPage()
    await signedInAs(page, 'editor', 'files-api-size-limits')
    const cookies = (await page.context().cookies()).map(c => `${c.name}=${c.value}`).join('; ')
    const headers = { 'content-type': 'application/json', cookie: cookies, origin: E2E_URL }
    const mib = 1024 * 1024
    const ticketIds: string[] = []
    const post = (name: string, mimeType: string, size: number) => fetch(`${E2E_URL}/api/uploads`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ folderId: null, withThumbnail: false, name, mimeType, size }),
    })

    try {
      for (const size of [100 * mib + 1, 250 * mib]) {
        const response = await post('audio.mp3', 'audio/mpeg', size)
        expect(response.status).toBe(201)
        const ticket = await response.json() as { fileId: string, uploadUrl: string }
        ticketIds.push(ticket.fileId)
        expect(ticket.fileId).toBeTruthy()
        expect(ticket.uploadUrl).toBeTruthy()
      }
      expect((await post('audio.mp3', 'audio/mpeg', 250 * mib + 1)).status).toBe(413)
      expect((await post('video.mp4', 'video/mp4', 100 * mib + 1)).status).toBe(413)
    } finally {
      for (const id of ticketIds) {
        await fetch(`${E2E_URL}/api/uploads/${id}`, { method: 'DELETE', headers })
      }
      await page.close()
    }
  })
})
