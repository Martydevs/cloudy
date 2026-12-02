// La letra guardada (feature 006, research D4–D5). Puro: sin red, sin SDK ni configuración. La letra llega de `cloudy-api`
// ya como estrofas (`extractLyrics`) y se guarda así (`string[][]`), nunca como HTML; el HTML que va al servicio de
// presentaciones se reconstruye aquí con el texto escapado.

/** Clase del contenedor que el servicio de presentaciones busca en el HTML (la de la página de Letras.com). */
const LYRICS_CLASS = 'lyric-original'

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, c => ESCAPES[c]!)

/** HTML que entiende el servicio de presentaciones, reconstruido con el texto escapado. */
export function lyricsToHtml(stanzas: string[][]): string {
  return `<div class="${LYRICS_CLASS}">${stanzas.map(stanza => `<p>${stanza.map(escapeHtml).join('<br>')}</p>`).join('')}</div>`
}

export function countLines(stanzas: string[][]): number {
  return stanzas.reduce((total, stanza) => total + stanza.length, 0)
}
