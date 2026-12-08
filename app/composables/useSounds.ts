// Sonidos del panel (`/soundboard`): la lista completa (`GET /api/soundboard/sonidos`, como mucho 300) llega con el SSR y
// se filtra en el navegador. La lista es la `data` de `useFetch` compartida por clave: los cambios optimistas (estrella,
// borrado) se escriben ahí mismo, así todas las vistas la ven igual. Cada cambio vuelve a pedir la lista al terminar.
// La estrella es la excepción: mientras su escritura está en curso lo que se ve es lo que pidió la persona, guardado
// aparte (`FAVORITE_OVERRIDES_KEY`) y puesto encima de la lista, porque una recarga de la lista (otra acción, un error de
// carga, una subida) puede traer el valor de antes de la escritura y reemplazar la `data` entera.
import { SOUND_TRASH_MAX } from '#shared/constants/soundboard'
import type { Sound, SoundList, SoundTrashResult } from '#shared/types/api'
import { categoryKey, soundMatches } from '#shared/validation/soundboard'

export const SOUNDS_KEY = 'soundboard-sounds'

/** Filtro de la fila de chips: todos, favoritos o una categoría (`cat:<escritura guardada>`). */
export type SoundChip = 'all' | 'favorites' | `cat:${string}`

/**
 * Estrellas con una escritura en curso: lo último que pidió la persona para cada sonido. Las escrituras de un mismo
 * sonido van de una en una (dos a la vez pueden llegar al servidor en otro orden y dejar guardado lo contrario de lo que
 * se ve); la que está en curso, al terminar, manda otra si lo pedido cambió mientras tanto.
 *
 * Cada escritura es de la sesión que la pidió (la clave es `favoriteWriteKey(sesión, sonido)`, con el contador de
 * sesiones de `useMe()`): el mapa vive en el módulo y sobrevive a un cambio de sesión en la misma pestaña, así que la
 * sesión siguiente (otra persona, o la misma que salió y volvió a entrar) nunca se cuelga de la escritura de la anterior
 * ni hereda lo que esa tenía pedido.
 */
const favoriteWrites = new Map<string, { desired: boolean }>()

const favoriteWriteKey = (owner: number, soundId: string) => `${owner}\n${soundId}`

/**
 * La estrella que se muestra de cada sonido mientras la lista aún puede traer un valor viejo (id → favorito), junto con
 * la sesión que la pidió (`owner`, el contador de sesiones de `useMe()` al tocar): solo se aplica mientras esa sesión
 * sigue abierta. Vive en `useState`, no en la `data` de la lista, para que una recarga no la borre.
 */
export const FAVORITE_OVERRIDES_KEY = 'soundboard-favorite-overrides'

interface FavoriteOverrides { owner: number | null, shown: Record<string, boolean> }

