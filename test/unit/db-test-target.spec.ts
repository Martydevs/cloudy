// Guarda de `test/db` (sin red): la base desechable de la prueba nunca puede ser una de la app, venga de un archivo
// `.env*` o del entorno del proceso, por la dirección directa o por la del pooler de Neon. Las URLs son inventadas.
import { describe, expect, it } from 'vitest'
import type { AppEnv } from '../../scripts/env'
import { assertDisposableTarget, databaseTarget, protectedTargets } from '../db/target'

const SECRET = 'npg_S3cretoInventado'
const direct = (endpoint: string, database = 'neondb') => `postgresql://owner:${SECRET}@${endpoint}.us-east-2.aws.neon.tech/${database}?sslmode=require`
const pooled = (endpoint: string, database = 'neondb') => `postgres://otro:${SECRET}@${endpoint}-pooler.us-east-2.aws.neon.tech/${database}?sslmode=require&channel_binding=require`

const DEV = 'ep-dev-branch-111111'
const E2E = 'ep-test-branch-222222'
const PROD = 'ep-prod-branch-333333'
const ONLY_ENV = 'ep-env-only-444444'
const DISPOSABLE = 'ep-race-branch-555555'

/** Los tres archivos de la app, como los devolvería `readEnvFileIfPresent` (`null` si el archivo falta). */
const files = (values: Partial<Record<AppEnv, string>>) => (appEnv: AppEnv): Record<string, string> | null => {
  const value = values[appEnv]
  return value === undefined ? null : { NUXT_DATABASE_URL: value }
}

/** Un archivo que existe y no se puede leer: el error del sistema lleva la ruta y aquí, además, el secreto. */
const unreadable = (broken: AppEnv, rest: Partial<Record<AppEnv, string>> = {}) => (appEnv: AppEnv): Record<string, string> | null => {
  if (appEnv !== broken) return files(rest)(appEnv)
  throw Object.assign(new Error(`EACCES: permission denied, open '/app/${SECRET}' ${direct(PROD)}`), { code: 'EACCES', path: `/app/${SECRET}` })
}
const appFiles = files({ development: direct(DEV), test: pooled(E2E), production: direct(PROD) })
const noFiles = files({})

/** El mensaje del rechazo, comprobando de paso que el error no lleva ninguna parte de una URL. */
function refusal(url: string, env: Record<string, string | undefined>, read = appFiles): string {
  let message = ''
  try {
    assertDisposableTarget(url, env, read)
  }
  catch (error) {
    message = (error as Error).message
    // Sin propiedades propias (el `TypeError` de `new URL` lleva `input`) ni causa.
    expect(Object.keys(error as object)).toEqual([])
    expect((error as Error).cause).toBeUndefined()
  }
  expect(message).not.toBe('')
  for (const part of [SECRET, 'neon.tech', 'ep-', 'postgres', 'neondb', 'owner']) expect(message).not.toContain(part)
  return message
}

describe('databaseTarget', () => {
  it('la dirección directa y la del pooler de la misma rama son la misma base, con otro usuario, esquema o parámetros', () => {
    expect(databaseTarget(pooled(DEV))).toBe(databaseTarget(direct(DEV)))
    expect(databaseTarget(direct(DEV).replace('ep-dev', 'EP-DEV').replace('neon.tech', 'Neon.Tech'))).toBe(databaseTarget(direct(DEV)))
    expect(databaseTarget(direct(DEV).replace('.tech/', '.tech:5432/'))).toBe(databaseTarget(direct(DEV)))
    expect(databaseTarget(`  ${direct(DEV)}\n`)).toBe(databaseTarget(direct(DEV)))
  })

  it('otra rama, otra base u otro puerto son otra base; lo que no es una URL no se compara', () => {
    expect(databaseTarget(direct(DISPOSABLE))).not.toBe(databaseTarget(direct(DEV)))
    expect(databaseTarget(direct(DEV, 'otra'))).not.toBe(databaseTarget(direct(DEV)))
    expect(databaseTarget('postgres://u:p@localhost:5433/cloudy')).not.toBe(databaseTarget('postgres://u:p@localhost:5432/cloudy'))
    // Solo se quita el sufijo del endpoint: un nombre que contiene «-pooler» en otro sitio no se toca.
    expect(databaseTarget('postgres://u:p@db.my-pooler.example.com/x')).toBe('db.my-pooler.example.com:5432/x')
    expect(databaseTarget('no es una url')).toBeNull()
    expect(databaseTarget('')).toBeNull()
  })

  it('no guarda usuario, contraseña ni parámetros', () => {
    expect(databaseTarget(direct(DEV))).toBe(`${DEV}.us-east-2.aws.neon.tech:5432/neondb`)
  })
})

