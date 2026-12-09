// Página /soundboard: cuatro estados (cargando, vacío, error con reintento, contenido agrupado), filtros por chip, texto
// (`?buscar=`, sin acentos) y pack (`?pack=`), estrella optimista, selección podada al filtrar, borrado con sonidos saltados,
// packs (abrir, volver, crear desde la selección, quitar del pack, acciones solo para autor o admin) y reproducción.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import type { VueWrapper } from '@vue/test-utils'
import { createError } from 'h3'
import type { SoundPack } from '#shared/types/api'
import SoundboardPage from '~/pages/soundboard/index.vue'
import { stopSoundEffects } from '~/composables/useSoundPlayer'
import { buttonsWithText, calls, failFromServer, failWith, flush, mockApi, resetCalls } from './helpers/api'
import { library, pack, setMe, sound, toasts } from './soundboard-fixtures'

// howler nunca se carga de verdad: un sonido simulado que «carga» al instante. `howls` guarda cada uno, para provocar
// sus errores de carga.
const howls = vi.hoisted(() => [] as { options: Record<string, (...args: unknown[]) => void> }[])
vi.mock('howler', () => {
  class Howl {
    options: Record<string, (...args: unknown[]) => void>
    constructor(options: Record<string, (...args: unknown[]) => void>) {
      this.options = options
      howls.push(this)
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
  howls.length = 0
  clearNuxtData()
  resetCalls()
  useToast().toasts.value = []
  stopSoundEffects()
  useState('soundboard-favorite-overrides').value = { owner: null, shown: {} }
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

describe('/soundboard — favoritos: dos toques seguidos', () => {
  it('con la primera escritura detenida, lo guardado acaba igual a lo último que se pidió (también tras recargar la lista)', async () => {
    // Un servidor mínimo: guarda el favorito cuando *termina* cada petición, y la lista lo refleja.
    let stored = false
    const first = Promise.withResolvers<void>()
    const order: string[] = []
    mockApi('PUT', '/api/soundboard/sonidos/s1/favorito', async () => {
      order.push('PUT empieza')
      await first.promise
      stored = true
      order.push('PUT termina')
      return null
    })
    mockApi('DELETE', '/api/soundboard/sonidos/s1/favorito', () => {
      stored = false
      order.push('DELETE')
      return null
    })
    mockApi('GET', '/api/soundboard/sonidos', () => ({ items: library().map(item => (item.id === 's1' ? { ...item, isFavorite: stored } : item)) }))
    const wrapper = await mount()
    const star = () => card(wrapper, 'Aplausos').get('[aria-label="Marcar Aplausos como favorito"]')

    await star().trigger('click')
    await star().trigger('click')
    await flush(10)
    // La estrella ya muestra la intención final, y la segunda escritura espera a la primera.
    expect(star().attributes('aria-pressed')).toBe('false')
    expect(order).toEqual(['PUT empieza'])

    first.resolve()
    await flush(20)
    expect(order).toEqual(['PUT empieza', 'PUT termina', 'DELETE'])
    expect(stored).toBe(false)

    await refreshNuxtData('soundboard-sounds')
    await flush(10)
    expect(star().attributes('aria-pressed')).toBe('false')
  })

  const LIST = '/api/soundboard/sonidos'
  const listRequests = () => calls.filter(c => c.method === 'GET' && c.url === LIST).length

  it('una recarga de la lista con el valor viejo, mientras la escritura sigue en curso, no cambia la estrella; al terminar, lo que se ve es lo guardado sin otra recarga', async () => {
    // El servidor guarda el favorito cuando *termina* la escritura; hasta entonces la lista responde lo de antes.
    let stored = false
    const write = Promise.withResolvers<void>()
    mockApi('PUT', '/api/soundboard/sonidos/s1/favorito', async () => {
      await write.promise
      stored = true
      return null
    })
    mockApi('DELETE', '/api/soundboard/sonidos/s2/favorito', () => null)
    mockApi('GET', LIST, () => ({ items: library().map(item => (item.id === 's1' ? { ...item, isFavorite: stored } : item)) }))
    const wrapper = await mount()
    const star = (name = 'Aplausos') => card(wrapper, name).get(`[aria-label="Marcar ${name} como favorito"]`)

    await star().trigger('click')
    await flush(10)
    expect(star().attributes('aria-pressed')).toBe('true')

    await refreshNuxtData('soundboard-sounds')
    await flush(10)
    // La lista trajo «no favorito» (la escritura no ha terminado): la estrella sigue como la dejó la persona.
    expect(stored).toBe(false)
    expect(star().attributes('aria-pressed')).toBe('true')

    // Otro sonido se escribe por su cuenta, sin esperar al primero.
    expect(star('Correcto').attributes('aria-pressed')).toBe('true')
    await star('Correcto').trigger('click')
    await flush(10)
    expect(calls.filter(c => c.method === 'DELETE').map(c => c.url)).toEqual(['/api/soundboard/sonidos/s2/favorito'])
    expect(star('Correcto').attributes('aria-pressed')).toBe('false')

    const requested = listRequests()
    write.resolve()
    await flush(20)
    expect(stored).toBe(true)
    expect(star().attributes('aria-pressed')).toBe('true')
    expect(star('Correcto').attributes('aria-pressed')).toBe('false')
    expect(listRequests()).toBe(requested)
    // Y la lista quedó con lo guardado: el toque siguiente desmarca (DELETE), no vuelve a marcar.
    mockApi('DELETE', '/api/soundboard/sonidos/s1/favorito', () => null)
    await star().trigger('click')
    await flush(10)
    expect(calls.filter(c => c.method === 'DELETE').map(c => c.url)).toContain('/api/soundboard/sonidos/s1/favorito')
    expect(star().attributes('aria-pressed')).toBe('false')
  })

  it('una lista pedida antes de la escritura que llega después de que termine no desmarca la estrella', async () => {
    let stored = false
    const stale = Promise.withResolvers<void>()
    let holdNext = false
    mockApi('GET', LIST, async () => {
      // La respuesta se arma al recibir la petición: lo guardado en ese momento.
      const favorite = stored
      if (holdNext) {
        holdNext = false
        await stale.promise
      }
      return { items: library().map(item => (item.id === 's1' ? { ...item, isFavorite: favorite } : item)) }
    })
    mockApi('PUT', '/api/soundboard/sonidos/s1/favorito', () => {
      stored = true
      return null
    })
    const wrapper = await mount()
    const star = () => card(wrapper, 'Aplausos').get('[aria-label="Marcar Aplausos como favorito"]')

    holdNext = true
    const refreshing = refreshNuxtData('soundboard-sounds')
    await flush(10)
    expect(listRequests()).toBe(2)

    await star().trigger('click')
    await flush(20)
    // La escritura ya terminó y la lista vieja sigue en camino.
    expect(stored).toBe(true)
    expect(calls.filter(c => c.method === 'PUT')).toHaveLength(1)
    expect(star().attributes('aria-pressed')).toBe('true')

    stale.resolve()
    await refreshing
    await flush(20)
    expect(star().attributes('aria-pressed')).toBe('true')
    expect(listRequests()).toBe(2)
    // Y la lista quedó con lo guardado: el toque siguiente desmarca.
    mockApi('DELETE', '/api/soundboard/sonidos/s1/favorito', () => {
      stored = false
      return null
    })
    await star().trigger('click')
    await flush(20)
    expect(calls.filter(c => c.method === 'DELETE')).toHaveLength(1)
    expect(stored).toBe(false)
    expect(star().attributes('aria-pressed')).toBe('false')
  })

  it('tres toques terminan en favorito con una sola escritura más; si la última falla, la estrella vuelve a lo guardado', async () => {
    const first = Promise.withResolvers<void>()
    let puts = 0
    mockApi('PUT', '/api/soundboard/sonidos/s1/favorito', async () => {
      puts++
      await first.promise
      return null
    })
    mockApi('DELETE', '/api/soundboard/sonidos/s1/favorito', failWith(500))
    const wrapper = await mount()
    const star = () => card(wrapper, 'Aplausos').get('[aria-label="Marcar Aplausos como favorito"]')
    await star().trigger('click')
    await star().trigger('click')
    await star().trigger('click')
    first.resolve()
    await flush(20)
    // Marcar, desmarcar, marcar: lo guardado ya coincide, no hace falta otra petición.
    expect(puts).toBe(1)
    expect(calls.filter(c => c.method === 'DELETE')).toHaveLength(0)
    expect(star().attributes('aria-pressed')).toBe('true')

    await star().trigger('click')
    await flush(20)
    expect(star().attributes('aria-pressed')).toBe('true')
    expect(toasts()).toContain('No pudimos guardar el favorito. Inténtalo de nuevo.')
  })
})

describe('/soundboard — favoritos: otra cuenta entra en la misma pestaña', () => {
  const FAVORITE = '/api/soundboard/sonidos/s1/favorito'
  /** Las escrituras de favorito que llegaron al servidor, con la cuenta de la sesión al llegar. */
  let writes: string[] = []
  /** Lo que el servidor tiene guardado de `s1` para cada cuenta. */
  let stored: Record<string, boolean> = {}
  /** La cuenta de la sesión (la cookie): el servidor atribuye cada petición a quien la tenía al llegar. */
  let session: string | null = null
  let held = Promise.withResolvers<void>()
  /** Cómo termina la primera escritura (la de A), una vez soltada. */
  let firstFails = false
  let wrapper: Wrapper

  const star = () => card(wrapper, 'Aplausos').get('[aria-label="Marcar Aplausos como favorito"]')
  const pressed = () => star().attributes('aria-pressed')

  beforeEach(() => {
    writes = []
    stored = { u1: false, u2: true }
    session = 'u1'
    held = Promise.withResolvers<void>()
    firstFails = false
    // Un servidor mínimo con favoritos por cuenta. La primera escritura (de A) queda detenida hasta `held.resolve()`.
    const write = (method: 'PUT' | 'DELETE') => async () => {
      const account = session!
      const first = writes.length === 0
      writes.push(`${method} ${account}`)
      if (first) {
        await held.promise
        if (firstFails) throw createError({ statusCode: 500 })
      }
      stored[account] = method === 'PUT'
      return null
    }
    mockApi('PUT', FAVORITE, write('PUT'))
    mockApi('DELETE', FAVORITE, write('DELETE'))
    mockApi('GET', '/api/soundboard/sonidos', () => ({ items: library().map(item => (item.id === 's1' ? { ...item, isFavorite: stored[session!]! } : item)) }))
  })

  /** A marca la estrella (su PUT queda detenido) y la desmarca (un DELETE en cola); sale, y B entra en la misma pestaña. */
  async function switchAccounts() {
    wrapper = await mount()
    await star().trigger('click')
    await star().trigger('click')
    await flush(10)
    expect(writes).toEqual(['PUT u1'])
    expect(pressed()).toBe('false')

    // Como `logout()`: se limpia el perfil y la página privada se desmonta. El estado de Nuxt y el módulo siguen ahí.
    wrapper.unmount()
    useMe().clearMe()
    session = null
    await flush()
    setMe('editor', 'u2')
    session = 'u2'
    wrapper = await mount()
    // B ve lo suyo, no la estrella que A dejó pedida.
    expect(pressed()).toBe('true')
  }

  it('al terminar el PUT de A, la estrella de B sigue igual a lo guardado de B y no sale el DELETE que A dejó en cola', async () => {
    await switchAccounts()

    held.resolve()
    await flush(20)
    expect(writes).toEqual(['PUT u1'])
    expect(stored).toEqual({ u1: true, u2: true })
    expect(pressed()).toBe('true')
    expect(toasts()).toEqual([])

    // Tampoco quedó nada de A encima de la lista: una recarga muestra lo guardado de B.
    await refreshNuxtData('soundboard-sounds')
    await flush(10)
    expect(pressed()).toBe('true')

    // Y B usa esa misma estrella con normalidad.
    await star().trigger('click')
    await flush(20)
    expect(writes).toEqual(['PUT u1', 'DELETE u2'])
    expect(stored).toEqual({ u1: true, u2: false })
    expect(pressed()).toBe('false')
  })

  it('B cambia la misma estrella con el PUT de A aún detenido: su escritura sale ya y la de A, al terminar, no la pisa', async () => {
    await switchAccounts()

    await star().trigger('click')
    await flush(20)
    // No esperó a la escritura de A ni se sumó a ella.
    expect(writes).toEqual(['PUT u1', 'DELETE u2'])
    expect(stored.u2).toBe(false)
    expect(pressed()).toBe('false')

    held.resolve()
    await flush(20)
    expect(writes).toEqual(['PUT u1', 'DELETE u2'])
    expect(stored).toEqual({ u1: true, u2: false })
    expect(pressed()).toBe('false')

    await star().trigger('click')
    await flush(20)
    expect(writes).toEqual(['PUT u1', 'DELETE u2', 'PUT u2'])
    expect(pressed()).toBe('true')
  })

  it('si el PUT de A falla cuando ya entró B, B no ve el aviso ni cambia su estrella', async () => {
    firstFails = true
    await switchAccounts()

    held.resolve()
    await flush(20)
    expect(writes).toEqual(['PUT u1'])
    expect(toasts()).toEqual([])
    expect(pressed()).toBe('true')
  })
})

describe('/soundboard — favoritos: la misma cuenta sale y vuelve a entrar', () => {
  const FAVORITE = '/api/soundboard/sonidos/s1/favorito'
  /** Las escrituras de favorito que llegaron al servidor, en orden. */
  let writes: string[] = []
  /** Lo que el servidor tiene guardado de `s1` para la cuenta. */
  let stored = false
  let held = Promise.withResolvers<void>()
  /** Cómo termina la primera escritura (la de la sesión anterior), una vez soltada. */
  let firstFails = false
  let wrapper: Wrapper

  const star = () => card(wrapper, 'Aplausos').get('[aria-label="Marcar Aplausos como favorito"]')
  const pressed = () => star().attributes('aria-pressed')
  const listRequests = () => calls.filter(c => c.method === 'GET' && c.url === '/api/soundboard/sonidos').length

  beforeEach(() => {
    writes = []
    stored = false
    held = Promise.withResolvers<void>()
    firstFails = false
    // La primera escritura queda detenida hasta `held.resolve()`; las demás responden al momento.
    const write = (method: 'PUT' | 'DELETE') => async () => {
      const first = writes.length === 0
      writes.push(method)
      if (first) {
        await held.promise
        if (firstFails) throw createError({ statusCode: 500 })
      }
      stored = method === 'PUT'
      return null
    }
    mockApi('PUT', FAVORITE, write('PUT'))
    mockApi('DELETE', FAVORITE, write('DELETE'))
    mockApi('GET', '/api/soundboard/sonidos', () => ({ items: library().map(item => (item.id === 's1' ? { ...item, isFavorite: stored } : item)) }))
  })

  /** A marca la estrella (su PUT queda detenido) y la desmarca (un DELETE en cola), y sale. */
  async function signOut() {
    wrapper = await mount()
    await star().trigger('click')
    await star().trigger('click')
    await flush(10)
    expect(writes).toEqual(['PUT'])
    expect(pressed()).toBe('false')

    // Como `logout()`: se limpia el perfil y la página privada se desmonta. El estado de Nuxt y el módulo siguen ahí.
    wrapper.unmount()
    useMe().clearMe()
    await flush()
  }

  /** La misma cuenta vuelve a entrar en la misma pestaña: mismo id de usuario, otra sesión. */
  async function signBackIn() {
    await signOut()
    setMe('editor', 'u1')
    wrapper = await mount()
    expect(pressed()).toBe('false')
  }

  it('al terminar el PUT de la sesión anterior no sale el DELETE en cola ni un aviso, y la lista se pide una vez para mostrar lo guardado', async () => {
    await signBackIn()
    const before = listRequests()

    held.resolve()
    await flush(20)
    expect(writes).toEqual(['PUT'])
    expect(stored).toBe(true)
    expect(toasts()).toEqual([])
    expect(listRequests()).toBe(before + 1)
    expect(pressed()).toBe('true')

    // La estrella sigue funcionando con normalidad en la sesión nueva.
    await star().trigger('click')
    await flush(20)
    expect(writes).toEqual(['PUT', 'DELETE'])
    expect(stored).toBe(false)
    expect(pressed()).toBe('false')
  })

  it('un toque en la sesión nueva con el PUT anterior aún detenido manda su propia escritura ya, y la anterior no la pisa', async () => {
    await signBackIn()

    await star().trigger('click')
    await flush(20)
    // No esperó a la escritura de la sesión anterior ni se sumó a ella.
    expect(writes).toEqual(['PUT', 'PUT'])
    expect(stored).toBe(true)
    expect(pressed()).toBe('true')

    held.resolve()
    await flush(20)
    expect(writes).toEqual(['PUT', 'PUT'])
    expect(toasts()).toEqual([])
    expect(pressed()).toBe(String(stored))
    expect(pressed()).toBe('true')

    await star().trigger('click')
    await flush(20)
    expect(writes).toEqual(['PUT', 'PUT', 'DELETE'])
    expect(pressed()).toBe('false')
  })

  it('si el PUT anterior falla cuando la cuenta ya volvió a entrar, no hay aviso, la estrella no cambia y la lista no se pide', async () => {
    firstFails = true
    await signBackIn()
    const before = listRequests()

    held.resolve()
    await flush(20)
    expect(writes).toEqual(['PUT'])
    expect(toasts()).toEqual([])
    expect(pressed()).toBe('false')
    expect(listRequests()).toBe(before)
  })

  it('si nadie volvió a entrar cuando termina el PUT, no se pide la lista ni sale un aviso', async () => {
    await signOut()
    const before = listRequests()

    held.resolve()
    await flush(20)
    expect(writes).toEqual(['PUT'])
    expect(listRequests()).toBe(before)
    expect(toasts()).toEqual([])
  })
})

describe('/soundboard — más de 100 seleccionados', () => {
  const many = () => Array.from({ length: 101 }, (_, i) => sound({ id: `m${String(i).padStart(3, '0')}`, name: `Efecto ${String(i).padStart(3, '0')}`, fileId: `mf${i}` }))

  async function selectAll(wrapper: Wrapper) {
    for (const box of wrapper.findAll('article input[type="checkbox"]')) await box.trigger('change')
    expect(wrapper.get('[role="region"][aria-label="Selección"]').text()).toContain('101 seleccionados')
  }

  it('borrar pide una sola confirmación, manda lotes de hasta 100, suma el resultado y conserva seleccionados los saltados', async () => {
    const all = many()
    mockApi('GET', '/api/soundboard/sonidos', { items: all })
    // El servidor rechaza más de 100 ids, como el real, y salta uno ajeno de cada lote.
    mockApi('POST', '/api/soundboard/sonidos/papelera', async (event) => {
      const { ids } = await (await import('h3')).readBody<{ ids: string[] }>(event)
      if (ids.length > 100) return failWith(422)(event)
      return { trashed: ids.length - 1, skipped: [ids[0]!] }
    })
    const wrapper = await mount()
    await selectAll(wrapper)
    mockApi('GET', '/api/soundboard/sonidos', { items: [all[0]!, all[100]!] })
    await buttonsWithText(wrapper, 'Eliminar')[0]!.trigger('click')
    await flush(5)
    expect(useConfirm().options.value?.title).toBe('¿Eliminar 101 sonidos?')
    useConfirm().accept()
    await flush(30)

    const batches = calls.filter(c => c.url === '/api/soundboard/sonidos/papelera').map(c => (c.body as { ids: string[] }).ids)
    expect(batches.map(ids => ids.length)).toEqual([100, 1])
    expect(batches.flat()).toEqual(all.map(item => item.id))
    expect(toasts()).toEqual(expect.arrayContaining(['Se eliminaron 99 sonidos', expect.stringContaining('2 sonidos no se pudieron eliminar')]))
    expect(toasts().filter(text => text.startsWith('Se eliminaron'))).toHaveLength(1)
    // Los dos saltados siguen en la rejilla y seleccionados.
    expect(names(wrapper)).toEqual(['Efecto 000', 'Efecto 100'])
    expect(wrapper.get('[role="region"][aria-label="Selección"]').text()).toContain('2 seleccionados')
  })

  it('si el segundo lote falla, lo ya borrado se conserva y el resto sigue seleccionado', async () => {
    const all = many()
    mockApi('GET', '/api/soundboard/sonidos', { items: all })
    let requests = 0
    mockApi('POST', '/api/soundboard/sonidos/papelera', async (event) => {
      if (++requests === 2) return failWith(500)(event)
      return { trashed: 100, skipped: [] }
    })
    const wrapper = await mount()
    await selectAll(wrapper)
    mockApi('GET', '/api/soundboard/sonidos', { items: [all[100]!] })
    await buttonsWithText(wrapper, 'Eliminar')[0]!.trigger('click')
    await flush(5)
    useConfirm().accept()
    await flush(30)
    expect(toasts()).toEqual(expect.arrayContaining(['Se eliminaron 100 sonidos', 'No pudimos eliminar el resto de los sonidos: siguen seleccionados. Inténtalo de nuevo.']))
    expect(names(wrapper)).toEqual(['Efecto 100'])
    expect(wrapper.get('[role="region"][aria-label="Selección"]').text()).toContain('1 seleccionado')
  })

  it('«Agregar a pack» explica el tope y no manda la selección entera', async () => {
    mockApi('GET', '/api/soundboard/sonidos', { items: many() })
    const wrapper = await mount()
    await selectAll(wrapper)
    await buttonsWithText(wrapper, 'Agregar a pack')[0]!.trigger('click')
    await vi.waitFor(() => expect(wrapper.find('dialog').exists()).toBe(true), { timeout: 5000 })
    const dialog = wrapper.get('dialog')
    expect(dialog.get('[role="alert"]').text()).toContain('Elegiste 101 sonidos')
    await dialog.get('input[type="text"]').setValue('Todo')
    await dialog.get('form').trigger('submit')
    await flush(10)
    expect(calls.filter(c => c.method === 'POST')).toEqual([])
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

  it('al salir del panel lo que suena sigue (la bandeja lo muestra) y al volver la tarjeta lo refleja', async () => {
    let wrapper = await mount()
    expect(useSoundPlayer().boardShown.value).toBe(true)
    await card(wrapper, 'Aplausos').get('button[aria-label="Reproducir Aplausos"]').trigger('click')
    await flush(10)
    wrapper.unmount()
    mounted = null
    expect(useSoundPlayer().boardShown.value).toBe(false)
    const playing = Object.entries(useSoundPlayer().state.value.status).filter(([, status]) => status === 'playing')
    expect(playing).toHaveLength(1)
    expect(useSoundPlayer().state.value.sounds[playing[0]![0]]?.name).toBe('Aplausos')

    wrapper = await mount()
    expect(card(wrapper, 'Aplausos').attributes('data-status')).toBe('playing')
  })
})

describe('/soundboard — audio que no carga', () => {
  const lists = () => calls.filter(call => call.method === 'GET' && call.url === '/api/soundboard/sonidos').length

  /** Monta, espera a que se precarguen los sonidos y pasa a relojes simulados para la ventana de 5 s. */
  async function mountWithHowls() {
    const wrapper = await mount()
    await vi.waitFor(() => expect(howls.length).toBeGreaterThanOrEqual(2))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    return wrapper
  }

  afterEach(() => {
    vi.useRealTimers()
  })

  it('una ráfaga de errores pide la lista al empezar y una vez más al cerrar la ventana', async () => {
    await mountWithHowls()
    const before = lists()
    howls[0]!.options.onloaderror?.(0, 'x')
    howls[1]!.options.onloaderror?.(0, 'x')
    await vi.advanceTimersByTimeAsync(0)
    expect(lists()).toBe(before + 1)
    await vi.advanceTimersByTimeAsync(5000)
    expect(lists()).toBe(before + 2)
  })

  // Regresión: la llamada final de la ráfaga salía después de dejar la página (p. ej. al cerrar sesión, ya sin sesión).
  it('si la persona deja la página dentro de la ventana, la lista no se vuelve a pedir', async () => {
    const wrapper = await mountWithHowls()
    const before = lists()
    howls[0]!.options.onloaderror?.(0, 'x')
    howls[1]!.options.onloaderror?.(0, 'x')
    await vi.advanceTimersByTimeAsync(0)
    expect(lists()).toBe(before + 1)
    wrapper.unmount()
    mounted = null
    await vi.advanceTimersByTimeAsync(5000)
    expect(lists()).toBe(before + 1)
  })
})
