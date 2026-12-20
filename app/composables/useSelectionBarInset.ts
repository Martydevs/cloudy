import type { Ref } from 'vue'

export const SELECTION_BAR_VAR = '--selection-bar-h'

// Publica el alto real de una barra de selección en `<html>` (como las bandejas con `--youtube-tray-h`), para que `AppShell`
// deje relleno bajo `<main>` y la barra nunca tape el último contenido. Vale solo su alto: `AppShell` suma la separación.
// Solo hay una barra a la vez; al desmontarse la variable se quita y el relleno vuelve a su valor normal.
export function useSelectionBarInset(target: Readonly<Ref<HTMLElement | null | undefined>>) {
  if (import.meta.server) return
  const { height } = useElementSize(target, undefined, { box: 'border-box' })
  const root = document.documentElement
  watchEffect(() => {
    root.style.setProperty(SELECTION_BAR_VAR, `${Math.ceil(height.value)}px`)
  })
  onScopeDispose(() => root.style.removeProperty(SELECTION_BAR_VAR))
}
