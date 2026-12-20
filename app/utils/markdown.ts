// Markdown de las respuestas del asistente (`ChatMarkdown`). Es el único lugar que carga `marked` y `dompurify`, los dos con
// `import()` dinámico: solo bajan cuando una pantalla pinta Markdown, nunca en el JS inicial de una ruta.
// El texto del modelo es una entrada no confiable, con dos defensas: el HTML crudo que escriba el modelo se muestra como
// texto (igual que `react-markdown` en prompt-kit, que no lo interpreta) y todo lo que sale de `marked` pasa por DOMPurify
// antes de llegar a `v-html` (quita, p. ej., los enlaces `javascript:`). Por eso solo corre en el navegador (DOMPurify
// necesita el DOM); en el servidor `ChatMarkdown` pinta texto plano.
// Los bloques de código no se convierten en HTML: se devuelven aparte para que los pinte `ChatCodeBlock` (con resaltado).

export type MarkdownBlock =
  | { kind: 'html', html: string }
  | { kind: 'code', code: string, language: string }

type Renderer = (source: string) => MarkdownBlock[]

/** Etiquetas que nunca se pintan: estilos que romperían la página, formularios e imágenes remotas (rastreo). */
const FORBID_TAGS = ['style', 'form', 'img', 'iframe', 'object', 'embed']
/** Bloques ya convertidos por su texto: al transmitir, solo el último bloque cambia y los demás no se reprocesan. */
const CACHE_LIMIT = 500

let renderer: Promise<Renderer> | null = null

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, char => ENTITIES[char]!)

async function createRenderer(): Promise<Renderer> {
  const [{ Marked }, { default: DOMPurify }] = await Promise.all([import('marked'), import('dompurify')])
  // `breaks`: un salto de línea es un salto de línea (como `remark-breaks` en prompt-kit). GFM: tablas, tachado, listas de tareas.
  const marked = new Marked({ gfm: true, breaks: true, async: false, renderer: { html: ({ text }) => escapeHtml(text) } })
  const purify = DOMPurify(window)
  // Los enlaces del modelo abren en otra pestaña y sin `opener`.
  purify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A' && node.hasAttribute('href')) {
      node.setAttribute('target', '_blank')
      node.setAttribute('rel', 'noopener noreferrer')
    }
  })
  const cache = new Map<string, MarkdownBlock>()

  return (source) => {
    const tokens = marked.lexer(source)
    // Las líneas en blanco entre bloques (`space`) no se pintan: el espacio lo pone el contenedor.
    return tokens.filter(token => token.type !== 'space').map((token) => {
      const hit = cache.get(token.raw)
      if (hit) return hit
      const block: MarkdownBlock = token.type === 'code'
        ? { kind: 'code', code: token.text, language: codeLanguage(token.lang) }
        : { kind: 'html', html: purify.sanitize(marked.parser(Object.assign([token], { links: tokens.links })), { FORBID_TAGS }) }
      if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!)
      cache.set(token.raw, block)
      return block
    })
  }
}

/** Bloques de `source` listos para pintar. Solo en el navegador. */
export async function renderMarkdown(source: string): Promise<MarkdownBlock[]> {
  renderer ??= createRenderer().catch((error) => {
    renderer = null
    throw error
  })
  return (await renderer)(source)
}
