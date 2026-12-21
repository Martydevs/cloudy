// Borrador de la caja del asistente: el texto y el permiso de búsqueda web del próximo mensaje. Lo comparten `/asistente`
// y `/asistente/<id>`, que devuelven a la caja un envío que no llegó al modelo.
import type { AssistantDraft } from '~/utils/assistant-chat'

export function useAssistantDraft() {
  const text = ref('')
  const webSearch = ref(false)

  /** Devuelve un envío a la caja. No pisa lo que la persona ya escribió o eligió mientras tanto: entonces responde `false`. */
  function restore(draft: AssistantDraft): boolean {
    if (text.value || webSearch.value) return false
    text.value = draft.text
    webSearch.value = draft.webSearch
    return true
  }

  return { text, webSearch, restore }
}
