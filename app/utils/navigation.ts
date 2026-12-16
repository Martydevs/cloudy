// Única definición de las secciones del dashboard; la barra lateral la filtra por rol.
// También es la fuente del título y la descripción que `DashboardPage` muestra cuando la página no pone los suyos.
// «Mi perfil» (/perfil) no es una sección: se llega desde el menú de cuenta al pie de la barra lateral.
import type { Role } from '#shared/permissions'
import { messages } from './messages'

export interface NavItem {
  to: string
  label: string
  icon: string
  roles: Role[]
  /** Texto de apoyo bajo el título de la sección (lo usa `DashboardPage` cuando la página no pone título propio). */
  description?: string
}

const TEAM: Role[] = ['editor', 'admin']

export const navItems: NavItem[] = [
  { to: '/', label: 'Inicio', icon: 'lucide:house', roles: TEAM, description: 'Esto es lo que pasa en el disco del equipo.' },
  { to: '/archivos', label: 'Archivos', icon: 'lucide:folder', roles: TEAM },
  { to: '/solicitudes', label: 'Solicitudes', icon: 'lucide:inbox', roles: TEAM, description: 'Material que enviaron los invitados, listo para revisar.' },
  { to: '/peticiones', label: 'Peticiones', icon: 'lucide:hand-heart', roles: TEAM, description: messages.prayers.description },
  { to: '/calendario', label: 'Calendario', icon: 'lucide:calendar-days', roles: TEAM, description: messages.calendar.description },
  { to: '/papelera', label: 'Papelera', icon: 'lucide:trash-2', roles: TEAM, description: 'Lo eliminado se guarda aquí 30 días. Después se borra automáticamente.' },
  { to: '/usuarios', label: 'Usuarios', icon: 'lucide:users', roles: ['admin'], description: 'Aprueba cuentas nuevas, asigna roles y retira el acceso cuando haga falta.' },
  { to: '/actividad', label: 'Actividad', icon: 'lucide:activity', roles: ['admin'], description: 'Quién hizo qué en el disco del equipo.' },
  { to: '/youtube', label: 'YouTube', icon: 'lucide:circle-play', roles: TEAM, description: 'Pega el enlace de un video para verlo y descargarlo como video o audio.' },
  { to: '/canciones', label: 'Canciones', icon: 'lucide:music', roles: TEAM, description: 'Pega el enlace de una canción de Letras.com para ver su letra y descargar la presentación.' },
  { to: '/soundboard', label: 'Soundboard', icon: 'lucide:audio-lines', roles: TEAM, description: messages.soundboard.description },
  { to: '/asistente', label: 'Asistente', icon: 'lucide:bot-message-square', roles: TEAM }
]

/** `/` solo es activo en el inicio; el resto también en sus subrutas (p. ej. /archivos/:id). */
export function isNavActive(item: Pick<NavItem, 'to'>, path: string): boolean {
  return item.to === '/' ? path === '/' : path === item.to || path.startsWith(`${item.to}/`)
}
