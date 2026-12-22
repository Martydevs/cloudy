// Chats del asistente (`server/utils/assistant-threads.ts`): privacidad por dueño, turno de respuesta, mensaje idempotente,
// tope de mensajes y valoraciones, con el doble de drizzle (sin base de datos real; los e2e cubren la base).
import { afterEach, describe, expect, it } from 'vitest'
import { vi } from 'vitest'
import {
  beginAssistantTurn,
  clearAssistantRating,
  deleteAssistantThread,
  getAssistantThread,
  listAssistantThreads,
  saveAssistantReply,
  setAssistantRating,
  turnProblem,
} from '../../server/utils/assistant-threads'
import { ASSISTANT_THREADS_PAGE } from '../../shared/constants/assistant'
import { expectStatus, installNitro, sqlText, UUID, UUID2 } from './helpers/nitro'

const MSG = 'c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f'
const turn = { userId: 'u1', threadId: UUID, messageId: MSG, text: '¿Quién está asignado el domingo?', webSearch: false }
const at = new Date('2026-12-01T10:00:00.000Z')

afterEach(() => {
  vi.unstubAllGlobals()
})

/** Texto de todas las cláusulas `where` y sentencias crudas, para afirmar que filtran por dueño. */
function statements(fake: ReturnType<typeof installNitro>) {
  return [
    ...fake.calls.filter(c => c.method === 'where').map(c => sqlText(c.args[0])),
    ...fake.db.execute.mock.calls.map(c => sqlText((c as unknown[])[0])),
  ]
}

describe('turnProblem', () => {
  it('sin el mensaje guardado: chat lleno si ya hay 199 o más, si no el id estaba en otro chat', () => {
    expect(turnProblem(Array.from({ length: 199 }, () => ({ role: 'user' })), -1)).toBe('chat_full')
    expect(turnProblem(Array.from({ length: 198 }, () => ({ role: 'user' })), -1)).toBe('message_conflict')
  })

  it('el mensaje ya respondido (no es el último) no se contesta dos veces', () => {
    expect(turnProblem([{ role: 'user' }, { role: 'assistant' }], 0)).toBe('message_conflict')
    expect(turnProblem([{ role: 'user' }, { role: 'assistant' }, { role: 'user' }], 2)).toBeNull()
  })
})

