// Página /soundboard: cuatro estados (cargando, vacío, error con reintento, contenido agrupado), filtros por chip, texto
// (`?buscar=`, sin acentos) y pack (`?pack=`), estrella optimista, selección podada al filtrar, borrado con sonidos saltados,
// packs (abrir, volver, crear desde la selección, quitar del pack, acciones solo para autor o admin) y reproducción.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import type { VueWrapper } from '@vue/test-utils'
import type { SoundPack } from '#shared/types/api'
import SoundboardPage from '~/pages/soundboard/index.vue'
import { buttonsWithText, calls, failFromServer, failWith, flush, mockApi, resetCalls } from './helpers/api'
import { library, pack, setMe, toasts } from './soundboard-fixtures'

// howler nunca se carga de verdad: un sonido simulado que «carga» al instante.
vi.mock('howler', () => {
  class Howl {
    options: Record<string, (...args: unknown[]) => void>
    constructor(options: Record<string, (...args: unknown[]) => void>) {
      this.options = options
    }

    state() {
      return 'loaded'
    }

    play() {
      this.options.onplay?.(1)
      return 1
    }

    pause() {}
    stop() {
      this.options.onstop?.(1)
    }

    seek() {
      return 0
    }

    unload() {}
  }
  return { Howl, Howler: { volume: () => {} } }
})

type Wrapper = VueWrapper

beforeEach(() => {
  clearNuxtData()
  resetCalls()
  useToast().toasts.value = []
  useState('soundboard-player').value = undefined
  setMe('editor')
  mockApi('GET', '/api/me', () => useMe().me.value)
  mockApi('GET', '/api/soundboard/sonidos', { items: library() })
  mockApi('GET', '/api/soundboard/packs', { items: [pack(), pack({ id: 'k2', name: 'Ajeno', author: { userId: 'u2', name: 'Luis', active: true }, soundIds: ['s6'], itemCount: 1 })] })
  mockApi('GET', '/api/files/f1/content', '')
})

let mounted: Wrapper | null = null
afterEach(() => {
  mounted?.unmount()
  mounted = null
})

async function mount(route = '/soundboard') {
  mounted = await mountSuspended(SoundboardPage, { route, attachTo: document.body })
  await flush(10)
  return mounted
}

/** Encabezados de categoría, sin su conteo. */
const headings = (wrapper: Wrapper) => wrapper.findAll('h2').map(h => h.find('span').exists() ? h.find('span').text() : h.text())
const names = (wrapper: Wrapper) => wrapper.findAll('article h3').map(h => h.text())
const chip = (wrapper: Wrapper, label: string) => wrapper.get('[role="group"][aria-label="Filtrar sonidos"]').findAll('button').find(b => b.text().trim() === label)!
const card = (wrapper: Wrapper, name: string) => wrapper.findAll('article').find(a => a.get('h3').text() === name)!

