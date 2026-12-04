// Coincidencia de texto en el navegador (change `search-redesign`): la misma regla que `ILIKE '%texto%'` del servidor, para
// las listas que ya llegan completas (papelera, solicitudes, colecciones, listas). Subcadena sin distinguir mayúsculas.

/** Texto de búsqueda listo para comparar: sin espacios en los extremos. */
export function normalizeSearch(text: string | null | undefined): string {
  return (text ?? '').trim()
}

/** `true` si algún campo contiene `text` (sin texto, todo coincide). */
export function matchesText(text: string | null | undefined, ...fields: (string | null | undefined)[]): boolean {
  const needle = normalizeSearch(text).toLocaleLowerCase('es')
  if (!needle) return true
  return fields.some(field => !!field && field.toLocaleLowerCase('es').includes(needle))
}

/** Partes de `value` para resaltar la primera coincidencia de `text` (sin coincidencia, una sola parte). */
export function splitMatch(value: string, text: string | null | undefined): { before: string, match: string, after: string } {
  const needle = normalizeSearch(text).toLocaleLowerCase('es')
  const index = needle ? value.toLocaleLowerCase('es').indexOf(needle) : -1
  if (index < 0) return { before: value, match: '', after: '' }
  return { before: value.slice(0, index), match: value.slice(index, index + needle.length), after: value.slice(index + needle.length) }
}
