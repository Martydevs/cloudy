// Chat en el navegador contra el stub de OpenRouter y la rama de pruebas de Neon (tarea 6.1).
import { randomUUID } from 'node:crypto'
import { createPage, setup } from '@nuxt/test-utils/e2e'
import type { Page, Request } from 'playwright-core'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { AssistantThreadDetail } from '../../shared/types/api'
import { assistantCalls, E2E_URL, email, ensureAccount, login, resetStub, runId, setProfile, setStubMode, signedInAs, testSql, viewports, waitForHydration } from './setup/fixtures'

await setup({ host: E2E_URL, browser: true })

const assistantUrl = `${E2E_URL}/asistente`
const threadPath = /^\/asistente\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i
const stubReply = 'Respuesta del asistente 1.'
const composer = (page: Page) => page.getByLabel('Mensaje para el asistente')
const thread = (page: Page) => page.getByRole('log', { name: 'Conversación' })
const recents = (page: Page) => page.getByRole('region', { name: 'Recientes' })
const reply = (page: Page) => thread(page).locator('[data-role="assistant"]')
const missingChat = (page: Page) => page.getByRole('heading', { name: 'Este chat ya no está' })

let editor: Page

/** Cada prueba abre su propio chat por la caja, con la misma sesión del editor. */
async function startChat(text: string) {
  await composer(editor).fill(text)
  await editor.getByRole('button', { name: 'Enviar', exact: true }).click()
  await editor.waitForURL(url => threadPath.test(url.pathname))
  await thread(editor).locator('[data-role="user"]').getByText(text, { exact: false }).waitFor()
  return editor.url()
}

/** El fin del flujo llega al navegador antes de que termine la escritura en Neon. */
async function waitForSavedThread(page: Page, messageCount: number) {
  const id = new URL(page.url()).pathname.split('/').at(-1)
  await expect.poll(async () => {
    const response = await page.request.get(`${E2E_URL}/api/asistente/hilos/${id}`)
    if (!response.ok()) return null
    const saved: AssistantThreadDetail = await response.json()
    return { replying: saved.replying, count: saved.messages.length }
  }).toEqual({ replying: false, count: messageCount })
}

beforeAll(async () => {
  editor = await createPage(undefined, { viewport: viewports.desktop })
  await signedInAs(editor, 'editor', 'asistente-ui')
})

beforeEach(async () => {
  await resetStub()
  await setStubMode({ assistantDelayMs: 0 })
  await editor.goto(assistantUrl)
  await waitForHydration(editor)
})

