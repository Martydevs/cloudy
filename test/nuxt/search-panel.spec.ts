// Panel de búsqueda de la barra (change `search-redesign`): combobox, modos, etiquetas, estados, «Mostrar más», la página
// que sigue al panel, mostrar un registro en la página y buscar en la página.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { getQuery } from 'h3'
import { nextTick } from 'vue'
import type { DOMWrapper } from '@vue/test-utils'
import AppTopbar from '~/components/app/AppTopbar.vue'
import { calls, failWith, flush, mockApi, resetCalls } from './helpers/api'

const { navigateToMock } = vi.hoisted(() => ({ navigateToMock: vi.fn() }))
mockNuxtImport('navigateTo', () => navigateToMock)

const FOLDER = '3f2504e0-4f89-11d3-9a0c-0305e82c3301'

/** La pausa del texto (300 ms) y las peticiones que dispara. */
async function settle() {
  await new Promise(resolve => setTimeout(resolve, 340))
  await flush(10)
}

type Wrapper = Awaited<ReturnType<typeof mountSuspended>>
const field = (wrapper: Wrapper) => wrapper.get('input[role="combobox"]')
const options = (wrapper: Wrapper): DOMWrapper<Element>[] => wrapper.findAll('[role="option"]')
const status = (wrapper: Wrapper) => wrapper.get('form [role="status"]').text()

const mounted: Wrapper[] = []
async function mountAt(route: string) {
  const wrapper = await mountSuspended(AppTopbar, { attachTo: document.body, route })
  mounted.push(wrapper)
  return wrapper
}

async function openAndType(wrapper: Wrapper, text: string) {
  const input = field(wrapper)
  ;(input.element as HTMLInputElement).focus()
  await input.trigger('focus')
  await flush(10)
  await input.setValue(text)
  await settle()
}

// El panel es un componente diferido (`LazySearchPanel`): con toda la suite en paralelo, la primera transformación de su
// módulo (y de sus fuentes) puede tardar más que la pausa de la primera prueba. Se carga una vez antes, sin cambiar qué se prueba.
beforeAll(async () => {
  await import('~/components/search/SearchPanel.vue')
}, 60_000)

let contenido: HTMLElement
beforeEach(() => {
  resetCalls()
  navigateToMock.mockReset()
  useToast().toasts.value = []
  contenido = document.createElement('main')
  contenido.id = 'contenido'
  contenido.tabIndex = -1
  document.body.append(contenido)
  mockApi('GET', '/api/files/search', (event) => {
    const { cursor } = getQuery(event)
    if (cursor) return { folders: [], files: [{ id: 'f3', name: 'domingo-3.mp3', category: 'audio', path: [] }], nextCursor: null }
    return {
      folders: [{ id: FOLDER, name: 'Domingo', parentId: null, path: [] }],
      files: [{ id: 'f1', name: 'domingo.mp3', category: 'audio', path: ['Música'] }],
      nextCursor: 'c2',
    }
  })
  // «Global» también busca en el panel de sonidos (listas completas); aquí vacías salvo en sus propias pruebas.
  mockApi('GET', '/api/soundboard/sonidos', { items: [] })
  mockApi('GET', '/api/soundboard/packs', { items: [] })
})

