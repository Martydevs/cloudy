// Buscar en la página (change `search-redesign`, design D7): en páginas sin colección (inicio, perfil, fichas, formularios)
// resalta el texto visible de `#contenido` que coincide, con «n de m» y anterior/siguiente. Usa la API CSS Custom
// Highlight: no reescribe el DOM (Vue sigue dueño de sus nodos). Sin esa API se cuenta y se desplaza igual, sin pintar.
import type { Ref } from 'vue'

export const FIND_HIGHLIGHT = 'cloudy-find'
export const FIND_CURRENT_HIGHLIGHT = 'cloudy-find-current'
const FIND_DEBOUNCE_MS = 150
const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'TEMPLATE'])

interface HighlightRegistry { set: (name: string, value: unknown) => void, delete: (name: string) => void }
type HighlightCtor = new (...ranges: Range[]) => unknown

function registry(): { highlights: HighlightRegistry, Highlight: HighlightCtor } | null {
  const css = globalThis.CSS as unknown as { highlights?: HighlightRegistry } | undefined
  const Highlight = (globalThis as unknown as { Highlight?: HighlightCtor }).Highlight
  return css?.highlights && Highlight ? { highlights: css.highlights, Highlight } : null
}

/** El nodo de texto se ve: su elemento se dibuja y no está oculto a la tecnología de asistencia. */
function visible(element: Element): boolean {
  if (SKIP.has(element.tagName) || element.closest('[aria-hidden="true"], [hidden], [inert]')) return false
  const check = (element as Element & { checkVisibility?: (options?: object) => boolean }).checkVisibility
  return check ? check.call(element, { visibilityProperty: true }) : true
}

/** Rangos de cada coincidencia de `text` en el texto visible de `root` (sin distinguir mayúsculas). */
export function findRanges(root: Element, text: string): Range[] {
  const needle = text.trim().toLocaleLowerCase('es')
  if (!needle) return []
  const ranges: Range[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: node => (node.parentElement && visible(node.parentElement) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  })
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const value = (node.nodeValue ?? '').toLocaleLowerCase('es')
    for (let index = value.indexOf(needle); index >= 0; index = value.indexOf(needle, index + needle.length)) {
      const range = document.createRange()
      range.setStart(node, index)
      range.setEnd(node, index + needle.length)
      ranges.push(range)
    }
  }
  return ranges
}

export function useFindInPage(text: Ref<string>, active: Ref<boolean>, rootSelector = '#contenido') {
  const ranges = shallowRef<Range[]>([])
  /** Índice de la coincidencia actual; -1 sin coincidencias. */
  const current = ref(-1)
  const total = computed(() => ranges.value.length)
  const reducedMotion = usePreferredReducedMotion()

  function paint() {
    const api = registry()
    if (!api) return
    if (!active.value || ranges.value.length === 0) {
      api.highlights.delete(FIND_HIGHLIGHT)
      api.highlights.delete(FIND_CURRENT_HIGHLIGHT)
      return
    }
    const now = ranges.value[current.value]
    api.highlights.set(FIND_HIGHLIGHT, new api.Highlight(...ranges.value.filter(range => range !== now)))
    if (now) api.highlights.set(FIND_CURRENT_HIGHLIGHT, new api.Highlight(now))
    else api.highlights.delete(FIND_CURRENT_HIGHLIGHT)
  }

  function scrollToCurrent() {
    const range = ranges.value[current.value]
    const element = range?.startContainer.parentElement
    element?.scrollIntoView({ block: 'center', behavior: reducedMotion.value === 'reduce' ? 'auto' : 'smooth' })
  }

  /** Vuelve a buscar; con `keep` conserva la coincidencia actual si sigue existiendo (cambios del DOM). */
  function compute(keep = false) {
    if (import.meta.server) return
    const root = document.querySelector(rootSelector)
    const previous = ranges.value[current.value]
    const next = active.value && root ? findRanges(root, text.value) : []
    ranges.value = next
    if (next.length === 0) current.value = -1
    else if (keep && previous) {
      const same = next.findIndex(range => range.startContainer === previous.startContainer && range.startOffset === previous.startOffset)
      current.value = same >= 0 ? same : Math.min(current.value, next.length - 1)
    }
    else {
      current.value = 0
      scrollToCurrent()
    }
    paint()
  }

  function move(step: 1 | -1) {
    if (total.value === 0) return
    current.value = (current.value + step + total.value) % total.value
    paint()
    scrollToCurrent()
  }

  const computeLater = useDebounceFn(() => compute(), FIND_DEBOUNCE_MS)
  watch(text, () => void computeLater())
  watch(active, () => compute())

  // Lo que la página dibuja después (datos que llegan, secciones que se abren) también cuenta mientras se busca.
  let observer: MutationObserver | null = null
  watchEffect(() => {
    observer?.disconnect()
    observer = null
    if (import.meta.server || !active.value) return
    const root = document.querySelector(rootSelector)
    if (!root) return
    const refresh = useDebounceFn(() => compute(true), FIND_DEBOUNCE_MS)
    observer = new MutationObserver(() => void refresh())
    observer.observe(root, { childList: true, subtree: true, characterData: true })
  })

  onScopeDispose(() => {
    observer?.disconnect()
    const api = registry()
    api?.highlights.delete(FIND_HIGHLIGHT)
    api?.highlights.delete(FIND_CURRENT_HIGHLIGHT)
  })

  return { total, current, next: () => move(1), previous: () => move(-1), refresh: () => compute() }
}
