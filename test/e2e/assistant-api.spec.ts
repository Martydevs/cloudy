// API del chat del asistente contra el stub de OpenRouter y la rama de pruebas (change `assistant-chat-foundation`, tarea
// 3.7): privacidad (otro editor y un admin reciben 404), reintento sin duplicar el mensaje, límite por persona sin llamar al
// modelo, 409 con una respuesta en curso, chat lleno, preset rechazado y una consulta al calendario sin correos ni ids.
// Las sesiones salen de `signedInAs` (una vez por archivo); nunca se llama a la API de autenticación directamente.
import { randomUUID } from 'node:crypto'
import { createPage, setup } from '@nuxt/test-utils/e2e'
import type { Page } from 'playwright-core'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { assistantCalls, E2E_URL, profileUserId, resetStub, searchCalls, setStubMode, signedInAs, testSql } from './setup/fixtures'
import type { Credentials } from './setup/fixtures'

await setup({ host: E2E_URL, browser: true })

const sql = testSql()
let editor: Page
let other: Page
let admin: Page
let editorCreds: Credentials

interface StoredThread { id: string, title: string, messages: { id: string, role: string, webSearch: boolean, parts: { type: string, text?: string }[], rating: string | null }[] }

/** Envía un mensaje y devuelve el estado y el cuerpo transmitido completo (texto SSE). */
async function send(page: Page, body: { threadId: string, messageId: string, text: string, webSearch?: boolean }) {
  const response = await page.request.post(`${E2E_URL}/api/asistente/chat`, { data: body })
  return { status: response.status(), text: await response.text() }
}

/** Texto de la respuesta: los `text-delta` del flujo de mensajes de UI, juntos. */
const streamedText = (sse: string) => sse.split('\n')
  .filter(line => line.startsWith('data: {'))
  .map(line => JSON.parse(line.slice(6)) as { type: string, delta?: string })
  .filter(event => event.type === 'text-delta')
  .map(event => event.delta)
  .join('')

const thread = (page: Page, id: string) => page.request.get(`${E2E_URL}/api/asistente/hilos/${id}`)

/** Espera a que la respuesta quede guardada (se guarda al terminar, en segundo plano) y devuelve el chat. */
async function storedThread(page: Page, id: string, messages: number): Promise<StoredThread> {
  let stored: StoredThread | null = null
  await expect.poll(async () => {
    const response = await thread(page, id)
    stored = response.ok() ? await response.json() as StoredThread : null
    return stored?.messages.length ?? 0
  }).toBe(messages)
  return stored!
}

beforeAll(async () => {
  editor = await createPage()
  editorCreds = await signedInAs(editor, 'editor', 'asistente-api')
  other = await createPage()
  await signedInAs(other, 'editor', 'asistente-api-otro')
  admin = await createPage()
  await signedInAs(admin, 'admin', 'asistente-api-admin')
})

beforeEach(async () => {
  await resetStub()
  await setStubMode({ assistantDelayMs: 0 })
})

