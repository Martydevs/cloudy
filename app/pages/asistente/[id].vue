<script setup lang="ts">
// Un chat del asistente (`/asistente/<id>`). Si esta pestaña tiene el `Chat` del AI SDK de ese chat (se envió algo aquí, o
// la respuesta empezó en `/asistente`), lo pinta en vivo y no pide nada; un acceso directo pinta el chat guardado desde
// SSR con sus partes, sin el AI SDK (se carga al enviar). Tiene estados de carga, error con reintento y chat ausente
// (también para un id inválido o ajeno). Si se recarga mientras otra respuesta sigue en curso, el cliente vuelve a pedir
// el hilo cada pocos segundos hasta que termine (con la pestaña visible y con red); si una de esas peticiones falla, se
// conserva lo último que llegó y se sigue preguntando. El título de la pestaña es el del chat.
import type { AssistantStoredMessage, AssistantThreadDetail } from '#shared/types/api'
import { isUuid } from '#shared/validation/core'
import { assistantTitle } from '#shared/validation/assistant'
import type { AssistantDraft } from '~/utils/assistant-chat'
import { messageText } from '~/utils/assistant-chat'

definePageMeta({ layout: 'assistant', access: 'private', roles: ['editor', 'admin'] })

if (import.meta.server) useResponseHeader('Cache-Control').value = 'private, no-store'

/** Cada cuánto se vuelve a pedir un chat cuya respuesta corre en otra parte. */
const WAITING_POLL_MS = 3000

const route = useRoute()
const toast = useToast()
const id = computed(() => String(route.params.id ?? ''))
const valid = computed(() => isUuid(id.value))

const { available, webSearchAvailable } = useAssistantStatus()
const threads = useAssistantThreads()
const ratings = useAssistantRatings()
const assistant = useAssistantChat(() => (valid.value ? id.value : null))
const live = computed(() => assistant.chat.value !== null)

const { data: fetched, pending, error, refresh } = await useApiFetch<AssistantThreadDetail>(() => `/api/asistente/hilos/${id.value}`, {
  key: `assistant-thread-${id.value}`,
  lazy: true,
  immediate: valid.value && !live.value,
  watch: false,
})
// Una petición fallida vacía `fetched`: lo último que llegó de este chat se conserva, así un fallo de red mientras se
// espera una respuesta no cambia la conversación por el aviso de error. Un 404 sí la quita (el chat ya no está).
const lastGood = shallowRef<AssistantThreadDetail | null>(null)
watch(fetched, (detail) => { if (detail) lastGood.value = detail }, { immediate: true })
const gone = computed(() => error.value?.statusCode === 404)
const thread = computed(() => fetched.value ?? (!gone.value && lastGood.value?.id === id.value ? lastGood.value : undefined))
const notFound = computed(() => !valid.value || (!live.value && gone.value))
const stored = computed<AssistantStoredMessage[]>(() => thread.value?.messages ?? [])
watch(stored, list => ratings.seed(list), { immediate: true })

const items = computed(() => assistant.messages.value ?? stored.value)
const waiting = computed(() => !live.value && thread.value?.replying === true)
const poll = useIntervalFn(() => { void refresh() }, WAITING_POLL_MS, { immediate: false })
const visibility = useDocumentVisibility()
const online = useOnline()

const title = computed(() => {
  if (thread.value?.title) return thread.value.title
  const listed = threads.items.value.find(item => item.id === id.value)?.title
  if (listed) return listed
  const first = items.value.find(message => message.role === 'user')
  return first ? assistantTitle(messageText(first)) : ''
})

/** Un chat guardado cuyo último mensaje de la persona se quedó sin respuesta (falló y se recargó): se ofrece reintentar. */
const unanswered = computed(() => !live.value && !waiting.value && stored.value.at(-1)?.role === 'user')
/** La respuesta que falló a medias no se guardó: no se puede valorar. */
const unrated = computed(() => {
  const last = items.value.at(-1)
  return assistant.error.value && last?.role === 'assistant' ? [last.id] : []
})

