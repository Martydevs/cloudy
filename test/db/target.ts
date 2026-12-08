// Guarda de las pruebas de `test/db`: dicen contra qué base **no** pueden correr. Es lógica pura (no abre conexiones) para
// poder probarla sin red (`test/unit/db-test-target.spec.ts`) y ejecutarla antes de conectar.
//
// Las bases protegidas son las de la app: `NUXT_DATABASE_URL` de `.env`, `.env.development` y `.env.test`, **y la del
// entorno del proceso** (`process.env.NUXT_DATABASE_URL`: en CI, en Vercel o en una terminal que la exporta no hay
// archivos, y es la que la app usaría de verdad). Ningún mensaje incluye una URL, ni entera ni en partes.
import { APP_ENVS, ENV_FILES, readEnvFileIfPresent } from '../../scripts/env'
import type { AppEnv } from '../../scripts/env'

type Env = Record<string, string | undefined>
/** Las variables del archivo, o `null` si el archivo no existe. Si existe y no se puede leer, lanza. */
type ReadEnvFile = (appEnv: AppEnv) => Record<string, string> | null

/** De dónde salió una base protegida: solo el nombre, nunca el valor. */
export interface ProtectedTarget { target: string, source: string }

const ENV_SOURCE = 'NUXT_DATABASE_URL del entorno'

/**
 * Servidor, puerto y base de una URL de PostgreSQL, sin usuario, contraseña ni parámetros y sin el sufijo `-pooler` del
 * endpoint de Neon: la misma rama por su dirección directa o por la del pooler es la misma base. `null` si no es una URL.
 */
export function databaseTarget(value: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(value.trim())
  }
  catch {
    // El error de `new URL` lleva el texto recibido: no se deja salir.
    return null
  }
  if (!parsed.hostname) return null
  const host = parsed.hostname.toLowerCase().replace(/^([^.]+)-pooler(?=\.|$)/, '$1')
  let database = parsed.pathname.replace(/^\/+/, '')
  try {
    database = decodeURIComponent(database)
  }
  catch {
    // Se compara tal cual.
  }
  return `${host}:${parsed.port || '5432'}/${database}`
}

/**
 * Las bases de la app. Un archivo que falta no cuenta. Un archivo que está y no se puede leer, o un valor que no se puede
 * leer como URL, detiene la prueba: una base protegida que no se conoce no se puede descartar.
 */
export function protectedTargets(env: Env = process.env, read: ReadEnvFile = readEnvFileIfPresent): ProtectedTarget[] {
  const candidates: { value: string, source: string }[] = []
  for (const appEnv of APP_ENVS) {
    let values: Record<string, string> | null
    try {
      values = read(appEnv)
    }
    catch {
      // El error original (ruta, causa) no se deja salir: solo el nombre del archivo.
      throw new Error(`No se pudo leer ${ENV_FILES[appEnv]}: no se puede comprobar que la base de pruebas sea otra.`)
    }
    const value = values?.NUXT_DATABASE_URL
    if (value) candidates.push({ value, source: ENV_FILES[appEnv] })
  }
  if (env.NUXT_DATABASE_URL) candidates.push({ value: env.NUXT_DATABASE_URL, source: ENV_SOURCE })
  return candidates.map(({ value, source }) => {
    const target = databaseTarget(value)
    if (!target) throw new Error(`No se pudo leer ${source} como una URL de base de datos: no se puede comprobar que la base de pruebas sea otra.`)
    return { target, source }
  })
}

/** Lanza si `url` (la base desechable de la prueba) no es una URL o apunta a una base de la app. */
export function assertDisposableTarget(url: string, env: Env = process.env, read: ReadEnvFile = readEnvFileIfPresent): void {
  const target = databaseTarget(url)
  if (!target) throw new Error('CLOUDY_DB_TEST_URL no es una URL de base de datos válida.')
  const sources = protectedTargets(env, read).filter(item => item.target === target).map(item => item.source)
  if (sources.length > 0) {
    throw new Error(`CLOUDY_DB_TEST_URL apunta a una base de la app (${[...new Set(sources)].join(', ')}). Usa una base desechable.`)
  }
}
