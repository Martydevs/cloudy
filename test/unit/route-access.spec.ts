import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { resolveAccess } from '../../app/utils/route-access'

const none = null
const pending = { profile: { status: 'pending' as const, role: null } }
const disabled = { profile: { status: 'disabled' as const, role: 'editor' as const } }
const removed = { profile: { status: 'removed' as const, role: null } }
const editor = { profile: { status: 'active' as const, role: 'editor' as const } }
const admin = { profile: { status: 'active' as const, role: 'admin' as const } }
const allow = { allow: true }

describe('resolveAccess', () => {
  it('public deja pasar a todos', () => {
    for (const me of [none, pending, disabled, editor, admin]) {
      expect(resolveAccess({ access: 'public' }, me, '/x')).toEqual(allow)
    }
  })

  it('guest-only', () => {
    expect(resolveAccess({ access: 'guest-only' }, none, '/login')).toEqual(allow)
    expect(resolveAccess({ access: 'guest-only' }, pending, '/login')).toEqual({ redirect: '/pendiente' })
    expect(resolveAccess({ access: 'guest-only' }, disabled, '/login')).toEqual({ redirect: '/pendiente' })
    expect(resolveAccess({ access: 'guest-only' }, editor, '/login')).toEqual({ redirect: '/' })
    expect(resolveAccess({ access: 'guest-only' }, admin, '/registro')).toEqual({ redirect: '/' })
  })

  it('pending', () => {
    expect(resolveAccess({ access: 'pending' }, none, '/pendiente')).toEqual({ redirect: '/login' })
    expect(resolveAccess({ access: 'pending' }, pending, '/pendiente')).toEqual(allow)
    expect(resolveAccess({ access: 'pending' }, disabled, '/pendiente')).toEqual(allow)
    expect(resolveAccess({ access: 'pending' }, removed, '/pendiente')).toEqual(allow)
    expect(resolveAccess({ access: 'pending' }, editor, '/pendiente')).toEqual({ redirect: '/' })
  })

  it('private sin sesión redirige a login con la ruta codificada', () => {
    expect(resolveAccess({ access: 'private' }, none, '/archivos/abc?q=a b'))
      .toEqual({ redirect: '/login?redirect=%2Farchivos%2Fabc%3Fq%3Da%20b' })
  })

  it('private con cuenta no activa va a /pendiente', () => {
    expect(resolveAccess({ access: 'private' }, pending, '/')).toEqual({ redirect: '/pendiente' })
    expect(resolveAccess({ access: 'private' }, disabled, '/')).toEqual({ redirect: '/pendiente' })
  })

  it('private sin roles explícitos admite editor y admin', () => {
    expect(resolveAccess({ access: 'private' }, editor, '/')).toEqual(allow)
    expect(resolveAccess({ access: 'private' }, admin, '/')).toEqual(allow)
  })

  it('private con roles', () => {
    expect(resolveAccess({ access: 'private', roles: ['admin'] }, editor, '/usuarios')).toEqual({ redirect: '/acceso-denegado' })
    expect(resolveAccess({ access: 'private', roles: ['admin'] }, admin, '/usuarios')).toEqual(allow)
  })

  it('sin access se trata como private', () => {
    expect(resolveAccess({}, none, '/')).toEqual({ redirect: '/login?redirect=%2F' })
    expect(resolveAccess({}, editor, '/')).toEqual(allow)
  })
})

describe('ruta de Peticiones (feature 007)', () => {
  const meta = readFileSync(fileURLToPath(new URL('../../app/pages/peticiones/index.vue', import.meta.url)), 'utf8')

  it('peticiones.vue es privada para editor y admin', () => {
    expect(meta).toMatch(/definePageMeta\(\{[^}]*layout: 'dashboard'[^}]*access: 'private'[^}]*roles: \['editor', 'admin'\]/)
  })

  it('las reglas de acceso aplican como a las demás privadas', () => {
    const rule = { access: 'private' as const, roles: ['editor', 'admin'] as ('editor' | 'admin')[] }
    expect(resolveAccess(rule, none, '/peticiones')).toEqual({ redirect: '/login?redirect=%2Fpeticiones' })
    expect(resolveAccess(rule, pending, '/peticiones')).toEqual({ redirect: '/pendiente' })
    expect(resolveAccess(rule, editor, '/peticiones')).toEqual(allow)
    expect(resolveAccess(rule, admin, '/peticiones')).toEqual(allow)
  })
})

