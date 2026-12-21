<script setup lang="ts">
// Estado limpio del asistente (`/asistente`): saludo con el nombre de la persona, la caja centrada, sugerencias que llenan la
// caja (nunca envían) y el aviso de privacidad. «Nuevo chat» trae aquí y no crea nada: el chat nace con el primer envío,
// con un id que genera el navegador; en cuanto el envío empezó se abre `/asistente/<id>`, que toma el mismo `Chat` y sigue
// la respuesta. Layout `assistant`: menú lateral y hoja móvil propios del asistente.
import type { AssistantDraft } from '~/utils/assistant-chat'

definePageMeta({ layout: 'assistant', access: 'private', roles: ['editor', 'admin'] })

const toast = useToast()
const { available, webSearchAvailable } = useAssistantStatus()
const assistant = useAssistantChat(null)

const { text: draft, webSearch, restore } = useAssistantDraft()
const starting = ref(false)
const composer = useTemplateRef<{ focus: () => void }>('composer')

function suggest(text: string) {
  draft.value = text
  composer.value?.focus()
}

async function submit(sent: AssistantDraft) {
  if (starting.value) return
  starting.value = true
  const id = crypto.randomUUID()
  try {
    if (await assistant.send(id, sent)) await navigateTo(`/asistente/${id}`, { replace: true })
  }
  catch {
    // No se pudo cargar el cliente del chat (sin red): nada salió; el texto vuelve a la caja.
    restore(sent)
    toast.show(messages.assistant.sendFailed, 'error')
  }
  finally {
    starting.value = false
  }
}
</script>

<template>
  <AssistantGreeting>
    <div class="flex w-full flex-col gap-4 text-left">
      <ChatSystemMessage v-if="!available" variant="error" fill>{{ messages.assistant.notConfigured }}</ChatSystemMessage>
      <AssistantComposer
        ref="composer"
        v-model="draft"
        v-model:web-search="webSearch"
        :web-search-available="webSearchAvailable"
        :disabled="!available"
        :locked="starting"
        @submit="submit"
      />
      <ul v-if="available" class="flex flex-wrap justify-center gap-2" :aria-label="messages.assistant.suggestionsLabel">
        <li v-for="text in messages.assistant.suggestions" :key="text" class="max-w-full">
          <ChatPromptSuggestion :text="text" @click="suggest(text)" />
        </li>
      </ul>
      <ChatSystemMessage icon="lucide:shield-check">
        <div class="space-y-1 leading-tight">
          <p>{{ messages.assistant.privacyProcessor }}</p>
          <p>{{ messages.assistant.privacySearch }}</p>
          <p>{{ messages.assistant.privacyContext }}</p>
          <p>{{ messages.assistant.privacyRetention }}</p>
        </div>
      </ChatSystemMessage>
    </div>
  </AssistantGreeting>
</template>
