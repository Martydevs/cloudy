// Resaltado de código del asistente (`ChatCodeBlockCode`). Es el único lugar que carga `shiki`, con `import()` dinámico:
// la librería y cada lenguaje bajan solo cuando hay un bloque de código en pantalla.
// Se piden los dos temas a la vez (`defaultColor: false`): cada token lleva `--shiki-light` y `--shiki-dark`, y el CSS de
// `ChatCodeBlockCode` elige uno según `data-theme`, así que cambiar de tema no vuelve a resaltar nada.

const THEMES = { light: 'github-light', dark: 'github-dark' } as const

/** HTML resaltado de `code` (lo genera shiki y escapa el código), o `null` si no se pudo. Nunca rechaza. */
export async function highlightCode(code: string, language: string): Promise<string | null> {
  try {
    const { codeToHtml, bundledLanguages } = await import('shiki')
    const lang = language in bundledLanguages ? language : 'text'
    return await codeToHtml(code, { lang, themes: THEMES, defaultColor: false })
  }
  catch {
    return null
  }
}
