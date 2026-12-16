<script setup lang="ts">
// Aviso sobre la caja cuando un envío falla. Solo un fallo pasajero (`reply_failed`) ofrece «Reintentar»; el límite por
// hora, el chat lleno, la respuesta en curso o el mensaje largo son advertencias sin botón (reintentar no los arregla) y
// «no disponible» es un error sin botón. El texto sale de `assistantErrorMessage` (copias en `messages.assistant`).
import type { AssistantChatError } from '~/utils/assistant-chat'
import { assistantErrorMessage, isRetryable } from '~/utils/assistant-chat'

const props = defineProps<{ error: AssistantChatError }>()
const emit = defineEmits<{ retry: [] }>()

const WARNINGS: readonly AssistantChatError['code'][] = ['rate_limited', 'reply_in_progress', 'chat_full', 'too_long']
const variant = computed(() => (WARNINGS.includes(props.error.code) ? 'warning' : 'error'))
</script>

<template>
  <div role="alert" :data-code="error.code">
    <ChatSystemMessage
      :variant="variant"
      fill
      :cta="isRetryable(error) ? messages.assistant.retry : undefined"
      @cta="emit('retry')"
    >
      {{ assistantErrorMessage(error) }}
    </ChatSystemMessage>
  </div>
</template>
