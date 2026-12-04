// Páginas que siguen al panel de búsqueda (change `search-redesign`, design D5): cada lista se filtra con `?buscar=`, marca
// sus registros con `data-search-hit`, dice cuándo nada coincide y publica los filtros que el panel respeta.
import { beforeEach, describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { getQuery } from 'h3'
import type { Me, Submission, TrashItem } from '#shared/types/api'
import FileExplorer from '~/components/files/FileExplorer.vue'
import PageSearchNotice from '~/components/search/PageSearchNotice.vue'
import ActividadPage from '~/pages/actividad.vue'
import PapeleraPage from '~/pages/papelera.vue'
import SolicitudesPage from '~/pages/solicitudes.vue'
import UsuariosPage from '~/pages/usuarios.vue'
import { readPageSearchContext } from '~/composables/usePageSearch'
import { usePrayerFilters } from '~/composables/usePrayerFilters'
import { buttonsWithText, flush, mockApi, resetCalls } from './helpers/api'

function setMe(role: 'admin' | 'editor') {
  const me: Me = {
    user: { id: 'u1', email: 'ana@iglesia.org', name: 'Ana' },
    profile: { userId: 'u1', email: 'ana@iglesia.org', name: 'Ana', role, status: 'active', createdAt: '2026-10-01T00:00:00.000Z' },
  }
  useMe().me.value = me
}

const trash = (id: string, kind: TrashItem['kind'], name: string): TrashItem => ({
  id, kind, name, originalPath: [], deletedBy: null, deletedAt: new Date().toISOString(), daysLeft: 9, itemCount: 0, bytes: 10,
})
const submission = (id: string, senderName: string, note: string | null): Submission => ({
  id, senderName, note, status: 'pending', createdAt: new Date().toISOString(), expiresAt: new Date().toISOString(), files: [],
})

beforeEach(() => {
  clearNuxtData()
  resetCalls()
  useToast().toasts.value = []
  setMe('admin')
  mockApi('GET', '/api/me', () => useMe().me.value)
  mockApi('GET', '/api/realtime/pulse', { cursor: '2026-10-14T10:00:00.000Z', pendingCount: 0, pendingUsers: 0, newSubmissions: [], activeWorkDays: [] })
})

describe('listas completas: se filtran en la página', () => {
  it('Papelera: solo lo que coincide, cada fila con su `data-search-hit`; sin coincidencias, «Quitar filtro»', async () => {
    mockApi('GET', '/api/trash', [trash('t1', 'file', 'acta.pdf'), trash('t2', 'folder', 'Fotos'), trash('t3', 'file', 'ACTA vieja.docx')])
    const wrapper = await mountSuspended(PapeleraPage, { route: '/papelera?buscar=acta' })
    await flush()
    expect(wrapper.findAll('[data-search-hit]').map(row => row.attributes('data-search-hit'))).toEqual(['file:t1', 'file:t3'])

    await useRouter().replace('/papelera?buscar=zzz')
    await flush()
    expect(wrapper.text()).toContain('Nada coincide con «zzz»')
    await buttonsWithText(wrapper, 'Quitar filtro')[0]!.trigger('click')
    await flush()
    expect(useRoute().query.buscar).toBeUndefined()
    expect(wrapper.findAll('[data-search-hit]')).toHaveLength(3)
    wrapper.unmount()
  })

  it('Solicitudes: por nombre o nota, y publica la pestaña para el panel', async () => {
    mockApi('GET', '/api/submissions', [submission('s1', 'Ana', null), submission('s2', 'Luis', 'Fotos de Ana'), submission('s3', 'Rosa', null)])
    const wrapper = await mountSuspended(SolicitudesPage, { route: '/solicitudes?buscar=ana' })
    await flush()
    expect(wrapper.findAll('[data-search-hit]').map(row => row.attributes('data-search-hit'))).toEqual(['submission:s1', 'submission:s2'])
    expect(readPageSearchContext('solicitudes')).toEqual({ status: 'pending' })
    expect(readPageSearchContext('papelera')).toEqual({})
    wrapper.unmount()
    expect(readPageSearchContext('solicitudes')).toEqual({})
  })
})

describe('listas paginadas: el servidor filtra', () => {
  it('Usuarios: `q` en la petición, vuelve a la primera página y avisa si nada coincide', async () => {
    const queries: Record<string, unknown>[] = []
    mockApi('GET', '/api/users', (event) => {
      queries.push(getQuery(event))
      return getQuery(event).q === 'nadie'
        ? { items: [], total: 0 }
        : { items: [{ userId: 'u2', email: 'luis@iglesia.org', name: 'Luis', role: 'editor', status: 'active', createdAt: '2026-10-01T00:00:00.000Z' }], total: 1 }
    })
    const wrapper = await mountSuspended(UsuariosPage, { route: '/usuarios?buscar=luis' })
    await flush()
    expect(queries.at(-1)).toMatchObject({ q: 'luis', page: '1' })
    // La misma persona como tarjeta (teléfono) y como fila (escritorio).
    expect(wrapper.findAll('[data-search-hit="person:u2"]')).toHaveLength(2)
    await useRouter().replace('/usuarios?buscar=nadie')
    await flush()
    expect(wrapper.text()).toContain('Nada coincide con «nadie»')
    wrapper.unmount()
  })

  it('Actividad: `q` junto con la acción y la persona, que también recibe el panel', async () => {
    const queries: Record<string, unknown>[] = []
    mockApi('GET', '/api/users', { items: [], total: 0 })
    mockApi('GET', '/api/activity', (event) => {
      queries.push(getQuery(event))
      return getQuery(event).q === 'nada'
        ? { items: [], nextCursor: null }
        : { items: [{ id: 7, actorId: 'u1', actorLabel: 'Ana', action: 'file.upload', targetType: 'file', targetId: 'f1', targetLabel: 'foto.jpg', meta: null, createdAt: '2026-10-14T10:00:00.000Z' }], nextCursor: null }
    })
    const wrapper = await mountSuspended(ActividadPage, { route: '/actividad?buscar=foto' })
    await flush()
    expect(queries.at(-1)).toMatchObject({ q: 'foto' })
    expect(wrapper.find('[data-search-hit="activity:7"]').exists()).toBe(true)
    await wrapper.get('select').setValue('file.upload')
    await flush()
    expect(readPageSearchContext('actividad')).toEqual({ action: 'file.upload', actor: undefined })
    await useRouter().replace('/actividad?buscar=nada')
    await wrapper.get('select').setValue('')
    await flush()
    expect(wrapper.text()).toContain('Nada coincide con «nada»')
    wrapper.unmount()
  })
})

describe('Archivos', () => {
  it('`buscar` filtra los hijos directos de la carpeta; `type` acepta varios tipos y los botones los muestran', async () => {
    const queries: Record<string, unknown>[] = []
    mockApi('GET', '/api/folders/root/children', (event) => {
      queries.push(getQuery(event))
      return { folder: null, breadcrumbs: [{ id: null, name: 'Archivos' }], folders: [], files: [], nextCursor: null }
    })
    const wrapper = await mountSuspended(FileExplorer, { props: { folderId: null }, route: '/archivos?buscar=acta&type=folder,image' })
    await flush()
    expect(queries.at(-1)).toMatchObject({ q: 'acta', type: 'folder,image' })
    const pressed = wrapper.findAll('[aria-label="Filtrar por tipo"] button').filter(b => b.attributes('aria-pressed') === 'true').map(b => b.text())
    expect(pressed).toEqual(['Carpetas', 'Imágenes'])
    expect(wrapper.text()).toContain('Nada coincide con «acta»')

    // Un botón elige solo su tipo, como siempre.
    await wrapper.findAll('[aria-label="Filtrar por tipo"] button').find(b => b.text() === 'Carpetas')!.trigger('click')
    await flush()
    expect(useRoute().query.type).toBe('folder')
    wrapper.unmount()
  })

  it('con `q` (resultados de todo el drive) manda la búsqueda global sobre `buscar`', async () => {
    const queries: Record<string, unknown>[] = []
    mockApi('GET', '/api/files/search', (event) => {
      queries.push(getQuery(event))
      return { folders: [], files: [], nextCursor: null }
    })
    const wrapper = await mountSuspended(FileExplorer, { props: { folderId: null }, route: '/archivos?q=coro&buscar=acta' })
    await flush()
    expect(queries.at(-1)).toMatchObject({ q: 'coro' })
    wrapper.unmount()
  })
})

describe('Peticiones y el aviso del marco', () => {
  it('el buscador de Peticiones y `?buscar=` son el mismo filtro, en los dos sentidos', async () => {
    await useRouter().replace('/peticiones?buscar=salud')
    const filters = usePrayerFilters()
    expect(filters.q.value).toBe('salud')
    expect(filters.query.value.q).toBe('salud')

    await useRouter().replace('/peticiones?buscar=familia')
    await flush()
    expect(filters.q.value).toBe('familia')
    expect(filters.query.value.q).toBe('familia')

    filters.q.value = ''
    await flush()
    expect(useRoute().query.buscar).toBeUndefined()
    expect(filters.query.value.q).toBeUndefined()
  })

  it('limpiar mientras la escritura anterior va en camino también escribe (regresión)', async () => {
    await useRouter().replace('/papelera')
    const pageSearch = usePageSearch()
    // Sin esperar: la primera navegación todavía no terminó cuando se limpia.
    void pageSearch.set('acta')
    void pageSearch.clear()
    await flush()
    expect(useRoute().query.buscar).toBeUndefined()
    expect(pageSearch.text.value).toBe('')
  })

  it('PageSearchNotice: «Filtrando por…» con «Quitar filtro», salvo donde la página muestra su propio buscador', async () => {
    const wrapper = await mountSuspended(PageSearchNotice, { route: '/papelera?buscar=acta' })
    expect(wrapper.get('[data-page-search-notice]').text()).toContain('Filtrando por «acta»')
    await buttonsWithText(wrapper, 'Quitar filtro')[0]!.trigger('click')
    await flush()
    expect(wrapper.find('[data-page-search-notice]').exists()).toBe(false)

    await useRouter().replace('/peticiones?buscar=salud')
    await flush()
    expect(wrapper.find('[data-page-search-notice]').exists()).toBe(false)
    await useRouter().replace('/archivos?q=coro&buscar=acta')
    await flush()
    expect(wrapper.find('[data-page-search-notice]').exists()).toBe(false)
    await useRouter().replace('/perfil?buscar=acta')
    await flush()
    expect(wrapper.find('[data-page-search-notice]').exists()).toBe(false)
    wrapper.unmount()
  })
})