describe('/soundboard — estados', () => {
  it('cargando muestra el esqueleto', async () => {
    let release: () => void = () => {}
    mockApi('GET', '/api/soundboard/sonidos', () => new Promise(resolve => (release = () => resolve({ items: library() }))))
    const wrapper = await mountSuspended(SoundboardPage, { route: '/soundboard' })
    mounted = wrapper
    expect(wrapper.find('[aria-busy="true"]').exists()).toBe(true)
    release()
    await flush(10)
    expect(names(wrapper)).toHaveLength(7)
  })

  it('sin sonidos invita a subir el primero', async () => {
    mockApi('GET', '/api/soundboard/sonidos', { items: [] })
    const wrapper = await mount()
    expect(wrapper.text()).toContain('Aún no hay sonidos')
    expect(buttonsWithText(wrapper, 'Subir sonido')).toHaveLength(2)
    expect(wrapper.find('[aria-label="Filtrar sonidos"]').exists()).toBe(false)
  })

  it('un error muestra «Reintentar», que vuelve a pedir la lista', async () => {
    mockApi('GET', '/api/soundboard/sonidos', failWith(500))
    const wrapper = await mount()
    expect(wrapper.text()).toContain('No pudimos cargar los sonidos.')
    mockApi('GET', '/api/soundboard/sonidos', { items: library() })
    await buttonsWithText(wrapper, 'Reintentar')[0]!.trigger('click')
    await flush(10)
    expect(names(wrapper)).toHaveLength(7)
  })

  it('la barra global va en el encabezado y su «Subir sonido» abre el diálogo', async () => {
    const wrapper = await mount()
    const bar = wrapper.get('header section[aria-label="Reproducción global"]')
    expect(buttonsWithText(wrapper, 'Subir sonido')).toHaveLength(1)
    await buttonsWithText(bar, 'Subir sonido')[0]!.trigger('click')
    await vi.waitFor(() => expect(wrapper.find('dialog').exists()).toBe(true), { timeout: 5000 })
  })

  it('agrupa por categoría en orden alfabético y ordena cada grupo por nombre', async () => {
    const wrapper = await mount()
    expect(wrapper.get('h1').text()).toBe('Panel de sonidos')
    expect(headings(wrapper)).toEqual(expect.arrayContaining(['Celebración', 'Comedia', 'Juegos']))
    const groups = headings(wrapper).filter(text => ['Celebración', 'Comedia', 'Juegos'].includes(text))
    expect(groups).toEqual(['Celebración', 'Comedia', 'Juegos'])
    expect(names(wrapper)).toEqual(['Fanfarria', 'Redoble', 'Boing', 'León', 'Aplausos', 'Correcto', 'Incorrecto'])
  })
})

describe('/soundboard — filtros', () => {
  it('un chip de categoría muestra una rejilla plana; «Favoritos» solo los propios marcados', async () => {
    const wrapper = await mount()
    await chip(wrapper, 'Juegos').trigger('click')
    expect(names(wrapper)).toEqual(['Aplausos', 'Correcto', 'Incorrecto'])
    expect(headings(wrapper)).not.toContain('Juegos')
    await chip(wrapper, 'Favoritos').trigger('click')
    expect(names(wrapper)).toEqual(['Correcto', 'Fanfarria'])
    expect(chip(wrapper, 'Favoritos').attributes('aria-pressed')).toBe('true')
  })

  it('`?buscar=` filtra por nombre o categoría sin acentos; sin coincidencias ofrece quitar filtros', async () => {
    let wrapper = await mount('/soundboard?buscar=leon')
    expect(names(wrapper)).toEqual(['León'])
    wrapper.unmount()
    wrapper = await mount('/soundboard?buscar=celebracion')
    expect(names(wrapper)).toEqual(['Fanfarria', 'Redoble'])
    wrapper.unmount()
    wrapper = await mount('/soundboard?buscar=xyz')
    expect(wrapper.text()).toContain('Ningún sonido coincide con los filtros')
    expect(buttonsWithText(wrapper, 'Quitar filtros')).toHaveLength(1)
  })

  it('sin favoritos lo explica', async () => {
    mockApi('GET', '/api/soundboard/sonidos', { items: library().map(s => ({ ...s, isFavorite: false })) })
    const wrapper = await mount()
    await chip(wrapper, 'Favoritos').trigger('click')
    expect(wrapper.text()).toContain('Aún no tienes favoritos')
  })
})

describe('/soundboard — favoritos', () => {
  it('la estrella cambia al instante y la guarda; si falla, vuelve atrás y avisa', async () => {
    mockApi('PUT', '/api/soundboard/sonidos/s1/favorito', () => null)
    const wrapper = await mount()
    const star = () => card(wrapper, 'Aplausos').get('[aria-label="Marcar Aplausos como favorito"]')
    await star().trigger('click')
    expect(star().attributes('aria-pressed')).toBe('true')
    await flush(10)
    expect(calls.some(c => c.method === 'PUT' && c.url === '/api/soundboard/sonidos/s1/favorito')).toBe(true)

    mockApi('DELETE', '/api/soundboard/sonidos/s2/favorito', failWith(500))
    const other = () => card(wrapper, 'Correcto').get('[aria-label="Marcar Correcto como favorito"]')
    await other().trigger('click')
    await flush(10)
    expect(other().attributes('aria-pressed')).toBe('true')
    expect(toasts()).toContain('No pudimos guardar el favorito. Inténtalo de nuevo.')
  })
})

