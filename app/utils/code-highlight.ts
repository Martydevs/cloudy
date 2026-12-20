// Resaltado de código del asistente (`ChatCodeBlockCode`). Es el único lugar que carga `shiki`, con `import()` dinámico:
// la librería baja solo cuando hay un bloque de código en pantalla.
// Para no pasar de 150 KB gzip en el primer uso (medido en la tarea 1.4 de `assistant-chat-foundation`: el paquete completo
// con el motor WebAssembly son ~270 KB) se usa el núcleo con el motor de expresiones regulares de JavaScript, dos temas y
// una lista corta de lenguajes; cualquier otro lenguaje se pinta como texto.
// Se piden los dos temas a la vez (`defaultColor: false`): cada token lleva `--shiki-light` y `--shiki-dark`, y el CSS de
// `ChatCodeBlockCode` elige uno según `data-theme`, así que cambiar de tema no vuelve a resaltar nada.

const THEMES = { light: 'github-light', dark: 'github-dark' } as const

type Highlighter = Awaited<ReturnType<typeof import('shiki/core')['createHighlighterCore']>>

let highlighter: Promise<Highlighter> | null = null

async function createHighlighter(): Promise<Highlighter> {
  const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] = await Promise.all([
    import('shiki/core'),
    import('shiki/engine/javascript'),
  ])
  return createHighlighterCore({
    engine: createJavaScriptRegexEngine(),
    themes: [import('shiki/themes/github-light.mjs'), import('shiki/themes/github-dark.mjs')],
    langs: [
      import('shiki/langs/typescript.mjs'),
      import('shiki/langs/javascript.mjs'),
      import('shiki/langs/json.mjs'),
      import('shiki/langs/bash.mjs'),
      import('shiki/langs/html.mjs'),
      import('shiki/langs/css.mjs'),
      import('shiki/langs/python.mjs'),
    ],
  })
}

/** HTML resaltado de `code` (lo genera shiki y escapa el código), o `null` si no se pudo. Nunca rechaza. */
export async function highlightCode(code: string, language: string): Promise<string | null> {
  try {
    highlighter ??= createHighlighter().catch((error) => {
      highlighter = null
      throw error
    })
    const shiki = await highlighter
    // `getLoadedLanguages` incluye los alias (`ts`, `js`, `sh`, `py`…).
    const lang = shiki.getLoadedLanguages().includes(language) ? language : 'text'
    return shiki.codeToHtml(code, { lang, themes: THEMES, defaultColor: false })
  }
  catch {
    return null
  }
}
