// Capa de un reproductor visible (el iframe de YouTube, un video del drive) que sigue sonando al cambiar de página. Sacar un
// `<iframe>` o un `<video>` del documento, o moverlo de lugar, lo recarga o lo pausa; por eso el elemento vive en un
// contenedor colgado de `<body>` una sola vez y nunca se mueve. En la página del reproductor se coloca encima de su hueco
// (`anchor`), siguiéndolo en cada cuadro (desplazamiento, cambios de diseño); fuera de ella queda fuera de la pantalla, con
// su tamaño normal, inerte y oculto para lectores de pantalla, y sigue sonando. Va debajo de la barra superior, las
// bandejas y las barras de selección (`z-10` contra su `z-30`/`z-40`) y de los diálogos (capa superior).

export interface MediaOverlay {
  /** El contenedor: el reproductor se agrega aquí. */
  readonly el: HTMLElement
  /** Lo coloca sobre `target` (su hueco en la página) o, con `null`, fuera de la pantalla. */
  anchor: (target: HTMLElement | null) => void
  readonly anchored: () => boolean
  /** Lo quita del documento (cerrar el reproductor). */
  destroy: () => void
}

/** Tamaño fuera de la pantalla: el de un reproductor normal, para que el navegador no lo trate como diminuto. */
const PARKED = { width: 480, height: 270 }

export function createMediaOverlay(name: string): MediaOverlay {
  const el = document.createElement('div')
  el.dataset.mediaOverlay = name
  el.style.position = 'fixed'
  el.style.zIndex = '10'
  el.style.overflow = 'hidden'
  document.body.appendChild(el)

  let target: HTMLElement | null = null
  let frame = 0
  let last = ''

  function park() {
    el.style.left = '-10000px'
    el.style.top = '0px'
    el.style.width = `${PARKED.width}px`
    el.style.height = `${PARKED.height}px`
    el.style.borderRadius = ''
    el.setAttribute('aria-hidden', 'true')
    el.inert = true
    last = ''
  }

  function follow() {
    frame = 0
    if (!target) return
    if (!target.isConnected) return anchor(null)
    const rect = target.getBoundingClientRect()
    const next = `${rect.left},${rect.top},${rect.width},${rect.height}`
    if (next !== last) {
      last = next
      el.style.left = `${rect.left}px`
      el.style.top = `${rect.top}px`
      el.style.width = `${rect.width}px`
      el.style.height = `${rect.height}px`
      el.style.borderRadius = getComputedStyle(target).borderRadius
    }
    frame = requestAnimationFrame(follow)
  }

  function anchor(next: HTMLElement | null) {
    if (next === target) return
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    target = next
    if (!next) return park()
    el.removeAttribute('aria-hidden')
    el.inert = false
    follow()
  }

  park()
  return {
    el,
    anchor,
    anchored: () => target !== null,
    destroy: () => {
      anchor(null)
      el.remove()
    },
  }
}
