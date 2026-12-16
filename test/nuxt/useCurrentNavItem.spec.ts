import { mountSuspended } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h } from 'vue'

// Monta un componente mínimo en la ruta dada y devuelve la sección que resuelve el composable.
async function currentAt(route: string) {
  let label: string | undefined
  const Probe = defineComponent({
    setup() {
      const item = useCurrentNavItem()
      return () => {
        label = item.value?.label
        return h('span')
      }
    },
  })
  const wrapper = await mountSuspended(Probe, { route })
  wrapper.unmount()
  return label
}

describe('useCurrentNavItem', () => {
  // Sesión de administrador: sin ella el middleware global manda las rutas privadas al login.
  beforeEach(() => {
    useMe().me.value = {
      user: { id: 'u1', email: 'ana@iglesia.org', name: 'Ana Pérez' },
      profile: { userId: 'u1', email: 'ana@iglesia.org', name: 'Ana Pérez', role: 'admin', status: 'active', createdAt: '' },
    }
    useMe().loaded.value = true
  })

  it('resuelve la sección de una subruta', async () => {
    expect(await currentAt('/peticiones/generaciones/abc')).toBe('Peticiones')
    expect(await currentAt('/archivos/ver/0b6f3c1e-8a2d-4c4e-9f1a-2d3c4b5a6e7f')).toBe('Archivos')
  })

  it('el inicio solo coincide en `/`', async () => {
    expect(await currentAt('/')).toBe('Inicio')
    expect(await currentAt('/canciones')).toBe('Canciones')
  })

  it('una ruta sin sección no resuelve ninguna', async () => {
    expect(await currentAt('/perfil')).toBeUndefined()
  })
})