describe('rutas de Canciones (feature 006)', () => {
  const meta = (path: string) => readFileSync(fileURLToPath(new URL(`../../app/pages/${path}`, import.meta.url)), 'utf8')

  it.each(['canciones/index.vue', 'canciones/[id].vue'])('%s es privada para editor y admin', (path) => {
    expect(meta(path)).toMatch(/definePageMeta\(\{[^}]*layout: 'dashboard'[^}]*access: 'private'[^}]*roles: \['editor', 'admin'\]/)
  })

  it('las reglas de acceso aplican a esas rutas como a las demás privadas', () => {
    const rule = { access: 'private' as const, roles: ['editor', 'admin'] as ('editor' | 'admin')[] }
    expect(resolveAccess(rule, none, '/canciones')).toEqual({ redirect: '/login?redirect=%2Fcanciones' })
    expect(resolveAccess(rule, pending, '/canciones/x')).toEqual({ redirect: '/pendiente' })
    expect(resolveAccess(rule, editor, '/canciones/x')).toEqual(allow)
    expect(resolveAccess(rule, admin, '/canciones')).toEqual(allow)
  })
})

describe('ruta del Calendario', () => {
  const page = (path: string) => readFileSync(fileURLToPath(new URL(`../../app/pages/calendario/${path}`, import.meta.url)), 'utf8')
  const meta = page('index.vue')

  it('calendario/index.vue es privada para editor y admin, con su layout propio (los editores ven; solo los admins agendan)', () => {
    expect(meta).toMatch(/definePageMeta\(\{[^}]*layout: 'calendar'[^}]*access: 'private'[^}]*roles: \['editor', 'admin'\]/)
    // El botón de agendar depende del permiso, no del rol escrito a mano.
    expect(meta).toMatch(/can\(profile\.value\?\.role, 'calendar\.manage'\)/)
  })

  it('las reglas de acceso aplican como a las demás privadas', () => {
    const rule = { access: 'private' as const, roles: ['editor', 'admin'] as ('editor' | 'admin')[] }
    expect(resolveAccess(rule, none, '/calendario')).toEqual({ redirect: '/login?redirect=%2Fcalendario' })
    expect(resolveAccess(rule, pending, '/calendario')).toEqual({ redirect: '/pendiente' })
    expect(resolveAccess(rule, disabled, '/calendario')).toEqual({ redirect: '/pendiente' })
    expect(resolveAccess(rule, editor, '/calendario')).toEqual(allow)
    expect(resolveAccess(rule, admin, '/calendario')).toEqual(allow)
  })

  it('agendar y editar son páginas solo de administradores', () => {
    for (const file of ['nuevo.vue', '[id]/editar.vue']) {
      expect(page(file), file).toMatch(/definePageMeta\(\{[^}]*layout: 'dashboard'[^}]*access: 'private'[^}]*roles: \['admin'\]/)
    }
    const rule = { access: 'private' as const, roles: ['admin'] as ('editor' | 'admin')[] }
    for (const path of ['/calendario/nuevo', '/calendario/abc/editar']) {
      expect(resolveAccess(rule, none, path)).toEqual({ redirect: `/login?redirect=${encodeURIComponent(path)}` })
      expect(resolveAccess(rule, pending, path)).toEqual({ redirect: '/pendiente' })
      expect(resolveAccess(rule, editor, path)).toEqual({ redirect: '/acceso-denegado' })
      expect(resolveAccess(rule, admin, path)).toEqual(allow)
    }
  })
})

describe('rutas del asistente (assistant-chat-foundation)', () => {
  const meta = (path: string) => readFileSync(fileURLToPath(new URL(`../../app/pages/asistente/${path}`, import.meta.url)), 'utf8')

  it.each(['index.vue', '[id].vue'])('%s usa el layout assistant y es privada para editor y admin', (path) => {
    expect(meta(path)).toMatch(/definePageMeta\(\{[^}]*layout: 'assistant'[^}]*access: 'private'[^}]*roles: \['editor', 'admin'\]/)
  })

  it('sin sesión va al login, una cuenta pendiente o desactivada a /pendiente, el equipo entra', () => {
    const rule = { access: 'private' as const, roles: ['editor', 'admin'] as ('editor' | 'admin')[] }
    expect(resolveAccess(rule, none, '/asistente')).toEqual({ redirect: '/login?redirect=%2Fasistente' })
    expect(resolveAccess(rule, pending, '/asistente')).toEqual({ redirect: '/pendiente' })
    expect(resolveAccess(rule, disabled, '/asistente/x')).toEqual({ redirect: '/pendiente' })
    expect(resolveAccess(rule, editor, '/asistente/x')).toEqual(allow)
    expect(resolveAccess(rule, admin, '/asistente')).toEqual(allow)
  })
})
