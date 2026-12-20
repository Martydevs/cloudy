// Cliente para `/api/**` que reacciona a sesiones caducadas y permisos (US6):
// 401 → login conservando la ruta · 403 por estado de cuenta → /pendiente · otro 403 → /acceso-denegado.
import { FetchError } from 'ofetch'
import { resetAssistantChats } from '~/composables/useAssistantChat'
import { stopAllMedia } from '~/utils/stop-all-media'

const ACCOUNT_REASONS = new Set(['pending', 'disabled', 'removed'])

export default defineNuxtPlugin((nuxtApp) => {
  // En SSR reenvía las cookies de la petición original.
  const requestFetch = useRequestFetch()
  const { sessionEpoch } = useMe()

  async function handle(error: unknown) {
    if (!(error instanceof FetchError)) return
    const status = error.response?.status
    const reason = (error.data as { data?: { reason?: string } } | undefined)?.data?.reason

    await nuxtApp.runWithContext(async () => {
      const route = useRoute()
      const { clearMe, refreshMe } = useMe()
      // Login y /pendiente no tienen la bandeja de reproducción: sin esto lo que suena seguiría sin controles.
      // Lo mismo con los chats del asistente: una respuesta en curso se detiene y la pestaña los olvida.
      if (status === 401) {
        stopAllMedia()
        resetAssistantChats()
        clearMe()
        await navigateTo(`/login?redirect=${encodeURIComponent(route.fullPath)}`)
      }
      else if (status === 403 && reason && ACCOUNT_REASONS.has(reason)) {
        stopAllMedia()
        resetAssistantChats()
        await refreshMe()
        await navigateTo('/pendiente')
      }
      else if (status === 403) {
        await navigateTo('/acceso-denegado')
      }
    })
  }

  const api = (async (request: string, options?: Record<string, unknown>) => {
    // Una respuesta que llega cuando la sesión ya es otra (la persona salió y entró, o entró otra cuenta) no dice nada
    // de la sesión actual: no la cierra, no detiene su reproductor y no la redirige. El error sí llega a quien llamó.
    const sentIn = sessionEpoch.value
    try {
      return await requestFetch(request, options)
    }
    catch (error) {
      if (sessionEpoch.value === sentIn) await handle(error)
      throw error
    }
  }) as unknown as typeof $fetch // Mismo contrato que `$fetch` para usarlo en `useFetch({ $fetch })`.

  return { provide: { api } }
})