describe('protectedTargets', () => {
  it('junta los archivos de la app y la URL del entorno, con el nombre de cada origen', () => {
    expect(protectedTargets({ NUXT_DATABASE_URL: direct(ONLY_ENV) }, appFiles).map(item => item.source))
      .toEqual(['.env.development', '.env.test', '.env', 'NUXT_DATABASE_URL del entorno'])
    expect(protectedTargets({}, noFiles)).toEqual([])
    expect(protectedTargets({ NUXT_DATABASE_URL: '' }, noFiles)).toEqual([])
  })

  it('una URL de la app que no se puede leer detiene la prueba, sin mostrar el valor', () => {
    const broken = `no-es-url ${SECRET}`
    expect(() => protectedTargets({ NUXT_DATABASE_URL: broken }, noFiles)).toThrow('No se pudo leer NUXT_DATABASE_URL del entorno')
    expect(() => protectedTargets({}, files({ test: broken }))).toThrow('No se pudo leer .env.test')
    expect(refusal(direct(DISPOSABLE), { NUXT_DATABASE_URL: broken }, noFiles)).toContain('NUXT_DATABASE_URL del entorno')
  })

  it('regresión: un archivo de la app que existe y no se puede leer detiene la prueba (no cuenta como ausente)', () => {
    const message = 'No se pudo leer .env: no se puede comprobar que la base de pruebas sea otra.'
    expect(() => protectedTargets({}, unreadable('production'))).toThrow(message)
    // Con una base desechable válida también: la de producción no se conoce y podría ser esa misma.
    expect(refusal(direct(DISPOSABLE), {}, unreadable('production'))).toBe(message)
    expect(refusal(direct(PROD), {}, unreadable('production'))).toBe(message)
    expect(refusal(direct(DISPOSABLE), {}, unreadable('test'))).toContain('No se pudo leer .env.test:')
  })

  it('regresión: los otros dos archivos legibles y apuntando a otras ramas no bastan', () => {
    const read = unreadable('production', { development: direct(DEV), test: pooled(E2E) })
    expect(refusal(direct(DISPOSABLE), { NUXT_DATABASE_URL: direct(ONLY_ENV) }, read)).toContain('No se pudo leer .env:')
    expect(refusal(direct(DISPOSABLE), {}, unreadable('development', { test: pooled(E2E), production: direct(PROD) })))
      .toContain('No se pudo leer .env.development:')
  })
})

describe('assertDisposableTarget', () => {
  it('rechaza una base que solo está en el entorno del proceso (sin archivos .env)', () => {
    expect(refusal(direct(ONLY_ENV), { NUXT_DATABASE_URL: direct(ONLY_ENV) }, noFiles))
      .toBe('CLOUDY_DB_TEST_URL apunta a una base de la app (NUXT_DATABASE_URL del entorno). Usa una base desechable.')
    // También con los archivos presentes y apuntando a otras ramas.
    expect(refusal(direct(ONLY_ENV), { NUXT_DATABASE_URL: direct(ONLY_ENV) })).toContain('(NUXT_DATABASE_URL del entorno)')
  })

  it('rechaza la misma rama de Neon por su otra dirección (pooler ↔ directa), en el entorno y en los archivos', () => {
    expect(refusal(pooled(ONLY_ENV), { NUXT_DATABASE_URL: direct(ONLY_ENV) }, noFiles)).toContain('NUXT_DATABASE_URL del entorno')
    expect(refusal(direct(ONLY_ENV), { NUXT_DATABASE_URL: pooled(ONLY_ENV) }, noFiles)).toContain('NUXT_DATABASE_URL del entorno')
    expect(refusal(pooled(DEV), {})).toContain('(.env.development)')
    expect(refusal(direct(E2E), {})).toContain('(.env.test)')
    expect(refusal(pooled(PROD), {})).toContain('(.env)')
    // La misma base en un archivo y en el entorno: se nombran los dos orígenes.
    expect(refusal(direct(DEV), { NUXT_DATABASE_URL: pooled(DEV) })).toContain('(.env.development, NUXT_DATABASE_URL del entorno)')
  })

  it('acepta una base desechable distinta de todas las de la app', () => {
    const env = { NUXT_DATABASE_URL: direct(ONLY_ENV) }
    expect(() => assertDisposableTarget(direct(DISPOSABLE), env, appFiles)).not.toThrow()
    expect(() => assertDisposableTarget(pooled(DISPOSABLE), env, appFiles)).not.toThrow()
    expect(() => assertDisposableTarget('postgres://postgres:postgres@localhost:5432/cloudy_race', env, appFiles)).not.toThrow()
    expect(() => assertDisposableTarget(direct(DISPOSABLE), {}, noFiles)).not.toThrow()
  })

  it('rechaza un valor que no es una URL, sin repetirlo', () => {
    expect(refusal(`ep-x ${SECRET} postgres`, {}, noFiles)).toBe('CLOUDY_DB_TEST_URL no es una URL de base de datos válida.')
  })
})