afterEach(() => {
  // Una prueba que falla a medias no deja el panel montado (ni sus atajos) para la siguiente.
  for (const wrapper of mounted.splice(0)) {
    try {
      wrapper.unmount()
    }
    catch {
      // Ya desmontado por la prueba.
    }
  }
  contenido.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('combobox y modos', () => {
  it('abre con el foco y muestra una indicación (no atajos); Escape lo cierra y conserva el texto', async () => {
    const wrapper = await mountAt(`/archivos/ver/${FOLDER}`)
    const input = field(wrapper)
    expect(input.attributes()).toMatchObject({ 'aria-label': 'Buscar', 'aria-autocomplete': 'list', 'aria-expanded': 'false' })
    expect(wrapper.find('#search-panel').exists()).toBe(false)

    ;(input.element as HTMLInputElement).focus()
    await input.trigger('focus')
    await settle()
    expect(input.attributes('aria-expanded')).toBe('true')
    expect(input.attributes('aria-controls')).toBe('search-panel-results')
    expect(wrapper.find('#search-panel-results[role="listbox"]').exists()).toBe(true)
    // Fuera de una colección abre en «Global», con la indicación del drive.
    expect((wrapper.get('input[type="radio"][value="global"]').element as HTMLInputElement).checked).toBe(true)
    expect(wrapper.get('[data-search-prompt]').text()).toContain('Escribe para buscar en todo el drive')
    expect(wrapper.find('kbd').text()).toBe('/')

    await input.setValue('coro')
    await input.trigger('keydown', { key: 'Escape' })
    expect(input.attributes('aria-expanded')).toBe('false')
    expect((input.element as HTMLInputElement).value).toBe('coro')
    expect(wrapper.get('#search-panel').isVisible()).toBe(false)
    wrapper.unmount()
  })

  it('«/» enfoca y abre; en un área con colección abre en «Esta página» y conserva el modo elegido hasta cambiar de página', async () => {
    mockApi('GET', '/api/peticiones', { items: [], nextCursor: null })
    mockApi('GET', '/api/peticiones/colecciones', { items: [] })
    const wrapper = await mountAt('/peticiones')
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }))
    await flush(10)
    expect(document.activeElement).toBe(field(wrapper).element)
    expect((wrapper.get('input[value="page"]').element as HTMLInputElement).checked).toBe(true)
    expect(wrapper.get('[data-search-scope]').text()).toBe('Solo en Peticiones')
    expect(wrapper.findAll('[data-category]').map(b => b.text())).toEqual(['Petición', 'Colección'])

    await wrapper.get('input[value="global"]').setValue(true)
    expect(wrapper.get('[data-search-scope]').text()).toBe('Archivos y carpetas de todo el drive, y los sonidos')
    expect(wrapper.findAll('[data-category]').map(b => b.text())).toEqual(['Carpeta', 'Imagen', 'Video', 'Audio', 'Presentación', 'Documento'])

    await useRouter().push('/usuarios')
    await flush(10)
    expect((wrapper.get('input[value="page"]').element as HTMLInputElement).checked).toBe(true)
    // Un área con una sola categoría no muestra etiquetas.
    expect(wrapper.findAll('[data-category]')).toHaveLength(0)
    wrapper.unmount()
  })

  it('lo tecleado antes de que el panel termine de cargar también filtra la página (regresión)', async () => {
    mockApi('GET', '/api/trash', [])
    const wrapper = await mountAt('/papelera')
    const input = field(wrapper)
    // Foco y texto en el mismo tick: el panel se monta con el texto ya escrito.
    ;(input.element as HTMLInputElement).focus()
    await input.setValue('acta')
    await settle()
    expect(useRoute().query.buscar).toBe('acta')
  })

  it('si el campo ya trae texto al montar el panel, busca enseguida; un clic en el campo enfocado lo reabre (regresión)', async () => {
    mockApi('GET', '/api/trash', [{ id: 't1', kind: 'file', name: 'acta.pdf', originalPath: [] }])
    const wrapper = await mountAt('/papelera?buscar=acta')
    const input = field(wrapper)
    expect((input.element as HTMLInputElement).value).toBe('acta')
    ;(input.element as HTMLInputElement).focus()
    await input.trigger('focus')
    await settle()
    expect(options(wrapper).map(o => o.attributes('data-hit'))).toEqual(['file:t1'])

    await input.trigger('keydown', { key: 'Escape' })
    expect(input.attributes('aria-expanded')).toBe('false')
    await input.trigger('click')
    expect(input.attributes('aria-expanded')).toBe('true')
  })

  it('se cierra al tocar fuera, al salir el foco de la búsqueda y al navegar', async () => {
    const wrapper = await mountAt('/')
    const input = field(wrapper)
    await input.trigger('focus')
    await settle()
    // `onClickOutside` decide con `pointerdown` y actúa con el `click`.
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    expect(input.attributes('aria-expanded')).toBe('false')

    await input.trigger('focus')
    const outside = document.createElement('button')
    document.body.append(outside)
    await wrapper.get('form').trigger('focusout', { relatedTarget: outside })
    expect(input.attributes('aria-expanded')).toBe('false')
    // Moverse dentro del panel no lo cierra.
    await input.trigger('focus')
    await wrapper.get('form').trigger('focusout', { relatedTarget: wrapper.get('input[value="page"]').element })
    expect(input.attributes('aria-expanded')).toBe('true')
    outside.remove()

    await useRouter().push('/papelera')
    await flush()
    expect(input.attributes('aria-expanded')).toBe('false')
    wrapper.unmount()
  })
})

