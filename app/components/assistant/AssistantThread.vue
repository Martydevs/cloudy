<script setup lang="ts">
// Hilo de un chat del asistente: `ChatContainer` sigue el final mientras la persona no suba, y entonces aparece «Ir al
// final». Antes del primer texto se ven los puntos de «escribiendo». El registro no anuncia cada trozo transmitido
// (`live: false`): una región «polite» aparte dice «El asistente respondió» al terminar, sin mover el foco.
import type { AssistantRatingValue } from '#shared/constants/assistant'
import type { AssistantViewMessage } from '~/utils/assistant-chat'
import { messageText, reasoningText, toolViews } from '~/utils/assistant-chat'

const props = withDefaults(defineProps<{
  items: readonly AssistantViewMessage[]
  /** Estado del `Chat` (`ready` para un chat guardado). */
  status?: 'ready' | 'submitted' | 'streaming' | 'error'
  /** Hay una respuesta en curso que no transmite esta pestaña (otra pestaña, o se recargó): solo se espera. */
  waiting?: boolean
  ratingOf?: (messageId: string) => AssistantRatingValue | null
  /** Ids que todavía no se pueden valorar (la respuesta que falló a medias no se guardó). */
  unrated?: readonly string[]
  announcement?: string
}>(), { status: 'ready', waiting: false, ratingOf: () => null, unrated: () => [], announcement: '' })
const emit = defineEmits<{ rate: [messageId: string, value: AssistantRatingValue] }>()

const streamingId = computed(() => {
  if (props.status !== 'streaming' && props.status !== 'submitted') return null
  const last = props.items.at(-1)
  return last?.role === 'assistant' ? last.id : null
})

/** Una respuesta sin nada (la que falló antes del primer texto) no se pinta. */
const shown = computed(() => props.items.filter(message =>
  message.role === 'user'
  || message.id === streamingId.value
  || messageText(message) !== ''
  || reasoningText(message) !== ''
  || toolViews(message).length > 0))

/** Puntos de «escribiendo» antes de que exista la respuesta (enviado, o esperando a otra pestaña). */
const typing = computed(() => props.waiting || (props.status === 'submitted' && streamingId.value === null))
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <ChatContainer :label="messages.assistant.threadRegion" :live="false" class="min-h-0 flex-1">
      <ChatContainerContent class="mx-auto max-w-3xl gap-6 px-4 py-6">
        <AssistantMessage
          v-for="message in shown"
          :key="message.id"
          :message="message"
          :streaming="message.id === streamingId"
          :rating="ratingOf(message.id)"
          :rateable="message.role === 'assistant' && message.id !== streamingId && !unrated.includes(message.id)"
          @rate="emit('rate', message.id, $event)"
        />
        <ChatMessage v-if="typing" data-role="typing">
          <ChatMessageAvatar :alt="messages.assistant.assistantName" fallback="IA" />
          <ChatLoader variant="typing" :label="messages.assistant.typing" class="min-h-8" />
        </ChatMessage>
      </ChatContainerContent>
      <template #overlay>
        <div class="absolute bottom-3 left-1/2 -translate-x-1/2">
          <ChatScrollButton :label="messages.assistant.scrollToEnd" />
        </div>
      </template>
    </ChatContainer>
    <p class="sr-only" aria-live="polite">{{ announcement }}</p>
  </div>
</template>
