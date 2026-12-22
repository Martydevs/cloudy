// Guarda de `test/db` (sin red): la base de pruebas nunca puede ser desarrollo ni producción, por la dirección directa o
// por la del pooler de Neon. `.env.test` sí está permitido. Las URLs son inventadas.
import { describe, expect, it } from 'vitest'
import type { AppEnv } from '../../scripts/env'
import { assertDisposableTarget, databaseTarget, protectedTargets } from '../db/target'

const SECRET = 'npg_S3cretoInventado'
const direct = (endpoint: string, database = 'neondb') => `postgresql://owner:${SECRET}@${endpoint}.us-east-2.aws.neon.tech/${database}?sslmode=require`
const pooled = (endpoint: string, database = 'neondb') => `postgres://otro:${SECRET}@${endpoint}-pooler.us-east-2.aws.neon.tech/${database}?sslmode=require&channel_binding=require`

const DEV = 'ep-dev-branch-111111'
const E2E = 'ep-test-branch-222222'
const PROD = 'ep-prod-branch-333333'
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
function refusal(url: string, read = appFiles): string {
  let message = ''
  try {
    assertDisposableTarget(url, read)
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
  it('protege solo desarrollo y producción (no .env.test)', () => {
    expect(protectedTargets(appFiles).map(item => item.source))
      .toEqual(['.env.development', '.env'])
    expect(protectedTargets(noFiles)).toEqual([])
  })

  it('una URL protegida que no se puede leer detiene la prueba, sin mostrar el valor', () => {
    const broken = `no-es-url ${SECRET}`
    expect(() => protectedTargets(files({ development: broken }))).toThrow('No se pudo leer .env.development')
    expect(() => protectedTargets(files({ production: broken }))).toThrow('No se pudo leer .env')
    expect(refusal(direct(E2E), files({ development: broken }))).toContain('.env.development')
  })

  it('regresión: un archivo protegido que existe y no se puede leer detiene la prueba (no cuenta como ausente)', () => {
    const message = 'No se pudo leer .env: no se puede comprobar que la base de pruebas sea otra.'
    expect(() => protectedTargets(unreadable('production'))).toThrow(message)
    // Con una base de pruebas válida también: la de producción no se conoce y podría ser esa misma.
    expect(refusal(direct(E2E), unreadable('production'))).toBe(message)
    expect(refusal(direct(PROD), unreadable('production'))).toBe(message)
    expect(refusal(direct(E2E), unreadable('development'))).toContain('No se pudo leer .env.development:')
  })

  it('regresión: el otro archivo protegido legible y apuntando a otra rama no basta', () => {
    const read = unreadable('production', { development: direct(DEV), test: pooled(E2E) })
    expect(refusal(direct(E2E), read)).toContain('No se pudo leer .env:')
    expect(refusal(direct(E2E), unreadable('development', { test: pooled(E2E), production: direct(PROD) })))
      .toContain('No se pudo leer .env.development:')
  })
})

describe('assertDisposableTarget', () => {
  it('rechaza desarrollo y producción por su dirección directa o del pooler', () => {
    expect(refusal(pooled(DEV)))
      .toBe('NUXT_DATABASE_URL apunta a una base protegida (.env.development). Usa la base de pruebas (.env.test).')
    expect(refusal(direct(DEV))).toContain('(.env.development)')
    expect(refusal(pooled(PROD))).toContain('(.env)')
    expect(refusal(direct(PROD))).toContain('(.env)')
  })

  it('acepta la base de .env.test y cualquier otra base distinta de desarrollo y producción', () => {
    expect(() => assertDisposableTarget(pooled(E2E), appFiles)).not.toThrow()
    expect(() => assertDisposableTarget(direct(E2E), appFiles)).not.toThrow()
    expect(() => assertDisposableTarget(direct(DISPOSABLE), appFiles)).not.toThrow()
    expect(() => assertDisposableTarget('postgres://postgres:postgres@localhost:5432/cloudy_race', appFiles)).not.toThrow()
    expect(() => assertDisposableTarget(direct(DISPOSABLE), noFiles)).not.toThrow()
  })

  it('rechaza un valor que no es una URL, sin repetirlo', () => {
    expect(refusal(`ep-x ${SECRET} postgres`, noFiles)).toBe('NUXT_DATABASE_URL no es una URL de base de datos válida.')
  })
})
