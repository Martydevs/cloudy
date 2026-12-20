import { SELECTION_BAR_VAR } from '~/composables/useSelectionBarInset'

/** Alto que la barra de selección visible publica para `AppShell` (`''` si no hay barra). */
export function selectionBarInset(): string {
  return document.documentElement.style.getPropertyValue(SELECTION_BAR_VAR)
}
