// Secciones del panel que ve la persona: las de su rol y solo las que ya tienen página (una historia pendiente no deja
// un enlace roto). Una sola regla para el menú lateral (`AppSidebar`) y el menú móvil (`AppMobileMenu`).
export function useNavItems() {
  const router = useRouter()
  const { profile } = useMe()

  return computed(() => {
    const role = profile.value?.role
    if (!role) return []
    return navItems.filter(item => item.roles.includes(role) && router.resolve(item.to).matched.length > 0)
  })
}