describe('teclado virtual', () => {
  const { happyDOM } = window as unknown as { happyDOM: { setViewport: (viewport: { width: number, height: number }) => void } }
  afterEach(() => {
    Reflect.deleteProperty(window, 'visualViewport')
    happyDOM.setViewport({ width: 1024, height: 768 })
  })

  it('con el foco en el panel (no solo en el campo) la barra sigue sobre el teclado y el panel cabe sobre la barra', async () => {
    happyDOM.setViewport({ width: 360, height: 800 })
    const viewport = Object.assign(new EventTarget(), { height: 500, offsetTop: 0 })
    Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true })
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ top: 420, bottom: 482, left: 12, right: 348, width: 336, height: 62, x: 12, y: 420, toJSON: () => ({}) } as DOMRect)
    const wrapper = await mountAt('/')
    const input = field(wrapper)
    ;(input.element as HTMLInputElement).focus()
    await settle()
    const header = wrapper.get('header').element as HTMLElement
    expect(header.style.getPropertyValue('--keyboard-inset')).toBe('300px')
    // Lo que queda entre el borde superior y la barra, menos el margen.
    expect((wrapper.get('#search-panel').element as HTMLElement).style.maxHeight).toBe('408px')
    // Con el panel abierto, la barra queda sobre bandejas y barras de selección.
    expect(header.classList).toContain('z-50')

    ;(wrapper.get('input[value="page"]').element as HTMLInputElement).focus()
    viewport.dispatchEvent(new Event('resize'))
    await nextTick()
    expect(header.style.getPropertyValue('--keyboard-inset')).toBe('300px')
  })
})

