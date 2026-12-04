// Muestra en la página un resultado del panel que no tiene página propia (change `search-redesign`, design D6): espera a
// que aparezca su `[data-search-hit="<categoría>:<id>"]` dentro de `#contenido`, lo lleva a la vista, lo enfoca y lo marca
// un momento. Si no está en la parte cargada de la lista, el foco va al contenido y un aviso pide desplazarse.

/** Tiempo máximo de espera a que la página dibuje el registro (filtro nuevo, navegación, calendario diferido). */
export const REVEAL_TIMEOUT_MS = 5000
/** Cuánto dura la marca sobre el registro mostrado. */
export const REVEAL_MARK_MS = 2000
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'

/** El primero que se dibuja: una página puede tener el mismo registro en tarjeta (teléfono) y en tabla (escritorio). */
function visibleMatch(root: Element, selector: string): HTMLElement | null {
  const all = [...root.querySelectorAll<HTMLElement>(selector)]
  return all.find(element => element.checkVisibility?.() ?? true) ?? null
}

function waitFor(selector: string, timeout: number): Promise<HTMLElement | null> {
  const root = document.getElementById('contenido') ?? document.body
  const found = visibleMatch(root, selector)
  if (found) return Promise.resolve(found)
  return new Promise((resolve) => {
    const observer = new MutationObserver(() => {
      const element = visibleMatch(root, selector)
      if (element) done(element)
    })
    const timer = setTimeout(() => done(null), timeout)
    function done(element: HTMLElement | null) {
      observer.disconnect()
      clearTimeout(timer)
      resolve(element)
    }
    observer.observe(root, { childList: true, subtree: true })
  })
}

export function useSearchReveal() {
  const reducedMotion = usePreferredReducedMotion()
  const toast = useToast()

  async function reveal(key: string): Promise<boolean> {
    if (import.meta.server) return false
    const element = await waitFor(`[data-search-hit="${CSS.escape(key)}"]`, REVEAL_TIMEOUT_MS)
    if (!element) {
      document.getElementById('contenido')?.focus()
      toast.info(messages.search.notLoaded)
      return false
    }
    const target = element.matches(FOCUSABLE) ? element : element.querySelector<HTMLElement>(FOCUSABLE) ?? element
    if (target === element && !element.matches(FOCUSABLE)) element.setAttribute('tabindex', '-1')
    element.scrollIntoView({ block: 'center', inline: 'center', behavior: reducedMotion.value === 'reduce' ? 'auto' : 'smooth' })
    target.focus({ preventScroll: true })
    element.setAttribute('data-search-revealed', '')
    setTimeout(() => element.removeAttribute('data-search-revealed'), REVEAL_MARK_MS)
    return true
  }

  return { reveal }
}