describe('beginAssistantTurn', () => {
  it('crea el chat con el título del primer mensaje, toma el turno y devuelve el historial hasta el mensaje', async () => {
    const history = [
      { id: UUID2, role: 'user', parts: [{ type: 'text', text: 'Hola' }] },
      { id: 'a1', role: 'assistant', parts: JSON.stringify([{ type: 'text', text: '¡Hola!' }]) },
      { id: MSG, role: 'user', parts: [{ type: 'text', text: turn.text }] },
    ]
    const fake = installNitro([[], [{ id: UUID }], [{ mine: true }], { rows: [] }, [], history])
    const result = await beginAssistantTurn(turn)
    expect(result.map(m => m.id)).toEqual([UUID2, 'a1', MSG])
    // El JSON que llega como texto también se lee.
    expect(result[1]!.parts).toEqual([{ type: 'text', text: '¡Hola!' }])
    expect(fake.calls.find(c => c.method === 'values')!.args[0]).toEqual({ id: UUID, userId: 'u1', title: turn.text })
    const sql = statements(fake)
    // El turno solo se toma en un chat propio y libre (o con un turno abandonado hace más de 130 s).
    expect(sql.find(s => s.includes('reply_started_at') && s.includes('"user_id" ='))).toContain('make_interval(secs => $')
    // El mensaje se inserta por su id, sin duplicarse, y solo si cabe.
    const insert = sql.find(s => s.startsWith('\n      INSERT INTO assistant_messages'))!
    expect(insert).toContain('ON CONFLICT (id) DO NOTHING')
    expect(insert).toContain('HAVING count(*) <= $')
    expect(insert).toContain('198')
    // El mensaje y el historial comprueban al dueño por sí mismos, no solo el paso anterior.
    expect(insert).toContain('EXISTS (SELECT 1 FROM assistant_threads t WHERE t.id = $')
    expect(insert).toContain('t.user_id = $')
    const join = fake.calls.find(c => c.method === 'innerJoin')!
    expect(sqlText(join.args[1])).toContain('"user_id" = $')
  })

  // Regresión: si el segundo lote fallaba, el turno quedaba tomado y «Reintentar» recibía 409 durante 130 s.
  it('si falla al guardar el mensaje, libera el turno y deja pasar el error', async () => {
    const fake = installNitro([[], [{ id: UUID }], [{ mine: true }], []])
    fake.db.batch.mockImplementationOnce(fake.db.batch.getMockImplementation()!).mockRejectedValueOnce(new Error('neon'))
    await expect(beginAssistantTurn(turn)).rejects.toThrow('neon')
    expect(fake.calls.filter(c => c.method === 'set').at(-1)!.args[0]).toEqual({ replyStartedAt: null })
  })

  it('un chat de otra persona responde 404 aunque exista (igual que uno que no existe)', async () => {
    installNitro([[], [], [{ mine: false }]])
    const error = await expectStatus(beginAssistantTurn(turn), 404)
    expect(error.data).toEqual({ code: 'thread_not_found' })
  })

  it('con una respuesta en curso responde 409 reply_in_progress sin guardar el mensaje', async () => {
    const fake = installNitro([[], [], [{ mine: true }]])
    const error = await expectStatus(beginAssistantTurn(turn), 409)
    expect(error.data).toEqual({ code: 'reply_in_progress' })
    expect(fake.db.execute).not.toHaveBeenCalled()
  })

  it('con el chat lleno responde 409 chat_full y libera el turno', async () => {
    const full = Array.from({ length: 199 }, (_, i) => ({ id: `m${i}`, role: i % 2 ? 'assistant' : 'user', parts: [] }))
    const fake = installNitro([[], [{ id: UUID }], [{ mine: true }], { rows: [] }, [], full, []])
    const error = await expectStatus(beginAssistantTurn(turn), 409)
    expect(error.data).toEqual({ code: 'chat_full' })
    expect(fake.calls.filter(c => c.method === 'set').at(-1)!.args[0]).toEqual({ replyStartedAt: null })
  })

  it.each([true, false])('al reintentar solo cuenta el texto y permiso guardado (%s)', async (webSearch) => {
    const history = [{ id: MSG, role: 'user', webSearch, parts: [{ type: 'text', text: turn.text }] }]
    installNitro([[], [{ id: UUID }], [{ mine: true }], { rows: [] }, [], history])
    expect(await beginAssistantTurn({ ...turn, text: 'Otro texto', webSearch: !webSearch })).toEqual(history)
  })

  it('parseParts tolera JSON corrupto, valores no arreglo y descarta entradas sin objeto o con type vacío', async () => {
    const history = [
      { id: 'a1', role: 'assistant', parts: '{malformado' },
      { id: 'a2', role: 'assistant', parts: '{}' },
      { id: UUID2, role: 'assistant', parts: null },
      { id: MSG, role: 'user', parts: [null, 'x', [], {}, { type: 42 }, { type: '' }, { type: 'text', text: turn.text }] },
    ]
    installNitro([[], [{ id: UUID }], [{ mine: true }], { rows: [] }, [], history])
    const result = await beginAssistantTurn(turn)
    expect(result[0]!.parts).toEqual([])
    expect(result[1]!.parts).toEqual([])
    expect(result[2]!.parts).toEqual([])
    expect(result[3]!.parts).toEqual([{ type: 'text', text: turn.text }])
  })
})

describe('saveAssistantReply', () => {
  it('guarda la respuesta en el chat propio y libera el turno en el mismo lote', async () => {
    const fake = installNitro([{ rows: [] }, []])
    await saveAssistantReply({ userId: 'u1', threadId: UUID, messageId: UUID2, parts: [{ type: 'text', text: 'Parcial' }] })
    expect(fake.db.batch).toHaveBeenCalledOnce()
    const insert = sqlText(fake.db.execute.mock.calls[0]![0])
    expect(insert).toContain(`'assistant'`)
    expect(insert).toContain('t.user_id = $')
    expect(fake.calls.find(c => c.method === 'set')!.args[0]).toMatchObject({ replyStartedAt: null })
  })
})

