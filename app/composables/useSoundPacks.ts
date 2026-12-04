// Packs de sonidos del equipo (`/soundboard`): la fila de packs y sus acciones con avisos. La lista
// (`GET /api/soundboard/packs`) trae los ids de los sonidos de cada pack, así `?pack=<id>` filtra sin otra petición. Tras
// cada cambio se vuelve a pedir la lista para que todas las vistas la muestren igual. Renombrar o eliminar: su autor o un
// administrador (la regla vive en `shared/permissions`); agregar o quitar sonidos, cualquier persona del equipo.
import { can } from '#shared/permissions'
import type { SoundPack, SoundPackList } from '#shared/types/api'

export const SOUND_PACKS_KEY = 'soundboard-packs'

export function useSoundPacks() {
  const api = useApi()
  const toast = useToast()
  const { confirm } = useConfirm()
  const { profile } = useMe()
  const m = messages.soundboard.packs
  const { data, pending, error, refresh } = useApiFetch<SoundPackList>('/api/soundboard/packs', { key: SOUND_PACKS_KEY, lazy: true })

  const packs = computed<SoundPack[]>(() => data.value?.items ?? [])

  function canManage(pack: Pick<SoundPack, 'author'>): boolean {
    const me = profile.value
    return !!me && (pack.author.userId === me.userId || can(me.role, 'sounds.moderate'))
  }

  /** Crea un pack con los sonidos elegidos. */
  async function create(name: string, soundIds: readonly string[]): Promise<SoundPack | null> {
    try {
      const pack = await api<SoundPack>('/api/soundboard/packs', { method: 'POST', body: { name, soundIds } })
      toast.success(m.created(pack.name))
      await refresh()
      return pack
    }
    catch (failure) {
      toast.error(serverMessage(failure, m.addFailed))
      return null
    }
  }

  async function addSounds(pack: Pick<SoundPack, 'id' | 'name'>, soundIds: readonly string[]): Promise<SoundPack | null> {
    try {
      const updated = await api<SoundPack>(`/api/soundboard/packs/${pack.id}/sonidos`, { method: 'POST', body: { soundIds } })
      toast.success(m.added(updated.name))
      await refresh()
      return updated
    }
    catch (failure) {
      toast.error(serverMessage(failure, m.addFailed))
      return null
    }
  }

  async function rename(pack: Pick<SoundPack, 'id'>, name: string): Promise<SoundPack | null> {
    try {
      const updated = await api<SoundPack>(`/api/soundboard/packs/${pack.id}`, { method: 'PATCH', body: { name } })
      toast.success(m.renamed(updated.name))
      await refresh()
      return updated
    }
    catch (failure) {
      toast.error(serverMessage(failure, m.renameFailed))
      return null
    }
  }

  /** Pide confirmación; los sonidos se quedan en el panel. */
  async function remove(pack: Pick<SoundPack, 'id' | 'name'>): Promise<boolean> {
    const ok = await confirm({ title: m.removeConfirm(pack.name), message: m.removeBody, confirmLabel: m.remove, danger: true })
    if (!ok) return false
    try {
      await api(`/api/soundboard/packs/${pack.id}`, { method: 'DELETE' })
      toast.success(m.removed(pack.name))
      await refresh()
      return true
    }
    catch (failure) {
      toast.error(serverMessage(failure, m.removeFailed))
      return false
    }
  }

  /** Quita sonidos de un pack (uno por petición, como mucho la selección). */
  async function removeSounds(pack: Pick<SoundPack, 'id'>, sounds: readonly { id: string, name: string }[]): Promise<boolean> {
    try {
      for (const sound of sounds) await api(`/api/soundboard/packs/${pack.id}/sonidos/${sound.id}`, { method: 'DELETE' })
      toast.success(sounds.length === 1 ? m.soundRemoved(sounds[0]!.name) : m.soundsRemoved(sounds.length))
      return true
    }
    catch (failure) {
      toast.error(serverMessage(failure, m.soundRemoveFailed))
      return false
    }
    finally {
      await refresh()
    }
  }

  return { data, packs, pending, error, refresh, canManage, create, addSounds, rename, remove, removeSounds }
}
