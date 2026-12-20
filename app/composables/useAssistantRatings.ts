// Valoraciones de las respuestas del asistente («Útil» / «No útil», change `assistant-chat-foundation`). Una por respuesta
// y por persona: elegir la otra la cambia, volver a activar la elegida la quita. Se muestran al instante y, si el servidor
// falla, vuelven a lo anterior con un aviso. Estado en `useState` por id de mensaje: lo comparten el chat transmitido y el
// guardado, y sobrevive a ir y volver entre chats. Lo guardado (`rating` de cada mensaje) solo siembra lo que no se tocó.
// Pertenece a una sesión (`owner`, el contador de `useMe()`): con otra sesión en la misma pestaña empieza vacío.
import type { AssistantRatingValue } from '#shared/constants/assistant'
import type { AssistantStoredMessage } from '#shared/types/api'

type Ratings = Record<string, AssistantRatingValue | null>

export function useAssistantRatings() {
  const { sessionEpoch } = useMe()
  const stored = useState<{ owner: number | null, values: Ratings }>('assistant-ratings', () => ({ owner: sessionEpoch.value, values: {} }))
  const ratings = computed<Ratings>({
    get: () => (stored.value.owner === sessionEpoch.value ? stored.value.values : {}),
    set: (values) => { stored.value = { owner: sessionEpoch.value, values } },
  })
  const api = useApi()
  const toast = useToast()
  const pending = new Set<string>()

  /** Toma las valoraciones guardadas de un chat (las que esta pestaña ya cambió se respetan). */
  function seed(stored: readonly AssistantStoredMessage[]) {
    const next = { ...ratings.value }
    for (const message of stored) {
      if (message.role === 'assistant' && !(message.id in next)) next[message.id] = message.rating
    }
    ratings.value = next
  }

  const ratingOf = (messageId: string): AssistantRatingValue | null => ratings.value[messageId] ?? null

  async function rate(messageId: string, value: AssistantRatingValue) {
    if (pending.has(messageId)) return
    const owner = sessionEpoch.value
    const previous = ratingOf(messageId)
    const next = previous === value ? null : value
    ratings.value = { ...ratings.value, [messageId]: next }
    pending.add(messageId)
    try {
      if (next === null) await api(`/api/asistente/mensajes/${messageId}/valoracion`, { method: 'DELETE' })
      else await api(`/api/asistente/mensajes/${messageId}/valoracion`, { method: 'PUT', body: { rating: next } })
    }
    catch (error) {
      // Una respuesta que llega después de cambiar de sesión no toca nada de la nueva.
      if (sessionEpoch.value !== owner) return
      ratings.value = { ...ratings.value, [messageId]: previous }
      toast.show(serverMessage(error, messages.assistant.ratingError), 'error')
    }
    finally {
      pending.delete(messageId)
    }
  }

  return { ratingOf, rate, seed }
}
