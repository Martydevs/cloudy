// Búsqueda de texto de los listados (change `search-redesign`): la misma regla en todos, subcadena sin distinguir
// mayúsculas (`ILIKE '%texto%'`), con `\`, `%` y `_` escapados para que se busquen tal cual. Los índices trigram de
// `0000` y `0018` la sostienen.
import { or, sql } from 'drizzle-orm'
import type { AnyColumn, SQL } from 'drizzle-orm'

/** Patrón `ILIKE` que contiene `q` literalmente. */
export function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, m => `\\${m}`)}%`
}

/** `col1 ILIKE p OR col2 ILIKE p …`; sin texto, `undefined` (no filtra). */
export function textMatch(q: string | undefined, columns: (AnyColumn | SQL)[]): SQL | undefined {
  const text = q?.trim()
  if (!text) return undefined
  const pattern = likePattern(text)
  return or(...columns.map(column => sql`${column} ILIKE ${pattern}`))
}