describe('Global', () => {
  it('lista carpetas y archivos con su categoría, anuncia el total y abre la opción activa con ↓ y Enter', async () => {
    const wrapper = await mountAt('/')
    await openAndType(wrapper, 'domingo')
    const rows = options(wrapper)
    expect(rows.map(r => r.text())).toEqual([
      expect.stringMatching(/^Domingo\s*Archivos\s*Carpeta$/),
      expect.stringMatching(/^domingo\.mp3\s*Archivos \/ Música\s*Audio$/),
    ])
    // El texto buscado va marcado en el título.
    expect(rows[1]!.get('mark').text()).toBe('domingo')
    expect(status(wrapper)).toBe('Más de 2 resultados')

    const input = field(wrapper)
    await input.trigger('keydown', { key: 'ArrowDown' })
    await input.trigger('keydown', { key: 'ArrowDown' })
    await flush()
    expect(input.attributes('aria-activedescendant')).toBe(rows[1]!.attributes('id'))
    expect(rows[1]!.attributes('aria-selected')).toBe('true')
    await input.trigger('keydown', { key: 'ArrowUp' })
    await input.trigger('keydown', { key: 'End' })
    await input.trigger('keydown', { key: 'Home' })
    await flush()
    expect(options(wrapper)[0]!.attributes('aria-selected')).toBe('true')
    await input.trigger('keydown', { key: 'Enter' })
    await flush()
    expect(navigateToMock).toHaveBeenCalledWith(`/archivos/${FOLDER}`)
    expect(input.attributes('aria-expanded')).toBe('false')
    wrapper.unmount()
  })

  it('también lista sonidos y packs del soundboard; elegir uno abre /soundboard', async () => {
    mockApi('GET', '/api/soundboard/sonidos', { items: [{ id: 's1', name: 'Domingo alegre', category: 'Celebración' }] })
    mockApi('GET', '/api/soundboard/packs', { items: [{ id: 'k1', name: 'Juegos del domingo', itemCount: 2 }] })
    const wrapper = await mountAt('/')
    await openAndType(wrapper, 'domingo')
    const rows = options(wrapper).map(r => r.text())
    expect(rows).toEqual(expect.arrayContaining([
      expect.stringMatching(/^Domingo alegre\s*Celebración\s*Sonido$/),
      expect.stringMatching(/^Juegos del domingo\s*2 sonidos\s*Pack$/),
    ]))
    const pack = options(wrapper).find(r => r.text().startsWith('Juegos del domingo'))!
    await pack.trigger('click')
    await flush()
    expect(navigateToMock).toHaveBeenCalledWith('/soundboard?pack=k1')
    wrapper.unmount()
  })

  it('Enter sin opción elegida lleva a los resultados del drive; «Ver todos» también', async () => {
    const wrapper = await mountAt('/')
    await openAndType(wrapper, '  domingo ')
    expect(wrapper.get('a[href="/archivos?q=domingo"]').text()).toContain('Ver todos los resultados de «domingo»')
    await wrapper.get('form').trigger('submit')
    expect(navigateToMock).toHaveBeenCalledWith({ path: '/archivos', query: { q: 'domingo' } })
    wrapper.unmount()
  })

  it('«Mostrar más resultados» agrega la página siguiente', async () => {
    const wrapper = await mountAt('/')
    await openAndType(wrapper, 'domingo')
    const more = wrapper.findAll('button').find(b => b.text() === 'Mostrar más resultados')!
    await more.trigger('click')
    await flush(10)
    expect(options(wrapper).map(o => o.attributes('data-hit'))).toEqual([`folder:${FOLDER}`, 'audio:f1', 'audio:f3'])
    expect(wrapper.findAll('button').some(b => b.text() === 'Mostrar más resultados')).toBe(false)
    expect(status(wrapper)).toBe('3 resultados')
    wrapper.unmount()
  })

  it('etiquetas: varias = cualquiera de ellas, con palomita y `aria-pressed`; ninguna = todas', async () => {
    const queries: Record<string, unknown>[] = []
    mockApi('GET', '/api/files/search', (event) => {
      queries.push(getQuery(event))
      return { folders: [], files: [], nextCursor: null }
    })
    const wrapper = await mountAt('/')
    await openAndType(wrapper, 'acta')
    const tag = (label: string) => wrapper.findAll('[data-category]').find(b => b.text() === label)!
    await tag('Carpeta').trigger('click')
    await tag('Audio').trigger('click')
    await flush(10)
    expect(queries.at(-1)).toMatchObject({ q: 'acta', type: 'folder,audio' })
    expect(tag('Carpeta').attributes('aria-pressed')).toBe('true')
    expect(tag('Audio').find('svg, [name="lucide:check"], .iconify').exists() || tag('Audio').html().includes('check')).toBe(true)
    expect(tag('Imagen').attributes('aria-pressed')).toBe('false')
    // Sin resultados y con etiquetas, la ayuda sugiere quitarlas.
    expect(wrapper.get('[data-search-empty]').text()).toContain('Nada coincide con «acta»')
    expect(wrapper.get('[data-search-empty]').text()).toContain('quita filtros de categoría')

    await tag('Carpeta').trigger('click')
    await tag('Audio').trigger('click')
    await flush(10)
    expect(queries.at(-1)).not.toHaveProperty('type')
    wrapper.unmount()
  })

  it('error con «Reintentar»', async () => {
    mockApi('GET', '/api/files/search', failWith(500))
    const wrapper = await mountAt('/')
    await openAndType(wrapper, 'acta')
    expect(wrapper.get('[role="alert"]').text()).toContain('No pudimos completar la búsqueda')
    expect(status(wrapper)).toContain('No pudimos completar la búsqueda')
    mockApi('GET', '/api/files/search', { folders: [], files: [{ id: 'f9', name: 'acta.pdf', category: 'presentation', path: [] }], nextCursor: null })
    await wrapper.findAll('button').find(b => b.text().includes('Reintentar'))!.trigger('click')
    await flush(10)
    expect(options(wrapper)).toHaveLength(1)
    wrapper.unmount()
  })
})