export function useSounds() {
  const api = useApi()
  const toast = useToast()
  const { confirm } = useConfirm()
  const m = messages.soundboard
  const { data, pending, error, refresh } = useApiFetch<SoundList>('/api/soundboard/sonidos', { key: SOUNDS_KEY })

  const nuxtApp = useNuxtApp()
  const { me, sessionEpoch } = useMe()
  /**
   * La sesión de ahora mismo (se lee en cada uso). Es el contador de sesiones y no el id de usuario: la misma persona
   * que sale y vuelve a entrar en la pestaña tiene otra sesión, con su propia lista recién cargada.
   */
  const sessionOwner = () => sessionEpoch.value

  const favoriteOverrides = useState<FavoriteOverrides>(FAVORITE_OVERRIDES_KEY, () => ({ owner: null, shown: {} }))

  /** Las estrellas pendientes de una sesión; las de otra sesión no cuentan. */
  const overridesOf = (owner: number): Record<string, boolean> =>
    favoriteOverrides.value.owner === owner ? favoriteOverrides.value.shown : {}

  /** La lista con las estrellas pendientes (de la sesión abierta) encima: lo que se ve. */
  const sounds = computed<Sound[]>(() => {
    const items = data.value?.items ?? []
    const shown = overridesOf(sessionOwner())
    if (Object.keys(shown).length === 0) return items
    return items.map((sound) => {
      const favorite = shown[sound.id]
      return favorite === undefined || favorite === sound.isFavorite ? sound : { ...sound, isFavorite: favorite }
    })
  })

  /** Categorías existentes, en orden alfabético del español. */
  const categories = computed(() => [...new Set(sounds.value.map(sound => sound.category))].sort((a, b) => a.localeCompare(b, 'es')))

  function patch(id: string, changes: Partial<Sound>) {
    if (!data.value) return
    data.value = { items: data.value.items.map(sound => (sound.id === id ? { ...sound, ...changes } : sound)) }
  }

  /** Pone la estrella pendiente de una sesión; lo que hubiera de otra sesión se descarta. */
  function showFavorite(owner: number, id: string, favorite: boolean) {
    favoriteOverrides.value = { owner, shown: { ...overridesOf(owner), [id]: favorite } }
  }

  /** Quita la estrella pendiente de una sesión. Si lo guardado ya es de otra sesión, no se toca. */
  function settleFavorite(owner: number, id: string) {
    if (favoriteOverrides.value.owner !== owner || !(id in favoriteOverrides.value.shown)) return
    const { [id]: _settled, ...rest } = favoriteOverrides.value.shown
    favoriteOverrides.value = { owner, shown: rest }
  }

  /**
   * Marca o desmarca la estrella al instante; si el servidor falla, vuelve a lo último que sí quedó guardado y se avisa.
   * Varios toques seguidos nunca mandan dos escrituras del mismo sonido a la vez: lo guardado termina igual a lo último
   * que se pidió.
   *
   * Lo que se ve y lo guardado coinciden también si la lista se recarga a medias: la estrella pedida va encima de la lista
   * mientras dura la escritura, y al terminar se escribe en la lista lo que quedó guardado. Si en ese momento hay una
   * petición de la lista en vuelo, salió antes de que la escritura terminara y puede traer el valor viejo: se espera a
   * que llegue y lo guardado se escribe encima (sin pedir la lista otra vez).
   *
   * La escritura es de la sesión que tocó la estrella. Si al volver de una espera esa sesión ya terminó (salió, entró
   * otra cuenta o la misma cuenta volvió a entrar), se abandona ahí: no manda otra petición, no avisa, no escribe en la
   * lista (que ya es la de la sesión nueva) y no toca las estrellas pendientes de esa sesión. Solo queda un caso: la
   * petición que ya iba en camino pudo guardarse después de que la sesión nueva cargara su lista (si es la misma
   * persona, su lista quedó vieja), así que, si se guardó y hay sesión, la lista se pide una vez más, sin aviso.
   */
  async function toggleFavorite(sound: Pick<Sound, 'id' | 'isFavorite'>) {
    const owner = sessionOwner()
    const key = favoriteWriteKey(owner, sound.id)
    const current = () => sessionOwner() === owner
    const writing = favoriteWrites.get(key)
    const shown = overridesOf(owner)[sound.id]
      ?? data.value?.items.find(item => item.id === sound.id)?.isFavorite
      ?? sound.isFavorite
    const next = !shown
    showFavorite(owner, sound.id, next)
    if (writing) {
      // La escritura en curso mandará la siguiente cuando termine.
      writing.desired = next
      return
    }
    const write = { desired: next }
    favoriteWrites.set(key, write)
    /** Lo que el servidor tiene guardado. */
    let stored = !next
    let gone = false
    /** ¿El servidor aceptó alguna petición de esta escritura? */
    let saved = false
    /** La sesión terminó durante la escritura: lo pendiente se suelta y la sesión nueva ve lo que quedó guardado. */
    const abandon = async () => {
      settleFavorite(owner, sound.id)
      if (saved && me.value) await nuxtApp.runWithContext(() => refreshNuxtData(SOUNDS_KEY))
    }
    try {
      while (current() && stored !== write.desired) {
        const target = write.desired
        await api(`/api/soundboard/sonidos/${sound.id}/favorito`, { method: target ? 'PUT' : 'DELETE' })
        stored = target
        saved = true
      }
    }
    catch (failure) {
      if (current()) {
        showFavorite(owner, sound.id, stored)
        toast.error(serverMessage(failure, m.favoriteFailed))
        gone = (failure as { statusCode?: number }).statusCode === 404
      }
    }
    finally {
      favoriteWrites.delete(key)
    }
    // La sesión terminó durante la escritura.
    if (!current()) return abandon()
    // El sonido ya no está: la lista nueva lo dirá. Si no, una lista en vuelo es anterior a esta escritura.
    if (gone) await refresh()
    else if (pending.value) await until(pending).toBe(false)
    // Mientras tanto la persona volvió a tocar la estrella: esa escritura es ahora la dueña de lo que se ve.
    if (favoriteWrites.has(key)) return
    // La espera de la lista también pudo cruzar un cambio de sesión.
    if (!current()) return abandon()
    patch(sound.id, { isFavorite: stored })
    settleFavorite(owner, sound.id)
  }

  /**
   * Pide confirmación (una sola) y manda a la papelera el audio de los sonidos. El panel admite 300 y la API recibe hasta
   * `SOUND_TRASH_MAX` ids por petición, así que una selección grande va en varias peticiones seguidas y el resultado se
   * suma. Los que la persona no puede borrar se quedan y el aviso dice cuántos; si una petición falla, lo ya borrado se
   * conserva y el resto sigue seleccionado para reintentar. Devuelve los ids que sí se borraron.
   */
  async function trash(selection: readonly Pick<Sound, 'id'>[]): Promise<string[]> {
    if (selection.length === 0) return []
    const ok = await confirm({
      title: m.remove.confirmTitle(selection.length),
      message: m.remove.confirmBody,
      confirmLabel: m.remove.action,
      danger: true,
    })
    if (!ok) return []
    const ids = selection.map(sound => sound.id)
    const trashed: string[] = []
    let skippedCount = 0
    let failure: unknown = null
    for (let start = 0; start < ids.length; start += SOUND_TRASH_MAX) {
      const batch = ids.slice(start, start + SOUND_TRASH_MAX)
      try {
        const result = await api<SoundTrashResult>('/api/soundboard/sonidos/papelera', { method: 'POST', body: { ids: batch } })
        const skipped = new Set(result.skipped)
        trashed.push(...batch.filter(id => !skipped.has(id)))
        skippedCount += result.skipped.length
      }
      catch (error) {
        failure = error
        break
      }
    }
    if (trashed.length > 0) {
      const gone = new Set(trashed)
      if (data.value) data.value = { items: data.value.items.filter(sound => !gone.has(sound.id)) }
      toast.success(m.remove.done(trashed.length))
    }
    if (skippedCount > 0) toast.info(m.remove.skipped(skippedCount))
    if (failure) toast.error(serverMessage(failure, trashed.length > 0 ? m.remove.failedSome : m.remove.failed))
    if (trashed.length > 0 || !failure) await refresh()
    return trashed
  }

  /** Los sonidos recién subidos (un envío del diálogo) entran juntos en la lista, y la lista se recarga una sola vez. */
  async function added(sounds: readonly Sound[]) {
    if (!sounds.length) return
    const ids = new Set(sounds.map(sound => sound.id))
    if (data.value) data.value = { items: [...data.value.items.filter(item => !ids.has(item.id)), ...sounds] }
    await refresh()
  }

  return { data, sounds, categories, pending, error, refresh, toggleFavorite, trash, added }
}

