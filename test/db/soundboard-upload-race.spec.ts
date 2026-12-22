// Regresión de la carrera entre el alta de un sonido (`registerSound`) y el descarte de su audio (`discardSoundUpload`),
// contra un PostgreSQL de verdad: dos sesiones independientes ejecutan las funciones reales del servidor y una tercera
// (la «barrera») las detiene a las dos en el mismo punto y las suelta en un orden conocido. No hay esperas a ciegas ni
// resultados simulados: el orden se comprueba en `pg_locks` antes de soltar la barrera.
//
// Por qué una barrera sobre la fila del archivo: las dos operaciones la necesitan (el turno `soundFileTurn`; y, sin él, la
// clave foránea del alta y el `UPDATE` del descarte), así que ambas quedan esperando *con su sentencia ya empezada*. Sin
// el turno, al soltar la barrera las dos deciden con la foto que tomaron antes de esperar y queda un sonido registrado con
// su audio en la papelera: las dos primeras pruebas fallan contra esa versión. PostgreSQL atiende a quienes esperan una
// fila por orden de llegada (el primero espera a la transacción, el segundo al turno de la fila), y eso es lo que fija
// quién gana.
//
// Usa `NUXT_DATABASE_URL` de `.env.test` (o del entorno si no existe `.env.test`), con las migraciones aplicadas. Se
// niega a usar las bases de `.env.development` y `.env` (`./target.ts`, que se comprueba antes de abrir ninguna
// conexión). No borra nada: deja unas filas marcadas con `race-<id de la corrida>` (un perfil, tres archivos de audio
// sin objeto en el bucket, un sonido o dos y, si faltaba, la carpeta «Soundboard»).
//
//   bun run test:db
//
// Las sesiones usan el cliente WebSocket de `@neondatabase/serverless` (ya instalado). La app usa el controlador HTTP,
// que no tiene sesiones; su `db.batch` es una transacción `BEGIN … COMMIT` con el aislamiento por defecto, y eso mismo
// hace aquí `batch`. Contra un PostgreSQL que no es de Neon hace falta un puente WebSocket → TCP:
// `CLOUDY_DB_TEST_WS_PROXY=localhost:5488/v1`.
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { Client, neonConfig } from '@neondatabase/serverless'
import { and, eq, isNull } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/neon-serverless'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import * as schema from '../../server/db/schema'
import type { Db } from '../../server/utils/db'
import { discardSoundUpload, listSounds, registerSound } from '../../server/utils/sounds'
import { SOUNDBOARD_FOLDER_KEY } from '../../shared/constants/soundboard'
import { readEnvFileIfPresent } from '../../scripts/env'
import { assertDisposableTarget } from './target'

const url = readEnvFileIfPresent('test')?.NUXT_DATABASE_URL ?? process.env.NUXT_DATABASE_URL ?? ''
const wsProxy = process.env.CLOUDY_DB_TEST_WS_PROXY ?? ''

/** La base ya se comprobó (no es una de la app): sin eso no se abre ninguna conexión. */
let verified = false

interface Session {
  client: Client
  db: Db
  pid: number
}

const sessions: Session[] = []
const current = new AsyncLocalStorage<Db>()

/** Quita `-pooler` del endpoint de Neon: el pooler (PgBouncer por transacción) cambia `pg_backend_pid()` entre sentencias. */
function directUrl(raw: string): string {
  const parsed = new URL(raw.trim())
  parsed.hostname = parsed.hostname.replace(/^([^.]+)-pooler(?=\.|$)/i, '$1')
  return parsed.toString()
}

