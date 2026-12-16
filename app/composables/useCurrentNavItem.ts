// La sección del panel a la que pertenece la ruta actual (la más específica: `/peticiones/generaciones/x` → Peticiones).
// Mismo criterio que el menú lateral (`isNavActive`), así el título de la página y el elemento resaltado nunca discrepan.
export function useCurrentNavItem() {
  const route = useRoute()
  return computed(() =>
    navItems
      .filter(item => isNavActive(item, route.path))
      .sort((a, b) => b.to.length - a.to.length)[0],
  )
}