/** ¿El sonido pasa el chip elegido? */
export function chipMatches(chip: SoundChip, sound: Pick<Sound, 'category' | 'isFavorite'>): boolean {
  if (chip === 'all') return true
  if (chip === 'favorites') return sound.isFavorite
  return categoryKey(sound.category) === categoryKey(chip.slice(4))
}

/** Los sonidos que se ven con los filtros de la página: chip, texto (`?buscar=`) y pack abierto (`?pack=`). */
export function filterSounds(list: readonly Sound[], filters: { chip: SoundChip, text: string, packSoundIds: readonly string[] | null }): Sound[] {
  const inPack = filters.packSoundIds ? new Set(filters.packSoundIds) : null
  return list.filter(sound => chipMatches(filters.chip, sound)
    && soundMatches(filters.text, sound.name, sound.category)
    && (!inPack || inPack.has(sound.id)))
}

/** Agrupa por categoría (orden alfabético del español), cada grupo ordenado por nombre. */
export function groupSounds(list: readonly Sound[]): { category: string, sounds: Sound[] }[] {
  const groups = new Map<string, Sound[]>()
  for (const sound of list) groups.set(sound.category, [...groups.get(sound.category) ?? [], sound])
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'es'))
    .map(([category, items]) => ({ category, sounds: [...items].sort((a, b) => a.name.localeCompare(b.name, 'es') || a.id.localeCompare(b.id)) }))
}