async function open(): Promise<Session> {
  if (!verified) throw new Error('La base de la prueba no se ha comprobado: no se abre la conexión.')
  const client = new Client(directUrl(url))
  await client.connect()
  const db = drizzle({ client, schema })
  /** Como el `db.batch` del controlador HTTP: todas las sentencias, en orden, en una transacción. */
  const batch = async (queries: readonly PromiseLike<unknown>[]) => {
    await client.query('BEGIN')
    try {
      const results: unknown[] = []
      for (const query of queries) results.push(await query)
      await client.query('COMMIT')
      return results
    }
    catch (error) {
      await client.query('ROLLBACK')
      throw error
    }
  }
  const pid = (await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid
  const session = { client, db: Object.assign(db, { batch }) as unknown as Db, pid }
  sessions.push(session)
  return session
}

const runId = randomUUID().slice(0, 8)
const actor = { userId: `race-${runId}`, name: `Carrera ${runId}`, status: 'active' }

describe.skipIf(!url)('alta y descarte del mismo audio, en dos sesiones de PostgreSQL', () => {
  let observer: Session
  let barrier: Session
  let one: Session
  let two: Session
  let folderId = ''
  let seeded = 0

  beforeAll(async () => {
    // Lo primero, antes de cualquier conexión: las bases de la app (archivos `.env*` y entorno del proceso) no se tocan.
    assertDisposableTarget(url)
    verified = true
    if (wsProxy) {
      neonConfig.wsProxy = () => wsProxy
      neonConfig.useSecureWebSocket = false
      neonConfig.pipelineTLS = false
      neonConfig.pipelineConnect = false
    }
    vi.stubGlobal('useDb', () => {
      const db = current.getStore()
      if (!db) throw new Error('useDb fuera de una sesión de la prueba')
      return db
    })
    observer = await open()
    barrier = await open()
    one = await open()
    two = await open()
    // El turno del archivo cuenta con que cada sentencia de la transacción toma su propia foto.
    const isolation = await observer.client.query<{ level: string }>('SELECT current_setting(\'default_transaction_isolation\') AS level')
    expect(isolation.rows[0]!.level).toBe('read committed')

    await observer.db.insert(schema.profiles).values({ userId: actor.userId, email: `${actor.userId}@race.test`, name: actor.name, role: 'editor', status: 'active' })
    const folder = () => observer.db.select({ id: schema.folders.id }).from(schema.folders)
      .where(and(eq(schema.folders.systemKey, SOUNDBOARD_FOLDER_KEY), isNull(schema.folders.deletedAt))).limit(1)
    let [found] = await folder()
    if (!found) {
      await observer.db.insert(schema.folders).values({ name: `Soundboard race-${runId}`, createdBy: actor.userId, systemKey: SOUNDBOARD_FOLDER_KEY }).onConflictDoNothing()
      ;[found] = await folder()
    }
    folderId = found!.id
  })

  afterAll(async () => {
    vi.unstubAllGlobals()
    for (const { client } of sessions) {
      await client.query('ROLLBACK').catch(() => {})
      await client.end().catch(() => {})
    }
  })

  /** Un audio recién subido a la carpeta «Soundboard» por quien llama: listo, sin sonido. */
  async function seedUpload(): Promise<string> {
    const n = ++seeded
    const [row] = await observer.db.insert(schema.files).values({
      folderId,
      name: `race-${runId}-${n}.mp3`,
      extension: 'mp3',
      mimeType: 'audio/mpeg',
      category: 'audio',
      sizeBytes: 1000,
      storageKey: `race/${runId}/${n}.mp3`,
      uploadStatus: 'ready',
      origin: 'team',
      uploadedBy: actor.userId,
    }).returning({ id: schema.files.id })
    return row!.id
  }

  const on = <T>(session: Session, task: () => Promise<T>) => current.run(session.db, task)
  const register = (session: Session, fileId: string) =>
    on(session, () => registerSound({ fileId, name: `Carrera ${runId} ${fileId.slice(0, 8)}`, category: `Race ${runId}`, durationMs: 4200 }, actor))
  const discard = (session: Session, fileId: string) => on(session, () => discardSoundUpload(fileId, actor))

  /** Toma la fila del archivo y no la suelta hasta `release()`: quien la necesite queda esperando. */
  async function hold(fileId: string) {
    await barrier.client.query('BEGIN')
    await barrier.client.query('SELECT 1 FROM files WHERE id = $1 FOR UPDATE', [fileId])
    return () => barrier.client.query('COMMIT')
  }

  /** Espera a que la sesión esté detenida en un bloqueo y dice en cuál (se mira el estado; no se supone un tiempo). */
  function blockedOn(session: Session): Promise<string> {
    return vi.waitFor(async () => {
      const { rows } = await observer.client.query<{ locktype: string }>('SELECT locktype FROM pg_locks WHERE pid = $1 AND NOT granted', [session.pid])
      expect(rows).toHaveLength(1)
      return rows[0]!.locktype
    }, { timeout: 20_000, interval: 25 })
  }

  /** Lo que quedó guardado del archivo. */
  async function persisted(fileId: string) {
    const [file] = await observer.db.select({ deletedAt: schema.files.deletedAt, deletedBy: schema.files.deletedBy, trashRootId: schema.files.trashRootId })
      .from(schema.files).where(eq(schema.files.id, fileId))
    const sounds = await observer.db.select({ id: schema.sounds.id, createdBy: schema.sounds.createdBy }).from(schema.sounds).where(eq(schema.sounds.fileId, fileId))
    const trashLog = await observer.db.select({ actorId: schema.activityLog.actorId }).from(schema.activityLog)
      .where(and(eq(schema.activityLog.action, 'file.trash'), eq(schema.activityLog.targetId, fileId)))
    const listed = (await on(observer, () => listSounds(actor.userId))).filter(sound => sound.fileId === fileId)
    return { file: file!, sounds, trashLog, listed }
  }

  const settled = <T>(promise: Promise<T>) => promise.then(value => ({ value }), (error: unknown) => ({ error }))

  /**
   * Con la fila del archivo detenida, arranca `first` en una sesión y, cuando ya espera, `second` en otra; con las dos
   * esperando suelta la barrera. Devuelve lo que respondió cada una y en qué bloqueo esperaba.
   */
  async function race<A, B>(fileId: string, first: (session: Session) => Promise<A>, second: (session: Session) => Promise<B>) {
    const release = await hold(fileId)
    try {
      const a = settled(first(one))
      const firstWait = await blockedOn(one)
      const b = settled(second(two))
      const secondWait = await blockedOn(two)
      await release()
      return { first: await a, second: await b, waits: [firstWait, secondWait] }
    }
    catch (error) {
      await release().catch(() => {})
      throw error
    }
  }

  /** El primero espera a la transacción que tiene la fila; el segundo, detrás, al turno de esa fila (el orden de llegada). */
  const QUEUED = ['transactionid', 'tuple']

  it('gana el alta: queda un sonido visible y el descarte, que esperó su turno, no manda nada a la papelera', async () => {
    const fileId = await seedUpload()
    const result = await race(fileId, session => register(session, fileId), session => discard(session, fileId))

    expect.soft(result.waits).toEqual(QUEUED)
    expect.soft(result.first).toMatchObject({ value: { fileId, isFavorite: false, author: { userId: actor.userId } } })
    expect.soft(result.second).toEqual({ value: { discarded: false, registered: true } })

    const state = await persisted(fileId)
    expect(state.sounds).toEqual([{ id: (result.first as { value: { id: string } }).value.id, createdBy: actor.userId }])
    expect(state.file).toEqual({ deletedAt: null, deletedBy: null, trashRootId: null })
    expect(state.trashLog).toEqual([])
    expect(state.listed).toHaveLength(1)

    // Repetir el alta sigue siendo inofensivo: devuelve el mismo sonido, sin otra fila.
    expect(await register(one, fileId)).toMatchObject({ id: state.sounds[0]!.id, fileId })
    expect((await persisted(fileId)).sounds).toHaveLength(1)
  })

  it('gana el descarte: el audio va a la papelera con su actividad y el alta, que esperó su turno, se rechaza sin dejar fila', async () => {
    const fileId = await seedUpload()
    const result = await race(fileId, session => discard(session, fileId), session => register(session, fileId))

    expect.soft(result.waits).toEqual(QUEUED)
    expect.soft(result.first).toEqual({ value: { discarded: true, registered: false } })
    expect.soft(result.second).toMatchObject({ error: { statusCode: 409, data: { code: 'sound_invalid' } } })

    const state = await persisted(fileId)
    expect(state.sounds).toEqual([])
    expect(state.file.deletedAt).toBeInstanceOf(Date)
    expect(state.file).toMatchObject({ deletedBy: actor.userId, trashRootId: fileId })
    expect(state.trashLog).toEqual([{ actorId: actor.userId }])
    expect(state.listed).toEqual([])
  })

  it('el turno es por archivo: con un audio detenido, el alta de otro termina sin esperar', async () => {
    const stuck = await seedUpload()
    const other = await seedUpload()
    const release = await hold(stuck)
    try {
      const discarding = settled(discard(one, stuck))
      expect(await blockedOn(one)).toBe('transactionid')

      // Termina con la barrera y el descarte del otro archivo todavía detenidos.
      expect(await register(two, other)).toMatchObject({ fileId: other })
      expect(await blockedOn(one)).toBe('transactionid')

      await release()
      expect(await discarding).toEqual({ value: { discarded: true, registered: false } })
      expect((await persisted(other)).sounds).toHaveLength(1)
    }
    finally {
      // Si algo falló con la barrera puesta, se suelta (un `COMMIT` de más no hace nada).
      await release().catch(() => {})
    }
  })
})