describe('lectura', () => {
  it('listAssistantThreads: solo los de quien pide, la actividad más reciente primero, con cursor si hay más', async () => {
    const rows = Array.from({ length: ASSISTANT_THREADS_PAGE }, (_, i) => ({ id: `t${i}`, title: `Chat ${i}`, lastMessageAt: at }))
    const fake = installNitro([rows])
    const page = await listAssistantThreads('u1')
    expect(page.items[0]).toEqual({ id: 't0', title: 'Chat 0', lastMessageAt: at.toISOString() })
    expect(page.nextCursor).toBeTypeOf('string')
    expect(statements(fake)[0]).toContain('"assistant_threads"."user_id" = $1')
    const order = fake.calls.find(c => c.method === 'orderBy')!.args.map(a => sqlText(a)).join(' ')
    expect(order).toContain('desc')

    const next = installNitro([[{ id: 'x', title: 'Último', lastMessageAt: at }]])
    expect((await listAssistantThreads('u1', page.nextCursor!)).nextCursor).toBeNull()
    expect(statements(next)[0]).toContain('< ($2::timestamptz, $3::uuid)')
  })

  it('getAssistantThread: null si no es de quien pide; con mensajes en orden y la valoración propia', async () => {
    installNitro([[], []])
    expect(await getAssistantThread('u1', UUID)).toBeNull()

    const fake = installNitro([
      [{ id: UUID, title: 'Hola', createdAt: at, lastMessageAt: at, replying: false }],
      [
        { id: MSG, role: 'user', webSearch: true, parts: [{ type: 'text', text: 'Hola' }], createdAt: at, rating: null },
        { id: UUID2, role: 'assistant', parts: [{ type: 'text', text: '¡Hola!' }], createdAt: at, rating: 'up' },
      ],
    ])
    const thread = await getAssistantThread('u1', UUID)
    expect(thread).toMatchObject({ id: UUID, title: 'Hola', replying: false })
    expect(thread!.messages[0]!.webSearch).toBe(true)
    expect(thread!.messages.map(m => [m.role, m.rating])).toEqual([['user', null], ['assistant', 'up']])
    // Ambas lecturas filtran por dueño (la de mensajes por el join con el chat propio).
    const joins = fake.calls.filter(c => c.method === 'innerJoin' || c.method === 'leftJoin').map(c => sqlText(c.args[1]))
    expect(joins.every(text => text.includes('"user_id" = $'))).toBe(true)
  })

  it('getAssistantThread aplica parseParts a partes corruptas, no arreglo o con type vacío', async () => {
    installNitro([
      [{ id: UUID, title: 'Hola', createdAt: at, lastMessageAt: at, replying: false }],
      [
        { id: 'm1', role: 'user', webSearch: false, parts: '{malformado', createdAt: at, rating: null },
        { id: 'm2', role: 'assistant', webSearch: false, parts: '{}', createdAt: at, rating: null },
        { id: 'm3', role: 'assistant', webSearch: false, parts: null, createdAt: at, rating: null },
        { id: MSG, role: 'user', webSearch: false, parts: JSON.stringify([null, 'x', [], {}, { type: 42 }, { type: '' }, { type: 'text', text: 'Hola' }]), createdAt: at, rating: null },
      ],
    ])
    const thread = await getAssistantThread('u1', UUID)
    expect(thread!.messages.map(m => m.parts)).toEqual([
      [],
      [],
      [],
      [{ type: 'text', text: 'Hola' }],
    ])
  })
})

describe('borrar y valorar', () => {
  it('deleteAssistantThread: false si no es de quien pide', async () => {
    installNitro([[]])
    expect(await deleteAssistantThread('u1', UUID)).toBe(false)
    const fake = installNitro([[{ id: UUID }]])
    expect(await deleteAssistantThread('u1', UUID)).toBe(true)
    expect(statements(fake)[0]).toContain('"assistant_threads"."user_id" = $2')
  })

  it('setAssistantRating: solo respuestas del asistente en chats propios, una por persona; si no, 404', async () => {
    const fake = installNitro([{ rows: [{ message_id: UUID2 }] }])
    await setAssistantRating('u1', UUID2, 'down')
    const text = sqlText(fake.db.execute.mock.calls[0]![0])
    expect(text).toContain(`m.role = 'assistant' AND t.user_id = $`)
    expect(text).toContain('ON CONFLICT (message_id, user_id) DO UPDATE SET rating = excluded.rating')

    installNitro([{ rows: [] }])
    expect((await expectStatus(setAssistantRating('u2', UUID2, 'up'), 404)).data).toEqual({ code: 'message_not_found' })
  })

  it('clearAssistantRating borra solo la valoración propia', async () => {
    const fake = installNitro([[]])
    await clearAssistantRating('u1', UUID2)
    expect(statements(fake)[0]).toContain('"assistant_feedback"."user_id" = $2')
  })
})