describe('chat del asistente (API)', () => {
  it('guarda el mensaje y la respuesta; el título es el primer mensaje y el chat aparece en «Recientes»', async () => {
    const threadId = randomUUID()
    const result = await send(editor, { threadId, messageId: randomUUID(), text: '¿Quién está asignado el domingo?' })
    expect(result.status).toBe(200)
    expect(streamedText(result.text)).toBe('Respuesta del asistente 1.')
    const stored = await storedThread(editor, threadId, 2)
    expect(stored.title).toBe('¿Quién está asignado el domingo?')
    expect(stored.messages.map(m => m.role)).toEqual(['user', 'assistant'])
    const list = await (await editor.request.get(`${E2E_URL}/api/asistente/hilos`)).json() as { items: { id: string }[] }
    expect(list.items[0]!.id).toBe(threadId)
    // El modelo recibe el preset, las siete consultas, ningún mensaje de sistema y nada de correos ni ids.
    const [call] = await assistantCalls()
    expect(call).toMatchObject({ model: '@preset/cloudy-assistant', stream: true, system: false, leaks: false })
    expect(call!.tools).toHaveLength(7)
  })

  it('privacidad: otro editor y un admin reciben 404 al leer, borrar, valorar o escribir en un chat ajeno', async () => {
    const threadId = randomUUID()
    await send(editor, { threadId, messageId: randomUUID(), text: 'Mi chat privado' })
    const stored = await storedThread(editor, threadId, 2)
    const answer = stored.messages[1]!.id
    for (const page of [other, admin]) {
      expect((await thread(page, threadId)).status()).toBe(404)
      expect((await page.request.delete(`${E2E_URL}/api/asistente/hilos/${threadId}`)).status()).toBe(404)
      expect((await page.request.put(`${E2E_URL}/api/asistente/mensajes/${answer}/valoracion`, { data: { rating: 'up' } })).status()).toBe(404)
      expect((await send(page, { threadId, messageId: randomUUID(), text: 'Hola' })).status).toBe(404)
      const list = await (await page.request.get(`${E2E_URL}/api/asistente/hilos`)).json() as { items: { id: string }[] }
      expect(list.items.map(item => item.id)).not.toContain(threadId)
    }
    // El chat sigue intacto para su autor.
    expect((await storedThread(editor, threadId, 2)).messages).toHaveLength(2)
  })

  it('un fallo no guarda respuesta y «Reintentar» (mismo messageId) responde sin duplicar el mensaje', async () => {
    const threadId = randomUUID()
    const messageId = randomUUID()
    await setStubMode({ scenario: 'asistente-falla', assistantDelayMs: 0 })
    const failed = await send(editor, { threadId, messageId, text: 'Esto va a fallar' })
    expect(failed.text).toContain('"errorText":"reply_failed"')
    await storedThread(editor, threadId, 1)
    await setStubMode({ assistantDelayMs: 0 })
    const retried = await send(editor, { threadId, messageId, text: 'Esto va a fallar' })
    expect(retried.status).toBe(200)
    const stored = await storedThread(editor, threadId, 2)
    expect(stored.messages.filter(m => m.role === 'user')).toHaveLength(1)
  })

  it('solo busca el mensaje autorizado; el historial web no habilita el siguiente', async () => {
    const threadId = randomUUID()
    const ask = (text: string, webSearch?: boolean) => send(editor, { threadId, messageId: randomUUID(), text, webSearch })
    await setStubMode({ assistantText: 'PRIVADO_ASISTENTE', assistantDelayMs: 0 })
    await ask('PRIVADO_PERSONA', true)
    expect(await searchCalls()).toEqual([])
    const text = '¿Qué clima hará mañana?\nEn Monterrey.'
    await setStubMode({ scenario: 'web', assistantDelayMs: 0 })
    const result = await ask(text, true)
    expect(result.text).toContain('Fuente pública')
    expect(result.text).not.toContain('javascript:')
    const stored = await storedThread(editor, threadId, 4)
    expect(stored.messages[2]!.webSearch).toBe(true)
    expect(stored.messages[3]!.parts).toContainEqual(expect.objectContaining({ type: 'tool-buscarEnWeb', state: 'output-available' }))
    for (const flag of [false, undefined]) {
      const off = await ask('Sin permiso', flag)
      expect(off.text).toContain('Esa consulta no está disponible.')
      const last = (await assistantCalls()).at(-1)!
      expect(last.tools).not.toContain('buscarEnWeb')
      expect(last.toolContent).toContain('Dato público')
    }
    expect(await searchCalls()).toEqual([{
      query: text, type: 'auto', objective: 'Find reliable sources that answer the user’s current question.', contents: { highlights: true },
    }])
  })

  it.each([true, false])('al reintentar gana el permiso guardado %s aunque cambien el texto y el permiso', async (webSearch) => {
    const original = { threadId: randomUUID(), messageId: randomUUID(), text: 'Pregunta original', webSearch }
    await setStubMode({ scenario: 'asistente-falla', assistantDelayMs: 0 })
    await send(editor, original)
    await storedThread(editor, original.threadId, 1)
    await setStubMode({ scenario: 'web', assistantDelayMs: 0 })
    await send(editor, { ...original, webSearch: !webSearch, text: 'Texto cambiado' })
    const stored = await storedThread(editor, original.threadId, 2)
    expect(stored.messages[0]).toMatchObject({ id: original.messageId, webSearch })
    expect(await searchCalls()).toEqual(webSearch ? [expect.objectContaining({ query: original.text })] : [])
  })

  it('pasado el límite de 60 por hora responde 429 sin llamar al modelo', async () => {
    const userId = await profileUserId(editorCreds.email)
    const window = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000)
    await sql`INSERT INTO rate_limits (key, window_start, count) VALUES (${`assistant:${userId}`}, ${window.toISOString()}, 60)
      ON CONFLICT (key, window_start) DO UPDATE SET count = 60`
    try {
      const result = await send(editor, { threadId: randomUUID(), messageId: randomUUID(), text: 'Uno más', webSearch: true })
      expect(await searchCalls()).toEqual([])
      expect(result.status).toBe(429)
      expect(await assistantCalls()).toEqual([])
    }
    finally {
      await sql`UPDATE rate_limits SET count = 0 WHERE key = ${`assistant:${userId}`}`
    }
  })

  it('con una respuesta en curso responde 409 reply_in_progress sin llamar al modelo', async () => {
    const threadId = randomUUID()
    await send(editor, { threadId, messageId: randomUUID(), text: 'Primero' })
    await storedThread(editor, threadId, 2)
    await sql`UPDATE assistant_threads SET reply_started_at = now() WHERE id = ${threadId}`
    await resetStub()
    const result = await send(editor, { threadId, messageId: randomUUID(), text: 'Segundo' })
    expect(result.status).toBe(409)
    expect(JSON.parse(result.text).data.code).toBe('reply_in_progress')
    expect(await assistantCalls()).toEqual([])
  })

  it('un chat con 199 mensajes o más responde 409 chat_full sin guardar ni llamar al modelo', async () => {
    const threadId = randomUUID()
    await send(editor, { threadId, messageId: randomUUID(), text: 'Llenar' })
    await storedThread(editor, threadId, 2)
    await sql`INSERT INTO assistant_messages (id, thread_id, role, parts, seq)
      SELECT gen_random_uuid(), ${threadId}::uuid, 'user', '[]'::jsonb, s FROM generate_series(3, 199) s`
    await resetStub()
    const result = await send(editor, { threadId, messageId: randomUUID(), text: 'Ya no cabe' })
    expect(result.status).toBe(409)
    expect(JSON.parse(result.text).data.code).toBe('chat_full')
    expect(await assistantCalls()).toEqual([])
    const [{ count }] = await sql`SELECT count(*)::int AS count FROM assistant_messages WHERE thread_id = ${threadId}` as [{ count: number }]
    expect(count).toBe(199)
  })

  it('preset rechazado: el flujo termina con not_configured y no queda respuesta guardada', async () => {
    const threadId = randomUUID()
    await setStubMode({ scenario: 'clave-rechazada' })
    const result = await send(editor, { threadId, messageId: randomUUID(), text: 'Hola' })
    expect(result.text).toContain('"errorText":"not_configured"')
    expect((await storedThread(editor, threadId, 1)).messages[0]!.role).toBe('user')
  })

  it('una consulta al calendario: fila de la consulta guardada, resultado al modelo sin correos ni ids', async () => {
    const threadId = randomUUID()
    await setStubMode({ scenario: 'consulta', assistantDelayMs: 0 })
    const result = await send(editor, { threadId, messageId: randomUUID(), text: '¿Quién va el domingo?' })
    expect(streamedText(result.text)).toContain('Según el calendario')
    const stored = await storedThread(editor, threadId, 2)
    expect(stored.messages[1]!.parts.some(p => p.type === 'tool-consultarCalendario')).toBe(true)
    const calls = await assistantCalls()
    expect(calls.map(c => c.toolResults)).toEqual([0, 1])
    expect(calls.every(c => !c.leaks)).toBe(true)
  })

  it('valorar: una por persona, se cambia y se quita; borrar el chat lo deja en 404', async () => {
    const threadId = randomUUID()
    await send(editor, { threadId, messageId: randomUUID(), text: 'Valórame' })
    const answer = (await storedThread(editor, threadId, 2)).messages[1]!.id
    const rate = (rating: string) => editor.request.put(`${E2E_URL}/api/asistente/mensajes/${answer}/valoracion`, { data: { rating } })
    expect((await rate('up')).status()).toBe(204)
    expect((await rate('down')).status()).toBe(204)
    expect((await storedThread(editor, threadId, 2)).messages[1]!.rating).toBe('down')
    expect((await editor.request.delete(`${E2E_URL}/api/asistente/mensajes/${answer}/valoracion`)).status()).toBe(204)
    expect((await storedThread(editor, threadId, 2)).messages[1]!.rating).toBeNull()
    expect((await editor.request.delete(`${E2E_URL}/api/asistente/hilos/${threadId}`)).status()).toBe(204)
    expect((await thread(editor, threadId)).status()).toBe(404)
  })
})
