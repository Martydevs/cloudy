// Sonidos del panel (`/soundboard`): la lista completa (`GET /api/soundboard/sonidos`, como mucho 300) llega con el SSR y
// se filtra en el navegador. La lista es la `data` de `useFetch` compartida por clave: los cambios optimistas (estrella,
// borrado) se escriben ahí mismo, así todas las vistas la ven igual. Cada cambio vuelve a pedir la lista al terminar.
import type { Sound, SoundList, SoundTrashResult } from '#shared/types/api'
import { categoryKey, soundMatches } from '#shared/validation/soundboard'

export const SOUNDS_KEY = 'soundboard-sounds'

/** Filtro de la fila de chips: todos, favoritos o una categoría (`cat:<escritura guardada>`). */
export type SoundChip = 'all' | 'favorites' | `cat:${string}`

export function useSounds() {
  const api = useApi()
  const toast = useToast()
  const { confirm } = useConfirm()
  const m = messages.soundboard
  const { data, pending, error, refresh } = useApiFetch<SoundList>('/api/soundboard/sonidos', { key: SOUNDS_KEY })

  const sounds = computed<Sound[]>(() => data.value?.items ?? [])

  /** Categorías existentes, en orden alfabético del español. */
  const categories = computed(() => [...new Set(sounds.value.map(sound => sound.category))].sort((a, b) => a.localeCompare(b, 'es')))

  function patch(id: string, changes: Partial<Sound>) {
    if (!data.value) return
    data.value = { items: data.value.items.map(sound => (sound.id === id ? { ...sound, ...changes } : sound)) }
  }

  /** Marca o desmarca la estrella al instante; si el servidor falla, se deshace y se avisa. */
  async function toggleFavorite(sound: Pick<Sound, 'id' | 'isFavorite'>) {
    const next = !sound.isFavorite
    patch(sound.id, { isFavorite: next })
    try {
      await api(`/api/soundboard/sonidos/${sound.id}/favorito`, { method: next ? 'PUT' : 'DELETE' })
    }
    catch (failure) {
      patch(sound.id, { isFavorite: !next })
      toast.error(serverMessage(failure, m.favoriteFailed))
      if ((failure as { statusCode?: number }).statusCode === 404) await refresh()
    }
  }

  /**
   * Pide confirmación y manda a la papelera el audio de los sonidos. Los que la persona no puede borrar se quedan y el
   * aviso dice cuántos. Devuelve los ids que sí se borraron.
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
    try {
      const result = await api<SoundTrashResult>('/api/soundboard/sonidos/papelera', { method: 'POST', body: { ids } })
      const skipped = new Set(result.skipped)
      const trashed = ids.filter(id => !skipped.has(id))
      if (data.value) data.value = { items: data.value.items.filter(sound => !trashed.includes(sound.id)) }
      if (result.trashed > 0) toast.success(m.remove.done(result.trashed))
      if (result.skipped.length > 0) toast.info(m.remove.skipped(result.skipped.length))
      await refresh()
      return trashed
    }
    catch (failure) {
      toast.error(serverMessage(failure, m.remove.failed))
      return []
    }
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