describe('Esta página', () => {
  it('Papelera: filtra la lista completa aquí, escribe `?buscar=` en la página y muestra el registro elegido', async () => {
    mockApi('GET', '/api/trash', [
      { id: 't1', kind: 'file', name: 'acta.pdf', originalPath: ['Docs'] },
      { id: 't2', kind: 'folder', name: 'Otra', originalPath: [] },
    ])
    const row = document.createElement('div')
    row.dataset.searchHit = 'file:t1'
    const restore = document.createElement('button')
    restore.textContent = 'Restaurar'
    row.append(restore)
    contenido.append(row)
    row.scrollIntoView = vi.fn()

    const wrapper = await mountAt('/papelera')
    await openAndType(wrapper, 'acta')
    expect(useRoute().query.buscar).toBe('acta')
    expect(options(wrapper).map(o => o.attributes('data-hit'))).toEqual(['file:t1'])
    await options(wrapper)[0]!.trigger('click')
    await flush(10)
    expect(document.activeElement).toBe(restore)
    expect(row.hasAttribute('data-search-revealed')).toBe(true)
    expect(row.scrollIntoView).toHaveBeenCalled()

    // Vaciar el campo quita el filtro de la página al instante.
    await field(wrapper).setValue('')
    await flush(10)
    expect(useRoute().query.buscar).toBeUndefined()
    wrapper.unmount()
  })

  it('un registro que no está en la parte cargada: foco al contenido y aviso', { timeout: 12_000 }, async () => {
    mockApi('GET', '/api/users', { items: [{ userId: 'u7', name: 'Ana', email: 'ana@iglesia.org' }], total: 1 })
    const wrapper = await mountAt('/usuarios')
    await openAndType(wrapper, 'ana')
    await options(wrapper)[0]!.trigger('click')
    // La página tiene hasta 5 s para dibujar el registro.
    await new Promise(resolve => setTimeout(resolve, 5200))
    await flush()
    expect(document.activeElement).toBe(contenido)
    expect(useToast().toasts.value.at(-1)?.message).toBe('Está más abajo en la lista: desplázate para verlo.')
    wrapper.unmount()
  })

  it('Enter sin opción: la página ya está filtrada, el foco va al contenido', async () => {
    mockApi('GET', '/api/users', { items: [], total: 0 })
    const wrapper = await mountAt('/usuarios')
    await openAndType(wrapper, 'zz')
    expect(wrapper.get('[data-search-empty]').text()).toContain('Prueba con otra palabra.')
    await field(wrapper).trigger('keydown', { key: 'Enter' })
    await flush()
    expect(document.activeElement).toBe(contenido)
    expect(useRoute().query.buscar).toBe('zz')
    wrapper.unmount()
  })

  it('carpeta: las etiquetas son `?type=` de la página; el texto quita la vista global `q`', async () => {
    const queries: Record<string, unknown>[] = []
    mockApi('GET', `/api/folders/${FOLDER}/children`, (event) => {
      queries.push(getQuery(event))
      return { folder: null, breadcrumbs: [], folders: [], files: [], nextCursor: null }
    })
    const wrapper = await mountAt(`/archivos/${FOLDER}?type=image`)
    await openAndType(wrapper, 'foto')
    const tag = (label: string) => wrapper.findAll('[data-category]').find(b => b.text() === label)!
    expect(tag('Imagen').attributes('aria-pressed')).toBe('true')
    expect(queries.at(-1)).toMatchObject({ q: 'foto', type: 'image' })
    await tag('Video').trigger('click')
    await flush(10)
    expect(useRoute().query.type).toBe('image,video')
    expect(useRoute().query.buscar).toBe('foto')
    expect(queries.at(-1)).toMatchObject({ type: 'image,video' })
    wrapper.unmount()
  })

  it('el campo adopta el filtro que cambia la página (p. ej. «Quitar filtro»)', async () => {
    const wrapper = await mountAt('/papelera?buscar=acta')
    expect((field(wrapper).element as HTMLInputElement).value).toBe('acta')
    await useRouter().replace('/papelera')
    await flush()
    expect((field(wrapper).element as HTMLInputElement).value).toBe('')
    wrapper.unmount()
  })

  it('Calendario: abre el día en el calendario y lo muestra', async () => {
    mockApi('GET', '/api/calendario/buscar', { items: [{ id: 'w1', title: 'Retiro', date: '2025-03-08', kind: 'special', status: 'finished' }], nextCursor: null })
    const event = document.createElement('button')
    event.dataset.searchHit = 'workday:w1'
    event.scrollIntoView = vi.fn()
    contenido.append(event)
    const wrapper = await mountAt('/calendario')
    await openAndType(wrapper, 'retiro')
    expect(useRoute().query.buscar).toBeUndefined()
    await options(wrapper)[0]!.trigger('click')
    await flush(10)
    expect(navigateToMock).toHaveBeenCalledWith('/calendario?fecha=2025-03-08')
    expect(document.activeElement).toBe(event)
    wrapper.unmount()
  })
})