describe('/soundboard — selección y borrado', () => {
  it('la selección se poda a lo que se ve al cambiar de filtro', async () => {
    const wrapper = await mount()
    await card(wrapper, 'Aplausos').get('input[type="checkbox"]').trigger('change')
    await card(wrapper, 'Boing').get('input[type="checkbox"]').trigger('change')
    expect(wrapper.find('[role="region"][aria-label="Selección"]').text()).toContain('2 seleccionados')
    await chip(wrapper, 'Juegos').trigger('click')
    expect(wrapper.find('[role="region"][aria-label="Selección"]').text()).toContain('1 seleccionado')
  })

  it('borra los propios tras confirmar, salta el ajeno y lo dice', async () => {
    mockApi('POST', '/api/soundboard/sonidos/papelera', { trashed: 1, skipped: ['s4'] })
    const wrapper = await mount()
    await card(wrapper, 'Aplausos').get('input[type="checkbox"]').trigger('change')
    await card(wrapper, 'Fanfarria').get('input[type="checkbox"]').trigger('change')
    mockApi('GET', '/api/soundboard/sonidos', { items: library().filter(s => s.id !== 's1') })
    await buttonsWithText(wrapper, 'Eliminar')[0]!.trigger('click')
    await flush(5)
    expect(useConfirm().options.value?.title).toBe('¿Eliminar 2 sonidos?')
    expect(useConfirm().options.value?.message).toContain('papelera del drive')
    useConfirm().accept()
    await flush(15)
    expect(calls.find(c => c.url === '/api/soundboard/sonidos/papelera')?.body).toEqual({ ids: ['s1', 's4'] })
    expect(names(wrapper)).not.toContain('Aplausos')
    expect(toasts()).toEqual(expect.arrayContaining(['Se eliminó el sonido', expect.stringContaining('1 sonido no se pudo eliminar')]))
    expect(wrapper.find('[role="region"][aria-label="Selección"]').text()).toContain('1 seleccionado')
  })

  it('cancelar la confirmación no borra nada', async () => {
    const wrapper = await mount()
    await card(wrapper, 'Aplausos').get('input[type="checkbox"]').trigger('change')
    await buttonsWithText(wrapper, 'Eliminar')[0]!.trigger('click')
    await flush(5)
    useConfirm().cancel()
    await flush(5)
    expect(calls.some(c => c.url === '/api/soundboard/sonidos/papelera')).toBe(false)
    expect(names(wrapper)).toContain('Aplausos')
  })
})

