// Datos de muestra del panel de sonidos para las pruebas de componentes y de la página.
import type { Me, Sound, SoundPack } from '#shared/types/api'

export const sound = (changes: Partial<Sound> = {}): Sound => ({
  id: 's1',
  name: 'Aplausos',
  category: 'Juegos',
  fileId: 'f1',
  extension: 'mp3',
  durationMs: 4200,
  author: { userId: 'u1', name: 'Ana', active: true },
  isFavorite: false,
  createdAt: '2026-12-01T10:00:00.000Z',
  ...changes,
})

/** Siete sonidos en tres categorías (una con acento), dos favoritos y uno de otra persona. */
export const library = (): Sound[] => [
  sound(),
  sound({ id: 's2', name: 'Correcto', fileId: 'f2', isFavorite: true, durationMs: 2000 }),
  sound({ id: 's3', name: 'Incorrecto', fileId: 'f3', durationMs: 2000 }),
  sound({ id: 's4', name: 'Fanfarria', category: 'Celebración', fileId: 'f4', isFavorite: true, author: { userId: 'u2', name: 'Luis', active: true } }),
  sound({ id: 's5', name: 'Redoble', category: 'Celebración', fileId: 'f5' }),
  sound({ id: 's6', name: 'Boing', category: 'Comedia', fileId: 'f6', extension: 'wav' }),
  sound({ id: 's7', name: 'León', category: 'Comedia', fileId: 'f7' }),
]

export const pack = (changes: Partial<SoundPack> = {}): SoundPack => ({
  id: 'k1',
  name: 'Juegos de hoy',
  author: { userId: 'u1', name: 'Ana', active: true },
  itemCount: 2,
  soundIds: ['s1', 's4'],
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...changes,
})

export function setMe(role: 'admin' | 'editor', userId = 'u1') {
  const me: Me = {
    user: { id: userId, email: 'ana@iglesia.org', name: 'Ana' },
    profile: { userId, email: 'ana@iglesia.org', name: 'Ana', role, status: 'active', createdAt: '2026-10-01T00:00:00.000Z' },
  }
  useMe().me.value = me
}

export const toasts = () => useToast().toasts.value.map(toast => toast.message)