describe('buscar en la página', () => {
  const highlights = new Map<string, unknown>()
  beforeEach(() => {
    highlights.clear()
    vi.stubGlobal('Highlight', class {
      ranges: Range[]
      constructor(...ranges: Range[]) {
        this.ranges = ranges
      }
    })
    // happy-dom devuelve un `CSS` nuevo en cada lectura y no trae `highlights`: se reemplaza entero, con su `escape`.
    const real = globalThis.CSS
    vi.stubGlobal('CSS', {
      escape: (value: string) => real.escape(value),
      supports: () => false,
      highlights: { set: (k: string, v: unknown) => highlights.set(k, v), delete: (k: string) => highlights.delete(k) },
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('cuenta las coincidencias visibles, resalta la actual y se mueve con los botones y con Enter / Mayús + Enter', async () => {
    contenido.innerHTML = '<h1>Mi perfil</h1><p>Perfil de Ana</p><p hidden>perfil oculto</p><p aria-hidden="true">perfil decorativo</p>'
    Element.prototype.scrollIntoView = vi.fn()
    const wrapper = await mountAt('/perfil')
    const input = field(wrapper)
    await input.trigger('focus')
    await flush(10)
    await wrapper.get('input[value="page"]').setValue(true)
    await flush()
    // Buscando en la página no hay lista de resultados que anunciar.
    expect(input.attributes('aria-expanded')).toBe('false')
    expect(input.attributes('aria-controls')).toBeUndefined()
    expect(wrapper.text()).toContain('Escribe para buscar en esta página')
    await input.setValue('perfil')
    await settle()
    expect(wrapper.get('[data-find-count]').text()).toBe('1 de 2 coincidencias')
    expect(status(wrapper)).toBe('1 de 2 coincidencias')
    expect((highlights.get('cloudy-find-current') as { ranges: Range[] }).ranges[0]!.toString()).toBe('perfil')
    expect((highlights.get('cloudy-find') as { ranges: Range[] }).ranges).toHaveLength(1)

    await wrapper.get('button[aria-label="Siguiente"]').trigger('click')
    expect(wrapper.get('[data-find-count]').text()).toBe('2 de 2 coincidencias')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.get('[data-find-count]').text()).toBe('1 de 2 coincidencias')
    await input.trigger('keydown', { key: 'Enter', shiftKey: true })
    expect(wrapper.get('[data-find-count]').text()).toBe('2 de 2 coincidencias')
    await wrapper.get('button[aria-label="Anterior"]').trigger('click')
    expect(wrapper.get('[data-find-count]').text()).toBe('1 de 2 coincidencias')

    await input.setValue('nada')
    await settle()
    expect(wrapper.get('[data-find-count]').text()).toBe('Nada en esta página coincide')
    expect(wrapper.get('button[aria-label="Siguiente"]').attributes('disabled')).toBeDefined()
    expect(highlights.size).toBe(0)

    // Lo que la página dibuja después también cuenta.
    await input.setValue('ana')
    await settle()
    expect(wrapper.get('[data-find-count]').text()).toBe('1 de 1 coincidencia')
    contenido.insertAdjacentHTML('beforeend', '<p>Ana otra vez</p>')
    await settle()
    expect(wrapper.get('[data-find-count]').text()).toBe('1 de 2 coincidencias')

    // Al cerrar se quitan los resaltados.
    await input.trigger('keydown', { key: 'Escape' })
    await flush()
    expect(highlights.size).toBe(0)
    wrapper.unmount()
    expect(calls.filter(c => c.url.startsWith('/api/files'))).toHaveLength(0)
  })
})