describe('/soundboard — packs', () => {
  it('la fila lista los packs; abrir uno muestra solo sus sonidos y una forma de volver', async () => {
    let wrapper = await mount()
    const links = wrapper.get('[aria-label="Packs de sonidos"]').findAll('a')
    expect(links.map(a => a.attributes('aria-label'))).toEqual(['Abrir el pack Juegos de hoy, 2 sonidos', 'Abrir el pack Ajeno, 1 sonido'])
    expect(links[0]!.attributes('href')).toBe('/soundboard?pack=k1')
    wrapper.unmount()

    wrapper = await mount('/soundboard?pack=k1')
    expect(names(wrapper)).toEqual(['Fanfarria', 'Aplausos'])
    expect(wrapper.text()).toContain('Pack «Juegos de hoy»')
    expect(wrapper.findAll('a').find(a => a.text().includes('Todos los sonidos'))?.attributes('href')).toBe('/soundboard')
    expect(wrapper.get('[aria-current="true"]').text()).toContain('Juegos de hoy')
  })

  it('renombrar y eliminar solo para su autor o un admin', async () => {
    let wrapper = await mount('/soundboard?pack=k1')
    expect(wrapper.find('[aria-label="Acciones del pack Juegos de hoy"]').exists()).toBe(true)
    wrapper.unmount()
    wrapper = await mount('/soundboard?pack=k2')
    expect(wrapper.find('[aria-label="Acciones del pack Ajeno"]').exists()).toBe(false)
    wrapper.unmount()
    setMe('admin', 'u9')
    wrapper = await mount('/soundboard?pack=k2')
    expect(wrapper.find('[aria-label="Acciones del pack Ajeno"]').exists()).toBe(true)
  })

  it('un pack que ya no existe lo dice y ofrece volver', async () => {
    const wrapper = await mount('/soundboard?pack=zzz')
    expect(wrapper.text()).toContain('Ese pack ya no existe.')
  })

  it('«Agregar a pack» crea un pack nuevo con la selección', async () => {
    mockApi('POST', '/api/soundboard/packs', (): SoundPack => pack({ id: 'k3', name: 'Concurso', soundIds: ['s2', 's3'] }))
    const wrapper = await mount()
    await card(wrapper, 'Correcto').get('input[type="checkbox"]').trigger('change')
    await card(wrapper, 'Incorrecto').get('input[type="checkbox"]').trigger('change')
    await buttonsWithText(wrapper, 'Agregar a pack')[0]!.trigger('click')
    // `LazySoundPackDialog` llega en su propio chunk: cuántos ticks tarda depende de la carga de la suite, así que se
    // espera al diálogo en vez de a un número fijo de vueltas.
    await vi.waitFor(() => expect(wrapper.find('dialog').exists()).toBe(true), { timeout: 5000 })
    const dialog = wrapper.get('dialog')
    expect(dialog.get('h2').text()).toBe('Agregar 2 sonidos a un pack')
    await dialog.get('input[type="text"]').setValue('Concurso')
    await dialog.get('form').trigger('submit')
    await flush(15)
    expect(calls.find(c => c.method === 'POST' && c.url === '/api/soundboard/packs')?.body).toEqual({ name: 'Concurso', soundIds: ['s2', 's3'] })
    expect(toasts()).toContain('Se creó el pack «Concurso»')
    expect(wrapper.find('[role="region"][aria-label="Selección"]').exists()).toBe(false)
  })

  it('dentro de un pack, «Quitar del pack» quita los elegidos', async () => {
    mockApi('DELETE', '/api/soundboard/packs/k1/sonidos/s1', () => null)
    const wrapper = await mount('/soundboard?pack=k1')
    await card(wrapper, 'Aplausos').get('input[type="checkbox"]').trigger('change')
    await buttonsWithText(wrapper, 'Quitar del pack')[0]!.trigger('click')
    await flush(10)
    expect(calls.some(c => c.method === 'DELETE' && c.url === '/api/soundboard/packs/k1/sonidos/s1')).toBe(true)
    expect(toasts()).toContain('Se quitó «Aplausos» del pack')
  })

  it('un 409 del servidor al agregar se muestra con su texto', async () => {
    mockApi('POST', '/api/soundboard/packs/k1/sonidos', failFromServer(409, 'Conflict', 'Un pack puede tener como máximo 100 sonidos.', { code: 'pack_full' }))
    const wrapper = await mount()
    await card(wrapper, 'Boing').get('input[type="checkbox"]').trigger('change')
    await buttonsWithText(wrapper, 'Agregar a pack')[0]!.trigger('click')
    await flush(10)
    await wrapper.get('dialog').findAll('button').find(b => b.text().includes('Juegos de hoy'))!.trigger('click')
    await flush(10)
    expect(toasts()).toContain('Un pack puede tener como máximo 100 sonidos.')
  })
})

describe('/soundboard — reproducción', () => {
  it('tocar una tarjeta la reproduce y se anuncia; los controles globales la detienen', async () => {
    const wrapper = await mount()
    await card(wrapper, 'Aplausos').get('button[aria-label="Reproducir Aplausos"]').trigger('click')
    await flush(10)
    expect(card(wrapper, 'Aplausos').attributes('data-status')).toBe('playing')
    expect(wrapper.get('[role="status"][aria-live="polite"]').text()).toBe('Reproduciendo Aplausos')
    await wrapper.get('button[aria-label="Detener todos los sonidos"]').trigger('click')
    await flush(10)
    expect(card(wrapper, 'Aplausos').attributes('data-status')).toBe('idle')
  })
})