describe('chat del asistente (UI)', () => {
  it('saluda y centra la caja; una sugerencia la llena sin enviar un mensaje', async () => {
    const greeting = editor.getByRole('heading', { level: 1, name: 'Hola, E2E' })
    const box = composer(editor)
    const suggestions = editor.getByRole('list', { name: 'Sugerencias para empezar' })
    const question = '¿Quién está asignado al próximo domingo?'
    await greeting.waitFor()
    await box.waitFor()
    await recents(editor).getByText('Todavía no tienes chats').waitFor()
    const headingBounds = (await greeting.boundingBox())!
    const boxBounds = (await box.boundingBox())!
    expect(Math.abs((headingBounds.x + headingBounds.width / 2) - (boxBounds.x + boxBounds.width / 2))).toBeLessThan(8)
    expect(await suggestions.getByRole('button').count()).toBe(4)

    const chatRequests: string[] = []
    const recordChat = (request: Request) => {
      if (new URL(request.url()).pathname === '/api/asistente/chat') chatRequests.push(request.method())
    }
    editor.on('request', recordChat)
    try {
      await suggestions.getByRole('button', { name: question, exact: true }).click()
      expect(await box.inputValue()).toBe(question)
      expect(await box.evaluate(element => element === document.activeElement)).toBe(true)
      expect(await editor.getByRole('button', { name: 'Enviar', exact: true }).isEnabled()).toBe(true)
      expect(new URL(editor.url()).pathname).toBe('/asistente')
      expect(chatRequests).toEqual([])
      expect(await assistantCalls()).toEqual([])
    }
    finally {
      editor.off('request', recordChat)
    }
  })

  it('abre el hilo, transmite la respuesta, marca el chat en Recientes y conserva el orden al recargar', async () => {
    const question = '¿Qué canciones hay en nuestras colecciones?'
    const url = await startChat(question)
    await reply(editor).getByText(stubReply, { exact: true }).waitFor()
    const current = recents(editor).getByRole('link', { name: question, exact: true })
    await expect.poll(() => current.getAttribute('aria-current')).toBe('page')
    expect(await current.getAttribute('href')).toBe(new URL(url).pathname)

    await waitForSavedThread(editor, 2)
    const reload = await editor.reload()
    expect(reload?.headers()['cache-control']).toBe('private, no-store')
    await reply(editor).getByText(stubReply, { exact: true }).waitFor()
    const rows = thread(editor).locator('[data-role]')
    expect(await rows.evaluateAll(elements => elements.map(element => element.getAttribute('data-role')))).toEqual(['user', 'assistant'])
    expect(await rows.first().textContent()).toContain(question)
    expect(await rows.last().textContent()).toContain(stubReply)
  })

  it('muestra la consulta al calendario y envía al modelo el resultado sin correos ni ids', async () => {
    // Un día de trabajo real con una persona asignada: con el calendario vacío «sin correos ni ids» no probaría nada.
    const sql = testSql()
    const [member] = await sql`SELECT user_id, name FROM profiles WHERE email = ${email('asistente-ui')}` as { user_id: string, name: string }[]
    const dayTitle = `Asistente ${runId()}`
    const [workDay] = await sql`INSERT INTO work_days (title, work_date, kind, created_by)
      VALUES (${dayTitle}, current_date, 'normal'::work_day_kind, ${member!.user_id})
      RETURNING id` as { id: string }[]
    await sql`INSERT INTO work_day_slots (work_day_id, start_time, end_time) VALUES (${workDay!.id}, '09:00', '11:00')`
    await sql`INSERT INTO work_day_members (work_day_id, user_id) VALUES (${workDay!.id}, ${member!.user_id})`

    await setStubMode({ scenario: 'consulta', assistantDelayMs: 0 })
    await startChat('¿Quién está asignado el domingo?')
    const lookup = reply(editor).locator('[data-lookup="consultarCalendario"]')
    await lookup.getByRole('button', { name: /Calendario consultado/ }).waitFor()
    expect(await lookup.getByRole('link', { name: /Ver en Cloudy/ }).getAttribute('href')).toMatch(/^\/calendario\?fecha=\d{4}-\d{2}-\d{2}$/)
    await reply(editor).getByText('Según el calendario, no hay nadie asignado todavía.', { exact: true }).waitFor()

    const calls = await assistantCalls()
    expect(calls.map(call => call.toolResults)).toEqual([0, 1])
    expect(calls.every(call => !call.leaks && !call.system)).toBe(true)
    expect(calls[0]!.tools).toContain('consultarCalendario')
    // El resultado que leyó el modelo trae el día y a la persona por su nombre; ni su correo ni su id.
    const sent = calls[1]!.toolContent
    expect(sent).toContain(dayTitle)
    expect(sent).toContain(member!.name)
    expect(sent).not.toContain(email('asistente-ui'))
    expect(sent).not.toContain(member!.user_id)
    expect(sent).not.toContain(workDay!.id)
  })

  it('Detener corta la respuesta en curso y conserva el texto parcial al recargar', async () => {
    // El navegador debe tener tiempo de pulsar Detener entre los pocos trozos de la respuesta del stub.
    await setStubMode({ assistantDelayMs: 1_000 })
    await startChat('Quiero detener esta respuesta')
    const text = reply(editor).getByText(/^Respuesta\b/)
    await text.waitFor()
    const stop = editor.getByRole('button', { name: 'Detener', exact: true })
    await stop.click()
    await stop.waitFor({ state: 'hidden' })
    const partial = (await text.innerText()).trim()
    expect(partial.length).toBeGreaterThan(0)
    expect(partial.length).toBeLessThan(stubReply.length)
    expect(stubReply.startsWith(partial)).toBe(true)

    await waitForSavedThread(editor, 2)
    await editor.reload()
    await expect.poll(() => text.innerText().then(value => value.trim())).toBe(partial)
  })

  it('reintenta un fallo del modelo sin duplicar el mensaje de la persona', async () => {
    await setStubMode({ scenario: 'asistente-falla', assistantDelayMs: 0 })
    const question = '¿Puedes responder si vuelvo a intentarlo?'
    await startChat(question)
    const alert = editor.locator('[role="alert"][data-code="reply_failed"]')
    const retry = alert.getByRole('button', { name: 'Reintentar', exact: true })
    await retry.waitFor()
    await waitForSavedThread(editor, 1)
    const failures = (await assistantCalls()).length

    await setStubMode({ assistantDelayMs: 0 })
    await retry.click()
    await reply(editor).getByText(`Respuesta del asistente ${failures + 1}.`, { exact: true }).waitFor()
    await alert.waitFor({ state: 'hidden' })
    const userMessages = thread(editor).locator('[data-role="user"]')
    expect(await userMessages.count()).toBe(1)
    expect(await userMessages.first().textContent()).toContain(question)
    await waitForSavedThread(editor, 2)
  })

  it('permite cambiar y quitar la valoración y la restaura al recargar', async () => {
    await startChat('Quiero valorar la respuesta')
    await waitForSavedThread(editor, 2)
    const useful = reply(editor).getByRole('button', { name: 'Útil', exact: true })
    const notUseful = reply(editor).getByRole('button', { name: 'No útil', exact: true })
    const rating = async (button: typeof useful, method: 'PUT' | 'DELETE') => {
      const [response] = await Promise.all([
        editor.waitForResponse(response => response.url().endsWith('/valoracion') && response.request().method() === method),
        button.click(),
      ])
      expect(response.status()).toBe(204)
    }

    await rating(useful, 'PUT')
    expect(await useful.getAttribute('aria-pressed')).toBe('true')
    await rating(notUseful, 'PUT')
    expect(await useful.getAttribute('aria-pressed')).toBe('false')
    expect(await notUseful.getAttribute('aria-pressed')).toBe('true')
    await editor.reload()
    await expect.poll(() => notUseful.getAttribute('aria-pressed')).toBe('true')

    await rating(notUseful, 'DELETE')
    expect(await notUseful.getAttribute('aria-pressed')).toBe('false')
    await editor.reload()
    await expect.poll(() => notUseful.getAttribute('aria-pressed')).toBe('false')
    expect(await useful.getAttribute('aria-pressed')).toBe('false')
  })

  it('confirma la eliminación en Recientes y el enlace antiguo queda sin chat', async () => {
    const title = 'Chat para eliminar'
    const url = await startChat(title)
    await waitForSavedThread(editor, 2)
    const link = recents(editor).getByRole('link', { name: title, exact: true })
    await link.waitFor()
    await recents(editor).getByRole('button', { name: `Acciones del chat «${title}»` }).click()
    await editor.getByRole('menuitem', { name: 'Eliminar chat' }).click()
    await editor.getByRole('dialog', { name: '¿Eliminar este chat?' }).getByRole('button', { name: 'Eliminar chat' }).click()
    await editor.locator('[data-toast-region]').getByText('Chat eliminado', { exact: true }).waitFor()
    await editor.waitForURL(url => url.pathname === '/asistente')
    await link.waitFor({ state: 'detached' })
    await editor.goto(url)
    await missingChat(editor).waitFor()
  })

  it('otro editor ve el estado de chat ausente al abrir el enlace privado', async () => {
    const url = await startChat('Conversación privada del primer editor')
    await waitForSavedThread(editor, 2)
    const other = await createPage()
    try {
      await signedInAs(other, 'editor', 'asistente-ui-otro')
      await other.goto(url)
      await missingChat(other).waitFor()
      expect(await thread(other).count()).toBe(0)
    }
    finally {
      await other.close()
    }
  })

  it('protege el inicio y el hilo para visitas sin sesión y cuentas pendientes', async () => {
    const page = await createPage()
    const paths = [assistantUrl, `${assistantUrl}/${randomUUID()}`]
    try {
      for (const url of paths) {
        await page.goto(url)
        await page.waitForURL(url => url.pathname === '/login')
      }

      const creds = { name: 'E2E asistente pendiente', email: email('asistente-ui-pendiente') }
      await ensureAccount(creds)
      await setProfile(creds.email, { status: 'pending', role: null })
      await login(page, creds)
      for (const url of paths) {
        await page.goto(url)
        await page.waitForURL(url => url.pathname === '/pendiente')
        await page.getByRole('heading', { name: 'Tu cuenta está pendiente de aprobación' }).waitFor()
      }
    }
    finally {
      await page.close()
    }
  })

  // El saneado real (marked + DOMPurify) solo corre en un navegador: las pruebas de componentes usan un doble de DOMPurify.
  it('una respuesta con HTML, scripts y enlaces hostiles se pinta sin ejecutar nada', async () => {
    const hostile = [
      'Texto **seguro**.',
      '<script>window.__pwned = 1</script>',
      '<img src="x" onerror="window.__pwned = 2">',
      '[trampa](javascript:window.__pwned=3)',
      '[Cloudy](https://example.com/pagina)',
    ].join('\n\n')
    await setStubMode({ assistantText: hostile, assistantDelayMs: 0 })
    await startChat('Prueba de saneado')
    const answer = reply(editor)
    // El enlace normal aparece cuando el Markdown ya se pintó (antes de eso es texto plano).
    const link = answer.getByRole('link', { name: 'Cloudy', exact: true })
    await link.waitFor()
    expect(await link.getAttribute('href')).toBe('https://example.com/pagina')
    expect(await link.getAttribute('target')).toBe('_blank')
    expect(await link.getAttribute('rel')).toBe('noopener noreferrer')
    expect(await answer.locator('strong').textContent()).toBe('seguro')
    expect(await answer.locator('script, img, iframe, style, form').count()).toBe(0)
    const hrefs = await answer.locator('a').evaluateAll(links => links.map(a => a.getAttribute('href') ?? ''))
    expect(hrefs.filter(href => /^\s*javascript:/i.test(href))).toEqual([])
    expect(await answer.locator('[onerror], [onclick], [onload]').count()).toBe(0)
    expect(await editor.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined()
    await waitForSavedThread(editor, 2)
  })

  // El runner siempre inyecta la clave del stub. La clave ausente se prueba en assistant-chat.spec.ts (Nuxt).
  it('un preset rechazado muestra que el asistente no está disponible y no ofrece reintentar', async () => {
    await setStubMode({ scenario: 'clave-rechazada' })
    await startChat('Prueba del preset rechazado')
    const alert = editor.locator('[role="alert"][data-code="not_configured"]')
    await alert.getByText(/El asistente no está disponible por ahora/).waitFor()
    expect(await alert.getByRole('button', { name: 'Reintentar' }).count()).toBe(0)
    expect(await reply(editor).count()).toBe(0)
    await waitForSavedThread(editor, 1)
  })
})