const { text: draft, webSearch, restore } = useAssistantDraft()
const composer = useTemplateRef<{ focus: () => void }>('composer')
// El envío que no llegó al modelo (límite, chat lleno…) vuelve a la caja con su permiso de búsqueda, y con el foco.
function giveBack(returned: AssistantDraft) {
  if (restore(returned)) void nextTick(() => composer.value?.focus())
}
// Tras pintar (`post`): el primer envío pudo fallar antes de que esta página montara la caja.
watch(assistant.restored, (returned) => {
  if (!returned) return
  assistant.clearRestored()
  giveBack(returned)
}, { immediate: true, flush: 'post' })
// Se llegó aquí desde el estado limpio con la respuesta en curso: el foco vuelve a la caja (la de `/asistente` ya no existe).
onMounted(() => {
  // Solo se pregunta con la pestaña a la vista y con red; al volver, se pregunta enseguida.
  const reachable = computed(() => visibility.value === 'visible' && online.value)
  watch([waiting, reachable], ([wait, can], previous) => {
    if (!wait || !can) return poll.pause()
    if (previous?.[1] === false) void refresh()
    poll.resume()
  }, { immediate: true })
  if (live.value) composer.value?.focus()
})

async function submit(sent: AssistantDraft) {
  try {
    const started = await assistant.send(id.value, sent, stored.value)
    if (!started) giveBack(sent)
  }
  catch {
    giveBack(sent)
    toast.show(messages.assistant.sendFailed, 'error')
  }
}

async function retry() {
  try {
    await assistant.retry(stored.value)
  }
  catch {
    toast.show(messages.assistant.sendFailed, 'error')
  }
}
</script>

<template>
  <DashboardPage
    :title="title"
    hide-title
    :head-title="title || messages.assistant.assistantName"
    width="fluid"
    gap="sm"
    class="min-h-0 flex-1"
  >
    <div v-if="notFound" class="p-4 lg:p-6">
      <EmptyState icon="lucide:message-square-off" :title="messages.assistant.missingTitle" :description="messages.assistant.missingHelp">
        <NuxtLink to="/asistente" class="btn btn-primary">{{ messages.assistant.newChat }}</NuxtLink>
      </EmptyState>
    </div>
    <div v-else-if="!live && !thread && (pending || !error)" class="mx-auto w-full max-w-3xl p-4 lg:p-6">
      <SkeletonList :rows="4" />
    </div>
    <div v-else-if="!live && !thread" class="p-4 lg:p-6">
      <ErrorState :message="messages.assistant.loadError" @retry="refresh()" />
    </div>
    <template v-else>
      <AssistantThread
        :items="items"
        :status="assistant.status.value"
        :waiting="waiting"
        :rating-of="ratings.ratingOf"
        :unrated="unrated"
        :announcement="assistant.announcement.value"
        @rate="(messageId, value) => ratings.rate(messageId, value)"
      />
      <div class="mx-auto flex w-full max-w-3xl flex-col gap-2 px-4">
        <ChatSystemMessage v-if="!available" variant="error" fill>{{ messages.assistant.notConfigured }}</ChatSystemMessage>
        <AssistantBanner v-else-if="assistant.error.value" :error="assistant.error.value" @retry="retry()" />
        <ChatSystemMessage v-else-if="unanswered" variant="warning" fill :cta="messages.assistant.retry" @cta="retry()">
          {{ messages.assistant.unanswered }}
        </ChatSystemMessage>
        <AssistantComposer
          ref="composer"
          v-model="draft"
          v-model:web-search="webSearch"
          :web-search-available="webSearchAvailable"
          :busy="assistant.busy.value"
          :locked="waiting"
          :disabled="!available"
          @submit="submit"
          @stop="assistant.stop()"
        />
      </div>
    </template>
  </DashboardPage>
</template>
